<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
  boardColor, clashAssistBoard, clashTimeControl, currentBoards, getBotPersonality, timeControlLabel,
  type ChatMessage, type ClashBoard, type GameState, type PieceType, type ServerToClientEvents,
} from 'shared';
import { getSocket, onSocketResync } from '../api/socket';
import { useAuthStore } from '../stores/auth';
import { useI18n } from '../stores/i18n';
import { useAssist } from '../composables/useAssist';
import ChatWidget from '../components/ChatWidget.vue';
import ClashBoardCard from '../components/ClashBoardCard.vue';
import AppIcon from '../components/AppIcon.vue';

const props = defineProps<{ initialState: GameState }>();
const gameId = props.initialState.gameId;
const socket = getSocket();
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
const active = computed(() => state.value.status === 'active' && !state.value.savingResult);
const clash = computed(() => state.value.clash!);
const tables = computed(() => currentBoards(clash.value));
const mine = computed(() => tables.value.find(b => boardColor(b, uid.value) && !b.outcome));
const helper = computed(() => partner.value && clashAssistBoard(clash.value, uid.value, partner.value.userId));
const assistPos = computed(() => {
  const b = helper.value || mine.value;
  if (state.value.assist && active.value && partner.value && b) {
    return { board:b.id, ply:b.moves.length, partner:partner.value.userId, uid:uid.value };
  }
});
const assist = useAssist(gameId, () => assistPos.value, true);
const narrow = ref(false);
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
const winner = computed(() => state.value.result === '1-0' ? 1 : state.value.result === '0-1' ? 2 : 0);
const endTitle = computed(() => {
  if (state.value.result === '1/2-1/2') return en.value ? 'Match drawn' : 'Матч завершился вничью';
  if (!winner.value) return en.value ? 'Match cancelled' : 'Матч отменён';
  if (!me.value) return (en.value ? 'Winning team ' : 'Победила команда ') + winner.value;
  if (winner.value === me.value.team) return en.value ? 'Your team won' : 'Ваша команда победила';
  return en.value ? 'Your team lost' : 'Ваша команда проиграла';
});
function lineup(b: ClashBoard) {
  return [...b.white, ...b.black].map(id => players.value.find(p => p.userId === id)?.username).join(' · ');
}
const message = ref('');
const busy = ref(false);
const chat = ref<ChatMessage[]>(state.value.chat ?? []);
const stamp = ref(Date.now());
const now = ref(Date.now());
const firstMove = computed(() => active.value && !state.value.moveNumber && bothPlaying.value ?
  Math.max(0, 30 - Math.floor((now.value - state.value.startedAt) / 1000)) : 0);
function title(b: ClashBoard) {
  if (b.id === 3) return en.value ? 'Classic 2×2' : 'Классический 2×2';
  if (b.id === 2) return en.value ? 'Final 1×1' : 'Финал 1×1';
  return (en.value ? 'Board ' : 'Доска ') + (b.id+1);
}
function focus(id?: number) { selected.value = id; overview.value = false; }
watch([() => clash.value.stage, finished, bothPlaying], () => focus());
watch(() => props.initialState, st => {
  if (!st.clash) return;
  state.value = st;
  stamp.value = Date.now();
  if (st.chat) chat.value = [...st.chat];
});
function move(b: ClashBoard, from: string, to: string, promotion?: PieceType) {
  if (busy.value || !active.value || b.mover !== uid.value) return;
  busy.value = true;
  message.value = '';
  socket.timeout(8000).emit('game:move', {
    gameId, from, to, promotion, boardIndex:b.id === 1 ? 1 : 0, clashBoard:b.id,
  }, (timeout, ack) => {
    busy.value = false;
    if (timeout || !ack || !ack.ok) {
      message.value = ack?.error || (en.value ? 'Synchronizing…' : 'Обновляем позицию…');
      sync();
    }
  });
}
function resign() {
  const board = mine.value;
  if (board && confirm(en.value ? 'Resign this game?' : 'Сдаться на этой доске?')) socket.emit('game:resign', gameId, board.id);
}
function onChat(msg: ChatMessage & {gameId:number}) {
  if (msg.gameId === gameId && !chat.value.some(m => m.id === msg.id)) chat.value = [...chat.value.slice(-49), msg];
}
const onEnd: ServerToClientEvents['game:end'] = data => {
  if (data.gameId === gameId) state.value = { ...state.value, ...data, status:data.status ?? 'finished' };
};
const sync = () => socket.emit('game:watch', gameId);
function size() { narrow.value = window.innerWidth <= 740; if (!narrow.value) overview.value = false; }
let tick: number;
const unsubscribe = onSocketResync(sync);
onMounted(() => {
  size();
  window.addEventListener('resize', size);
  tick = window.setInterval(() => { now.value = Date.now(); }, 200);
  socket.on('game:chat', onChat);
  socket.on('game:end', onEnd);
  sync();
});
onBeforeUnmount(() => {
  clearInterval(tick);
  window.removeEventListener('resize', size);
  unsubscribe();
  socket.off('game:chat', onChat);
  socket.off('game:end', onEnd);
  socket.emit('game:leave', gameId);
});
</script>

<template>
  <div class="clash-game">
    <header class="panel clash-header">
      <router-link to="/" :aria-label="en ? 'Lobby' : 'К столам'"><AppIcon name="arrow-left" /></router-link>
      <strong>Duo Clash</strong>
      <span class="badge">{{ timeControlLabel(clashTimeControl(focused.id, state.timeControl)) }}</span>
      <router-link class="rules" to="/rules/duo-clash" target="_blank" :aria-label="en ? 'Rules' : 'Правила'"><AppIcon name="book-open" /></router-link>
      <div class="score">
        {{ me ? (en ? 'Us' : 'Мы') : (en ? 'Team 1' : 'Команда 1') }}
        <b>{{ score }}</b>
        {{ me ? (en ? 'Them' : 'Соперники') : (en ? 'Team 2' : 'Команда 2') }}
      </div>
    </header>
    <div v-if="finished" class="summary panel" :class="{ lost:winner && me && me.team !== winner }" role="status">
      <strong>{{ endTitle }}</strong>
      <router-link to="/?mode=duo-clash">{{ en ? 'Play again' : 'Сыграть ещё' }}</router-link>
    </div>
    <p v-else-if="state.savingResult" role="status">{{ en ? 'Saving result…' : 'Сохраняем результат…' }}</p>
    <p v-else-if="firstMove" class="notice">{{ en ? 'First move in' : 'На первый ход' }} {{ firstMove }} {{ en ? 's' : 'с' }}</p>
    <div v-if="clash.stage === 'team-final' && active" class="notice panel">
      <strong>{{ en ? 'All four are back' : 'Снова играют все четверо' }}</strong>
      {{ en ? '5+0 per team. Alternate moves. A draw ends the match in a draw.' : 'По 5 минут на команду без добавления. Ходите по очереди. Ничья на доске означает ничью в матче.' }}
    </div>
    <div v-if="helper && active" class="notice">
      <strong>{{ en ? 'You are helping' : 'Вы помогаете' }} {{ partner?.username }}</strong>
      {{ en ? 'Stay in the match. All four players return for a possible 2×2 game.' : 'Оставайтесь в матче. В партии 2×2 снова играют все четверо.' }}
    </div>
    <div v-if="message" role="alert">{{ message }}</div>
    <div class="arena" :class="{ pair, overview, split:pair && !bothPlaying }">
      <aside v-if="!pair" class="panel history">
        <h3>{{ en ? 'Match' : 'Матч' }}</h3>
        <template v-for="b in clash.boards" :key="b.id">
          <button v-if="finished || b.outcome" class="receipt" :class="{ chosen: focused.id === b.id }" :disabled="!finished" @click="focus(b.id)">
            <strong>{{ title(b) }}</strong>
            <span>{{ b.outcome === 'w' ? '1–0' : b.outcome === 'b' ? '0–1' : b.outcome === 'draw' ? '½–½' : '–' }}</span>
            <small>{{ lineup(b) }}</small>
          </button>
        </template>
        <div class="moves">
          <strong>{{ en ? 'Moves' : 'Ходы' }}</strong>
          <div v-for="(_,i) in Math.ceil(focused.moves.length/2)" :key="i">
            <span>{{ i+1 }}.</span><span>{{ focused.moves[2*i] }}</span><span>{{ focused.moves[2*i+1] }}</span>
          </div>
        </div>
      </aside>
      <ClashBoardCard v-for="b in visible" :key="b.id" :board="b" :title="title(b)" :players="players"
        :uid="uid" :partner="partner?.userId" :elapsed="Math.max(0, now - stamp)" :active="active"
        :compact="narrow && pair && !overview && focused.id !== b.id"
        :focus-only="narrow && pair && (overview || focused.id !== b.id) && !b.outcome"
        :assist="assistPos?.board === b.id ? assist : undefined" :helper="helper?.id === b.id"
        :busy="busy" :replay="finished" @focus-board="focus(b.id)" @move="(from, to, promo) => move(b,from,to,promo)" />
    </div>
    <div class="clash-actions">
      <button v-if="narrow && bothPlaying" class="small ghost" @click="overview ? focus() : overview = true">
        {{ overview ? (en ? 'My board' : 'Моя доска') : (en ? 'Both boards' : 'Обе доски') }}
      </button>
      <button v-if="active && mine" class="small ghost" @click="resign">{{ en ? 'Resign' : 'Сдаться' }}</button>
    </div>
    <ChatWidget v-if="!finished" :messages="chat" :my-user-id="uid" :moves="focused.moves" @send="socket.emit('game:chat', gameId, $event)" />
  </div>
</template>

<style scoped>
.clash-game { display:grid; gap:12px; padding-bottom:36px; }
.clash-header,.summary,.clash-actions,.score { display:flex; align-items:center; gap:10px; }
.clash-header,.summary { padding:9px 14px; }
.clash-header a { display:inline-flex; color:var(--ink-2); }
.score { margin-left:auto; color:var(--ink-2); font-size:12px; }
.score b { color:var(--ink); font:700 19px var(--font-mono); }
.notice,.clash-actions,.summary { margin:0; text-align:center; font-size:13px; justify-content:center; flex-wrap:wrap; }
.notice.panel { padding:10px; }
.summary.lost strong { color:var(--bad); }
.notice strong,.summary strong { color:var(--ok); margin-right:6px; }
.arena { width:100%; display:grid; align-items:start; justify-content:center; grid-template-columns:minmax(210px,310px) minmax(0,min(680px,max(430px,100dvh - 300px))); gap:clamp(16px,3vw,48px); }
.arena.pair { grid-template-columns:repeat(2,minmax(0,min(570px,max(410px,100dvh - 310px)))); }
.arena.split { grid-template-columns:minmax(220px,370px) minmax(0,min(610px,max(440px,100dvh - 360px))); }
.arena.split :deep(.completed) { order:-1; }
.history { display:grid; padding:14px; gap:8px; align-self:center; min-width:0; }
.receipt { display:grid; grid-template-columns:1fr auto; text-align:left; height:auto; padding:8px; gap:4px; background:var(--surface-2); }
.receipt:disabled { opacity:1; cursor:default; }
.receipt small { grid-column:1/-1; text-overflow:ellipsis; overflow:hidden; font-weight:400; color:var(--ink-2); }
.receipt.chosen { border-color:var(--felt); }
.moves { overflow:auto; max-height:240px; padding:5px; }
.moves div { display:grid; grid-template-columns:35px 1fr 1fr; gap:4px; font:13px/1.8 var(--font-mono); }
@media(max-width:740px) {
  .clash-game { gap:8px; }
  .clash-header { gap:7px; padding:5px; font-size:13px; }
  .score { gap:5px; font-size:11px; }
  .score b { font-size:15px; }
  .arena,.arena.pair,.arena.split { grid-template-columns:minmax(0,500px); gap:8px; }
  .arena.overview { grid-template-columns:minmax(0,min(100%,max(210px,39dvh - 90px))); }
  .history { grid-template-columns:repeat(2,minmax(0,1fr)); padding:6px; gap:5px; }
  .history h3,.moves { display:none; }
  .receipt { font-size:12px; padding:5px; gap:2px; min-height:30px; }
  .notice { font-size:12px; }
}
@media(max-width:375px) { .clash-header .rules,.clash-header .badge { display:none; } }
</style>
