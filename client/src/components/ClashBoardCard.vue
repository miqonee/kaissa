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
import AssistLayer from './AssistLayer.vue';
import AssistPalette from './AssistPalette.vue';

const props = defineProps<{
  board: ClashBoard; players: GameParticipantInfo[]; uid: number; partner?: number;
  elapsed: () => number; cursor?: number; active: boolean; focusOnly: boolean; compact: boolean;
  assist?: Assist; helper: boolean; title: string; busy: boolean; replay: boolean;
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
    collapsed:compact && board.outcome && (!partner || boardColor(board, uid)) }">
    <div class="table-head">
      <strong>{{ title }}</strong>
      <span v-if="board.outcome" class="outcome">{{ result }}<template v-if="reason"> · {{ reason }}</template></span>
      <span v-else-if="replay">{{ reason || (en ? 'Interrupted' : 'Прервана') }}</span>
      <span v-else-if="turn" class="your-turn" role="status">{{ en ? 'Your turn' : 'Ваш ход' }}</span>
      <span v-else-if="board.mover === partner">{{ en ? 'Partner’s turn' : 'Ход напарника' }}</span>
      <span v-else>{{ en ? 'Turn' : 'Ход' }} {{ player(board.mover ?? 0)?.username }}</span>
    </div>
    <div v-for="(c,i) in rows" :key="c" class="side" :class="{ moving: board.turn === c && !board.outcome, bottom:i === 1 }">
      <i :class="c" />
      <span v-for="id in (c === 'w' ? board.white : board.black)" :key="id" class="player" :class="{ current:board.id === 3 && id === board.mover }">
        <b>{{ player(id)?.username }}</b>
        <small v-if="id === uid">{{ en ? 'You' : 'Вы' }}</small>
        <small v-else-if="id === partner" class="partner">{{ en ? 'Partner' : 'Напарник' }}</small>
      </span>
      <time v-if="atEnd"><ClockDisplay v-if="board.clocks" :read="() => remaining(c)" :warn-low="active && !board.outcome" /><span v-else>∞</span></time>
    </div>
    <div class="chess">
      <ChessBoard ref="boardRef" :fen="position.fen" :orientation="side === 'w' ? 'white' : 'black'"
        :movable-color="canMove ? (side === 'w' ? 'white' : 'black') : null" :dests="dests" coordinates
        :mini="compact" :clock-remaining-ms="animationClock" :last-move="position.last" :check-square="checkSquare" @move="requestMove">
        <template #overlay>
          <svg v-if="assist && !focusOnly" class="assist-plane" viewBox="0 0 8 8">
            <g :transform="side === 'b' ? 'rotate(180 4 4)' : undefined">
              <AssistLayer :assist="assist" :draw="helper" :files="8" />
            </g>
          </svg>
        </template>
      </ChessBoard>
      <div v-if="board.outcome && !replay" class="finish"><strong>{{ result }}</strong></div>
    </div>
    <button v-if="focusOnly" class="select-board" :aria-label="(en ? 'Open ' : 'Открыть ') + title" @click="emit('focusBoard')" />
    <div v-if="assist && helper && !focusOnly" class="tools">
      <AssistPalette :assist="assist" />
      <small>{{ en ? 'Only your partner sees these arrows' : 'Стрелки видны только напарнику' }}</small>
    </div>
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
.table { position:relative; display:grid; grid-template-columns:minmax(0,1fr); gap:5px; width:100%; min-width:0; align-self:center; }
.table-head, .side { display:flex; align-items:center; gap:8px; min-width:0; }
.table-head { grid-row:1; justify-content:space-between; padding-inline:2px; }
.table-head { min-height:24px; }
.table-head strong { white-space:nowrap; }
.table-head span { font-size:12px; color:var(--ink-2); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.table-head .your-turn,.player.current { color:var(--ok); font-weight:700; }
.table-head .your-turn { display:inline-flex; align-items:center; gap:5px; background:var(--ok-soft); border-radius:var(--r-s); padding-inline:8px; line-height:22px; }
.your-turn::before { content:''; width:6px; height:6px; border-radius:50%; background:currentColor; }
.side { min-height:30px; background:var(--surface-2); border-radius:var(--r-s); padding:4px 10px; grid-row:2; }
.side.bottom { grid-row:4; }
.side.moving { box-shadow:inset 3px 0 #c39e53; background:color-mix(in srgb,#c39e53 13%,var(--surface)); }
.side i { width:10px; height:10px; border-radius:50%; flex:none; border:1px solid #969186; background:#fff; }
.side i.b { background:#24201b; }
.player { display:flex; align-items:center; gap:6px; min-width:0; }
.player + .player::before { content:""; height:12px; border-left:1px solid var(--line-2); }
.player b { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.player small,.tools small { font-size:11px; color:var(--ink-2); }
.mine .side.moving { box-shadow:inset 3px 0 var(--ok); background:var(--ok-soft); }
.mine .side.moving time { color:var(--ok); }
.side time :deep(.low) { color:var(--bad); }
.side time { margin-left:auto; font:600 19px var(--font-mono); }
.chess { position:relative; align-self:center; grid-row:3; border-radius:6px; overflow:hidden; isolation:isolate; }
.assist-plane,.finish,.select-board { position:absolute; inset:0; width:100%; height:100%; z-index:20; pointer-events:none; }
.chess :deep(cg-container),.assist-plane { inset:auto; left:calc((100% - var(---cg-width,100%)) / 2); top:calc((100% - var(---cg-height,100%)) / 2); }
.assist-plane { width:var(---cg-width,100%); height:var(---cg-height,100%); }
.finish { display:grid; place-items:center; background:#100e0a55; }
.finish strong { padding:12px 20px; font:600 19px var(--font-display); color:var(--ink); background:var(--surface); border-radius:10px; }
.tools { container-type:inline-size; margin-top:3px; text-align:center; grid-row:5; }
.select-board,.select-board:hover { pointer-events:auto; border:none; background:none; box-shadow:none; cursor:zoom-in; border-radius:var(--r-m); }
.select-board:focus-visible { outline:2px solid var(--ok); outline-offset:1px; }
.replay-controls button { min-width:38px; min-height:36px; padding:6px; box-shadow:none; }
.replay-controls { display:flex; align-items:center; justify-content:center; gap:4px; grid-row:5; }
.replay-controls span { font-size:12px; min-width:90px; text-align:center; }
.completed { max-width:370px; justify-self:center; border:1px solid var(--line); padding:12px; border-radius:var(--r-m); background:var(--surface); }
@media(max-width:740px) {
  .compact { --mini-size:clamp(72px,13dvh,118px); order:-1; display:grid; grid-template-columns:min(30%,var(--mini-size)) minmax(0,1fr); gap:2px 10px; padding:7px; background:var(--surface); border:1px solid var(--line); border-radius:var(--r-m); }
  .compact :deep(coords) { display:none; }
  .compact .chess { grid-area:1/1/4/2; align-self:center; }
  .compact .table-head,.compact .side { grid-column:2; gap:5px; font-size:12px; }
  .compact .side { min-height:0; padding:3px; background:none; box-shadow:none; }
  .compact .side.moving time { color:var(--accent); }
  .compact .table-head strong { font-size:12px; }
  .compact .table-head .your-turn { font-size:11px; }
  .table-head { font-size:13px; }
  .side time { font-size:18px; }
  .tools small { font-size:11px; }
  .compact.completed .table-head span { text-align:right; }
  .compact .side.bottom { grid-row:3; }
  .compact time { font-size:14px; }
  .completed.compact { max-width:none; }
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
