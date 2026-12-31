import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoShowcase } from "../src/ai/demoShowcase.js";
import { prisma } from "../src/prisma.js";
import { GamesManager } from "../src/game/manager.js";
vi.mock("../src/ratings/service.js", async original => ({
  ...await original<typeof import("../src/ratings/service.js")>(),
  loadPlayerRatings: async (players: unknown[]) => players,
}));
const bots = Array.from({ length: 4 }, (_, i) => ({
  id: i + 1,
  username: `bot_${i}`,
  rating: 1200,
}));
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
});
describe("Demo lifecycle", () => {
  it("does not launch overlapping demos while a database query is pending", async () => {
    let release!: (value: never) => void;
    vi.spyOn(prisma.user, "findMany").mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }) as never,
    );
    const createGame = vi.fn().mockResolvedValue(-1);
    const manager = { createGame, hasLivePlayerGame: () => false, getActive: () => ({ status: "active" }) };
    const showcase = new DemoShowcase();
    showcase.start(manager as unknown as GamesManager);
    await vi.advanceTimersByTimeAsync(6000);
    expect(prisma.user.findMany).toHaveBeenCalledTimes(1);
    release(bots as never);
    await vi.advanceTimersByTimeAsync(0);
    expect(createGame).toHaveBeenCalledTimes(1);
    showcase.stop();
  });
  it("does not start another game from a queued timer after stopping", async () => {
    vi.spyOn(prisma.user, "findMany").mockResolvedValue(bots as never);
    const createGame = vi.fn().mockResolvedValue(-1);
    const manager = { createGame, hasLivePlayerGame: () => false, getActive: () => ({ status: "finished" }) };
    const showcase = new DemoShowcase();
    showcase.start(manager as unknown as GamesManager);
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(1500);
    showcase.stop();
    await vi.advanceTimersByTimeAsync(10000);
    expect(createGame).toHaveBeenCalledTimes(1);
  });

  it("waits for the last public game, including a guest training with three bots", async () => {
    const manager = new GamesManager();
    const emit = vi.fn();
    manager.attach({ to: () => ({ emit }) } as never);
    const query = vi.spyOn(prisma.user, "findMany").mockResolvedValue(bots as never);
    vi.spyOn(prisma.game, "create").mockResolvedValueOnce({ id: 41 } as never).mockResolvedValueOnce({ id: 42 } as never);
    const update = vi.spyOn(prisma.game, "update").mockResolvedValue({} as never);
    const showcase = new DemoShowcase();
    showcase.start(manager);
    await vi.advanceTimersByTimeAsync(0);
    const visible = () => manager.liveSnapshot().map(game => game.gameId);
    expect(visible()).toEqual([-1]);

    const options = { analyticsPublic: true, mode: "bughouse" as const, timeControl: { kind: "none" as const, baseMin: 0, incSec: 0 } };
    const player = (uid: number, isBot = false) => ({ uid, username: "test" + uid, rating: 1200, isBot });
    const solo = await manager.createGame({
      ...options, team1: [{ ...player(10), isGuest: true }, player(1, true)], team2: [player(2, true), player(3, true)],
    });
    expect(visible()).toEqual([solo]);
    expect(emit).toHaveBeenCalledWith("live:end", { gameId: -1, result: "*" });
    expect(emit).toHaveBeenCalledWith("game:end", expect.objectContaining({ gameId: -1, status: "abandoned" }));
    expect(update).not.toHaveBeenCalled();
    const table = await manager.createGame({
      ...options, mode: "team", team1: [player(11), player(12)], team2: [player(13), player(14)],
    });
    expect(visible()).toEqual([solo, table]);
    await manager.setPaused(solo, 10, true);
    await vi.advanceTimersByTimeAsync(6000);
    expect(visible()).toEqual([table]);
    expect(query).toHaveBeenCalledTimes(1);
    await manager.abortUnrated(manager.getActive(table)!);
    await vi.advanceTimersByTimeAsync(1500);
    expect(visible()).toEqual([-2]);
    await manager.setPaused(solo, 10, false);
    expect(visible()).toEqual([solo]);
    await vi.advanceTimersByTimeAsync(6000);
    expect(visible()).toEqual([solo]);
    expect(query).toHaveBeenCalledTimes(2);
    expect(update).toHaveBeenCalledTimes(1);
    showcase.stop();
  });

  it("rechecks the feed after loading bots and before a scheduled restart", async () => {
    let playing = false;
    let resolve!: (value: never) => void;
    const query = vi.spyOn(prisma.user, "findMany").mockResolvedValue(bots as never)
      .mockImplementationOnce(() => new Promise(done => { resolve = done; }) as never);
    const createGame = vi.fn(async ({ fixedId }: { fixedId: number }) => fixedId);
    const broadcastNextDemo = vi.fn();
    const manager = { createGame, broadcastNextDemo, hasLivePlayerGame: () => playing, getActive: () => ({ status: "active" }) };
    const showcase = new DemoShowcase();
    showcase.start(manager as unknown as GamesManager);
    playing = true;
    resolve(bots as never);
    await vi.advanceTimersByTimeAsync(3000);
    expect(createGame).not.toHaveBeenCalled();
    playing = false;
    await vi.advanceTimersByTimeAsync(1500);
    expect(createGame).toHaveBeenCalledTimes(1);
    manager.getActive = () => ({ status: "finished" });
    await vi.advanceTimersByTimeAsync(1500);
    playing = true;
    await vi.advanceTimersByTimeAsync(6000);
    expect(query).toHaveBeenCalledTimes(2);
    expect(createGame).toHaveBeenCalledTimes(1);
    expect(broadcastNextDemo).not.toHaveBeenCalled();
    playing = false;
    manager.getActive = () => ({ status: "active" });
    await vi.advanceTimersByTimeAsync(1500);
    expect(broadcastNextDemo).toHaveBeenCalledWith(-1, -2);
    showcase.stop();
  });
});
