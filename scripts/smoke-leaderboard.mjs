// Run first against a fresh local test DB. The application has already seeded bots.
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

const url = new URL(process.env.DATABASE_URL);
const base = process.env.KAISSA_TEST_BASE_URL;
assert(['127.0.0.1', 'localhost'].includes(url.hostname) && url.pathname.includes('test'));
assert(/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base));
const db = new PrismaClient();
const prefix = 'Board' + Date.now() + 'P';
const gameIds = [];
const ids = rows => rows.map(r => r.userId);

async function get(mode = 'all', params = {}) {
  const query = new URLSearchParams({ mode, ...params });
  const res = await fetch(base + '/api/users/leaderboard?' + query);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.mode, mode);
  assert.equal(data.pageSize, 100);
  return data;
}

async function pages(mode, total, params = {}) {
  const rows = [];
  for (let page = 1; page <= Math.ceil(total / 100); page++) {
    const data = await get(mode, { page, ...params });
    assert.equal(data.page, page);
    assert.equal(data.total, total);
    assert.equal(data.leaderboard.length, Math.min(100, total - rows.length));
    rows.push(...data.leaderboard);
  }
  assert.equal(new Set(ids(rows)).size, total);
  return rows;
}

async function game(userId, ratingKind, status = 'finished') {
  const g = await db.game.create({ data: {
    mode: 'team', ratingKind, status, result: status === 'finished' ? '1-0' : '*',
    participants: { create: { userId, team: 1, color: 'w', boardIndex: 0, ratingBefore: 1200 } },
  } });
  gameIds.push(g.id);
}

async function verifySorts(mode, rows) {
  const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
  const keys = ['rank', 'username', 'totalGames', 'archived', 'wins', 'losses', 'draws'];
  if (mode !== 'all') keys.push('rating');
  for (const sort of keys) for (const direction of ['asc', 'desc']) {
    const order = direction === 'asc' ? 1 : -1;
    const expected = [...rows].sort((a, b) => {
      if (sort === 'rating' && (!a.hasRating || !b.hasRating)) return Number(b.hasRating) - Number(a.hasRating);
      if (sort === 'username') return order * collator.compare(a.username, b.username);
      const value = r => sort === 'archived' ? r.totalGames - r.unarchivedGames : r[sort];
      return order * (value(a) - value(b));
    });
    const actual = await pages(mode, rows.length, { sort, direction });
    assert.deepEqual(ids(actual), ids(expected), mode + ' ' + sort + ' ' + direction);
    assert.deepEqual(actual.map(r => r.rank), expected.map(r => r.rank));
  }
}

try {
  assert.equal(await db.user.count({ where: { isBot: false } }), 0, 'Needs a fresh test database');
  const guest = await db.user.create({ data: { username: prefix + 'Guest', isGuest: true, wins: 999 } });
  await game(guest.id, 'guest');
  await db.user.create({ data: { username: prefix + 'Bot', isBot: true, wins: 999 } });
  const empty = await get('all', { page: 10 });
  assert.deepEqual([empty.total, empty.page, empty.leaderboard], [0, 1, []]);
  const suffix = i => ({ 90: '-A', 91: '_a', 92: '.2', 93: '02' })[i] ?? i;
  let count = 0;
  for (const n of [1, 99, 100, 101, 201, 207]) {
    await db.user.createMany({ data: Array.from({ length: n - count }, (_, i) => ({ username: prefix + suffix(count + i + 1), draws: 1 })) });
    count = n;
    const rows = await pages('all', n);
    assert(rows.every((r, i) => r.totalGames === 1 && r.rank === i + 1 && (!i || r.userId > rows[i - 1].userId)));
    const last = await get('all', { page: 999999 });
    assert.equal(last.page, Math.ceil(n / 100));
    assert.deepEqual(last.leaderboard.at(-1), rows.at(-1));
  }
  for (const page of ['0', '-2', '1.5', 'xyz', '99999999999999999999']) assert.equal((await get('all', { page })).page, 1);
  const players = await db.user.findMany({ where: { isBot: false, isGuest: false }, orderBy: { id: 'asc' } });
  const [zero, aborted, historical, early, carried, practice, ...rated] = players;
  await db.user.updateMany({ where: { id: { in: players.map(p => p.id) } }, data: { draws: 0 } });
  assert.equal((await get()).total, 0, 'Registration alone must not create a ranked row');
  await game(aborted.id, 'bots', 'abandoned');
  await game(historical.id, 'bots');
  await db.user.update({ where: { id: historical.id }, data: { wins: 21, losses: 3, draws: 7 } });
  await game(early.id, 'early-resign');
  await game(practice.id, 'bots');
  await game(practice.id, 'guest');
  await db.modeRating.create({ data: { userId: carried.id, mode: 'team', carriedRating: 1600, rating: 1600 } });
  await db.modeRating.createMany({ data: rated.map(({ id }, i) => ({
    userId: id, mode: 'team', rating: 1240 - i % 13, wins: 1 + i % 5, draws: i % 7, losses: i % 3, trainingWins: i % 2,
  })) });
  const all = await pages('all', count - 3);
  assert.deepEqual([all[0].userId, all[0].totalGames, all[0].unarchivedGames, all[0].wins], [historical.id, 31, 30, 21]);
  assert(!ids(all).some(id => [zero.id, aborted.id, carried.id].includes(id)));
  assert(all.every(row => row.totalGames > 0));
  const training = all.find(row => row.userId === practice.id);
  assert.deepEqual([training.totalGames, training.trainingGames, training.ratedGames], [2, 2, 0]);
  const countersOnly = all.find(row => row.userId === rated[1].id);
  assert.deepEqual([countersOnly.totalGames, countersOnly.trainingGames, countersOnly.ratedGames], [5, 1, 4]);
  assert.deepEqual(Object.keys(all[0]).sort(), ['userId', 'username', 'rank', 'rating', 'legacyRating', 'wins', 'draws',
    'losses', 'hasRating', 'ratedGames', 'trainingGames', 'legacyGames', 'totalGames', 'unarchivedGames', 'provisional'].sort());
  const team = await pages('team', count - 3);
  assert(!ids(team).includes(carried.id));
  assert.equal(team[0].hasRating, true);
  assert(!ids(team).includes(zero.id) && !ids(team).includes(aborted.id));
  const resign = team.find(r => r.userId === early.id);
  assert.deepEqual([resign.hasRating, resign.ratedGames, resign.trainingGames], [false, 0, 1]);
  assert.equal((await get('bughouse')).total, 0);
  for (const sort of ['constructor', 'rating', 'invalid']) {
    assert.deepEqual((await get('all', { sort, direction: 'desc' })).leaderboard, all.slice(0, 100));
  }
  await verifySorts('all', all);
  await verifySorts('team', team);
  // Ties prefer the finished archive over lifetime, and lifetime over modes.
  await db.user.update({ where: { id: practice.id }, data: { draws: 2 } });
  await db.modeRating.createMany({ data: [
    { userId: historical.id, mode: 'team', trainingWins: 31 },
    { userId: rated[1].id, mode: 'bughouse', trainingLosses: 2, carriedDraws: 1, carriedWins: 3 },
  ] });
  const updated = await pages('all', count - 3);
  for (const [player, games, wins] of [[historical, 31, 21], [practice, 2, 2], [rated[1], 11, 6], [aborted, 0, 0]]) {
    const row = updated.find(r => r.userId === player.id);
    assert.deepEqual([row?.totalGames ?? 0, row?.wins ?? 0], [games, wins]);
    const response = await fetch(base + '/api/users/' + encodeURIComponent(player.username) + '?mode=team');
    assert.equal(response.status, 200);
    const profile = await response.json();
    assert.deepEqual([profile.completedGames, profile.completedWins], [games, wins]);
  }
  console.log('OK: leaderboard boundaries, eligibility, privacy, archived/carried results and all global sort directions');
} finally {
  await db.game.deleteMany({ where: { id: { in: gameIds } } });
  await db.user.deleteMany({ where: { username: { startsWith: prefix } } });
  await db.$disconnect();
}
