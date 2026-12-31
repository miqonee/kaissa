import { leaderboardPage } from '../ratings/leaderboard.js';
import { profileTotals } from '../ratings/profileTotals.js';
import { archiveFilters } from './archiveFilters.js';
import { GAME_MODES, UNRATED_KINDS, isMultiplayer, normalizedResult, SEAT_COLORS, type GameMode, type MultiMode } from 'shared';
import type { Prisma } from '@prisma/client';
import { asyncRoute } from '../http/asyncRoute.js';
import { Router } from 'express';
import { currentUser, expectedPlayerMatches, requireAuth, requireRegistered, toPublic } from '../auth/auth.js';
import { prisma } from '../prisma.js';
import { gamesManager, lobbies } from '../state.js';
import { TableAdmissionError } from '../lobby/lobbies.js';
import { presence } from '../socket/presence.js';
import { buildPgn, type PgnGame, type PgnMove } from '../games/pgn.js';
import { playerIdentity } from '../games/identity.js';
import { TeamGame } from '../game/teamGame.js';
import type { GameSummary, GuestMatchReceipt, ProfilePayload } from 'shared';

export const usersRouter = Router();

function selectedMode(value: unknown): GameMode {
  return GAME_MODES.includes(value as GameMode) ? value as GameMode : 'team';
}
usersRouter.get('/leaderboard', asyncRoute(async (req, res) => {
  const mode = req.query.mode === 'all' ? 'all' : selectedMode(req.query.mode);
  res.json(await leaderboardPage(mode, req.query));
}));
usersRouter.get('/search', asyncRoute(async (req, res) => {
  const q = String(req.query.q ?? '').trim().slice(0, 30);
  if (q.length < 2) return void res.json({ users: [] });
  const users = await prisma.user.findMany({ where: { isBot: false, isArchived: false, username: { contains: q, mode: 'insensitive' } }, take: 10, include: { modeRatings: true } });
  res.json({ users: users.map(toPublic) });
}));
usersRouter.get('/:username', asyncRoute(async (req, res) => {
  const mode = selectedMode(req.query.mode);
  const user = await prisma.user.findUnique({ where: { username: String(req.params.username), isArchived: false }, include: { modeRatings: true } });
  if (!user) return void res.status(404).json({ error: 'Игрок не найден' });
  const viewer = await currentUser(req);
  res.setHeader('Cache-Control', 'private, no-store');
  const [history, games, totals] = await Promise.all([
    prisma.ratingHistory.findMany({ where: { userId: user.id, mode }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 100 }),
    viewer && !viewer.isGuest ? prisma.game.findMany({ where: { mode, participants: { some: { userId: user.id } } }, orderBy: { id: 'desc' }, take: 10, include: { participants: { include: { user: true } } } }) : Promise.resolve([]),
    profileTotals(user),
  ]);
  const payload: ProfilePayload = {
    user: toPublic(user),
    completedGames: totals.games,
    completedWins: totals.wins,
    mode,
    ...(viewer?.id === user.id ? { guestRating: user.modeRatings.find(r => r.mode === mode)?.guestRating ?? null } : {}),
    ratingHistory: history.reverse().map(h => ({ at: h.createdAt.toISOString(), rating: h.value })),
    recentGames: games.map(dbGameToSummary),
  };
  res.json(payload);
}));

export const gamesRouter = Router();
async function listGames(req: import('express').Request, res: import('express').Response, mine: boolean) {
  const user = mine ? await currentUser(req) : null;
  if (mine && !user) return void res.status(401).json({ error: 'Не авторизован' });
  const playerId = Number(req.query.playerId);
  const exactPlayer = Number.isSafeInteger(playerId) && playerId > 0 && playerId <= 2147483647;
  const and: Prisma.GameWhereInput[] = exactPlayer
    ? [{ participants: { some: { userId: playerId, user: { isArchived: false } } } }]
    : [{ participants: { some: { user: { isBot: false } } } }];
  if (user) and.push({ participants: { some: { userId: user.id } } });
  and.push(...archiveFilters(req.query));
  if (req.query.mode && GAME_MODES.includes(req.query.mode as GameMode)) and.push({ mode: String(req.query.mode) });
  const q = String(req.query.player ?? '').trim().slice(0, 30);
  if (q && !exactPlayer) and.push({ participants: { some: { user: { isArchived: false, username: { contains: q, mode: 'insensitive' } } } } });
  if (req.query.kind === 'rated') and.push({ ratingKind: 'rated' });
  if (req.query.kind === 'training') and.push({ ratingKind: { in: [...UNRATED_KINDS] } });
  if (req.query.opponents === 'humans') for (const team of [1, 2]) and.push({ participants: { some: { team, user: { isBot: false } } } });
  if (req.query.opponents === 'bots') and.push({ OR: [1, 2].map(team => ({ participants: { none: { team, user: { isBot: false } } } })) });
  if (req.query.result === 'draw') and.push({ status: 'finished', OR: [{ result: '1/2-1/2' }, { result: '*', reason: { in: ['stalemate', 'material', 'repetition', 'fifty'] } }] });
  if (req.query.result === 'abandoned') and.push({ status: 'abandoned' });
  if (user && ['win', 'loss'].includes(String(req.query.result))) {
    const isWin = req.query.result === 'win';
    and.push({
      status: 'finished',
      OR: [
        ...[1, 2].map(team => ({
          result: (isWin ? team === 1 : team === 2) ? '1-0' : '0-1',
          participants: { some: { userId: user.id, team } },
        })),
        {
          result: 'ffa',
          participants: { some: { userId: user.id, place: isWin ? 1 : { gt: 1 } } },
        },
      ],
    });
  }
  const cursor = Number(req.query.cursor);
  if (Number.isSafeInteger(cursor) && cursor > 0 && cursor <= 2147483647) and.push({ id: { lt: cursor } });
  const games = await prisma.game.findMany({ where: { AND: and }, orderBy: { id: 'desc' }, take: 31, include: { participants: { include: { user: true } } } });
  const page = games.slice(0, 30);
  const interrupted = page.filter(g=>g.status==='abandoned').map(g=>g.id);
  const ownMoves = user && interrupted.length ? await prisma.gameMove.groupBy({
    by: ['gameId'], where: { userId:user.id, gameId:{ in:interrupted } }, _count:{_all:true},
  }) : [];
  const moves = new Map(ownMoves.map(row=>[row.gameId,row._count._all]));
  const summaries = page.map(g => {
    const summary = dbGameToSummary(g);
    if(user && g.status==='abandoned')summary.ownMovesBeforeInterruption=moves.get(g.id)??0;
    return summary;
  });
  res.json({ games: summaries, nextCursor: games.length > 30 ? page[page.length - 1].id : null });
}
gamesRouter.get('/mine', requireRegistered, asyncRoute(async (req, res) => { await listGames(req, res, true); }));
gamesRouter.get('/archive', requireRegistered, asyncRoute(async (req, res) => { await listGames(req, res, false); }));

async function getPgnData(id: number): Promise<{ game: PgnGame; moves: PgnMove[]; mode: string } | null> {
  const game = await prisma.game.findUnique({
    where: { id },
    include: {
      participants: { include: { user: true } },
      moves: { orderBy: [{ ply: 'asc' }] },
    },
  });

  if (game) {
    return {
      mode: game.mode,
      game: {
        id: game.id,
        mode: game.mode as GameMode,
        shuffledRank: game.startLayout === 'shuffled' ? game.shuffledRank : null,
        rulesVersion: game.rulesVersion,
        result: normalizedResult({status:game.status as GameSummary['status'],result:game.result as GameSummary['result'],reason:game.reason as GameSummary['reason']}),
        reason: game.reason,
        baseMin: game.baseMin,
        incSec: game.incSec,
        noClock: game.noClock,
        startedAt: game.startedAt,
        endedAt: game.endedAt,
        participants: game.participants.map((p) => ({
          username: playerIdentity(p.user).username,
          team: p.team,
          color: p.color,
          boardIndex: p.boardIndex,
          moveSlot: p.moveSlot,
          ratingBefore: p.ratingBefore,
        })),
      },
      moves: game.moves.map((m) => ({
        boardIndex: m.boardIndex,
        ply: m.ply,
        from: m.from,
        to: m.to,
        promotion: m.promotion,
        dropPiece: m.dropPiece,
      })),
    };
  }

  // Если партии нет в БД (например, in-memory демо-партия ботов на TV), берём из памяти
  const active = gamesManager.getActive(id);
  if (!active) return null;
  const tg = active.engine as TeamGame;
  const historyMoves = tg.chess ? tg.chess.history({ verbose: true }) : [];

  return {
    mode: active.mode,
    game: {
      id: active.id,
      mode: active.mode,
      result: active.result,
      reason: active.reason,
      baseMin: active.timeControl.baseMin,
      incSec: active.timeControl.incSec,
      noClock: active.timeControl.kind === 'none',
      startedAt: new Date(active.startedAt),
      endedAt: new Date(),
      participants: active.participants.map((p) => ({
        username: p.username,
        team: p.team,
        color: p.color,
        boardIndex: p.boardIndex,
        moveSlot: p.moveSlot,
        ratingBefore: p.ratingBefore,
      })),
    },
    moves: historyMoves.map((m, i) => ({
      boardIndex: 0,
      ply: i + 1,
      from: m.from,
      to: m.to,
      promotion: (m.promotion as string) ?? null,
      dropPiece: null,
    })),
  };
}

/** PGN партии: скачивание/анализ во внешних движках */
gamesRouter.get('/:id/pgn', requireRegistered, asyncRoute(async (req, res) => {
  const id = parseInt(String(req.params.id), 10);
  if (!Number.isFinite(id)) return void res.status(400).json({ error: 'Некорректный id' });
  const data = await getPgnData(id);
  if (!data) return void res.status(404).json({ error: 'Партия не найдена' });
  if (data.mode === 'duo-clash' || isMultiplayer(data.mode as GameMode)) return void res.status(404).json({ error: 'Для этой формы доски используйте встроенный повтор' });

  const boardQuery = req.query.board !== undefined ? parseInt(String(req.query.board), 10) : undefined;
  const pgn = buildPgn(data.game, data.moves, boardQuery);

  if (String(req.query.download ?? '') === '1') {
    const filename = boardQuery !== undefined ? `kaissa-game-${id}-board-${boardQuery + 1}.pgn` : `kaissa-game-${id}.pgn`;
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  }
  res.type('application/x-chess-pgn').send(pgn);
}));

// A personal score receipt, not guest access to the club archive. The session
// user is the only identity input; no moves, opponents or private profiles.
gamesRouter.get('/:id/my-guest-result', asyncRoute(async (req, res) => {
  res.set('Cache-Control', 'private, no-store').vary('Cookie');
  const viewer = await currentUser(req);
  if (!viewer) return void res.status(401).json({ error: 'Не авторизован' });
  const rawId = String(req.params.id);
  const id = Number(rawId);
  const missing = () => res.status(404).json({ error: 'Нет сохранённого результата' });
  if (!/^[1-9]\d{0,9}$/.test(rawId) || id > 2147483647 || viewer.isBot) return void missing();

  const row = await prisma.gameParticipant.findFirst({
    where: {
      gameId: id, userId: viewer.id, wasGuest: true,
      game: { mode: 'four-player', status: 'finished', result: 'ffa', startLayout: 'standard', ratingKind: 'guest' },
      place: { gte: 1, lte: 4 },
      guestRatingBefore: { not: null }, guestRatingAfter: { not: null },
    },
    select: { place: true, guestRatingBefore: true, guestRatingAfter: true },
  });
  if (row?.place == null || row.guestRatingBefore == null || row.guestRatingAfter == null) return void missing();
  res.json({ ownerId: viewer.id, gameId: id, place: row.place, before: row.guestRatingBefore, after: row.guestRatingAfter } satisfies GuestMatchReceipt);
}));

/** Мгновенное получение актуального состояния активной игры (HTTP fallback / initial render) */
gamesRouter.get('/:id/state', asyncRoute((req, res) => {
  const id = parseInt(String(req.params.id), 10);
  if (!Number.isFinite(id)) return void res.status(400).json({ error: 'Некорректный id' });
  const g = gamesManager.getActive(id);
  if (!g) return void res.status(404).json({ error: 'Партия не активна' });
  res.json({ state: gamesManager.toGameState(g) });
}));

/** Прокси для анализа на Lichess через их API https://lichess.org/api/import */
gamesRouter.post('/:id/lichess-import', requireRegistered, asyncRoute(async (req, res) => {
  const id = parseInt(String(req.params.id), 10);
  if (!Number.isFinite(id)) return void res.status(400).json({ error: 'Некорректный id' });
  const data = await getPgnData(id);
  if (!data) return void res.status(404).json({ error: 'Партия не найдена' });

  if (data.mode === 'duo-clash' || data.mode === 'bughouse' || isMultiplayer(data.mode as GameMode)) {
    return void res.status(400).json({ error: 'Используйте встроенный плеер для просмотра этой партии' });
  }

  const pgn = buildPgn(data.game, data.moves);

  try {
    const boardIdx = parseInt(String(req.query.board ?? '0'), 10);
    // Для багхауса в PGN две партии, разделенные \n\n[Event
    let pgnToSend = pgn;
    if (data.mode === 'bughouse') {
      const parts = pgn.split(/\n(?=\[Event )/);
      pgnToSend = parts[boardIdx] || parts[0];
    }
    const form = new URLSearchParams();
    form.append('pgn', pgnToSend);

    const lichessRes = await fetch('https://lichess.org/api/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    if (!lichessRes.ok) {
      const errTxt = await lichessRes.text();
      return void res.status(502).json({ error: 'Lichess API import error', details: errTxt });
    }
    const lichessData = (await lichessRes.json()) as { url: string };
    res.json({ url: lichessData.url });
  } catch (e: any) {
    res.status(500).json({ error: 'Ошибка отправки на Lichess: ' + e.message });
  }
}));

/** Одна партия (для replay) */
gamesRouter.get('/:id', requireRegistered, asyncRoute(async (req, res) => {
  const id = parseInt(String(req.params.id), 10);
  if (!Number.isFinite(id)) return void res.status(400).json({ error: 'Некорректный id' });
  const game = await prisma.game.findUnique({
    where: { id },
    include: {
      participants: { include: { user: true } },
      moves: { orderBy: [{ boardIndex: 'asc' }, { ply: 'asc' }] },
    },
  });
  if (!game) return void res.status(404).json({ error: 'Партия не найдена' });
  res.json({
    game: dbGameToSummary(game),
    ...(game.clash ? { clash: game.clash } : {}),
    moves: game.moves.map((m) => ({
      boardIndex: m.boardIndex as 0 | 1,
      ply: m.ply,
      userId: m.userId,
      from: m.from,
      to: m.to,
      promotion: (m.promotion as string | null) ?? undefined,
      dropPiece: (m.dropPiece as string | null) ?? undefined,
      fenAfter: m.fenAfter,
      clocksAfter: m.clocksAfter ? (JSON.parse(m.clocksAfter) as [number, number]) : null,
    })),
  });
}));

/** Реванш: создать лобби реванша */
gamesRouter.get('/:id/rematch', requireAuth, asyncRoute(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = await currentUser(req);
  if (!user) return void res.status(401).json({ error: 'Не авторизован' });
  if (!expectedPlayerMatches(req, user.id)) return void res.status(403).json({ error: 'Сессия изменилась. Обновите страницу' });
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647) return void res.status(404).json({ error: 'Партия не найдена' });
  const game = await prisma.game.findUnique({ where: { id }, select: {
    status: true, participants: { select: { userId: true, user: { select: { isBot: true, isArchived: true } } } },
  } });
  if (!game || game.status === 'active' || !game.participants.some(p => p.userId === user.id)) {
    return void res.status(404).json({ error: 'Партия не найдена' });
  }
  if (game.participants.some(p => p.user.isArchived)) {
    return void res.status(409).json({ error: 'Реванш недоступен. Один из игроков удалён.' });
  }
  const bots = game.participants.filter(p => p.user.isBot).length;
  res.json(lobbies.rematchProgress(id, user.id, game.participants.length - bots, bots));
}));

gamesRouter.post('/:id/rematch', requireAuth, asyncRoute(async (req, res) => {
  const user = await currentUser(req);
  if (!user) return void res.status(401).json({ error: 'Не авторизован' });
  if (!expectedPlayerMatches(req, user.id)) return void res.status(403).json({ error: 'Сессия изменилась. Обновите страницу' });
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647) return void res.status(404).json({ error: 'Партия не найдена' });
  const game = await prisma.game.findUnique({ where: { id }, include: { participants: true } });
  if (!game) return void res.status(404).json({ error: 'Партия не найдена' });
  if (!game.participants.some((p) => p.userId === user.id)) {
    return void res.status(403).json({ error: 'Вы не участник партии' });
  }
  if (game.status === 'active') return void res.status(409).json({ error: 'Дождитесь завершения партии' });
  const activeId = gamesManager.activeGameOf(user.id);
  if (activeId !== null) return void res.status(409).json({ error: 'Сначала завершите текущую партию' });
  const players = await gamesManager.rematchPlayers(id);
  if (!players) return void res.status(409).json({ error: 'Реванш недоступен. Один из игроков удалён.' });
  try {
    const r = await lobbies.rematch(user.id, players, {
      gameId: id,
      mode: game.mode as GameMode,
      startLayout: game.startLayout === 'shuffled' ? 'shuffled' : 'standard',
      timeControl: game.noClock
        ? { kind: 'none', baseMin: 0, incSec: 0 }
        : { kind: 'clock', baseMin: game.baseMin, incSec: game.incSec },
      replace: typeof req.body?.replace === 'string' ? req.body.replace : undefined,
    });
    if (!r) return void res.status(409).json({ error: 'Не удалось создать лобби' });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ lobbyId: r.lobbyId });
  } catch (e) {
    if (e instanceof TableAdmissionError) return void res.status(409).json(e.admission);
    throw e;
  }
}));

// ---------------- Вспомогательные ----------------

type DbGame = {
  startLayout?: string | null;
  shuffledRank?: string | null;
  ratingKind?: string | null;
  endBoardIndex?: number | null;
  id: number;
  rulesVersion?: number | null;
  mode: string;
  status: string;
  result: string;
  reason: string | null;
  baseMin: number;
  incSec: number;
  noClock: boolean;
  startedAt: Date;
  endedAt: Date | null;
  participants: {
    wasGuest?: boolean;
    userId: number;
    team: number;
    color: string;
    boardIndex: number;
    moveSlot: number;
    ratingBefore: number;
    ratingAfter: number | null;
    guestRatingBefore?: number | null;
    guestRatingAfter?: number | null;
    seat?: number | null;
    score?: number | null;
    place?: number | null;
    outcome?: string | null;
    user: { username: string; isArchived?: boolean; isBot?: boolean; botLevel?: number | null };
  }[];
};

function dbGameToSummary(game: DbGame): GameSummary {
  const mode = game.mode as GameMode;
  const isMulti = isMultiplayer(mode);
  const colors = isMulti ? SEAT_COLORS[mode as MultiMode] : null;
  return {
    id: game.id,
    rulesVersion: game.rulesVersion,
    ...(game.startLayout === 'shuffled' ? { startLayout: 'shuffled' as const, shuffledRank: game.shuffledRank } : {}),
    ratingKind: game.ratingKind as GameSummary['ratingKind'],
    endBoardIndex: game.endBoardIndex,
    mode,
    status: game.status as 'active' | 'finished' | 'abandoned',
    result: normalizedResult({ status: game.status as GameSummary['status'], result: game.result as GameSummary['result'], reason: game.reason as GameSummary['reason'] }),
    reason: (game.reason as GameSummary['reason']) ?? null,
    timeControl: game.noClock
      ? { kind: 'none', baseMin: 0, incSec: 0 }
      : { kind: 'clock', baseMin: game.baseMin, incSec: game.incSec },
    participants: game.participants.map((p, idx) => {
      const seat = p.seat ?? (isMulti ? idx : undefined);
      return {
        userId: p.userId,
        ...playerIdentity(p.user),
        isGuest: p.wasGuest,
        isBot: p.user.isBot,
        botLevel: p.user.botLevel,
        team: p.team as 1 | 2 | 3 | 4,
        color: (p.color === 'b' ? 'b' : 'w') as 'w' | 'b',
        boardIndex: p.boardIndex as 0 | 1,
        moveSlot: p.moveSlot as 0 | 1,
        ratingBefore: p.ratingBefore,
        ratingAfter: p.ratingAfter,
        ...(p.guestRatingBefore != null && p.guestRatingAfter != null
          ? { guestRatingBefore: p.guestRatingBefore, guestRatingAfter: p.guestRatingAfter } : {}),
        ...(seat !== undefined ? { seat } : {}),
        ...(colors && seat !== undefined ? { multiColor: colors[seat] ?? 'red' } : {}),
        ...(p.score !== undefined ? { score: p.score } : {}),
        ...(p.place !== undefined ? { place: p.place } : {}),
        ...(p.outcome !== undefined ? { outcome: p.outcome } : {}),
      };
    }),
    startedAt: game.startedAt.toISOString(),
    endedAt: game.endedAt?.toISOString() ?? null,
  };
}
