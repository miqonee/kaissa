import { describe, expect, it, vi } from 'vitest';
import { clashAssistBoard, type ClashBoardId } from 'shared';
import { DuoClash } from '../src/game/duoClash.js';
import { ratingKind } from '../src/ratings/service.js';

const seats = [
  { uid:1, team:1, boardIndex:0 }, { uid:2, team:1, boardIndex:1 },
  { uid:3, team:2, boardIndex:0 }, { uid:4, team:2, boardIndex:1 },
];
const match = () => new DuoClash(seats, { kind:'clock', baseMin:5, incSec:3 }, 0, () => 1);
const persist = async () => {};
const repetition = 'g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8';
async function play(game: DuoClash, board: ClashBoardId, line: string, now = 1000) {
  for (const move of line.split(' ')) {
    const table = game.current().find(b => b.id === board)!;
    await game.move(table.mover!, board, { from:move.slice(0,2), to:move.slice(2) }, now++, persist);
  }
}

describe('Duo Clash', () => {
  it('starts two independent games with opposite team colors and rejects cross-board moves', async () => {
    const g = match();
    expect(g.current().map(b => b.mover)).toEqual([1,4]);
    await expect(g.move(1,1,{from:'e2',to:'e4'},500,persist)).rejects.toThrow();
    await expect(g.move(1,0,{from:'e2',to:'e5'},500,persist)).rejects.toThrow();
    await play(g,0,'e2e4');
    expect(g.snapshot(3000).boards.map(b => b.clocks)).toEqual([[302000,298000],[297000,300000]]);
    expect(g.current()[1].moves).toEqual([]);
    expect(clashAssistBoard(g.snapshot(),1,2)).toBeUndefined();
    expect(ratingKind(seats, 'duo-clash')).toBe('casual');
  });
  it('awards a sweep without a final and enables only the losing assistant', async () => {
    const g = match();
    await play(g,0,'f2f3 e7e5 g2g4 d8h4');
    expect(g.current()[0]).toMatchObject({outcome:'b', reason:'checkmate', active:null, mover:null});
    expect(clashAssistBoard(g.snapshot(),1,2)?.id).toBe(1);
    expect(clashAssistBoard(g.snapshot(),3,4)).toBeUndefined();
    expect(g.resign(1,1,2000)).toBe(false);
    expect(g.resign(2,1,2000)).toBe(true);
    expect(g.result?.result).toBe('0-1');
    expect(g.snapshot().score).toEqual([0,2]);
  });
  it('allows both draw participants to help and gives 1½ to the team with one win', async () => {
    const g = match();
    await play(g,0,repetition);
    expect(clashAssistBoard(g.snapshot(),1,2)?.id).toBe(1);
    expect(clashAssistBoard(g.snapshot(),3,4)?.id).toBe(1);
    g.resign(4,1,2000);
    expect(g.snapshot().score).toEqual([1.5,0.5]);
    expect(g.result?.result).toBe('1-0');
    expect(g.snapshot().boards).toHaveLength(2);
  });
  it('sends only winners to a fresh final and rejects a stale resignation or move', async () => {
    const g = match();
    g.resign(1,0,500); g.resign(4,1,1000);
    expect(g.snapshot(1000).boards[2]).toMatchObject({white:[2],black:[3],clocks:[300000,300000]});
    expect(g.resign(2,1,1500)).toBe(false);
    expect(g.resign(1,2,1500)).toBe(false);
    await expect(g.move(2,1,{from:'e2',to:'e4'},2000,persist)).rejects.toThrow();
    expect(clashAssistBoard(g.snapshot(),1,2)?.id).toBe(2);
    expect(clashAssistBoard(g.snapshot(),4,3)?.id).toBe(2);
    g.resign(3,2,2100);
    expect(g.result).toMatchObject({result:'1-0', board:2});
  });
  it('skips the final after two draws and alternates partners without Assist or increment', async () => {
    const g = match();
    await play(g,1,repetition); await play(g,0,repetition);
    expect(g.snapshot(1007).boards.map(b => b.id)).toEqual([0,1,3]);
    expect(g.snapshot(1007).stage).toBe('team-final');
    expect(g.snapshot(1007).boards[2].clocks).toEqual([300000,300000]);
    expect(clashAssistBoard(g.snapshot(),1,2)).toBeUndefined();
    await g.move(1,3,{from:'e2',to:'e4'},2007,persist);
    await g.move(3,3,{from:'e7',to:'e5'},3007,persist);
    expect(g.snapshot(3007).boards[2]).toMatchObject({mover:2,clocks:[299000,299000]});
    await expect(g.move(1,3,{from:'g1',to:'f3'},4007,persist)).rejects.toThrow();
    expect(g.checkFlags(302006)).toBe(false);
    expect(g.checkFlags(302007)).toBe(true);
    expect(g.result).toEqual({result:'0-1', reason:'timeout', board:3});
  });
  it('ends a drawn singles final with one 5+0 team game and accepts a drawn match', async () => {
    const g = match();
    g.resign(1,0,50); g.resign(4,1,100);
    await play(g,2,repetition);
    expect(g.snapshot(1007).boards[3]).toMatchObject({ white:[1,2], black:[3,4], clocks:[300000,300000] });
    await play(g,3,repetition,2000);
    expect(g.snapshot().boards).toHaveLength(4);
    expect(g.snapshot().boards[3]).toMatchObject({ outcome:'draw', active:null, mover:null });
    expect(g.result).toEqual({result:'1/2-1/2',reason:'repetition',board:3});
    expect(g.checkFlags(600000)).toBe(false);
    expect(g.resign(1,3,600001)).toBe(false);
  });
  it('uses 5+0 even after untimed duels and ends three drawn games without another round', async () => {
    const g = new DuoClash(seats, { kind:'none', baseMin:0, incSec:0 }, 0, () => 2);
    await play(g,0,repetition); await play(g,1,repetition);
    const boards = g.snapshot(1007).boards;
    expect(boards.map(b => b.clocks)).toEqual([null, null, [300000,300000]]);
    expect(boards[2].whiteTeam).toBe(2);
    await play(g,3,repetition,2000);
    expect(g.result?.result).toBe('1/2-1/2');
    expect(g.snapshot().boards).toHaveLength(3);
  });
  it('awards a decisive 2×2 game to the winning team after the colours change', async () => {
    const g = new DuoClash(seats, { kind:'clock', baseMin:1, incSec:5 }, 0, () => 2);
    await play(g,0,repetition); await play(g,1,repetition);
    await play(g,3,'f2f3 e7e5 g2g4 d8h4',2000);
    expect(g.result).toEqual({ result:'1-0', reason:'checkmate', board:3 });
  });
  it('processes simultaneous flags without flagging the new board', () => {
    const g = match();
    expect(g.checkFlags(300001)).toBe(true);
    expect(g.snapshot(300001)).toMatchObject({ score:[1,1],stage:'final' });
    expect(g.snapshot(300001).boards[2].clocks).toEqual([300000,300000]);
    expect(g.checkFlags(300002)).toBe(false);
  });
  it('restores a position and the original clock after a failed move write', async () => {
    const g = match();
    const before = g.snapshot(2500);
    const logger = vi.spyOn(console,'error').mockImplementation(() => {});
    try {
      await expect(g.move(1,0,{from:'e2',to:'e4'},1500,async () => { throw Error('offline'); })).rejects.toThrow();
      expect(g.snapshot(2500)).toEqual(before);
      await g.move(1,0,{from:'d2',to:'d4'},2500,persist);
      expect(g.current()[0].moves).toEqual(['d4']);
    } finally { logger.mockRestore(); }
  });
});
