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
const visible = computed(() => {
  if (finished.value) return [focused.value];
  const boards = tables.value;
  // Keep the player's board first without changing the engine's board ids.
  return boards.length === 2 && boardColor(boards[1], uid.value) ? [boards[1], boards[0]] : boards;
});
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
function boardTitle(b: ClashBoard) {
  if (b.id > 1 || !me.value || finished.value) return title(b);
  return boardColor(b, uid.value) ? i18n.t.bughouse.yourBoard : i18n.t.bughouse.partnerBoard;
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
  <div class="clash-game" :class="{ 'two-duels': bothPlaying, review: finished }">
    <header class="clash-toolbar" :class="{ panel: !narrow }">
      <div class="clash-header" :class="{ panel: narrow }">
        <div class="mode">
          <router-link to="/" class="back-link" :aria-label="en ? 'Back to tables' : 'К столам'">
            <AppIcon name="arrow-left" :size="14" /><span v-if="!narrow">{{ en ? 'Tables' : 'Столы' }}</span>
          </router-link>
          <h1>Duo Clash</h1>
          <span class="badge mono">{{ timeControlLabel(clashTimeControl(focused.id, state.timeControl)) }}</span>
          <span v-if="!narrow && !finished" class="badge" :class="{ on:me }">{{ !me ? (en ? 'Spectating' : 'Зритель') : (en ? 'Live' : 'В игре') }}</span>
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
          <span v-else-if="firstMove" class="timer" :class="{ badge: !narrow, accent: !narrow, urgent: firstMove <= 10 }">
            <AppIcon name="clock" :size="13" />{{ en ? 'First move' : 'Первый ход' }} {{ firstMove }} {{ en ? 's' : 'с' }}
          </span>
          <span v-else-if="helper" role="status" class="helping">
            <AppIcon name="arrow-right" /><strong>{{ en ? 'Helping' : 'Вы помогаете' }} {{ partner?.username }}</strong>
          </span>
          <span v-else-if="!bothPlaying" role="status">{{ hint }}</span>
        </div>
        <div class="score" :class="{ spectator:!me && clash.stage === 'duels' }">
          <template v-if="clash.stage === 'duels'">
            {{ me ? (en ? 'Us' : 'Мы') : (en ? 'Team 1' : 'Команда 1') }}
            <b>{{ score }}</b>
            {{ me ? (en ? 'Them' : 'Соперники') : (en ? 'Team 2' : 'Команда 2') }}
          </template>
          <template v-else>{{ en ? 'Duels' : 'Дуэли' }} <b>{{ score }}</b></template>
        </div>
      </div>
      <div v-if="!finished" class="clash-actions">
        <div class="left-tools">
          <GameViewers :game-id="gameId" :inline="narrow" />
          <button type="button" class="ghost small sound" :title="soundLabel" :aria-label="soundLabel" @click="toggleSound">
            <AppIcon :name="isMuted ? 'volume-x' : 'volume'" />
          </button>
        </div>
        <div class="board-actions">
          <button v-if="narrow && bothPlaying" class="small ghost boards-btn" @click="overview ? focus() : overview = true">
            {{ overview ? (en ? 'Back' : 'Назад') : (en ? 'Both boards' : 'Обе доски') }}
          </button>
          <button v-if="active && mine && !away" :disabled="busy" class="small resign" :class="narrow ? 'ghost' : 'danger'"
            :aria-label="en ? 'Resign' : 'Сдаться'" @click="resignBoard = mine.id">
            <AppIcon v-if="narrow" name="flag" :size="18" /><span>{{ en ? 'Resign' : 'Сдаться' }}</span>
          </button>
        </div>
        <ChatWidget :messages="chat" :my-user-id="uid" :moves="focused.moves" @send="socket.emit('game:chat', gameId, $event)" />
      </div>
    </header>
    <div v-if="finished" class="summary panel" :class="{ lost:winner && me && me.team !== winner, neutral:!winner }" role="status">
      <strong>{{ endTitle }}</strong>
      <router-link to="/?mode=duo-clash"><AppIcon name="rematch" :size="15" />{{ en ? 'Play again' : 'Сыграть ещё' }}</router-link>
    </div>
    <div class="arena" :class="{ pair, overview, split:pair && !bothPlaying, review:finished }">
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
      <ClashBoardCard v-for="b in visible" :key="b.id" :board="b" :title="boardTitle(b)" :players="players"
        :uid="uid" :partner="partner?.userId" :elapsed="elapsed" :active="active"
        :compact="narrow && pair && !overview && focused.id !== b.id"
        :focus-only="narrow && pair && (overview || focused.id !== b.id) && !b.outcome"
        :assist="assistPos?.board === b.id ? assist : undefined"
        :busy="busy" :replay="finished" :cursor="reviewPly" @review="review"
        @focus-board="focus(b.id)" @move="(from, to, promo) => move(b,from,to,promo)" />
    </div>
    <ClashResign v-if="resignBoard !== undefined && mine && active" :board="resignBoard" :title="title(mine)"
      :consequence="consequence" @close="resignBoard = undefined" @confirm="resign" />
  </div>
</template>

<style scoped>
.clash-game { display:grid; grid-template-columns:minmax(0,1fr); gap:8px; margin-inline:auto; }
.clash-toolbar { display:grid; grid-template-columns:auto minmax(0,1fr) auto auto; align-items:center; gap:10px; padding:4px 8px; }
.clash-header { display:contents; }
.clash-actions { display:flex; align-items:center; gap:6px; }
.mode,.score,.left-tools,.board-actions,.notice span,.summary,.summary a { display:flex; align-items:center; gap:8px; }
.mode { white-space:nowrap; gap:6px; }
.mode h1 { margin:0; font-size:17px; }
.mode .back-link { gap:4px; font-size:13px; font-weight:500; color:var(--ink-3); margin-right:4px; }
.mode a,.notice button { display:inline-flex; align-items:center; justify-content:center; min-width:30px; min-height:32px; color:var(--ink-2); }
.mode a:hover { color:var(--accent); border:none; }
.score { grid-column:3; justify-self:end; color:var(--ink-2); font-size:12px; white-space:nowrap; }
.score b { color:var(--ink); font:700 17px var(--font-mono); }
.notice { color:var(--ink-2); text-align:center; font-size:13px; min-width:0; }
.notice span { justify-content:center; font-variant-numeric:tabular-nums; }
.notice .timer { display:inline-flex; gap:5px; }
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
.arena { width:100%; display:grid; align-items:start; justify-content:center; grid-template-columns:var(--side) minmax(0,1fr); gap:12px; }
.arena.pair:not(.split) { grid-template-columns:repeat(2,minmax(0,1fr)); }
.arena.split :deep(.completed) { order:-1; }
.history { display:grid; grid-template-columns:minmax(0,1fr); padding:14px; gap:8px; min-width:0; }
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
.clash-actions button { gap:6px; }
.sound { color:var(--ink-2); min-width:32px; }
.clash-actions .resign:hover { color:var(--bad); }
@media(min-width:741px) {
  :global(main.page:has(.clash-game)) { max-width:1760px; padding:6px 14px; }
  :global(.app-shell:has(.clash-game) .topbar-inner) { display:flex; flex-wrap:nowrap; }
  .clash-game {
    --side:clamp(230px,28vw,320px);
    /* Fit the clocks and, where needed, leave room for the floating chat below them. */
    --available:calc(100dvh - 234px);
    --beside-chat:calc(100vw - 228px);
    --board-width:calc(var(--beside-chat) - var(--side));
    --fit:min(var(--available),max(var(--available) - 62px,var(--board-width)));
    --board:clamp(300px,var(--fit),730px);
    width:min(100%,calc(var(--board) + var(--side) + 12px));
  }
  .clash-game.two-duels {
    --board-width:calc(var(--beside-chat) / 2);
    --board:clamp(258px,var(--fit),800px);
    width:min(100%,calc(2 * var(--board) + 12px));
  }
  .clash-game.review { --board:clamp(340px,100dvh - 346px,680px); }
  .clash-actions { padding-left:8px; border-left:1px solid var(--line); }
  .notice { font-size:12px; line-height:1.25; }
}
@media(min-width:741px) and (max-width:1024px) {
  :global(.app-shell:has(.clash-game) .topbar-inner > nav) { display:none; }
  :global(.app-shell:has(.clash-game) .topbar-inner) { justify-content:space-between; }
  .clash-toolbar { gap:6px; }
  .mode .badge.on, .mode .badge:not(.mono), .mode .back-link span { display:none; }
  .mode .back-link { margin:0; }
}
@media(min-width:741px) and (max-height:560px) {
  :global(.app-shell:has(.clash-game) > .topbar) { display:none; }
  .clash-game:not(.review) {
    --available:calc(100dvh - 154px);
    --side:clamp(222px,var(--available),300px);
    --board:max(190px,var(--fit));
  }
  .clash-toolbar { width:max(100%,min(100vw - 28px,800px)); justify-self:center; }
  .history { padding:8px; gap:4px; }
  .history h3,.moves { display:none; }
  .receipt { padding:6px; }
}
@media(max-width:740px) {
  .clash-toolbar { display:contents; }
  .clash-actions { display:grid; order:1; grid-template-columns:1fr auto 1fr; gap:8px; }
  .clash-actions button { min-width:36px; color:var(--ink-2); }
  .clash-header { display:grid; align-items:center; grid-template-columns:auto 1fr; gap:0 4px; padding:3px 8px; font-size:13px; }
  .mode { gap:5px; }
  .mode h1 { font-size:14px; }
  .mode .back-link { margin:0; }
  .score { grid-column:2; font-size:11px; gap:4px; }
  .score b { font-size:15px; }
  .notice { grid-area:2/1/3/-1; font-size:12px; min-height:31px; border-top:1px solid var(--line); display:flex; align-items:center; justify-content:center; }
  .notice:empty { display:none; }
  /* The first move and the 0 : 0 score share a slot so neither board jumps. */
  .notice:has(.timer) { grid-area:1/2; justify-content:end; border:none; }
  .notice:has(.timer) + .score { display:none; }
  .timer:not(.urgent) { color:var(--accent); }
  .notice .return { width:100%; min-height:30px; }
  .summary { font-size:13px; padding:8px 10px; }
  .arena,.arena.pair:not(.split) { grid-template-columns:minmax(0,500px); gap:8px; }
  .arena.pair.overview { grid-template-columns:minmax(0,min(100%,max(188px,50dvh - 215px))); }
  .history { grid-template-columns:repeat(2,minmax(0,1fr)); padding:0; gap:5px; border:none; background:none; box-shadow:none; }
  .history h3,.moves { display:none; }
  .receipt { font-size:12px; padding:6px; gap:3px; min-height:30px; }
  .receipt span { font-size:11px; }
  .history .receipt:nth-of-type(3):last-of-type { grid-column:1/-1; }
  .left-tools,.board-actions { gap:1px; }
  .clash-actions :deep(.chat-widget-root) { position:static; justify-self:end; }
  .clash-actions :deep(.chat-fab) { position:relative; padding:7px; min-width:38px; min-height:38px; box-shadow:none; }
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
  .arena.pair:not(.overview) { grid-template-columns:minmax(0,min(100%,max(240px,100dvh - 312px))); }
  .notice:has(.helping) { display:none; }
  .clash-actions button.small,.clash-actions :deep(.chat-fab) { min-height:32px; padding-block:4px; }
  .clash-header { padding-block:0; }
  .notice { min-height:25px; }
  .notice .return { min-height:25px; }
  .history { gap:3px; }
  .receipt { padding:4px; min-height:27px; }
  .receipt small { display:none; }
  .summary { padding:5px 8px; }
  .arena.pair.overview { grid-template-columns:minmax(0,min(100%,max(148px,50dvh - 180px))); }
}
@media(max-width:740px) and (max-height:625px) {
  .arena:not(.pair) { grid-template-columns:minmax(0,min(100%,max(240px,100dvh - 312px))); }
  .history { gap:2px; }
  .receipt { padding:3px; font-size:11px; }
  .notice { font-size:11px; }
}
</style>
