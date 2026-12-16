import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../src/ratings/service.js', async importOriginal => ({
  ...await importOriginal<typeof import('../src/ratings/service.js')>(),
  loadPlayerRatings: vi.fn(async players => players),
}));
import { LobbiesManager } from '../src/lobby/lobbies.js';
import { prisma } from '../src/prisma.js';
import type { GameMode, StartLayout } from 'shared';

const bots = Array.from({ length: 6 }, (_, i) => ({ id: 100 + i, username: `bot_${i}`, isBot: true, rating: 1200 }));
const human = (uid: number) => ({ uid, username: `player_${uid}`, rating: 1200 });
const clock = { kind: 'clock' as const, baseMin: 5, incSec: 3 };
const create = (manager: LobbiesManager, mode: GameMode = 'team') =>
  manager.create(human(1), { name: 'Test table', mode, timeControl: clock, private: true }).lobby;
beforeEach(() => { vi.useFakeTimers(); vi.spyOn(prisma.user, 'findMany').mockResolvedValue(bots as never); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe('host changes starting layout in lobby', () => {
  it('turns the existing quick room into a human-only table and restores the ordinary quick pool', async () => {
    const manager = new LobbiesManager();
    await manager.ensureAutoLobby();
    const lobby = manager.publicList().find(l => l.mode === 'team')!;
    const { id, code } = lobby;
    manager.join(lobby, human(1));
    manager.join(lobby, human(2));
    manager.setTimeControl(id, 1, clock);
    expect(lobby.autoCountdown).not.toBeNull();
    expect(manager.setStartLayout(id, 2, 'shuffled')).toBe(false);
    expect(manager.setStartLayout(id, 1, 'shuffled')).toBe(true);
    expect(lobby.summary()).toMatchObject({ id, code, startLayout: 'shuffled', isAuto: false, isQuick: false, autoCountdown: null, timeControl: clock });
    expect([...lobby.members.keys()]).toEqual([1, 2]);
    expect(lobby.members.get(2)!.ready).toBe(false);
    expect((await manager.addBot(id, 1)).ok).toBe(false);
    await manager.ensureAutoLobby();
    expect(manager.publicList().filter(l => l.mode === 'team' && l.isAuto)).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(lobby.started).toBe(false);
  });

  it('validates scope and input, preserves clock/privacy, and can return to standard', () => {
    const manager = new LobbiesManager();
    const unsupported = create(manager, 'double');
    expect(manager.setStartLayout(unsupported.id, 1, 'shuffled')).toBe(false);
    manager.leave(unsupported.id, 1);
    const lobby = create(manager);
    expect(manager.setStartLayout(lobby.id, 1, {} as StartLayout)).toBe(false);
    expect(manager.setStartLayout(lobby.id, 1, 'shuffled')).toBe(true);
    expect(lobby.timeControl).toEqual(clock);
    expect(lobby.private).toBe(true);
    expect(manager.setStartLayout(lobby.id, 1, 'standard')).toBe(true);
    expect(lobby.summary()).not.toHaveProperty('startLayout');
    lobby.started = true;
    expect(manager.setStartLayout(lobby.id, 1, 'shuffled')).toBe(false);
  });

  it('will not drop intentional bots or insert a bot after a concurrent layout change', async () => {
    const manager = new LobbiesManager();
    const lobby = create(manager);
    let release!: (value: never) => void;
    vi.mocked(prisma.user.findMany).mockImplementationOnce(() => new Promise(resolve => { release = resolve; }) as never);
    const pending = manager.addBot(lobby.id, 1);
    expect(manager.setStartLayout(lobby.id, 1, 'shuffled')).toBe(true);
    release(bots as never);
    expect((await pending).ok).toBe(false);
    expect(lobby.members.size).toBe(1);
    expect(manager.setStartLayout(lobby.id, 1, 'standard')).toBe(true);
    expect((await manager.addBot(lobby.id, 1)).ok).toBe(true);
    expect(manager.setStartLayout(lobby.id, 1, 'shuffled')).toBe(false);
    expect(lobby.members.size).toBe(2);
  });
});
