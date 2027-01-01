import { asyncRoute } from '../http/asyncRoute.js';
import { Router } from 'express';
import { z } from 'zod';
import type { CreateLobbyPayload } from 'shared';
import { GAME_MODES, supportsShuffledStart } from 'shared';
import { currentUser, expectedPlayerMatches, requireAuth } from '../auth/auth.js';
import { lobbies } from '../state.js';
import { TableAdmissionError } from './lobbies.js';

const createSchema = z.object({
  name: z.string().trim().min(1).max(40),
  mode: z.enum(GAME_MODES),
  assist: z.boolean().optional(),
  startLayout: z.enum(['standard', 'shuffled']).default('standard'),
  timeControl: z.union([
    z.object({ kind: z.literal('none'), baseMin: z.literal(0), incSec: z.literal(0) }),
    z.object({ kind: z.literal('clock'), baseMin: z.number().int().min(1).max(120), incSec: z.number().int().min(0).max(60) }),
  ]),
  private: z.boolean().optional().default(false),
  teamMode: z.enum(['auto', 'random', 'manual']).optional().default('auto'),
});

export const lobbyRouter = Router();

// Admission responses can contain codes or account-bound state. Do not cache them.
lobbyRouter.use((req, res, next) => {
  if (req.method !== 'GET') res.setHeader('Cache-Control', 'no-store');
  next();
});

/** Список открытых лобби */
lobbyRouter.get('/', asyncRoute((_req, res) => {
  const list = lobbies
    .publicList()
    .map((l) => l.summary());
  res.json({ lobbies: list });
}));

/** Создать лобби */
lobbyRouter.post('/', requireAuth, asyncRoute(async (req, res) => {
  const user = await currentUser(req);
  if (!user) return void res.status(401).json({ error: 'Не авторизован' });
  if (!expectedPlayerMatches(req, user.id)) return void res.status(403).json({ error: 'Сессия изменилась. Обновите страницу' });
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ error: 'Некорректные данные' });
  const payload = parsed.data as CreateLobbyPayload;
  if (payload.startLayout === 'shuffled' && !supportsShuffledStart(payload.mode)) return void res.status(400).json({ error: 'Этот режим не поддерживает случайную расстановку' });
  try {
    const { lobby, code } = lobbies.create(
      { uid: user.id, username: user.username, rating: user.modeRatings.find(r => r.mode === payload.mode)?.rating ?? 1200, isGuest: user.isGuest },
      payload, typeof req.body?.replace === 'string' ? req.body.replace : undefined,
    );
    res.status(201).json({ lobby: lobby.summary(), code });
  } catch (e) {
    if (e instanceof TableAdmissionError) return void res.status(409).json(e.admission);
    throw e;
  }
}));

/** Войти по коду (получить lobbyId) */
lobbyRouter.post('/join', requireAuth, asyncRoute(async (req, res) => {
  const user = await currentUser(req);
  if (!user) return void res.status(401).json({ error: 'Не авторизован' });
  if (!expectedPlayerMatches(req, user.id)) return void res.status(403).json({ error: 'Сессия изменилась. Обновите страницу' });
  const code = String(req.body?.code ?? '').trim().toUpperCase();
  if (!code) return void res.status(400).json({ error: 'Укажите код' });
  const lobby = lobbies.getByCode(code);
  if (!lobby) return void res.status(404).json({ error: 'Лобби с таким кодом не найдено' });
  const r = lobbies.join(lobby, { uid: user.id, username: user.username, rating: user.modeRatings.find(r => r.mode === lobby.mode)?.rating ?? 1200, isGuest: user.isGuest }, typeof req.body?.replace === 'string' ? req.body.replace : undefined, code);
  if (!r.ok) return void res.status(r.code === 'forbidden' ? 403 : 409).json(r);
  res.json({ lobby: lobby.summary() });
}));

/** Инфо о лобби по id (только чтение) */
lobbyRouter.get('/:id', asyncRoute(async (req, res) => {
  const lobby = lobbies.getById(String(req.params.id));
  if (!lobby || lobby.started) return void res.status(404).json({ error: 'Лобби не найдено' });
  if (lobby.private || lobby.rematchAudience) {
    res.setHeader('Cache-Control', 'no-store');
    const user = await currentUser(req);
    if (!user || !lobbies.mayJoinRematch(lobby, user.id) || (!lobby.rematchAudience && !lobby.members.has(user.id))) {
      return void res.status(404).json({ error: 'Лобби не найдено' });
    }
  }
  res.json({ lobby: lobby.summary() });
}));

/** Войти в лобби по id */
lobbyRouter.post('/:id/join', requireAuth, asyncRoute(async (req, res) => {
  const lobby = lobbies.getById(String(req.params.id));
  if (!lobby || lobby.started) return void res.status(404).json({ error: 'Лобби не найдено' });
  const user = await currentUser(req);
  if (!user) return void res.status(401).json({ error: 'Не авторизован' });
  if (!expectedPlayerMatches(req, user.id)) return void res.status(403).json({ error: 'Сессия изменилась. Обновите страницу' });
  const r = lobbies.join(lobby, { uid: user.id, username: user.username, rating: user.modeRatings.find(r => r.mode === lobby.mode)?.rating ?? 1200, isGuest: user.isGuest }, typeof req.body?.replace === 'string' ? req.body.replace : undefined);
  if (!r.ok) return void res.status(r.code === 'forbidden' ? 403 : 409).json(r);
  // A lobby can open in a new document. Apply the host's quick-play choice on admission.
  if (lobby.isQuick && typeof req.body?.assist === 'boolean') lobbies.setAssist(lobby.id, user.id, req.body.assist);
  res.json({ joined: true });
}));
