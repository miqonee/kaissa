// Run against a disposable local database and server only.
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { io } from 'socket.io-client';
import jwt from 'jsonwebtoken';

const base = process.env.KAISSA_TEST_BASE_URL ?? '';
const database = new URL(process.env.DATABASE_URL ?? 'http://invalid');
assert(['localhost', '127.0.0.1'].includes(database.hostname) && /test/.test(database.pathname));
assert(/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base));
assert(process.env.JWT_SECRET);
const db = new PrismaClient();
const sockets = [];
const cookie = user => `kaissa_token=${jwt.sign({ uid: user.id, username: user.username, sv: user.sessionVersion }, process.env.JWT_SECRET, { expiresIn: '1h' })}`;
const event = (socket, name, predicate = () => true) => new Promise((resolve, reject) => {
  const timeout = setTimeout(() => { socket.off(name, receive); reject(new Error(`Timed out: ${name}`)); }, 10_000);
  function receive(data) { if (predicate(data)) { clearTimeout(timeout); socket.off(name, receive); resolve(data); } }
  socket.on(name, receive);
});
async function connect(user) {
  const socket = io(base, { autoConnect: false, transports: ['websocket'], extraHeaders: user ? { Cookie: cookie(user) } : {}, reconnection: false });
  sockets.push(socket);
  const ready = event(socket, 'connect'); socket.connect(); await ready;
  return socket;
}
async function api(path, user, body) {
  const response = await fetch(base + path, { method: body === undefined ? 'GET' : 'POST',
    headers: { Cookie: cookie(user), 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: response.status, body: await response.json() };
}
const ack = (socket, name, ...args) => socket.timeout(6000).emitWithAck(name, ...args);

try {
  const prefix = `dc_qa_${Date.now()}`;
  const users = await Promise.all([1, 2, 3, 4, 5].map(i => db.user.create({ data: { isAdmin: i === 1 || i === 5, username: `${prefix}_${i}` } })));
  const clients = await Promise.all(users.map(connect));
  async function clashStats() {
    const report = await api('/api/admin/metrics?scope=overview&period=7', users[0]);
    assert.equal(report.status, 200);
    assert.ok(report.body.activity.assistTrackingSince);
    return report.body.activity.byMode.find(row => row.mode === 'duo-clash');
  }
  const baseline = await clashStats();
  const created = await api('/api/lobbies', users[0], { name: 'Duo Clash QA', mode: 'duo-clash',
    private: true, teamMode: 'manual', timeControl: { kind: 'clock', baseMin: 10, incSec: 0 } });
  assert.equal(created.status, 201);
  for (let i = 0; i < 4; i++) {
    assert((await ack(clients[i], 'lobby:join', created.body.code)).ok);
    const team = i < 2 ? 1 : 2;
    const assigned = event(clients[i], 'lobby:state', state => state.players.find(p => p.userId === users[i].id)?.teamChoice === team);
    clients[i].emit('lobby:set-team', team); await assigned;
    if (i > 0) {
      const ready = event(clients[i], 'lobby:state', state => state.players.find(p => p.userId === users[i].id)?.ready);
      clients[i].emit('lobby:ready', true); await ready;
    }
  }
  const starting = event(clients[0], 'lobby:started');
  assert((await ack(clients[0], 'lobby:start')).ok);
  const { gameId } = await starting;
  let watching = event(clients[0], 'game:state', state => state.gameId === gameId);
  clients[0].emit('game:watch', gameId);
  let state = await watching;

  assert.equal(state.ratingKind, 'casual');
  assert.equal(state.clash.boards.length, 2);
  assert.deepEqual(state.clash.score, [0,0]);
  const byId = new Map(users.map((u,i) => [u.id, clients[i]]));
  const [a,b] = state.clash.boards;
  for (const client of clients.slice(1,4)) {
    const ready = event(client, 'game:state');
    client.emit('game:watch', gameId);
    await ready;
  }
  const viewer = clients[4];
  const names = socket => ack(socket, 'game:viewer-names', gameId);
  assert.deepEqual(await names(clients[0]), []);
  assert.equal(await names(viewer), null, 'Names are private to the match room');
  const count = event(clients[0], 'game:viewers', v => v.count === 1);
  viewer.emit('game:watch', gameId);
  assert.deepEqual(await count, { gameId, count:1 });
  const tab = io(base, { autoConnect:false, transports:['websocket'], extraHeaders:{ Cookie:cookie(users[4]) } });
  sockets.push(tab);
  const online = event(tab, 'presence:online');
  tab.connect();
  assert.equal(await online, 5);
  const duplicate = event(tab, 'game:viewers');
  tab.emit('game:watch', gameId);
  assert.equal((await duplicate).count, 1);
  assert.deepEqual(await names(clients[0]), [users[4].username]);
  tab.disconnect();

  const guest = await connect(await db.user.create({ data: { username: prefix + '_guest', isGuest: true } }));
  const anonymous = await connect();
  const three = event(viewer, 'game:viewers', v => v.count === 3);
  guest.emit('game:watch', gameId);
  anonymous.emit('game:watch', gameId);
  await three;
  assert.deepEqual(await names(viewer), [users[4].username], 'No guest identifiers or socket IDs');
  const one = event(viewer, 'game:viewers', v => v.count === 1);
  guest.disconnect();
  anonymous.emit('game:leave', gameId);
  await one;
  assert.equal(await names(anonymous), null);
  anonymous.disconnect();

  const chat = event(clients[0], 'game:chat', m => m.text === 'Spectator');
  viewer.emit('game:chat', gameId, 'Spectator');
  assert.equal((await chat).adminSpectator, true);
  const playerChat = event(viewer, 'game:chat', m => m.text === 'Player');
  clients[0].emit('game:chat', gameId, 'Player');
  assert.equal((await playerChat).adminSpectator, undefined);

  const update = { gameId, board:1, ply:0, arrows:[{ from:'a2', to:'a4', color:'blue' }, { from:'e7', to:'e6', color:'red' }] };
  const helper = byId.get(a.white[0]), partner = byId.get(b.black[0]);
  const received = [];
  clients.forEach((s,i) => s.on('game:assist', data => received.push([users[i].id,data])));
  const settle = () => new Promise(resolve => setTimeout(resolve, 100));
  helper.emit('game:assist', update);
  await settle();
  assert.equal(received.length,0);
  const loss = event(helper, 'game:state', s => s.clash.boards[0].outcome === 'b');
  helper.emit('game:resign', gameId, 0);
  await loss;
  const arrows = event(partner,'game:assist');
  helper.emit('game:assist', update);
  assert.deepEqual(await arrows, { ...update, fromId:a.white[0] });
  await settle();
  assert.deepEqual(received.map(([id]) => id).sort(), [a.white[0],b.black[0]].sort());
  const restored = event(partner, 'game:assist');
  partner.emit('game:watch', gameId);
  assert.deepEqual(await restored, { ...update, fromId:a.white[0] });
  const final = event(helper, 'game:state', s => s.clash.stage === 'final');
  byId.get(b.white[0]).emit('game:resign', gameId, 1);
  state = await final;
  assert.deepEqual(state.clash.score, [1,1]);
  assert.equal(state.clash.boards[2].id,2);
  assert.deepEqual([...state.clash.boards[2].white,...state.clash.boards[2].black].sort(), [...a.black,...b.black].sort());
  const before = received.length;
  helper.emit('game:assist', update);
  await settle();
  assert.equal(received.length,before);
  const stale = await ack(byId.get(state.turnUserIds[0]),'game:move',{gameId,boardIndex:0,clashBoard:0,from:'e2',to:'e4'});
  assert.equal(stale.ok,false);

  async function draw(board) {
    for (const uci of 'g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8'.split(' ')) {
      const moved = event(helper, 'game:state', s => s.moveNumber > state.moveNumber);
      const ackMove = await ack(byId.get(state.turnUserIds[0]), 'game:move', {
        gameId, boardIndex:0, clashBoard:board, from:uci.slice(0,2), to:uci.slice(2),
      });
      assert(ackMove.ok, ackMove.error);
      state = await moved;
    }
  }
  await draw(2);
  assert.equal(state.clash.stage, 'team-final');
  assert.equal(state.assist, false);
  assert.equal(state.clash.boards[3].black.length, 2);
  const [whiteMs, blackMs] = state.clash.boards[3].clocks;
  assert(whiteMs > 295000 && whiteMs <= 300000);
  assert.equal(blackMs, 300000);
  const ended = event(helper, 'game:end', s => s.gameId === gameId);
  await draw(3);
  assert.equal(state.status, 'finished');
  assert.equal(state.result, '1/2-1/2');
  assert.equal((await ended).result, '1/2-1/2');
  assert.equal(await names(viewer), null, 'No viewer list after the match');
  const archive = await api('/api/games/' + gameId, users[0]);
  assert.equal(archive.body.game.result, '1/2-1/2');
  assert.deepEqual(archive.body.clash, state.clash);
  assert.equal(archive.body.moves.length, 16);
  assert.equal(archive.body.clash.boards[3].outcome,'draw');
  assert.equal(JSON.stringify(archive.body).includes('arrows'),false);
  assert.equal(JSON.stringify(archive.body).includes('assistUsage'), false);
  assert.equal(JSON.stringify(state).includes('assistUsage'), false);
  const stored = await db.game.findUniqueOrThrow({ where:{id:gameId}, select:{assistUsage:true} });
  assert.equal(stored.assistUsage, 'used');
  const stats = await clashStats();
  assert.deepEqual(stats, {
    mode: 'duo-clash',
    finished: (baseline?.finished ?? 0) + 1,
    assistEligible: (baseline?.assistEligible ?? 0) + 1,
    assistUsed: (baseline?.assistUsed ?? 0) + 1,
  });
  // A tracked game with the switch on and no arrows only increases the denominator.
  const unused = await db.game.create({ data: {
    mode: 'duo-clash', status: 'finished', result: '1-0', reason: 'resign', endedAt: new Date(), assistUsage: 'enabled',
  } });
  try {
    assert.deepEqual(await clashStats(), {
      ...stats, finished: stats.finished + 1, assistEligible: stats.assistEligible + 1,
    });
  } finally {
    await db.game.delete({ where: { id: unused.id } });
  }
  for (const p of archive.body.game.participants) assert.equal(p.ratingAfter, p.ratingBefore);
  const empty = event(helper,'game:viewers', v => v.count === 0);
  viewer.emit('game:leave',gameId);
  await empty;
  console.log('OK Duo Clash · two boards, private Assist, spectators, admin, final, 5+0 team draw, archive');
} finally {
  for (const socket of sockets) socket.disconnect();
  await db.$disconnect();
}
