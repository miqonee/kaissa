import { onBeforeUnmount, reactive, watch } from 'vue';
import { advanceAssistArrows, type AssistArrow, type AssistUpdate } from 'shared';
import { getSocket } from '../api/socket';

export const colors = { green: '#168456', red: '#d5473b', blue: '#2469ca', purple: '#9047ba' };
type Position = { board: number; ply: number; partner?: number; uid: number; receiveOnly?: boolean };
type Snapshot = { arrows: AssistArrow[]; personal: AssistArrow[] };

// Separate lists by construction. A recipient change only affects the next gesture.
// Neither a local edit nor its undo ever calls publish or cancels an outstanding team update.
export function useAssistDrawing(autoPen = true, publish?: (arrows: AssistArrow[]) => boolean) {
  const state = reactive({
    arrows: [] as AssistArrow[], received: [] as AssistArrow[], personal: [] as AssistArrow[],
    history: [] as Snapshot[], canShare: true, personalOnly: false,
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
    state.personal = [];
    state.received = [];
    state.history = [];
    state.pen = autoPen;
  }
  onBeforeUnmount(cancel);
  function apply(next: Snapshot, remember = true) {
    if (next.arrows !== state.arrows && publish && !publish(next.arrows)) return false;
    if (remember) state.history = [...state.history.slice(-31), { arrows: state.arrows, personal: state.personal }];
    state.arrows = next.arrows;
    state.personal = next.personal;
    cancel();
    return true;
  }
  function commit(arrow: AssistArrow) {
    const local = !state.canShare || state.personalOnly;
    const next = [...(local ? state.personal : state.arrows)];
    const index = next.findIndex(a => a.from === arrow.from && a.to === arrow.to);
    if (index < 0) { if (next.length === 32) next.shift(); next.push(arrow); }
    else if (!next[index].age && next[index].color === arrow.color) next.splice(index, 1);
    else if (next[index].age) { next.splice(index, 1); next.push(arrow); }
    else next[index] = arrow;
    apply(local ? { personal: next, arrows: state.arrows } : { personal: state.personal, arrows: next });
  }
  function preview() {
    cancel();
    state.demo = true;
    demoTimer = setTimeout(cancel, 2700);
  }
  return { state, cancel, reset, commit, preview,
    undo() {
      const last = state.history.at(-1);
      if (last && apply(last, false)) state.history.pop();
    },
    clear() {
      if (state.arrows.length || state.personal.length) apply({ arrows: state.arrows.length ? [] : state.arrows, personal: [] });
    },
    choose(personal: boolean) {
      cancel();
      state.personalOnly = !state.canShare || personal;
    },
  };
}
export type Assist = ReturnType<typeof useAssistDrawing>;

export function useAssist(gameId: number, position: () => Position | undefined, autoPen = false): Assist {
  const socket = getSocket();
  let timer: ReturnType<typeof setTimeout> | undefined;
  function publish(arrows: AssistArrow[]) {
    const pos = position();
    if (!pos?.partner || pos.receiveOnly || !socket.connected) return false;
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      if (socket.connected) socket.emit('game:assist', { gameId, board: pos.board, ply: pos.ply, arrows });
    }, 40);
    return true;
  }
  const drawing = useAssistDrawing(autoPen, publish);
  const { state } = drawing;
  // An unrelated board may be moving while this position stays unchanged.
  let personalPreference = false;
  watch(() => {
    const pos = position();
    return pos && { ...pos };
  }, (pos, previous) => {
    const sameBoard = pos && previous && pos.board === previous.board && pos.uid === previous.uid
      && pos.partner === previous.partner && pos.receiveOnly === previous.receiveOnly;
    if (sameBoard && pos.ply === previous.ply) return;
    const pending = timer !== undefined;
    clearTimeout(timer);
    timer = undefined;
    if (sameBoard && pos.ply > previous.ply) {
      const plies = pos.ply - previous.ply;
      // Only committed marks survive. Never finish a gesture or replay an undo
      // from another position. Keep the mobile pen and recipient as selected.
      drawing.cancel();
      state.history = [];
      state.arrows = advanceAssistArrows(state.arrows, plies);
      state.received = advanceAssistArrows(state.received, plies);
      state.personal = advanceAssistArrows(state.personal, plies);
      // A move may arrive during the 40 ms debounce. Finish that one edit
      // against the new position, with the same fade as the sender sees.
      if (pending && plies <= 2) publish(state.arrows);
      return;
    }
    drawing.reset();
    const canShare = !!pos?.partner && !pos.receiveOnly;
    if (state.canShare) personalPreference = state.personalOnly;
    state.personalOnly = !canShare || personalPreference;
    state.canShare = canShare;
  }, { flush: 'sync', immediate: true });
  function receive(data: AssistUpdate & { fromId: number }) {
    const pos = position();
    if (!pos?.partner || data.gameId !== gameId || data.board !== pos.board || data.ply !== pos.ply) return;
    if (data.fromId === pos.partner) state.received = data.arrows;
    if (data.fromId === pos.uid && !timer && !pos.receiveOnly && JSON.stringify(state.arrows) !== JSON.stringify(data.arrows)) {
      state.arrows = data.arrows;
      state.history = [];
    }
  }
  socket.on('game:assist', receive);
  onBeforeUnmount(() => { clearTimeout(timer); socket.off('game:assist', receive); });
  return drawing;
}
