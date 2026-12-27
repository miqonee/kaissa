import { afterEach, describe, expect, it, vi } from 'vitest';
import { profileCopy } from 'shared/figures';
import { prisma } from '../src/prisma.js';
import { env } from '../src/env.js';
import { guestPreview, recordGuestRematch } from '../src/collection/guest.js';
import { showcase } from '../src/collection/public.js';
import { qualifiesForPiece } from '../src/collection/rules.js';

const row = {
  userId: 7,
  gameId: 2,
  showPiece: true,
  dismissedAt: null,
  claimedAt: null,
  rematchedAt: null,
  offeredAt: new Date(),
};
const game = {
  mode: 'crazyhouse',
  status: 'finished',
  endedAt: new Date(),
  reason: 'checkmate',
  ratingKind: 'guest',
};
const percent = env.guestPiecePercent;
afterEach(() => {
  vi.restoreAllMocks();
  env.guestPiecePercent = percent;
});

describe('temporary guest pawn', () => {
  it('uses the ordinary game rules even at a table with bots', () => {
    expect(qualifiesForPiece({ ...game, ratingKind: 'bots' }, 4, true)).toBe(true);
    expect(qualifiesForPiece(game, 4, false)).toBe(false);
    expect(qualifiesForPiece({ ...game, status: 'abandoned' }, 45, true)).toBe(false);
    expect(qualifiesForPiece({ ...game, reason: 'resign' }, 9, true)).toBe(false);
    expect(qualifiesForPiece({ ...game, reason: 'resign' }, 10, true)).toBe(true);
    expect(qualifiesForPiece({ ...game, ratingKind: 'early-resign' }, 12, true)).toBe(false);
  });

  it('does not enroll with no personal move and checks the guest again under lock', async () => {
    vi.spyOn(prisma.guestOffer, 'findUnique').mockResolvedValue(null);
    const participation = { game: { ...game, id: 1, _count: { moves: 18 }, moves: [] } };
    const ok = { game: { ...game, id: 2, _count: { moves: 18 }, moves: [{ id: 32 }] } };
    const read = vi
      .spyOn(prisma.gameParticipant, 'findMany')
      .mockResolvedValueOnce([participation] as never)
      .mockResolvedValue([participation, ok] as never);
    const upsert = vi.fn().mockResolvedValue(row);
    const tx = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValue([{ id: 7 }]),
      guestOffer: { upsert },
    };
    const locked = vi.spyOn(prisma, '$transaction').mockImplementation(async (run: any) => run(tx));
    env.guestPiecePercent = 100;
    expect(await guestPreview(7)).toBeNull();
    expect(locked).not.toHaveBeenCalled();
    expect(await guestPreview(7)).toBeNull();
    expect(upsert).not.toHaveBeenCalled();
    expect(await guestPreview(7)).toEqual({ userId: 7, gameId: 2 });
    expect(upsert).toHaveBeenCalledWith({
      where: { userId: 7 },
      update: {},
      create: { userId: 7, gameId: 2, showPiece: true },
    });
    expect(read).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ userId: 7 }) }),
    );
  });

  it('never rolls a new variant or reopens a dismissed or claimed invitation', async () => {
    const read = vi.spyOn(prisma.gameParticipant, 'findMany');
    vi.spyOn(prisma.guestOffer, 'findUnique')
      .mockResolvedValueOnce({ ...row, showPiece: false })
      .mockResolvedValueOnce({ ...row, dismissedAt: new Date() })
      .mockResolvedValueOnce({ ...row, claimedAt: new Date() })
      .mockResolvedValueOnce(row);
    for (let i = 0; i < 3; i++) expect(await guestPreview(7)).toBeNull();
    env.guestPiecePercent = 0;
    expect(await guestPreview(7)).toEqual({ userId: 7, gameId: 2 });
    expect(read).not.toHaveBeenCalled();
  });

  it('attributes only the first started rematch of the original game to actual players', async () => {
    const update = vi.spyOn(prisma.guestOffer, 'updateMany').mockResolvedValue({ count: 1 });
    await recordGuestRematch(2, [7, 9]);
    expect(update).toHaveBeenCalledWith({
      where: { userId: { in: [7, 9] }, gameId: 2, rematchedAt: null },
      data: { rematchedAt: expect.any(Date) },
    });
  });
});

describe('public achievement summaries', () => {
  it('deduplicates earned levels, respects pins and never advertises an unearned piece', () => {
    const c = showcase(
      1,
      [5, 1, 1, 15],
      [
        { id: 1, grade: 2 },
        { id: 1, grade: 1 },
        { id: 5, grade: 1 },
        { id: 6, grade: 3 },
        { id: 2, grade: 1 },
        { id: 16, grade: 0 },
        { id: 17, grade: 3 },
      ],
    );
    expect(c.pinned).toEqual([5, 1, 6]);
    expect(c.pieces).toHaveLength(4);
    const ru = profileCopy('player', 32, c.pieces, c.pinned, false, 1);
    expect(ru.description).toContain('4 из 16');
    expect(ru.image).toBe('/collection/v1/social/01-2.jpg');
    expect(profileCopy('player', 32, c.pieces, c.pinned, true, 16).image).toBe(
      '/collection/v1/social/05-1.jpg',
    );
    expect(profileCopy('player', 0, [], [], true, 16).image).toBeUndefined();
  });
});
