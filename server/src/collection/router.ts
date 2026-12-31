import { Router } from 'express';
import { z } from 'zod';
import { currentPayload, currentUser } from '../auth/auth.js';
import { sendCollectionGoal } from '../analytics/collectionMetrica.js';
import { asyncRoute } from '../http/asyncRoute.js';
import { prisma } from '../prisma.js';
import { guestPreview } from './guest.js';
import { publicCollection } from './public.js';
import { loadCollection, recap } from './service.js';
import { seasonYear } from './rules.js';
import { clubReview } from './club.js';
import { recordUsage } from './usage.js';

export const collectionRouter = Router();
const id = z.number().int().min(1).max(16);
const slots = z.object({ ids: z.array(id).min(1).max(3) }).strict();
const seen = z.object({ id, grade: z.number().int().min(1).max(3) }).strict();
const usage = z.discriminatedUnion('event', [
  z.object({ event: z.literal('collection_open') }).strict(),
  z.object({
    event: z.enum(['year_open', 'year_last', 'year_share']),
    year: z.number().int(), deck: z.enum(['personal', 'club']), multiple: z.boolean(),
  }).strict(),
]).refine(e => e.event !== 'year_last' || e.multiple);
const progress = z
  .object({ year: z.number().int(), step: z.number().int().min(0).max(5), hidden: z.boolean() })
  .strict();
collectionRouter.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'private, no-store');
  next();
});
collectionRouter.get(
  '/player/:id',
  asyncRoute(async (req, res) => {
    const uid = Number(req.params.id);
    if (!Number.isInteger(uid) || uid < 1 || uid > 2147483647) return void res.sendStatus(400);
    const target = await prisma.user.findFirst({
      where: { id: uid, isGuest: false, isBot: false, isArchived: false },
      select: { id: true },
    });
    if (!target) return void res.sendStatus(404);
    res.json(await publicCollection(target.id));
  }),
);
collectionRouter.post(
  '/guest',
  asyncRoute(async (req, res) => {
    const user = await currentUser(req);
    if (!user?.isGuest || user.isBot) return void res.sendStatus(403);
    if (req.get('X-DuoChess-Player') !== String(user.id)) return void res.sendStatus(409);
    const input = z.object({ dismiss: z.boolean().optional() }).strict().safeParse(req.body);
    if (!input.success) return void res.sendStatus(400);
    if (input.data.dismiss) {
      await prisma.guestOffer.updateMany({
        where: { userId: user.id, dismissedAt: null, claimedAt: null },
        data: { dismissedAt: new Date() },
      });
      return void res.json(null);
    }
    res.json(await guestPreview(user.id));
  }),
);
// Signed-in guests and accounts without games can view the club deck too.
collectionRouter.get(
  '/club',
  asyncRoute(async (req, res) => {
    const year = seasonYear(new Date());
    if (!year) return void res.sendStatus(404);
    const user = await currentUser(req);
    if (!user || user.isBot) return void res.sendStatus(403);
    if (req.get('X-DuoChess-Player') !== String(user.id)) return void res.sendStatus(409);
    const data = await clubReview(year);
    if (seasonYear(new Date()) !== year) return void res.sendStatus(404);
    res.json(data);
  }),
);
collectionRouter.post(
  '/usage',
  asyncRoute(async (req, res) => {
    const site = req.get('sec-fetch-site');
    const session = currentPayload(req);
    if (!session || (site && site !== 'same-origin')) return void res.sendStatus(403);
    if (req.get('X-DuoChess-Player') !== String(session.uid)) return void res.sendStatus(409);
    const input = usage.safeParse(req.body);
    if (!input.success) return void res.sendStatus(400);
    const event = input.data;
    const deck = event.event === 'collection_open' ? undefined : event.deck;
    const now = new Date();
    if (event.event !== 'collection_open' && event.year !== seasonYear(now)) return void res.sendStatus(404);
    // Validate the session without loading ratings or updating guest activity.
    // Eligibility for the personal deck is already cached in the collection.
    const user = await prisma.user.findUnique({
      where: {
        id: session.uid, sessionVersion: session.sv, isBot: false, isArchived: false,
        isGuest: deck === 'club' ? undefined : false,
        collection: event.event !== 'collection_open' && event.deck === 'personal'
          ? { progress: { path: ['byYear', String(event.year)], gt: 0 } }
          : undefined,
      },
      select: { id: true },
    });
    if (!user) return void res.sendStatus(403);
    const added = await recordUsage(user.id, event, now);
    if (!added) return void res.sendStatus(404);
    for (const { action } of added) void sendCollectionGoal(req, action, deck);
    res.sendStatus(204);
  }),
);
collectionRouter.use(
  asyncRoute(async (req, res, next) => {
    const user = await currentUser(req);
    if (!user || user.isGuest || user.isBot) return void res.sendStatus(403);
    if (req.get('X-DuoChess-Player') !== String(user.id)) return void res.sendStatus(409);
    res.locals.playerId = user.id;
    next();
  }),
);
collectionRouter.get(
  '/me',
  asyncRoute(async (_req, res) => {
    res.json(await loadCollection(res.locals.playerId));
  }),
);
collectionRouter.post(
  '/seen',
  asyncRoute(async (req, res) => {
    const input = seen.safeParse(req.body);
    if (!input.success) return void res.sendStatus(400);
    const { id: piece, grade } = input.data;
    const [grant] = await prisma.pieceGrant.updateManyAndReturn({
      where: { userId: res.locals.playerId, piece, grade, seenAt: null },
      data: { seenAt: new Date() },
      select: { gameId: true },
    });
    if (grant?.gameId) void sendCollectionGoal(req, 'award_seen', undefined, grant.gameId);
    res.sendStatus(204);
  }),
);
collectionRouter.post(
  '/pins',
  asyncRoute(async (req, res) => {
    const input = slots.safeParse(req.body);
    if (!input.success) return void res.sendStatus(400);
    const userId: number = res.locals.playerId;
    const { ids } = input.data;
    const earned = await prisma.pieceGrant.findMany({
      where: { userId },
      select: { piece: true },
      distinct: ['piece'],
    });
    if (
      ids.length !== Math.min(3, earned.length) ||
      new Set(ids).size !== ids.length ||
      ids.some((piece) => !earned.some((a) => a.piece === piece))
    )
      return void res.sendStatus(400);
    await prisma.playerCollection.update({ where: { userId }, data: { pinned: ids } });
    res.json({ pinned: ids });
  }),
);
collectionRouter.get(
  '/year',
  asyncRoute(async (req, res) => {
    const year = seasonYear(new Date());
    if (!year) return void res.sendStatus(404);
    const tz = typeof req.query.zone === 'string' && req.query.zone.length < 70 ? req.query.zone : undefined;
    const data = await recap(res.locals.playerId, year, tz);
    if (!data.games || seasonYear(new Date()) !== year) return void res.sendStatus(404);
    res.json(data);
  }),
);
collectionRouter.post(
  '/year',
  asyncRoute(async (req, res) => {
    const input = progress.safeParse(req.body);
    if (!input.success) return void res.sendStatus(400);
    const { year, step, hidden } = input.data;
    if (seasonYear(new Date()) !== year) return void res.sendStatus(404);
    await prisma.playerCollection.updateMany({
      where: {
        userId: res.locals.playerId,
        ...(hidden
          ? {}
          : {
              OR: [{ recapYear: null }, { recapYear: { not: year } }, { recapHidden: false }],
            }),
      },
      data: { recapYear: year, recapStep: step, recapHidden: hidden },
    });
    res.sendStatus(204);
  }),
);
