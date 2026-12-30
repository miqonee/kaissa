import { onBeforeUnmount, reactive, watch } from 'vue';
import type { AssistArrow, AssistUpdate } from 'shared';
import { getSocket } from '../api/socket';

export const colors = { green: '#168456', red: '#d5473b', blue: '#2469ca', purple: '#9047ba' };
type Position = { board: number; ply: number; partner: number; uid: number };
export function useAssist(gameId: number, position: () => Position | undefined, autoPen: boolean) {
  const socket = getSocket();
  const state = reactive({
    arrows: [] as AssistArrow[], received: [] as AssistArrow[], history: [] as AssistArrow[][],
    pen: autoPen, color: 'green' as AssistArrow['color'], start: '', end: '', demo: false,
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  let demoTimer: ReturnType<typeof setTimeout> | undefined;
  function cancel() {
    state.start = state.end = '';
    state.demo = false;
    clearTimeout(demoTimer);
  }
  function reset() {
    clearTimeout(timer);
    timer = undefined;
    cancel();
    state.arrows = [];
    state.received = [];
    state.history = [];
    state.pen = autoPen;
  }
  // An unrelated board may be moving while this position stays unchanged.
  watch(() => JSON.stringify(position()), reset, { flush: 'sync' });
  function receive(data: AssistUpdate & { fromId: number }) {
    const pos = position();
    if (!pos || data.gameId !== gameId || data.board !== pos.board || data.ply !== pos.ply) return;
    if (data.fromId === pos.partner) state.received = data.arrows;
    if (data.fromId === pos.uid && !timer) state.arrows = data.arrows;
  }
  socket.on('game:assist', receive);
  onBeforeUnmount(() => { reset(); socket.off('game:assist', receive); });
  function send(arrows: AssistArrow[], remember = true) {
    const pos = position();
    if (!pos) return;
    if (remember) state.history = [...state.history.slice(-31), state.arrows];
    state.arrows = arrows;
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      if (socket.connected) socket.emit('game:assist', { gameId, board: pos.board, ply: pos.ply, arrows });
    }, 40);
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
  return { state, cancel, commit, preview,
    undo: () => { const last = state.history.pop(); if (last) send(last, false); },
    clear: () => send([]),
  };
}
export type Assist = ReturnType<typeof useAssist>;
