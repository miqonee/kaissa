import { Router, type Response } from 'express';
import { z } from 'zod';
import { FEEDBACK_EVENTS, FEEDBACK_KINDS, FEEDBACK_TEXT_LIMIT, type FeedbackStatus } from 'shared';
import { currentUser } from '../auth/auth.js';
import { utcDay } from '../collection/usage.js';
import { asyncRoute } from '../http/asyncRoute.js';
import { prisma } from '../prisma.js';
import { presence } from '../socket/presence.js';

const PAGE = 20;
const positive = z.number().int().positive().max(2147483647);
const idParam = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(positive);
const text = z.string().max(FEEDBACK_TEXT_LIMIT).trim().min(1)
  .refine(value => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff]/u.test(value));
const create = z.object({ kind: z.enum(FEEDBACK_KINDS), text }).strict();
const usage = z.object({ event: z.enum(FEEDBACK_EVENTS) }).strict();
const read = z.object({ revision: positive }).strict();
const append = read.extend({ text });
const cursor = z.string().regex(/^\d{1,13}:[1-9]\d{0,9}$/).transform(value => value.split(':').map(Number))
  .pipe(z.tuple([z.number(), positive]));
const listQuery = z.object({ before: cursor.optional(), waiting: z.literal('1').optional() }).strict();
const historyQuery = z.object({ before: idParam.optional() }).strict();
const statusQuery = z.object({ targets: z.literal('1').optional() }).strict();
const bad = (res: Response) => { res.status(400).json({ error: 'Invalid feedback request' }); };
const missing = (res: Response) => { res.status(404).json({ error: 'Not found' }); };

// One quota per authenticated account, not per IP behind the club proxy.
const limits = new Map<number, { until: number; threads: number; posts: number }>();
setInterval(() => {
  for (const [id, entry] of limits) if (entry.until <= Date.now()) limits.delete(id);
}, 60_000).unref();
function allowPost(res: Response, newThread: boolean) {
  const id: number = res.locals.playerId;
  let entry = limits.get(id);
  const now = Date.now();
  if (!entry || entry.until <= now) {
    entry = { until: now + 60_000, threads: 0, posts: 0 };
    limits.set(id, entry);
  }
  if (entry.posts >= 20 || (newThread && entry.threads >= 3)) {
    res.set('Retry-After', String(Math.ceil((entry.until - now) / 1000)));
    res.status(429).json({ error: 'Too many messages' });
    return false;
  }
  entry.posts++;
  if (newThread) entry.threads++;
  return true;
}

// The mounting point, never the payload, determines the sender's role.
export function feedbackRouter(admin: boolean) {
  const router = Router();
  const scope = (res: Response) => admin ? {} : { ownerId: res.locals.playerId as number };
  const select = {
    id: true, kind: true, preview: true, lastPostedAt: true, revision: true, waiting: true,
    ...(admin ? { owner: { select: { username: true } } } : { unread: true }),
  } as const;
  router.use(asyncRoute(async (req, res, next) => {
    res.set('Cache-Control', 'private, no-store').set('X-Robots-Tag', 'noindex');
    const user = await currentUser(req);
    if (!user) return void res.status(401).json({ error: 'Sign in required' });
    // Cookies can change in a second tab. Bind this view to its original player;
    // the header is a precondition, never a source of identity or privileges.
    if (user.isGuest || user.isBot || (admin && !user.isAdmin) || req.get('X-DuoChess-Player') !== String(user.id)) {
      return void res.status(403).json({ error: 'Access denied' });
    }
    if (req.method === 'POST' && (!req.is('application/json') ||
        (req.get('Sec-Fetch-Site') && req.get('Sec-Fetch-Site') !== 'same-origin'))) {
      return void res.status(403).json({ error: 'Invalid request origin or content type' });
    }
    res.locals.playerId = user.id;
    next();
  }));

  if (!admin) {
    router.post('/usage', asyncRoute(async (req, res) => {
      const input = usage.safeParse(req.body);
      if (!input.success) return bad(res);
      const key = { userId: res.locals.playerId as number, bucket: utcDay(new Date()), action: input.data.event };
      // Reloads and concurrent tabs share one impression/open per day and entry point.
      // Explicit retries are separate attempts. Never accept a client-reported success.
      if (key.action === 'attempt') {
        await prisma.feedbackUsage.upsert({
          where: { bucket_userId_action: key }, create: key, update: { events: { increment: 1 } },
        });
      } else {
        await prisma.feedbackUsage.createMany({ data: [key], skipDuplicates: true });
      }
      res.sendStatus(204);
    }));

    router.get('/unread', asyncRoute(async (_req, res) => {
      const reply = await prisma.feedbackThread.findFirst({ where: { ...scope(res), unread: true }, select: { id: true } });
      res.json({ unread: !!reply });
    }));

    router.get('/status', asyncRoute(async (req, res) => {
      const query = statusQuery.safeParse(req.query);
      if (!query.success) return bad(res);
      const orderBy = [{ lastPostedAt: 'desc' }, { id: 'desc' }] as const;
      const newest = (flag: 'unread' | 'waiting') => prisma.feedbackThread.findFirst({
        where: { ...scope(res), [flag]: true }, orderBy: [...orderBy], select: { id: true },
      });
      const [unread, waiting] = await Promise.all([newest('unread'), newest('waiting')]);
      res.json({
        unread: !!unread, waiting: !!waiting,
        ...(query.data.targets && { unreadThreadId: unread?.id ?? null, waitingThreadId: waiting?.id ?? null }),
      } satisfies FeedbackStatus);
    }));

    router.post('/', asyncRoute(async (req, res) => {
      const parsed = create.safeParse(req.body);
      if (!parsed.success) return bad(res);
      if (!allowPost(res, true)) return;
      const { kind, text } = parsed.data;
      const ownerId: number = res.locals.playerId;
      const thread = await prisma.feedbackThread.create({
        data: {
          ownerId, kind, preview: [...text.replace(/\s+/g, ' ')].slice(0, 100).join(''),
          messages: { create: { seq: 1, authorId: ownerId, fromAdmin: false, text } },
        },
        select: { id: true },
      });
      presence.feedbackChanged(ownerId);
      res.status(201).json(thread);
    }));

    router.post('/:id/read', asyncRoute(async (req, res) => {
      const id = idParam.safeParse(req.params.id);
      const body = read.safeParse(req.body);
      if (!id.success || !body.success) return bad(res);
      // Reading an old tab must never hide a newer reply or reorder the inbox.
      const { count } = await prisma.feedbackThread.updateMany({
        where: { ...scope(res), id: id.data, revision: body.data.revision, unread: true },
        data: { unread: false },
      });
      if (!count) return missing(res);
      presence.feedbackChanged(res.locals.playerId);
      res.sendStatus(204);
    }));
  }

  router.get('/', asyncRoute(async (req, res) => {
    const query = listQuery.safeParse(req.query);
    if (!query.success || (!admin && query.data.waiting)) return bad(res);
    const { before, waiting } = query.data;
    const rows = await prisma.feedbackThread.findMany({
      where: {
        ...scope(res), waiting: waiting ? true : undefined,
        ...(before ? { OR: [
          { lastPostedAt: { lt: new Date(before[0]) } },
          { lastPostedAt: new Date(before[0]), id: { lt: before[1] } },
        ] } : {}),
      },
      orderBy: [{ lastPostedAt: 'desc' }, { id: 'desc' }], take: PAGE + 1, select,
    });
    const last = rows[PAGE - 1];
    res.json({
      threads: rows.slice(0, PAGE),
      next: rows.length > PAGE ? last.lastPostedAt.getTime() + ':' + last.id : null,
    });
  }));

  router.get('/:id', asyncRoute(async (req, res) => {
    const id = idParam.safeParse(req.params.id);
    const query = historyQuery.safeParse(req.query);
    if (!id.success || !query.success) return bad(res);
    const thread = await prisma.feedbackThread.findUnique({ where: { id: id.data, ...scope(res) }, select });
    if (!thread) return missing(res);
    const rows = await prisma.feedbackMessage.findMany({
      where: { threadId: thread.id, seq: { lte: thread.revision, lt: query.data.before } },
      orderBy: { seq: 'desc' }, take: PAGE + 1,
      select: { seq: true, fromAdmin: true, text: true, createdAt: true },
    });
    res.json({ thread, before: rows.length > PAGE ? rows[PAGE - 1].seq : null, messages: rows.slice(0, PAGE).reverse() });
  }));

  router.post('/:id/messages', asyncRoute(async (req, res) => {
    const id = idParam.safeParse(req.params.id);
    const parsed = append.safeParse(req.body);
    if (!id.success || !parsed.success) return bad(res);
    if (!allowPost(res, false)) return;
    const { revision, text } = parsed.data;
    const where = { id: id.data, ...scope(res) };
    const updated = await prisma.$transaction(async tx => {
      // Optimistic concurrency: do not reply past an unseen message, or mark it read.
      const [thread] = await tx.feedbackThread.updateManyAndReturn({
        where: { ...where, revision },
        data: { revision: { increment: 1 }, waiting: !admin, unread: admin, lastPostedAt: new Date() },
        select: { ownerId: true },
      });
      if (!thread) return null;
      await tx.feedbackMessage.create({
        data: { threadId: id.data, seq: revision + 1, authorId: res.locals.playerId, fromAdmin: admin, text },
      });
      return thread;
    });
    if (!updated) {
      if (!await prisma.feedbackThread.findUnique({ where, select: { id: true } })) return missing(res);
      return void res.status(409).json({ error: 'Conversation has changed' });
    }
    presence.feedbackChanged(updated.ownerId);
    res.status(201).json({ id: id.data });
  }));

  return router;
}
