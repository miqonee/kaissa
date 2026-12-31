import { onBeforeUnmount, reactive, watch } from 'vue';
import type { AssistArrow, AssistUpdate } from 'shared';
import { getSocket } from '../api/socket';

export const colors = { green: '#168456', red: '#d5473b', blue: '#2469ca', purple: '#9047ba' };
type Position = { board: number; ply: number; partner: number; uid: number };

// The rules page uses the same gestures, palette and undo stack as a match.
// Only the live adapter below knows about players, positions and sockets.
export function useAssistDrawing(autoPen = true, publish?: (arrows: AssistArrow[]) => boolean) {
  const state = reactive({
    arrows: [] as AssistArrow[], received: [] as AssistArrow[], history: [] as AssistArrow[][],
    pen: autoPen, color: 'green' as AssistArrow['color'], start: '', end: '', demo: false,
  });
  let demoTimer: ReturnType<typeof setTimeout> | undefined;
  function cancel() {
    state.start = state.end = '';
    state.demo = false;
    clearTimeout(demoTimer);
  }
  function reset() {
    cancel();
    state.arrows = [];
    state.received = [];
    state.history = [];
    state.pen = autoPen;
  }
  onBeforeUnmount(cancel);
  function send(arrows: AssistArrow[], remember = true) {
    if (publish && !publish(arrows)) return;
    if (remember) state.history = [...state.history.slice(-31), state.arrows];
    state.arrows = arrows;
    cancel();
  }
  function commit(arrow: AssistArrow) {
    const next = [...state.arrows];
    const index = next.findIndex(a => a.from === arrow.from && a.to === arrow.to);
    if (index < 0) { if (next.length === 32) next.shift(); next.push(arrow); }
    else if (next[index].color === arrow.color) next.splice(index, 1);
    else next[index] = arrow;
    send(next);
  }
  function preview() {
    cancel();
    state.demo = true;
    demoTimer = setTimeout(cancel, 2700);
  }
  return { state, cancel, reset, commit, preview,
    undo: () => { const last = state.history.pop(); if (last) send(last, false); },
    clear: () => send([]),
  };
}
export type Assist = ReturnType<typeof useAssistDrawing>;

export function useAssist(gameId: number, position: () => Position | undefined, autoPen: boolean): Assist {
  const socket = getSocket();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const drawing = useAssistDrawing(autoPen, arrows => {
    const pos = position();
    if (!pos) return false;
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      if (socket.connected) socket.emit('game:assist', { gameId, board: pos.board, ply: pos.ply, arrows });
    }, 40);
    return true;
  });
  // An unrelated board may be moving while this position stays unchanged.
  watch(() => JSON.stringify(position()), () => {
    clearTimeout(timer);
    timer = undefined;
    drawing.reset();
  }, { flush: 'sync' });
  function receive(data: AssistUpdate & { fromId: number }) {
    const pos = position();
    if (!pos || data.gameId !== gameId || data.board !== pos.board || data.ply !== pos.ply) return;
    if (data.fromId === pos.partner) drawing.state.received = data.arrows;
    if (data.fromId === pos.uid && !timer) drawing.state.arrows = data.arrows;
  }
  socket.on('game:assist', receive);
  onBeforeUnmount(() => { clearTimeout(timer); socket.off('game:assist', receive); });
  return drawing;
}
