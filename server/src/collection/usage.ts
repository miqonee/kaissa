import { seasonYear, type CollectionEvent } from 'shared';
import { prisma } from '../prisma.js';

export function utcDay(now: Date) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export function seasonStart(year: number) {
  return new Date(Date.UTC(year, 11, 26));
}

// A return to the last card can race the initial open request. Include the
// prerequisite in the same INSERT so late/lost requests cannot skew the ratio.
export async function recordUsage(userId: number, input: CollectionEvent, now = new Date()) {
  if (input.event === 'collection_open') {
    return prisma.collectionUsage.createManyAndReturn({
      data: [{ userId, bucket: utcDay(now), deck: 'collection', action: input.event }],
      skipDuplicates: true, select: { action: true },
    });
  }
  if (input.year !== seasonYear(now)) return null;
  const { event, deck, multiple } = input;
  const key = { userId, bucket: seasonStart(input.year), deck };
  const added = await prisma.collectionUsage.createManyAndReturn({
    data: [
      { ...key, action: 'year_open', multiple },
      ...(event === 'year_open' ? [] : [{ ...key, action: event }]),
    ],
    skipDuplicates: true, select: { action: true },
  });
  // A one-card review may acquire more cards later in the season.
  if (multiple && !added.some(row => row.action === 'year_open')) {
    await prisma.collectionUsage.updateMany({
      where: { ...key, action: 'year_open', multiple: false }, data: { multiple: true },
    });
  }
  return added;
}
