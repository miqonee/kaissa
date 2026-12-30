// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, ref, type App } from 'vue';
import type { AssistArrow, AssistUpdate } from 'shared';
import { useAssist, type Assist } from '../src/composables/useAssist';

const wire = vi.hoisted(() => ({ connected:true, on:vi.fn(), emit:vi.fn(), off:vi.fn() }));
vi.mock('../src/api/socket', () => ({ getSocket: () => wire }));
const position = ref({ uid:1, partner:2, board:1, ply:3 });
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
    position.value = { ...position.value, board:2, ply:0 };
    vi.advanceTimersByTime(100);
    expect(wire.emit).not.toHaveBeenCalled();
    expect(palette.state.received).toEqual([]);
    expect(palette.state.arrows).toEqual([]);
    expect(palette.state.history).toEqual([]);
  });
  it('never sends a tutorial gesture', () => {
    palette.preview();
    expect(palette.state.demo).toBe(true);
    vi.advanceTimersByTime(3000);
    expect(palette.state.demo).toBe(false);
    expect(wire.emit).not.toHaveBeenCalled();
  });
});
