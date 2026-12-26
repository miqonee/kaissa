// Run against the migrated, local integration database and a running test server.
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { PrismaClient } from '@prisma/client';

const base = process.env.KAISSA_TEST_BASE_URL;
const url = new URL(process.env.DATABASE_URL);
assert(['localhost', '127.0.0.1'].includes(url.hostname) && url.pathname.includes('test'));
assert(/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base));
const db = new PrismaClient();
const people = [],
  games = [];

async function call(actor, path, status, body, claim = actor?.id) {
  const headers = { 'X-DuoChess-Player': String(claim) };
  if (actor)
    headers.Cookie =
      'kaissa_token=' +
      jwt.sign({ uid: actor.id, username: actor.username, sv: actor.sessionVersion }, process.env.JWT_SECRET);
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch(base + '/api/collection/' + path, {
    method: body ? 'POST' : 'GET',
    headers,
    body: JSON.stringify(body),
  });
  assert.equal(res.status, status, path);
  assert.match(res.headers.get('Cache-Control') || '', /no-store/);
  if (status === 200) return res.json();
  await res.text();
}
async function match(endedAt, winner) {
  const participants = people.slice(0, 2).map((u, i) => ({
    userId: u.id,
    team: i + 1,
    color: i ? 'b' : 'w',
    boardIndex: 0,
    ratingBefore: 1200,
  }));
  const moves = ['f2f3', 'e7e5', 'g2g4', 'd8h4'].map((m, i) => ({
    boardIndex: 0,
    ply: i + 1,
    userId: participants[i % 2].userId,
    from: m.slice(0, 2),
    to: m.slice(2),
    fenAfter: 'fixture',
  }));
  const game = await db.game.create({
    data: {
      status: 'finished',
      mode: 'crazyhouse',
      result: winner,
      reason: 'checkmate',
      ratingKind: 'rated',
      startedAt: new Date(endedAt.getTime() - 15000),
      endedAt,
      baseMin: 3,
      endBoardIndex: 0,
      participants: { create: participants },
      moves: { create: moves },
    },
  });
  games.push(game.id);
}

try {
  for (const suffix of ['a', 'b', 'guest']) {
    people.push(
      await db.user.create({ data: { username: 'ac' + Date.now() + suffix, isGuest: suffix === 'guest' } }),
    );
  }
  const [a, b, guest] = people;
  await call(null, 'me', 403);
  await call(guest, 'me', 403);
  await call(b, 'me', 409, undefined, a.id);
  await call(null, 'player/' + guest.id, 404);
  const empty = await call(a, 'me', 200);
  assert.equal(empty.pieces.length, 16);
  assert.equal(empty.moves, 0);
  assert.equal(empty.season, null);
  await match(new Date('2020-01-03T00:00:00Z'), '0-1');
  const historical = await call(a, 'me', 200);
  assert.equal(historical.pending.length, 0);
  assert.equal(historical.pieces[0].grade, 1);
  await match(new Date(), '1-0');
  const requests = await Promise.all(Array.from({ length: 5 }, () => call(a, 'me', 200)));
  for (const current of requests) {
    assert.equal(current.moves, 4);
    assert.deepEqual(current.pending, [{ id: 3, grade: 1, gameId: games[1] }]);
    assert.equal(current.pieces[0].current, 2);
  }
  await call(a, 'pins', 400, { ids: [1, 1] });
  await call(a, 'pins', 400, { ids: [1, 16] });
  await call(a, 'pins', 200, { ids: [3, 1] });
  const visitor = await call(null, 'player/' + a.id, 200);
  assert.deepEqual(visitor, {
    userId: a.id,
    pinned: [3, 1],
    pieces: [
      { id: 1, grade: 1 },
      { id: 3, grade: 1 },
    ],
  });
  await call(b, 'seen', 409, { id: 3, grade: 1 }, a.id);
  await call(b, 'seen', 204, { id: 3, grade: 1 });
  assert.equal((await call(a, 'me', 200)).pending.length, 1);
  await call(a, 'seen', 204, { id: 3, grade: 1 });
  await call(a, 'seen', 204, { id: 3, grade: 1 });
  const done = await call(a, 'me', 200);
  assert.deepEqual(done.pending, []);
  assert.equal(await db.pieceGrant.count({ where: { userId: a.id } }), 2);
  if (done.season) {
    const { year } = done.season;
    const review = await call(a, 'year?zone=UTC', 200);
    assert.equal(review.year, year);
    await call(a, 'year', 404, { year: year - 1, hidden: true, step: 0 });
    await call(a, 'year', 204, { year, hidden: true, step: 2 });
    assert.equal((await call(a, 'me', 200)).season.hidden, true);
  } else await call(a, 'year', 404);
  console.log('Collection: backfill, concurrent reads, privacy, ownership, pins, acknowledgements and season OK');
} finally {
  await db.game.deleteMany({ where: { id: { in: games } } });
  await db.user.deleteMany({ where: { id: { in: people.map((u) => u.id) } } });
  await db.$disconnect();
}
