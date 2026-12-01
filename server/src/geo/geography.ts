import type { IncomingHttpHeaders } from 'node:http';
import type { Request, Response } from 'express';
import { env } from '../env.js';
import { prisma } from '../prisma.js';
import { geographyDay, makeCountryResolver } from './country.js';

import { loadLocalCountryLookup, makeLocalCountryResolver } from './localCountry.js';

const localRequested = Boolean(env.geoLocalDatabase);
const localLookup = localRequested && env.geoLocalEdgeSecret.length >= 32
  ? await loadLocalCountryLookup(env.geoLocalDatabase)
  : undefined;
const localResolver = localLookup ? makeLocalCountryResolver(env.geoLocalEdgeSecret, localLookup) : undefined;
const resolveCountry = makeCountryResolver(env.geoEdgeSecret);
export const geographyEnabled = localRequested ? Boolean(localResolver) : env.geoEdgeSecret.length >= 32;
const VISIT_COOKIE = 'kaissa_geo_visit';
const VISIT_TTL = 30 * 60 * 1000;
const KEEP_DAYS = 90;

export function countryForRequest(headers: IncomingHttpHeaders): string | undefined {
  if (localRequested) return localResolver?.(headers);
  return resolveCountry(headers['x-duochess-geo-token'], headers['cf-ipcountry']);
}

export async function geographyVisit(req: Request, res: Response): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  const country = countryForRequest(req.headers);
  // A JS-only same-origin request. Ordinary cross-site forms cannot send this header.
  if (!country || req.get('x-duochess-visit') !== '1' || req.cookies?.[VISIT_COOKIE] === '1'
    || (req.get('sec-fetch-site') !== undefined && req.get('sec-fetch-site') !== 'same-origin')) {
    res.sendStatus(204);
    return;
  }
  try {
    const day = geographyDay();
    await prisma.geographyDay.upsert({
      where: { day_country: { day, country } },
      create: { day, country, visits: 1 },
      update: { visits: { increment: 1 } },
    });
    // Every session gets the same marker; it does not identify a browser or account.
    res.cookie(VISIT_COOKIE, '1', { httpOnly: true, sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production', path: '/api/geography/visit', maxAge: VISIT_TTL });
  } catch {
    console.warn('[geography] Visit counter unavailable');
  }
  res.sendStatus(204);
}

type Start = { gameId: number; userId: number; country: string; day: Date };

export async function writeGeographyStart({ gameId, userId, country, day }: Start): Promise<void> {
  await prisma.$transaction(async tx => {
    const marked = await tx.gameParticipant.updateMany({
      where: { gameId, userId, geoStartCounted: false, user: { isBot: false } },
      data: { geoStartCounted: true },
    });
    if (!marked.count) return;
    await tx.geographyDay.upsert({
      where: { day_country: { day, country } },
      create: { day, country, starts: 1 },
      update: { starts: { increment: 1 } },
    });
  });
}

const firstMoves = new WeakMap<object, Set<number>>();
const queue: Start[] = [];
let running = false;
const MAX_PENDING = 256;

async function drain(): Promise<void> {
  try {
    for (let next = queue.shift(); next; next = queue.shift()) {
      try { await writeGeographyStart(next); }
      catch {
        try { await writeGeographyStart(next); }
        catch { console.warn('[geography] First-move counter unavailable'); }
      }
    }
  } finally { running = false; }
}

// Call only after the accepted move is persisted. No lookup, database work or
// retry may block or roll back a move. The queue is best effort on shutdown.
export function captureGeographyStart(game: { id: number; isDemo?: boolean }, userId: number,
  isBot: boolean | undefined, country: string | undefined, acceptedAt = Date.now()): void {
  if (!country || game.isDemo || isBot || queue.length >= MAX_PENDING) return;
  let seen = firstMoves.get(game);
  if (!seen) { seen = new Set(); firstMoves.set(game, seen); }
  if (seen.has(userId)) return;
  seen.add(userId);
  queue.push({ gameId: game.id, userId, country, day: geographyDay(acceptedAt) });
  if (!running) { running = true; void drain(); }
}

export async function readGeography(days: 7 | 30, now = Date.now()) {
  const through = geographyDay(now);
  const from = geographyDay(through.getTime() - (days - 1) * 86_400_000);
  const rows = await prisma.geographyDay.groupBy({
    by: ['country'], where: { day: { gte: from, lte: through } },
    _sum: { visits: true, starts: true },
  });
  return { enabled: geographyEnabled, days, from: from.toISOString().slice(0, 10),
    through: through.toISOString().slice(0, 10),
    countries: rows.map(row => ({ country: row.country, visits: row._sum.visits ?? 0, starts: row._sum.starts ?? 0 })),
  };
}

export async function cleanGeography(): Promise<void> {
  try {
    await prisma.geographyDay.deleteMany({ where: { day: { lt: geographyDay(Date.now() - (KEEP_DAYS - 1) * 86_400_000) } } });
  } catch { console.warn('[geography] Aggregate cleanup unavailable'); }
}
