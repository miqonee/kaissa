/** Opt-in integration smoke. Refuses to run outside a fresh, local geo test database. */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import cookieParser from 'cookie-parser';
import express from 'express';
import jwt from 'jsonwebtoken';
import { Server } from 'socket.io';
import { io as client } from 'socket.io-client';
import { MultiChess } from 'shared';
import { adminRouter } from '../src/admin/adminRouter.js';
import { requireAuth } from '../src/auth/auth.js';
import { env } from '../src/env.js';
import { geographyVisit, writeGeographyStart } from '../src/geo/geography.js';
import { asyncRoute } from '../src/http/asyncRoute.js';
import { prisma } from '../src/prisma.js';
import { registerSocketHandlers } from '../src/socket/router.js';
import { gamesManager } from '../src/state.js';

const db = new URL(env.databaseUrl);
assert.equal(db.hostname, '127.0.0.1');
assert.equal(db.pathname, '/duochess_geo_test');
assert.ok(env.geoEdgeSecret.length >= 32);
assert.equal(await prisma.user.count(), 0);

const app = express();
app.use(cookieParser());
app.use('/api/admin', requireAuth, adminRouter);
app.post('/api/geography/visit', asyncRoute(geographyVisit));
const server = createServer(app);
const io = new Server(server);
registerSocketHandlers(io);
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const addr = server.address();
assert.ok(addr && typeof addr !== 'string');
const base = `http://127.0.0.1:${addr.port}`;
const admin = await prisma.user.create({ data: { username: 'geo_test_admin', isAdmin: true } });
const guest = await prisma.user.create({ data: { username: 'geo_test_guest', isGuest: true } });
const player = await prisma.user.create({ data: { username: 'geo_test_player' } });
const bot = await prisma.user.create({ data: { username: 'geo_test_bot', isBot: true } });
const ffaGuest = await prisma.user.create({ data: { username: 'geo_test_ffa_guest', isGuest: true } });
const ffaPlayer = await prisma.user.create({ data: { username: 'geo_test_ffa_player' } });
const cookie = (user: typeof guest) => 'kaissa_token=' + jwt.sign({ uid: user.id, username: user.username, sv: user.sessionVersion }, env.jwtSecret);
const visitPath = base + '/api/geography/visit';
const adminPath = base + '/api/admin/geography';
const header = (country: string, trusted = true) => ({ 'CF-IPCountry': country, ...(trusted ? { 'X-Duochess-Geo-Token': env.geoEdgeSecret } : {}) });
const sockets: ReturnType<typeof client>[] = [];
async function connect(user: typeof guest, country: string, trusted = true) {
  const socket = client(base, { transports: ['websocket'], reconnection: false, extraHeaders: { ...header(country, trusted), Cookie: cookie(user) } });
  sockets.push(socket);
  await new Promise<void>((resolve, reject) => { socket.once('connect', resolve); socket.once('connect_error', reject); });
  return socket;
}
const toPlayer = (user: typeof guest) => ({ uid: user.id, username: user.username, rating: 1200, isGuest: user.isGuest, isBot: user.isBot });
const timeControl = { kind: 'none' as const, baseMin: 0, incSec: 0 };

try {
  const visit = (country: string, trusted = true, marker = '') => fetch(visitPath, {
    method: 'POST', headers: { ...header(country, trusted), 'X-Duochess-Visit': '1', Cookie: marker },
  });
  const first = await visit('DE');
  assert.equal(first.status, 204);
  const marker = first.headers.get('set-cookie')?.split(';')[0];
  assert.equal(marker, 'kaissa_geo_visit=1');
  await visit('DE', true, marker);
  await visit('FR', false); // untrusted country must become unknown
  assert.equal((await fetch(adminPath)).status, 401);
  assert.equal((await fetch(adminPath, { headers: { Cookie: cookie(player) } })).status, 403);
  assert.equal((await fetch(adminPath + '?days=8', { headers: { Cookie: cookie(admin) } })).status, 400);

  const classic = await gamesManager.createGame({ mode: 'crazyhouse', timeControl, team1: [toPlayer(guest)], team2: [toPlayer(player)] });
  const a = await connect(guest, 'KZ');
  const b = await connect(player, 'GB');
  const step = (socket: typeof a, gameId: number, from: string, to: string) =>
    socket.timeout(3000).emitWithAck('game:move', { gameId, boardIndex: 0, from, to });
  assert.equal((await step(a, classic, 'e2', 'e6')).ok, false);
  assert.equal((await step(a, classic, 'e2', 'e4')).ok, true);
  assert.equal((await step(b, classic, 'e7', 'e5')).ok, true);
  a.disconnect();
  const a2 = await connect(guest, 'PL');
  assert.equal((await step(a2, classic, 'g1', 'f3')).ok, true);

  // Both humans move before the bot's turn; bot also cannot pass the database guard.
  const ffa = await gamesManager.createGame({ mode: 'three-player', timeControl,
    team1: [], team2: [], seats: [toPlayer(ffaGuest), toPlayer(ffaPlayer), toPlayer(bot)] });
  const c = await connect(ffaGuest, 'US');
  const d = await connect(ffaPlayer, 'FR', false);
  const multi = async (socket: typeof a) => {
    const engine = gamesManager.getActive(ffa)?.engine;
    assert.ok(engine instanceof MultiChess);
    const [from, targets] = [...engine.legalMoves()][0];
    return socket.timeout(3000).emitWithAck('game:multi-move', { gameId: ffa, from, to: targets[0] });
  };
  assert.equal((await multi(c)).ok, true);
  assert.equal((await multi(d)).ok, true);
  await writeGeographyStart({ gameId: ffa, userId: bot.id, country: 'JP', day: new Date() });
  const expected = {
    DE: [1, 0], GB: [0, 1], KZ: [0, 1], US: [0, 1], ZZ: [1, 1],
  };
  for (let n = 0; n < 50; n++) {
    const res = await fetch(adminPath + '?days=7', { headers: { Cookie: cookie(admin) } });
    assert.equal(res.status, 200);
    const out = await res.json() as { enabled: boolean; countries: { country: string; visits: number; starts: number }[] };
    assert.equal(out.enabled, true);
    const found = Object.fromEntries(out.countries.map((row: { country: string; visits: number; starts: number }) =>
      [row.country, [row.visits, row.starts]]));
    if (out.countries.reduce((sum: number, row: { starts: number }) => sum + row.starts, 0) >= 4) {
      assert.deepEqual(found, expected);
      const d = new Date(); d.setUTCHours(0, 0, 0, 0);
      await Promise.all([writeGeographyStart({ gameId: classic, userId: guest.id, country: 'PL', day: d }),
        writeGeographyStart({ gameId: ffa, userId: ffaPlayer.id, country: 'FR', day: d })]);
      assert.deepEqual(Object.fromEntries((await prisma.geographyDay.findMany()).map(row => [row.country, [row.visits, row.starts]])), expected);
      console.log('OK: visit dedup, RBAC, guest and registered moves, FFA3, reconnect, unknown country, bot exclusion');
      break;
    }
    if (n === 49) assert.fail('Timed out waiting for move aggregates');
    await new Promise(resolve => setTimeout(resolve, 40));
  }
} finally {
  for (const socket of sockets) socket.disconnect();
  await new Promise<void>(resolve => io.close(() => resolve()));
  await prisma.$disconnect();
}

// The smoke owns this process; app-level interval timers intentionally persist.
process.exit(0);
