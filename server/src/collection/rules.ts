import {
  GAME_MODES,
  PIECES,
  hasPockets,
  isFreeForAll,
  lobbyCapacity,
  type GameMode,
  type PieceProgress,
  type YearReview,
} from 'shared';

const day = 86_400_000;
type Player = {
  userId: number;
  team: number;
  place: number | null;
  ratingBefore: number;
  user: { isBot: boolean };
};
type Move = {
  userId: number;
  boardIndex: number;
  from: string;
  to: string;
  dropPiece: string | null;
  promotion: string | null;
};
export type Match = {
  id: number;
  mode: string;
  status: string;
  result: string;
  reason: string | null;
  ratingKind: string | null;
  startedAt: Date;
  endedAt: Date | null;
  noClock: boolean;
  baseMin: number;
  incSec: number;
  endBoardIndex: number | null;
  participants: Player[];
  moves: Move[];
};
type Counts = Record<string, number>;
export function initialProgress() {
  return {
    games: 0,
    moves: 0,
    wins: 0,
    teamGames: 0,
    pairWins: 0,
    promotions: 0,
    speedWins: 0,
    winStreak: 0,
    knightPasses: 0,
    rematchWins: 0,
    arenaWins: 0,
    weekStreak: 0,
    upsets: 0,
    dropMates: 0,
    byYear: {} as Counts,
    modeWins: {} as Counts,
    pairs: {} as Counts,
    streak: 0,
    week: -1,
    weeks: 0,
    loss: null as { sides: string; end: number } | null,
  };
}
export type Progress = ReturnType<typeof initialProgress>;
export function levels(p: Progress) {
  const pieces: PieceProgress[] = [];
  for (const { id, goals, key } of PIECES) {
    const parts =
      key === 'modeWins'
        ? GAME_MODES.map((m) => p.modeWins[m] ?? 0)
        : key === 'complete'
          ? pieces.map((a) => a.grade)
          : null;
    const value = key === 'complete' || key === 'modeWins' ? Math.min(...parts!) : p[key];
    const grade = goals.filter((n) => n <= value).length;
    const next = goals[Math.min(2, grade)];
    pieces.push({
      id,
      grade,
      current: parts ? parts.filter((n) => n >= next).length : value,
      required: parts?.length ?? next,
    });
  }
  return pieces;
}

// Reconstruct the unpromoted knights only. A knight from a promotion goes back
// into the partner's pocket as a pawn. Moves are ordered across both boards.
export function knightPasses(moves: Move[], uid: number, initial: string[]) {
  const boards = [new Set(initial), new Set(initial)];
  let count = 0;
  for (const m of moves) {
    const knights = boards[m.boardIndex];
    if (!knights) continue;
    if (knights.delete(m.to) && m.userId === uid && !m.dropPiece) count++;
    const movedKnight = !m.dropPiece && knights.delete(m.from);
    if (m.dropPiece === 'n' || movedKnight) knights.add(m.to);
  }
  return count;
}

function inc(counts: Counts, id: number | string) {
  return (counts[id] = (counts[id] ?? 0) + 1);
}
export function annualStats(zone?: string) {
  let clock: Intl.DateTimeFormat | undefined;
  if (zone) {
    try {
      clock = new Intl.DateTimeFormat('sv-SE', {
        timeZone: zone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        hourCycle: 'h23',
      });
    } catch {
      /* Missing or unknown time zone disables only the night title. */
    }
  }
  return {
    clock,
    nights: new Set<string>(),
    nightGames: 0,
    pocketGames: 0,
    mateDays: new Set<number>(),
    rematches: 0,
    upsetGames: 0,
    arenaGames: 0,
    fast: 0,
    partners: {} as Counts,
    modes: {} as Counts,
  };
}
type Year = ReturnType<typeof annualStats>;

export function countMatch(
  p: Progress,
  g: Match & { shuffledRank?: string | null },
  uid: number,
  year?: Year,
): boolean {
  const prev = p.loss;
  p.loss = null; // An intervening game, even an abandoned one, breaks a rematch.
  const mode = g.mode as GameMode;
  if (
    !GAME_MODES.includes(mode) ||
    g.status !== 'finished' ||
    !g.endedAt ||
    g.ratingKind === 'bots' ||
    g.ratingKind === 'early-resign' ||
    (g.reason === 'resign' && g.moves.length < 10) ||
    g.participants.length !== lobbyCapacity(mode) ||
    g.participants.some((a) => a.user.isBot)
  )
    return false;
  const me = g.participants.find((a) => a.userId === uid);
  const own = g.moves.filter((m) => m.userId === uid);
  if (!me || !own.length) return false;
  const arena = isFreeForAll(mode);
  const won = arena ? me.place === 1 : g.result === (me.team === 1 ? '1-0' : '0-1');
  const allies = g.participants.filter((a) => a.team === me.team);
  const foes = g.participants.filter((a) => a.team !== me.team);
  const partner = !arena && allies.find((a) => a !== me);
  const ids = (players: Player[]) =>
    players
      .map((a) => a.userId)
      .sort((a, b) => a - b)
      .join(',');
  const sides = `${mode}:${ids(allies)}/${ids(foes)}`;
  const elapsed = g.startedAt.getTime() - (prev?.end ?? 0);
  const rematch = !arena && prev?.sides === sides && elapsed >= 0 && elapsed <= 900_000;
  if (!arena && !won && (g.result === '0-1' || g.result === '1-0')) p.loss = { sides, end: g.endedAt.getTime() };
  const average = (players: Player[]) => players.reduce((n, a) => n + a.ratingBefore, 0) / players.length;
  const underdog =
    !arena &&
    g.ratingKind === 'rated' &&
    g.participants.every((a) => Number.isFinite(a.ratingBefore)) &&
    average(foes) - average(allies) >= 150;
  const fast = !g.noClock && g.baseMin * 60 + g.incSec * 40 <= 180;
  const week = Math.floor((g.endedAt.getTime() / day + 3) / 7);
  if (week !== p.week) {
    p.weeks = week === p.week + 1 ? p.weeks + 1 : 1;
    p.week = week;
    p.weekStreak = Math.max(p.weekStreak, p.weeks);
  }
  p.games++;
  inc(p.byYear, g.endedAt.getUTCFullYear());
  p.moves += own.length;
  p.promotions += own.filter((m) => m.promotion && !m.dropPiece).length;
  if (partner) p.teamGames++;
  if (mode === 'bughouse') {
    const rank = (g.shuffledRank ?? 'rnbqkbnr').toLowerCase();
    const knights = [...rank].flatMap((piece, i) =>
      piece === 'n' ? ['abcdefgh'[i] + '1', 'abcdefgh'[i] + '8'] : [],
    );
    p.knightPasses += knightPasses(g.moves, uid, knights);
  }
  if (won) {
    p.wins++;
    inc(p.modeWins, mode);
    p.winStreak = Math.max(p.winStreak, ++p.streak);
    if (arena) p.arenaWins++;
    if (partner) p.pairWins = Math.max(p.pairWins, inc(p.pairs, partner.userId));
    if (fast) p.speedWins++;
    if (underdog) p.upsets++;
    if (rematch) p.rematchWins++;
    if (hasPockets(mode) && g.reason === 'checkmate') {
      const board = mode === 'bughouse' ? g.endBoardIndex : 0;
      const last = g.moves.filter((m) => m.boardIndex === board).at(-1);
      if (last?.userId === uid && last.dropPiece) {
        p.dropMates++;
        year?.mateDays.add(Math.floor(g.endedAt.getTime() / day));
      }
    }
  } else p.streak = 0;
  if (year) {
    inc(year.modes, mode);
    if (partner) inc(year.partners, partner.userId);
    if (arena) year.arenaGames++;
    if (fast) year.fast++;
    if (underdog) year.upsetGames++;
    if (rematch) year.rematches++;
    if (hasPockets(mode)) year.pocketGames++;
    if (year.clock) {
      const [date, hour] = year.clock.format(g.startedAt).split(' ');
      if (+hour >= 22 || +hour < 4) {
        year.nightGames++;
        year.nights.add(String(Date.parse(date) - (+hour < 4 ? day : 0)));
      }
    }
  }
  return true;
}

export function titles(p: Progress, s: Year) {
  const result: YearReview['titles'] = [];
  if (p.games < 20) return result;
  const add = (id: number, value: number, total = p.games) => result.push({ id, value, total });
  if (s.pocketGames >= 10 && s.mateDays.size >= 3) add(1, s.mateDays.size, s.pocketGames);
  if (s.rematches >= 10 && 5 * p.rematchWins >= 3 * s.rematches) add(2, p.rematchWins, s.rematches);
  if (s.upsetGames >= 10 && 5 * p.upsets >= 2 * s.upsetGames) add(3, p.upsets, s.upsetGames);
  if (GAME_MODES.every((m) => s.modes[m] >= 5)) add(4, GAME_MODES.length);
  if (s.arenaGames >= 15 && p.arenaWins * 3 >= s.arenaGames) add(5, p.arenaWins, s.arenaGames);
  if (p.teamGames * 10 >= 7 * p.games && Object.values(s.partners).filter((n) => n >= 3).length >= 4)
    add(6, p.teamGames);
  if (p.weekStreak >= 12) add(7, p.weekStreak);
  if (s.nights.size >= 5 && s.nightGames * 2 >= p.games) add(8, s.nightGames);
  if (s.fast * 5 >= 3 * p.games) add(9, s.fast);
  return result;
}

export function seasonYear(now: Date) {
  const year = now.getUTCFullYear();
  if (now.getUTCMonth() === 11 && now.getUTCDate() >= 26) return year;
  if (now.getUTCMonth() === 0 && now.getUTCDate() <= 10) return year - 1;
  return null;
}
