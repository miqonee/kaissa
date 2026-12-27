import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startCollectionBackfill } from '../src/collection/backfill.js';

const { readPage, collect } = vi.hoisted(() => ({ readPage: vi.fn(), collect: vi.fn() }));
vi.mock('../src/prisma.js', () => ({ prisma: { $queryRaw: readPage } }));
vi.mock('../src/collection/service.js', () => ({ collect }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  readPage.mockReset();
  collect.mockReset();
});

describe('collection history backfill', () => {
  it('continues past a failed final player on a full page', async () => {
    readPage
      .mockResolvedValueOnce(Array.from({ length: 16 }, (_, i) => ({ id: i + 1 })))
      .mockResolvedValueOnce([{ id: 17 }])
      .mockResolvedValue([]);
    collect.mockImplementation(async (id: number) => {
      if (id === 16) throw new Error('player sync failed');
    });

    startCollectionBackfill();
    await vi.advanceTimersByTimeAsync(45_000);
    expect(collect).toHaveBeenCalledTimes(16);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(collect).toHaveBeenLastCalledWith(17);
    expect(readPage.mock.calls.map(([, after]) => after)).toEqual([0, 16, 17]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps the cursor and cutoff on retry and resets the retry budget after a successful read', async () => {
    const transient = new Error('page read failed');
    readPage
      .mockRejectedValueOnce(transient)
      .mockRejectedValueOnce(transient)
      .mockResolvedValueOnce([{ id: 25 }])
      .mockRejectedValueOnce(transient)
      .mockResolvedValueOnce([{ id: 30 }])
      .mockResolvedValue([]);

    const cutoff = new Date();
    startCollectionBackfill();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(readPage).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(readPage.mock.calls.map(([, after]) => after)).toEqual([0, 0, 0, 25, 25, 30]);
    for (const [, , until] of readPage.mock.calls) expect(until).toEqual(cutoff);
    expect(collect.mock.calls).toEqual([[25], [30]]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stops after three unsuccessful attempts to fetch a page', async () => {
    readPage.mockRejectedValue(new Error('database unavailable'));
    startCollectionBackfill();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(readPage).toHaveBeenCalledTimes(3);
    expect(collect).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
