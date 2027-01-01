<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
  boardColor, clashAssistBoard, clashTimeControl, currentBoards, getBotPersonality, timeControlLabel,
  type ChatMessage, type ClashBoard, type ClashBoardId, type GameState, type PieceType, type ServerToClientEvents,
} from 'shared';
import { getSocket, onSocketResync } from '../api/socket';
import { useAuthStore } from '../stores/auth';
import { useI18n } from '../stores/i18n';
import { useAssist } from '../composables/useAssist';
import { useSettingsStore } from '../stores/settings';
import { useVisualClockTicker } from '../composables/useVisualClockTicker';
import { clashHint, clashMoveCue, clashResult } from '../game/clash';
import { isMuted, toggleSound, playCaptureSound, playCastleSound, playCheckSound, playGameEndSound, playMoveSound } from '../audio/sounds';
import { vibrateMove } from '../utils/haptics';
import ClashResign from '../components/ClashResign.vue';
import GameViewers from '../components/GameViewers.vue';
import ChatWidget from '../components/ChatWidget.vue';
import ClashBoardCard from '../components/ClashBoardCard.vue';
import AppIcon from '../components/AppIcon.vue';

const props = defineProps<{ initialState: GameState }>();
const gameId = props.initialState.gameId;
const socket = getSocket();
const settings = useSettingsStore();
const auth = useAuthStore();
const i18n = useI18n();
const en = computed(() => i18n.locale === 'en');
const state = ref(props.initialState);
const uid = computed(() => auth.user?.id ?? 0);
const players = computed(() => state.value.participants.map(p => {
  if (!p.isBot) return p;
  const personality = getBotPersonality(p.username);
  const badge = (en.value && personality?.badgeEn) || personality?.badge;
  const label = en.value ? 'Bot' : 'Бот';
  return { ...p, username:badge ? label + ' · ' + badge : label };
}));
const me = computed(() => players.value.find(p => p.userId === uid.value));
const partner = computed(() => players.value.find(p => p.team === me.value?.team && p.userId !== uid.value));
const ready = ref(socket.connected);
const active = computed(() => ready.value && state.value.status === 'active' && !state.value.savingResult);
const clash = computed(() => state.value.clash!);
const tables = computed(() => currentBoards(clash.value));
const mine = computed(() => tables.value.find(b => boardColor(b, uid.value) && !b.outcome));
const helper = computed(() => state.value.assist && partner.value && clashAssistBoard(clash.value, uid.value, partner.value.userId));
const assistPos = computed(() => {
  const b = helper.value || mine.value;
  if (!active.value || !me.value || !b) return;
  return { board:b.id, ply:b.moves.length, partner:state.value.assist ? partner.value?.userId : undefined,
    uid:uid.value, receiveOnly:!helper.value };
});
const assist = useAssist(gameId, () => assistPos.value);
const narrow = ref(window.innerWidth <= 740);
const overview = ref(false);
const selected = ref<number>();
const finished = computed(() => state.value.status !== 'active');
const focused = computed(() => {
  const current = tables.value;
  if (finished.value) return clash.value.boards.find(b => b.id === (selected.value ?? state.value.endBoardIndex)) ?? current.at(-1)!;
  return current.find(b => b.id === selected.value && !b.outcome) ?? mine.value ?? current.find(b => !b.outcome) ?? current[0];
});
const visible = computed(() => finished.value ? [focused.value] : tables.value);
const pair = computed(() => visible.value.length === 2);
const bothPlaying = computed(() => pair.value && tables.value.every(b => !b.outcome));
const score = computed(() => {
  const scores = [...clash.value.score];
  if (me.value?.team === 2) scores.reverse();
  return scores.map(n => n === 0.5 ? '½' : n === 1.5 ? '1½' : n).join(' : ');
});
const hint = computed(() => clashHint(clash.value, me.value?.team, en.value));
const away = computed(() => narrow.value && bothPlaying.value && !!mine.value &&
  (overview.value || mine.value.id !== focused.value.id));
const reviewPly = ref<number>();
const currentPly = computed(() => reviewPly.value ?? focused.value.moves.length);
const log = ref<HTMLElement>();
const soundLabel = computed(() => isMuted.value
  ? (en.value ? 'Turn sound on' : 'Включить звук') : (en.value ? 'Mute sound' : 'Выключить звук'));
const winner = computed(() => state.value.result === '1-0' ? 1 : state.value.result === '0-1' ? 2 : 0);
const endTitle = computed(() => {
  if (state.value.result === '1/2-1/2') return en.value ? 'Match drawn' : 'Матч завершился вничью';
  if (!winner.value) return en.value ? 'Match cancelled' : 'Матч отменён';
  if (!me.value) return (en.value ? 'Winning team ' : 'Победила команда ') + winner.value;
  if (winner.value === me.value.team) return en.value ? 'Your team won' : 'Ваша команда победила';
  return en.value ? 'Your team lost' : 'Ваша команда проиграла';
});
function names(ids: number[]) {
  return ids.map(id => players.value.find(p => p.userId === id)?.username).join(', ');
}
function review(ply: number) {
  if (!finished.value) return;
  reviewPly.value = Math.max(0, Math.min(ply, focused.value.moves.length));
}
function keyboard(e: KeyboardEvent) {
  if (!finished.value || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
  if ((e.target as HTMLElement)?.closest?.('input, textarea, select, [contenteditable], [role="dialog"]')) return;
  const keys: Record<string, number> = {
    ArrowLeft: currentPly.value - 1, ArrowRight: currentPly.value + 1,
    Home: 0, End: focused.value.moves.length,
  };
  if (Object.hasOwn(keys, e.key)) { e.preventDefault(); review(keys[e.key]); }
}
watch([currentPly, () => focused.value.id, finished], async () => {
  await nextTick();
  const el = log.value;
  if (!el) return;
  const row = el.querySelector<HTMLElement>('[aria-current="step"]');
  if (!row) el.scrollTop = 0;
  else if (row.offsetTop < el.scrollTop || row.offsetTop + row.offsetHeight > el.scrollTop + el.clientHeight) {
    el.scrollTop = row.offsetTop - (el.clientHeight - row.offsetHeight) / 2;
  }
}, { immediate:true });
const message = ref('');
const busy = ref(false);
const chat = ref<ChatMessage[]>(state.value.chat ?? []);
const stamp = ref(Date.now());
const now = ref(Date.now());
const elapsed = () => Math.max(0, now.value - stamp.value);
useVisualClockTicker(() => { if (!finished.value) now.value = Date.now(); });
const firstMove = computed(() => active.value && !state.value.moveNumber && bothPlaying.value ?
  Math.max(0, 30 - Math.floor((now.value - state.value.startedAt) / 1000)) : 0);
function title(b: ClashBoard) {
  if (b.id === 3) return en.value ? 'Classic 2×2' : 'Классический 2×2';
  if (b.id === 2) return en.value ? 'Final 1×1' : 'Финал 1×1';
  return (en.value ? 'Board ' : 'Доска ') + (b.id+1);
}
function focus(id?: number) {
  selected.value = id;
  overview.value = false;
  reviewPly.value = undefined;
}
watch([() => clash.value.stage, finished, bothPlaying], () => focus());
const cues = { move:playMoveSound, check:playCheckSound, castle:playCastleSound, capture:playCaptureSound };
watch(() => props.initialState, st => {
  if (!st.clash) return;
  // Only the board being played (or assisted) should make noise.
  const source = mine.value ?? focused.value;
  const cue = clashMoveCue(source, st.clash.boards.find(b => b.id === source.id));
  if (cue && active.value && st.status === 'active' && !document.hidden) cues[cue]();
  state.value = st;
  ready.value = socket.connected;
  stamp.value = Date.now();
  if (st.chat) chat.value = [...st.chat];
});
function move(b: ClashBoard, from: string, to: string, promotion?: PieceType) {
  if (busy.value || !active.value || b.mover !== uid.value) return;
  busy.value = true;
  message.value = '';
  socket.timeout(8000).emit('game:move', {
    gameId, from, to, promotion, boardIndex:b.id === 1 ? 1 : 0, clashBoard:b.id,
  }, (_timeout, ack) => {
    busy.value = false;
    if (ack?.ok) vibrateMove(settings.hapticsEnabled);
    else if (active.value && mine.value?.id === b.id) {
      message.value = ack?.error || (en.value ? 'Synchronizing…' : 'Обновляем позицию…');
      sync();
    }
  });
}
const resignBoard = ref<ClashBoardId>();
const consequence = computed(() => {
  if (!pair.value) return 'match';
  if (bothPlaying.value) return 'duel';
  return me.value && clash.value.score[me.value.team - 1] === 1 ? 'final' : 'match';
});
// The other game can finish while the dialog is open, changing what's at stake.
watch([() => mine.value?.id, consequence, active], () => {
  resignBoard.value = undefined;
  message.value = '';
});
function resign(id: ClashBoardId) {
  if (socket.connected && active.value && mine.value?.id === id && resignBoard.value === id) {
    socket.emit('game:resign', gameId, id);
  }
  resignBoard.value = undefined;
}
function onChat(msg: ChatMessage & {gameId:number}) {
  if (msg.gameId === gameId && !chat.value.some(m => m.id === msg.id)) chat.value = [...chat.value.slice(-49), msg];
}
const onEnd: ServerToClientEvents['game:end'] = data => {
  if (data.gameId !== gameId) return;
  const playing = active.value;
  state.value = { ...state.value, ...data, status:data.status ?? 'finished' };
  if (playing && winner.value && me.value) playGameEndSound(winner.value === me.value.team);
};
const sync = () => socket.emit('game:watch', gameId);
function size() {
  narrow.value = window.innerWidth <= 740;
  if (!narrow.value && pair.value) focus();
}
function disconnected() { ready.value = false; assist.cancel(); }
const unsubscribe = onSocketResync(sync);
onMounted(() => {
  size();
  window.addEventListener('resize', size);
  window.addEventListener('keydown', keyboard);
  socket.on('disconnect', disconnected);
  socket.on('game:chat', onChat);
  socket.on('game:end', onEnd);
  sync();
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', keyboard);
  socket.off('disconnect', disconnected);
  window.removeEventListener('resize', size);
  unsubscribe();
  socket.off('game:chat', onChat);
  socket.off('game:end', onEnd);
  socket.emit('game:leave', gameId);
});
</script>

<template>
  <div class="clash-game" :class="{ 'has-tools': !!assistPos }">
    <header class="panel clash-header">
      <div class="mode">
        <router-link to="/" :aria-label="en ? 'Lobby' : 'К столам'"><AppIcon name="arrow-left" :size="18" /></router-link>
        <strong>Duo Clash</strong>
        <span class="badge">{{ timeControlLabel(clashTimeControl(focused.id, state.timeControl)) }}</span>
        <router-link class="rules" :to="i18n.localizedPage('/rules/duo-clash')" target="_blank" :aria-label="en ? 'Rules' : 'Правила'"><AppIcon name="book-open" /></router-link>
      </div>
      <div v-if="!finished" class="notice">
        <span v-if="!ready" role="status">{{ en ? 'Reconnecting…' : 'Восстанавливаем соединение…' }}</span>
        <span v-else-if="state.savingResult" role="status">{{ en ? 'Saving result…' : 'Сохраняем результат…' }}</span>
        <span v-else-if="message" role="alert">{{ message }}</span>
        <button v-else-if="away && mine" class="return" :class="{ urgent: mine.mover === uid }" @click="focus()">
          <AppIcon name="arrow-left" :size="15" />
          {{ en ? 'My board' : 'Моя доска' }}
          <strong v-if="mine.mover === uid">{{ en ? 'Your turn' : 'Ваш ход' }}</strong>
        </button>
        <span v-else-if="firstMove" :class="{ urgent: firstMove <= 10 }">
          <AppIcon name="clock" :size="15" />{{ en ? 'First move in' : 'На первый ход' }} {{ firstMove }} {{ en ? 's' : 'с' }}
        </span>
        <span v-else-if="helper" role="status" class="helping">
          <AppIcon name="arrow-right" /><strong>{{ en ? 'Helping' : 'Вы помогаете' }} {{ partner?.username }}</strong>
        </span>
        <span v-else role="status">{{ hint }}</span>
      </div>
      <div class="score" :class="{ spectator:!me && clash.stage === 'duels' }">
        <template v-if="clash.stage === 'duels'">
          {{ me ? (en ? 'Us' : 'Мы') : (en ? 'Team 1' : 'Команда 1') }}
          <b>{{ score }}</b>
          {{ me ? (en ? 'Them' : 'Соперники') : (en ? 'Team 2' : 'Команда 2') }}
        </template>
        <template v-else>{{ en ? 'Duels' : 'Дуэли' }} <b>{{ score }}</b></template>
      </div>
    </header>
    <div v-if="finished" class="summary panel" :class="{ lost:winner && me && me.team !== winner, neutral:!winner }" role="status">
      <strong>{{ endTitle }}</strong>
      <router-link to="/?mode=duo-clash"><AppIcon name="rematch" :size="15" />{{ en ? 'Play again' : 'Сыграть ещё' }}</router-link>
    </div>
    <div class="arena" :class="{ pair, overview, split:pair && !bothPlaying && !mine, review:finished }">
      <aside v-if="!pair" class="panel history">
        <h3>{{ en ? 'Match' : 'Матч' }}</h3>
        <template v-for="b in clash.boards" :key="b.id">
          <button v-if="finished || b.outcome" class="receipt" :class="{ chosen: focused.id === b.id }" :disabled="!finished"
            :aria-pressed="finished ? focused.id === b.id : undefined" @click="focus(b.id)">
            <strong>{{ b.id === 3 && narrow ? '2×2' : title(b) }}</strong>
            <span>{{ clashResult(b, me?.team, en) }}</span>
            <small>{{ names(b.white) }} · {{ names(b.black) }}</small>
          </button>
        </template>
        <div v-if="focused.moves.length" class="moves">
          <strong>{{ en ? 'Moves' : 'Ходы' }}</strong>
          <div ref="log" class="move-log">
            <template v-for="(san,i) in focused.moves" :key="i">
              <span v-if="i % 2 === 0">{{ i / 2 + 1 }}.</span>
              <button :disabled="!finished" :aria-current="currentPly === i+1 ? 'step' : undefined"
                @click="review(i+1)">{{ san }}</button>
            </template>
          </div>
        </div>
      </aside>
      <ClashBoardCard v-for="b in visible" :key="b.id" :board="b" :title="title(b)" :players="players"
        :uid="uid" :partner="partner?.userId" :elapsed="elapsed" :active="active"
        :compact="narrow && pair && !overview && focused.id !== b.id"
        :focus-only="narrow && pair && (overview || focused.id !== b.id) && !b.outcome"
        :assist="assistPos?.board === b.id ? assist : undefined"
        :busy="busy" :replay="finished" :cursor="reviewPly" @review="review"
        @focus-board="focus(b.id)" @move="(from, to, promo) => move(b,from,to,promo)" />
    </div>
    <div v-if="!finished" class="clash-actions">
      <div class="left-tools">
        <GameViewers :game-id="gameId" inline />
        <button type="button" class="ghost small sound" :title="soundLabel" :aria-label="soundLabel" @click="toggleSound">
          <AppIcon :name="isMuted ? 'volume-x' : 'volume'" />
        </button>
      </div>
      <div class="board-actions">
        <button v-if="narrow && bothPlaying" class="small ghost boards-btn" @click="overview ? focus() : overview = true">
          {{ overview ? (en ? 'Back' : 'Назад') : (en ? 'Both boards' : 'Обе доски') }}
        </button>
        <button v-if="active && mine && !away" :disabled="busy" class="small ghost resign" :aria-label="en ? 'Resign' : 'Сдаться'"
          :title="en ? 'Resign' : 'Сдаться'" @click="resignBoard = mine.id">
          <AppIcon name="flag" :size="18" /><span>{{ en ? 'Resign' : 'Сдаться' }}</span>
        </button>
      </div>
      <ChatWidget :messages="chat" :my-user-id="uid" :moves="focused.moves" @send="socket.emit('game:chat', gameId, $event)" />
    </div>
    <ClashResign v-if="resignBoard !== undefined && mine && active" :board="resignBoard" :title="title(mine)"
      :consequence="consequence" @close="resignBoard = undefined" @confirm="resign" />
  </div>
</template>

<style scoped>
.clash-game { display:grid; grid-template-columns:minmax(0,1fr); gap:12px; }
.clash-header,.clash-actions { display:grid; grid-template-columns:1fr auto 1fr; align-items:center; gap:8px; }
.clash-header { grid-template-columns:1fr minmax(0,auto) 1fr; padding:6px 12px; }
.mode,.score,.left-tools,.board-actions,.notice span,.summary,.summary a { display:flex; align-items:center; gap:8px; }
.mode { white-space:nowrap; }
.mode a,.notice button { display:inline-flex; align-items:center; justify-content:center; min-width:30px; min-height:32px; color:var(--ink-2); }
.mode a:hover { color:var(--accent); border:none; }
.score { grid-column:3; justify-self:end; color:var(--ink-2); font-size:12px; white-space:nowrap; }
.score b { color:var(--ink); font:700 19px var(--font-mono); }
.notice { color:var(--ink-2); text-align:center; font-size:13px; min-width:0; }
.notice span { justify-content:center; font-variant-numeric:tabular-nums; }
.notice [role=alert],.notice .urgent { color:var(--bad); }
.notice .helping { color:var(--ok); }
.helping svg { transform:rotate(-40deg); }
.helping strong { white-space:nowrap; text-overflow:ellipsis; overflow:hidden; }
.notice button.return { color:var(--ink); font-size:inherit; border:none; background:none; box-shadow:none; padding:0 12px; gap:8px; }
.return.urgent strong { color:var(--ok); }
.summary { font-size:14px; justify-content:space-between; flex-wrap:wrap; padding:10px 16px; }
.summary strong { color:var(--ok); }
.summary.lost strong { color:var(--bad); }
.summary.neutral strong { color:var(--ink); }
.summary a { color:var(--ink-2); font-size:13px; }
.arena { width:100%; display:grid; align-items:start; justify-content:center; grid-template-columns:minmax(210px,310px) minmax(0,min(680px,max(385px,100dvh - 302px))); gap:clamp(16px,3vw,48px); }
.arena.pair { grid-template-columns:repeat(2,minmax(0,min(590px,max(380px,100dvh - 302px)))); }
.arena.split { grid-template-columns:minmax(220px,370px) minmax(0,min(610px,max(400px,100dvh - 362px))); }
.arena.split :deep(.completed) { order:-1; }
.has-tools .arena:not(.pair),.arena.review { grid-template-columns:minmax(210px,310px) minmax(0,min(620px,max(400px,100dvh - 362px))); }
.history { display:grid; grid-template-columns:minmax(0,1fr); padding:14px; gap:8px; align-self:center; min-width:0; }
.receipt { display:grid; grid-template-columns:minmax(0,1fr) auto; text-align:left; height:auto; padding:9px; gap:4px; background:var(--surface-2); }
.receipt strong,.receipt small { white-space:nowrap; text-overflow:ellipsis; overflow:hidden; }
.receipt:disabled,.move-log button:disabled { opacity:1; cursor:default; }
.receipt small { grid-column:1/-1; font-weight:400; color:var(--ink-2); }
.receipt span { font-size:12px; font-weight:500; color:var(--ink-2); }
.receipt.chosen { border-color:var(--ok); background:var(--ok-soft); }
.receipt.chosen strong { color:var(--ok); }
.moves { min-width:0; padding:6px 0 0; }
.move-log { position:relative; overflow:auto; max-height:min(25dvh,240px); margin-top:5px; display:grid; align-items:center; grid-template-columns:35px 1fr 1fr; gap:2px; font:13px var(--font-mono); }
.move-log span { color:var(--ink-2); text-align:right; padding-inline-end:6px; }
.move-log button { min-height:28px; padding:2px 6px; background:none; box-shadow:none; border:none; justify-content:flex-start; font:inherit; }
.move-log button:hover:enabled { background:var(--surface-2); }
.move-log button[aria-current] { color:var(--ok); background:var(--ok-soft); font-weight:700; }
.board-actions { justify-content:center; }
.clash-actions button { min-width:36px; gap:6px; color:var(--ink-2); }
.clash-actions .resign:hover { color:var(--bad); }
.clash-actions :deep(.chat-widget-root) { position:static; justify-self:end; }
.clash-actions :deep(.chat-fab) { min-height:36px; padding:6px 12px; box-shadow:none; }
@media(max-width:850px) {
  .clash-game { gap:8px; }
  .clash-header { grid-template-columns:auto 1fr; gap:0 4px; padding:3px 8px; font-size:13px; }
  .mode { gap:5px; }
  .score { grid-column:2; font-size:11px; gap:4px; }
  .score b { font-size:15px; }
  .notice { grid-area:2/1/3/-1; font-size:12px; min-height:31px; border-top:1px solid var(--line); display:flex; align-items:center; justify-content:center; }
  .notice .return { width:100%; min-height:30px; }
  .summary { font-size:13px; padding:8px 10px; }
}
@media(max-width:740px) {
  .arena,.arena.pair,.arena.split,.has-tools .arena:not(.pair),.arena.review { grid-template-columns:minmax(0,500px); gap:8px; }
  .arena.overview { grid-template-columns:minmax(0,min(100%,max(188px,50dvh - 215px))); }
  .history { grid-template-columns:repeat(2,minmax(0,1fr)); padding:0; gap:5px; border:none; background:none; box-shadow:none; }
  .history h3,.moves { display:none; }
  .receipt { font-size:12px; padding:6px; gap:3px; min-height:30px; }
  .receipt span { font-size:11px; }
  .history .receipt:nth-of-type(3):last-of-type { grid-column:1/-1; }
  .left-tools,.board-actions { gap:1px; }
  .clash-actions :deep(.chat-fab) { position:relative; padding:7px; min-width:38px; min-height:38px; }
  .clash-actions :deep(.unread-badge) { position:absolute; right:-5px; top:-5px; }
  .clash-actions :deep(.fab-label) { display:none; }
  .clash-actions button.small { padding-inline:7px; }
}
@media(max-width:430px) {
  .clash-actions .resign { font-size:12px; }
  .board-actions .resign svg { display:none; }
  .mode a { min-width:26px; }
  .mode { gap:4px; }
  .clash-header:has(.spectator) .rules { display:none; }
}
@media(max-width:370px) {
  .mode .rules,.board-actions .resign span { display:none; }
  .board-actions .resign svg { display:block; }
  .score { font-size:10px; }
  .score b { font-size:13px; }
  .clash-header { padding-inline:4px; }
  .receipt { font-size:11px; }
  .clash-actions { gap:1px; }
  .clash-header:has(.spectator) .badge { display:none; }
  .summary,.summary a { font-size:12px; }
}
@media(max-width:740px) and (max-height:740px) {
  .clash-game,.arena,.arena.pair { gap:3px; }
  .clash-actions button.small,.clash-actions :deep(.chat-fab) { min-height:32px; padding-block:4px; }
  .clash-header { padding-block:0; }
  .notice { min-height:25px; }
  .notice .return { min-height:25px; }
  .history { gap:3px; }
  .receipt { padding:4px; min-height:27px; }
  .receipt small { display:none; }
  .summary { padding:5px 8px; }
  .arena.overview { grid-template-columns:minmax(0,min(100%,max(148px,50dvh - 180px))); }
}
@media(max-width:740px) and (max-height:625px) {
  .arena:not(.overview),.arena.review,.has-tools .arena:not(.pair) { grid-template-columns:minmax(0,min(100%,max(240px,100dvh - 312px))); }
  .history { gap:2px; }
  .receipt { padding:3px; font-size:11px; }
  .notice { font-size:11px; }
}
</style>
