import { randomUUID } from 'node:crypto';
import { prisma } from '../prisma.js';

export async function deleteAccount(id: number) {
  return prisma.$transaction(async (tx) => {
    // Lock before checking for active games. A concurrent seat insert needs a
    // foreign-key lock on this same row, including during a lobby launch.
    const [target] = await tx.$queryRaw<{ username: string; isBot: boolean }[]>`
      SELECT username, "isBot" FROM "User" WHERE id = ${id} AND NOT "isArchived" FOR UPDATE
    `;
    if (!target) return { status: 404, error: 'Игрок не найден' } as const;
    if (target.isBot) return { status: 400, error: 'Нельзя удалить системного бота' } as const;
    // Even an eliminated FFA player is still needed when the result settles.
    const active = await tx.gameParticipant.findFirst({
      where: { userId: id, game: { status: 'active' } }, select: { id: true },
    });
    if (active) return { status: 409, error: 'Дождитесь окончания партии игрока' } as const;

    const preservedGames = await tx.gameParticipant.count({ where: { userId: id } });
    if (preservedGames || await tx.gameMove.findFirst({ where: { userId: id }, select: { id: true } })) {
      // One anonymous identity per former player keeps seats distinct even
      // after several deletions in one game. Never reuse an account or its ID.
      const archive = await tx.user.create({
        data: { username: `archive:${randomUUID()}`, isArchived: true },
        select: { id: true },
      });
      await tx.gameParticipant.updateMany({ where: { userId: id }, data: { userId: archive.id } });
      await tx.gameMove.updateMany({ where: { userId: id }, data: { userId: archive.id } });
    }
    // Credentials, personal counters, collections and feedback follow their
    // usual deletion rules. No other player's history is rewritten.
    await tx.user.delete({ where: { id } });
    return { status: 200, username: target.username, preservedGames } as const;
  });
}
