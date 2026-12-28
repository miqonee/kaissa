import express from 'express';
import type { Server } from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  user: { findUnique: vi.fn(), findMany: vi.fn(), create: vi.fn(), delete: vi.fn(), update: vi.fn() },
  gameParticipant: { findFirst: vi.fn(), count: vi.fn(), updateMany: vi.fn() },
  gameMove: { findFirst: vi.fn(), updateMany: vi.fn() },
  game: { deleteMany: vi.fn() },
  ratingHistory: { deleteMany: vi.fn() },
  modeRating: { deleteMany: vi.fn() },
  $transaction: vi.fn(),
  $queryRaw: vi.fn(),
}));
const runtime = vi.hoisted(() => ({
  gamesManager: { forgetArchivedGames: vi.fn() },
  lobbies: { reservation: vi.fn(), leave: vi.fn() },
  authEvents: { emit: vi.fn() },
}));
vi.mock('../src/state.js', () => runtime);
vi.mock('../src/prisma.js', () => ({ prisma: db }));
vi.mock('../src/auth/auth.js', () => ({
  authEvents: runtime.authEvents,
  currentUser: vi.fn(async () => ({ id: 1, isAdmin: true })),
  requireAdmin: (_req: unknown, _res: unknown, next: () => void) => next(),
}));
import { adminRouter } from '../src/admin/adminRouter.js';

let server: Server;
let url: string;
beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/admin', adminRouter);
  server = await new Promise<Server>(resolve => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  const address = server.address() as { port: number };
  url = `http://127.0.0.1:${address.port}/api/admin/users`;
});
afterAll(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
beforeEach(() => {
  vi.clearAllMocks();
  db.user.findUnique.mockResolvedValue({ id: 2, username: 'Guest_example', isBot: false, isGuest: true });
  db.$transaction.mockImplementation(async work => typeof work === 'function' ? work(db) : Promise.all(work));
  db.$queryRaw.mockResolvedValue([{ username: 'Guest_example', isBot: false }]);
  db.user.create.mockResolvedValue({ id: 17 });
  db.gameParticipant.findFirst.mockResolvedValue(null);
  db.gameParticipant.count.mockResolvedValue(2);
});

describe('Guest account administration', () => {
  it('deletes a guest while preserving both games and the move-to-seat mapping', async () => {
    runtime.lobbies.reservation.mockReturnValueOnce({ lobby: { id: 'L3' } });
    const response = await fetch(`${url}/2`, { method: 'DELETE' });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, deletedGames: 0, preservedGames: 2 });
    expect(db.$queryRaw.mock.calls[0][0].join('')).toContain('FOR UPDATE');
    expect(db.game.deleteMany).not.toHaveBeenCalled();
    expect(db.user.create).toHaveBeenCalledWith({
      data: { username: expect.stringMatching(/^archive:/), isArchived: true }, select: { id: true },
    });
    const transfer = { where: { userId: 2 }, data: { userId: 17 } };
    expect(db.gameParticipant.updateMany).toHaveBeenCalledWith(transfer);
    expect(db.gameMove.updateMany).toHaveBeenCalledWith(transfer);
    expect(db.user.delete).toHaveBeenCalledWith({ where: { id: 2 } });
    expect(runtime.gamesManager.forgetArchivedGames).toHaveBeenCalledWith(2);
    expect(runtime.lobbies.leave).toHaveBeenCalledWith('L3', 2);
    expect(runtime.authEvents.emit).toHaveBeenCalledWith('changed', 2);
  });
  it('does not create an archive identity for an empty account', async () => {
    db.gameParticipant.count.mockResolvedValue(0);
    expect((await fetch(`${url}/2`, { method: 'DELETE' })).status).toBe(200);
    expect(db.user.create).not.toHaveBeenCalled();
    expect(db.user.delete).toHaveBeenCalledOnce();
  });
  it('refuses deletion during an active game without touching the session', async () => {
    db.gameParticipant.findFirst.mockResolvedValue({ id: 15 });
    expect((await fetch(`${url}/2`, { method: 'DELETE' })).status).toBe(409);
    expect(db.user.create).not.toHaveBeenCalled();
    expect(db.user.delete).not.toHaveBeenCalled();
    expect(runtime.authEvents.emit).not.toHaveBeenCalled();
  });
  it.each(['1', '2x', '-2', '2147483648'])('rejects self-deletion and invalid IDs (%s)', async id => {
    expect((await fetch(`${url}/${id}`, { method: 'DELETE' })).status).toBe(400);
    expect(db.$transaction).not.toHaveBeenCalled();
  });
  it('rejects missing or already archived identities', async () => {
    db.$queryRaw.mockResolvedValue([]);
    expect((await fetch(`${url}/2`, { method: 'DELETE' })).status).toBe(404);
    expect(db.user.delete).not.toHaveBeenCalled();
  });
  it('resets a guest’s statistics', async () => {
    const response = await fetch(`${url}/2/reset`, { method: 'POST' });
    expect(response.status).toBe(200);
    expect(db.user.update).toHaveBeenCalledWith({ where: { id: 2 }, data: { rating: 1200, wins: 0, losses: 0, draws: 0 } });
  });
  it.each(['DELETE', 'POST'])('still protects actual system bots (%s)', async method => {
    db.$queryRaw.mockResolvedValue([{ isBot: true }]);
    db.user.findUnique.mockResolvedValue({ id: 2, isBot: true, isGuest: false });
    const response = await fetch(`${url}/2${method === 'POST' ? '/reset' : ''}`, { method });
    expect(response.status).toBe(400);
    expect(db.user.delete).not.toHaveBeenCalled();
    expect(db.game.deleteMany).not.toHaveBeenCalled();
    expect(db.user.update).not.toHaveBeenCalled();
  });
  it('includes the guest marker in the account list', async () => {
    db.user.findMany.mockResolvedValue([{ id: 2, isGuest: true, createdAt: new Date(), _count: { participations: 0 } }]);
    const response = await fetch(url);
    expect(await response.json()).toMatchObject({ users: [{ id: 2, isGuest: true }] });
  });
});
