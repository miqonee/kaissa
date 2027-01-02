<script setup lang="ts">
import GuestReward from '../collection/GuestReward.vue';
import PrizeNotice from "../collection/PrizeNotice.vue";
import MyTableGameHost from '../components/MyTableGameHost.vue';
import RematchAction from '../components/RematchAction.vue';
import { applyMoveUpdate, applyEndUpdate } from '../game/sync';
import { createPositionAnalysis } from '../game/positionAnalysis';
import { participantName, ratingLabel, resultPlayerName } from '../utils/match';
import MatchCard from '../components/MatchCard.vue';
import GuestNotice from '../components/GuestNotice.vue';
import { computed, onBeforeUnmount, onMounted, ref, watch, nextTick } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { Chess, type Square } from 'chess.js';
import type { ChatMessage, GameParticipantInfo, GameState, PieceType, DropPieceType } from 'shared';
import { hasPockets, isCrazyhouse, modeLabel, detectOpening, getBotPersonality, getBotTooltip, timeControlLabel } from 'shared';
import { getSocket, onSocketResync } from '../api/socket';
import { useAuthStore } from '../stores/auth';
import { useConnectionStore } from '../stores/connection';
import { api } from '../api/rest';
import { openLichessAnalysis } from '../api/lichess';
import { analyzePosition } from '../utils/analysis';
import {
  playMoveSound,
  playCaptureSound,
  playCheckSound,
  playCastleSound,
  playDropSound,
  playQueenLossSound,
  playGameEndSound,
} from '../audio/sounds';
import AssistControls from '../components/AssistControls.vue';
import AssistPen from '../components/AssistPen.vue';
import { useAssist } from '../composables/useAssist';
import ChessBoard from '../components/ChessBoard.vue';
import ClockDisplay from '../components/ClockDisplay.vue';
import { animationClockRange } from '../game/clockDisplay';
import { useVisualClockTicker } from '../composables/useVisualClockTicker';
import PocketBar from '../components/PocketBar.vue';
import AppIcon from '../components/AppIcon.vue';
import GameReplayModal from '../components/GameReplayModal.vue';
import BotHoverCard from '../components/BotHoverCard.vue';
import { usePageSeo } from '../composables/useSeo';
import { useI18n } from '../stores/i18n';
import { trackPublicGameGoal } from '../utils/analytics';
import MaterialBalance from '../components/MaterialBalance.vue';
import MatchChat from '../components/MatchChat.vue';
import ChatWidget from '../components/ChatWidget.vue';
import GameViewers from '../components/GameViewers.vue';
import { useSettingsStore } from '../stores/settings';
import { vibrateMove } from '../utils/haptics';
import { useGameLayout } from '../composables/useGameLayout';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const i18n = useI18n();
const settings = useSettingsStore();
const { gameRoot, boardsRoot, compactLayout, viewersInHeader } = useGameLayout();
const socket = getSocket();
const connection = useConnectionStore();
const archiveLogin = computed(() => ({ path: '/login', query: { redirect: '/history', ...(auth.user?.isGuest ? { claim: '1' } : {}) } }));
const gameId = Number(route.params.id);

const state = ref<GameState | null>(null);
const stoppedDemo = computed(() => gameId < 0 && state.value?.status === 'abandoned');
const canViewArchive = computed(() => !stoppedDemo.value && !!auth.user && !auth.user.isGuest);
const drawerChat = computed(() => compactLayout.value || state.value?.mode === 'bughouse');

const pageTitle = computed(() => {
  const id = route.params.id;
  const isEn = i18n.locale === 'en';
  if (!state.value) return `${isEn ? 'Match' : 'Партия'} #${id} | ${i18n.t.nav.brand}`;
  const mode = modeLabel(state.value.mode, i18n.locale);
  const t1 = state.value.participants.filter((p) => p.team === 1).map((p) => participantName(p, isEn)).join(' / ');
  const t2 = state.value.participants.filter((p) => p.team === 2).map((p) => participantName(p, isEn)).join(' / ');
  if (t1 && t2) {
    return `${isEn ? 'Match' : 'Партия'} #${id} (${mode}): ${t1} vs ${t2} | ${i18n.t.nav.brand}`;
  }
  return `${isEn ? 'Match' : 'Партия'} #${id} (${mode}) | ${i18n.t.nav.brand}`;
});

const pageOgDescription = computed(() => {
  const id = route.params.id;
  const isEn = i18n.locale === 'en';
  if (!state.value) {
    return isEn ? `Online match #${id} view on Kaissa chess club.` : `Онлайн-просмотр партии #${id} на платформе Каисса.`;
  }
  const mode = modeLabel(state.value.mode, i18n.locale);
  const tc = timeControlLabel(state.value.timeControl);
  const t1 = state.value.participants.filter((p) => p.team === 1).map((p) => participantName(p, isEn)).join(' / ') || (isEn ? 'Team 1' : 'Команда 1');
  const t2 = state.value.participants.filter((p) => p.team === 2).map((p) => participantName(p, isEn)).join(' / ') || (isEn ? 'Team 2' : 'Команда 2');
  const statusText =
    state.value.status === 'active'
      ? (isEn ? 'Game in progress' : 'Партия в игре')
      : state.value.status === 'finished'
        ? (isEn ? `Finished with score ${state.value.result}` : `Завершена со счетом ${state.value.result}`)
        : (isEn ? 'Game ended' : 'Партия завершена');
  return isEn
    ? `Match #${id} [${mode}, ${tc}]: ${t1} vs ${t2}. ${statusText}. Watch online on Kaissa.`
    : `Партия #${id} [${mode}, ${tc}]: ${t1} против ${t2}. ${statusText}. Смотрите онлайн на платформе Каисса.`;
});

usePageSeo({
  title: pageTitle,
  description: pageOgDescription,
  ogTitle: pageTitle,
  ogDescription: pageOgDescription,
  canonical: computed(() => `/game/${route.params.id}`),
  twitterCard: 'summary_large_image',
});
const error = ref('');
const chat = ref<ChatMessage[]>([]);
const chatText = ref('');
const chatPanel = ref<InstanceType<typeof MatchChat> | null>(null);

const movesSanHistory = ref<string[]>([]);
const isChatOpen = ref(false);
const unreadChatCount = ref(0);

function toggleChat(): void {
  isChatOpen.value = !isChatOpen.value;
  if (isChatOpen.value) {
    unreadChatCount.value = 0;
    scrollChat();
  }
}

const myId = computed(() => auth.user?.id ?? 0);
const isParticipant = computed(() => state.value?.participants.some((p) => p.userId === myId.value) ?? false);
const myParticipant = computed(() => state.value?.participants.find((p) => p.userId === myId.value) ?? null);

const isPlaying = computed(() => isParticipant.value && state.value?.status === 'active');
const canDraw = computed(() => isPlaying.value && !!myParticipant.value && !myParticipant.value.isBot && !state.value?.savingResult);
function boardAssist(board: 0 | 1) {
  return useAssist(gameId, () => {
    const st = state.value, me = myParticipant.value;
    if (!st || !me || !canDraw.value || !st.fens[board]) return;
    const partner = st.assist ? st.participants.find(p => p.team === me.team && p.userId !== me.userId) : undefined;
    return { uid:me.userId, partner:partner?.userId, board, ply:st.boardPlies?.[board] ?? st.moveNumber };
  });
}
const arrows = [boardAssist(0), boardAssist(1)] as const;
const showMobileTeamTurn = computed(() => {
  const player = myParticipant.value;
  return compactLayout.value && state.value?.mode === 'team' && isPlaying.value &&
    !!player && player.userId > 0 && !player.isBot;
});
// The HTTP snapshot paints the board quickly. A full socket snapshot for this
// match is needed before advertising a turn, including after every reconnect.
const turnSnapshotFresh = ref(false);
watch(() => connection.state, () => { turnSnapshotFresh.value = false; }, { flush: 'sync' });
const mobileTeamTurn = computed<PlayerRole | 'waiting' | 'paused'>(() => {
  const st = state.value;
  if (!st || connection.state !== 'connected' || !turnSnapshotFresh.value || st.savingResult) return 'waiting';
  if (st.botPacing?.paused) return 'paused';
  const active = st.participants.find(p => p.userId === st.turnUserIds[0] && p.boardIndex === 0 && p.color === st.turns[0]);
  return active ? roleOf(active) : 'waiting';
});
const mobileTeamPremove = computed(() => mobileTeamTurn.value === 'opponent' &&
  !!state.value?.turnSlots && canPremoveOn(0));

const pauseBusy = ref(false);
const pauseDeadline = computed(() => {
  const until = state.value?.botPacing?.pauseUntil;
  if (until === undefined || !state.value?.moveNumber) return '';
  return new Date(until).toLocaleString(i18n.locale === 'en' ? 'en-GB' : 'ru-RU', {
    day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
});
const pauseMessage = computed(() => {
  const en = i18n.locale === 'en';
  if (!state.value?.moveNumber) return en
    ? 'Both boards are paused. The first-move timer is still running.'
    : 'Обе доски на паузе. Время на первый ход продолжает идти.';
  if (!pauseDeadline.value) return en ? 'Both boards are paused.' : 'Обе доски на паузе.';
  return en
    ? `Resume before ${pauseDeadline.value} or the game will end without affecting ratings.`
    : `Если не продолжить до ${pauseDeadline.value}, тренировка завершится без изменения рейтинга.`;
});
async function toggleGamePause(): Promise<void> {
  if (!state.value?.botPacing || pauseBusy.value) return;
  pauseBusy.value = true;
  socket.timeout(5000).emit('game:set-paused', { gameId, paused: !state.value.botPacing.paused }, (err, ack) => {
    pauseBusy.value = false;
    if (err || !ack?.ok) error.value = ack?.error ?? (i18n.locale === 'en' ? 'Unable to change pause' : 'Не удалось изменить паузу');
  });
}
function boardStatus(board: 0 | 1): string {
  const st = state.value;
  if (!st || st.status !== 'active') return '';
  const en = i18n.locale === 'en';
  if (st.botPacing?.paused) {
    if (board === myBoard.value && pauseDeadline.value) return en ? `Paused until ${pauseDeadline.value}` : `Пауза до ${pauseDeadline.value}`;
    return en ? 'Paused' : 'Партия на паузе';
  }
  if (st.botPacing?.controlledBoard === board && st.botPacing.waiting) return en ? 'Waiting for a move on your board' : 'Ожидает хода на вашей доске';
  if (myTurnOn(board)) return en ? 'Your turn' : 'Ваш ход';
  const player = st.participants.find(p => p.userId === st.turnUserIds[board]);
  return player?.isBot ? (en ? 'Bot is thinking' : 'Бот думает') : (en ? 'Player to move' : 'Ход игрока');
}
const isViewing = computed(() => !isPlaying.value);
const showFloatingChat = computed(() => isViewing.value || drawerChat.value || state.value?.mode === 'bughouse');

const board0Fen = computed(() => fenOf(0));
const recognizedOpening = computed(() => detectOpening(movesSanHistory.value));
const currentAnalysis = computed(() => analyzePosition(board0Fen.value));
const hasGameNotes = computed(() => state.value?.status === 'active' && (
  firstMoveSec.value !== null || !!state.value.botPacing ||
  (isParticipant.value && state.value.mode === 'bughouse' && (!introSeen.value || pocketTip.value)) ||
  (isParticipant.value && isCrazyhouse(state.value.mode) && !crazyHintSeen.value)
));

const selectedDrop = ref<DropPieceType | null>(null);
const partnerExpanded = ref(false);
const boardRefs: Record<number, InstanceType<typeof ChessBoard> | null> = {};
function setBughouseBoard(board: number, el: unknown): void { boardRefs[board] = el as InstanceType<typeof ChessBoard> | null; }
async function dragPocket(board: 0 | 1, payload: { piece: DropPieceType; event: MouseEvent | TouchEvent }): Promise<void> {
  if (!myTurnOn(board)) return;
  selectedDrop.value = payload.piece;
  await nextTick();
  boardRefs[board]?.dragPocketPiece(payload.piece, myParticipant.value!.color, payload.event);
}
function viewedColor(board: 0 | 1): 'w' | 'b' { return orientationOf(board) === 'white' ? 'w' : 'b'; }
function otherColor(color: 'w' | 'b'): 'w' | 'b' { return color === 'w' ? 'b' : 'w'; }
function readHint(key: string): boolean { try { return localStorage.getItem(key) === '1'; } catch { return false; } }
const crazyHintSeen = ref(readHint('kaissa.crazyhouse.intro.v1'));
function dismissCrazyHint(): void { crazyHintSeen.value = true; try { localStorage.setItem('kaissa.crazyhouse.intro.v1', '1'); } catch {} }
const introSeen = ref(readHint('kaissa.bughouse.intro.v1'));
const pocketSeen = ref(readHint('kaissa.bughouse.pocket.v1'));
const pocketTip = ref(false);
function dismissHint(kind: 'intro' | 'pocket'): void {
  if (kind === 'intro') introSeen.value = true;
  else { pocketSeen.value = true; pocketTip.value = false; }
  try { localStorage.setItem(`kaissa.bughouse.${kind}.v1`, '1'); } catch {}
}
function cancelDrop(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    selectedDrop.value = null;
    if (promoDialog.value) cancelPromotion(promoDialog.value.board);
  }
}
watch(() => state.value, (st) => {
  if (selectedDrop.value && (!st || !myTurnOn(myBoard.value ?? 0) || !pocketOfBoard(myBoard.value ?? 0, myParticipant.value?.color ?? 'w')?.[selectedDrop.value])) selectedDrop.value = null;
  const pocket = st && hasPockets(st.mode) && myParticipant.value ? pocketOfBoard(myParticipant.value.boardIndex, myParticipant.value.color) : null;
  if (pocket && !pocketSeen.value && Object.values(pocket).some(count => count > 0)) pocketTip.value = true;
});
const promoDialog = ref<{ board: 0 | 1; from: string; to: string } | null>(null);
const showResult = ref(false);
const resultsTrigger = ref<HTMLButtonElement | null>(null);
const resultsClose = ref<HTMLButtonElement | null>(null);

function reopenResults(): void {
  showResult.value = true;
  void nextTick(() => resultsClose.value?.focus());
}

function closeResults(): void {
  showResult.value = false;
  void nextTick(() => resultsTrigger.value?.focus());
}
const showReplay = ref(false);
const disconnected = ref<{ userId: number; username: string }[]>([]);

const myBoard = computed<0 | 1 | null>(() => {
  if (!state.value || !hasPockets(state.value.mode)) return null;
  return myParticipant.value?.boardIndex ?? null;
});

const boardsConfig = computed(() => {
  if (!state.value) return [];
  if (state.value.mode === 'bughouse') {
    return myBoard.value === 1 ? [{ index: 1 as const }, { index: 0 as const }] : [{ index: 0 as const }, { index: 1 as const }];
  }
  return [{ index: 0 as const }];
});

function fenOf(b: number): string {
  return state.value?.fens[b] ?? '';
}

function orientationOf(b: 0 | 1): 'white' | 'black' {
  if (!state.value) return 'white';
  if (isParticipant.value && myParticipant.value) {
    const color = myParticipant.value.boardIndex === b ? myParticipant.value.color : otherColor(myParticipant.value.color);
    return color === 'b' ? 'black' : 'white';
  }
  return 'white';
}

function myTurnOn(b: 0 | 1): boolean {
  if (!state.value || state.value.status !== 'active' || state.value.savingResult || state.value.botPacing?.paused) return false;
  const idx = state.value.mode === 'bughouse' ? b : 0;
  const uid = state.value.turnUserIds[idx] ?? 0;
  return uid === myId.value;
}

function canPremoveOn(b: 0 | 1): boolean {
  if (!state.value || state.value.status !== 'active' || state.value.savingResult || state.value.botPacing?.paused) return false;
  if (!isParticipant.value) return false;
  const p = myParticipant.value;
  if (!p) return false;
  if (state.value.mode === 'bughouse') {
    if (p.boardIndex !== b) return false;
    return !myTurnOn(b);
  }
  // team-режим: 1 доска
  if (myTurnOn(0)) return false;
  const currentTurnColor = state.value.turns[0];
  if (p.color === currentTurnColor) return false; // сейчас ход напарника
  // Сейчас ход соперников. Премув доступен, если наш слот следующий для нашей стороны
  const nextSlot = state.value.turnSlots ? state.value.turnSlots[p.color] : p.moveSlot;
  return p.moveSlot === nextSlot;
}

function movableOn(b: 0 | 1): 'white' | 'black' | null {
  if (!myTurnOn(b) && !canPremoveOn(b)) return null;
  return myParticipant.value?.color === 'w' ? 'white' : 'black';
}

// Primitive FEN dependencies survive clock/chat/full-state replacements unchanged.
// Two board-scoped entries bound memory; turn permissions remain outside the cache.
const board1Fen = computed(() => fenOf(1));
const positionByBoard = [
  computed(() => createPositionAnalysis(board0Fen.value)),
  computed(() => createPositionAnalysis(board1Fen.value)),
];
const destsByBoard = computed<Record<number, Record<string, string[]>>>(() => {
  const out: Record<number, Record<string, string[]>> = { 0: {}, 1: {} };
  const st = state.value;
  if (!st || st.status !== 'active') return out;
  const boards = st.mode === 'bughouse' ? 2 : 1;
  for (let b = 0; b < boards; b++) {
    if (!myTurnOn(b as 0 | 1)) continue;
    out[b] = positionByBoard[b].value.destinations();
  }
  return out;
});

const checkByBoard = computed<Record<number, string | null>>(() => {
  const out: Record<number, string | null> = { 0: null, 1: null };
  const st = state.value;
  if (!st) return out;
  const boards = st.mode === 'bughouse' ? 2 : 1;
  for (let b = 0; b < boards; b++) {
    out[b] = positionByBoard[b].value.checkedKing();
  }
  return out;
});

const lastMoves = ref<Record<number, (string | null)[]>>({ 0: [null, null], 1: [null, null] });

function lastMoveOf(b: 0 | 1): (string | null)[] | null {
  const lm = lastMoves.value[b];
  return lm && (lm[0] || lm[1]) ? lm : null;
}

function watchReserveText(board: 0 | 1, color: 'w' | 'b'): string {
  const pocket = pocketOfBoard(board, color);
  if (!pocket) return '—';
  const pieces = (['p', 'n', 'b', 'r', 'q'] as const)
    .filter(piece => pocket[piece] > 0)
    .map(piece => `${i18n.t.bughouse.pieces[piece]} ×${pocket[piece]}`);
  return pieces.join(', ') || (i18n.locale === 'en' ? 'Empty' : 'Пусто');
}

function playerOfBoard(b: number, color: 'w' | 'b'): GameParticipantInfo | undefined {
  return state.value?.participants.find((x) => x.boardIndex === b && x.color === color);
}

function boardPlayerName(board: number, color: 'w' | 'b'): string {
  const player = playerOfBoard(board, color);
  return player ? displayName(player) : '—';
}
function pocketOfBoard(b: 0 | 1, color: 'w' | 'b') {
  if (!state.value || !state.value.pockets) return null;
  const p = state.value.participants.find((x) => x.boardIndex === b && x.color === color);
  if (!p) return null;
  return state.value.pockets[state.value.participants.indexOf(p)] ?? null;
}

// ---------- Часы ----------
const localClocks = ref<[number, number][]>([]);
const nowTs = ref(Date.now());
let lastTickAt = Date.now();

const firstMoveSec = computed(() => {
  if (!state.value || state.value.status !== 'active' || state.value.moveNumber > 0) return null;
  const elapsed = nowTs.value - (state.value.startedAt || nowTs.value);
  return Math.max(0, Math.ceil((30_000 - elapsed) / 1000));
});

function rebuildLocalClocks(): void {
  if (!state.value) return;
  localClocks.value = state.value.clocks.map((c) => [c[0], c[1]] as [number, number]);
  lastTickAt = Date.now();
  nowTs.value = lastTickAt;
}

watch(() => state.value?.clocks, rebuildLocalClocks, { deep: true });

function tickClocks(): void {
  const now = Date.now();
  nowTs.value = now;
  const elapsed = now - lastTickAt;
  lastTickAt = now;

  if (!state.value || state.value.status !== 'active') return;
  const st = state.value;
  if (!Array.isArray(st.clocks) || !Array.isArray(st.clocksActive)) return;
  st.clocks.forEach((_, b) => {
    const active = st.clocksActive[b];
    if (!active) return;
    if (!localClocks.value[b]) return;
    const colorIdx = active === 'w' ? 0 : 1;
    const cur = localClocks.value[b]?.[colorIdx] ?? 0;
    localClocks.value[b][colorIdx] = Math.max(0, cur - elapsed);
  });
}

function clockMs(b: 0 | 1, color: 'w' | 'b'): number | null {
  if (!state.value || state.value.timeControl.kind === 'none') return null;
  const idx = state.value.mode === 'bughouse' ? b : 0;
  return localClocks.value[idx]?.[color === 'w' ? 0 : 1] ?? null;
}

function effectiveClockMsForBoard(b: 0 | 1): number | null {
  if (!state.value || state.value.timeControl.kind !== 'clock') return null;
  if (isParticipant.value) {
    if (state.value.mode === 'bughouse') {
      const myBoardIdx = myBoard.value === 1 ? 1 : 0;
      return clockMs(myBoardIdx, viewedColor(myBoardIdx));
    }
    if (teamModeSides.value) {
      return clockMs(0, teamModeSides.value.bottom.color);
    }
  }
  const w = clockMs(b, 'w');
  const bl = clockMs(b, 'b');
  if (w === null && bl === null) return null;
  if (w === null) return bl;
  if (bl === null) return w;
  return Math.min(w, bl);
}

const animationClock0 = computed(() => animationClockRange(effectiveClockMsForBoard(0)));
const animationClock1 = computed(() => animationClockRange(effectiveClockMsForBoard(1)));
useVisualClockTicker(tickClocks);

// ---------- Игроки для 2х2 (одна доска) и Багхауса ----------

/** Для 2x2: возвращает обе команды по 2 игрока */
const teamModeSides = computed(() => {
  if (!state.value || state.value.mode === 'bughouse') return null;
  const parts = state.value.participants;
  // Верхняя сторона (черные по умолчанию или соперники)
  const topColor: 'w' | 'b' = orientationOf(0) === 'white' ? 'b' : 'w';
  const bottomColor: 'w' | 'b' = topColor === 'w' ? 'b' : 'w';

  const getSide = (color: 'w' | 'b') => {
    return parts
      .filter((p) => p.color === color)
      .sort((a, b) => a.moveSlot - b.moveSlot);
  };

  return {
    top: { color: topColor, players: getSide(topColor) },
    bottom: { color: bottomColor, players: getSide(bottomColor) },
  };
});

function isPlayerTurn(uid: number): boolean {
  if (!state.value || state.value.status !== 'active') return false;
  return state.value.turnUserIds.includes(uid);
}

/** Роль участника относительно текущего пользователя: я / напарник / соперник */
type PlayerRole = 'me' | 'partner' | 'opponent';

function roleOf(p: GameParticipantInfo): PlayerRole {
  if (p.userId === myId.value) return 'me';
  if (myParticipant.value && p.team === myParticipant.value.team) return 'partner';
  return 'opponent';
}

// Отображаемое имя: у ботов технический username (bot_xxx) не показываем —
// только «Бот · badge», полный стиль виден при наведении на бейдж.
function displayName(p: GameParticipantInfo): string {
  if (!p.isBot) return participantName(p, i18n.locale === 'en');
  const perso = getBotPersonality(p.username);
  const badge = (i18n.locale === 'en' && perso?.badgeEn) || perso?.badge;
  const botWord = i18n.locale === 'en' ? 'Bot' : 'Бот';
  return badge ? `${botWord} · ${badge}` : botWord;
}

const orderedTurnParticipants = computed(() => {
  if (!state.value || state.value.mode === 'bughouse') return state.value?.participants ?? [];
  const parts = state.value.participants;
  const w0 = parts.find((p) => p.color === 'w' && p.moveSlot === 0);
  const b0 = parts.find((p) => p.color === 'b' && p.moveSlot === 0);
  const w1 = parts.find((p) => p.color === 'w' && p.moveSlot === 1);
  const b1 = parts.find((p) => p.color === 'b' && p.moveSlot === 1);
  const list = [w0, b0, w1, b1].filter(Boolean) as GameParticipantInfo[];
  return list.length === 4 ? list : parts;
});

// ---------- Действия ----------

function onMove(b: 0 | 1, payload: { from: string; to: string; premove?: boolean }): void {
  let c: Chess;
  try {
    c = new Chess(fenOf(b));
  } catch {
    return;
  }
  const piece = c.get(payload.from as Square);
  const movingColor = c.turn();
  const lastRank = movingColor === 'w' ? '8' : '1';
  if (piece && piece.type === 'p' && payload.to[1] === lastRank) {
    if (payload.premove || settings.autoQueen === 'always') {
      sendMove(b, payload.from, payload.to, 'q', undefined, payload.premove);
      return;
    }
    promoDialog.value = { board: b, from: payload.from, to: payload.to };
    return;
  }
  sendMove(b, payload.from, payload.to, undefined, undefined, payload.premove);
}

function cancelPromotion(b: 0 | 1): void {
  promoDialog.value = null;
  boardRefs[b]?.resetView();
}

function promoColor(b: 0 | 1): 'w' | 'b' {
  if (promoDialog.value && promoDialog.value.board === b) {
    return promoDialog.value.to[1] === '8' ? 'w' : 'b';
  }
  return myParticipant.value?.color ?? 'w';
}

function promotionColumnStyle(boardIdx: 0 | 1): Record<string, string> {
  if (!promoDialog.value || promoDialog.value.board !== boardIdx) return {};
  const { to } = promoDialog.value;
  const file = to[0];
  const rank = parseInt(to[1], 10);
  const orientation = boardIdx === 0
    ? (teamModeSides.value ? (teamModeSides.value.bottom.color === 'w' ? 'white' : 'black') : 'white')
    : orientationOf(boardIdx);

  const fileIdx = file.charCodeAt(0) - 97;
  const col = orientation === 'white' ? fileIdx : 7 - fileIdx;
  const left = `${col * 12.5}%`;

  const isTop = (orientation === 'white' && rank === 8) || (orientation === 'black' && rank === 1);

  return {
    position: 'absolute',
    left,
    width: '12.5%',
    height: '50%',
    top: isTop ? '0%' : '50%',
    display: 'flex',
    flexDirection: isTop ? 'column' : 'column-reverse',
    zIndex: '40',
  };
}

function promoPieceName(t: string): string {
  switch (t) {
    case 'q': return i18n.locale === 'en' ? 'Queen' : 'Ферзь';
    case 'r': return i18n.locale === 'en' ? 'Rook' : 'Ладья';
    case 'b': return i18n.locale === 'en' ? 'Bishop' : 'Слон';
    case 'n': return i18n.locale === 'en' ? 'Knight' : 'Конь';
    default: return i18n.locale === 'en' ? 'Piece' : 'Фигура';
  }
}

function choosePromotion(t: PieceType): void {
  if (!promoDialog.value) return;
  const { board, from, to } = promoDialog.value;
  promoDialog.value = null;
  sendMove(board, from, to, t);
}

function sendMove(b: 0 | 1, from: string, to: string, promotion?: PieceType, dropPiece?: DropPieceType, premove?: boolean): void {
  if (!socket.connected) { error.value = i18n.locale === 'en' ? 'Connection lost. Wait for reconnection.' : 'Связь потеряна. Дождитесь подключения.'; boardRefs[b]?.resetView(); return; }
  socket.timeout(8000).emit('game:move', { gameId, boardIndex: b, from, to, promotion, dropPiece, premove: !!premove }, (timeout, ack) => {
    if (timeout || !ack) { error.value = i18n.locale === 'en' ? 'Move confirmation missing. Synchronizing…' : 'Нет подтверждения хода. Восстанавливаем позицию…'; boardRefs[b]?.resetView(); socket.emit('game:watch', gameId); return; }
    if (ack.ok) vibrateMove(settings.hapticsEnabled);
    if (!ack.ok) {
      error.value = ack.error ?? '';
      setTimeout(() => (error.value = ''), 2500);
      // При ошибке хода немедленно возвращаем фигуру на доске в исходную позицию
      boardRefs[b]?.resetView();
      socket.emit('game:watch', gameId);
    }
  });
}

function onDrop(b: 0 | 1, payload: { piece: DropPieceType; to: string }): void {
  selectedDrop.value = null;
  sendMove(b, '-', payload.to, undefined, payload.piece);
}

const resignPending = ref(false);
let resignTimer: ReturnType<typeof setTimeout> | undefined;
function resign(): void {
  if (!resignPending.value) {
    resignPending.value = true;
    resignTimer = setTimeout(() => { resignPending.value = false; }, 3000);
    return;
  }
  clearTimeout(resignTimer); resignPending.value = false;
  socket.emit('game:resign', gameId);
}
onBeforeUnmount(() => clearTimeout(resignTimer));

function sendChatMessage(text: string): void {
  const message = text.trim();
  if (message) socket.emit('game:chat', gameId, message);
}
function sendChat(): void {
  sendChatMessage(chatText.value);
  chatText.value = '';
}

function scrollChat(): void { void chatPanel.value?.scrollToEnd(); }

// ---------- Lifecycle ----------

let offResync: (() => void) | null = null;
let watchRetryTimer: number | undefined;

// Demo IDs are reused. The next match in this slot has its own spectators.
watch(stoppedDemo, stopped => {
  if (stopped) socket.emit('game:leave', gameId);
});

function requestWatch(retries: number = 3): void {
  if (stoppedDemo.value) return;
  socket.emit('game:watch', gameId);
  if (retries > 0 && !state.value) {
    clearTimeout(watchRetryTimer);
    watchRetryTimer = window.setTimeout(() => {
      if (!state.value) requestWatch(retries - 1);
    }, 700);
  }
}

onMounted(() => {
  document.addEventListener('keydown', cancelDrop);
  socket.on('game:unavailable', payload => {
    if (payload.gameId !== gameId) return;
    clearTimeout(watchRetryTimer);
    turnSnapshotFresh.value = false;
    error.value = i18n.locale === 'en' ? 'Game not found' : payload.error;
  });
  socket.on('game:state', (st) => {
    if (st.gameId !== gameId) return;
    clearTimeout(watchRetryTimer);
    state.value = st;
    turnSnapshotFresh.value = connection.state === 'connected' && socket.connected;
    error.value = '';
    if (st.moves && Array.isArray(st.moves)) {
      movesSanHistory.value = [...st.moves];
    }
    if (st.chat && Array.isArray(st.chat) && chat.value.length === 0) {
      chat.value = [...st.chat];
      scrollChat();
    }
    if (st.status !== 'active') showResult.value = true;
    rebuildLocalClocks();
  });

  socket.on('game:move', (mv) => {
    if (mv.gameId !== gameId) return;
    if (mv.userId === myId.value) {
      trackPublicGameGoal('game_first_move', gameId, state.value?.analyticsPublic);
      if (mv.dropPiece) trackPublicGameGoal(state.value?.mode === 'bughouse' ? 'bughouse_first_drop' : 'crazyhouse_first_drop', gameId, state.value?.analyticsPublic);
    }
    lastMoves.value = {
      ...lastMoves.value,
      [mv.boardIndex]: mv.dropPiece ? [mv.to, mv.to] : [mv.from, mv.to],
    };
    if (mv.boardIndex === myBoard.value) selectedDrop.value = null;

    // Звуки ходов
    if (mv.dropPiece) {
      playDropSound();
    } else {
      try {
        const prevFen = fenOf(mv.boardIndex);
        const c = new Chess(prevFen);
        const m = c.move({
          from: mv.from as Square,
          to: mv.to as Square,
          ...(mv.promotion ? { promotion: mv.promotion as 'q' } : {}),
        });
        if (mv.boardIndex === 0 && m?.san) {
          movesSanHistory.value.push(m.san);
        }
        if (m.captured === 'q') {
          playQueenLossSound();
        } else if (c.isCheck()) {
          playCheckSound();
        } else if (m.san.includes('O-O')) {
          playCastleSound();
        } else if (m.captured) {
          playCaptureSound();
        } else {
          playMoveSound();
        }
      } catch {
        playMoveSound();
      }
    }

    if (state.value) applyMoveUpdate(state.value, mv);
  });

  socket.on('game:end', (payload) => {
    if (payload.gameId !== gameId) return;
    if (isParticipant.value) trackPublicGameGoal('game_finished', gameId, state.value?.analyticsPublic);
    if (state.value) {
      applyEndUpdate(state.value, payload);
      rebuildLocalClocks();
      void auth.check();
      showResult.value = true;
    }
    if (stoppedDemo.value) return;
    const myTeam = myParticipant.value?.team;
    const won = myTeam ? (payload.result === '1-0' && myTeam === 1) || (payload.result === '0-1' && myTeam === 2) : true;
    playGameEndSound(won);
  });

  socket.on('game:chat', (msg) => {
    if (msg.gameId !== gameId) return;
    chat.value.push(msg);
    if ((drawerChat.value || isViewing.value) && !isChatOpen.value && msg.userId !== myId.value) {
      unreadChatCount.value++;
    }
    scrollChat();
  });

  socket.on('game:players-left', (payload) => {
    if (payload.gameId !== gameId) return;
    disconnected.value = payload.left;
  });

  socket.on('game:next', (payload) => {
    if (!isParticipant.value) {
      router.push(`/game/${payload.nextGameId}`);
    }
  });

  // REST-запрос параллельно сокету для мгновенной загрузки стола
  api.get<{ state: GameState }>(`/api/games/${gameId}/state`).then((res) => {
    if (res.state && !state.value) {
      state.value = res.state;
      if (res.state.moves && Array.isArray(res.state.moves)) {
        movesSanHistory.value = [...res.state.moves];
      }
      if (res.state.chat && Array.isArray(res.state.chat) && chat.value.length === 0) {
        chat.value = [...res.state.chat];
        scrollChat();
      }
      if (res.state.status !== 'active') showResult.value = true;
      rebuildLocalClocks();
    }
  }).catch(() => {});

  requestWatch(3);
  offResync = onSocketResync(() => requestWatch(2));

  lastTickAt = Date.now();
});

onBeforeUnmount(() => {
  document.removeEventListener('keydown', cancelDrop);
  socket.emit('game:leave', gameId);
  clearTimeout(watchRetryTimer);
  offResync?.();
  offResync = null;
  socket.off('game:unavailable');
  socket.off('game:state');
  socket.off('game:move');
  socket.off('game:end');
  socket.off('game:chat');
  socket.off('game:players-left');
  socket.off('game:next');
});

// ---------- Реванш и Анализ Lichess ----------

const lichessBusy = ref(false);

async function analyzeOnLichess(boardIdx: number = 0) {
  lichessBusy.value = true;
  try {
    await openLichessAnalysis(gameId, boardIdx);
  } finally {
    lichessBusy.value = false;
  }
}

const REASONS_RU: Record<string, string> = {
  checkmate: 'Мат',
  resign: 'Сдача',
  timeout: 'Время вышло',
  stalemate: 'Пат',
  material: 'Недостаток материала',
  repetition: 'Троекратное повторение',
  fifty: 'Правило 50 ходов',
  abandoned: 'Партия брошена',
};

const REASONS_EN: Record<string, string> = {
  checkmate: 'Checkmate',
  resign: 'Resignation',
  timeout: 'Time out',
  stalemate: 'Stalemate',
  material: 'Insufficient material',
  repetition: 'Threefold repetition',
  fifty: '50-move rule',
  abandoned: 'Abandoned',
};

function getReasonText(reasonKey?: string | null): string {
  if (!reasonKey) return '';
  const dict = i18n.locale === 'en' ? REASONS_EN : REASONS_RU;
  return dict[reasonKey] ?? reasonKey;
}

function resultHeadline(): string {
  if (!state.value || state.value.status === 'active') return '';
  const s = state.value;
  const isEn = i18n.locale === 'en';
  const reason = getReasonText(s.reason);
  if (s.status === 'abandoned' || s.reason === 'abandoned') {
    if (s.moveNumber === 0) {
      return isEn
        ? 'Match aborted: first move was not made (unrated)'
        : 'Матч отменён: первый ход не был сделан (рейтинг сохранён)';
    }
    return isEn ? 'Game abandoned' : 'Партия брошена';
  }
  if (s.result === '*' || s.result === '1/2-1/2') return isEn ? `Draw (${reason || 'by rules'})` : `Ничья (${reason || 'по правилам'})`;
  const winnerTeam = s.result === '1-0' ? 1 : (s.result === '0-1' ? 2 : null);
  if (!winnerTeam) return reason ? (isEn ? `Game over (${reason})` : `Партия завершена (${reason})`) : (isEn ? 'Game over' : 'Партия завершена');
  if (s.mode === 'crazyhouse') {
    const win = winnerTeam === 1 ? (isEn ? 'White won' : 'Победа белых') : (isEn ? 'Black won' : 'Победа чёрных');
    return reason ? `${win} · ${reason}` : win;
  }
  const winners = s.participants.filter((p) => p.team === winnerTeam).map((p) => resultPlayerName(p, s.participants, isEn));
  const sideColor = s.mode === 'bughouse' ? (isEn ? `Team ${winnerTeam}` : `Команда ${winnerTeam}`) : winnerTeam === 1 ? (isEn ? 'White' : 'Белые') : (isEn ? 'Black' : 'Чёрные');
  const reasonSuffix = reason ? ` (${reason})` : '';
  const prefix = isEn ? 'Victory' : 'Победа';
  return `${prefix} (${sideColor}): ${winners.join(' / ')}${reasonSuffix}`;
}
</script>

<template>
  <div v-if="state" ref="gameRoot" class="game-page" :class="[state.mode, { 'watch-layout': isViewing }]">
    <div v-if="error || disconnected.length" class="panel game-notice" role="alert">
      <p v-if="error">{{ error }}</p>
      <p v-if="disconnected.length">{{ i18n.locale === 'en' ? 'Disconnected:' : 'Отключились:' }} {{ disconnected.map(player => player.username).join(', ') }}</p>
    </div>


    <component
      v-if="showFloatingChat || hasGameNotes"
      :is="showFloatingChat ? ChatWidget : 'div'"
      class="game-tools"
      v-bind="showFloatingChat ? { messages: chat, myUserId: myId, showMoves: false } : {}"
      @send="sendChatMessage"
    >
    <details v-if="hasGameNotes" class="game-notes">
      <summary>{{ i18n.locale === 'en' ? 'Match information & tips' : 'Информация и подсказки' }}</summary>
      <div class="game-notes-content">
      <div v-if="state.status === 'active' && firstMoveSec !== null" class="first-move-banner panel">
        <AppIcon name="clock" :size="16" />
        <span>
          {{ i18n.locale === 'en'
            ? `30 seconds for the first move: ${firstMoveSec}s left before the game is cancelled.`
            : `На первый ход даётся 30 секунд: осталось ${firstMoveSec} с до отмены партии без изменения рейтинга.` }}
        </span>
      </div>

      <aside v-if="state.mode === 'bughouse' && isParticipant && state.status === 'active' && (!introSeen || pocketTip)" class="panel bughouse-help" aria-live="polite">
        <div><strong>{{ pocketTip && introSeen ? i18n.t.bughouse.yourPocket : i18n.t.bughouse.helpTitle }}</strong>
          <p>{{ pocketTip && introSeen ? i18n.t.bughouse.firstPocket : i18n.t.bughouse.helpBody }}</p></div>
        <router-link to="/rules/bughouse" target="_blank">{{ i18n.t.bughouse.rules }}</router-link>
        <button class="small" @click="dismissHint(pocketTip && introSeen ? 'pocket' : 'intro')">{{ i18n.t.bughouse.dismiss }}</button>
      </aside>
      <p v-if="state.botPacing && state.status === 'active'" class="pacing-explanation" role="status">
        {{ state.botPacing.paused
          ? pauseMessage
          : (i18n.locale === 'en' ? 'The bots on the other board move in step with your board. Take your time.' : 'Боты на соседней доске ходят вслед за вашей доской. Можно спокойно подумать.') }}
      </p>
      <aside v-if="isCrazyhouse(state.mode) && isParticipant && state.status === 'active' && !crazyHintSeen" class="panel bughouse-help">
        <p>{{ i18n.locale === 'en' ? 'Captured pieces become your colour and enter the reserve. On your turn select a reserve piece, then a highlighted square. In 2×2 partners share the reserve and alternate moves.' : 'Взятые фигуры меняют цвет и попадают в резерв. В свой ход выберите фигуру резерва и подсвеченную клетку. В 2×2 резерв общий, партнёры ходят по очереди.' }}</p>
        <button class="small" @click="dismissCrazyHint">{{ i18n.t.bughouse.dismiss }}</button>
      </aside>
      </div>
    </details>
    </component>
    <!-- Основная сетка игры -->
    <div class="game-layout">
      <!-- Игровая зона (1 или 2 доски) -->
      <section ref="boardsRoot" class="boards-container" aria-label="Шахматные доски" :class="{ 'two-boards': state.mode === 'bughouse' }">
        <!-- ================= РЕЖИМ 2х2 (ОДНА ДОСКА) ================= -->
        <div v-if="state.mode !== 'bughouse' && teamModeSides" data-board-column class="team-board-wrapper" :class="{ 'with-reserve': isCrazyhouse(state.mode) }">
          <!-- Верхняя команда (соперники) -->
          <div class="team-players-bar top">
            <!-- Слева: Игрок 1 (слот 1, начинает) -->
            <div class="team-slot left">
              <div
                v-if="teamModeSides.top.players[0]"
                class="member-pill compact"
                :class="[roleOf(teamModeSides.top.players[0]), { 'active-turn': isPlayerTurn(teamModeSides.top.players[0].userId) }]"
              >
                <span v-if="state.mode !== 'crazyhouse' && !teamModeSides.top.players[0].isBot" class="slot-num mono">1</span>
                <span v-if="!teamModeSides.top.players[0].isBot" class="member-name" :title="displayName(teamModeSides.top.players[0])">{{ displayName(teamModeSides.top.players[0]) }}</span>
                <BotHoverCard
                  v-if="teamModeSides.top.players[0].isBot"
                  :username="teamModeSides.top.players[0].username"
                  :rating="teamModeSides.top.players[0].ratingBefore"
                >
                  <span class="bot-badge tiny">
                    {{ displayName(teamModeSides.top.players[0]) }}
                  </span>
                </BotHoverCard>
                <span v-if="!teamModeSides.top.players[0].isGuest" class="member-rating mono">({{ teamModeSides.top.players[0].ratingBefore }})</span><span v-else class="badge">{{ i18n.locale === 'en' ? 'Guest' : 'Гость' }}</span>
                <span v-if="roleOf(teamModeSides.top.players[0]) === 'me'" class="member-role me">{{ i18n.locale === 'en' ? 'You' : 'Вы' }}</span>
                <span v-else-if="roleOf(teamModeSides.top.players[0]) === 'partner'" class="member-role partner">{{ i18n.locale === 'en' ? 'Partner' : 'Напарник' }}</span>
                <span v-if="isPlayerTurn(teamModeSides.top.players[0].userId)" class="turn-chip">
                  <span class="turn-dot"></span> {{ i18n.locale === 'en' ? 'Turn' : 'Ходит' }}
                </span>
              </div>
            </div>

            <!-- По центру: Таймер стороны -->
            <div class="side-clock-group">
              <MaterialBalance :fen="fenOf(0)" :color="teamModeSides.top.color" :pockets="[pocketOfBoard(0, 'w'), pocketOfBoard(0, 'b')]" />
              <div v-if="state.timeControl.kind === 'clock'" class="clock-display mono center" :class="{ running: state.clocksActive[0] === teamModeSides.top.color }">
                <ClockDisplay :read="() => clockMs(0, teamModeSides!.top.color)" />
              </div>
            </div>

            <!-- Справа: Игрок 2 (слот 2, ходит вторым) -->
            <div v-if="state.mode !== 'crazyhouse'" class="team-slot right">
              <div
                v-if="teamModeSides.top.players[1]"
                class="member-pill compact"
                :class="[roleOf(teamModeSides.top.players[1]), { 'active-turn': isPlayerTurn(teamModeSides.top.players[1].userId) }]"
              >
                <span v-if="!teamModeSides.top.players[1].isBot" class="slot-num mono">2</span>
                <span v-if="!teamModeSides.top.players[1].isBot" class="member-name" :title="displayName(teamModeSides.top.players[1])">{{ displayName(teamModeSides.top.players[1]) }}</span>
                <BotHoverCard
                  v-if="teamModeSides.top.players[1].isBot"
                  :username="teamModeSides.top.players[1].username"
                  :rating="teamModeSides.top.players[1].ratingBefore"
                >
                  <span class="bot-badge tiny">
                    {{ displayName(teamModeSides.top.players[1]) }}
                  </span>
                </BotHoverCard>
                <span v-if="!teamModeSides.top.players[1].isGuest" class="member-rating mono">({{ teamModeSides.top.players[1].ratingBefore }})</span><span v-else class="badge">{{ i18n.locale === 'en' ? 'Guest' : 'Гость' }}</span>
                <span v-if="roleOf(teamModeSides.top.players[1]) === 'me'" class="member-role me">{{ i18n.locale === 'en' ? 'You' : 'Вы' }}</span>
                <span v-else-if="roleOf(teamModeSides.top.players[1]) === 'partner'" class="member-role partner">{{ i18n.locale === 'en' ? 'Partner' : 'Напарник' }}</span>
                <span v-if="isPlayerTurn(teamModeSides.top.players[1].userId)" class="turn-chip">
                  <span class="turn-dot"></span> {{ i18n.locale === 'en' ? 'Turn' : 'Ходит' }}
                </span>
              </div>
            </div>
          </div>

          <div v-if="isCrazyhouse(state.mode)" class="single-pocket">
            <span class="pocket-label dim">{{ i18n.t.bughouse.opponentPocket }}</span>
            <PocketBar :pocket="pocketOfBoard(0, teamModeSides.top.color)!" :color="teamModeSides.top.color" :interactive="false" :selected="null" :label="i18n.t.bughouse.opponentPocket" />
          </div>
          <div class="board-top-info" v-if="isCrazyhouse(state.mode)">
            <strong class="board-status" role="status">{{ boardStatus(0) }}</strong>
            <button v-if="selectedDrop" class="small ghost" :title="i18n.t.bughouse.dropHint" @click="selectedDrop = null">{{ i18n.t.bughouse.cancel }}</button>
            <router-link to="/rules/crazyhouse" target="_blank">{{ i18n.locale === 'en' ? 'Rules' : 'Правила' }}</router-link>
          </div>
          <div v-if="showMobileTeamTurn" class="mobile-team-turn" :data-turn="mobileTeamTurn" role="status" aria-atomic="true">
            <i class="mobile-team-turn-dot" aria-hidden="true" />
            <strong>{{ i18n.t.game.mobileTeamTurn[mobileTeamTurn] }}</strong>
            <span v-if="mobileTeamPremove" class="mobile-team-premove">
              <AppIcon name="bolt" :size="12" />{{ i18n.t.game.mobileTeamTurn.premove }}
            </span>
            <AssistPen v-if="canDraw" :assist="arrows[0]" />
          </div>
          <!-- Сама доска -->
          <div class="board-frame">
            <ChessBoard
              :ref="el => setBughouseBoard(0, el)"
              :assist="canDraw ? arrows[0] : undefined"
              :drop-piece="myTurnOn(0) ? selectedDrop : null"
              :drop-dests="myTurnOn(0) && selectedDrop ? state.legalDrops?.[0]?.[selectedDrop] ?? [] : []"
              @drop="onDrop(0, $event)" @cancel-drop="selectedDrop = null"
              :fen="fenOf(0)"
              :orientation="orientationOf(0)"
              :movable-color="movableOn(0)"
              :can-premove="canPremoveOn(0)"
              :dests="destsByBoard[0]"
              :check-square="checkByBoard[0]"
              :last-move="lastMoveOf(0)"
              :coordinates="false"
              :clock-remaining-ms="animationClock0"
              @move="onMove(0, $event)"
              @premove-set="playMoveSound"
            />
            <!-- Набортный выбор превращения (стандарт Lichess) -->
            <div
              v-if="promoDialog && promoDialog.board === 0"
              class="promotion-backdrop"
              @click="cancelPromotion(0)"
            >
              <div
                class="promotion-column"
                :style="promotionColumnStyle(0)"
                @click.stop
              >
                <button
                  v-for="t in ['q', 'n', 'r', 'b']"
                  :key="t"
                  type="button"
                  class="promo-square-btn"
                  :title="promoPieceName(t)"
                  :aria-label="`Превратить в: ${promoPieceName(t)}`"
                  @click="choosePromotion(t as PieceType)"
                >
                  <img
                    :src="`/pieces/cburnett/${promoColor(0)}${t.toUpperCase()}.svg`"
                    :alt="promoPieceName(t)"
                  />
                </button>
              </div>
            </div>
          </div>

          <div v-if="isCrazyhouse(state.mode)" class="single-pocket">
            <span class="pocket-label dim">{{ state.mode === 'crazyhouse-team' ? (i18n.locale === 'en' ? 'Shared team reserve' : 'Общий резерв команды') : i18n.t.bughouse.yourPocket }}</span>
            <PocketBar :pocket="pocketOfBoard(0, teamModeSides.bottom.color)!" :color="teamModeSides.bottom.color" :interactive="myTurnOn(0)" :selected="selectedDrop" :label="i18n.t.bughouse.yourPocket" @select="selectedDrop = $event" @drag="dragPocket(0, $event)" />
          </div>
          <!-- Нижняя команда (моя сторона) -->
          <div class="team-players-bar bottom">
            <!-- Слева: Игрок 1 (слот 1, начинает) -->
            <div class="team-slot left">
              <div
                v-if="teamModeSides.bottom.players[0]"
                class="member-pill compact"
                :class="[roleOf(teamModeSides.bottom.players[0]), { 'active-turn': isPlayerTurn(teamModeSides.bottom.players[0].userId) }]"
              >
                <span v-if="state.mode !== 'crazyhouse' && !teamModeSides.bottom.players[0].isBot" class="slot-num mono">1</span>
                <span v-if="!teamModeSides.bottom.players[0].isBot" class="member-name" :title="displayName(teamModeSides.bottom.players[0])">{{ displayName(teamModeSides.bottom.players[0]) }}</span>
                <BotHoverCard
                  v-if="teamModeSides.bottom.players[0].isBot"
                  :username="teamModeSides.bottom.players[0].username"
                  :rating="teamModeSides.bottom.players[0].ratingBefore"
                >
                  <span class="bot-badge tiny">
                    {{ displayName(teamModeSides.bottom.players[0]) }}
                  </span>
                </BotHoverCard>
                <span v-if="!teamModeSides.bottom.players[0].isGuest" class="member-rating mono">({{ teamModeSides.bottom.players[0].ratingBefore }})</span><span v-else class="badge">{{ i18n.locale === 'en' ? 'Guest' : 'Гость' }}</span>
                <span v-if="roleOf(teamModeSides.bottom.players[0]) === 'me'" class="member-role me">{{ i18n.locale === 'en' ? 'You' : 'Вы' }}</span>
                <span v-else-if="roleOf(teamModeSides.bottom.players[0]) === 'partner'" class="member-role partner">{{ i18n.locale === 'en' ? 'Partner' : 'Напарник' }}</span>
                <span v-if="isPlayerTurn(teamModeSides.bottom.players[0].userId)" class="turn-chip">
                  <span class="turn-dot"></span> {{ i18n.locale === 'en' ? 'Turn' : 'Ходит' }}
                </span>
              </div>
            </div>

            <!-- По центру: Таймер стороны -->
            <div class="side-clock-group">
              <MaterialBalance :fen="fenOf(0)" :color="teamModeSides.bottom.color" :pockets="[pocketOfBoard(0, 'w'), pocketOfBoard(0, 'b')]" />
              <div v-if="state.timeControl.kind === 'clock'" class="clock-display mono center" :class="{ running: state.clocksActive[0] === teamModeSides.bottom.color }">
                <ClockDisplay :read="() => clockMs(0, teamModeSides!.bottom.color)" />
              </div>
            </div>

            <!-- Справа: Игрок 2 (слот 2, ходит вторым) -->
            <div v-if="state.mode !== 'crazyhouse'" class="team-slot right">
              <div
                v-if="teamModeSides.bottom.players[1]"
                class="member-pill compact"
                :class="[roleOf(teamModeSides.bottom.players[1]), { 'active-turn': isPlayerTurn(teamModeSides.bottom.players[1].userId) }]"
              >
                <span v-if="!teamModeSides.bottom.players[1].isBot" class="slot-num mono">2</span>
                <span v-if="!teamModeSides.bottom.players[1].isBot" class="member-name" :title="displayName(teamModeSides.bottom.players[1])">{{ displayName(teamModeSides.bottom.players[1]) }}</span>
                <BotHoverCard
                  v-if="teamModeSides.bottom.players[1].isBot"
                  :username="teamModeSides.bottom.players[1].username"
                  :rating="teamModeSides.bottom.players[1].ratingBefore"
                >
                  <span class="bot-badge tiny">
                    {{ displayName(teamModeSides.bottom.players[1]) }}
                  </span>
                </BotHoverCard>
                <span v-if="!teamModeSides.bottom.players[1].isGuest" class="member-rating mono">({{ teamModeSides.bottom.players[1].ratingBefore }})</span><span v-else class="badge">{{ i18n.locale === 'en' ? 'Guest' : 'Гость' }}</span>
                <span v-if="roleOf(teamModeSides.bottom.players[1]) === 'me'" class="member-role me">{{ i18n.locale === 'en' ? 'You' : 'Вы' }}</span>
                <span v-else-if="roleOf(teamModeSides.bottom.players[1]) === 'partner'" class="member-role partner">{{ i18n.locale === 'en' ? 'Partner' : 'Напарник' }}</span>
                <span v-if="isPlayerTurn(teamModeSides.bottom.players[1].userId)" class="turn-chip">
                  <span class="turn-dot"></span> {{ i18n.locale === 'en' ? 'Turn' : 'Ходит' }}
                </span>
              </div>
            </div>
          </div>
        </div>

        <!-- Bughouse: own board first; partner sees their own colour below. -->
        <div v-else v-for="bc in boardsConfig" :key="bc.index" data-board-column class="bughouse-board-col"
          :class="{ 'my-board': isParticipant && myBoard === bc.index, 'partner-board': isParticipant && myBoard !== bc.index, 'partner-collapsed': !partnerExpanded }">
          <div class="board-top-info">
            <strong>{{ isParticipant ? (myBoard === bc.index ? i18n.t.bughouse.yourBoard : i18n.t.bughouse.partnerBoard) : `${i18n.t.bughouse.board} ${bc.index + 1}` }}</strong>
            <span v-if="state.status === 'active'" class="badge board-status" :class="{ on: myTurnOn(bc.index) }" role="status">{{ boardStatus(bc.index) }}</span>
            <button v-if="myBoard === bc.index && selectedDrop" class="small ghost" :title="i18n.t.bughouse.dropHint" @click="selectedDrop = null">{{ i18n.t.bughouse.cancel }}</button>
            <button v-if="myBoard === bc.index && state.status === 'active' && state.botPacing?.pauseAllowed" class="small" :disabled="pauseBusy" @click="toggleGamePause">{{ state.botPacing.paused ? (i18n.locale === 'en' ? 'Resume' : 'Продолжить') : (i18n.locale === 'en' ? 'Pause' : 'Пауза') }}</button>
            <button v-if="isParticipant && myBoard !== bc.index" class="small ghost partner-toggle" :aria-expanded="partnerExpanded" @click="partnerExpanded = !partnerExpanded">{{ partnerExpanded ? i18n.t.bughouse.collapse : i18n.t.bughouse.expand }}</button>
          </div>
          <div class="bughouse-seat" :class="{ 'seat-active': state.status === 'active' && !state.botPacing?.paused && state.turns[bc.index] === otherColor(viewedColor(bc.index)) }">
            <span :title="boardPlayerName(bc.index, otherColor(viewedColor(bc.index)))">{{ boardPlayerName(bc.index, otherColor(viewedColor(bc.index))) }}</span>
            <div class="side-clock-group">
              <MaterialBalance :fen="fenOf(bc.index)" :color="otherColor(viewedColor(bc.index))" :pockets="[pocketOfBoard(bc.index, 'w'), pocketOfBoard(bc.index, 'b')]" />
              <strong v-if="state.timeControl.kind === 'clock'" class="mono"><ClockDisplay :read="() => clockMs(bc.index, otherColor(viewedColor(bc.index)))" /></strong>
            </div>
          </div>
          <span class="pocket-label dim">{{ i18n.t.bughouse.opponentPocket }}</span>
          <PocketBar v-if="pocketOfBoard(bc.index, otherColor(viewedColor(bc.index)))"
            :pocket="pocketOfBoard(bc.index, otherColor(viewedColor(bc.index)))!" :color="otherColor(viewedColor(bc.index))" :interactive="false" :selected="null" :label="i18n.t.bughouse.opponentPocket" />
          <div class="board-frame">
            <ChessBoard :ref="(el) => setBughouseBoard(bc.index, el)"
              :assist="canDraw ? arrows[bc.index] : undefined" :fen="fenOf(bc.index)" :orientation="orientationOf(bc.index)"
              :movable-color="movableOn(bc.index)" :can-premove="canPremoveOn(bc.index)" :dests="destsByBoard[bc.index]"
              :check-square="checkByBoard[bc.index]" :last-move="lastMoveOf(bc.index)"
              :drop-piece="myTurnOn(bc.index) ? selectedDrop : null"
              :drop-dests="myTurnOn(bc.index) && selectedDrop ? state.legalDrops?.[bc.index]?.[selectedDrop] ?? [] : []"
              :coordinates="false"
              :clock-remaining-ms="bc.index === 0 ? animationClock0 : animationClock1"
              @move="onMove(bc.index, $event)" @drop="onDrop(bc.index, $event)"
              @cancel-drop="selectedDrop = null" @premove-set="playMoveSound" />
            <!-- Набортный выбор превращения (стандарт Lichess) -->
            <div
              v-if="promoDialog && promoDialog.board === bc.index"
              class="promotion-backdrop"
              @click="cancelPromotion(bc.index)"
            >
              <div
                class="promotion-column"
                :style="promotionColumnStyle(bc.index)"
                @click.stop
              >
                <button
                  v-for="t in ['q', 'n', 'r', 'b']"
                  :key="t"
                  type="button"
                  class="promo-square-btn"
                  :title="promoPieceName(t)"
                  :aria-label="`Превратить в: ${promoPieceName(t)}`"
                  @click="choosePromotion(t as PieceType)"
                >
                  <img
                    :src="`/pieces/cburnett/${promoColor(bc.index)}${t.toUpperCase()}.svg`"
                    :alt="promoPieceName(t)"
                  />
                </button>
              </div>
            </div>
          </div>
          <span class="pocket-label dim">{{ isParticipant ? (myBoard === bc.index ? i18n.t.bughouse.yourPocket : i18n.t.bughouse.partnerPocket) : i18n.t.bughouse.yourPocket }}</span>
          <PocketBar v-if="pocketOfBoard(bc.index, viewedColor(bc.index))"
            :pocket="pocketOfBoard(bc.index, viewedColor(bc.index))!" :color="viewedColor(bc.index)"
            :interactive="myTurnOn(bc.index)" :selected="myBoard === bc.index ? selectedDrop : null" :label="myBoard === bc.index ? i18n.t.bughouse.yourPocket : i18n.t.bughouse.partnerPocket"
            @select="selectedDrop = $event" @drag="dragPocket(bc.index, $event)" />
          <div class="bughouse-seat" :class="{ 'seat-active': state.status === 'active' && !state.botPacing?.paused && state.turns[bc.index] === viewedColor(bc.index) }">
            <span :title="boardPlayerName(bc.index, viewedColor(bc.index))">{{ boardPlayerName(bc.index, viewedColor(bc.index)) }}</span>
            <div class="side-clock-group">
              <MaterialBalance :fen="fenOf(bc.index)" :color="viewedColor(bc.index)" :pockets="[pocketOfBoard(bc.index, 'w'), pocketOfBoard(bc.index, 'b')]" />
              <strong v-if="state.timeControl.kind === 'clock'" class="mono"><ClockDisplay :read="() => clockMs(bc.index, viewedColor(bc.index))" /></strong>
            </div>
          </div>
          <AssistControls v-if="canDraw && (!compactLayout || bc.index === myBoard || partnerExpanded)"
            :assist="arrows[bc.index]" />
        </div>
      </section>

      <!-- Боковая панель: Чат + Статус -->
      <aside class="game-sidebar">
    <!-- Верхняя информационная плашка -->
    <header class="game-topbar panel">
      <div class="game-title-group">
        <router-link to="/" class="back-link" :title="i18n.locale === 'en' ? 'Back to tables' : 'К столам'">
          <AppIcon name="arrow-left" :size="14" /> {{ i18n.locale === 'en' ? 'Tables' : 'Столы' }}
        </router-link>
        <h1>
          {{ modeLabel(state.mode, i18n.locale) }}
        </h1>
        <span class="badge mono">{{ timeControlLabel(state.timeControl) }}</span>
        <GameViewers v-if="state.status === 'active'" :game-id="gameId" :inline="viewersInHeader" />
        <span class="badge">{{ ratingLabel(state, i18n.locale) }}</span>
        <span v-if="state.savingResult" class="badge" role="status">{{ i18n.locale === 'en' ? 'Saving result…' : 'Сохраняем результат…' }}</span>
        <span v-if="state.status === 'active'" class="badge on">{{ i18n.locale === 'en' ? 'Live' : 'В игре' }}</span>
        <span v-else class="badge">{{ state.result }}</span>
        <span v-if="!isParticipant" class="badge dim">{{ i18n.locale === 'en' ? 'Spectating' : 'Режим зрителя' }}</span>
        <span v-if="state.status === 'active' && firstMoveSec !== null" class="badge first-move-chip" :class="{ urgent: firstMoveSec <= 10 }">
          <AppIcon name="clock" :size="13" /> {{ i18n.locale === 'en' ? `First move: ${firstMoveSec}s` : `Первый ход: ${firstMoveSec} с` }}
        </span>
      </div>

      <div class="game-topbar-actions">
        <MyTableGameHost />
        <button v-if="state.status !== 'active'" ref="resultsTrigger" type="button" class="small ghost" aria-haspopup="dialog"
          @click="reopenResults">
          {{ i18n.locale === 'en' ? 'Standings' : 'Итоги' }}
        </button>
        <button v-if="canViewArchive && state.status !== 'active'" class="small" @click="showReplay = true">
          <AppIcon name="play" :size="13" /> {{ i18n.locale === 'en' ? 'Replay Game' : 'Смотреть партию' }}
        </button>
        <button v-if="isParticipant && state.status === 'active'" class="danger small" @click="resign">
          {{ resignPending ? (i18n.locale === 'en' ? 'Confirm team resignation' : 'Подтвердить сдачу команды') : i18n.t.game.resignBtn }}
        </button>
        <button v-if="resignPending && state.status === 'active'" class="small ghost" @click="resignPending = false">{{ i18n.locale === 'en' ? 'Cancel' : 'Отмена' }}</button>
        <button v-if="canViewArchive && state.status !== 'active' && state.mode === 'team'" class="small brass" @click="analyzeOnLichess(0)">
          <AppIcon name="external" :size="13" /> {{ i18n.t.game.lichessAnalysis }}
        </button>
      </div>
    </header>
        <!-- Панель статуса / очереди -->
        <div v-if="state.mode !== 'bughouse' && state.status === 'active'" class="panel queue-panel">
          <div class="panel-head queue-head">
            <h3>{{ i18n.locale === 'en' ? 'Turn order' : 'Очередь ходов' }}</h3>
          </div>
          <div class="panel-body queue-body">
            <div class="queue-explain">
              <div class="queue-list">
                <div
                  v-for="(p, idx) in orderedTurnParticipants"
                  :key="p.userId"
                  class="queue-item"
                  :class="[roleOf(p), { current: isPlayerTurn(p.userId) }]"
                >
                  <span class="queue-dot" :class="{ on: isPlayerTurn(p.userId) }"></span>
                  <span class="queue-order mono dim">{{ idx + 1 }}</span>
                  <span
                    class="queue-color-tag"
                    :class="p.color"
                    :title="p.color === 'w' ? (i18n.locale === 'en' ? 'White' : 'Белые') : (i18n.locale === 'en' ? 'Black' : 'Чёрные')"
                  >
                    <span class="color-disc" :class="p.color"></span>
                    <span class="color-name">{{ p.color === 'w' ? (i18n.locale === 'en' ? 'Wh' : 'Бел') : (i18n.locale === 'en' ? 'Bl' : 'Чер') }}</span>
                  </span>
                  <BotHoverCard v-if="p.isBot" :username="p.username" :rating="p.ratingBefore">
                    <span class="queue-name">{{ displayName(p) }}</span>
                  </BotHoverCard>
                  <span v-else class="queue-name">{{ displayName(p) }}</span>
                  <span v-if="roleOf(p) === 'me'" class="queue-role me">{{ i18n.locale === 'en' ? 'You' : 'Вы' }}</span>
                  <span v-else-if="roleOf(p) === 'partner'" class="queue-role partner">{{ i18n.locale === 'en' ? 'Partner' : 'Напарник' }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <AssistControls v-if="canDraw && state.mode !== 'bughouse'" :assist="arrows[0]" sidebar
          :external-pen="showMobileTeamTurn" />
        <MatchChat
          v-if="isPlaying && !drawerChat && state.mode !== 'bughouse'"
          ref="chatPanel"
          v-model="chatText"
          :messages="chat"
          :drawer="false"
          :open="true"
          :unread="0"
          @send="sendChat"
        />

        <!-- Просмотр матча: анализ и тот же адаптивный чат. -->
        <template v-if="!isPlaying">
          <div class="panel opening-panel">
            <div class="panel-head">
              <div class="opening-head-title">
                <AppIcon name="book-open" :size="15" />
                <h3>{{ state.mode === 'bughouse' ? (i18n.locale === 'en' ? 'Both boards' : 'Обзор двух досок') : (i18n.locale === 'en' ? 'Opening & Analysis' : 'Дебют и анализ') }}</h3>
              </div>
              <div class="opening-badges">
                <span v-if="state.mode === 'team' && state.startLayout !== 'shuffled'" class="eco-badge mono">{{ recognizedOpening.eco }}</span>
                <span
                  v-if="state.mode === 'team' && state.startLayout !== 'shuffled'"
                  class="stage-badge"
                  :class="currentAnalysis.isEndgame ? 'middlegame' : recognizedOpening.stage"
                >
                  {{
                    currentAnalysis.isEndgame
                      ? (i18n.locale === 'en' ? 'Endgame' : currentAnalysis.positionPlan.structureNameRu)
                      : (recognizedOpening.stage === 'theory' ? (i18n.locale === 'en' ? (recognizedOpening.stageLabelEn || 'Theory') : recognizedOpening.stageLabelRu) : (i18n.locale === 'en' ? 'Middlegame' : currentAnalysis.positionPlan.structureNameRu))
                  }}
                </span>
                <span
                  v-if="state.mode === 'team' && state.startLayout !== 'shuffled'"
                  class="eval-pill mono"
                  :class="{
                    'eval-w': currentAnalysis.scoreCp > 35,
                    'eval-b': currentAnalysis.scoreCp < -35,
                    'eval-eq': Math.abs(currentAnalysis.scoreCp) <= 35
                  }"
                  :title="`Eval: ${currentAnalysis.evalText} (${currentAnalysis.verdictRu})`"
                >
                  {{ currentAnalysis.evalText }}
                </span>
              </div>
            </div>

            <div class="panel-body opening-body">
              <p v-if="state.startLayout === 'shuffled'" class="dim">{{ i18n.locale === 'en' ? 'This match started from a shuffled position. Standard opening names do not apply.' : 'Партия началась со случайной позиции. Названия стандартных дебютов здесь не применимы.' }}</p>
              <template v-else-if="state.mode === 'team'">
                <!-- Оценка позиции и шкала перевеса -->
                <div class="eval-section">
                  <div class="eval-bar-track" :title="`Шансы сторон: белые ${currentAnalysis.evalPercent}% / чёрные ${100 - currentAnalysis.evalPercent}%`">
                    <div class="eval-bar-fill white" :style="{ width: `${currentAnalysis.evalPercent}%` }"></div>
                    <div class="eval-bar-fill black" :style="{ width: `${100 - currentAnalysis.evalPercent}%` }"></div>
                  </div>
                  <div class="eval-meta-row">
                    <span class="eval-verdict-text dim">{{ currentAnalysis.verdictRu }}</span>

                  </div>
                </div>

                <!-- Развитие фигур -->
                <div
                  v-if="movesSanHistory.length > 0"
                  class="development-row"
                  :title="currentAnalysis.development.complete ? 'Фигуры развиты, короли в безопасности — дальше план по структуре' : `Не выведены: ${[...currentAnalysis.development.whiteUndeveloped, ...currentAnalysis.development.blackUndeveloped].join(', ')}`"
                >
                  <span class="dim small-label">{{ i18n.locale === 'en' ? 'Development:' : 'Развитие:' }}</span>
                  <span class="mono dev-score">{{ currentAnalysis.development.whiteDeveloped }}/{{ currentAnalysis.development.whiteTotal }} — {{ currentAnalysis.development.blackDeveloped }}/{{ currentAnalysis.development.blackTotal }}</span>
                  <span class="dim tiny dev-summary">{{ currentAnalysis.development.summaryRu }}</span>
                </div>

                <!-- Название дебюта и варианта -->
                <details
                  class="opening-details"
                  :open="recognizedOpening.stage === 'theory' && !currentAnalysis.isEndgame"
                >
                  <summary class="dim small-label opening-summary">
                    {{ (recognizedOpening.stage === 'theory' && !currentAnalysis.isEndgame) ? (i18n.locale === 'en' ? 'Opening:' : 'Дебют:') : (i18n.locale === 'en' ? `Opening (${recognizedOpening.nameEn})` : `Дебют (${recognizedOpening.nameRu} — свернут)`) }}
                  </summary>
                  <div class="opening-name-block">
                    <h4 class="opening-title">{{ i18n.locale === 'en' && recognizedOpening.nameEn ? recognizedOpening.nameEn : recognizedOpening.nameRu }}</h4>
                    <p v-if="recognizedOpening.variationRu" class="opening-variation">
                      {{ recognizedOpening.variationRu }}
                    </p>
                    <span v-if="i18n.locale === 'ru'" class="opening-name-en dim mono">{{ recognizedOpening.nameEn }}</span>
                  </div>

                  <!-- Теоретические продолжения -->
                  <div v-if="recognizedOpening.continuations && recognizedOpening.continuations.length > 0 && recognizedOpening.stage === 'theory' && !currentAnalysis.isEndgame" class="continuations-block">
                    <span class="dim small-label">Варианты теории:</span>
                    <div class="continuation-chips">
                      <span
                        v-for="c in recognizedOpening.continuations"
                        :key="c.moveSan"
                        class="cont-chip"
                        :title="c.variationRu ? `${c.nameRu}: ${c.variationRu}` : c.nameRu"
                      >
                        <strong class="mono cont-move">{{ c.moveSan }}</strong>
                        <span v-if="c.variationRu" class="cont-var dim">{{ c.variationRu }}</span>
                      </span>
                    </div>
                  </div>
                </details>

                <!-- Сыгранные ходы партии -->
                <div v-if="recognizedOpening.playedMovesSan && recognizedOpening.playedMovesSan !== '—'" class="opening-moves-row">
                  <div class="moves-header-row">
                    <span class="dim small-label">Ходы партии:</span>
                    <span class="dim tiny mono">{{ movesSanHistory.length }} полуходов</span>
                  </div>
                  <div class="moves-history-box mono">
                    {{ recognizedOpening.playedMovesSan }}
                  </div>
                </div>

                <!-- Стратегический план -->
                <div class="opening-plan-box">
                  <span class="dim small-label">
                    {{ (recognizedOpening.stage === 'theory' && !currentAnalysis.isEndgame) ? 'План по дебюту:' : `План (${currentAnalysis.positionPlan.structureNameRu}):` }}
                  </span>
                  <p class="plan-text">
                    {{ (recognizedOpening.stage === 'theory' && !currentAnalysis.isEndgame) ? recognizedOpening.planRu : currentAnalysis.positionPlan.strategicPlanRu }}
                  </p>
                </div>
              </template>

              <template v-else-if="isCrazyhouse(state.mode)">
                <div class="opening-name-block"><h4 class="opening-title">{{ modeLabel(state.mode, i18n.locale) }}</h4>
                  <p class="opening-variation">{{ i18n.locale === 'en' ? 'One board with reserves' : 'Одна доска с резервом' }}</p></div>
                <div class="opening-plan-box"><p class="plan-text">{{ i18n.locale === 'en' ? 'Captured pieces become your colour and enter your reserve. A drop can defend check or deliver mate. Team partners share the reserve and alternate turns.' : 'Взятые фигуры меняют цвет и попадают в свой резерв. Дроп может защитить от шаха или поставить мат. В команде резерв общий, ходы партнёров чередуются.' }}</p>
                  <router-link to="/rules/crazyhouse">{{ i18n.locale === 'en' ? 'Crazyhouse rules and examples' : 'Правила и примеры Crazyhouse' }}</router-link></div>
              </template>
              <template v-else>
                <div class="watch-board-facts">
                  <section v-for="bc in boardsConfig" :key="bc.index" class="watch-board-fact" :data-watch-board="bc.index">
                    <h4>{{ i18n.locale === 'en' ? 'Board' : 'Доска' }} {{ bc.index + 1 }}</h4>
                    <p class="watch-board-players">{{ boardPlayerName(bc.index, 'w') }} · {{ boardPlayerName(bc.index, 'b') }}</p>
                    <p v-if="state.status === 'active'">{{ i18n.locale === 'en' ? 'To move:' : 'Ход:' }} {{ boardPlayerName(bc.index, state.turns[bc.index] ?? 'w') }}
                      <strong v-if="checkByBoard[bc.index]"> · {{ i18n.locale === 'en' ? 'Check' : 'Шах' }}</strong>
                    </p>
                    <p><strong>{{ i18n.locale === 'en' ? 'White reserve:' : 'Резерв белых:' }}</strong> {{ watchReserveText(bc.index, 'w') }}</p>
                    <p><strong>{{ i18n.locale === 'en' ? 'Black reserve:' : 'Резерв чёрных:' }}</strong> {{ watchReserveText(bc.index, 'b') }}</p>
                  </section>
                </div>
                <p class="dim watch-facts-note">{{ i18n.locale === 'en' ? 'Current position and reserves, not an engine evaluation. Transfers between boards can change threats immediately.' : 'Текущая позиция и резервы, не оценка движка. Передача фигур между досками может сразу изменить угрозы.' }}</p>
                <div class="opening-name-block">
                  <h4 class="opening-title">Багхаус (Шведские шахматы)</h4>
                  <p class="opening-variation">Две параллельные доски с дропами</p>
                </div>
                <div class="opening-plan-box">
                  <span class="dim small-label">Правила и тактика:</span>
                  <p class="plan-text">
                    Сбитая на одной доске фигура немедленно передается в карман напарника. Координируйте атаки и требуйте нужные фигуры для мата!
                  </p>
                </div>
              </template>
            </div>
          </div>

        </template>
      </aside>
    </div>

    <!-- Модальное окно завершения партии -->
    <div v-if="showResult && state.status !== 'active'" class="modal-backdrop" @click.self="closeResults">
      <div class="modal result-modal" role="dialog" aria-labelledby="classic-results-title" @keydown.esc.stop.prevent="closeResults">
        <div class="modal-head">
          <h2 id="classic-results-title">{{ i18n.locale === 'en' ? 'Game finished' : 'Партия завершена' }}</h2>
          <button ref="resultsClose" class="modal-close" type="button" :aria-label="i18n.locale === 'en' ? 'Close' : 'Закрыть'" @click="closeResults">
            <AppIcon name="close" :size="18" />
          </button>
        </div>

        <div v-if="stoppedDemo" class="modal-body">
          <p>{{ i18n.locale === 'en' ? 'The bot demo stopped because a public game is live.' : 'Демонстрация ботов остановлена. На главной можно посмотреть партию с игроками.' }}</p>
        </div>
        <div v-else class="modal-body">
          <div class="headline-box">
            <h3>{{ resultHeadline() }}</h3>
            <p v-if="gameId < 0 && !isParticipant" class="dim next-game-hint">{{ i18n.locale === 'en' ? 'Next auto-game starts automatically…' : 'Следующая автопартия начнётся автоматически…' }}</p>
          </div>

          <PrizeNotice v-if="isParticipant && state.status === 'finished' && !auth.user?.isGuest"
            place="result" :game-id="state.gameId" :analytics-public="state.analyticsPublic" />
          <MatchCard :game="{ ...state, id: state.gameId, startedAt: new Date(state.startedAt).toISOString(), endedAt: null }" :viewer-id="auth.user?.id" compact />
          <GuestReward v-if="auth.user?.isGuest && isParticipant && state.status === 'finished'" place="result" :game-id="gameId">
            <GuestNotice compact />
          </GuestReward>
          <router-link v-if="!canViewArchive && !(auth.user?.isGuest && isParticipant && state.status === 'finished')" class="button" :to="archiveLogin">{{ i18n.locale === 'en' ? 'Sign in or save account to view replays' : 'Войдите или сохраните аккаунт для просмотра архива' }}</router-link>
          <!-- Блок анализа партии -->
          <div v-if="canViewArchive" class="analysis-box">
            <div class="analysis-text">
              <h4>{{ i18n.locale === 'en' ? 'Game Analysis' : 'Анализ партии' }}</h4>
              <p class="dim small-hint">
                {{ hasPockets(state.mode) ? (isCrazyhouse(state.mode) ? (i18n.locale === 'en' ? 'Replay the game with reserves or download PGN.' : 'Пересмотрите партию с резервами или скачайте PGN.') : i18n.t.bughouse.replayHint) : (i18n.locale === 'en' ? 'Review the game, download PGN or open Lichess analysis.' : 'Пересмотрите партию, скачайте PGN или откройте анализ на Lichess.') }}
              </p>
            </div>
            <div class="analysis-buttons">
              <button class="primary" @click="showReplay = true">
                <AppIcon name="play" :size="15" /> {{ i18n.locale === 'en' ? 'Watch Game' : 'Смотреть партию' }}
              </button>
              <a :href="`/api/games/${gameId}/pgn?download=1`" class="button" download>
                <AppIcon name="download" :size="15" /> {{ i18n.t.game.downloadPgn }}
              </a>
              <button
                v-if="state.mode === 'team'"
                class="brass"
                :disabled="lichessBusy"
                @click="analyzeOnLichess(0)"
              >
                <AppIcon name="external" :size="14" />
                {{ lichessBusy ? (i18n.locale === 'en' ? 'Opening…' : 'Открываем…') : i18n.t.game.lichessAnalysis }}
              </button>

            </div>
          </div>
        </div>

        <div class="modal-foot">
          <RematchAction v-if="isParticipant && !state?.participants.some(p => p.isArchived)" :game-id="gameId" />
          <router-link to="/" class="button ghost">
            {{ i18n.t.game.backToLobby }}
          </router-link>
        </div>
      </div>
    </div>

    <!-- Плеер партии поверх -->
    <GameReplayModal
      v-if="showReplay"
      :game-id="gameId"
      :title="i18n.locale === 'en' ? `Match #${gameId}` : `Партия #${gameId}`"
      @close="showReplay = false"
    />
  </div>

  <div v-else class="game-loading-wrap">
    <div class="panel game-loading-panel">
      <h2>{{ error || (i18n.locale === 'en' ? `Connecting to game #${gameId}…` : `Подключение к партии #${gameId}…`) }}</h2>
      <p class="hint">{{ i18n.locale === 'en' ? (error ? 'Check the link or return to the tables.' : 'Waiting for the server. If it takes too long, try again or return to the tables.') : (error ? 'Проверьте ссылку или вернитесь к списку столов.' : 'Ожидаем ответ сервера. Если ожидание затянулось, повторите попытку или вернитесь к столам.') }}</p>
      <router-link v-if="error && !canViewArchive" class="button small" :to="archiveLogin">{{ i18n.locale === 'en' ? 'Open archive after signing in' : 'Войти для просмотра архива' }}</router-link>
      <router-link class="button ghost small" to="/">{{ i18n.locale === 'en' ? 'Tables' : 'К столам' }}</router-link>
      <button class="brass small" @click="requestWatch(3)">
        <AppIcon name="refresh" :size="14" /> {{ i18n.locale === 'en' ? 'Try again' : 'Повторить' }}
      </button>
    </div>
  </div>
</template>

<style scoped>
@media (min-width: 1025px) {
  .game-topbar, .game-topbar-actions { flex-direction: column; align-items: stretch; }
  .game-topbar-actions button { width: 100%; }
  .team-board-wrapper { max-width: min(100%, calc(100dvh - 145px)); }
}
@media (max-width: 1024px) {
  .game-sidebar { display: contents !important; }
  .game-topbar { grid-row: 1; }
}

.rematch-invite { display:flex; flex-wrap:wrap; align-items:center; gap:12px; padding:14px; margin-bottom:12px; }
.pacing-explanation { margin: 0 0 12px; color: var(--text-muted, #959595); font-size: 0.9rem; }
.board-status { white-space: normal; text-align: center; font-size: 0.75rem; max-width: 220px; }
.bughouse-help { display: flex; align-items: center; gap: 16px; padding: 14px 18px; margin: 12px 0; }
.bughouse-help p { margin: 4px 0 0; font-size: 14px; }
.bughouse-help a, .bughouse-help button { flex-shrink: 0; }
.bughouse-seat { display: flex; justify-content: space-between; align-items: center; gap: 8px; min-height: 36px; padding: 5px 10px; background: var(--surface-2); border-radius: var(--r-s); }
.bughouse-seat span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bughouse-seat strong { font-size: 21px; }
.bughouse-seat.seat-active { background: var(--accent-soft); box-shadow: inset 3px 0 var(--accent); }
.pocket-label { font-size: 12px; padding: 0 5px; }
.drop-hint { font-size: 12px; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.partner-toggle { display: none; }
@media (max-width: 900px) {
  .partner-toggle { display: inline-flex; }
  .partner-collapsed.partner-board .board-frame { max-width: 190px; }
  .partner-collapsed.partner-board { opacity: .92; }
  .bughouse-help { flex-wrap: wrap; gap: 8px; }
  .bughouse-help > div { flex-basis: 100%; }
}

.game-loading-wrap {
  display: flex;
  justify-content: center;
  align-items: center;
  min-height: 50vh;
}

.game-loading-panel {
  text-align: center;
  padding: 32px 40px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}
:global(main.page:has(.game-page)) {
  padding-top: 6px;
  padding-bottom: 6px;
}

.game-page {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 0;
  width: 100%;
}

:global(main.page:has(.game-page.bughouse)) {
  max-width: 1760px;
  padding-left: 14px;
  padding-right: 14px;
}

.game-page.bughouse {
  max-width: 1720px;
  margin: 0 auto;
  width: 100%;
}

.game-page.bughouse .game-layout {
  grid-template-columns: minmax(0, 1fr) 290px;
  gap: 16px;
}

.game-topbar {
  padding: var(--gap-xs) var(--gap-s);
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  container-type: inline-size;
  min-height: 38px;
  width: 100%;
  box-sizing: border-box;
}

.game-title-group {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.back-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--ink-3);
  font-weight: 500;
  margin-right: 4px;
}
.back-link:hover {
  color: var(--ink);
  text-decoration: none;
  border-color: transparent;
}

.game-title-group h1 {
  font-size: 17px;
  margin: 0;
}

.first-move-chip {
  background: color-mix(in srgb, var(--accent) 15%, var(--surface-2));
  color: var(--accent-2);
  border: 1px solid var(--accent-2);
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.first-move-chip.urgent {
  background: color-mix(in srgb, var(--warn, #e5a50a) 18%, var(--surface-2));
  color: var(--warn, #e5a50a);
  border-color: var(--warn, #e5a50a);
  animation: pulse-warn 1s ease-in-out infinite alternate;
}

.first-move-banner {
  padding: 8px 14px;
  display: flex;
  align-items: center;
  gap: 8px;
  background: color-mix(in srgb, var(--accent) 10%, var(--surface-inset));
  border: 1px solid var(--accent-2);
  color: var(--ink);
  font-size: 13px;
  border-radius: var(--r-m);
}

@keyframes pulse-warn {
  from { opacity: 0.8; }
  to { opacity: 1; }
}

.game-topbar-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.game-layout {
  display: grid;
  grid-template-columns: minmax(0, var(--board-height-limit, 1fr)) 300px;
  justify-content: center;
  gap: var(--section-gap);
  align-items: start;
  width: 100%;
}
@media (max-width: 1024px) {
  .game-layout,
  .game-page.bughouse .game-layout {
    grid-template-columns: 1fr;
  }
}

/* ================= 2x2 ОДНА ДОСКА ================= */
.team-board-wrapper {
  width: 100%;
  max-width: min(100%, calc(100dvh - 145px));
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.team-board-wrapper.with-reserve {
  container-type: inline-size;
  max-width: min(100%, max(300px, calc(100dvh - 400px)));
}
@media (max-width: 1024px) { .team-board-wrapper.with-reserve { max-width: 100%; } }
/* 1×1: the grid follows the board size instead of leaving empty gutters
   around a board capped at viewport height minus 400 px. */
.game-page.crazyhouse .team-board-wrapper.with-reserve { max-width: 100%; margin: 0; }
.game-page.crazyhouse .team-players-bar { grid-template-columns: minmax(0, 1fr) auto; padding-inline: 6px; border: 0; border-radius: var(--r-s); }
@media (min-width: 1025px) {
  .game-page.crazyhouse { max-width: calc(max(440px, 100dvh - 250px) + 274px); margin-inline: auto; }
  .game-page.crazyhouse .game-layout { grid-template-columns: minmax(0, 1fr) 260px; }
}
@container (max-width: 440px) {
  .member-rating, .slot-num, .turn-chip { display: none; }
}
.member-pill.compact :deep(.bot-hover-trigger) { min-width: 0; flex-shrink: 1; }
.member-pill.compact :deep(.bot-badge) { display: block; overflow: hidden; text-overflow: ellipsis; }

.team-players-bar {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: var(--gap-xs);
  height: 38px;
  min-height: 38px;
  padding: 0 8px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--r-m);
  box-sizing: border-box;
}

.team-slot {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.team-slot.left {
  grid-column: 1;
  justify-content: flex-start;
}

.team-slot.right {
  grid-column: 3;
  justify-content: flex-end;
}

.member-pill.compact {
  min-width: 0;
  overflow: hidden;
  height: 28px;
  padding: 0 8px;
  font-size: 12px;
  border-radius: var(--r-s);
  max-width: 100%;
  white-space: nowrap;
}

.member-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.member-role { flex-shrink: 0; }

.slot-num {
  font-size: 10px;
  font-weight: 700;
  color: var(--ink-3);
  background: color-mix(in srgb, var(--ink) 10%, transparent);
  border-radius: 50%;
  width: 16px;
  height: 16px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.clock-display.center {
  grid-column: 2;
  grid-row: 1;
  height: 32px;
  line-height: 32px;
  padding: 0 14px;
  min-width: 86px;
  font-size: 18px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.team-members {
  display: flex;
  gap: var(--gap-xs);
  flex-wrap: wrap;
  flex: 1;
}

.member-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  background: var(--surface-inset);
  border: 1px solid var(--line);
  border-radius: var(--r-s);
  font-size: 13px;
  transition: background var(--t-fast), border-color var(--t-fast), box-shadow var(--t-fast);
}

/* Роли игроков */
.member-rating {
  font-size: 12px;
  color: var(--ink-3);
}

.member-pill.me .member-rating {
  color: var(--ink-2);
}

.member-pill.me {
  border-color: var(--accent-2);
  background: color-mix(in srgb, var(--accent) 12%, var(--surface));
  font-weight: 600;
}

.member-pill.partner {
  border-style: dashed;
  border-color: var(--felt-2);
  background: color-mix(in srgb, var(--felt) 9%, var(--surface));
}

.member-pill.opponent {
  opacity: 0.9;
}

/* Чья очередь */
.member-pill.active-turn {
  border-color: var(--accent);
  background: var(--accent-soft);
  box-shadow: inset 0 0 0 1px var(--accent-2);
}

.member-role {
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  padding: 1px 5px;
  border-radius: var(--r-xs);
  white-space: nowrap;
}

.member-role.me {
  color: var(--accent-ink);
  background: var(--accent);
}

.member-role.partner {
  color: var(--felt-ink);
  background: var(--felt-2);
}

.turn-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  background: var(--accent);
  color: var(--accent-ink);
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  padding: 2px 6px;
  border-radius: var(--r-xs);
  white-space: nowrap;
}

.turn-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}

.clock-display {
  font-size: 18px;
  font-weight: 700;
  padding: 2px 10px;
  border-radius: var(--r-s);
  background: var(--surface-inset);
  border: 1px solid var(--line);
  min-width: 78px;
  height: 30px;
  line-height: 30px;
  text-align: center;
  box-sizing: border-box;
}

.clock-display.running {
  background: var(--accent-soft);
  border-color: var(--accent-2);
  color: var(--accent);
  box-shadow: 0 0 8px color-mix(in srgb, var(--accent-2) 25%, transparent);
}

.board-frame {
  width: 100%;
  aspect-ratio: 1;
  position: relative;
}

/* ================= БАГХАУС ================= */
.boards-container.two-boards {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
  width: 100%;
}
@media (max-width: 900px) {
  .boards-container.two-boards {
    grid-template-columns: 1fr;
  }
}

.bughouse-board-col {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.bughouse-board-col .board-wrap,
.bughouse-board-col .board-frame {
  max-width: min(100%, calc(100dvh - 240px));
  margin: 0 auto;
}

.bughouse-board-col.my-board {
  padding: 6px;
  border-radius: var(--r-m);
  background: color-mix(in srgb, var(--accent) 6%, transparent);
  box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--accent) 40%, transparent);
}

.board-top-info {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 2px 4px;
}

.board-number-badge {
  font-weight: 700;
  font-size: 13px;
}

.bughouse-clocks-bar {
  display: flex;
  justify-content: space-between;
  padding: 6px 12px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--r-s);
  font-size: 13.5px;
}

.b-clock-side {
  display: flex;
  gap: 6px;
  align-items: center;
}

.clock-active {
  color: var(--accent-2);
  font-weight: 700;
}

/* ================= САЙДБАР ================= */
.game-sidebar {
  --panel-pad: var(--gap-s);
  display: flex;
  flex-direction: column;
  gap: 8px;
  position: relative;
  height: 100%;
  min-height: 100%;
  box-sizing: border-box;
}

.queue-panel {
  flex: none;
  margin: 0;
}

.queue-head {
  padding: var(--gap-xs) var(--panel-pad);
  min-height: 26px;
  display: flex;
  align-items: center;
}

.queue-head h3 {
  font-size: 11.5px;
  margin: 0;
  font-weight: 700;
  letter-spacing: 0.03em;
  text-transform: uppercase;
  color: var(--ink-2);
}

.queue-body {
  padding: var(--gap-xs) var(--panel-pad);
  display: flex;
  flex-direction: column;
}

.queue-list {
  display: flex;
  flex-direction: column;
  gap: var(--gap-xxs);
  margin: 0;
}

.queue-item {
  display: flex;
  align-items: center;
  flex-wrap: nowrap;
  height: 28px;
  min-height: 28px;
  max-height: 28px;
  padding: 0 8px;
  gap: 6px;
  box-sizing: border-box;
  white-space: nowrap;
  overflow: hidden;
  background: var(--surface-inset);
  border: 1px solid var(--line);
  border-radius: var(--r-s);
  font-size: 12px;
  transition: background-color 0.15s ease, border-color 0.15s ease;
}

.queue-order {
  font-size: 10.5px;
  font-weight: 700;
  width: 10px;
  text-align: center;
  flex-shrink: 0;
  opacity: 0.7;
}

.queue-color-tag {
  display: inline-flex;
  align-items: center;
  gap: var(--gap-xxs);
  padding: 1px 5px;
  border-radius: var(--r-xs);
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  flex-shrink: 0;
  line-height: 1.2;
}

.queue-color-tag .color-disc {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
}

.queue-color-tag.w {
  background: #fdfaf3;
  color: #1d1b16;
  border: 1px solid #c9c0a6;
}
.queue-color-tag.w .color-disc {
  background: #ffffff;
  border: 1px solid #999;
}

.queue-color-tag.b {
  background: #22201c;
  color: #f3efe6;
  border: 1px solid #14120f;
}
.queue-color-tag.b .color-disc {
  background: #111111;
  border: 1px solid #555;
}

.queue-item .bot-hover-trigger {
  display: inline-flex;
  min-width: 0;
  flex: 1 1 0;
  overflow: hidden;
}

.queue-name {
  flex: 1 1 0;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
}

.queue-role {
  flex-shrink: 0;
  font-size: 9.5px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  padding: 1px 4px;
  border-radius: var(--r-xs);
  white-space: nowrap;
  line-height: 1.2;
}

.queue-role.me {
  color: var(--accent-ink);
  background: var(--accent);
}

.queue-role.partner {
  color: var(--felt-ink);
  background: var(--felt-2);
}

.queue-item.me {
  border-color: var(--accent-2);
  background: color-mix(in srgb, var(--accent) 8%, var(--surface-inset));
}

.queue-item.partner {
  border-style: dashed;
  border-color: var(--felt-2);
}

.queue-item.current {
  border-color: var(--accent);
  border-left: 3px solid var(--accent);
  background: color-mix(in srgb, var(--accent) 15%, var(--surface-inset));
  box-shadow: 0 0 0 1px var(--accent-2);
}

.queue-item.current .queue-name {
  font-weight: 600;
  color: var(--ink);
}

.queue-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ink-4, #555);
  flex-shrink: 0;
}
.queue-dot.on {
  background: var(--ok, #22c55e);
  box-shadow: 0 0 6px var(--ok, #22c55e);
}

/* ================= ПАНЕЛЬ ДЕБЮТА (В РЕЖИМЕ ПРОСМОТРА) ================= */
.opening-panel {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 190px;
}

.opening-head-title {
  display: flex;
  align-items: center;
  gap: 6px;
}

.opening-badges {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.eco-badge {
  font-size: 11px;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: var(--r-xs);
  background: color-mix(in srgb, var(--accent) 18%, transparent);
  color: var(--accent);
  border: 1px solid color-mix(in srgb, var(--accent) 35%, transparent);
}

.stage-badge {
  font-size: 10.5px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: var(--r-xs);
}

.stage-badge.theory {
  background: color-mix(in srgb, var(--ok) 18%, transparent);
  color: var(--ok);
  border: 1px solid color-mix(in srgb, var(--ok) 35%, transparent);
}

.stage-badge.middlegame {
  background: color-mix(in srgb, var(--accent) 15%, transparent);
  color: var(--accent);
  border: 1px solid color-mix(in srgb, var(--accent) 30%, transparent);
}

.stage-badge.start {
  background: var(--surface-3);
  color: var(--ink-2);
}

.eval-pill {
  font-size: 11px;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: var(--r-xs);
  transition: all 0.2s ease;
}

.eval-pill.eval-w {
  background: color-mix(in srgb, var(--ok) 20%, transparent);
  color: var(--ok);
  border: 1px solid color-mix(in srgb, var(--ok) 40%, transparent);
}

.eval-pill.eval-b {
  background: color-mix(in srgb, var(--accent) 20%, transparent);
  color: var(--accent);
  border: 1px solid color-mix(in srgb, var(--accent) 40%, transparent);
}

.eval-pill.eval-eq {
  background: var(--surface-3);
  color: var(--ink-2);
  border: 1px solid var(--line);
}

/* Шкала и оценка позиции */
.eval-section {
  display: flex;
  flex-direction: column;
  gap: 5px;
  background: var(--surface-2);
  padding: 7px 9px;
  border-radius: var(--r-s);
  border: 1px solid var(--line);
}

.eval-bar-track {
  display: flex;
  height: 5px;
  width: 100%;
  border-radius: var(--r-xs);
  overflow: hidden;
  background: var(--surface-3);
}

.eval-bar-fill {
  height: 100%;
  transition: width 0.25s ease-out;
}

.eval-bar-fill.white {
  background: #ffffff;
}

.eval-bar-fill.black {
  background: #2b2b2b;
}

.eval-meta-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.eval-verdict-text {
  font-size: 11px;
  font-weight: 600;
  color: var(--ink-2);
}

.material-badge {
  font-size: 10.5px;
  font-weight: 700;
  padding: 0 5px;
  border-radius: var(--r-xs);
}

.material-badge.mat-w {
  background: #ffffff;
  color: #111111;
}

.material-badge.mat-b {
  background: #222222;
  color: #ffffff;
  border: 1px solid #444444;
}

.opening-body {
  padding: var(--panel-pad);
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow-y: auto;
}

.opening-name-block {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.opening-title {
  font-size: 14.5px;
  font-weight: 700;
  color: var(--ink);
  margin: 0;
  line-height: 1.3;
}

.opening-variation {
  font-size: 12px;
  font-weight: 600;
  color: var(--accent);
  margin: 0;
}

.opening-name-en {
  font-size: 11px;
  color: var(--ink-3);
}

/* Ветки теории */
.continuations-block {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.continuation-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.cont-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  background: var(--surface-2);
  border: 1px solid var(--line);
  padding: 2px 7px;
  border-radius: var(--r-xs);
  font-size: 11px;
  cursor: default;
}

.cont-move {
  color: var(--accent);
  font-weight: 700;
}

.cont-var {
  font-size: 10px;
  color: var(--ink-3);
  max-width: 140px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* Ходы партии */
.opening-moves-row {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.moves-header-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.moves-history-box {
  background: var(--surface-2);
  border: 1px solid var(--line);
  border-radius: var(--r-s);
  padding: 6px 8px;
  font-size: 11.5px;
  line-height: 1.45;
  color: var(--ink-2);
  max-height: 90px;
  overflow-y: auto;
  word-break: break-word;
}

.small-label {
  font-size: 10.5px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  font-weight: 600;
}

.development-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
  flex-wrap: wrap;
  background: var(--surface-2);
  border: 1px solid var(--line);
  border-radius: var(--r-s);
  padding: 6px 10px;
  cursor: help;
}

.dev-score {
  font-size: 12px;
  font-weight: 700;
  color: var(--accent-2);
}

.dev-summary {
  flex-basis: 100%;
  font-size: 11px;
  line-height: 1.4;
  text-transform: none;
  letter-spacing: 0;
  font-weight: 400;
}

.opening-details {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.opening-summary {
  cursor: pointer;
  list-style: none;
}

.opening-summary::-webkit-details-marker {
  display: none;
}

.opening-summary::before {
  content: '▸ ';
}

.opening-details[open] .opening-summary::before {
  content: '▾ ';
}

.opening-plan-box {
  display: flex;
  flex-direction: column;
  gap: 4px;
  background: var(--surface-2);
  padding: 8px 10px;
  border-radius: var(--r-s);
  border: 1px solid var(--line);
}

.plan-text {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.45;
  color: var(--ink-2);
}

.promotion-backdrop {
  position: absolute;
  inset: 0;
  z-index: 35;
  background: rgba(0, 0, 0, 0.45);
  border-radius: var(--r-s);
  backdrop-filter: blur(2px);
  cursor: pointer;
}

.promotion-column {
  background: var(--surface);
  border: 2px solid var(--accent);
  border-radius: var(--r-s);
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.7);
  overflow: hidden;
}

.promo-square-btn {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 4px;
  margin: 0;
  border: none;
  background: transparent;
  cursor: pointer;
  transition: background-color 0.12s ease, transform 0.1s ease;
  border-radius: 0;
}

.promo-square-btn:hover,
.promo-square-btn:focus-visible {
  background: color-mix(in srgb, var(--accent) 30%, transparent);
  outline: none;
}

.promo-square-btn img {
  width: 86%;
  height: 86%;
  object-fit: contain;
  pointer-events: none;
  filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.35));
}

.result-modal {
  max-width: 600px;
}

.result-modal .guest-notice { margin-bottom: 0; }

.headline-box {
  text-align: center;
  padding: 12px;
  background: var(--surface-inset);
  border-radius: var(--r-s);
  margin-bottom: var(--gap-m);
}

.headline-box h3 {
  font-size: 18px;
  color: var(--accent);
}

.next-game-hint {
  font-size: 13px;
  margin-top: 6px;
}

.rating-delta {
  display: inline-block;
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 12px;
  font-weight: 700;
  padding: 1px 7px;
  border-radius: var(--r-pill);
}

.rating-delta.plus {
  color: var(--ok);
  background: var(--ok-soft);
}

.rating-delta.minus {
  color: var(--bad);
  background: var(--bad-soft);
}

.analysis-box {
  margin-top: var(--gap-m);
  padding: var(--gap-m);
  background: var(--surface-inset);
  border: 1px solid var(--line);
  border-radius: var(--r-m);
}

.analysis-box h4 {
  margin-bottom: 4px;
}

.analysis-buttons {
  display: flex;
  gap: var(--gap-xs);
  flex-wrap: wrap;
  margin-top: var(--gap-s);
}

.small-hint {
  font-size: 12px;
}
.warn-text {
  color: var(--warn);
  font-size: 12.5px;
}

/* Мобильная адаптация игры: компактные панели игроков и максимум места под доску */
@media (max-width: 640px) {
  :global(main.page:has(.game-page)) {
    padding: 4px 6px 14px;
  }
  .game-page {
    gap: 6px;
  }
  .game-topbar {
    flex-wrap: wrap;
    gap: 6px;
    padding: 4px 8px;
    min-height: 34px;
  }
  .game-title-group h1 {
    font-size: 14.5px;
  }
  .game-layout {
    gap: 10px;
  }
  .team-board-wrapper {
    max-width: min(100%, calc(100dvh - 165px));
  }
  .team-players-bar {
    padding: 2px 6px;
    gap: 4px;
    height: 34px;
    min-height: 34px;
  }
  .clock-display.center {
    font-size: 15px;
    padding: 0 6px;
    min-width: 60px;
    height: 26px;
    line-height: 26px;
  }
  .with-reserve .slot-num, .with-reserve .turn-chip { display: none; }
  .member-pill.compact {
    height: 24px;
    padding: 0 4px;
    font-size: 11px;
    gap: 3px;
  }
  .color-badge {
    font-size: 9px;
    padding: 1px 4px;
  }
  .member-rating {
    display: none;
  }
  .member-role {
    font-size: 9px;
    padding: 1px 4px;
  }
  .bughouse-clocks-bar {
    padding: 4px 8px;
    font-size: 12.5px;
  }
}
/* The board column owns the grid height. Sidebar content must not stretch it. */
.game-layout { align-items: stretch; }
.boards-container { min-width: 0; }
.game-sidebar { height: auto; min-height: 0; contain: size; overflow: clip; }
.game-sidebar > .arrow-controls { flex:none; }
.mobile-team-turn .pen { margin-left:auto; }
.bughouse-board-col > .arrow-controls { width:min(100%,var(--board-size,500px)); margin-inline:auto; grid-column:1/-1; }
@media (max-width:1024px) {
  .game-sidebar > .arrow-controls { grid-row:3; max-width:540px; width:100%; margin-inline:auto; }
  /* The fixed chat launcher would cover Undo and Clear on short screens. */
  .game-page:not(.bughouse):has(.arrow-controls) > .game-tools {
    position:static; order:1; align-self:flex-end; flex-direction:row; align-items:center;
  }
}
.game-sidebar > .game-topbar, .game-sidebar > .queue-panel { flex: none; }
.game-sidebar > .opening-panel { flex: 1; min-height: 0; overflow-y: auto; }
.game-page .team-board-wrapper { width: min(100%, var(--board-size, 600px)); max-width: none; margin-inline: auto; container-type: inline-size; }
.game-page.crazyhouse { max-width: none; }
.game-page.crazyhouse .game-layout { grid-template-columns: minmax(0, 1fr) 280px; }
.side-clock-group { display: flex; align-items: center; justify-content: center; gap: 4px; min-width: 0; white-space: nowrap; }
.team-players-bar > .side-clock-group { grid-column: 2; grid-row: 1; }
.game-page.crazyhouse .team-players-bar { grid-template-columns: minmax(0, 1fr) auto; }
.side-clock-group .clock-display { font-variant-numeric: tabular-nums; flex: none; }
.bughouse-seat > .side-clock-group { flex: none; }
.bughouse-seat > span { flex: 1; }
.bughouse-seat { height: 36px; min-height: 36px; box-sizing: border-box; padding-block: 3px; }
.bughouse-board-col.my-board { padding: 0; }
.bughouse-board-col > .board-frame { width: min(100%, var(--board-size, 500px)); max-width: none; }
.bughouse-board-col > .bughouse-seat, .bughouse-board-col > .pocket, .bughouse-board-col > .pocket-label,
.bughouse-board-col > .board-top-info, .bughouse-board-col > .drop-hint { width: min(100%, var(--board-size, 500px)); margin-inline: auto; box-sizing: border-box; }
.game-notes { margin-bottom: 8px; font-size: 12px; color: var(--ink-3); }
.game-notice { padding: 6px 10px; color: var(--warn); font-size: 12px; }
.game-notice p { margin: 0; }
.game-notes > summary { cursor: pointer; width: fit-content; padding: 3px 0; }
.game-notes .bughouse-help { margin: 6px 0; }
@media (max-width: 1024px) {
  .game-page.crazyhouse .game-layout { grid-template-columns: minmax(0, 1fr); }
  .game-sidebar { contain: none; overflow: visible; }
  .game-layout > .boards-container { grid-row: 2; }
  .game-sidebar > .queue-panel { display: none; }
  .game-sidebar > .match-chat { grid-row: 3; }
  .game-sidebar > .opening-panel { grid-row: 4; max-height: 320px; }
  .game-topbar { padding: 4px 8px; }
  .game-title-group { gap: 5px; }
  .game-title-group .badge { font-size: 10px; }
  .boards-container.two-boards { grid-template-columns: 1fr; }
  .boards-container.two-boards { display: contents; }
  .boards-container.two-boards > .bughouse-board-col:first-child { grid-row: 2; }
  .boards-container.two-boards > .bughouse-board-col:last-child { grid-row: 4; }
  .game-layout:has(.two-boards) .game-sidebar > .opening-panel { grid-row: 5; }
  .partner-board.partner-collapsed > .pocket, .partner-board.partner-collapsed > .pocket-label,
  .partner-board.partner-collapsed > .bughouse-seat, .partner-board.partner-collapsed > .drop-hint { display: none; }
  .partner-toggle { display: inline-flex; }
  .team-board-wrapper { container-type: inline-size; }
  .game-page .team-board-wrapper { width: min(100%, max(320px, var(--board-size, 320px))); }
  .team-board-wrapper > .board-frame { width: min(100%, var(--board-size, 320px)); margin-inline: auto; }
  .bughouse-board-col > .bughouse-seat, .bughouse-board-col > .pocket, .bughouse-board-col > .board-top-info {
    width: min(100%, max(320px, var(--board-size, 320px)));
  }
  .game-notes { margin-bottom: 2px; }
}
@container (max-width: 520px) {
  .member-rating, .slot-num, .turn-chip, .member-role, .member-pill .badge { display: none; }
}
@media (max-width: 640px) {
  .team-players-bar { grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); height: 34px; min-height: 34px; gap: 3px; }
  .member-pill.compact { padding-inline: var(--gap-xxs); border: 0; background: transparent; }
  .clock-display.center { min-width: 48px; padding-inline: 3px; }
  .side-clock-group { gap: 2px; }
  .member-role, .slot-num, .turn-chip, .member-rating, .member-pill .badge { display: none; }
  .game-topbar-actions { gap: 4px; }
  .game-topbar-actions button { min-height: 26px; }
  .game-notes { font-size: 11px; }
  :global(.app-shell:has(.game-page) .topbar-inner > nav) { display: none; }
  :global(.app-shell:has(.game-page) .topbar-inner) { flex-wrap: nowrap; }
  .game-topbar { flex-wrap: nowrap; }
  .game-title-group { flex: 1; flex-wrap: nowrap; min-width: 0; overflow: hidden; }
  .game-title-group h1 { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 13px; }
  .game-title-group .badge:not(:first-of-type) { display: none; }
  .game-topbar-actions { flex: none; }
  .game-topbar-actions button { font-size: 11px; padding: 3px 6px; }
  .game-page { padding-bottom: env(safe-area-inset-bottom); }
}
@media (max-width: 640px), (max-height: 500px) and (orientation: landscape) {
  .pocket-label, .single-pocket > .pocket-label { display: none; }
  .bughouse-board-col > .pocket :deep(.slot), .single-pocket :deep(.pocket .slot) { height: 32px; }
  .bughouse-board-col > .pocket :deep(.slot img), .single-pocket :deep(.slot img) { max-width: 28px; max-height: 28px; }
}
@media (max-height: 500px) and (orientation: landscape) {
  :global(.app-shell:has(.game-page) .topbar) { display: none; }
  :global(main.page:has(.game-page)) { padding-top: 2px; }
  .game-topbar { min-height: 28px; }
  .game-sidebar > .queue-panel { display: none; }
  .game-page .team-board-wrapper, .bughouse-board-col {
    --board-side-space: 156px;
    display: grid;
    grid-template-columns: 72px var(--board-size, 180px) 72px;
    grid-template-rows: 34px auto 34px;
    gap: 4px 6px;
    width: min(100%, calc(var(--board-size, 180px) + 156px));
    justify-self: center;
    margin-inline: auto;
  }
  .team-players-bar.top { grid-column: 1 / -1; grid-row: 1; }
  .team-players-bar.bottom { grid-column: 1 / -1; grid-row: 3; }
  .team-players-bar { height: 34px; min-height: 34px; }
  .team-board-wrapper > .board-frame { grid-column: 2; grid-row: 2; }
  .team-board-wrapper > .single-pocket:first-of-type { grid-column: 1; grid-row: 2; }
  .team-board-wrapper > .single-pocket { grid-column: 1; grid-row: 2; align-self: center; }
  .team-board-wrapper > .board-frame ~ .single-pocket { grid-column: 3; }
  .team-board-wrapper > .board-top-info { display: none; }
  .single-pocket :deep(.pocket), .bughouse-board-col > .pocket {
    display: grid; grid-template-columns: 1fr; gap: 2px; padding: 3px;
  }
  .single-pocket :deep(.pocket .slot), .bughouse-board-col > .pocket :deep(.slot) { height: 22px; }
  .single-pocket :deep(.slot img), .bughouse-board-col > .pocket :deep(.slot img) { width: 22px; height: 22px; }
  .single-pocket .drop-hint { position: absolute; }
  .bughouse-board-col { grid-template-rows: 24px 36px auto 36px; }
  .bughouse-board-col > .board-top-info { grid-column: 1 / -1; grid-row: 1; width: 100%; }
  .bughouse-board-col > .bughouse-seat { grid-column: 1 / -1; grid-row: 2; width: 100%; }
  .bughouse-board-col > .board-frame ~ .bughouse-seat { grid-row: 4; }
  .bughouse-board-col > .board-frame { grid-column: 2; grid-row: 3; }
  .bughouse-board-col > .pocket { grid-column: 1; grid-row: 3; align-self: center; width: 100%; }
  .bughouse-board-col > .board-frame ~ .pocket { grid-column: 3; }
}
/* The compact 2×2 cue replaces turn text (not player highlighting).
   In portrait, the row stays the same height between turns. */
.mobile-team-turn {
  --turn-mark: var(--ink-3);
  --turn-line-height: 26px;
  display: flex;
  align-items: center;
  flex: none;
  gap: 7px;
  min-width: 0;
  height: var(--turn-line-height);
  padding-inline: 8px;
  border-radius: var(--r-xs);
  background: var(--surface-inset);
  color: var(--ink-2);
  white-space: nowrap;
  font-size: 12px;
  line-height: 1.25;
}
.mobile-team-turn[data-turn="me"] {
  --turn-mark: var(--ok);
  background: var(--ok-soft);
  color: var(--ink);
}
.mobile-team-turn[data-turn="partner"] { --turn-mark: var(--accent); }
.mobile-team-turn strong { overflow: hidden; text-overflow: ellipsis; font-weight: 650; }
.mobile-team-turn-dot { flex: none; width: 7px; height: 7px; border-radius: 50%; background: var(--turn-mark); }
.mobile-team-premove {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: none;
  padding-inline-start: 7px;
  border-inline-start: 1px solid var(--line-2);
  font-size: 11px;
}
.mobile-team-premove .app-icon { color: var(--accent); }
.team-board-wrapper:has(> .mobile-team-turn) .turn-chip { display: none; }
@media (max-width: 1024px) and (max-height: 500px) and (orientation: landscape) {
  /* Use the empty left track alongside the standard 2×2 board. Adding a
     row above the board would reduce its fitted size in a short viewport. */
  .game-page.team .team-board-wrapper > .mobile-team-turn {
    grid-column: 1;
    grid-row: 2;
    align-self: start;
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
    height: auto;
    padding: 6px 3px;
    white-space: normal;
    font-size: 11px;
  }
  .mobile-team-turn strong { overflow: visible; overflow-wrap: normal; }
  .mobile-team-premove {
    display: block;
    border-inline-start: 0;
    border-block-start: 1px solid var(--line-2);
    padding: 4px 0 0;
    font-size: 10px;
  }
  .mobile-team-premove .app-icon { display: inline-block; vertical-align: -2px; margin-inline-end: 2px; }
}

/* Two boards form one compact arena; chat opens over it, like in FFA. */
.game-page.bughouse .game-layout {
  width: min(100%, var(--boards-width, 100%));
  margin-inline: auto;
  grid-template-columns: minmax(0, 1fr);
  gap: 8px;
}
.game-page.bughouse > .game-notice {
  width: min(100%, var(--boards-width, 100%)); margin-inline: auto;
}
.game-page.bughouse .game-sidebar { display: contents !important; contain: none; overflow: visible; }
.game-page.bughouse .game-topbar { grid-row: 1; flex-direction: row; flex-wrap: nowrap; align-items: center; padding: 4px 8px; min-height: 34px; }
.game-page.bughouse .game-title-group { flex: 1; min-width: 0; flex-wrap: nowrap; gap: 6px; overflow: hidden; }
.game-page.bughouse .game-title-group h1 { white-space: nowrap; }
.game-page.bughouse .game-title-group .badge { max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.game-page.bughouse .game-topbar-actions { flex-direction: row; align-items: center; }
.game-page.bughouse .game-topbar-actions button { width: auto; }
.game-page.bughouse .game-sidebar > .queue-panel { display: none; }
.game-page.bughouse .game-sidebar > .opening-panel { grid-row: 3; max-height: 320px; }
.game-page.bughouse .bughouse-board-col { gap: 4px; }
.game-page.bughouse .pocket-label { display: none; }
.game-page.bughouse .board-top-info { min-height: 24px; height: 24px; padding-block: 0; }
.game-page.bughouse .board-top-info .board-status { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 10.5px; }
@media (min-width: 760px) {
  .game-page.bughouse .boards-container.two-boards { display: grid; grid-row: 2; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
  .game-page.bughouse .boards-container.two-boards > .bughouse-board-col { grid-row: auto; width: 100%; }
  .game-page.bughouse .bughouse-board-col > .bughouse-seat,
  .game-page.bughouse .bughouse-board-col > .pocket,
  .game-page.bughouse .bughouse-board-col > .board-top-info { width: 100%; }
  .game-page.bughouse .partner-board.partner-collapsed > .pocket { display: grid; }
  .game-page.bughouse .partner-board.partner-collapsed > .bughouse-seat { display: flex; }
  .game-page.bughouse .partner-board.partner-collapsed { opacity: 1; }
  .game-page.bughouse .partner-board.partner-collapsed .board-frame { max-width: none; }
  .game-page.bughouse .partner-toggle { display: none; }
  .game-page.bughouse .bughouse-board-col > .pocket { padding: 3px; gap: 3px; }
  .game-page.bughouse .bughouse-board-col > .pocket :deep(.slot) { height: 30px; }
  .game-page.bughouse .bughouse-board-col > .pocket :deep(.slot img) { max-width: 28px; max-height: 28px; }
}
@media (max-width: 759px) {
  .game-page.bughouse .partner-board.partner-collapsed { display: flex; }
  .game-page.bughouse .boards-container.two-boards { display: contents; }
  .game-page.bughouse .boards-container.two-boards > .bughouse-board-col:first-child { grid-row: 2; }
  .game-page.bughouse .boards-container.two-boards > .bughouse-board-col:last-child { grid-row: 3; }
  .game-page.bughouse .game-sidebar > .opening-panel { grid-row: 4; }
}
@container (max-width: 640px) {
  .game-page.bughouse .game-title-group .badge:not(:first-of-type) { display: none; }
}
@media (max-width: 1024px) {
  :global(.app-shell:has(.game-page.bughouse) .topbar-inner > nav) { display: none; }
  :global(.app-shell:has(.game-page.bughouse) .topbar-inner) { flex-wrap: nowrap; }
}
@media (min-width: 760px) and (max-height: 500px) and (orientation: landscape) {
  .game-page.bughouse .boards-container.two-boards > .bughouse-board-col { display: grid; }
  .game-page.bughouse .bughouse-board-col > .pocket { gap: 2px; }
  .game-page.bughouse .bughouse-board-col > .pocket :deep(.slot) { height: 22px; }
  .game-page.bughouse .bughouse-board-col > .pocket :deep(.slot img) { width: 22px; height: 22px; }
}
/* Match tools stay outside the arena and never reserve a board-sized row. */
.game-page.bughouse .game-tools .game-notes { position: relative; width: max-content; max-width: calc(100vw - 28px); margin: 0; }
.game-page.bughouse .game-tools .game-notes > summary { padding: 6px 10px; border: 1px solid var(--line); border-radius: var(--r-s); background: var(--surface); color: var(--ink-2); font-size: 11px; }
.game-page.bughouse .game-notes-content { position: absolute; right: 0; bottom: calc(100% + 6px); width: min(300px, calc(100vw - 28px)); max-height: min(320px, 60dvh); overflow-y: auto; padding: 8px; background: var(--surface); border: 1px solid var(--line); border-radius: var(--r-s); box-shadow: var(--shadow-l); }
.game-page.bughouse .game-notes-content .bughouse-help { padding: 0; margin: 0; flex-wrap: wrap; gap: 6px; border: 0; background: transparent; }
.game-page.bughouse .game-notes-content .bughouse-help > div { flex-basis: 100%; }
.game-page.bughouse .game-notes-content p { font-size: 12px; margin: 3px 0; }
.game-page.bughouse .game-notes-content .first-move-banner { padding: 6px; margin-bottom: 6px; }
:global(.app-shell:has(.game-page.bughouse) main.page) { flex: 0; padding-bottom: 6px; }
@media (max-width: 1024px) {
  .game-page.bughouse .game-tools .game-notes > summary { width: 32px; height: 32px; padding: 0; font-size: 0; display: grid; place-items: center; }
  .game-page.bughouse .game-tools .game-notes > summary::after { content: '?'; font-size: 15px; font-weight: 700; }
}
@media (max-width: 759px) and (max-height: 650px) {
  .game-page.bughouse .game-tools { flex-direction: row; align-items: center; }
}
</style>

<style scoped>
.watch-board-facts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.watch-board-fact { min-width: 0; padding: 10px; border: 1px solid var(--line); border-radius: var(--r-s); }
.watch-board-fact h4 { margin: 0 0 6px; }
.watch-board-fact p { margin: 4px 0; overflow-wrap: anywhere; font-size: 12px; }
.watch-board-players { color: var(--ink-2); }
.watch-facts-note { font-size: 12px; }
@media (max-width: 759px) { .watch-board-facts { grid-template-columns: minmax(0, 1fr); } }
/* A spectator board and its surrounding UI share one measured width. Avoid
   the mobile 320px wrapper minimum and older Crazyhouse margin override. */
.game-page.watch-layout .team-board-wrapper,
.game-page.watch-layout .team-board-wrapper.with-reserve {
  width: min(100%, var(--board-size, 600px));
  max-width: none;
  min-width: 0;
  margin-inline: auto;
}
.game-page.watch-layout .team-board-wrapper > .board-frame,
.game-page.watch-layout .team-board-wrapper > .single-pocket,
.game-page.watch-layout .team-board-wrapper > .team-players-bar {
  width: 100%; min-width: 0; box-sizing: border-box;
}
.game-page.watch-layout .single-pocket :deep(.pocket) {
  min-width: 0; box-sizing: border-box;
}
.game-page.watch-layout .team-slot { overflow: hidden; }
.game-page.watch-layout .side-clock-group { flex-shrink: 0; }
@media (max-height: 500px) and (orientation: landscape) {
  /* Classic/team has no reserves: do not reserve empty side columns. */
  .game-page.watch-layout .team-board-wrapper:not(.with-reserve) {
    --board-side-space: 0px;
    display: flex;
    flex-direction: column;
  }
  .game-page.watch-layout .team-board-wrapper.with-reserve {
    --board-side-space: 108px;
    width: min(100%, calc(var(--board-size, 180px) + 108px));
    grid-template-columns: 48px minmax(0, 1fr) 48px;
  }
  .game-page.watch-layout .team-board-wrapper.with-reserve > .single-pocket {
    width: 48px;
  }
}
</style>
