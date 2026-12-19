// Run only against a disposable local PostgreSQL database and a local test server.
// DATABASE_URL=... KAISSA_TEST_BASE_URL=http://127.0.0.1:4417 node --import tsx scripts/smoke-accounts-ratings.mjs
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { io } from "socket.io-client";
import { readActivity } from "../server/src/admin/activityStats.ts";
import {
  saveGameResult,
  loadPlayerRatings,
} from "../server/src/ratings/service.ts";
const dbUrl = new URL(process.env.DATABASE_URL ?? "http://invalid");
const base = process.env.KAISSA_TEST_BASE_URL ?? "";
assert(
  ["127.0.0.1", "localhost"].includes(dbUrl.hostname) &&
    /test/.test(dbUrl.pathname),
  "Use a dedicated LOCAL test database",
);
assert(
  /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base),
  "Use a local test server",
);
const db = new PrismaClient();
const prefix = `ux_${Date.now()}`;
const sockets = [];
async function request(path, body, cookie) {
  const res = await fetch(base + path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return {
    status: res.status,
    body: await res.json(),
    cookie: res.headers.get("set-cookie")?.split(";")[0],
  };
}
async function connect(cookie) {
  const socket = io(base, {
    transports: ["websocket"],
    extraHeaders: { Cookie: cookie },
    reconnection: false,
  });
  sockets.push(socket);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Socket connect timeout")),
      5000,
    );
    socket.once("connect", () => {
      clearTimeout(timer);
      resolve();
    });
    socket.once("connect_error", reject);
  });
  return socket;
}
try {
  const users = await Promise.all(
    [1, 2, 3, 4].map((i) =>
      db.user.create({
        data: { username: `${prefix}_${i}`, passwordHash: null },
      }),
    ),
  );
  const guest = await request("/api/auth/guest", {});
  assert.equal(guest.status, 201);
  assert.equal(guest.body.user.isGuest, true);
  const repeated = await request("/api/auth/guest", {}, guest.cookie);
  assert.equal(repeated.body.user.id, guest.body.user.id);
  const previous = await db.game.create({
    data: {
      mode: "crazyhouse",
      status: "finished",
      result: "1/2-1/2",
      reason: "repetition",
      ratingKind: "guest",
      participants: {
        create: [
          {
            userId: guest.body.user.id,
            team: 1,
            color: "w",
            boardIndex: 0,
            ratingBefore: 1200,
            ratingAfter: 1200,
            wasGuest: true,
          },
          {
            userId: users[0].id,
            team: 2,
            color: "b",
            boardIndex: 0,
            ratingBefore: 1200,
            ratingAfter: 1200,
          },
        ],
      },
    },
  });
  const oldSocket = await connect(guest.cookie);
  const disconnected = new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Old socket was not revoked")),
      5000,
    );
    oldSocket.once("disconnect", () => {
      clearTimeout(timer);
      resolve();
    });
  });
  const claims = await Promise.all(
    [1, 2].map(() =>
      request(
        "/api/auth/claim",
        { username: `${prefix}_claimed`, password: "local-test-password" },
        guest.cookie,
      ),
    ),
  );
  const claimed = claims.find((r) => r.status === 200);
  assert(claimed);
  assert.equal(claims.filter((r) => r.status === 200).length, 1);
  await disconnected;
  assert.equal(claimed.body.user.id, guest.body.user.id);
  assert.equal(claimed.body.user.isGuest, false);
  assert.equal(
    (await request("/api/auth/me", undefined, guest.cookie)).status,
    401,
  );
  assert.equal(
    (await request("/api/auth/me", undefined, claimed.cookie)).body.user.id,
    guest.body.user.id,
  );
  assert.equal(
    await db.gameParticipant.count({
      where: { gameId: previous.id, userId: guest.body.user.id },
    }),
    1,
  );
  const stale = await connect(guest.cookie);
  const denied = await stale.timeout(5000).emitWithAck("lobby:join", "invalid");
  assert.equal(denied.ok, false);
  console.log(
    "OK: guest reuse, concurrent claim, stable user ID, history preservation, old HTTP/socket sessions revoked",
  );

  const registered = await request("/api/auth/register", {
    username: `${prefix}_admin`,
    password: "local-test-password",
  });
  assert.equal(registered.status, 201);
  assert.equal(registered.body.user.isAdmin, false);
  const login = await request("/api/auth/login", {
    username: `${prefix}_claimed`,
    password: "local-test-password",
  });
  assert.equal(login.status, 200);
  await request("/api/auth/logout", {}, login.cookie);
  assert.equal(
    (await request("/api/auth/me", undefined, login.cookie)).status,
    401,
  );
  console.log(
    "OK: registration has no administrative privileges; login and logout validate session version",
  );

  async function game(mode = "team", kind = "rated", players = users) {
    const ffa = mode === "three-player";
    const row = await db.game.create({
      data: {
        mode,
        ratingKind: kind,
        participants: {
          create: players.map((u, i) => ({
            userId: u.id,
            team: ffa ? i + 1 : i < players.length / 2 ? 1 : 2,
            seat: ffa ? i : null,
            color: i < players.length / 2 ? "w" : "b",
            boardIndex: 0,
            moveSlot: i % 2,
            ratingBefore: 1200,
            wasGuest: !!u.isGuest,
          })),
        },
      },
    });
    return {
      ...row,
      participants: players.map((u, i) => ({
        uid: u.id,
        team: ffa ? i + 1 : i < players.length / 2 ? 1 : 2,
        ...(ffa ? { seat: i, place: i + 1 } : {}),
        ratingBefore: 1200,
        ratingAfter: null,
        isGuest: !!u.isGuest,
        isBot: !!u.isBot,
      })),
    };
  }
  const rated = await game();
  await Promise.all([
    saveGameResult(rated, "1-0", "checkmate", 0),
    saveGameResult(rated, "1-0", "checkmate", 0),
  ]);
  assert.equal(
    await db.ratingHistory.count({ where: { gameId: rated.id } }),
    4,
  );
  const first = await db.modeRating.findUniqueOrThrow({
    where: { userId_mode: { userId: users[0].id, mode: "team" } },
  });
  assert.equal(first.rating, 1216);
  assert.equal(first.wins, 1);
  const prepared = await loadPlayerRatings(
    [{ uid: users[0].id, username: users[0].username, rating: 999 }],
    "team",
  );
  assert.equal(prepared[0].rating, 1216);
  const early = await game("team");
  const attempts = await Promise.all([
    saveGameResult(early, "1-0", "resign", 0),
    saveGameResult(early, "1-0", "resign", 0),
  ]);
  assert(attempts.every((attempt) => attempt.ratingKind === "early-resign"));
  // A stale retry must return the committed verdict, not reclassify the match.
  assert.equal((await saveGameResult(early, "1-0", "checkmate", 0)).ratingKind, "early-resign");
  const unchanged = await db.modeRating.findUniqueOrThrow({
    where: { userId_mode: { userId: users[0].id, mode: "team" } },
  });
  assert.deepEqual([unchanged.rating, unchanged.wins, unchanged.trainingWins], [1216, 1, 1]);
  assert.equal(await db.ratingHistory.count({ where: { gameId: early.id } }), 0);
  console.log("OK: concurrent early resignation settles once; retries preserve the unrated verdict");

  const training = await game("bughouse", "bots");
  await saveGameResult(training, "0-1", "resign", 1);
  const practice = await db.modeRating.findUniqueOrThrow({
    where: { userId_mode: { userId: users[0].id, mode: "bughouse" } },
  });
  assert.equal(practice.rating, 1200);
  assert.equal(practice.losses, 0);
  assert.equal(practice.trainingLosses, 1);
  assert.equal(
    await db.ratingHistory.count({ where: { gameId: training.id } }),
    0,
  );
  const guestTraining = await game("crazyhouse", "guest", [
    { ...users[0], isGuest: true },
    users[1],
  ]);
  await saveGameResult(guestTraining, "1/2-1/2", "repetition", 0);
  const guestStats = await db.modeRating.findUniqueOrThrow({
    where: { userId_mode: { userId: users[0].id, mode: "crazyhouse" } },
  });
  assert.equal(guestStats.rating, 1200);
  assert.equal(guestStats.trainingDraws, 1);
  assert.equal(guestStats.draws, 0);
  console.log(
    "OK: mode-specific Elo, concurrent finalization once only, bot/guest training excluded from ratings",
  );

  const rollback = await game("crazyhouse-team");
  const broken = {
    ...rollback,
    participants: rollback.participants.map((p, i) =>
      i === 3 ? { ...p, uid: 2147483000 } : p,
    ),
  };
  await assert.rejects(saveGameResult(broken, "1-0", "checkmate", 0));
  assert.equal(
    (await db.game.findUniqueOrThrow({ where: { id: rollback.id } })).status,
    "active",
  );
  assert.equal(
    await db.modeRating.count({
      where: {
        mode: "crazyhouse-team",
        userId: { in: users.map((u) => u.id) },
      },
    }),
    0,
  );
  assert.equal(
    await db.ratingHistory.count({ where: { gameId: rollback.id } }),
    0,
  );
  await saveGameResult(rollback, "1/2-1/2", "stalemate", 0);
  assert.equal(
    (await db.game.findUniqueOrThrow({ where: { id: rollback.id } })).result,
    "1/2-1/2",
  );
  console.log(
    "OK: failed finalization rolls back result, counters and rating history; retry succeeds",
  );

  const leaderboard = await request("/api/users/leaderboard?mode=team");
  assert(
    leaderboard.body.leaderboard.some(
      (r) => r.userId === users[0].id && r.rating === 1216 && r.provisional,
    ),
  );
  const profile = await request(
    `/api/users/${users[0].username}?mode=bughouse`,
  );
  assert.equal(profile.body.mode, "bughouse");
  assert.equal(profile.body.ratingHistory.length, 0);
  const archive = await request(
    `/api/games/archive?mode=team&player=${prefix}&kind=rated`, undefined, registered.cookie,
  );
  assert.equal(archive.status, 200);
  assert(archive.body.games.some((g) => g.id === rated.id));
  assert(
    archive.body.games.every(
      (g) => g.mode === "team" && g.ratingKind === "rated",
    ),
  );
  const oldDraw = await db.game.create({
    data: {
      mode: "team",
      status: "finished",
      result: "*",
      reason: "repetition",
      participants: {
        create: [
          {
            userId: users[0].id,
            team: 1,
            color: "w",
            boardIndex: 0,
            ratingBefore: 1320,
            ratingAfter: 1316,
          },
        ],
      },
    },
  });
  const draws = await request(
    `/api/games/archive?result=draw&player=${users[0].username}`, undefined, registered.cookie,
  );
  assert.equal(
    draws.body.games.find((g) => g.id === oldDraw.id)?.result,
    "1/2-1/2",
  );
  const oldRow = await db.game.findUniqueOrThrow({ where: { id: oldDraw.id } });
  assert.equal(oldRow.result, "*");
  console.log(
    "OK: registered archive, mode/player/rating filters, leaderboard and profile; legacy draws normalized without rewriting history",
  );

  // A player eliminated from A may start and finish B before A is settled.
  const mode = "three-player";
  const player = registered.body.user;
  const key = { userId: player.id, mode };
  const older = await game(mode, "rated", [users[0], users[1], player]);
  const newer = await game(mode, "rated", [player, users[2], users[3]]);
  await saveGameResult(newer, "ffa", "last-standing", 0);
  const saved = await saveGameResult(older, "ffa", "last-standing", 0);
  assert.deepEqual(saved.ratings.find(p => p.uid === player.id), { uid: player.id, before: 1216, after: 1200 });
  const retried = await saveGameResult(older, "ffa", "last-standing", 0, "resign");
  assert.equal(retried.ratingKind, "rated");
  assert.deepEqual(retried.ratings.find(p => p.uid === player.id), saved.ratings.find(p => p.uid === player.id));
  assert.equal((await db.modeRating.findUniqueOrThrow({ where: { userId_mode: key } })).rating, 1200);
  assert.deepEqual(await db.ratingHistory.findMany({
    where: key, orderBy: { id: "asc" }, select: { value: true, delta: true },
  }), [{ value: 1216, delta: 16 }, { value: 1200, delta: -16 }]);
  const snapshot = await db.gameParticipant.findUniqueOrThrow({
    where: { gameId_userId: { gameId: older.id, userId: player.id } },
  });
  assert.equal(snapshot.ratingBefore, 1200);
  const replay = await request(`/api/games/${older.id}`, undefined, registered.cookie);
  const transition = replay.body.game.participants.find(p => p.userId === player.id);
  assert.deepEqual([transition.ratingBefore, transition.ratingAfter], [1216, 1200]);
  // Also race two different results so a serializable retry must read the new balance.
  const concurrent = await Promise.all([
    game(mode, "rated", [users[0], users[1], player]),
    game(mode, "rated", [player, users[2], users[3]]),
  ]);
  await Promise.all(concurrent.map(g => saveGameResult(g, "ffa", "last-standing", 0)));
  const both = await db.modeRating.findUniqueOrThrow({ where: { userId_mode: key } });
  assert.deepEqual([both.rating, both.wins, both.losses], [1200, 2, 2]);
  console.log("OK: overlapping FFA matches retain both deltas, the starting snapshot and the settled transition");

  // Force a floor crossing and a stale early finish. Only the applied delta goes into history.
  const lateEarly = await game(mode, "rated", [users[0], users[1], player]);
  const floorGame = await game(mode, "rated", [users[0], users[1], player]);
  await db.modeRating.update({ where: { userId_mode: key }, data: { rating: 108 } });
  await saveGameResult(floorGame, "ffa", "last-standing", 0);
  await saveGameResult(lateEarly, "ffa", "last-standing", 0, "resign");
  const floored = await db.modeRating.findUniqueOrThrow({ where: { userId_mode: key } });
  assert.deepEqual([floored.rating, floored.losses, floored.trainingLosses], [100, 3, 1]);
  assert.deepEqual(await db.ratingHistory.findMany({
    where: { ...key, gameId: { in: [floorGame.id, lateEarly.id] } },
    select: { value: true, delta: true },
  }), [{ value: 100, delta: -8 }]);

  // Equal Elo and nine rated games. Five zero-ply losses must not break the tie.
  const peer = users[3];
  const opponent = await db.user.create({ data: { username: `${prefix}_early` } });
  const board = async mode => (await request(`/api/users/leaderboard?mode=${mode}`)).body.leaderboard;
  function rank(rows, user) {
    const index = rows.findIndex(r => r.userId === user.id);
    assert(index >= 0, `Missing leaderboard row for ${user.username}`);
    return index + 1;
  }
  for (let i = 0; i < 9; i++) {
    await saveGameResult(await game("crazyhouse", "rated", [peer, player]), "1/2-1/2", "repetition", 0);
  }
  const beforeSeries = await readActivity("7");
  for (let i = 0; i < 5; i++) {
    await saveGameResult(await game("crazyhouse", "rated", [opponent, player]), "1-0", "resign", 0);
  }
  const standings = await board("crazyhouse");
  const row = standings.find(r => r.userId === player.id);
  assert.deepEqual([row.rating, row.ratedGames, row.trainingGames, row.totalGames, row.provisional], [1200, 9, 5, 14, true]);
  assert(rank(standings, peer) < rank(standings, player));
  const trainingOnly = standings.find(r => r.userId === opponent.id);
  assert.deepEqual([trainingOnly.hasRating, trainingOnly.ratedGames, trainingOnly.wins], [false, 0, 5]);
  const overall = await board("all");
  assert(rank(overall, player) < rank(overall, peer));
  const details = (await request(`/api/users/${player.username}?mode=crazyhouse`, undefined, registered.cookie)).body;
  const stats = details.user.modeRatings.find(r => r.mode === "crazyhouse");
  assert.deepEqual([stats.rating, stats.draws, stats.losses, stats.trainingLosses, details.ratingHistory.length], [1200, 9, 0, 5, 9]);
  const mine = await request("/api/games/mine?mode=crazyhouse&kind=training&result=loss", undefined, registered.cookie);
  assert.equal(mine.body.games.length, 5);
  assert(mine.body.games.every(g => g.ratingKind === "early-resign" && g.status === "finished"));
  const afterSeries = await readActivity("7");
  for (const field of ["started", "finished", "earlyResignations"]) {
    assert.equal(afterSeries[field] - beforeSeries[field], 5, field);
  }
  for (const field of ["abandoned", "active", "recordedMoves", "distinctHumanMovers"]) {
    assert.equal(afterSeries[field], beforeSeries[field], field);
  }
  console.log("OK: early losses at 9/10 affect training, totals and admin activity only");

  // Put the tie at the SQL limit. Sorting the already selected 50 rows would be too late.
  const leaders = await db.user.createManyAndReturn({
    data: Array.from({ length: 50 - rank(standings, peer) }, (_, i) => ({ username: `${prefix}_top_${i}` })),
    select: { id: true },
  });
  try {
    await db.modeRating.createMany({
      data: leaders.map(u => ({ userId: u.id, mode: "crazyhouse", rating: 1800, wins: 1 })),
    });
    assert.equal((await board("crazyhouse"))[49].userId, peer.id);
    // One additional rated draw wins the tiebreak, even with a higher user ID.
    await saveGameResult(await game("crazyhouse", "rated", [player, opponent]), "1/2-1/2", "repetition", 0);
    const last = (await board("crazyhouse"))[49];
    assert.deepEqual([last.userId, last.ratedGames, last.provisional], [player.id, 10, false]);
  } finally {
    await db.user.deleteMany({ where: { id: { in: leaders.map(u => u.id) } } });
  }
  console.log("OK: rated games and stable ID decide the top-50 cutoff");
} finally {
  for (const s of sockets) s.disconnect();
  await db.$disconnect();
  const { prisma } = await import("../server/src/prisma.ts");
  await prisma.$disconnect();
}
