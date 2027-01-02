import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/collection/service.js', () => ({ collect: vi.fn(async () => {}) }));
vi.mock('../src/ratings/service.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/ratings/service.js')>()),
  loadPlayerRatings: vi.fn(async (players) => players),
  saveGameResult: vi.fn(async (game, result, reason) => {
    const { prisma } = await import('../src/prisma.js');
    await prisma.game.update({
      where: { id: game.id },
      data: { status: 'finished', result, reason },
    });
    return {
      ratingKind: game.ratingKind,
      ratings: game.participants.map((p: { uid: number; ratingBefore: number }) => ({
        uid: p.uid,
        before: p.ratingBefore,
        after: p.ratingBefore,
      })),
    };
  }),
}));

vi.mock('../src/prisma.js', () => ({
  prisma: {
    game: { create: vi.fn(), update: vi.fn() },
    gameMove: { create: vi.fn() },
    gameParticipant: { update: vi.fn() },
    user: { update: vi.fn() },
    ratingHistory: { create: vi.fn() },
  },
}));

import { GamesManager } from '../src/game/manager.js';
import { prisma } from '../src/prisma.js';
import { MultiChess } from 'shared';

const player = (uid: number, isBot = false) => ({
  uid,
  username: `p${uid}`,
  rating: 1200,
  isBot,
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.mocked(prisma.game.create).mockResolvedValue({ id: 99 } as never);
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe('Team drawings', () => {
  const update = { gameId:99, board:0, ply:0, arrows:[{ from:'e2', to:'e4', color:'green' as const }] };
  async function match(mode:'team'|'crazyhouse-team'|'crazyhouse'|'bughouse'|'double'|'three-player'|'four-player'|'duo-clash', assist?:boolean) {
    const m = new GamesManager();
    const seats = ['three-player','four-player','double'].includes(mode)
      ? [1,3,2,4].slice(0, mode === 'three-player' ? 3 : 4).map(n => player(n)) : undefined;
    const id = await m.createGame({mode, assist, timeControl:{kind:'none',baseMin:0,incSec:0},
      team1:seats ? [] : mode === 'crazyhouse' ? [player(1)] : [player(1),player(2)],
      team2:seats ? [] : mode === 'crazyhouse' ? [player(3)] : [player(3),player(4)], seats});
    return { m, id, state:() => m.toGameState(m.getActive(id)!) };
  }
  it.each(['team','crazyhouse-team','bughouse','double'] as const)('limits %s drawings to the current pair and position', async mode => {
    const { m,id,state } = await match(mode,true);
    expect(state().assist).toBe(true);
    m.assist(1, { ...update, ply:1 });
    m.assist(1, { ...update, board:3 });
    m.assist(77, update);
    if (mode!=='double') m.assist(1, { ...update, arrows:[{from:'i2',to:'i3',color:'blue'}] });
    expect(m.assistState(id,2)).toEqual([]);
    m.assist(1,{...update, arrows:[]});
    expect(m.getActive(id)!.assistUsage).toBe('enabled');
    m.assist(1,update);
    expect(m.getActive(id)!.assistUsage).toBe('used');
    expect(state()).not.toHaveProperty('assistUsage');
    expect(m.assistState(id,2)).toEqual([{ ...update, fromId:1 }]);
    expect(m.assistState(id,3)).toEqual([]);
    expect(m.assistState(id,77)).toEqual([]);
    expect(JSON.stringify(state())).not.toContain('arrows');
    if (mode === 'double') {
      expect(await m.applyMultiMove(id,1,{from:'m2',to:'m4'})).toEqual({ok:true});
      expect(m.assistState(id,2)[0].arrows).toEqual([{...update.arrows[0],age:1}]);
      return;
    }
    if (mode === 'bughouse') {
      m.assist(1,{...update, board:1});
      expect(m.assistState(id,2)).toHaveLength(2);
    }
    expect(await m.applyMove(id,1,{boardIndex:0,from:'e2',to:'e4'})).toEqual({ok:true});
    m.assist(1,update);
    const aged = (ply: number) => ({ ...update, ply, arrows:[{...update.arrows[0], age:ply}], fromId:1 });
    const other = mode==='bughouse' ? [{...update, board:1, fromId:1}] : [];
    expect(m.assistState(id,2)).toEqual([aged(1), ...other]);
    if (mode === 'bughouse') expect(state().boardPlies).toEqual([1,0]);
    expect(await m.applyMove(id,state().turnUserIds[0],{boardIndex:0,from:'e7',to:'e5'})).toEqual({ok:true});
    expect(m.assistState(id,1)).toEqual([aged(2), ...other]);
    expect(m.assistState(id,3)).toEqual([]);
    expect(JSON.stringify(state())).not.toContain('arrows');
    expect(await m.applyMove(id,state().turnUserIds[0],{boardIndex:0,from:'g1',to:'f3'})).toEqual({ok:true});
    expect(m.assistState(id,2)).toEqual(other);
    expect(m.getActive(id)!.assistUsage).toBe('used');
  });
  it('does not count a bot as an eligible teammate or recipient', async () => {
    const m = new GamesManager();
    const id = await m.createGame({mode:'team', assist:true, timeControl:{kind:'none',baseMin:0,incSec:0},
      team1:[player(1),player(2,true)], team2:[player(3),player(4,true)]});
    m.assist(1,update);
    expect(m.getActive(id)!.assistUsage).toBeUndefined();
  });
  it('counts a disabled Clash only once a player could have helped', async () => {
    const {m,id,state} = await match('duo-clash',false);
    const [a] = state().clash!.boards;
    expect(await m.applyMove(id,a.white[0],{boardIndex:0,clashBoard:0,from:'e2',to:'e4'})).toEqual({ok:true});
    expect(m.getActive(id)!.assistUsage).toBeUndefined();
    await m.resign(id,a.white[0],0);
    m.assist(a.white[0],{...update, board:1});
    expect(m.getActive(id)!.assistUsage).toBe('off');
  });
  it('keeps faded help on the partner’s board and never carries it into a Clash final', async () => {
    const {m,id,state} = await match('duo-clash',true);
    const [a,b] = state().clash!.boards;
    expect(m.getActive(id)!.assistUsage).toBeUndefined();
    await m.resign(id,a.white[0],0);
    expect(m.getActive(id)!.assistUsage).toBe('enabled');
    m.assist(a.white[0],{...update, board:1});
    m.assist(a.white[0],{...update, board:1, arrows:[]});
    expect(m.getActive(id)!.assistUsage).toBe('used');
    m.assist(a.white[0],{...update, board:1});
    expect(await m.applyMove(id,b.white[0],{boardIndex:1,clashBoard:1,from:'e2',to:'e4'})).toEqual({ok:true});
    expect(m.assistState(id,b.black[0])[0].arrows).toEqual([{...update.arrows[0],age:1}]);
    await m.resign(id,b.white[0],1);
    expect(state().clash!.stage).toBe('final');
    expect(m.assistState(id,b.black[0])).toEqual([]);
    expect(m.getActive(id)!.assistUsage).toBe('used');
  });
  it.each(['team','crazyhouse-team','bughouse','double','crazyhouse','three-player','four-player','duo-clash'] as const)('rejects unsolicited sharing in %s', async mode => {
    const { m,id,state } = await match(mode,
      mode==='duo-clash' ? false : ['crazyhouse','three-player','four-player'].includes(mode) ? true : undefined);
    expect(state().assist).not.toBe(true);
    m.assist(1,update);
    expect(m.assistState(id,1)).toEqual([]);
    expect(m.getActive(id)!.assistUsage).toBe(['team','crazyhouse-team','bughouse','double'].includes(mode) ? 'off' : undefined);
  });
});

describe('GamesManager multiplayer FFA modes', () => {
  it('enforces seat turn order, rejects out-of-turn moves, and continues after one player resigns', async () => {
    const m = new GamesManager();
    const id = await m.createGame({
      mode: 'four-player',
      timeControl: { kind: 'clock', baseMin: 5, incSec: 3 },
      team1: [],
      team2: [],
      seats: [player(1), player(2), player(3), player(4)],
    });

    const g = m.getActive(id)!;
    expect(g.engine).toBeInstanceOf(MultiChess);
    expect(m.toGameState(g).turnUserIds).toEqual([1]);

    // Player 2 cannot move on seat 0's turn
    expect((await m.applyMultiMove(id, 2, { from: 'b7', to: 'd7' })).ok).toBe(false);

    // Player 1 makes a legal move
    expect(await m.applyMultiMove(id, 1, { from: 'g2', to: 'g4' })).toEqual({ ok: true });
    expect(m.toGameState(g).turnUserIds).toEqual([2]);

    // Player 2 resigns -> game continues for the remaining 3 players, turn advances to Player 3
    await m.resign(id, 2);
    expect(g.status).toBe('active');
    expect(g.ratingKind).toBe('rated');
    expect((g.engine as MultiChess).seatStatus(1)).toBe('resigned');
    expect(m.toGameState(g).turnUserIds).toEqual([3]);
    // Resigned player is no longer blocked by activeGameOf and can join a new table
    expect(m.activeGameOf(2)).toBeNull();
    expect(m.activeGameOf(3)).toBe(id);
  });

  it('keeps the original FFA result and resignation trigger while retrying a failed settlement', async () => {
    const { saveGameResult } = await import('../src/ratings/service.js');
    const m = new GamesManager();
    const id = await m.createGame({
      mode: 'three-player', timeControl: { kind: 'none', baseMin: 0, incSec: 0 },
      team1: [], team2: [], seats: [player(1), player(2), player(3)],
    });
    const game = m.getActive(id)!;
    await m.resign(id, 2);
    expect(saveGameResult).not.toHaveBeenCalled();
    vi.mocked(saveGameResult).mockRejectedValueOnce(new Error('Database offline'));
    await m.resign(id, 3);
    expect(game.pendingFinish).toMatchObject({ reason: 'last-standing', trigger: 'resign' });
    const standings = game.participants.map(p => [p.outcome, p.place]);
    await m.resign(id, 1);
    expect(game.participants.map(p => [p.outcome, p.place])).toEqual(standings);
    expect(saveGameResult).toHaveBeenCalledTimes(1);
    await m.checkFlags();
    expect(saveGameResult).toHaveBeenLastCalledWith(game, 'ffa', 'last-standing', 0, 'resign', undefined);
    expect(game.status).toBe('finished');
  });

  it('enforces 5-minute per-turn limit when timeControl is none and eliminates AFK player after 5 minutes', async () => {
    const m = new GamesManager();
    const id = await m.createGame({
      mode: 'four-player',
      timeControl: { kind: 'none', baseMin: 0, incSec: 0 },
      team1: [],
      team2: [],
      seats: [player(1), player(2), player(3), player(4)],
    });

    // Player 1 makes the first move within 30s -> starts 5-minute turn timer for Player 2
    expect(await m.applyMultiMove(id, 1, { from: 'g2', to: 'g4' })).toEqual({ ok: true });
    const g = m.getActive(id)!;
    expect(m.toGameState(g).multi?.clocksMs[1]).toBe(5 * 60_000);

    // Advance 5 minutes + 1s -> Player 2 times out and is eliminated, turn passes to Player 3 with fresh 5 minutes
    await vi.advanceTimersByTimeAsync(5 * 60_000 + 1000);
    await m.checkFlags();
    expect((g.engine as MultiChess).seatStatus(1)).toBe('timeout');
    expect(m.activeGameOf(2)).toBeNull();
    expect(m.toGameState(g).turnUserIds).toEqual([3]);
    expect(m.toGameState(g).multi?.clocksMs[2]).toBeGreaterThan(4 * 60_000);
  });

  it('rolls back board and clocks if prisma.gameMove.create fails', async () => {
    const m = new GamesManager();
    const id = await m.createGame({
      mode: 'three-player',
      timeControl: { kind: 'clock', baseMin: 5, incSec: 3 },
      team1: [],
      team2: [],
      seats: [player(1), player(2), player(3)],
    });
    const g = m.getActive(id)!;
    const before = (g.engine as MultiChess).snapshot();
    vi.mocked(prisma.gameMove.create).mockRejectedValueOnce(new Error('DB write error'));

    const res = await m.applyMultiMove(id, 1, { from: '0e2', to: '0e4' });
    expect(res.ok).toBe(false);
    expect((g.engine as MultiChess).snapshot()).toEqual(before);
    expect(g.ply).toBe(0);
  });

  it('triggers AI bot move automatically on bot seat turn', async () => {
    const m = new GamesManager();
    const id = await m.createGame({
      mode: 'three-player',
      timeControl: { kind: 'clock', baseMin: 5, incSec: 3 },
      team1: [],
      team2: [],
      seats: [player(1, false), player(2, true), player(3, false)],
    });

    expect(await m.applyMultiMove(id, 1, { from: '0e2', to: '0e4' })).toEqual({ ok: true });
    await vi.advanceTimersByTimeAsync(1500);
    const g = m.getActive(id)!;
    expect(g.ply).toBe(2);
    expect(m.toGameState(g).turnUserIds).toEqual([3]);
  });
});

describe('GamesManager Double Chess teams', () => {
  it('keeps allies in seats 0/2 and 1/3 and saves one shared result', async () => {
    const m = new GamesManager();
    const id = await m.createGame({ mode: 'double', timeControl: { kind: 'none', baseMin: 0, incSec: 0 },
      team1: [player(1), player(3)], team2: [player(2), player(4)] });
    const g = m.getActive(id)!;
    expect(g.ratingKind).toBe('rated');
    expect(g.participants.map(p => [p.uid, p.seat, p.team, p.multiColor])).toEqual([
      [1, 0, 1, 'yellow'], [2, 1, 2, 'green'], [3, 2, 1, 'red'], [4, 3, 2, 'blue'],
    ]);
    expect(await m.applyMultiMove(id, 1, { from: 'm2', to: 'm4' })).toEqual({ ok: true });
    expect(m.toGameState(g).turnUserIds).toEqual([2]);
    await m.resign(id, 3);
    expect(g).toMatchObject({ status: 'finished', result: '0-1', reason: 'resign' });
    expect(g.participants.every(p => p.score === undefined && p.place === undefined)).toBe(true);
    expect(prisma.game.update).toHaveBeenCalledTimes(1);
  });

  it('makes a flag end the match for both teammates', async () => {
    const m = new GamesManager();
    const id = await m.createGame({ mode: 'double', timeControl: { kind: 'none', baseMin: 0, incSec: 0 },
      team1: [player(1), player(3)], team2: [player(2), player(4)] });
    await m.applyMultiMove(id, 1, { from: 'm2', to: 'm4' });
    await vi.advanceTimersByTimeAsync(301_000);
    await m.checkFlags();
    expect(m.getActive(id)).toMatchObject({ status: 'finished', result: '1-0', reason: 'timeout' });
  });
});
