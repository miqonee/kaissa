// Exercise the real auth middleware, migrated PostgreSQL store and HTTP routes in CI.
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { PrismaClient } from '@prisma/client';

const base = process.env.KAISSA_TEST_BASE_URL;
const dbUrl = new URL(process.env.DATABASE_URL);
assert(['localhost', '127.0.0.1'].includes(dbUrl.hostname) && dbUrl.pathname.includes('test'));
assert(/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base));
const db = new PrismaClient();
const ids = [];
const root = '/api/feedback';
const usage = root + '/usage';
const inbox = '/api/admin/feedback';
const kind = 'idea';
async function user(suffix, extra = {}) {
  const username = 'fb' + Date.now() + suffix;
  const result = await db.user.create({ data: { username, ...extra } });
  ids.push(result.id);
  return result;
}
async function call(actor, path, status, body, extra = {}) {
  const headers = { 'X-DuoChess-Player': String(actor?.id), ...extra };
  if (actor) headers.Cookie = 'kaissa_token=' + jwt.sign(
    { uid: actor.id, username: actor.username, sv: actor.sessionVersion }, process.env.JWT_SECRET,
  );
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch(base + path, { method: body ? 'POST' : 'GET', headers, body: JSON.stringify(body) });
  if (res.status < 400) assert.match(res.headers.get('Cache-Control') ?? '', /no-store/);
  if (Array.isArray(status)) {
    assert(status.includes(res.status));
    await res.text();
    return res.status;
  }
  assert.equal(res.status, status, path + ' for ' + actor?.username);
  if (status !== 204) return res.json();
}
try {
  const player = await user('player');
  const other = await user('other');
  const guest = await user('guest', { isGuest: true });
  const bot = await user('bot', { isBot: true });
  const admin = await user('admin', { isAdmin: true });
  const text = '<b>private</b>\n' + '♟'.repeat(100);
  for (const actor of [null, guest, bot]) {
    const status = actor ? 403 : 401;
    await call(actor, root, status);
    await call(actor, root + '/unread', status);
    await call(actor, root + '/status', status);
    await call(actor, usage, status, { event: 'shown' });
    await call(actor, root, status, { text, kind });
  }
  await call(player, inbox, 403);
  const metrics = '/api/admin/metrics?scope=overview&period=';
  const stats = async period => (await call(admin, metrics + period, 200)).feedback;
  await call(player, metrics + '7', 403);
  await call(other, usage, 403, { event: 'shown' }, { 'X-DuoChess-Player': String(player.id) });
  await call(player, usage, 403, { event: 'shown' }, { 'Sec-Fetch-Site': 'cross-site' });
  for (const bad of [{ event: 'sent' }, { event: 'shown', text }, { event: 'attempt', userId: other.id }]) {
    await call(player, usage, 400, bad);
  }
  const initialStats = await stats('7');
  assert.equal(initialStats.period, '7');
  assert.ok(Date.parse(initialStats.trackingSince));
  const before = initialStats.counts;
  await Promise.all(['shown', 'shown', 'home', 'home', 'direct', 'attempt', 'attempt'].map(event =>
    call(player, usage, 204, { event })));
  await call(other, usage, 204, { event: 'direct' });
  const bumped = (action, users, events) => ({
    users: before[action].users + users, events: before[action].events + events,
  });
  assert.deepEqual((await stats('7')).counts, {
    shown: bumped('shown', 1, 1), home: bumped('home', 1, 1), direct: bumped('direct', 2, 2),
    opened: bumped('opened', 2, 3), attempt: bumped('attempt', 1, 2), sent: before.sent,
  });
  // An extra day for the same player affects the event count, never the reach.
  const olderDay = new Date(Date.now() - 10 * 86_400_000);
  const month = (await stats('30')).counts.shown;
  await db.feedbackUsage.create({ data: { bucket: olderDay, userId: player.id, action: 'shown' } });
  assert.deepEqual((await stats('7')).counts.shown, bumped('shown', 1, 1));
  assert.deepEqual((await stats('30')).counts.shown, { ...month, events: month.events + 1 });
  await call(admin, inbox + '/status', 400);
  await call(other, root + '/status', 403, undefined, { 'X-DuoChess-Player': String(player.id) });
  await call(player, root + '/status?targets=2', 400);
  const status = actor => call(actor, root + '/status?targets=1', 200);
  const empty = { unread: false, waiting: false, unreadThreadId: null, waitingThreadId: null };
  assert.deepEqual(await status(player), empty);
  await call(other, root, 403, undefined, { 'X-DuoChess-Player': String(player.id) });
  await call(other, root, 403, { text, kind }, { 'X-DuoChess-Player': String(player.id) });
  await call(other, root, 403, { text, kind }, { 'X-DuoChess-Player': '' });
  for (const bad of [
    { text: ' ', kind }, { text: 'x'.repeat(2001), kind }, { text: '\0', kind },
    { text, kind: 'other' }, { text, kind, ownerId: other.id }, { text, kind, fromAdmin: true },
  ]) await call(player, root, 400, bad);
  await call(player, root, 403, { text, kind }, { 'Sec-Fetch-Site': 'cross-site' });
  const { id } = await call(player, root, 201, { text, kind });
  const firstPost = { threadId_seq: { threadId: id, seq: 1 } };
  const saved = await db.feedbackMessage.findUniqueOrThrow({ where: firstPost });
  await db.feedbackMessage.update({
    where: firstPost, data: { createdAt: new Date(Date.parse(initialStats.trackingSince) - 1000) },
  });
  assert.deepEqual((await stats('7')).counts.sent, before.sent);
  await db.feedbackMessage.update({ where: firstPost, data: { createdAt: saved.createdAt } });
  assert.deepEqual(await status(player), { ...empty, waiting: true, waitingThreadId: id });
  assert.deepEqual(await status(other), empty);
  assert.deepEqual(await call(player, root + '/status', 200), { unread: false, waiting: true });
  const own = root + '/' + id;
  const manage = inbox + '/' + id;
  for (const actor of [other, admin]) {
    await call(actor, own, 404);
    await call(actor, own + '/messages', 404, { revision: 1, text });
    await call(actor, own + '/read', 404, { revision: 1 });
    assert.deepEqual((await call(actor, root, 200)).threads, []);
  }
  await call(player, manage + '/messages', 403, { revision: 1, text });
  await call(player, own + '/messages', 400, { revision: 1, text, fromAdmin: true });
  await call(player, root + '?ownerId=' + other.id, 400);
  await call(player, root + '?before=bad', 400);
  await call(player, own + '?before=-1', 400);
  const initial = await call(player, own, 200);
  assert.equal(initial.thread.owner, undefined);
  assert.equal(initial.messages[0].text, text);
  assert.equal(initial.thread.preview.length, 100);
  assert.equal(initial.thread.waiting, true);
  const pending = await call(admin, inbox + '?waiting=1', 200);
  assert.deepEqual(pending.threads.find(t => t.id === id).owner, { username: player.username });
  assert.equal(pending.threads.find(t => t.id === id).unread, undefined);
  await call(player, own + '/messages', 201, { text: 'More details', revision: 1 });
  await call(admin, manage + '/messages', 409, { text: 'Stale reply', revision: 1 });
  await call(admin, manage + '/messages', 201, { text: 'Thanks', revision: 2 });
  assert.deepEqual((await stats('7')).counts.sent, bumped('sent', 1, 1));
  assert.equal((await call(admin, inbox + '?waiting=1', 200)).threads.some(t => t.id === id), false);
  await call(admin, manage, 200);
  assert.deepEqual(await call(player, root + '/unread', 200), { unread: true });
  assert.deepEqual(await status(player), { ...empty, unread: true, unreadThreadId: id });
  const reply = await call(player, own, 200);
  assert.deepEqual(reply.messages.map(m => [m.seq, m.fromAdmin]), [[1, false], [2, false], [3, true]]);
  assert.equal(reply.messages.at(-1).text, 'Thanks');
  assert(!JSON.stringify(reply).includes(admin.username));
  assert(!JSON.stringify(reply).includes('authorId'));
  await call(admin, manage + '/messages', 201, { text: 'One more thing', revision: 3 });
  await call(player, own + '/read', 404, { revision: 3 });
  assert.deepEqual(await call(player, root + '/unread', 200), { unread: true });
  await call(player, own + '/read', 204, { revision: 4 });
  assert.deepEqual(await call(player, root + '/unread', 200), { unread: false });
  assert.deepEqual(await status(player), empty);
  await call(player, own + '/messages', 201, { text: 'Thanks!', revision: 4 });
  assert.deepEqual(await status(player), { ...empty, waiting: true, waitingThreadId: id });
  assert((await call(admin, inbox + '?waiting=1', 200)).threads.some(t => t.id === id));
  for (let revision = 5; revision <= 21; revision++) {
    const sender = revision % 2 ? admin : player;
    await call(sender, (sender === admin ? manage : own) + '/messages', 201, { text: 'Post ' + revision, revision });
  }
  const newest = await call(player, own, 200);
  const older = await call(player, own + '?before=' + newest.before, 200);
  assert.equal(newest.messages.length, 20);
  assert.deepEqual(older.messages.map(m => m.seq), [1, 2]);
  assert.equal(older.before, null);
  const attempts = await Promise.all(['A', 'B'].map(text =>
    call(admin, manage + '/messages', [201, 409], { revision: newest.thread.revision, text })));
  assert.deepEqual(attempts.sort(), [201, 409]);
  assert.equal((await call(player, own, 200)).thread.revision, 23);
  assert.equal(await db.feedbackMessage.count({ where: { threadId: id } }), 23);
  for (let i = 0; i < 2; i++) await call(player, root, 201, { text, kind });
  await call(player, root, 429, { text, kind });
  assert.deepEqual((await stats('7')).counts.sent, bumped('sent', 1, 3));
  await db.feedbackThread.createMany({
    data: Array.from({ length: 20 }, (_, i) => ({ ownerId: player.id, kind, preview: 'Same timestamp ' + i })),
  });
  const first = await call(player, root, 200);
  const second = await call(player, root + '?before=' + first.next, 200);
  const active = await status(player);
  assert.deepEqual(active, {
    unread: true, waiting: true, unreadThreadId: id, waitingThreadId: first.threads.find(thread => thread.waiting).id,
  });
  assert(!first.threads.some(thread => thread.id === id), 'unread status is independent of the first page');
  assert.equal(first.threads.length, 20);
  assert.equal(second.next, null);
  assert.equal(new Set([...first.threads, ...second.threads].map(t => t.id)).size, 23);
  await db.user.update({ where: { id: admin.id }, data: { isAdmin: false } });
  await call(admin, manage, 403);
  await db.user.delete({ where: { id: player.id } });
  assert.equal(await db.feedbackThread.count({ where: { ownerId: player.id } }), 0);
  assert.equal(await db.feedbackMessage.count({ where: { threadId: id } }), 0);
  assert.equal(await db.feedbackUsage.count({ where: { userId: player.id } }), 0);
  console.log('OK: private feedback, deduplicated usage, UTC periods, confirmed new submissions, owner/admin isolation, reply/read races, limits, paging, revocation and cleanup');
} finally {
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.$disconnect();
}
