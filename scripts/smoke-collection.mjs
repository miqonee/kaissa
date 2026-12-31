// Run against the migrated, local integration database and a running test server.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { loadImage } from '@napi-rs/canvas';
import jwt from 'jsonwebtoken';
import { prisma as db } from '../server/dist/prisma.js';
import { seasonYear } from '../server/dist/collection/rules.js';
import { clubReview } from '../server/dist/collection/club.js';
import { recap } from '../server/dist/collection/service.js';
import { readCollectionStats } from '../server/dist/admin/collectionStats.js';
import { recordUsage } from '../server/dist/collection/usage.js';

const base = process.env.KAISSA_TEST_BASE_URL;
const url = new URL(process.env.DATABASE_URL);
assert(['localhost', '127.0.0.1'].includes(url.hostname) && url.pathname.includes('test'));
assert(/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base));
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
async function match(endedAt, winner, players = people.slice(0, 2), counted = false) {
  const participants = players.map((u, i) => ({
    collectionCounted: counted && !u.isBot,
    userId: u.id,
    team: (i % 2) + 1,
    color: i % 2 ? 'b' : 'w',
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
      mode: players.length === 4 ? 'team' : 'crazyhouse',
      result: winner,
      reason: 'checkmate',
      ratingKind: players.some((player) => player.isGuest)
        ? 'guest'
        : players.some((player) => player.isBot)
          ? 'bots'
          : 'rated',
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

// Temporary tables restrict this read-only report to the same fixed cohorts on every run.
async function checkOfferReport() {
  const report = await readFile(new URL('./guest-offer-report.sql', import.meta.url), 'utf8');
  const rows = await db.$transaction(async (tx) => {
    await tx.$executeRaw`CREATE TEMP TABLE "GuestOffer" ON COMMIT DROP AS
      WITH clock AS (SELECT now() AT TIME ZONE 'UTC' - interval '10 days' AS t)
      SELECT id AS "userId", id AS "gameId", id <> 2 AS "showPiece", t AS "finishedAt",
        t + lag AS "offeredAt", t + claim AS "claimedAt", t + rematch AS "rematchedAt"
      FROM clock CROSS JOIN (VALUES
        (1, interval '1 second', interval '23 hours', interval '4 minutes'),
        (2, interval '1 second', interval '25 hours', interval '6 minutes'),
        (3, interval '1 day', NULL, NULL)
      ) AS cases(id, lag, claim, rematch)
      UNION ALL SELECT 4, 4, true, now() AT TIME ZONE 'UTC', now() AT TIME ZONE 'UTC', NULL, NULL`;
    await tx.$executeRaw`CREATE TEMP TABLE "GameParticipant" ON COMMIT DROP AS
      SELECT "userId", "gameId" + 10 AS "gameId" FROM "GuestOffer"`;
    // The first guest starts a rematch before the assignment finishes. The second
    // finishes too late, and the returning guest only played before assignment.
    await tx.$executeRaw`CREATE TEMP TABLE "Game" ON COMMIT DROP AS
      SELECT "gameId" + 10 AS id, 'finished' AS status, "finishedAt" + interval '500 ms' AS "startedAt",
        "finishedAt" + CASE WHEN "userId" = 2 THEN interval '8 days' ELSE interval '1 minute' END AS "endedAt"
      FROM "GuestOffer"`;
    return tx.$queryRawUnsafe(report);
  });
  const counts = rows.map((r) => [
    r.origin, r.variant, r.assigned, r.eligible_24h, r.claims_24h, r.eligible_5m, r.rematches_5m,
    r.eligible_7d, r.played_again_7d,
  ]);
  assert.deepEqual(counts, [
    ['first_game', 'control', 1n, 1n, 0n, 1n, 0n, 1n, 0n],
    ['first_game', 'piece', 2n, 1n, 1n, 1n, 1n, 1n, 1n],
    ['returning_guest', 'piece', 1n, 1n, 0n, 0n, 0n, 1n, 0n],
  ]);
  assert.equal(rows[2].rematch_pct, null);
}

async function checkClub() {
  const [a, b, guest] = people;
  const bot = people.find((u) => u.isBot);
  const other = await db.user.create({ data: { username: 'otherBot' + Date.now(), isBot: true } });
  people.push(other);
  const at = new Date('2019-10-18T12:15:00Z');
  await match(at, '1-0');
  const first = games.at(-1);
  await db.game.update({ where: { id: first }, data: { analyticsPublic: true } });
  await match(at, '0-1');
  const second = games.at(-1);
  await db.ratingHistory.createMany({
    data: [
      { userId: a.id, gameId: first, mode: 'crazyhouse', delta: 12, value: 1212, createdAt: at },
      {
        userId: a.id,
        gameId: second,
        mode: 'crazyhouse',
        delta: -13,
        value: 1199,
        createdAt: new Date(+at + 30000),
      },
      { userId: a.id, mode: 'crazyhouse', delta: 1, value: 1200, createdAt: new Date(+at + 40000) },
    ],
  });
  // A private training game is longer than the public record.
  await match(at, '1-0', [a, bot]);
  await db.gameMove.create({
    data: {
      userId: bot.id,
      gameId: games.at(-1),
      boardIndex: 0,
      ply: 5,
      from: 'a7',
      to: 'a6',
      fenAfter: 'fixture',
    },
  });
  await match(at, '1-0', [a, guest, b, bot]);
  await match(at, '0-1', [a, guest, b, bot]);
  await match(at, '1-0', [bot, other]);
  await match(at, '1-0');
  await db.game.update({ where: { id: games.at(-1) }, data: { status: 'abandoned' } });
  await match(at, '1-0', [guest, bot]);
  await db.gameMove.deleteMany({ where: { gameId: games.at(-1) } });
  const data = await clubReview(2019);
  assert.deepEqual(data, {
    year: 2019,
    games: 5,
    players: 3,
    moves: 21,
    humanMoves: 18,
    modes: [
      { mode: 'crazyhouse', games: 3 },
      { mode: 'team', games: 2 },
    ],
    record: { mode: 'crazyhouse', moves: 4, day: '2019-10-18', minutes: 0 },
  });
  assert.equal((await clubReview(2017)).record, null);
  const own = await recap(a.id, 2019, 'UTC');
  assert.deepEqual(own.rating, { mode: 'crazyhouse', start: 1200, end: 1199, games: 2 });
  assert.deepEqual(own.duo, { username: b.username, games: 2, wins: 1 });
  assert.equal(own.activeDays, 1);
  assert.equal(own.hours[12], 5);
  const year = seasonYear(new Date());
  if (year) {
    await call(null, 'club', 403);
    await call(b, 'club', 409, undefined, a.id);
    const shared = await call(guest, 'club', 200);
    assert.deepEqual(await call(a, 'club', 200), shared);
    assert.equal(shared.year, year);
    assert.deepEqual(Object.keys(shared).sort(), [
      'games',
      'humanMoves',
      'modes',
      'moves',
      'players',
      'record',
      'year',
    ]);
  } else await call(guest, 'club', 404);
}

async function checkOldProfiles() {
  const now = new Date();
  const year = now.getUTCFullYear() - (now.getUTCMonth() === 0 ? 1 : 0);
  const createdAt = new Date(Date.UTC(year, 0, 1));
  const updatedAt = new Date(Date.UTC(year, 0, 2));
  const player = await db.user.create({
    data: {
      username: 'archive' + Date.now(),
      wins: 8,
      losses: 50,
      createdAt,
      updatedAt,
      collection: { create: { progress: { games: 0, moves: 0 } } },
    },
  });
  people.push(player);
  const bot = await db.user.create({ data: { username: 'bot' + Date.now(), isBot: true } });
  people.push(bot);
  // 23 finished games marked as processed under v1, plus 35 without replays.
  for (let i = 0; i < 23; i++) {
    await match(new Date(+createdAt + 60000 * (i + 1)), i === 0 ? '1-0' : '0-1', [player, bot], true);
  }
  const snapshots = await Promise.all(Array.from({ length: 4 }, () => call(player, 'me', 200)));
  for (const row of snapshots) {
    assert.equal(row.unarchivedGames, 35);
    assert.equal(row.moves, 46);
    assert.equal(row.pieces[0].grade, 2);
    assert.equal(row.pieces[0].current, 58);
    assert.equal(row.pieces[2].current, 8);
    assert.equal(row.pieces[7].current, 0);
    assert.deepEqual(row.pending, []);
  }
  const data = await db.playerCollection.findUniqueOrThrow({ where: { userId: player.id } });
  assert.equal(data.progress.byYear[year], 58);
  const backfill = await db.pieceGrant.findMany({ where: { userId: player.id } });
  assert.equal(backfill.length, 3);
  assert(backfill.every((g) => g.seenAt && g.gameId === null));
  if (snapshots[0].season) {
    const review = await call(player, 'year?zone=UTC', 200);
    assert.deepEqual(
      [review.year, review.games, review.recordedGames, review.wins, review.moves],
      [year, 58, 23, 8, 46],
    );
  }
  // An older multi-year profile with no replays must retain awards and
  // preferences but must never receive this year's results from a guess.
  const legacy = await db.user.create({
    data: {
      username: 'older' + Date.now(),
      wins: 3,
      losses: 42,
      createdAt: new Date('2018-01-01'),
      updatedAt,
      collection: {
        create: {
          progress: { winStreak: 3 },
          pinned: [8],
          recapHidden: true,
          recapYear: year,
          grants: { create: { piece: 8, grade: 1, earnedAt: createdAt, seenAt: updatedAt, gameId: 12345 } },
        },
      },
    },
  });
  people.push(legacy);
  const restored = await call(legacy, 'me', 200);
  assert.deepEqual(restored.pinned, [8, 1, 3]);
  assert.equal(restored.pieces[0].current, 45);
  assert.equal(restored.moves, 0);
  assert.equal(restored.season, null);
  assert.deepEqual(restored.pending, []);
  await call(legacy, 'pins', 200, { ids: [3, 8, 1] });
  const retained = await db.playerCollection.findUniqueOrThrow({ where: { userId: legacy.id } });
  assert.equal(retained.recapHidden, true);
  assert.equal(retained.recapYear, year);
  assert.equal(await db.pieceGrant.count({ where: { userId: legacy.id } }), 4);
}

function socialImage(html) {
  const og = html.match(/<meta property="og:image" content="([^"]+)"/)?.[1];
  assert.ok(og, 'Missing Open Graph image');
  assert.equal(html.match(/<meta name="twitter:image" content="([^"]+)"/)?.[1], og);
  assert(html.includes('property="og:image:type" content="image/jpeg"'));
  assert(html.includes('property="og:image:width" content="1200"'));
  assert(html.includes('property="og:image:height" content="630"'));
  return og;
}

async function profileCard(address, en = false) {
  const response = await fetch(base + address + (en ? '?lang=en' : ''));
  assert.equal(response.status, 200);
  const html = await response.text();
  const summary = en ? '2 games · 1 win · 2 of 16 pieces' : '2 партии · 1 победа · 2 из 16 фигурок';
  assert(html.includes(`property="og:description" content="${summary}"`));
  assert(html.includes(`name="twitter:description" content="${summary}"`));
  const image = new URL(socialImage(html));
  assert.equal(image.origin, 'https://duochess.ru');
  assert.equal(image.pathname, address + (en ? '/card.en.jpg' : '/card.jpg'));
  assert.match(image.search, /^\?v=\d+(?:-\d+)*$/);
  return image.pathname + image.search;
}

async function readCard(path) {
  // Exercise the same anonymous GET a social crawler makes, against the local server.
  const response = await fetch(base + path, { redirect: 'error' });
  assert.equal(response.status, 200, path);
  assert.equal(response.headers.get('Content-Type'), 'image/jpeg');
  assert.match(response.headers.get('Cache-Control') ?? '', /\bpublic,\s*max-age=300\b/);
  assert.equal(response.headers.get('Set-Cookie'), null);
  const etag = response.headers.get('ETag');
  assert.ok(etag);
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(bytes.readUInt16BE(), 0xffd8, 'Expected a JPEG stream');
  const { width, height } = await loadImage(bytes);
  assert.deepEqual([width, height], [1200, 630]);
  return { bytes, etag };
}

async function checkProfileCards(player, address) {
  const path = await profileCard(address);
  // Template version, completed games, wins, earned count and ordered (id, grade) pairs.
  assert.match(path, /\?v=\d+-2-1-2-3-1-1-1$/);
  assert.equal(await profileCard(address), path);
  const first = await readCard(path);
  const repeat = await readCard(path);
  const spoofed = await readCard(address + '/card.jpg?v=1-999-999-16-16-3');
  assert(first.bytes.equals(spoofed.bytes), 'Image content should ignore untrusted version parameters');
  assert.equal(repeat.etag, first.etag);
  assert(first.bytes.equals(repeat.bytes), 'Unchanged profile should yield the same JPEG');
  const english = await readCard(await profileCard(address, true));
  assert(!first.bytes.equals(english.bytes), 'English card should be localized');
  const forged = await (await fetch(base + address + '?piece=16')).text();
  assert.equal(socialImage(forged), 'https://duochess.ru' + path);
  assert(!forged.includes('/collection/v1/social/16-3.jpg'));
  await call(player, 'pins', 200, { ids: [1, 3] });
  const reordered = await profileCard(address);
  assert.notEqual(reordered, path, 'Reordering pins should change the image version');
  const updated = await readCard(reordered);
  assert.notEqual(updated.etag, first.etag);
  assert(!updated.bytes.equals(first.bytes), 'Changed pin order should change the rendered card');
  await call(player, 'pins', 200, { ids: [3, 1] });
  assert.equal(await profileCard(address), path, 'Restoring the same display should restore the version');
}

async function checkUsage(a, b, guest) {
  const open = { event: 'collection_open' };
  const before = await readCollectionStats('7');
  assert.ok(before.trackingSince);
  await call(null, 'usage', 403, open);
  await call(guest, 'usage', 403, open);
  await call(a, 'usage', 409, open, b.id);
  await call(a, 'usage', 400, { ...open, userId: b.id });
  await call(a, 'usage', 400, { event: 'award_seen' });
  await call({ ...a, sessionVersion: a.sessionVersion + 1 }, 'usage', 403, open);
  await Promise.all(Array.from({ length: 5 }, () => call(a, 'usage', 204, open)));
  assert.equal(await db.collectionUsage.count({ where: { userId: a.id } }), 1);
  assert.equal((await readCollectionStats('7')).opened, before.opened + 1);
  const actual = seasonYear(new Date());
  const year = new Date().getUTCFullYear() + 2;
  const personal = { event: 'year_open', year, deck: 'personal', multiple: false };
  await call(a, 'usage', 404, personal);
  await call(a, 'usage', 400, { ...personal, event: 'year_last' });
  if (actual) {
    await call(guest, 'usage', 403, { ...personal, year: actual });
    await call(guest, 'usage', 204, { ...personal, year: actual, deck: 'club' });
    if (actual === new Date().getUTCFullYear()) await call(a, 'usage', 204, { ...personal, year: actual });
  }

  // Independent of the runner's calendar. Test the UTC lower bound, a
  // single-card deck that grows, and a last card arriving before the open.
  const dec = new Date(Date.UTC(year, 11, 26));
  const jan = new Date(Date.UTC(year + 1, 0, 10, 23, 59));
  const next = new Date(Date.UTC(year + 1, 0, 11));
  const week = new Date(Date.UTC(year + 1, 0, 4));
  await recordUsage(a.id, open, week);
  await recordUsage(a.id, open, jan);
  await recordUsage(b.id, open, new Date(+week - 1));
  await recordUsage(a.id, personal, dec);
  await recordUsage(b.id, personal, dec);
  assert.equal((await readCollectionStats('7', dec)).season.personal.multiple, 0);
  const last = { ...personal, event: 'year_last', multiple: true };
  const changes = await Promise.all([recordUsage(a.id, last, jan), recordUsage(a.id, last, jan)]);
  assert.deepEqual(changes.flat(), [{ action: 'year_last' }]);
  await recordUsage(a.id, { ...last, event: 'year_share' }, jan);
  await recordUsage(guest.id, { ...last, deck: 'club' }, jan);
  const recent = await readCollectionStats('7', jan);
  assert.equal(recent.opened, 1);
  assert.equal(recent.returned, 1);
  assert.deepEqual(recent.season, {
    year,
    personal: { opened: 2, multiple: 1, reachedLast: 1, shared: 1 },
    club: { opened: 1, multiple: 1, reachedLast: 1, shared: 0 },
  });
  const month = await readCollectionStats('30', jan);
  assert.equal(month.opened, 2);
  assert.equal(month.returned, 1);
  assert.deepEqual(month.season, recent.season);
  assert.equal((await readCollectionStats('all', next)).season, null);
  assert.equal(await recordUsage(a.id, last, next), null);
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
  await call(a, 'guest', 403, {});
  await call(guest, 'guest', 409, {}, b.id);
  await call(guest, 'guest', 400, { gameId: 1 });
  assert.equal(await call(guest, 'guest', 200, {}), null);
  const empty = await call(a, 'me', 200);
  assert.equal(empty.pieces.length, 16);
  assert.equal(empty.moves, 0);
  assert.equal(empty.season, null);
  await match(new Date('2020-01-03T00:00:00Z'), '0-1');
  // A crawler's GET must not reconcile old games or write to the collection.
  assert.deepEqual((await call(null, 'player/' + b.id, 200)).pieces, []);
  assert.equal(await db.playerCollection.count({ where: { userId: b.id } }), 0);
  const historical = await call(a, 'me', 200);
  const beforeGrant = await readCollectionStats('all');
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
  // Legacy counters in this fixture are zero, but both completed games are archived.
  const profile = await (await fetch(base + '/api/users/' + a.username)).json();
  assert.equal(profile.completedGames, 2);
  assert.equal(profile.completedWins, 1);
  const address = '/players/' + a.username;
  await checkProfileCards(a, address);
  const html = await (await fetch(base + address + '?piece=1')).text();
  assert.match(html, /2 партии/);
  assert(html.includes(`rel="canonical" href="https://duochess.ru${address}"`));
  assert(html.includes(`property="og:url" content="https://duochess.ru${address}?piece=1"`));
  const english = await (await fetch(base + address + '?piece=1&lang=en')).text();
  for (const [locale, page] of [['ru', html], ['en', english]]) {
    const url = 'https://duochess.ru' + address + (locale === 'en' ? '?lang=en' : '');
    const scripts = [...page.matchAll(/<script id="kaissa-schema" type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
    assert.equal(scripts.length, 1);
    const schema = JSON.parse(scripts[0][1]);
    assert.equal(schema.length, 1);
    assert.equal(schema[0]['@type'], 'ProfilePage');
    assert.equal(schema[0].inLanguage, locale);
    assert.equal(schema[0].url, url);
    assert.equal(schema[0].dateCreated, a.createdAt.toISOString().slice(0, 10));
    assert.deepEqual(schema[0].mainEntity, { '@type': 'Person', name: a.username, url });
    assert.equal(socialImage(page), 'https://duochess.ru/collection/v1/social/01-1.jpg');
  }
  await call(b, 'seen', 409, { id: 3, grade: 1 }, a.id);
  await call(b, 'seen', 204, { id: 3, grade: 1 });
  assert.equal((await call(a, 'me', 200)).pending.length, 1);
  const granted = await readCollectionStats('all');
  assert.equal(granted.awarded, beforeGrant.awarded + 1);
  assert.equal(granted.viewed, beforeGrant.viewed);
  await call(a, 'seen', 204, { id: 3, grade: 1 });
  await call(a, 'seen', 204, { id: 3, grade: 1 });
  const done = await call(a, 'me', 200);
  assert.equal((await readCollectionStats('all')).viewed, beforeGrant.viewed + 1);
  await checkUsage(a, b, guest);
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
  await checkOldProfiles();
  const bot = people.find((u) => u.isBot);
  await call(bot, 'usage', 403, { event: 'collection_open' });
  for (const account of [guest, bot]) {
    const response = await fetch(base + '/players/' + account.username);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('X-Robots-Tag'), 'noindex, follow');
    assert(!(await response.text()).includes('application/ld+json'));
  }
  for (const username of [guest.username, bot.username, 'missing' + Date.now()]) {
    for (const file of ['card.jpg', 'card.en.jpg']) {
      const path = '/players/' + username + '/' + file;
      const response = await fetch(base + path, { redirect: 'error' });
      assert.equal(response.status, 404, path);
      await response.arrayBuffer();
    }
  }
  await checkClub();
  await checkOfferReport();
  const previews = await Promise.all(Array.from({ length: 3 }, () => call(guest, 'guest', 200, {})));
  const offer = await db.guestOffer.findUniqueOrThrow({ where: { userId: guest.id } });
  assert.ok(offer.finishedAt);
  const percent = Number(process.env.GUEST_PIECE_PERCENT || 100);
  if (percent === 0 || percent === 100) assert.equal(offer.showPiece, percent === 100);
  for (const preview of previews)
    assert.deepEqual(preview, offer.showPiece ? { userId: guest.id, gameId: offer.gameId } : null);
  assert.equal(await db.playerCollection.count({ where: { userId: guest.id } }), 0);
  assert.equal(await db.pieceGrant.count({ where: { userId: guest.id } }), 0);
  await call(guest, 'guest', 200, { dismiss: true });
  assert.equal(await call(guest, 'guest', 200, {}), null);
  // Dismissing an invitation cannot forfeit progress. Only a verified claim
  // upgrades this same account and creates a single, permanent pawn.
  const claim = await fetch(base + '/api/auth/claim', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-DuoChess-Player': String(guest.id),
      Cookie: 'kaissa_token=' + jwt.sign(
        { uid: guest.id, username: guest.username, sv: guest.sessionVersion }, process.env.JWT_SECRET,
      ),
    },
    body: JSON.stringify({ username: 'saved' + Date.now(), password: crypto.randomUUID() }),
  });
  assert.equal(claim.status, 200);
  assert.equal((await claim.json()).user.id, guest.id);
  const saved = await db.user.findUniqueOrThrow({ where: { id: guest.id } });
  assert.equal(saved.isGuest, false);
  assert.ok((await db.guestOffer.findUniqueOrThrow({ where: { userId: saved.id } })).claimedAt);
  assert.equal((await call(saved, 'me', 200)).pieces[0].grade, 1);
  assert.equal(await db.pieceGrant.count({ where: { userId: saved.id, piece: 1 } }), 1);
  await call(saved, 'guest', 403, {});
  console.log(
    'Collection: saved counters, v1 rebuild, mixed archive, backfill, concurrent reads, privacy, ownership, guest preview, claim, conversion windows, pins, acknowledgements, club, partner, rating and season OK',
  );
} finally {
  await db.game.deleteMany({ where: { id: { in: games } } });
  await db.user.deleteMany({ where: { id: { in: people.map((u) => u.id) } } });
  await db.$disconnect();
}
