import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request } from 'express';

const f = vi.hoisted(() => ({ send: vi.fn(), game: vi.fn() }));
vi.mock('../src/prisma.js', () => ({ prisma: { game: { findUnique: f.game } } }));
vi.mock('../src/env.js', () => ({ env: { metricaMeasurementToken: 'test-token' } }));
vi.mock('../src/analytics/measurement.js', () => ({
  publicAnalyticsEnabled: true, origins: new Set(['https://duochess.ru']), sendMeasurement: f.send,
}));
import { sendCollectionGoal } from '../src/analytics/collectionMetrica.js';

const cid = '123456789';
function client(extra: Record<string, string> = {}, cookie = cid) {
  const headers: Record<string, string> = {
    origin: 'https://duochess.ru', 'sec-fetch-site': 'same-origin', 'x-duochess-metrica': cid, ...extra,
  };
  return { cookies: { _ym_uid: cookie }, get: (name: string) => headers[name],
    body: { username: 'secret', game: 42, card: 'do not send' } } as unknown as Request;
}

beforeEach(() => vi.resetAllMocks());
describe('collection measurements', () => {
  it('sends only five fixed events, with deck as the only seasonal parameter', async () => {
    const goals = ['collection_open', 'award_seen', 'year_open', 'year_last', 'year_share'] as const;
    for (const goal of goals) {
      const deck = goal.startsWith('year_') ? 'club' : undefined;
      await sendCollectionGoal(client(), goal, deck);
      expect(Object.fromEntries(f.send.mock.lastCall![0])).toEqual({
        tid: '113120948', ms: 'test-token', t: 'event', ea: goal, cid, et: expect.stringMatching(/^\d+$/),
        dl: 'https://duochess.ru' + (deck ? '/' : '/achievements'),
        ...(deck ? { params: JSON.stringify({ deck }) } : {}),
      });
    }
    expect(f.send).toHaveBeenCalledTimes(5);
    expect(f.game).not.toHaveBeenCalled();
  });

  it('rejects invalid eligibility and honours browser privacy controls', async () => {
    for (const [name, value] of Object.entries({
      origin: 'https://outside.test', 'sec-fetch-site': 'cross-site', 'x-duochess-metrica': '', dnt: '1', 'sec-gpc': '1',
    })) await sendCollectionGoal(client({ [name]: value }), 'collection_open');
    await sendCollectionGoal(client({}, '123'), 'collection_open');
    await sendCollectionGoal(client({ 'x-duochess-metrica': 'bad' }, 'bad'), 'award_seen');
    expect(f.send).not.toHaveBeenCalled();
  });

  it('checks game visibility for result ceremonies and contains delivery failures', async () => {
    const req = client({ 'x-duochess-award-game': '42' });
    await sendCollectionGoal(req, 'award_seen', undefined, 43);
    expect(f.game).not.toHaveBeenCalled();
    f.game.mockResolvedValueOnce({ analyticsPublic: false }).mockResolvedValueOnce({ analyticsPublic: true });
    await sendCollectionGoal(req, 'award_seen', undefined, 42);
    expect(f.send).not.toHaveBeenCalled();
    f.send.mockRejectedValueOnce(new Error('offline'));
    await sendCollectionGoal(req, 'award_seen', undefined, 42);
    expect(f.send).toHaveBeenCalledTimes(1);
    expect(f.send.mock.calls[0][0].get('ea')).toBe('award_seen');
  });
});
