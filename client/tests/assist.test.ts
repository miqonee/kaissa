// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, ref, type App } from 'vue';
import type { AssistArrow, AssistUpdate } from 'shared';
import { useAssist, type Assist } from '../src/composables/useAssist';

const wire = vi.hoisted(() => ({ connected:true, on:vi.fn(), emit:vi.fn(), off:vi.fn() }));
vi.mock('../src/api/socket', () => ({ getSocket: () => wire }));
const position = ref<{uid:number;partner?:number;board:number;ply:number;receiveOnly?:boolean} | undefined>({ uid:1, partner:2, board:1, ply:3 });
const arrow: AssistArrow = { from:'a1', to:'b3', color:'green' };
let app: App;
let palette: Assist;
let receive: (data: AssistUpdate & { fromId:number }) => void;

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  position.value = { uid:1, partner:2, board:1, ply:3 };
  app = createApp({ setup() {
    palette = useAssist(4, () => position.value, true);
    return () => h('div');
  }});
  app.mount(document.createElement('div'));
  receive = wire.on.mock.calls[0][1];
});
afterEach(() => { app.unmount(); vi.useRealTimers(); });

describe('Private arrows', () => {
  it('sends one complete set, recolours, toggles, clears and undoes only our own suggestions', () => {
    const blue: AssistArrow = { ...arrow, color:'blue' };
    const red: AssistArrow = { from:'b3', to:'c5', color:'red' };
    palette.commit(arrow); palette.commit(red); palette.commit(blue);
    vi.advanceTimersByTime(60);
    expect(wire.emit).toHaveBeenCalledTimes(1);
    expect(wire.emit).toHaveBeenCalledWith('game:assist', { gameId:4, board:1, ply:3, arrows:[blue,red] });
    palette.commit(blue);
    expect(palette.state.arrows).toEqual([red]);
    receive({ fromId:2, gameId:4, board:1, ply:3, arrows:[arrow] });
    palette.clear();
    expect(palette.state.arrows).toEqual([]);
    palette.undo();
    expect(palette.state.arrows).toEqual([red]);
    expect(palette.state.received).toEqual([arrow]);
  });
  it('ignores stale positions, unrelated players and a pending send across the transition to the final', () => {
    const data = { fromId:2, gameId:4, board:1, ply:3, arrows:[arrow] };
    for (const change of [{fromId:3}, {gameId:8}, {board:0}, {ply:2}]) receive({ ...data,...change });
    expect(palette.state.received).toEqual([]);
    receive(data);
    expect(palette.state.received).toEqual([arrow]);
    palette.commit(arrow);
    position.value = { ...position.value!, board:2, ply:0 };
    vi.advanceTimersByTime(100);
    expect(wire.emit).not.toHaveBeenCalled();
    expect(palette.state.received).toEqual([]);
    expect(palette.state.arrows).toEqual([]);
    expect(palette.state.history).toEqual([]);
  });
  it('keeps local drafts off the wire when switching, clearing, undoing or receiving an echo', () => {
    const local: AssistArrow = { from:'b1', to:'c3', color:'red' };
    palette.choose(true);
    palette.commit(local);
    palette.choose(false);
    vi.advanceTimersByTime(60);
    expect(wire.emit).not.toHaveBeenCalled();
    palette.commit(arrow);
    palette.choose(true);
    palette.commit({ ...local, color:'blue' });
    vi.advanceTimersByTime(60);
    expect(wire.emit).toHaveBeenCalledTimes(1);
    expect(wire.emit.mock.calls[0][1].arrows).toEqual([arrow]);
    receive({ fromId:1, gameId:4, board:1, ply:3, arrows:[arrow] });
    palette.undo();
    expect(palette.state.personal).toEqual([local]);
    palette.clear();
    vi.advanceTimersByTime(60);
    expect(wire.emit.mock.calls[1][1].arrows).toEqual([]);
    palette.undo();
    vi.advanceTimersByTime(60);
    expect(wire.emit.mock.calls[2][1].arrows).toEqual([arrow]);
    expect(palette.state.personal).toEqual([local]);
    position.value!.ply++;
    expect(palette.state.personal).toEqual([{ ...local, age:1 }]);
    expect(palette.state.history).toEqual([]);
    expect(palette.state.personalOnly).toBe(true);
  });

  it('ages each mark by moves on its board, with no background sends or clock expiry', () => {
    const other: AssistArrow = { from:'e2', to:'e4', color:'red' };
    receive({ fromId:2, gameId:4, board:1, ply:3, arrows:[other] });
    palette.commit(arrow);
    vi.advanceTimersByTime(60);
    palette.choose(true);
    palette.commit(other);
    palette.state.start = 'e4';
    position.value = { ...position.value! };
    vi.advanceTimersByTime(90000);
    expect(palette.state.start).toBe('e4');
    expect(palette.state.arrows).toEqual([arrow]);
    position.value!.ply++;
    expect(palette.state.received).toEqual([{ ...other, age:1 }]);
    expect(palette.state.personal).toEqual([{ ...other, age:1 }]);
    expect(palette.state.start).toBe('');
    expect(palette.state.pen).toBe(true);
    palette.choose(false);
    palette.commit(other);
    vi.advanceTimersByTime(60);
    expect(wire.emit.mock.calls[1][1]).toEqual({gameId:4, board:1, ply:4, arrows:[{...arrow,age:1},other]});
    position.value!.ply++;
    expect(palette.state.arrows).toEqual([{...arrow,age:2},{...other,age:1}]);
    receive({fromId:2,gameId:4,board:1,ply:3,arrows:[other]});
    expect(palette.state.received).toEqual([{...other,age:2}]);
    position.value!.ply++;
    expect(palette.state.personal).toEqual([]);
    expect(palette.state.received).toEqual([]);
    expect(palette.state.arrows).toEqual([{...other,age:2}]);
    position.value!.ply++;
    expect(palette.state.arrows).toEqual([]);
    vi.advanceTimersByTime(60);
    expect(wire.emit).toHaveBeenCalledTimes(2);
  });

  it('refreshes a faint arrow, supports undo and clear, and resets on a role change or rewind', () => {
    palette.commit(arrow);
    position.value!.ply += 2;
    palette.commit(arrow);
    expect(palette.state.arrows).toEqual([arrow]);
    palette.undo();
    expect(palette.state.arrows).toEqual([{...arrow, age:2}]);
    palette.clear();
    expect(palette.state.arrows).toEqual([]);
    palette.undo();
    expect(palette.state.arrows).toEqual([{...arrow, age:2}]);
    position.value!.ply--;
    expect(palette.state.arrows).toEqual([]);
    palette.commit(arrow);
    position.value = { ...position.value!, receiveOnly:true, ply:5 };
    vi.advanceTimersByTime(60);
    expect(palette.state.arrows).toEqual([]);
    expect(wire.emit).not.toHaveBeenCalled();
  });

  it('finishes an edit interrupted by a move without resending the old position', () => {
    palette.commit(arrow);
    position.value!.ply++;
    palette.choose(true);
    palette.commit({ from:'e2', to:'e4', color:'red' });
    vi.advanceTimersByTime(60);
    expect(wire.emit).toHaveBeenCalledTimes(1);
    expect(wire.emit).toHaveBeenCalledWith('game:assist', { gameId:4, board:1, ply:4, arrows:[{...arrow,age:1}] });
    palette.clear();
    position.value!.ply++;
    vi.advanceTimersByTime(60);
    expect(wire.emit).toHaveBeenLastCalledWith('game:assist', { gameId:4, board:1, ply:5, arrows:[] });
  });

  it('keeps personal drawings local on solo boards and on a finalist’s board', () => {
    for (const pos of [{uid:1,board:0,ply:3}, {uid:1,board:2,ply:3,partner:2,receiveOnly:true}]) {
      position.value = pos;
      palette.choose(false);
      palette.commit(arrow);
      expect(palette.state.personal).toEqual([arrow]);
      expect(palette.state.arrows).toEqual([]);
      palette.clear();palette.undo();
      vi.advanceTimersByTime(60);
      expect(wire.emit).not.toHaveBeenCalled();
    }
  });

  it('keeps the private recipient selected when a reconnect temporarily removes the board', () => {
    palette.choose(true);
    const previous = position.value;
    position.value = undefined;
    position.value = previous;
    palette.commit(arrow);
    vi.advanceTimersByTime(60);
    expect(palette.state.personalOnly).toBe(true);
    expect(wire.emit).not.toHaveBeenCalled();
  });

  it('never sends a tutorial gesture', () => {
    palette.preview();
    expect(palette.state.demo).toBe(true);
    vi.advanceTimersByTime(3000);
    expect(palette.state.demo).toBe(false);
    expect(wire.emit).not.toHaveBeenCalled();
  });
});
