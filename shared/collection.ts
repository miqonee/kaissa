import type { GameMode } from './index.js';

/** Stable IDs are persisted with grants and address the three artwork variants. */
export const PIECES = [
  { id: 1, key: 'games', tier: 0, goals: [1, 25, 100] },
  { id: 2, key: 'moves', tier: 0, goals: [100, 1000, 10000] },
  { id: 3, key: 'wins', tier: 0, goals: [1, 50, 200] },
  { id: 4, key: 'teamGames', tier: 0, goals: [5, 50, 250] },
  { id: 5, key: 'pairWins', tier: 1, goals: [3, 20, 50] },
  { id: 6, key: 'promotions', tier: 1, goals: [1, 10, 40] },
  { id: 7, key: 'speedWins', tier: 1, goals: [3, 25, 100] },
  { id: 8, key: 'winStreak', tier: 1, goals: [3, 7, 12] },
  { id: 9, key: 'knightPasses', tier: 2, goals: [5, 50, 150] },
  { id: 10, key: 'rematchWins', tier: 2, goals: [2, 10, 30] },
  { id: 11, key: 'arenaWins', tier: 2, goals: [1, 10, 30] },
  { id: 12, key: 'weekStreak', tier: 2, goals: [4, 12, 26] },
  { id: 13, key: 'upsets', tier: 3, goals: [3, 10, 30] },
  { id: 14, key: 'dropMates', tier: 3, goals: [1, 5, 15] },
  { id: 15, key: 'modeWins', tier: 4, goals: [1, 5, 15] },
  { id: 16, key: 'complete', tier: 4, goals: [1, 2, 3] },
] as const;

export type FigureLevel = { id: number; grade: number };
export type PieceProgress = FigureLevel & { current: number; required: number };
export type GuestPreview = { userId: number; gameId: number } | null;
export type ReviewDeck = 'personal' | 'club';
export type CollectionEvent =
  | { event: 'collection_open' }
  | { event: 'year_open' | 'year_last' | 'year_share'; year: number; deck: ReviewDeck; multiple: boolean };
export type ReviewStats = { opened: number; multiple: number; reachedLast: number; shared: number };
export type CollectionStats = {
  trackingSince: string | null;
  opened: number;
  returned: number;
  awarded: number;
  viewed: number;
  season: ({ year: number } & Record<ReviewDeck, ReviewStats>) | null;
};
export type AwardNotice = FigureLevel & { gameId: number };
export type PublicCollection = { userId: number; pinned: number[]; pieces: FigureLevel[] };
export type MyCollection = PublicCollection & {
  pieces: PieceProgress[];
  pending: AwardNotice[];
  moves: number;
  unarchivedGames: number;
  season: null | { year: number; step: number; hidden: boolean; expires: number; now: number };
};

export type YearReview = {
  year: number;
  games: number;
  recordedGames: number;
  moves: number;
  wins: number;
  bestStreak: number;
  teamGames: number;
  titles: { id: number; value: number; total: number }[];
  activeDays: number;
  hours: number[];
  knightPasses: number;
  duo: { username: string; games: number; wins: number } | null;
  rating: { mode: GameMode; games: number; start: number; end: number } | null;
};

export type ClubReview = {
  year: number;
  games: number;
  moves: number;
  humanMoves: number;
  players: number;
  modes: { mode: GameMode; games: number }[];
  record: { mode: GameMode; moves: number; day: string; minutes: number } | null;
};

export function seasonYear(now: Date) {
  const year = now.getUTCFullYear();
  if (now.getUTCMonth() === 11 && now.getUTCDate() >= 26) return year;
  if (now.getUTCMonth() === 0 && now.getUTCDate() <= 10) return year - 1;
  return null;
}
