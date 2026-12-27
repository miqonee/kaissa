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

// Unlike a replay, this owner-only response must never expose the board, moves,
// chat or another player's scores. Identical not-found responses hide membership.
async function receipt(id, cookie, status = 200) {
  const response = await fetch(new URL(`/api/games/${id}/my-guest-result`, base), {
    headers: cookie ? { Cookie: cookie } : {}, signal: AbortSignal.timeout(8000),
  });
  assert.equal(response.status, status, 'personal receipt');
  assert.match(response.headers.get('cache-control') ?? '', /private, no-store/);
  assert.match(response.headers.get('vary') ?? '', /Cookie/i);
  const result = await response.json();
  if (status === 200) assert.deepEqual(Object.keys(result).sort(), ['after', 'before', 'gameId', 'ownerId', 'place']);
  return result;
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

async function collectionFor(player, path) {
  const guest = path === 'guest';
  const response = await fetch(new URL('/api/collection/' + path, base), {
    method: guest ? 'POST' : 'GET',
    headers: { Cookie: player.cookie, 'X-DuoChess-Player': String(player.user.id), 'Content-Type': 'application/json' },
    body: guest ? '{}' : undefined,
    signal: AbortSignal.timeout(8000),
  });
  assert.equal(response.status, 200);
  return response.json();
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
    assert.equal((await watchSaved(fixture.earlyResignId)).ratingKind, 'early-resign');
    const guest = await watchSaved(fixture.guestId);
    assert.deepEqual(guest.participants.map(p => p.guestRatingAfter).sort((a, b) => b - a), [1216, 1205, 1195, 1184]);
    // The test process restarted; retrieve the same historical snapshot without
    // access to replay. The cookie here belongs only to this disposable fixture.
    const { id, cookie, expected, uid } = fixture.returningGuest;
    assert.deepEqual(await receipt(id, cookie), expected);
    await http('/api/games/' + id, { cookie, status: 403 });
    await http('/api/games/archive', { cookie, status: 403 });
    const claimed = await http('/api/auth/claim', { cookie, body: { username: testName + '_late', password } });
    assert.equal(claimed.user.id, uid);
    assert.deepEqual(await receipt(id, claimed.cookie), expected);
    assert.equal((await http('/api/games/' + id, { cookie: claimed.cookie })).game.id, id);
    await receipt(id, cookie, 401);  // old cookie was invalidated by claim
    console.log('OK: personal Elo receipt survives server restart and claim while guest replay stays private');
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
  await receipt(normal.id, guests[0].cookie, 404); // still active, no award
  await playOneTurnEach(normal, 4);
  const normalEnd = await endByResign(normal, viewer, 3);
  assert.equal(normalEnd.game.ratingKind, 'guest');
  assert.equal(await collectionFor(guests[0], 'guest'), null, 'last-standing after four moves is an early resignation');
  const values = normalEnd.game.participants.map(p => p.guestRatingAfter).sort((a, b) => b - a);
  assert.deepEqual(values, [1216, 1205, 1195, 1184]);
  assert(normalEnd.game.participants.every(p => p.guestRatingBefore === 1200));
  assert.deepEqual(normalEnd.ended.participants.map(p => p.guestRatingAfter).sort((a, b) => b - a), values);
  const returning = guests[1];
  const player = normalEnd.game.participants.find(p => p.userId === returning.user.id);
  const expected = { gameId: normal.id, ownerId: returning.user.id, place: player.place, before: player.guestRatingBefore, after: player.guestRatingAfter };
  assert.deepEqual(await receipt(normal.id, returning.cookie), expected);
  await receipt(normal.id, null, 401);
  const outsider = await http('/api/auth/guest', { status: 201, body: {} });
  const noReceipt = await receipt(normal.id, outsider.cookie, 404);
  assert.deepEqual(await receipt(2147483647, outsider.cookie, 404), noReceipt);
  assert.deepEqual(await receipt(normal.id, viewer.cookie, 404), noReceipt);
  assert.deepEqual(await receipt(normal.id + 'x', returning.cookie, 404), noReceipt);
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
    await receipt(match.id, group[0].cookie, 404);
    assert.equal(archived.game.startLayout, 'shuffled');
    assert.equal(await collectionFor(group[0], 'guest'), null, 'no preview after a short resignation in ' + mode);
    assert.equal(archived.game.shuffledRank, match.state.shuffledRank, 'Ply zero is reproducible from the archived setup');
    assert(archived.moves.length > 0);
    layouts.push({ id: match.id, mode, shuffledRank: match.state.shuffledRank });
    assert(archived.game.participants.every(p => p.guestRatingAfter == null));
    const rematch = await http(`/api/games/${match.id}/rematch`, { cookie: group[0].cookie, body: {} });
    assert(rematch.lobbyId);
    const rematchPath = `/api/lobbies/${rematch.lobbyId}`;
    await http(rematchPath, { status: 404 });
    await http(rematchPath, { cookie: outsider.cookie, status: 404 });
    assert.equal((await http(rematchPath, { cookie: group[0].cookie })).lobby.startLayout, 'shuffled');
    // Release the waiting seat before reusing this player in the next game.
    const playerId = group[0].user.id;
    const table = await ack(match.sockets[0], 'my-table:get', playerId);
    assert.equal(table.lobby.id, rematch.lobbyId);
    const left = await ack(match.sockets[0], 'my-table:action', { type: 'leave', playerId, revision: table.state.revision });
    assert.equal(left.state.phase, 'none');
    if (mode === 'team') {
      const pgn = await fetch(new URL(`/api/games/${match.id}/pgn`, base), { headers: { Cookie: viewer.cookie } });
      assert.equal(pgn.status, 200);
      assert.match(await pgn.text(), /\[SetUp "1"\][\s\S]*\[FEN "/);
    }
    for (const socket of match.sockets) socket.disconnect();
  }

  const mixed = await start([guests[0], guests[1], guests[2], viewer], 'four-player');
  await playOneTurnEach(mixed, 4);
  const mixedEnd = await endByResign(mixed, viewer, 3);
  assert(mixedEnd.game.participants.every(p => p.guestRatingAfter == null));
  await receipt(mixed.id, guests[0].cookie, 404);
  for (const socket of mixed.sockets) socket.disconnect();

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
  const collection = await collectionFor(claimed, 'me');
  assert.equal(collection.pieces[0].grade, 0, 'short resignations do not unlock a pawn on registration');
  assert.equal(collection.moves, 0);
  const privateAfter = await http('/api/users/' + claimed.user.username + '?mode=four-player', { cookie: claimed.cookie });
  assert.equal(privateAfter.guestRating, privateBefore.guestRating);
  assert.equal((await http('/api/users/' + claimed.user.username + '?mode=four-player')).guestRating, undefined);
  const { leaderboard } = await http('/api/users/leaderboard?mode=four-player');
  const promoted = leaderboard.find(p => p.userId === claimed.user.id);
  assert(promoted && !promoted.hasRating && promoted.ratedGames === 0, 'Guest points did not enter official Elo');
  // The final FFA resignation ends the match via last-standing, not reason=resign.
  const third = await http('/api/auth/register', { status: 201, body: { username: testName + '_third', password } });
  const ffa = await start([viewer, claimed, third], 'three-player');
  assert.equal(ffa.state.ratingKind, 'rated');
  await playOneTurnEach(ffa, 3);
  const early = await endByResign(ffa, viewer, 2);
  assert.equal(early.game.reason, 'last-standing');
  assert.equal(early.game.ratingKind, 'early-resign');
  assert.equal(early.ended.ratingKind, 'early-resign');
  assert(early.game.participants.every(p => p.ratingAfter === p.ratingBefore && p.place != null));
  console.log('OK: final early FFA resignation keeps last-standing and placements without public Elo');
  if (fixturePath) writeFileSync(fixturePath, JSON.stringify({ guestId: normal.id, earlyResignId: ffa.id, layouts, returningGuest: { id: normal.id, cookie: returning.cookie, uid: returning.user.id, expected } }), { mode: 0o600 });
  console.log('OK: shuffled 2v2/FFA3/FFA4 across lobby, moves, reconnect, archive and PGN; all-guest standard FFA4 points survive claim without affecting ranked Elo');
} finally {
  for (const s of sockets) s.disconnect();
}
