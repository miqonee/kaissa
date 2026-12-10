import { createHmac } from 'node:crypto';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { GAME_MODES } from 'shared';
import { currentUser } from '../auth/auth.js';
import { env } from '../env.js';
import { prisma } from '../prisma.js';
import { gamesManager, lobbies } from '../state.js';

const origins = new Set(['https://duochess.ru', 'https://www.duochess.ru']);
const modes = new Set<string>(GAME_MODES);
const clientId = z.string().regex(/^[0-9]{1,20}$/);
const base = { clientId, internal: z.boolean() };
const bridgeEvent = z.discriminatedUnion('area', [
  z.object({
    ...base, area: z.literal('lobby'),
    id: z.string().regex(/^(?:L|AUTO_)[1-9][0-9]{0,9}$/),
    code: z.string().regex(/^[A-Z2-9]{6}$/),
    event: z.enum(['lobby_view', 'rematch_started']),
  }).strict(),
  z.object({
    ...base, area: z.literal('game'),
    id: z.number().int().positive().max(2147483647),
    event: z.enum(['game_view', 'game_first_move', 'game_finished', 'bughouse_first_drop', 'crazyhouse_first_drop']),
  }).strict(),
]);
type Area = 'lobby' | 'game';
type Goal = 'lobby_joined' | 'rematch_started' | 'game_first_move' | 'game_finished' | 'bughouse_first_drop' | 'crazyhouse_first_drop';
type Hit = 'pageview' | Goal;

type PublicLobby = {
  analyticsPublic: boolean; code: string; started: boolean; rematchOf: number | null;
  mode: string; members: ReadonlyMap<number, unknown>;
};
type ActiveGame = { analyticsPublic?: boolean; isDemo?: boolean; mode: string };
type StoredGame = { analyticsPublic: boolean; mode: string; status: string };
export type PublicAnalyticsDependencies = {
  getLobby: (id: string) => PublicLobby | undefined;
  getActiveGame: (id: number) => ActiveGame | undefined;
  getViewer: (req: Request) => Promise<{ id: number; isBot: boolean } | null>;
  getGame: (id: number) => Promise<StoredGame | null>;
  isParticipant: (gameId: number, userId: number) => Promise<boolean>;
  hasMove: (gameId: number, userId: number, drop: boolean) => Promise<boolean>;
  send: (body: URLSearchParams) => Promise<boolean>;
};

/** Never construct a third-party payload from a route, title, code, name, or client-supplied mode. */
function measurementBody(token: string, origin: string, id: string, area: Area, hit: Hit,
  mode: string, internal: boolean): URLSearchParams {
  const page = area === 'lobby' ? '/lobby/public' : '/game/public';
  const body = new URLSearchParams({
    tid: '113120948', cid: id, ms: token,
    t: hit === 'pageview' ? 'pageview' : 'event', dl: origin + page,
    et: String(Math.floor(Date.now() / 1000)),
  });
  if (hit === 'pageview') {
    body.set('dt', area === 'lobby' ? 'Public lobby | DuoChess' : 'Public game | DuoChess');
    body.set('dr', internal ? origin + '/' : '');
  } else {
    body.set('ea', hit);
  }
  if (modes.has(mode)) body.set('params', JSON.stringify({ mode }));
  return body;
}

export function makePublicAnalyticsHandler(token: string, deps: PublicAnalyticsDependencies) {
  // Process-local, bounded, keyed hashes only; never persist ClientID or object identifiers.
  const goalDedup = new Map<string, number>();
  const goalTtl = 24 * 60 * 60 * 1000;
  let inFlight = 0;
  async function sendGoal(origin: string, cid: string, area: Area, target: string,
    goal: Goal, mode: string): Promise<void> {
    const key = createHmac('sha256', token).update(JSON.stringify([cid, area, target, goal])).digest('hex');
    const now = Date.now();
    if ((goalDedup.get(key) ?? 0) > now) return;
    if (goalDedup.size >= 10000) {
      for (const [k, until] of goalDedup) {
        if (until <= now) goalDedup.delete(k);
      }
      while (goalDedup.size >= 10000) {
        const first = goalDedup.keys().next().value;
        if (first === undefined) break;
        goalDedup.delete(first);
      }
    }
    goalDedup.set(key, now + goalTtl);
    try {
      if (!await deps.send(measurementBody(token, origin, cid, area, goal, mode, false))) goalDedup.delete(key);
    } catch { goalDedup.delete(key); }
  }
  return async (req: Request, res: Response): Promise<void> => {
    res.setHeader('Cache-Control', 'no-store');
    const origin = req.get('origin') ?? '';
    const fetchSite = req.get('sec-fetch-site');
    const parsed = bridgeEvent.safeParse(req.body);
    if (!token || !origins.has(origin) || req.get('x-duochess-analytics') !== '1' ||
        (fetchSite !== undefined && fetchSite !== 'same-origin') || !parsed.success ||
        req.cookies?._ym_uid !== parsed.data.clientId || inFlight >= 24) {
      res.sendStatus(204);
      return;
    }
    const e = parsed.data;
    inFlight++;
    try {
      if (e.area === 'lobby') {
        const lobby = deps.getLobby(e.id);
        // Code is checked only on the first-party server to guard against reused lobby IDs.
        if (!lobby || lobby.analyticsPublic !== true || lobby.code !== e.code) return;
        const viewer = await deps.getViewer(req);
        if (!viewer || viewer.isBot || deps.getLobby(e.id) !== lobby ||
            lobby.analyticsPublic !== true || !lobby.members.has(viewer.id)) return;
        if (e.event === 'lobby_view') {
          if (await deps.send(measurementBody(token, origin, e.clientId, 'lobby', 'pageview', lobby.mode, e.internal))) {
            await sendGoal(origin, e.clientId, 'lobby', e.code + ':' + e.id, 'lobby_joined', lobby.mode);
          }
        } else if (lobby.started && lobby.rematchOf !== null) {
          await sendGoal(origin, e.clientId, 'lobby', e.code + ':' + e.id, 'rematch_started', lobby.mode);
        }
      } else if (e.event === 'game_view') {
        const game = deps.getActiveGame(e.id);
        if (game?.analyticsPublic !== true || game.isDemo) return;
        await deps.send(measurementBody(token, origin, e.clientId, 'game', 'pageview', game.mode, e.internal));
      } else {
        const game = await deps.getGame(e.id);
        if (game?.analyticsPublic !== true) return;
        const viewer = await deps.getViewer(req);
        if (!viewer || viewer.isBot || !await deps.isParticipant(e.id, viewer.id)) return;
        if (e.event === 'game_finished') {
          if (game.status !== 'finished' && game.status !== 'abandoned') return;
        } else {
          const drop = e.event !== 'game_first_move';
          if (e.event === 'bughouse_first_drop' && game.mode !== 'bughouse') return;
          if (e.event === 'crazyhouse_first_drop' && game.mode !== 'crazyhouse' && game.mode !== 'crazyhouse-team') return;
          if (!await deps.hasMove(e.id, viewer.id, drop)) return;
        }
        await sendGoal(origin, e.clientId, 'game', String(e.id), e.event, game.mode);
      }
    } catch {
      // Analytics is best effort. Do not log event payloads, cookies, or provider credentials.
    } finally {
      inFlight--;
      res.sendStatus(204);
    }
  };
}

export const publicAnalyticsEnabled = process.env.NODE_ENV === 'production' && Boolean(env.metricaMeasurementToken);
export const publicAnalyticsEvent = makePublicAnalyticsHandler(publicAnalyticsEnabled ? env.metricaMeasurementToken : '', {
  getLobby: id => lobbies.getById(id),
  getActiveGame: id => gamesManager.getActive(id),
  getViewer: currentUser,
  getGame: id => prisma.game.findUnique({ where: { id }, select: { analyticsPublic: true, mode: true, status: true } }),
  isParticipant: async (gameId, userId) => Boolean(await prisma.gameParticipant.findUnique({
    where: { gameId_userId: { gameId, userId } }, select: { id: true },
  })),
  hasMove: async (gameId, userId, drop) => Boolean(await prisma.gameMove.findFirst({
    where: { gameId, userId, ...(drop ? { dropPiece: { not: null } } : {}) }, select: { id: true },
  })),
  send: async body => {
    const response = await fetch('https://mc.yandex.ru/collect', {
      method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(3000),
    });
    try { await response.body?.cancel(); } catch { /* No response data is needed. */ }
    return response.ok;
  },
});
