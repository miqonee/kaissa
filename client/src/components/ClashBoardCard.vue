<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Chess, type Square } from 'chess.js';
import { boardColor, type ClashBoard, type GameParticipantInfo, type PieceType } from 'shared';
import { useI18n } from '../stores/i18n';
import type { Assist } from '../composables/useAssist';
import { animationClockRange } from '../game/clockDisplay';
import { clashResult } from '../game/clash';
import { endReason } from '../utils/match';
import ClockDisplay from './ClockDisplay.vue';
import AppIcon from './AppIcon.vue';
import ChessBoard from './ChessBoard.vue';
import PawnPromotionDialog from './PawnPromotionDialog.vue';
import AssistControls from './AssistControls.vue';
import AssistPen from './AssistPen.vue';
import MaterialBalance from './MaterialBalance.vue';

const props = defineProps<{
  board: ClashBoard; players: GameParticipantInfo[]; uid: number; partner?: number;
  elapsed: () => number; cursor?: number; active: boolean; focusOnly: boolean; compact: boolean;
  assist?: Assist; title: string; busy: boolean; replay: boolean;
}>();
const emit = defineEmits<{
  focusBoard: [];
  review: [ply: number];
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
const ply = computed(() => props.cursor ?? props.board.moves.length);
// Parse an archived game at most once while stepping back and forth.
const history = computed(() => {
  const chess = new Chess();
  const frames: Pick<ClashBoard, 'fen' | 'last'>[] = [{ fen:chess.fen(), last:null }];
  for (const move of props.board.moves) {
    const { from, to } = chess.move(move);
    frames.push({ fen:chess.fen(), last:[from,to] });
  }
  return frames;
});
const atEnd = computed(() => ply.value === props.board.moves.length);
const position = computed(() => atEnd.value ? props.board : history.value[ply.value]);
const fen = computed(() => position.value.fen);
const game = computed(() => new Chess(fen.value));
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
const result = computed(() => clashResult(props.board, player(props.uid)?.team, en.value));
const targetHint = computed(() => en.value
  ? 'Switch who sees your next arrows. Draw with the right mouse button.'
  : 'Сменить получателя следующих стрелок. Рисуйте правой кнопкой мыши.');
const reason = computed(() => endReason({ mode:'duo-clash', reason:props.board.reason }, i18n.locale));
function remaining(color: 'w' | 'b') {
  const b = props.board;
  if (!b.clocks) return null;
  return b.clocks[color === 'w' ? 0 : 1] - (props.active && b.active === color ? props.elapsed() : 0);
}
const animationClock = computed(() => animationClockRange(remaining(side.value)));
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
watch([() => props.board.fen, canMove], () => { dialog.value = undefined; });
watch(() => props.busy, busy => { if (!busy && turn.value) boardRef.value?.resetView(); });
</script>

<template>
  <article class="table" :class="{ compact, completed: board.outcome && !replay, preview:focusOnly, mine:turn,
    playing: !!boardColor(board, uid) && !board.outcome && !replay,
    collapsed:compact && board.outcome && (!partner || boardColor(board, uid)) }">
    <div class="table-head" :class="{ drawing: assist?.state.pen }">
      <strong>{{ title }}</strong>
      <span v-if="board.outcome" class="outcome">{{ result }}<template v-if="reason"> · {{ reason }}</template></span>
      <span v-else-if="replay">{{ reason || (en ? 'Interrupted' : 'Прервана') }}</span>
      <span v-else-if="turn" class="badge on your-turn" role="status">{{ en ? 'Your turn' : 'Ваш ход' }}</span>
      <span v-else-if="board.mover === partner" class="badge">{{ en ? 'Partner’s turn' : 'Ход напарника' }}</span>
      <span v-else class="badge">{{ en ? 'Turn' : 'Ход' }} {{ player(board.mover ?? 0)?.username }}</span>
      <template v-if="assist && !focusOnly">
        <button v-if="assist.state.canShare" type="button" class="recipient-toggle"
          :class="{ shared: !assist.state.personalOnly }" :title="targetHint"
          :aria-label="en ? 'Share new arrows with partner' : 'Показывать новые стрелки напарнику'"
          :aria-pressed="!assist.state.personalOnly"
          @click="assist.choose(!assist.state.personalOnly)">
          <AppIcon :name="assist.state.personalOnly ? 'lock' : 'users'" :size="14" />
          {{ assist.state.personalOnly ? (en ? 'Only me' : 'Себе') : (en ? 'Partner' : 'Напарнику') }}
        </button>
        <div v-if="assist.state.history.length || assist.state.arrows.length || assist.state.personal.length" class="edit-arrows">
          <button type="button" :disabled="!assist.state.history.length" :aria-label="en ? 'Undo' : 'Отменить'"
            :title="en ? 'Undo' : 'Отменить'" @click="assist.undo"><AppIcon name="undo" :size="14" /></button>
          <button type="button" :disabled="!assist.state.arrows.length && !assist.state.personal.length"
            :aria-label="en ? 'Clear my arrows' : 'Очистить мои стрелки'" :title="en ? 'Clear my arrows' : 'Очистить мои стрелки'"
            @click="assist.clear"><AppIcon name="trash" :size="14" /></button>
        </div>
        <AssistPen :assist="assist" :icon-only="!assist.state.canShare" />
      </template>
    </div>
    <div v-for="(c,i) in rows" :key="c" class="side" :class="{ moving: board.turn === c && !board.outcome, bottom:i === 1 }">
      <i :class="c" />
      <span v-for="id in (c === 'w' ? board.white : board.black)" :key="id" class="player" :class="{ current:board.id === 3 && id === board.mover }">
        <b :title="player(id)?.username">{{ player(id)?.username }}</b>
        <small v-if="id === uid">{{ en ? 'You' : 'Вы' }}</small>
        <small v-else-if="id === partner" class="partner">{{ en ? 'Partner' : 'Напарник' }}</small>
      </span>
      <MaterialBalance v-if="!compact && !focusOnly" :fen="fen" :color="c" />
      <time v-if="atEnd"><ClockDisplay v-if="board.clocks" :read="() => remaining(c)" :warn-low="active && !board.outcome" /><span v-else>∞</span></time>
    </div>
    <div class="chess">
      <ChessBoard ref="boardRef" :fen="position.fen" :orientation="side === 'w' ? 'white' : 'black'"
        :movable-color="canMove ? (side === 'w' ? 'white' : 'black') : null" :dests="dests" coordinates
        :mini="compact" :clock-remaining-ms="animationClock" :last-move="position.last" :check-square="checkSquare" @move="requestMove"
        :assist="!focusOnly ? assist : undefined" />
      <div v-if="board.outcome && !replay" class="finish"><strong>{{ result }}</strong></div>
    </div>
    <button v-if="focusOnly" class="select-board" :aria-label="(en ? 'Open ' : 'Открыть ') + title" @click="emit('focusBoard')" />
    <AssistControls v-if="assist?.state.pen && !focusOnly" class="tools" :assist="assist" external-pen tools-only />
    <div v-if="replay" class="replay-controls">
      <button :disabled="!ply" :aria-label="en ? 'Starting position' : 'Начальная позиция'" @click="emit('review', 0)"><AppIcon name="skip-back" /></button>
      <button :disabled="!ply" :aria-label="en ? 'Previous move' : 'Предыдущий ход'" @click="emit('review', ply - 1)"><AppIcon name="chevron-left" /></button>
      <span aria-live="polite">{{ ply }} / {{ board.moves.length }} · {{ board.moves[ply-1] || '–' }}</span>
      <button :disabled="ply >= board.moves.length" :aria-label="en ? 'Next move' : 'Следующий ход'" @click="emit('review', ply + 1)"><AppIcon name="chevron-right" /></button>
      <button :disabled="ply >= board.moves.length" :aria-label="en ? 'Final position' : 'Последняя позиция'" @click="emit('review', board.moves.length)"><AppIcon name="skip-forward" /></button>
    </div>
    <PawnPromotionDialog v-if="dialog" :locale="i18n.locale" :color="side" @choose="choose" @cancel="choose()" />
  </article>
</template>

<style scoped>
.table { position:relative; display:grid; grid-template-columns:minmax(0,1fr); gap:4px; width:100%; min-width:0; align-self:start; }
.table-head, .side { display:flex; align-items:center; gap:8px; min-width:0; }
.table-head { grid-row:1; min-height:26px; padding-inline:4px; container:board-heading / inline-size; }
.table-head strong { white-space:nowrap; margin-right:auto; min-width:0; overflow:hidden; text-overflow:ellipsis; }
.table-head span { font-size:11px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0; }
.table-head span:not(.on) { color:var(--ink-2); }
.table-head .badge { display:block; line-height:16px; }
.player.current { color:var(--ok); font-weight:700; }
.edit-arrows { display:flex; flex:none; }
.recipient-toggle, .edit-arrows button {
  min-height:24px; padding:3px 6px; background:none; color:var(--ink-2); border:none;
  box-shadow:none; gap:5px; white-space:nowrap; font-size:12px;
}
.recipient-toggle { flex:none; color:var(--accent); background:var(--accent-soft); }
.recipient-toggle.shared { background:var(--ok-soft); color:var(--ok); }
.edit-arrows button:hover:enabled { color:var(--ink); background:var(--surface-2); }
.edit-arrows button:last-child:hover:enabled { color:var(--bad); }
@container board-heading (max-width:415px) {
  @media (min-width:741px) and (pointer:fine) {
    .table-head:has(.recipient-toggle) .badge { display:none; }
  }
}
@container board-heading (max-width:288px) {
  .drawing:has(.recipient-toggle) strong { display:none; }
  .drawing .recipient-toggle { margin-right:auto; }
  @media (max-width:740px), (pointer:coarse) {
    .table-head:has(.pen) .badge:not(.your-turn), .drawing .badge { display:none; }
  }
}
@container board-heading (max-width:200px) {
  .compact .table-head .badge { display:none; }
}
@media (max-width:740px), (pointer:coarse) {
  .table-head:not(.drawing) .recipient-toggle,.edit-arrows { display:none; }
  .drawing:has(.recipient-toggle) .badge { display:none; }
  .drawing .recipient-toggle { min-height:30px; }
  .table-head :deep(.pen) { min-width:32px; min-height:30px; padding:4px 6px; font-size:12px; }
}
.side { min-height:30px; background:var(--surface-2); border-radius:var(--r-s); padding:4px 10px; grid-row:2; }
.side.bottom { grid-row:4; }
.side.moving { box-shadow:inset 3px 0 var(--accent); background:var(--accent-soft); }
.side i { width:10px; height:10px; border-radius:50%; flex:none; border:1px solid #969186; background:#fff; }
.side i.b { background:#24201b; }
.player { display:flex; align-items:center; gap:6px; min-width:0; }
.player + .player::before { content:""; height:12px; border-left:1px solid var(--line-2); }
.player b { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-weight:500; }
.player small,.tools small { font-size:11px; color:var(--ink-2); }
.mine .side.moving { box-shadow:inset 3px 0 var(--ok); background:var(--ok-soft); }
.mine .side.moving time { color:var(--ok); }
.side time :deep(.low) { color:var(--bad); }
.side :deep(.material-balance), .side time { margin-left:auto; }
.side :deep(.material-balance) + time { margin-left:0; }
.side time { flex:none; font:600 19px var(--font-mono); }
.chess { position:relative; align-self:center; grid-row:3; border-radius:6px; overflow:hidden; isolation:isolate; }
.finish,.select-board { position:absolute; inset:0; width:100%; height:100%; z-index:20; pointer-events:none; }
.chess :deep(cg-container),.chess :deep(.assist-plane) { inset:auto; left:calc((100% - var(---cg-width,100%)) / 2); top:calc((100% - var(---cg-height,100%)) / 2); }

.finish { display:grid; place-items:center; background:#100e0a55; }
.finish strong { padding:12px 20px; font:600 19px var(--font-display); color:var(--ink); background:var(--surface); border-radius:10px; }
.tools { container-type:inline-size; margin-top:3px; text-align:center; grid-row:5; }
.select-board,.select-board:hover { pointer-events:auto; border:none; background:none; box-shadow:none; cursor:zoom-in; border-radius:var(--r-m); }
.select-board:focus-visible { outline:2px solid var(--ok); outline-offset:1px; }
.replay-controls button { min-width:38px; min-height:36px; padding:6px; box-shadow:none; }
.replay-controls { display:flex; align-items:center; justify-content:center; gap:4px; grid-row:5; }
.replay-controls span { font-size:12px; min-width:90px; text-align:center; }
@media(min-width:741px) {
  .table.playing { border-radius:var(--r-m); background:color-mix(in srgb,var(--accent) 6%,transparent); box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 40%,transparent); }
  .side { height:36px; padding-block:3px; }
  .side time { font-size:21px; }
  .table-head { height:26px; }
  .completed .side :deep(.material-balance), .side:has(.player + .player) small.partner { display:none; }
  .completed .side :deep(.material-balance) + time { margin-left:auto; }
}
@media(min-width:741px) and (max-height:560px) {
  .table-head,.side { gap:4px; font-size:12px; }
  .side { height:26px; min-height:26px; padding:2px 6px; }
  .side time { font-size:16px; }
  .side :deep(.material-balance), .side small { display:none; }
  .side :deep(.material-balance) + time { margin-left:auto; }
}
@media(max-width:740px) {
  .compact { --mini-size:clamp(72px,13dvh,118px); order:-1; display:grid; grid-template-columns:min(30%,var(--mini-size)) minmax(0,1fr); gap:2px 10px; padding:7px; background:var(--surface); border:1px solid var(--line); border-radius:var(--r-m); }
  .compact :deep(coords) { display:none; }
  .compact .chess { grid-area:1/1/4/2; align-self:center; }
  .compact .table-head,.compact .side { grid-column:2; gap:5px; font-size:12px; }
  .compact .side { min-height:0; padding:3px; background:none; box-shadow:none; }
  .compact .side.moving time { color:var(--accent); }
  .compact .table-head strong { font-size:12px; }
  .compact .table-head .your-turn { font-size:11px; }
  .table-head { font-size:13px; gap:4px; }
  .side :deep(.material-balance) { display:none; }
  .side :deep(.material-balance) + time { margin-left:auto; }
  .table-head .badge { padding:2px 6px; }
  .side time { font-size:18px; }
  .tools small { font-size:11px; }
  .compact.completed .table-head span { text-align:right; }
  .compact .side.bottom { grid-row:3; }
  .compact time { font-size:14px; }
  .compact .finish strong { display:none; }
  .collapsed { grid-template-columns:1fr; }
  .collapsed .chess { display:none; }
  .collapsed .table-head,.collapsed .side { grid-column:1; }
  .compact .player small, .side:has(.player + .player) small.partner { display:none; }
  .preview:not(.compact) .side { min-height:0; padding:3px 6px; gap:4px; font-size:12px; }
  .preview:not(.compact) .side time { font-size:15px; }
  .preview:not(.compact) .player small { display:none; }
  .preview:not(.compact) .side .player { gap:3px; }
}
@media(max-width:740px) and (max-height:740px) {
  .table { gap:3px; }
  .compact { --mini-size:70px; padding:4px 7px; gap:1px 8px; }
  .compact .side { padding:1px; }
  .tools small { display:none; }
  .collapsed .side { display:none; }
  .collapsed { padding:3px 8px; }
  .table-head { min-height:21px; }
  .side { min-height:24px; padding:2px 6px; }
  .side time { font-size:16px; }
  .tools { margin-top:0; }
}
@media(max-width:365px) {
  .table-head strong { font-size:12px; }
  .player { gap:3px; }
  .side { gap:5px; font-size:13px; }
  .table-head .outcome { font-size:11px; white-space:normal; line-height:1.15; text-align:right; }
}
</style>
