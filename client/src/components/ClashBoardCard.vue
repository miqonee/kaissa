<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Chess, type Square } from 'chess.js';
import { boardColor, type ClashBoard, type GameParticipantInfo, type PieceType } from 'shared';
import { useI18n } from '../stores/i18n';
import type { Assist } from '../composables/useAssist';
import ChessBoard from './ChessBoard.vue';
import PawnPromotionDialog from './PawnPromotionDialog.vue';
import AssistLayer from './AssistLayer.vue';
import AssistPalette from './AssistPalette.vue';

const props = defineProps<{
  board: ClashBoard; players: GameParticipantInfo[]; uid: number; partner?: number;
  elapsed: number; active: boolean; focusOnly: boolean; compact: boolean;
  assist?: Assist; helper: boolean; title: string; busy: boolean; replay: boolean;
}>();
const emit = defineEmits<{
  focusBoard: [];
  move: [from: string, to: string, promotion?: PieceType];
}>();
const i18n = useI18n();
const en = computed(() => i18n.locale === 'en');
const boardRef = ref<InstanceType<typeof ChessBoard>>();
const side = computed(() => boardColor(props.board, props.uid) || boardColor(props.board, props.partner ?? 0) || 'w');
const rows = computed(() => side.value === 'w' ? ['b','w'] as const : ['w','b'] as const);
const player = (id: number) => props.players.find(p => p.userId === id);
const turn = computed(() => props.board.mover === props.uid && props.active);
const canMove = computed(() => turn.value && !props.focusOnly && !props.busy);
const dialog = ref<{ from: string; to: string }>();
const cursor = ref<number>();
const ply = computed(() => cursor.value ?? props.board.moves.length);
const position = computed(() => {
  const b = props.board;
  if (ply.value === b.moves.length) return { fen: b.fen, last: b.last };
  const chess = new Chess();
  let last: string[] | null = null;
  for (const move of b.moves.slice(0, ply.value)) {
    const { from, to } = chess.move(move);
    last = [from, to];
  }
  return { fen: chess.fen(), last };
});
const game = computed(() => new Chess(position.value.fen));
const dests = computed(() => {
  const map: Record<string, string[]> = {};
  if (canMove.value) for (const move of game.value.moves({ verbose:true })) {
    (map[move.from] ??= []).push(move.to);
  }
  return map;
});
const checkSquare = computed(() => {
  const chess = game.value;
  if (!chess.inCheck()) return null;
  return chess.board().flat().find(p => p?.type === 'k' && p.color === chess.turn())?.square ?? null;
});
const result = computed(() => {
  const b = props.board;
  if (b.outcome === 'draw') return en.value ? 'Draw' : 'Ничья';
  if (!b.outcome) return '';
  if (!boardColor(b,props.uid)) return b.outcome === 'w' ? '1–0' : '0–1';
  return b.outcome === side.value ? (en.value ? 'Victory' : 'Победа') : (en.value ? 'Defeat' : 'Поражение');
});
function clock(color: 'w' | 'b') {
  const b = props.board;
  if (!b.clocks) return '∞';
  const ms = b.clocks[color === 'w' ? 0 : 1] - (props.active && b.active === color ? props.elapsed : 0);
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return Math.floor(seconds/60) + ':' + String(seconds % 60).padStart(2, '0');
}
function requestMove({ from, to }: {from: string; to: string}) {
  if (!canMove.value) return boardRef.value?.resetView();
  if (/[18]$/.test(to) && new Chess(props.board.fen).get(from as Square)?.type === 'p') {
    dialog.value = { from, to };
  } else emit('move', from, to);
}
function choose(piece?: PieceType) {
  const move = dialog.value;
  dialog.value = undefined;
  if (!move || !piece || !canMove.value) boardRef.value?.resetView();
  else emit('move', move.from, move.to, piece);
}
watch(() => props.board.fen, () => { dialog.value = undefined; cursor.value = undefined; });
watch(() => props.busy, busy => { if (!busy && turn.value) boardRef.value?.resetView(); });
</script>

<template>
  <article class="table" :class="{ compact, completed: board.outcome && !replay, preview:focusOnly }">
    <div class="table-head">
      <strong>{{ title }}</strong>
      <span v-if="board.outcome">{{ result }}</span>
      <span v-else-if="turn" class="your-turn">{{ en ? 'Your turn' : 'Ваш ход' }}</span>
      <span v-else>{{ en ? 'Turn' : 'Ход' }} {{ player(board.mover ?? 0)?.username }}</span>
    </div>
    <div v-for="(c,i) in rows" :key="c" class="side" :class="{ moving: board.turn === c && !board.outcome, bottom:i === 1 }">
      <i :class="c" />
      <span v-for="id in (c === 'w' ? board.white : board.black)" :key="id" class="player" :class="{ current:board.id === 3 && id === board.mover }">
        <b>{{ player(id)?.username }}</b>
        <small v-if="id === uid">{{ en ? 'You' : 'Вы' }}</small>
        <small v-else-if="id === partner">{{ en ? 'Partner' : 'Напарник' }}</small>
      </span>
      <time>{{ clock(c) }}</time>
    </div>
    <div class="chess">
      <ChessBoard ref="boardRef" :fen="position.fen" :orientation="side === 'w' ? 'white' : 'black'"
        :movable-color="canMove ? (side === 'w' ? 'white' : 'black') : null" :dests="dests" coordinates
        :mini="compact" :last-move="position.last" :check-square="checkSquare" @move="requestMove" />
      <svg v-if="assist && !focusOnly" class="assist-plane" viewBox="0 0 8 8">
        <g :transform="side === 'b' ? 'rotate(180 4 4)' : undefined">
          <AssistLayer :assist="assist" :draw="helper" :files="8" />
        </g>
      </svg>
      <div v-if="board.outcome && !replay" class="finish"><strong>{{ result }}</strong></div>
      <span v-if="assist?.state.start" class="gesture-label">{{ assist.state.start }} → {{ assist.state.end || '…' }}</span>
    </div>
    <button v-if="focusOnly" class="select-board" :aria-label="(en ? 'Open ' : 'Открыть ') + title" @click="emit('focusBoard')" />
    <div v-if="assist && helper && !focusOnly" class="tools">
      <AssistPalette :assist="assist" />
      <small>{{ en ? 'Only visible to ' : 'Видит только ' }}{{ player(partner ?? 0)?.username }} · Shift / Ctrl</small>
    </div>
    <div v-if="replay" class="replay-controls">
      <button :disabled="!ply" @click="cursor = 0">|‹</button>
      <button :disabled="!ply" @click="cursor = ply - 1">‹</button>
      <span>{{ ply }} / {{ board.moves.length }} · {{ board.moves[ply-1] || '–' }}</span>
      <button :disabled="ply >= board.moves.length" @click="cursor = ply + 1">›</button>
      <button :disabled="ply >= board.moves.length" @click="cursor = undefined">›|</button>
    </div>
    <PawnPromotionDialog v-if="dialog" :locale="i18n.locale" :color="side" @choose="choose" @cancel="choose()" />
  </article>
</template>

<style scoped>
.table { position:relative; display:grid; grid-template-columns:minmax(0,1fr); gap:5px; width:100%; min-width:0; align-self:center; }
.table-head, .side { display:flex; align-items:center; gap:8px; min-width:0; }
.table-head { grid-row:1; justify-content:space-between; padding-inline:2px; }
.table-head span { font-size:12px; color:var(--ink-2); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.table-head .your-turn,.player.current { color:var(--ok); font-weight:700; }
.side { background:var(--surface-2); border-radius:var(--r-s); padding:4px 10px; grid-row:2; }
.side.bottom { grid-row:4; }
.side.moving { box-shadow:inset 3px 0 #c39e53; background:color-mix(in srgb,#c39e53 13%,var(--surface)); }
.side i { width:10px; height:10px; border-radius:50%; flex:none; border:1px solid #969186; background:#fff; }
.side i.b { background:#24201b; }
.player { display:flex; align-items:center; gap:6px; min-width:0; }
.player b { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.player small,.tools small { font-size:11px; color:var(--ink-2); }
.side time { margin-left:auto; font:600 19px var(--font-mono); }
.chess { position:relative; grid-row:3; border-radius:6px; overflow:hidden; isolation:isolate; }
.assist-plane,.finish,.select-board { position:absolute; inset:0; width:100%; height:100%; z-index:20; pointer-events:none; }
.finish { display:grid; place-items:center; background:#100e0a55; }
.finish strong { padding:12px 20px; font:600 19px var(--font-display); color:var(--ink); background:var(--surface); border-radius:10px; }
.tools { margin-top:3px; text-align:center; grid-row:5; }
.select-board,.select-board:hover { pointer-events:auto; border:none; background:none; box-shadow:none; cursor:zoom-in; border-radius:var(--r-m); }
.gesture-label { position:absolute; top:8px; left:50%; transform:translateX(-50%); color:var(--ink); background:var(--surface); padding:4px 12px; border-radius:20px; font:600 13px var(--font-mono); pointer-events:none; z-index:21; }
.replay-controls { display:flex; align-items:center; justify-content:center; gap:4px; grid-row:5; }
.replay-controls span { font-size:12px; min-width:90px; text-align:center; }
.completed { max-width:370px; justify-self:center; border:1px solid var(--line); padding:12px; border-radius:var(--r-m); background:var(--surface); }
@media(max-width:740px) {
  .compact { order:-1; display:grid; grid-template-columns:30% minmax(0,1fr); gap:2px 10px; padding:7px; background:var(--surface); border:1px solid var(--line); border-radius:var(--r-m); }
  .compact :deep(coords) { display:none; }
  .compact .chess { grid-area:1/1/4/2; align-self:center; }
  .compact .table-head,.compact .side { grid-column:2; gap:5px; font-size:12px; }
  .compact .side { padding:3px; background:none; box-shadow:none; }
  .compact .side.moving time { color:var(--ok); }
  .compact .side.bottom { grid-row:3; }
  .compact time { font-size:14px; }
  .completed.compact { max-width:none; grid-template-columns:1fr; }
  .completed.compact .chess { display:none; }
  .completed.compact .table-head,.completed.compact .side { grid-column:1; }
  .compact .player small,.side:has(.player + .player) small { display:none; }
}
</style>
