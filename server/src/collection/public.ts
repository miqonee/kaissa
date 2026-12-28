import { PIECES, type PublicCollection, type FigureLevel } from 'shared';
import { prisma } from '../prisma.js';

export function showcase(userId: number, pinned: number[], levels: FigureLevel[]): PublicCollection {
  const best = new Map<number, number>();
  for (const { id, grade } of levels) {
    if (!PIECES[id - 1] || !Number.isInteger(grade) || grade < 1 || grade > 3) continue;
    best.set(id, Math.max(best.get(id) ?? 0, grade));
  }
  const pieces = Array.from(best, ([id, grade]) => ({ id, grade })).sort(
    (a, b) => b.grade - a.grade || b.id - a.id,
  );
  const display = [...new Set([...pinned, ...pieces.map((a) => a.id)])]
    .filter((id) => best.has(id))
    .slice(0, 3);
  // The profile API orders the full list by piece number, independently of display order.
  return { userId, pinned: display, pieces: pieces.sort((a, b) => a.id - b.id) };
}

// Both the profile HTML and the public API read an already computed projection.
// Neither path runs a collection replay, marks grants as seen or discloses a game.
export async function publicCollection(userId: number): Promise<PublicCollection> {
  const record = await prisma.playerCollection.findFirst({
    where: { userId, user: { isGuest: false, isBot: false, isArchived: false } },
    select: { pinned: true, grants: { select: { piece: true, grade: true } } },
  });
  return showcase(
    userId,
    record?.pinned ?? [],
    record?.grants.map((g) => ({ id: g.piece, grade: g.grade })) ?? [],
  );
}
