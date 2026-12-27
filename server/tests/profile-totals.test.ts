import { afterEach, expect, it, vi } from 'vitest';
import { prisma } from '../src/prisma.js';
import { profileTotals } from '../src/ratings/profileTotals.js';

afterEach(() => {
  vi.restoreAllMocks();
});

it.each([
  { modeGames: 8, modeWins: 5, archivedGames: 9, archivedWins: 6, games: 9, wins: 6 },
  { modeGames: 8, modeWins: 5, archivedGames: 8, archivedWins: 2, games: 8, wins: 2 },
  { modeGames: 8, modeWins: 5, archivedGames: 7, archivedWins: 6, games: 8, wins: 3 },
  { modeGames: 9, modeWins: 1, archivedGames: 7, archivedWins: 6, games: 9, wins: 1 },
  { modeGames: 0, modeWins: 0, archivedGames: 0, archivedWins: 0, games: 8, wins: 3 },
])(
  'uses one player’s complete results for $modeGames mode games and $archivedGames archived games',
  async ({ games, wins, ...row }) => {
    const read = vi.spyOn(prisma, '$queryRaw').mockResolvedValue([row]);
    const totals = await profileTotals({ id: 17, wins: 3, draws: 1, losses: 4 });
    expect(totals).toEqual({ games, wins });
    expect(read).toHaveBeenCalledOnce();
    expect(read.mock.calls[0].slice(1)).toEqual([17, 17]);
  },
);
