import { describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';

vi.mock('../src/state.js', () => ({ gamesManager: {}, lobbies: {} }));
vi.mock('../src/auth/auth.js', () => ({ currentUser: vi.fn() }));
vi.mock('../src/prisma.js', () => ({ prisma: {} }));
vi.mock('../src/env.js', () => ({ env: { metricaMeasurementToken: '' } }));

import { makePublicAnalyticsHandler, type PublicAnalyticsDependencies } from '../src/analytics/publicMetrica.js';

const cid = '1234567890123456789';
const lobbyEvent = { area: 'lobby', id: 'L42', code: 'ABCDEF', event: 'lobby_view', clientId: cid, internal: true };
const gameEvent = { area: 'game', id: 42, event: 'game_view', clientId: cid, internal: true };

function fixture(token = 'fixture-token-only') {
  const lobby = { analyticsPublic: true, code: 'ABCDEF', started: false, rematchOf: null as number | null,
    mode: 'team', members: new Map([[7, {}]]) };
  const deps = {
    getLobby: vi.fn<PublicAnalyticsDependencies['getLobby']>(() => lobby),
    getActiveGame: vi.fn<PublicAnalyticsDependencies['getActiveGame']>(() => ({ analyticsPublic: true, mode: 'team' })),
    getViewer: vi.fn<PublicAnalyticsDependencies['getViewer']>(async () => ({ id: 7, isBot: false })),
    getGame: vi.fn<PublicAnalyticsDependencies['getGame']>(async () => ({ analyticsPublic: true, mode: 'team', status: 'active' })),
    isParticipant: vi.fn<PublicAnalyticsDependencies['isParticipant']>(async () => true),
    hasMove: vi.fn<PublicAnalyticsDependencies['hasMove']>(async () => true),
    send: vi.fn<PublicAnalyticsDependencies['send']>(async () => true),
  };
  const handler = makePublicAnalyticsHandler(token, deps);
  async function call(body: unknown, cookie: string | undefined = cid, headerOverrides: Record<string, string> = {}) {
    const headers: Record<string, string> = { origin: 'https://duochess.ru', 'x-duochess-analytics': '1',
      'sec-fetch-site': 'same-origin', ...headerOverrides };
    const req = { body, cookies: { _ym_uid: cookie }, get: (name: string) => headers[name] } as unknown as Request;
    const response = { setHeader: vi.fn(), sendStatus: vi.fn() };
    await handler(req, response as unknown as Response);
    expect(response.sendStatus).toHaveBeenCalledTimes(1);
    expect(response.sendStatus).toHaveBeenCalledWith(204);
  }
  const payloads = () => deps.send.mock.calls.map(([body]) => Object.fromEntries(body));
  return { deps, lobby, call, payloads };
}

describe('server public Metrica bridge', () => {
  it('is disabled without configuration and rejects invalid provenance, cookies and payloads', async () => {
    const off = fixture('');
    await off.call(gameEvent);
    expect(off.deps.send).not.toHaveBeenCalled();
    const f = fixture();
    await f.call(gameEvent, '999');
    await f.call(gameEvent, cid, { origin: 'https://example.test' });
    await f.call(gameEvent, cid, { 'sec-fetch-site': 'cross-site' });
    await f.call(gameEvent, cid, { 'x-duochess-analytics': '0' });
    await f.call({ ...gameEvent, url: '/game/SECRET' });
    await f.call({ ...gameEvent, id: -1 });
    expect(f.deps.getActiveGame).not.toHaveBeenCalled();
    expect(f.deps.send).not.toHaveBeenCalled();
  });

  it('fails closed for private, unknown, stale and demo objects', async () => {
    const f = fixture();
    f.lobby.analyticsPublic = false;
    await f.call(lobbyEvent);
    f.lobby.analyticsPublic = true;
    await f.call({ ...lobbyEvent, code: 'ZZZZZZ' });
    f.deps.getLobby.mockReturnValue(undefined);
    await f.call(lobbyEvent);
    f.deps.getActiveGame.mockReturnValue({ analyticsPublic: false, mode: 'team' });
    await f.call(gameEvent);
    f.deps.getActiveGame.mockReturnValue({ mode: 'team' });
    await f.call(gameEvent);
    f.deps.getActiveGame.mockReturnValue({ analyticsPublic: true, isDemo: true, mode: 'team' });
    await f.call(gameEvent);
    f.deps.getGame.mockResolvedValue({ analyticsPublic: false, mode: 'team', status: 'finished' });
    await f.call({ ...gameEvent, event: 'game_finished' });
    f.deps.getGame.mockResolvedValue(null);
    await f.call({ ...gameEvent, event: 'game_first_move' });
    expect(f.deps.send).not.toHaveBeenCalled();
  });

  it('uses only fixed page URLs, safe referrers and allowed modes; deduplicates goals', async () => {
    const f = fixture();
    await f.call(lobbyEvent);
    await f.call(lobbyEvent);
    await f.call(gameEvent);
    expect(f.payloads().map(p => [p.t, p.dl, p.ea ?? '', p.dr ?? ''])).toEqual([
      ['pageview', 'https://duochess.ru/lobby/public', '', 'https://duochess.ru/'],
      ['event', 'https://duochess.ru/lobby/public', 'lobby_joined', ''],
      ['pageview', 'https://duochess.ru/lobby/public', '', 'https://duochess.ru/'],
      ['pageview', 'https://duochess.ru/game/public', '', 'https://duochess.ru/'],
    ]);
    expect(f.payloads()[0].dt).toBe('Public lobby | DuoChess');
    expect(f.payloads()[3].dt).toBe('Public game | DuoChess');
    const serialized = JSON.stringify(f.payloads());
    expect(serialized).not.toContain('ABCDEF');
    expect(serialized).not.toContain('/lobby/L42');
    expect(serialized).not.toContain('/game/42');
    expect(f.payloads()[0].params).toBe(JSON.stringify({ mode: 'team' }));
    f.deps.getActiveGame.mockReturnValue({ analyticsPublic: true, mode: 'PRIVATE-FIXTURE' });
    await f.call({ ...gameEvent, internal: false });
    expect(f.payloads().at(-1)?.params).toBeUndefined();
    expect(f.payloads().at(-1)?.dr).toBe('');
  });

  it('requires membership and persisted moves/results for conversion goals', async () => {
    const f = fixture();
    f.deps.getViewer.mockResolvedValue(null);
    await f.call(lobbyEvent);
    await f.call({ ...gameEvent, event: 'game_first_move' });
    f.deps.getViewer.mockResolvedValue({ id: 7, isBot: false });
    f.deps.isParticipant.mockResolvedValue(false);
    await f.call({ ...gameEvent, event: 'game_first_move' });
    f.deps.isParticipant.mockResolvedValue(true);
    f.deps.hasMove.mockResolvedValue(false);
    await f.call({ ...gameEvent, event: 'game_first_move' });
    await f.call({ ...gameEvent, event: 'game_finished' });
    expect(f.deps.send).not.toHaveBeenCalled();
    f.deps.hasMove.mockResolvedValue(true);
    await f.call({ ...gameEvent, event: 'game_first_move' });
    await f.call({ ...gameEvent, event: 'game_first_move' });
    await f.call({ ...gameEvent, event: 'bughouse_first_drop' }); // wrong mode
    f.deps.getGame.mockResolvedValue({ analyticsPublic: true, mode: 'team', status: 'finished' });
    await f.call({ ...gameEvent, event: 'game_finished' });
    expect(f.payloads().map(p => p.ea)).toEqual(['game_first_move', 'game_finished']);
  });

  it('does not emit rematch goals before a public rematch starts', async () => {
    const f = fixture();
    await f.call({ ...lobbyEvent, event: 'rematch_started' });
    expect(f.deps.send).not.toHaveBeenCalled();
    f.lobby.rematchOf = 12;
    f.lobby.started = true;
    await f.call({ ...lobbyEvent, event: 'rematch_started' });
    expect(f.payloads().map(p => p.ea)).toEqual(['rematch_started']);
  });
});
