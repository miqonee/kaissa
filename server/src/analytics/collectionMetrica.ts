import type { Request } from 'express';
import type { CollectionEvent, ReviewDeck } from 'shared';
import { env } from '../env.js';
import { prisma } from '../prisma.js';
import { origins, publicAnalyticsEnabled, sendMeasurement } from './measurement.js';

type Goal = CollectionEvent['event'] | 'award_seen';
let inFlight = 0;

// The only caller is a successful first-party write. Never copy a page URL,
// profile, game or card into the measurement, or create a synthetic pageview.
export async function sendCollectionGoal(req: Request, goal: Goal, deck?: ReviewDeck, awardGameId?: number | null) {
  if (!publicAnalyticsEnabled || inFlight >= 8) return;
  const origin = req.get('origin') ?? '';
  const site = req.get('sec-fetch-site');
  const cid = req.get('x-duochess-metrica');
  if (!origins.has(origin) || (site && site !== 'same-origin') || req.get('dnt') === '1' ||
      req.get('sec-gpc') === '1' || !cid || !/^[0-9]{1,20}$/.test(cid) || req.cookies?._ym_uid !== cid) return;
  inFlight++;
  try {
    if (req.get('x-duochess-award-game') !== undefined) {
      // Only a ceremony viewed on the result screen needs a public game check.
      if (goal !== 'award_seen' || !awardGameId || req.get('x-duochess-award-game') !== String(awardGameId)) return;
      const game = await prisma.game.findUnique({ where: { id: awardGameId }, select: { analyticsPublic: true } });
      if (!game?.analyticsPublic) return;
    }
    const body = new URLSearchParams({
      tid: '113120948', cid, ms: env.metricaMeasurementToken, t: 'event', ea: goal,
      dl: origin + (deck ? '/' : '/achievements'), et: String(Math.floor(Date.now() / 1000)),
    });
    if (deck) body.set('params', JSON.stringify({ deck }));
    await sendMeasurement(body);
  } catch {
    // Best effort only. Never log the token, ClientID or request.
  } finally {
    inFlight--;
  }
}
