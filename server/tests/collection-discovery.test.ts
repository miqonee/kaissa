import { afterEach, describe, expect, it, vi } from 'vitest';
import { profileCardData, profileCardPath, profileCopy, profileSchemaJson } from 'shared/figures';
import { prisma } from '../src/prisma.js';
import { env } from '../src/env.js';
import { guestPreview, prepareGuestOffer, recordGuestRematch } from '../src/collection/guest.js';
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
  finishedAt: new Date(),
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

  it('rejects short FFA resignations even when their result is last-standing', () => {
    for (const mode of ['three-player', 'four-player']) {
      const match = { ...game, mode, reason: 'last-standing', endedByResign: true };
      expect(qualifiesForPiece(match, 4, true)).toBe(false);
      expect(qualifiesForPiece(match, 10, true)).toBe(true);
      expect(qualifiesForPiece({ ...match, endedByResign: false }, 4, true)).toBe(true);
    }
  });

  it('skips ineligible games and checks the guest again under lock', async () => {
    vi.spyOn(prisma.guestOffer, 'findUnique').mockResolvedValue(null);
    const candidates = [
      { ...game, id: 1, endedByResign: true, plies: 3 },
      { ...game, id: 2, plies: 0 },
    ];
    const read = vi.spyOn(prisma, '$queryRaw').mockResolvedValueOnce([]).mockResolvedValue(candidates);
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
      create: { userId: 7, gameId: 2, finishedAt: game.endedAt, showPiece: true },
    });
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('never rolls a new variant or reopens a dismissed or claimed invitation', async () => {
    const read = vi.spyOn(prisma, '$queryRaw');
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

  it('shares in-flight checks with HTTP and records a fast rematch after enrollment', async () => {
    let finish!: (value: typeof row) => void;
    const find = vi.spyOn(prisma.guestOffer, 'findUnique').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }) as never,
    );
    const update = vi.spyOn(prisma.guestOffer, 'updateMany').mockResolvedValue({ count: 1 });
    const enrollment = prepareGuestOffer(7);
    const http = guestPreview(7);
    const rematch = recordGuestRematch(2, [7, 9]);
    await new Promise((resolve) => setImmediate(resolve));
    expect(update).not.toHaveBeenCalled();
    finish(row);
    expect(await http).toEqual(await enrollment);
    await rematch;
    expect(update).toHaveBeenCalledTimes(1);
    expect(find).toHaveBeenCalledTimes(1);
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
  it('versions public card artwork by visible stats and the ordered, earned display only', () => {
    const levels = [
      { id: 1, grade: 1, current: 13, required: 25 },
      { id: 1, grade: 2 },
      { id: 2, grade: 1 },
      { id: 3, grade: 1 },
      { id: 4, grade: 3 },
      { id: 5, grade: 0 },
    ];
    const data = profileCardData('A B', 58, 8, levels, [3, 5, 1, 1, 6, 4, 2], false);
    expect(data).toEqual({
      username: 'A B', games: 58, wins: 8, earned: 4, en: false,
      display: [{ id: 3, grade: 1 }, { id: 1, grade: 2 }, { id: 4, grade: 3 }],
    });
    const path = profileCardPath(data);
    expect(path).toBe('/players/A%20B/card.jpg?v=1-58-8-4-3-1-1-2-4-3');
    expect(profileCardPath({ ...data, en: true })).toBe(path.replace('card.jpg', 'card.en.jpg'));
    expect(profileCardPath({ ...data, display: [...data.display].reverse() })).not.toBe(path);
    expect(profileCardPath({ ...data, wins: 9 })).not.toBe(path);
    expect(profileCardPath({ ...data, games: 59 })).not.toBe(path);
    expect(profileCardPath({ ...data, earned: 5 })).not.toBe(path);
    expect(profileCardPath({ ...data, display: data.display.map((p) => ({ ...p, grade: 1 })) })).not.toBe(path);
  });

  it('only serializes the public identity, escaping script delimiters and dropping time of day', () => {
    const user = { username: 'Alice', createdAt: new Date('2025-11-02T03:42:11Z'), id: 937, isAdmin: true };
    const url = 'https://duochess.ru/players/Alice?lang=en';
    const description = "Alice · Pawn's journey </script>";
    const json = profileSchemaJson(user, url, 'en', 'Alice', description)!;
    expect(json).not.toContain('<');
    expect(JSON.parse(json)).toEqual([{
      '@context': 'https://schema.org', '@type': 'ProfilePage', url, inLanguage: 'en',
      name: 'Alice', description, dateCreated: '2025-11-02',
      mainEntity: { '@type': 'Person', name: 'Alice', url },
    }]);
  });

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
    const ru = profileCopy('player', 32, c.pieces, c.pinned, false, 1, 1);
    expect(ru.description).toContain('4 из 16');
    expect(ru.description).toContain('32 партии, 1 победа');
    expect(ru.image).toBe('/collection/v1/social/01-2.jpg');
    const general = profileCopy('player', 32, c.pieces, c.pinned, true, undefined, 1);
    expect(general.image).toBe('/players/player/card.en.jpg?v=1-32-1-4-5-1-1-2-6-3');
    expect(general.alt).toContain('32 games, 1 win.');
    expect(profileCopy('player', 32, c.pieces, c.pinned, true, 16, 1)).toEqual(general);
    expect(profileCopy('player', 0, [], [], true, 16, 0).image).toBe('/players/player/card.en.jpg?v=1-0-0-0');
    expect(profileCopy('player', 0, [], [], true, 16).image).toBeUndefined();
  });
});
