// Integration test using the same HTTP and WebSocket entry points as the client.
// The test refuses all non-local services and databases.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { io } from 'socket.io-client';

const base = new URL(process.env.KAISSA_TEST_BASE_URL || 'http://invalid');
const db = new URL(process.env.DATABASE_URL || 'http://invalid');
assert(base.protocol === 'http:' && base.hostname === '127.0.0.1' && base.port);
assert(db.hostname === '127.0.0.1' && /(?:^|_)test$/.test(db.pathname), 'Disposable test database required');
const sockets = [];
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function http(path, { cookie, body, status = 200 } = {}) {
  const response = await fetch(new URL(path, base), {
    method: body === undefined ? 'GET' : 'POST',
    headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(cookie ? { Cookie: cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  const data = await response.json();
  assert.equal(response.status, status, path + ': ' + JSON.stringify({ error: data.error }));
  return { ...data, cookie: response.headers.getSetCookie().find(v => v.startsWith('kaissa_token='))?.split(';')[0] };
}

function wait(socket, event, predicate = () => true, timeout = 12000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { socket.off(event, handler); reject(Error('Timeout: ' + event)); }, timeout);
    function handler(data) {
      if (!predicate(data)) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(data);
    }
    socket.on(event, handler);
  });
}

async function connect(cookie) {
  const socket = io(base.origin, { transports: ['websocket'], autoConnect: false, reconnection: false, extraHeaders: { Cookie: cookie } });
  sockets.push(socket);
  const ready = wait(socket, 'connect');
  socket.connect();
  await ready;
  return socket;
}

async function ack(socket, event, ...args) {
  const reply = await socket.timeout(8000).emitWithAck(event, ...args);
  assert(reply?.ok, event + ': ' + reply?.error);
  return reply.data;
}

async function start(players, mode, layout) {
  const { lobby, code } = await http('/api/lobbies', { cookie: players[0].cookie, status: 201,
    body: { name: 'Shuffled and guest rating QA', mode, ...(layout ? { startLayout: layout } : {}),
      private: true, teamMode: 'auto', timeControl: { kind: 'none', baseMin: 0, incSec: 0 } },
  });
  const gameSockets = await Promise.all(players.map(p => connect(p.cookie)));
  for (const s of gameSockets) assert.equal((await ack(s, 'lobby:join', code)).lobby.id, lobby.id);
  if (layout === 'shuffled') {
    assert.equal(lobby.startLayout, 'shuffled');
    const rejectedBot = await gameSockets[0].timeout(5000).emitWithAck('lobby:add-bot');
    assert.equal(rejectedBot.ok, false);
  }
  const ready = wait(gameSockets[0], 'lobby:state', l => l.players.every(p => p.ready));
  for (const s of gameSockets.slice(1)) s.emit('lobby:ready', true);
  await ready;
  const began = wait(gameSockets[0], 'lobby:started');
  await ack(gameSockets[0], 'lobby:start');
  const { gameId: id } = await began;
  const watched = wait(gameSockets[0], 'game:state', g => g.gameId === id);
  gameSockets[0].emit('game:watch', id);
  const state = await watched;
  return { id, state, sockets: gameSockets, byUser: new Map(players.map((p, i) => [p.user.id, gameSockets[i]])) };
}

async function live(id) {
  return (await http('/api/games/' + id + '/state')).state;
}

async function playOneTurnEach(match, count) {
  const seen = new Set();
  for (let i = 0; i < count; i++) {
    const state = await live(match.id);
    const user = state.turnUserIds[0];
    const socket = match.byUser.get(user);
    assert(socket);
    const [from, destinations] = Object.entries(state.multi.legalMoves).find(([, to]) => to.length);
    await ack(socket, 'game:multi-move', { gameId: match.id, from, to: destinations[0] });
    seen.add(user);
  }
  assert.equal(seen.size, count, 'Each player needs a saved move');
}

async function endByResign(match, viewer, resignCount) {
  const host = match.sockets[0];
  const gameEnd = wait(host, 'game:end', p => p.gameId === match.id);
  const order = [...match.sockets.slice(1), host].slice(0, resignCount);
  for (const s of order) {
    s.emit('game:resign', match.id);
    await delay(200);
  }
  const ended = await gameEnd;
  for (let i = 0; i < 25; i++) {
    const record = await http('/api/games/' + match.id, { cookie: viewer.cookie });
    if (record.game.status === 'finished') return { ...record, ended };
    await delay(200);
  }
  assert.fail('Finish was not persisted');
}

const testName = `layout_qa_${Date.now().toString(36)}`;
const password = 'local-layout-check-not-for-production';
const fixturePath = process.env.KAISSA_LOCAL_SHUFFLED_FIXTURE;
if (process.argv.includes('--archive-socket')) {
  // This run uses a restarted backend, so game:watch can only use saved rows.
  assert(fixturePath);
  const fixture = JSON.parse(readFileSync(fixturePath, 'utf8'));
  const viewer = await http('/api/auth/register', { status: 201, body: { username: testName + '_read', password } });
  try {
    const spectator = await connect(viewer.cookie);
    async function watchSaved(id) {
      await http('/api/games/' + id + '/state', { status: 404 });
      const state = wait(spectator, 'game:state', g => g.gameId === id);
      spectator.emit('game:watch', id);
      return state;
    }
    for (const { id, shuffledRank, mode } of fixture.layouts) {
      const archived = await watchSaved(id);
      assert.equal(archived.startLayout, 'shuffled');
      assert.equal(archived.shuffledRank, shuffledRank);
      if (mode === 'team') assert.equal(archived.moves[0], 'e4');
      else assert(archived.multi.snapshot.castling.every(r => r.every(r => !r)));
    }
    const guest = await watchSaved(fixture.guestId);
    assert.deepEqual(guest.participants.map(p => p.guestRatingAfter).sort((a, b) => b - a), [1216, 1205, 1195, 1184]);
    console.log('OK: saved shuffled and guest Elo results remain intact after a server restart');
  } finally {
    for (const s of sockets) s.disconnect();
  }
  process.exit(0);
}
const layouts = [];
try {
  const viewer = await http('/api/auth/register', { status: 201, body: { username: testName, password } });
  const guests = await Promise.all(Array.from({ length: 4 }, () => http('/api/auth/guest', { status: 201, body: {} })));
  assert(guests.every(g => g.user.isGuest));
  await http('/api/lobbies', { cookie: guests[0].cookie, status: 400, body: {
    name: 'Unsupported shuffled preset', mode: 'bughouse', startLayout: 'shuffled',
    timeControl: { kind: 'none', baseMin: 0, incSec: 0 },
  } });

  const normal = await start(guests, 'four-player');
  assert.equal(normal.state.ratingKind, 'guest');
  await playOneTurnEach(normal, 4);
  const normalEnd = await endByResign(normal, viewer, 3);
  assert.equal(normalEnd.game.ratingKind, 'guest');
  const values = normalEnd.game.participants.map(p => p.guestRatingAfter).sort((a, b) => b - a);
  assert.deepEqual(values, [1216, 1205, 1195, 1184]);
  assert(normalEnd.game.participants.every(p => p.guestRatingBefore === 1200));
  assert.deepEqual(normalEnd.ended.participants.map(p => p.guestRatingAfter).sort((a, b) => b - a), values);
  for (const socket of normal.sockets) socket.disconnect();

  for (const mode of ['four-player', 'three-player', 'team']) {
    const group = mode === 'three-player' ? guests.slice(0, 3) : guests;
    const match = await start(group, mode, 'shuffled');
    assert.equal(match.state.ratingKind, 'shuffled');
    assert.equal(match.state.startLayout, 'shuffled');
    assert.match(match.state.shuffledRank, /^[RNBQK]{8}$/i);
    assert.equal((await live(match.id)).shuffledRank, match.state.shuffledRank);
    if (mode === 'team') {
      const socket = match.byUser.get(match.state.turnUserIds[0]);
      await ack(socket, 'game:move', { gameId: match.id, from: 'e2', to: 'e4', boardIndex: 0 });
    } else {
      assert(match.state.multi.snapshot.castling.every(r => r.every(available => !available)));
      await playOneTurnEach(match, group.length);
    }
    const reconnectPlayer = group[0];
    const reconnect = await connect(reconnectPlayer.cookie);
    const rewatched = wait(reconnect, 'game:state', g => g.gameId === match.id);
    reconnect.emit('game:watch', match.id);
    assert.equal((await rewatched).shuffledRank, match.state.shuffledRank);
    reconnect.disconnect();
    const archived = await endByResign(match, viewer, mode === 'team' ? 1 : group.length - 1);
    assert.equal(archived.game.startLayout, 'shuffled');
    assert.equal(archived.game.shuffledRank, match.state.shuffledRank, 'Ply zero is reproducible from the archived setup');
    assert(archived.moves.length > 0);
    layouts.push({ id: match.id, mode, shuffledRank: match.state.shuffledRank });
    assert(archived.game.participants.every(p => p.guestRatingAfter == null));
    const rematch = await http(`/api/games/${match.id}/rematch`, { cookie: group[0].cookie, body: {} });
    assert(rematch.lobbyId);
    assert.equal((await http(`/api/lobbies/${rematch.lobbyId}`)).lobby.startLayout, 'shuffled');
    if (mode === 'team') {
      const pgn = await fetch(new URL(`/api/games/${match.id}/pgn`, base), { headers: { Cookie: viewer.cookie } });
      assert.equal(pgn.status, 200);
      assert.match(await pgn.text(), /\[SetUp "1"\][\s\S]*\[FEN "/);
    }
    for (const socket of match.sockets) socket.disconnect();
  }

  const filter = await http('/api/games/archive?layout=shuffled', { cookie: viewer.cookie });
  assert(filter.games.length >= 3);
  assert(filter.games.every(game => game.startLayout === 'shuffled'));
  assert(!filter.games.some(game => game.id === normal.id));

  const first = guests[0];
  const archivedSelf = normalEnd.game.participants.find(p => p.userId === first.user.id);
  const privateBefore = await http('/api/users/' + first.user.username + '?mode=four-player', { cookie: first.cookie });
  assert.equal(privateBefore.guestRating, archivedSelf.guestRatingAfter);
  const claimed = await http('/api/auth/claim', { cookie: first.cookie, body: { username: testName + '_saved', password } });
  assert.equal(claimed.user.id, first.user.id);
  assert.equal(claimed.user.isGuest, false);
  const privateAfter = await http('/api/users/' + claimed.user.username + '?mode=four-player', { cookie: claimed.cookie });
  assert.equal(privateAfter.guestRating, privateBefore.guestRating);
  assert.equal((await http('/api/users/' + claimed.user.username + '?mode=four-player')).guestRating, undefined);
  const { leaderboard } = await http('/api/users/leaderboard?mode=four-player');
  const promoted = leaderboard.find(p => p.userId === claimed.user.id);
  assert(promoted && !promoted.hasRating && promoted.ratedGames === 0, 'Guest points did not enter official Elo');
  if (fixturePath) writeFileSync(fixturePath, JSON.stringify({ guestId: normal.id, layouts }), { mode: 0o600 });
  console.log('OK: shuffled 2v2/FFA3/FFA4 across lobby, moves, reconnect, archive and PGN; all-guest standard FFA4 points survive claim without affecting ranked Elo');
} finally {
  for (const s of sockets) s.disconnect();
}
