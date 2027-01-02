import {
  eloDelta,
  expectedScoreElo,
  ELO_K,
  isFreeForAll,
  START_RATING,
  type GameMode,
  type GameResult,
  type EndReason,
  type RatingKind,
} from "shared";
import { prisma } from "../prisma.js";
import type { AssistUsage } from "@prisma/client";

export interface RatingPlayer {
  uid: number;
  team: number;
  ratingBefore: number;
  ratingAfter: number | null;
  isBot?: boolean;
  isGuest?: boolean;
  seat?: number | null;
  score?: number | null;
  place?: number | null;
  outcome?: string | null;
}

export function ratingKind(
  players: Pick<RatingPlayer, "team" | "isBot" | "isGuest">[],
  mode?: GameMode,
): RatingKind {
  if (mode === "duo-clash") return "casual";
  if (players.some((p) => p.isGuest)) return "guest";
  if (mode && isFreeForAll(mode)) {
    const humans = players.filter((p) => !p.isBot);
    return humans.length >= 2 ? "rated" : "bots";
  }
  return [1, 2].every((team) =>
    players.some((p) => p.team === team && !p.isBot),
  )
    ? "rated"
    : "bots";
}

/**
 * Compute pairwise Elo delta for player `me` against all other human players in a multiplayer FFA game.
 */
export function multiplayerEloDelta(
  me: { uid: number; ratingBefore: number; place?: number | null },
  humanPlayers: { uid: number; ratingBefore: number; place?: number | null }[],
): number {
  const others = humanPlayers.filter((o) => o.uid !== me.uid);
  if (others.length === 0) return 0;
  const myPlace = me.place ?? 99;
  let sum = 0;
  for (const opp of others) {
    const oppPlace = opp.place ?? 99;
    const actual: 0 | 0.5 | 1 = myPlace < oppPlace ? 1 : myPlace > oppPlace ? 0 : 0.5;
    const expected = expectedScoreElo(me.ratingBefore, opp.ratingBefore);
    sum += actual - expected;
  }
  return Math.round((ELO_K / others.length) * sum);
}

export async function loadPlayerRatings<
  T extends {
    uid: number;
    rating: number;
    username: string;
    isBot?: boolean;
    isGuest?: boolean;
  },
>(players: T[], mode: GameMode): Promise<T[]> {
  const humans = players.filter((p) => !p.isBot);
  if (!humans.length) return players;
  const users = await prisma.user.findMany({
    where: { id: { in: humans.map((p) => p.uid) }, isArchived: false },
    include: { modeRatings: { where: { mode } } },
  });
  return players.map((p) => {
    if (p.isBot) return p;
    const user = users.find((u) => u.id === p.uid);
    if (!user) throw new Error("Участник больше не существует");
    return {
      ...p,
      username: user.username,
      isGuest: user.isGuest,
      rating: user.modeRatings[0]?.rating ?? START_RATING,
    };
  });
}

type RatingGame = {
  id: number;
  assistUsage?: AssistUsage;
  mode: GameMode;
  ratingKind: RatingKind;
  startLayout?: string | null;
  participants: RatingPlayer[];
};

interface RatingSettlement {
  uid: number;
  before: number;
  after: number;
  guestBefore?: number;
  guestAfter?: number;
}

export function isGuestRatingMatch(game: RatingGame, result: GameResult, reason: EndReason): boolean {
  return game.id > 0
    && game.mode === "four-player"
    && game.ratingKind === "guest"
    && (game.startLayout == null || game.startLayout === "standard")
    && result === "ffa"
    && reason !== "abandoned"
    && game.participants.length === 4
    && new Set(game.participants.map((p) => p.uid)).size === 4
    && game.participants.some((p) => p.place === 1)
    && game.participants.every((p) => p.isGuest && !p.isBot
      && Number.isInteger(p.place) && p.place! >= 1 && p.place! <= 4);
}

const MIN_RATED_RESIGN_PLIES = 10;

/** One transaction owns the result, all counters and all rating history rows. */
export async function saveGameResult(
  game: RatingGame,
  result: GameResult,
  reason: EndReason,
  endBoardIndex?: number,
  trigger?: "resign",
  clash?: import("shared").ClashState,
): Promise<{ ratingKind: RatingKind; ratings: RatingSettlement[] } | null> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(
        async (tx) => {
          const isMulti = isFreeForAll(game.mode);
          const won = result === "1-0" ? 1 : result === "0-1" ? 2 : null;
          // A resignation may end FFA as "last-standing". Count only saved moves,
          // across both boards, never client counters or earlier eliminations.
          const earlyResign = game.ratingKind === "rated"
            && (reason === "resign" || trigger === "resign")
            && await tx.gameMove.count({ where: { gameId: game.id }, take: MIN_RATED_RESIGN_PLIES }) < MIN_RATED_RESIGN_PLIES;
          const settledKind = earlyResign ? "early-resign" : game.ratingKind;
          const changed = await tx.game.updateMany({
            where: { id: game.id, status: "active" },
            data: {
              status: "finished",
              assistUsage: game.assistUsage,
              ratingKind: settledKind,
              endedByResign: reason === "resign" || trigger === "resign",
              result,
              reason,
              endBoardIndex,
              ...(clash ? { clash: JSON.parse(JSON.stringify(clash)) } : {}),
              endedAt: new Date(),
            },
          });
          if (!changed.count) {
            const saved = await tx.game.findUnique({
              where: { id: game.id },
              select: { status: true, ratingKind: true, participants: true },
            });
            // A deleted/cancelled game cannot be settled by retrying.
            if (saved?.status !== "finished") return null;
            return {
              ratingKind: (saved.ratingKind as RatingKind | null) ?? game.ratingKind,
              ratings: saved.participants.map((p) => ({
                uid: p.userId,
                before: p.ratingBefore,
                after: p.ratingAfter ?? p.ratingBefore,
                ...(p.guestRatingBefore != null && p.guestRatingAfter != null
                  ? { guestBefore: p.guestRatingBefore, guestAfter: p.guestRatingAfter }
                  : {}),
              })),
            };
          }
          // A game cut short before everyone actually plays is not a placement match.
          let guestRatings: Map<number, { guestBefore: number; guestAfter: number }> | undefined;
          if (isGuestRatingMatch(game, result, reason)) {
            const ids = game.participants.map((p) => p.uid);
            const movers = await tx.gameMove.groupBy({
              by: ["userId"],
              where: { gameId: game.id, userId: { in: ids } },
            });
            if (movers.length === 4) {
              const rows = await tx.modeRating.findMany({
                where: { mode: game.mode, userId: { in: ids } },
                select: { userId: true, guestRating: true },
              });
              const previous = new Map(rows.map((r) => [r.userId, r.guestRating]));
              // Use the latest committed scores, not the nominal lobby Elo.
              const standings = game.participants.map((p) => ({
                uid: p.uid, place: p.place, ratingBefore: previous.get(p.uid) ?? START_RATING,
              }));
              guestRatings = new Map(standings.map((p) => [
                p.uid, {
                  guestBefore: p.ratingBefore,
                  guestAfter: Math.max(100, p.ratingBefore + multiplayerEloDelta(p, standings)),
                },
              ]));
            }
          }
          const ratings: RatingSettlement[] = [];
          const humanParticipants = game.participants.filter((o) => !o.isBot);
          for (const p of game.participants) {
            let before = p.ratingBefore,
              after = before;
            const guestChange = guestRatings?.get(p.uid);
            if (!p.isBot) {
              const key = { userId: p.uid, mode: game.mode };
              await tx.modeRating.upsert({
                where: { userId_mode: key },
                create: key,
                update: {},
              });
              const rated = settledKind === "rated";
              const win = isMulti ? (p.place === 1 ? 1 : 0) : (won === p.team ? 1 : 0);
              const loss = isMulti ? (p.place !== 1 ? 1 : 0) : (won !== null && won !== p.team ? 1 : 0);
              const draw = isMulti ? 0 : (won === null ? 1 : 0);
              // ratingBefore is the immutable snapshot taken when this match started.
              let delta = 0;
              if (rated) {
                if (isMulti) {
                  delta = multiplayerEloDelta(p, humanParticipants);
                } else {
                  const opponents = game.participants.filter(
                    (o) => o.team !== p.team && !o.isBot,
                  );
                  const average =
                    opponents.reduce((sum, o) => sum + o.ratingBefore, 0) /
                    opponents.length;
                  delta = eloDelta(before, average, draw ? 0.5 : win ? 1 : 0);
                }
              }
              after = Math.max(100, before + delta);
              await tx.modeRating.update({
                where: { userId_mode: key },
                data: rated
                  ? {
                      rating: after,
                      wins: { increment: win },
                      losses: { increment: loss },
                      draws: { increment: draw },
                    }
                  : {
                      ...(guestChange ? { guestRating: guestChange.guestAfter } : {}),
                      trainingWins: { increment: win },
                      trainingLosses: { increment: loss },
                      trainingDraws: { increment: draw },
                    },
              });
              await tx.user.update({
                where: { id: p.uid },
                data: {
                  wins: { increment: win },
                  losses: { increment: loss },
                  draws: { increment: draw },
                },
              });
              if (rated)
                await tx.ratingHistory.create({
                  data: {
                    userId: p.uid,
                    mode: game.mode,
                    gameId: game.id,
                    value: after,
                    delta: after - before,
                  },
                });
            }
            await tx.gameParticipant.update({
              where: { gameId_userId: { gameId: game.id, userId: p.uid } },
              data: {
                ratingBefore: before,
                ratingAfter: after,
                ...(guestChange ? {
                  guestRatingBefore: guestChange.guestBefore, guestRatingAfter: guestChange.guestAfter,
                } : {}),
                ...(p.seat !== undefined ? { seat: p.seat } : {}),
                ...(p.score !== undefined ? { score: p.score } : {}),
                ...(p.place !== undefined ? { place: p.place } : {}),
                ...(p.outcome !== undefined ? { outcome: p.outcome } : {}),
              },
            });
            ratings.push({ uid: p.uid, before, after, ...guestChange });
          }
          return { ratingKind: settledKind, ratings };
        },
        { isolationLevel: "Serializable" },
      );
    } catch (e) {
      if (
        attempt < 2 &&
        typeof e === "object" &&
        e !== null &&
        "code" in e &&
        e.code === "P2034"
      )
        continue;
      throw e;
    }
  }
}
