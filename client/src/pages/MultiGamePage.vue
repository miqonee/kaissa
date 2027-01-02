<script setup lang="ts">
import GuestReward from '../collection/GuestReward.vue';
import PrizeNotice from "../collection/PrizeNotice.vue";
import MyTableGameHost from '../components/MyTableGameHost.vue';
import RematchAction from '../components/RematchAction.vue';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type {
  ChatMessage,
  GameParticipantInfo,
  GameState,
  MultiColor,
  MultiMode,
  SeatStatus,
  PieceType,
} from 'shared';
import {
  getBotPersonality,
  getTopology,
  modeLabel,
  MultiChess,
  SEAT_COLORS,
  timeControlLabel,
} from 'shared';
import ClockDisplay from '../components/ClockDisplay.vue';
import SelectField from '../components/SelectField.vue';
import { useVisualClockTicker } from '../composables/useVisualClockTicker';
import { useInitialBoardScroll } from '../composables/useInitialBoardScroll';
import { applyEndUpdate } from '../game/sync';
import { participantName, ratingLabel, resultPlayerName } from '../utils/match';
import { getSocket, onSocketResync } from '../api/socket';
import { api } from '../api/rest';
import { useAuthStore } from '../stores/auth';
import { useI18n } from '../stores/i18n';
import { usePageSeo } from '../composables/useSeo';
import { trackPublicGameGoal } from '../utils/analytics';
import {
  playCaptureSound,
  playCheckSound,
  playGameEndSound,
  playMoveSound,
} from '../audio/sounds';
import AssistControls from '../components/AssistControls.vue';
import { useAssist } from '../composables/useAssist';
import MultiBoard from '../components/MultiBoard.vue';
import ChatWidget from '../components/ChatWidget.vue';
import GameViewers from '../components/GameViewers.vue';
import AppIcon from '../components/AppIcon.vue';
import BotHoverCard from '../components/BotHoverCard.vue';
import MatchCard from '../components/MatchCard.vue';
import GuestNotice from '../components/GuestNotice.vue';
import GameReplayModal from '../components/GameReplayModal.vue';

const props = withDefaults(
  defineProps<{
    initialState?: GameState | null;
  }>(),
  { initialState: null },
);

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const i18n = useI18n();
const socket = getSocket();

const gameId = Number(route.params.id);
const state = ref<GameState | null>(props.initialState ?? null);
const error = ref('');
const chat = ref<ChatMessage[]>([]);
const disconnected = ref<{ userId: number; username: string }[]>([]);
const showResult = ref(false);
const showReplay = ref(false);
const lastMove = ref<(string | null)[] | null>(null);
const chatWidgetRef = ref<InstanceType<typeof ChatWidget> | null>(null);
const boardRef = ref<InstanceType<typeof MultiBoard> | null>(null);
const topbarRef = ref<HTMLElement | null>(null);
const boardStageRef = ref<HTMLElement | null>(null);
const scrollToBoardTop = useInitialBoardScroll(() =>
  state.value?.mode === 'double' ? boardStageRef.value : topbarRef.value,
);

const myId = computed(() => auth.user?.id ?? 0);
const canViewArchive = computed(() => !!auth.user && !auth.user.isGuest);
const isParticipant = computed(
  () => state.value?.participants.some((p) => p.userId === myId.value) ?? false,
);
const myParticipant = computed(
  () => state.value?.participants.find((p) => p.userId === myId.value) ?? null,
);

const multiMode = computed<MultiMode>(() =>
  state.value?.mode === 'double' ? 'double' : state.value?.mode === 'three-player' ? 'three-player' : 'four-player',
);
const isDouble = computed(() => multiMode.value === 'double');
const assistPos = computed(() => {
  const st = state.value, me = myParticipant.value;
  if (!st || !me || me.isBot || st.status !== 'active' || st.savingResult) return;
  const partner = st.assist && st.mode === 'double'
    ? st.participants.find(p => p.team === me.team && p.userId !== me.userId) : undefined;
  return { uid: me.userId, partner: partner?.userId, board: 0, ply: st.moveNumber };
});
const assist = useAssist(gameId, () => assistPos.value, false);
const isDoubleSpectator = computed(() => isDouble.value && !isParticipant.value);
const topology = computed(() => getTopology(multiMode.value));

const spectatorSeat = ref(0);
const viewerSeat = computed<number>(() => {
  const p = myParticipant.value;
  if (!p) return Math.min(Math.max(spectatorSeat.value, 0), topology.value.seats - 1);
  return p.seat ?? p.boardIndex ?? 0;
});

const mySeatStatus = computed<SeatStatus>(() => {
  const seat = viewerSeat.value;
  return state.value?.multi?.snapshot.status?.[seat] ?? 'active';
});

const myTurn = computed<boolean>(() => {
  const st = state.value;
  if (!st || st.status !== 'active' || st.savingResult) return false;
  if (!isParticipant.value) return false;
  return st.multi?.snapshot.turn === viewerSeat.value && mySeatStatus.value === 'active';
});

const dests = computed<Record<string, string[]>>(() => {
  const st = state.value;
  if (!st || st.status !== 'active' || !myTurn.value) return {};
  if (st.multi?.legalMoves && Object.keys(st.multi.legalMoves).length > 0) {
    return st.multi.legalMoves;
  }
  try {
    const engine = st.multi
      ? MultiChess.fromSnapshot(st.multi.snapshot)
      : new MultiChess(multiMode.value);
    return engine.legalMovesRecord(viewerSeat.value);
  } catch {
    return {};
  }
});

const checkedKingSquares = computed<string[]>(() => {
  return state.value?.multi?.checkedKingSquares ?? [];
});

const movesSanHistory = computed<string[]>(() => {
  const log = state.value?.multi?.snapshot.moveLog ?? [];
  return log.map((item) => {
    const pieceChar = item.role === 'p' ? '' : item.role.toUpperCase();
    const sep = item.captured ? 'x' : '–';
    const promotion = item.promotionRole ? `=${item.promotionRole.toUpperCase()}` : '';
    const checkSuffix = item.checkedSeats?.length ? '+' : '';
    return `${pieceChar}${item.from}${sep}${item.to}${promotion}${checkSuffix}`;
  });
});

const recentSpectatorMoves = computed(() => {
  const log = state.value?.multi?.snapshot.moveLog ?? [];
  const labels = movesSanHistory.value;
  const start = Math.max(0, log.length - 12);
  return log.slice(start).map((entry, index) => {
    const color = SEAT_COLORS.double[entry.seat];
    return {
      ply: entry.ply,
      color,
      label: labels[start + index],
    };
  });
});

// ---------- Clocks ----------
const localRemainingMs = ref<number[]>([0, 0, 0, 0]);
const nowTs = ref(Date.now());
let lastTickAt = Date.now();

const firstMoveSec = computed(() => {
  if (!state.value || state.value.status !== 'active' || state.value.moveNumber > 0) return null;
  const elapsed = nowTs.value - (state.value.startedAt || nowTs.value);
  return Math.max(0, Math.ceil((30_000 - elapsed) / 1000));
});

function rebuildLocalClocks(): void {
  const mc = state.value?.multi;
  if (mc && Array.isArray(mc.clocksMs)) {
    localRemainingMs.value = [...mc.clocksMs];
  }
  lastTickAt = Date.now();
  nowTs.value = lastTickAt;
}

watch(() => state.value?.multi?.clocksMs, rebuildLocalClocks, { deep: true });

function tickClocks(): void {
  const now = Date.now();
  nowTs.value = now;
  const elapsed = now - lastTickAt;
  lastTickAt = now;
  const st = state.value;
  if (!st || st.status !== 'active') return;
  const activeSeat = st.multi?.clockActiveSeat ?? null;
  if (activeSeat === null || activeSeat === undefined) return;
  if (localRemainingMs.value[activeSeat] !== undefined) {
    localRemainingMs.value[activeSeat] = Math.max(0, localRemainingMs.value[activeSeat]! - elapsed);
  }
}

useVisualClockTicker(tickClocks);

// ---------- Seats & Corner Placement ----------
interface SeatCardView {
  seat: number;
  color: MultiColor;
  position: 'bottom' | 'left' | 'top' | 'right' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
  participant: GameParticipantInfo | null;
  score: number;
  status: SeatStatus;
  place: number | null;
  isTurn: boolean;
}

const seatCards = computed<SeatCardView[]>(() => {
  const st = state.value;
  if (!st) return [];
  const count = topology.value.seats;
  const colors = SEAT_COLORS[multiMode.value];
  const vSeat = viewerSeat.value;
  const cards: SeatCardView[] = [];
  for (let s = 0; s < count; s++) {
    const rel = (s - vSeat + count) % count;
    let position: SeatCardView['position'] = 'bottom';
    if (isDouble.value) {
      const normal = ['bottom-right', 'top-right', 'bottom-left', 'top-left'] as const;
      const rotated = ['top-left', 'bottom-left', 'top-right', 'bottom-right'] as const;
      position = (vSeat % 2 === 0 ? normal : rotated)[s];
    } else if (count === 4) {
      if (rel === 0) position = 'bottom';
      else if (rel === 1) position = 'left';
      else if (rel === 2) position = 'top';
      else position = 'right';
    } else {
      if (rel === 0) position = 'bottom';
      else if (rel === 1) position = 'top-left';
      else position = 'top-right';
    }
    const participant =
      st.participants.find((p) => (p.seat ?? p.boardIndex) === s) ?? null;
    const color = colors[s] ?? 'red';
    const score = st.multi?.snapshot.scores?.[s] ?? participant?.score ?? 0;
    const status = (st.multi?.snapshot.status?.[s] ?? participant?.outcome ?? 'active') as SeatStatus;
    const place = participant?.place ?? null;
    const isTurn = st.status === 'active' && st.multi?.snapshot.turn === s && status === 'active';
    cards.push({
      seat: s,
      color,
      position,
      participant,
      score,
      status,
      place,
      isTurn,
    });
  }
  return cards;
});

function colorName(c: MultiColor): string {
  const en = i18n.locale === 'en';
  switch (c) {
    case 'red':
      return en ? 'Red' : 'Красные';
    case 'blue':
      return en ? 'Blue' : 'Синие';
    case 'yellow':
      return en ? 'Yellow' : 'Жёлтые';
    case 'green':
      return en ? 'Green' : 'Зелёные';
  }
}

function statusLabel(st: SeatStatus, isTurn: boolean): string {
  const en = i18n.locale === 'en';
  if (st === 'active') return isTurn ? (en ? 'Turn' : 'Ходит') : '';
  if (st === 'checkmated') return en ? 'Checkmated' : 'Мат';
  if (st === 'stalemated') return en ? 'Stalemated' : 'Пат';
  if (st === 'resigned') return en ? 'Resigned' : 'Сдался';
  if (st === 'timeout') return en ? 'Time out' : 'Время';
  return st;
}

function displayName(p: GameParticipantInfo | null): string {
  if (!p) return '—';
  if (!p.isBot) return participantName(p, i18n.locale === 'en');
  const perso = getBotPersonality(p.username);
  const badge = (i18n.locale === 'en' && perso?.badgeEn) || perso?.badge;
  const botWord = i18n.locale === 'en' ? 'Bot' : 'Бот';
  return badge ? `${botWord} · ${badge}` : botWord;
}

// ---------- Actions ----------
function onBoardMove(payload: { from: string; to: string; promotion?: PieceType }): void {
  if (!socket.connected) {
    error.value =
      i18n.locale === 'en'
        ? 'Connection lost. Wait for reconnection.'
        : 'Связь потеряна. Дождитесь подключения.';
    boardRef.value?.resetView();
    return;
  }
  socket
    .timeout(8000)
    .emit(
      'game:multi-move',
      { gameId, from: payload.from, to: payload.to, promotion: payload.promotion },
      (timeout, ack) => {
        if (timeout || !ack) {
          error.value =
            i18n.locale === 'en'
              ? 'Move confirmation missing. Synchronizing…'
              : 'Нет подтверждения хода. Восстанавливаем позицию…';
          boardRef.value?.resetView();
          socket.emit('game:watch', gameId);
          return;
        }
        if (!ack.ok) {
          error.value = ack.error ?? '';
          setTimeout(() => (error.value = ''), 2500);
          boardRef.value?.resetView();
          socket.emit('game:watch', gameId);
        }
      },
    );
}

const resignPending = ref(false);
let resignTimer: ReturnType<typeof setTimeout> | undefined;
function onSeatActionsToggle(event: Event): void {
  // Opening must not reset a confirmation clicked before the async toggle event.
  if (!(event.currentTarget as HTMLDetailsElement).open) {
    clearTimeout(resignTimer);
    resignPending.value = false;
  }
}
function resign(): void {
  if (!isParticipant.value || state.value?.status !== 'active' || mySeatStatus.value !== 'active') return;
  if (!resignPending.value) {
    resignPending.value = true;
    resignTimer = setTimeout(() => {
      resignPending.value = false;
    }, 3000);
    return;
  }
  clearTimeout(resignTimer);
  resignPending.value = false;
  socket.emit('game:resign', gameId);
}

function sendChat(text: string): void {
  const t = text.trim();
  if (!t) return;
  socket.emit('game:chat', gameId, t);
}

function resultHeadline(): string {
  const st = state.value;
  if (!st || st.status === 'active') return '';
  const en = i18n.locale === 'en';
  if (st.status === 'abandoned' || st.reason === 'abandoned') {
    return en ? 'Game abandoned' : 'Партия отменена';
  }
  if (isDouble.value) {
    if (st.result === '1/2-1/2') return en ? 'Draw' : 'Ничья';
    const winner = st.result === '1-0' ? 1 : st.result === '0-1' ? 2 : null;
    const names = st.participants.filter(p => p.team === winner).map(p => resultPlayerName(p, st.participants, en)).join(' + ');
    return winner ? (en ? `Team victory: ${names}` : `Победа команды: ${names}`) : (en ? 'Game finished' : 'Партия завершена');
  }
  const winner = st.participants.find((p) => p.place === 1);
  if (winner) {
    const pts = winner.score ?? 0;
    const name = resultPlayerName(winner, st.participants, en);
    return en
      ? `Winner: ${name} (${pts} pts)`
      : `Победитель: ${name} (${pts} очк.)`;
  }
  return en ? 'Game finished' : 'Партия завершена';
}

// ---------- SEO ----------
const pageTitle = computed(() => {
  const id = route.params.id;
  const en = i18n.locale === 'en';
  if (!state.value) return `${en ? 'Match' : 'Партия'} #${id} | ${i18n.t.nav.brand}`;
  const mode = modeLabel(state.value.mode, i18n.locale);
  const names = state.value.participants.map((p) => participantName(p, en)).filter(Boolean).join(' vs ');
  if (names) {
    return `${en ? 'Match' : 'Партия'} #${id} (${mode}): ${names} | ${i18n.t.nav.brand}`;
  }
  return `${en ? 'Match' : 'Партия'} #${id} (${mode}) | ${i18n.t.nav.brand}`;
});

const pageOgDescription = computed(() => {
  const id = route.params.id;
  const en = i18n.locale === 'en';
  if (!state.value) {
    return en ? `Online match #${id} view on Kaissa chess club.` : `Онлайн-просмотр партии #${id} на платформе Каисса.`;
  }
  const mode = modeLabel(state.value.mode, i18n.locale);
  const tc = timeControlLabel(state.value.timeControl);
  const names = state.value.participants.map((p) => participantName(p, en)).filter(Boolean).join(' vs ');
  const statusText =
    state.value.status === 'active'
      ? (en ? 'Free-For-All game in progress' : 'Партия в игре (каждый за себя)')
      : resultHeadline() || (en ? 'Game finished' : 'Партия завершена');
  return en
    ? `Match #${id} [${mode}, ${tc}]: ${names}. ${statusText}. Watch online on Kaissa.`
    : `Партия #${id} [${mode}, ${tc}]: ${names}. ${statusText}. Смотрите онлайн на платформе Каисса.`;
});

usePageSeo({
  title: pageTitle,
  description: pageOgDescription,
  ogTitle: pageTitle,
  ogDescription: pageOgDescription,
  canonical: computed(() => `/game/${route.params.id}`),
  twitterCard: 'summary_large_image',
});

// ---------- Socket Lifecycle ----------
let offResync: (() => void) | null = null;
let watchRetryTimer: number | undefined;
let prevMoveNumber = -1;

function hydrateFromState(st: GameState): void {
  const isNewMove = prevMoveNumber >= 0 && st.moveNumber > prevMoveNumber;
  prevMoveNumber = st.moveNumber;
  state.value = st;
  error.value = '';
  if (st.chat && Array.isArray(st.chat) && chat.value.length === 0) {
    chat.value = [...st.chat];
  }
  const lm = st.multi?.snapshot.lastMove;
  if (lm) {
    lastMove.value = [lm.from, lm.to];
    if (isNewMove) {
      const lastLog = st.multi?.snapshot.moveLog.at(-1);
      if (lastLog?.seat === viewerSeat.value) {
        trackPublicGameGoal('game_first_move', gameId, st.analyticsPublic);
      }
      if (lastLog?.checkedSeats?.length) {
        playCheckSound();
      } else if (lastLog?.captured) {
        playCaptureSound();
      } else {
        playMoveSound();
      }
    }
  }
  if (st.status !== 'active') showResult.value = true;
  rebuildLocalClocks();
  scrollToBoardTop();
}

function requestWatch(retries = 3): void {
  socket.emit('game:watch', gameId);
  if (retries > 0 && !state.value) {
    clearTimeout(watchRetryTimer);
    watchRetryTimer = window.setTimeout(() => {
      if (!state.value) requestWatch(retries - 1);
    }, 700);
  }
}

onMounted(() => {
  if (props.initialState) {
    hydrateFromState(props.initialState);
  }

  socket.on('game:unavailable', (payload) => {
    if (payload.gameId === gameId) {
      clearTimeout(watchRetryTimer);
      error.value = i18n.locale === 'en' ? 'Game not found' : payload.error;
    }
  });

  socket.on('game:state', (st) => {
    if (st.gameId !== gameId) return;
    clearTimeout(watchRetryTimer);
    hydrateFromState(st);
  });

  socket.on('game:end', (payload) => {
    if (payload.gameId !== gameId) return;
    if (isParticipant.value) {
      trackPublicGameGoal('game_finished', gameId, state.value?.analyticsPublic);
    }
    if (state.value) {
      applyEndUpdate(state.value, payload);
      rebuildLocalClocks();
      void auth.check();
      showResult.value = true;
    }
    const myPlace = payload.participants.find((p) => p.userId === myId.value)?.place;
    playGameEndSound(myPlace === 1);
  });

  socket.on('game:chat', (msg) => {
    if (msg.gameId !== gameId) return;
    chat.value.push(msg);
  });

  socket.on('game:players-left', (payload) => {
    if (payload.gameId !== gameId) return;
    disconnected.value = payload.left;
  });

  if (!state.value) {
    api
      .get<{ state: GameState }>(`/api/games/${gameId}/state`)
      .then((res) => {
        if (res.state && !state.value) hydrateFromState(res.state);
      })
      .catch(() => {});
  }

  requestWatch(3);
  offResync = onSocketResync(() => requestWatch(2));
  lastTickAt = Date.now();
});

onBeforeUnmount(() => {
  clearTimeout(resignTimer);
  clearTimeout(watchRetryTimer);
  socket.emit('game:leave', gameId);
  offResync?.();
  offResync = null;
  socket.off('game:unavailable');
  socket.off('game:state');
  socket.off('game:end');
  socket.off('game:chat');
  socket.off('game:players-left');
});
</script>

<template>
  <div v-if="state" class="multi-game-page" :class="[state.mode, { 'double-game': isDouble, 'double-spectator': isDoubleSpectator }]">
    <!-- Compact 1-line Header Bar -->
    <header ref="topbarRef" class="multi-topbar panel">
      <div class="topbar-left">
        <router-link to="/" class="back-link">
          <AppIcon name="arrow-left" :size="14" />
          <span>{{ i18n.locale === 'en' ? 'Tables' : 'Столы' }}</span>
        </router-link>
        <strong class="mode-title">{{ modeLabel(state.mode, i18n.locale) }}</strong>
        <span class="badge mono">{{ timeControlLabel(state.timeControl) }}</span>
        <span class="badge">{{ ratingLabel(state, i18n.locale) }}</span>
        <span v-if="state.status === 'active'" class="badge on">
          {{ i18n.locale === 'en' ? 'Live' : 'В игре' }}
        </span>
        <span v-else class="badge">{{ i18n.locale === 'en' ? 'Finished' : 'Завершена' }}</span>
        <span v-if="!isParticipant" class="badge dim">
          {{ i18n.locale === 'en' ? 'Spectating' : 'Зритель' }}
        </span>
        <span
          v-if="state.status === 'active' && firstMoveSec !== null"
          class="badge first-move-chip"
          :class="{ urgent: firstMoveSec <= 10 }"
        >
          <AppIcon name="clock" :size="13" /> {{ i18n.locale === 'en' ? `First move: ${firstMoveSec}s` : `Первый ход: ${firstMoveSec} с` }}
        </span>
      </div>

      <div class="topbar-right">
        <MyTableGameHost />
        <label v-if="!isParticipant" class="spectator-view">
          <span>{{ i18n.locale === 'en' ? 'View from' : 'Вид со стороны' }}</span>
          <SelectField class="spectator-seat">
            <select v-model.number="spectatorSeat">
              <option v-for="card in seatCards" :key="card.seat" :value="card.seat">
                {{ colorName(card.color) }}{{ card.participant ? ` · ${displayName(card.participant)}` : '' }}
              </option>
            </select>
          </SelectField>
        </label>
        <router-link v-if="isDouble" class="landscape-rules button small ghost" to="/rules/double" target="_blank" :aria-label="i18n.locale === 'en' ? 'Double Chess rules' : 'Правила Двойных шахмат'"><AppIcon name="book-open" :size="17" /></router-link>
        <button v-if="isDouble" type="button" class="landscape-chat small" :aria-label="i18n.locale === 'en' ? 'Open chat' : 'Открыть чат'" @click="chatWidgetRef?.toggleOpen()"><AppIcon name="message-square" :size="17" /></button>
        <span v-if="error" class="inline-error">{{ error }}</span>
        <button
          v-if="canViewArchive && state.status !== 'active'"
          class="small"
          @click="showReplay = true"
        >
          <AppIcon name="play" :size="13" />
          {{ i18n.locale === 'en' ? 'Replay' : 'Реплей' }}
        </button>
        <button
          v-if="state.status !== 'active'"
          class="small ghost"
          @click="showResult = true"
        >
          {{ i18n.locale === 'en' ? 'Standings' : 'Итоги' }}
        </button>
        <button
          v-if="!isDouble && isParticipant && state.status === 'active' && mySeatStatus === 'active'"
          class="danger small"
          @click="resign"
        >
          {{
            resignPending
              ? i18n.locale === 'en'
                ? 'Confirm resign?'
                : 'Подтвердить сдачу?'
              : i18n.t.game.resignBtn
          }}
        </button>
        <button
          v-if="!isDouble && resignPending && state.status === 'active'"
          class="small ghost"
          @click="resignPending = false"
        >
          {{ i18n.locale === 'en' ? 'Cancel' : 'Отмена' }}
        </button>
      </div>
    </header>


    <aside v-if="isDouble" class="double-turn-guide">
      <span class="double-turn-desktop">{{ i18n.locale === 'en' ? 'Yellow → Green → Red → Blue · Yellow + Red vs Green + Blue' : 'Жёлтые → Зелёные → Красные → Синие · Жёлтые + Красные против Зелёных + Синих' }}</span>
      <details class="double-turn-mobile"><summary>{{ i18n.locale === 'en' ? 'Teams and turn order' : 'Команды и очередь ходов' }}</summary><p>{{ i18n.locale === 'en' ? 'Yellow → Green → Red → Blue. Yellow + Red vs Green + Blue.' : 'Жёлтые → Зелёные → Красные → Синие. Жёлтые + Красные против Зелёных + Синих.' }}</p></details>
      <router-link to="/rules/double">{{ i18n.locale === 'en' ? 'Rules' : 'Правила' }}</router-link>
    </aside>
    <!-- Full-Viewport Board Arena -->
    <main class="multi-arena">
      <div ref="boardStageRef" class="board-stage" :class="state.mode">
        <!-- Player Cards Positioned in Board Cutouts / Corners -->
        <div
          v-for="card in seatCards"
          :key="card.seat"
          class="seat-card panel"
          :aria-current="card.isTurn ? 'step' : undefined"
          :class="[
            `pos-${card.position}`,
            `color-${card.color}`,
            `status-${card.status}`,
            { 'active-turn': card.isTurn, eliminated: card.status !== 'active' },
          ]"
        >
          <div class="seat-card-top">
            <span class="seat-swatch" :class="`swatch-${card.color}`"></span>
            <span class="seat-color-label">{{ colorName(card.color) }}</span>
            <span v-if="isDouble" class="team-label">{{ i18n.locale === 'en' ? 'Team' : 'Команда' }} {{ card.participant?.team }}</span>
            <details
              v-if="isDouble && card.participant?.userId === myId && isParticipant && state.status === 'active' && mySeatStatus === 'active'"
              class="seat-actions"
              @toggle="onSeatActionsToggle"
              @keydown.esc.prevent="($event.currentTarget as HTMLDetailsElement).open = false"
            >
              <summary :aria-label="i18n.locale === 'en' ? 'Your game actions' : 'Действия в партии'">⋯</summary>
              <div class="seat-actions-menu">
                <button type="button" class="danger small" @click="resign">
                  {{ resignPending ? (i18n.locale === 'en' ? 'Confirm resign?' : 'Подтвердить сдачу?') : i18n.t.game.resignBtn }}
                </button>
                <button v-if="resignPending" type="button" class="small ghost" @click="resignPending = false">
                  {{ i18n.locale === 'en' ? 'Cancel' : 'Отмена' }}
                </button>
              </div>
            </details>
            <span v-if="!isDouble && card.place" class="place-pill mono">#{{ card.place }}</span>
            <span v-if="!isDouble" class="score-pill mono" :title="i18n.locale === 'en' ? 'Points' : 'Очки'">
              {{ card.score }} {{ i18n.locale === 'en' ? 'pts' : 'очк.' }}
            </span>
          </div>

          <div class="seat-card-mid">
            <template v-if="card.participant">
              <BotHoverCard
                v-if="card.participant.isBot"
                :username="card.participant.username"
                :rating="card.participant.ratingBefore"
              >
                <span class="seat-username bot">{{ displayName(card.participant) }}</span>
              </BotHoverCard>
              <span v-else class="seat-username" :title="displayName(card.participant)">{{ displayName(card.participant) }}</span>
              <span v-if="!card.participant.isGuest" class="seat-rating mono dim">
                ({{ card.participant.ratingBefore }})
              </span>
              <span v-if="card.participant.userId === myId" class="you-tag">
                {{ i18n.locale === 'en' ? 'You' : 'Вы' }}
              </span>
            </template>
          </div>

          <div class="seat-card-bottom">
            <ClockDisplay
              tag="div"
              class="seat-clock mono"
              :class="{ running: card.isTurn }"
              :warn-low="card.status === 'active'"
              :read="() => localRemainingMs[card.seat] ?? state?.multi?.clocksMs?.[card.seat] ?? 0"
            />
            <span
              v-if="statusLabel(card.status, card.isTurn)"
              class="seat-status-tag"
              :class="{ turn: card.isTurn }"
            >
              {{ statusLabel(card.status, card.isTurn) }}
            </span>
          </div>
        </div>

        <!-- SVG MultiBoard -->
        <MultiBoard :locale="i18n.locale"
          ref="boardRef"
          :mode="multiMode"
          :snapshot="state.multi?.snapshot ?? null"
          :fen="state.fens[0] ?? null"
          :viewer-seat="viewerSeat"
          :my-turn="myTurn"
          :dests="dests"
          :last-move="lastMove"
          :checked-king-squares="checkedKingSquares"
          :assist="assistPos ? assist : undefined"
          @move="onBoardMove"
        />
      </div>
    </main>

    <section v-if="isDoubleSpectator" class="panel spectator-moves" aria-labelledby="spectator-moves-title">
      <header class="spectator-moves-head">
        <h2 id="spectator-moves-title">{{ i18n.locale === 'en' ? 'Recent moves' : 'Последние ходы' }}</h2>
        <span class="dim mono">{{ i18n.locale === 'en' ? 'Played' : 'Сыграно' }}: {{ state.moveNumber }}</span>
      </header>
      <ol v-if="recentSpectatorMoves.length" class="spectator-move-list">
        <li v-for="move in recentSpectatorMoves" :key="move.ply">
          <span class="dim mono">{{ move.ply }}.</span>
          <span v-if="move.color" class="spectator-move-dot" :class="move.color" role="img" :aria-label="colorName(move.color)" :title="colorName(move.color)" />
          <span class="mono">{{ move.label }}</span>
        </li>
      </ol>
      <p v-else class="dim">{{ i18n.locale === 'en' ? 'No moves yet.' : 'Ходов пока нет.' }}</p>
    </section>

    <div class="game-tools">
      <GameViewers v-if="state.status === 'active'" :game-id="gameId" :inline="isDouble" />
      <AssistControls v-if="assistPos" :assist="assist" />
      <ChatWidget
        ref="chatWidgetRef"
        :messages="chat"
        :moves="movesSanHistory"
        :show-moves="!isDoubleSpectator"
        :total-moves="state.moveNumber"
        :my-user-id="myId"
        @send="sendChat"
      />
    </div>

    <!-- End-of-game Standings Modal -->
    <div
      v-if="showResult && state.status !== 'active'"
      class="modal-backdrop"
      @click.self="showResult = false"
    >
      <div class="modal result-modal">
        <div class="modal-head">
          <h2>{{ i18n.locale === 'en' ? 'Standings' : 'Итоги партии' }}</h2>
          <button class="modal-close" aria-label="Close" @click="showResult = false">
            <AppIcon name="close" :size="18" />
          </button>
        </div>
        <div class="modal-body">
          <div class="headline-box">
            <h3>{{ resultHeadline() }}</h3>
          </div>
          <PrizeNotice v-if="isParticipant && state.status === 'finished' && !auth.user?.isGuest"
            place="result" :game-id="state.gameId" :analytics-public="state.analyticsPublic" />
          <MatchCard
            :game="{
              ...state,
              id: state.gameId,
              startedAt: new Date(state.startedAt).toISOString(),
              endedAt: null,
            }"
            :viewer-id="auth.user?.id"
            compact
          />
          <GuestReward v-if="auth.user?.isGuest && isParticipant && state.status === 'finished'" place="result"
            :game-id="gameId" :save-guest-rating="myParticipant?.guestRatingAfter != null">
            <GuestNotice compact :save-guest-rating="myParticipant?.guestRatingAfter != null" />
          </GuestReward>
        </div>
        <div class="modal-foot">
          <RematchAction v-if="isParticipant && !state?.participants.some(p => p.isArchived)" :game-id="gameId" />
          <button v-if="canViewArchive" @click="showResult = false; showReplay = true">
            <AppIcon name="play" :size="14" />
            {{ i18n.locale === 'en' ? 'Replay' : 'Смотреть повтор' }}
          </button>
          <router-link to="/" class="button ghost">
            {{ i18n.locale === 'en' ? 'To Lobby' : 'К столам' }}
          </router-link>
        </div>
      </div>
    </div>

    <GameReplayModal v-if="showReplay" :game-id="gameId" @close="showReplay = false" />
  </div>
</template>

<style scoped>
.multi-game-page {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-height: calc(100dvh - 68px);
  padding: 4px 8px 12px;
}

.multi-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 6px 12px;
  flex-wrap: wrap;
}

.topbar-left,
.topbar-right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.back-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 13px;
  text-decoration: none;
}

.mode-title {
  font-size: 15px;
}

.inline-error {
  color: #f87171;
  font-size: 13px;
}

.multi-arena {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 0;
}

.board-stage {
  position: relative;
  width: min(100vw - 280px, calc(100dvh - 86px));
  height: min(100vw - 280px, calc(100dvh - 86px));
  max-width: 880px;
  max-height: 880px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.seat-card {
  position: absolute;
  z-index: 5;
  width: 184px;
  padding: 7px 10px;
  border-radius: var(--r-m);
  display: flex;
  flex-direction: column;
  gap: 4px;
  background: rgba(20, 24, 31, 0.94);
  border: 1px solid rgba(255, 255, 255, 0.12);
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.35);
  transition: border-color 0.15s ease, opacity 0.15s ease;
}

.seat-card.active-turn {
  border-color: #fbbf24;
  box-shadow: 0 0 0 2px rgba(251, 191, 36, 0.35), 0 8px 20px rgba(0, 0, 0, 0.45);
}

.seat-card.eliminated {
  opacity: 0.58;
  filter: grayscale(0.5);
}

/* 4-player cross board cutout corners — shifted further horizontally away from the board */
.board-stage.four-player .seat-card.pos-bottom {
  right: -76px;
  bottom: 2%;
}
.board-stage.four-player .seat-card.pos-left {
  left: -76px;
  bottom: 2%;
}
.board-stage.four-player .seat-card.pos-top {
  left: -76px;
  top: 2%;
}
.board-stage.four-player .seat-card.pos-right {
  right: -76px;
  top: 2%;
}

/* 3-player hexagonal board corners — shifted further horizontally away from the board */
.board-stage.three-player .seat-card.pos-bottom {
  right: -88px;
  bottom: 2%;
}
.board-stage.three-player .seat-card.pos-top-left {
  left: -88px;
  top: 2%;
}
.board-stage.three-player .seat-card.pos-top-right {
  right: -88px;
  top: 2%;
}

.seat-card-top,
.seat-card-mid,
.seat-card-bottom {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.seat-card-bottom {
  justify-content: space-between;
}

.seat-swatch {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  flex: none;
}
.swatch-red {
  background: #dc2626;
}
.swatch-blue {
  background: #2563eb;
}
.swatch-yellow {
  background: #eab308;
}
.swatch-green {
  background: #16a34a;
}

.seat-color-label {
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.03em;
}

.place-pill {
  font-size: 11px;
  font-weight: 700;
  padding: 1px 5px;
  border-radius: var(--r-xs);
  background: rgba(251, 191, 36, 0.2);
  color: #fbbf24;
}

.score-pill {
  margin-left: auto;
  font-size: 12px;
  font-weight: 700;
  color: #f8fafc;
}

.seat-username {
  font-size: 13px;
  font-weight: 600;
  max-width: 115px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.seat-rating {
  font-size: 11px;
}

.you-tag {
  font-size: 10px;
  padding: 1px 5px;
  border-radius: var(--r-xs);
  background: rgba(59, 130, 246, 0.22);
  color: #93c5fd;
}

.seat-clock {
  font-size: 15px;
  font-weight: 700;
}

.seat-clock.running {
  color: #fbbf24;
}

.seat-clock.low {
  color: #ef4444;
}

.seat-status-tag {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: var(--r-xs);
  background: rgba(255, 255, 255, 0.08);
}

.seat-status-tag.turn {
  background: rgba(251, 191, 36, 0.22);
  color: #fde68a;
  font-weight: 700;
}


/* Leave the bottom rank and the drawing controls inside the viewport. */
@media (min-width: 769px) {
  .multi-game-page:not(.double-game):has(.arrow-controls) .board-stage {
    width: min(100vw - 280px, max(480px, 100dvh - 190px));
    height: auto;
    aspect-ratio: 1;
  }
}
@media (max-width: 768px) {
  .board-stage {
    flex-direction: column;
    width: 100%;
    height: auto;
    gap: 8px;
  }

  .seat-card {
    position: static;
    width: 100%;
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
  }
}
</style>

<style scoped>
.double-turn-guide { display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: 8px; padding: 8px 12px; color: var(--ink-2); font-size: 12px; }
.double-game .multi-arena { flex: none; align-items: flex-start; }
.board-stage.double { width: 100%; max-width: 1500px; height: auto; max-height: none; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 16px; }
.board-stage.double > .multi-board-wrap { grid-column: 1 / -1; grid-row: 2; min-width: 0; }
.board-stage.double .seat-card { position: static; width: auto; min-width: 0; flex-direction: column; align-items: stretch; justify-content: flex-start; padding: 10px 14px; background: var(--surface); color: var(--ink); border-color: var(--line); box-shadow: none; }
.board-stage.double .seat-card.active-turn { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
.board-stage.double .pos-top-left { grid-column: 1; grid-row: 1; }
.board-stage.double .pos-top-right { grid-column: 2; grid-row: 1; }
.board-stage.double .pos-bottom-left { grid-column: 1; grid-row: 3; }
.board-stage.double .pos-bottom-right { grid-column: 2; grid-row: 3; }
.board-stage.double .seat-card { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 10px; }
.double .seat-card-top { grid-column: 1 / -1; flex-wrap: nowrap; min-width: 0; }
.double .seat-card-mid { grid-column: 1; grid-row: 2; min-width: 0; flex-wrap: nowrap; }
.double .seat-card-mid :deep(.bot-hover-trigger) { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.double .seat-card-bottom { grid-column: 2; grid-row: 2; flex-wrap: nowrap; }
.double .seat-username { max-width: 100%; min-width: 0; }
.double .seat-rating, .double .you-tag { flex-shrink: 0; }
.double .seat-clock { font-size: 24px; line-height: 1.15; white-space: nowrap; font-variant-numeric: tabular-nums; }
.double .seat-status-tag { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.spectator-view { display: flex; gap: 6px; align-items: center; font-size: 12px; min-width: 0; }
.spectator-seat { max-width: 200px; }
/* .panel clips overflow globally. The menu must escape its player card. */
.board-stage.double .seat-card { overflow: visible; }
.board-stage.double .seat-card:has(.seat-actions[open]) { z-index: 30; }
.seat-actions { position: static; flex: none; }
.seat-actions summary { cursor: pointer; list-style: none; min-width: 32px; min-height: 28px; display: grid; place-items: center; border-radius: var(--r-s); font-size: 20px; line-height: 1; }
.seat-actions summary::-webkit-details-marker { display: none; }
.seat-actions summary:hover, .seat-actions summary:focus-visible { background: var(--surface-2); outline: 2px solid var(--accent); }
.seat-actions-menu { position: absolute; right: 4px; top: 100%; width: max-content; max-width: calc(100% - 8px); box-sizing: border-box; z-index: 20; display: flex; flex-direction: column; gap: 6px; padding: 8px; background: var(--surface); border: 1px solid var(--line); border-radius: var(--r-s); box-shadow: 0 4px 16px #0003; white-space: normal; }
/* A player's own team sits below the board: open towards the board, not
   outside the viewport (also important in the clipped landscape shell). */
.double .pos-bottom-left .seat-actions-menu,
.double .pos-bottom-right .seat-actions-menu { top: auto; bottom: calc(100% + 4px); }
.seat-actions-menu button { min-height: 40px; }

.double .seat-clock { color: var(--ink); }
.team-label { margin-left: auto; font-size: 11px; color: var(--ink-2); }
@media (max-width: 640px) { .double-turn-guide { font-size: 11px; } .board-stage.double { gap: 8px; } .board-stage.double .seat-card { padding: 8px; } }
.double-spectator .spectator-view select { min-height: 34px; padding-block: 5px; padding-inline-start: 9px; }
.double-spectator .spectator-view select:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.spectator-moves { width: 100%; max-width: 1500px; margin-inline: auto; padding: 12px 14px; }
.spectator-moves-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; flex-wrap: wrap; margin-bottom: 8px; font-size: 12px; }
.spectator-moves h2 { margin: 0; font-size: 15px; }
.spectator-moves p { margin: 0; font-size: 13px; }
.spectator-move-list { display: flex; flex-wrap: wrap; gap: 6px; list-style: none; margin: 0; padding: 0; }
.spectator-move-list li { display: inline-flex; align-items: center; gap: 6px; padding: 4px 8px; border: 1px solid var(--line); border-radius: var(--r-s); background: var(--surface-inset); font-size: 13px; white-space: nowrap; }
.spectator-move-dot { width: 8px; height: 8px; flex: none; border-radius: 50%; }
.spectator-move-dot.yellow { background: #eab308; }
.spectator-move-dot.green { background: #16a34a; }
.spectator-move-dot.red { background: #dc2626; }
.spectator-move-dot.blue { background: #2563eb; }
</style>

<style scoped>
.game-tools { display: contents; }
.game-tools > .arrow-controls { align-self:center; justify-self:center; width:fit-content; max-width:100%; }
.game-tools > .arrow-controls.mobile { width:min(100%,420px); }
@media (max-width:768px) {
  .multi-game-page:not(.double-game) .game-tools:has(.arrow-controls) {
    display:flex; flex-direction:column; gap:6px;
  }
  .multi-game-page:not(.double-game) .game-tools:has(.arrow-controls) :deep(.chat-widget-root) {
    position:static; align-self:flex-end;
  }
}
.double-game .game-tools > .arrow-controls { min-width:min(100%,280px); }
.double-game .game-tools { display: grid; align-items: center; grid-template-columns: 1fr auto 1fr; gap: 6px; flex: none; }
.double-game .game-tools :deep(.arrow-controls) { grid-column: 2; }
.double-game .game-tools :deep(.chat-widget-root) { grid-column: 3; justify-self: end; position: static; }
.double-game .game-tools :deep(.chat-fab) { padding: 6px 12px; box-shadow: none; }
.double-turn-mobile, .landscape-chat, .landscape-rules { display: none; }
@media (max-width: 760px) and (orientation: portrait) {
  .multi-game-page.double-game { min-height:0; padding:0; gap:6px; }
  .double-game .multi-topbar { padding:5px 8px; }
  .double-game .topbar-left { gap:5px; }
  .double-game .topbar-left > .badge.on { display:none; }
  .double-game .game-tools :deep(.arrow-controls) { grid-column: 1 / -1; grid-row: 1; }
  .double-game .game-tools :deep(.viewers) { grid-column: 1; }
  .double-game .game-tools :deep(.chat-fab) { min-height: 34px; }
}
@media (max-width: 640px) {
  .double-turn-desktop { display: none; }
  .double-turn-mobile { display: block; }
  .double-turn-mobile summary { cursor: pointer; }
  .double-turn-mobile p { margin: 8px 0 0; max-width: 250px; line-height: 1.5; }
  .double-turn-guide { padding: 5px 8px; }
  .board-stage.double .seat-card { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) auto; grid-template-rows: auto auto; gap: 5px; padding: 7px; }
  .double .seat-card-top { grid-column: 1 / -1; flex-wrap: nowrap; }
  .double .seat-color-label, .double .team-label { font-size: 9px; }
  .double .seat-card-mid { grid-column: 1; grid-row: 2; min-width: 0; flex-wrap: nowrap; gap: 3px; }
  .double .seat-card-mid :deep(.bot-hover-trigger) { min-width: 0; }
  .double .seat-username { font-size: 11px; min-width: 0; flex: 1; }
  .double .seat-rating { display: none; }
  .double .you-tag { flex: none; font-size: 8px; }
  .double .seat-card-bottom { grid-column: 2; grid-row: 2; }
  .double .seat-clock { font-size: 19px; }
  .double .seat-status-tag { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
}
@media (orientation: landscape) and (max-height: 600px) and (max-width: 1100px) {
  .multi-game-page.double-game { min-height: 0; height: 100%; padding: 0; gap: 4px; }
  .double-game .multi-topbar { flex: none; padding: 3px 8px; min-height: 34px; gap: 6px; }
  .double-game .topbar-left, .double-game .topbar-right { min-width: 0; gap: 6px; }
  .double-game .topbar-left > .badge { display: none; }
  .double-game .topbar-left > .first-move-chip { display: inline-flex; }
  .double-game .mode-title { font-size: 12px; }
  .double-game .topbar-right button { min-height: 28px; height: 28px; }
  .landscape-chat, .landscape-rules { display: inline-flex; }
  .double-turn-guide { display: none; }
  .double-game .multi-arena { flex: 1; min-height: 0; align-items: stretch; }
  /* The board must fit between the clocks even when the phone was
     rotated from a zoomed portrait position. SVG keeps its 16×8 ratio. */
  .board-stage.double {
    --rail: clamp(86px,14vw,146px);
    grid-template-columns: var(--rail) minmax(0,1fr) var(--rail);
    grid-template-rows: repeat(2,minmax(0,1fr));
    gap: 4px 8px;
  }
  .board-stage.double > .multi-board-wrap.double {
    grid-area: 1 / 2 / -1 / 3;
    height: 100%; min-height: 0; overflow: hidden;
  }
  .board-stage.double > .multi-board-wrap.double :deep(.multi-board-svg) {
    height: 100%; width: 100%; min-width: 0; aspect-ratio: auto; touch-action: none;
  }
  .board-stage.double :deep(.double-view-controls) { display: none; }
  .board-stage.double .pos-top-right, .board-stage.double .pos-bottom-right { grid-column: 3; }
  .board-stage.double .pos-bottom-left, .board-stage.double .pos-bottom-right { grid-row: 2; }
  .board-stage.double .seat-card { grid-template-columns: minmax(0,1fr); grid-template-rows: auto auto auto; padding: 5px 7px; gap: 3px; align-self: center; }
  .double .seat-card-top,.double .seat-card-mid,.double .seat-card-bottom { grid-column: 1; grid-row: auto; gap: 4px; }
  .double .seat-color-label { font-size: 10px; }
  .double .seat-clock { font-size: 20px; }
  .double .seat-username { font-size: 12px; }
  .double .team-label,.double .seat-rating { display: none; }
  .double .seat-actions { margin-left: auto; }
  .double .seat-actions summary { min-width: 26px; min-height: 28px; }
  .double .seat-actions-menu { max-width: 180px; }
  .double .pos-bottom-left .seat-actions-menu { left: 0; right: auto; }
  .double-game .game-tools :deep(.arrow-controls) { padding-block: 1px; }
  .double-game .game-tools :deep(.viewers) { grid-column: 1; }
  .double-game .game-tools :deep(.chat-widget-root) { display: contents; }
  .double-game :deep(.chat-fab) { display: none; }
  .double-game :deep(.chat-drawer) { top: 42px; bottom: 8px; }
  .double-game.double-spectator { height: auto; min-height: 100%; }
  .double-spectator .multi-arena { flex: none; height: calc(100dvh - 112px); }
}
@media (orientation: landscape) and (max-height: 600px) and (max-width: 720px) {
  .double .seat-card-top:has(.seat-actions) .seat-color-label { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .double .seat-card .seat-color-label { font-size: 9px; }
  .double .seat-card .seat-username { font-size: 11px; }
  .double-game .topbar-left .back-link span { display: none; }
}
</style>
