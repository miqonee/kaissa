<script setup lang="ts">
import { trackPublicLobby } from '../utils/analytics';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { ChatMessage, LobbySummary, StartLayout, TimeControl } from 'shared';
import { GAME_MODES, supportsShuffledStart, isFreeForAll, modeRulesPath, modeGuide, lobbyCapacity, hasPockets, modeLabel as sharedModeLabel, type GameMode, eloToLevel, getBotPersonality, getBotTooltip, timeControlLabel } from 'shared';
import { getSocket, onSocketResync } from '../api/socket';
import { useAuthStore } from '../stores/auth';
import { useI18n } from '../stores/i18n';
import AppIcon from '../components/AppIcon.vue';
import ModeBoardPreview from '../components/ModeBoardPreview.vue';
import ShuffledStartSwitch from '../components/ShuffledStartSwitch.vue';
import BotHoverCard from '../components/BotHoverCard.vue';
import { usePageSeo } from '../composables/useSeo';
import { playMoveSound } from '../audio/sounds';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const i18n = useI18n();
const socket = getSocket();

const lobby = ref<LobbySummary | null>(null);
let trackedLobbyView = false;

const lobbyDisplayName = computed(() => {
  if (!lobby.value) return '';
  if (lobby.value.rematchOf != null) return i18n.t.game.rematchTable;
  if (lobby.value.isAuto) {
    return i18n.t.lobby.quickAutoTitle;
  }
  return lobby.value.name;
});

usePageSeo({
  title: computed(() => (lobby.value ? `${i18n.locale === 'en' ? 'Table' : 'Стол'} «${lobbyDisplayName.value}» | ${i18n.t.nav.brand}` : `${i18n.t.nav.lobbies} | ${i18n.t.nav.brand}`)),
  description: computed(() => (i18n.locale === 'en' ? 'Waiting for players and game preparation on Kaissa.' : 'Ожидание игроков и подготовка к командной шахматной партии на платформе Каисса.')),
  canonical: computed(() => `/lobby/${route.params.id}`),
});
const error = ref('');
const chat = ref<ChatMessage[]>([]);
const chatText = ref('');
const chatBox = ref<HTMLElement | null>(null);
const lobbyId = computed(() => lobby.value?.id ?? String(route.params.id));

const me = computed(() => auth.user);
const isHost = computed(() => lobby.value?.players.find((p) => p.userId === auth.user?.id)?.host ?? false);
const iAmReady = computed(() => lobby.value?.players.find((p) => p.userId === auth.user?.id)?.ready ?? false);
const capacity = computed(() => lobbyCapacity(lobby.value?.mode ?? 'team'));
const quick = computed(() => Boolean(lobby.value?.isAuto || lobby.value?.isQuick));
const canSetTimeControl = computed(() => Boolean(isHost.value || (quick.value && me.value)));
const allReady = computed(() => lobby.value?.players.length === capacity.value && lobby.value.players.every((p) => p.ready));
const offlinePlayers = computed(() => lobby.value?.players.filter((p) => !p.online && !p.isBot) ?? []);
const link = computed(() => `${location.origin}/lobby/${lobbyId.value}`);

const countdown = ref<{ seconds: number | null; paused: boolean; pausedCount: number; neededCount: number } | null>(null);
// Presentation state only: socket actions and host permissions remain unchanged.
const startPhase = computed(() => {
  if (error.value) return 'error';
  if (countdown.value?.paused) return 'paused';
  if (countdown.value?.seconds != null) return 'countdown';
  if (allReady.value) return 'ready';
  return 'waiting';
});
const startHeading = computed(() => {
  const en = i18n.locale === 'en';
  switch (startPhase.value) {
    case 'error': return en ? 'Action unsuccessful' : 'Действие не выполнено';
    case 'paused': return en ? 'Start paused' : 'Старт на паузе';
    case 'countdown': return en ? 'Starting soon' : 'Скоро начинаем';
    case 'ready': return en ? 'All ready! Host can start the game.' : 'Все готовы! Хост может запускать партию.';
    default: return en ? 'Getting ready' : 'Подготовка к игре';
  }
});
const team1Count = computed(() => lobby.value?.players.filter((p) => p.teamChoice === 1).length ?? 0);
const team2Count = computed(() => lobby.value?.players.filter((p) => p.teamChoice === 2).length ?? 0);
const isPausedByMe = computed(() => {
  if (!lobby.value || !auth.user) return false;
  return lobby.value.pausedBy?.includes(auth.user.id) ?? false;
});

const tcOptions = computed<{ label: string; tc: TimeControl }[]>(() => {
  const all: { label: string; tc: TimeControl }[] = [
    { label: '1+0', tc: { kind: 'clock', baseMin: 1, incSec: 0 } },
    { label: '3+0', tc: { kind: 'clock', baseMin: 3, incSec: 0 } },
    { label: '3+2', tc: { kind: 'clock', baseMin: 3, incSec: 2 } },
    { label: '5+0', tc: { kind: 'clock', baseMin: 5, incSec: 0 } },
    { label: '5+3', tc: { kind: 'clock', baseMin: 5, incSec: 3 } },
    { label: '10+5', tc: { kind: 'clock', baseMin: 10, incSec: 5 } },
    { label: i18n.t.createModal.tcNoClock, tc: { kind: 'none', baseMin: 0, incSec: 0 } },
  ];
  return all;
});
const currentTimeLabel = computed(() => {
  const current = lobby.value?.timeControl;
  if (!current) return '';
  return current.kind === 'none' ? i18n.t.createModal.tcNoClock : timeControlLabel(current);
});
const hasCurrentPreset = computed(() => tcOptions.value.some(preset => isCurrentTc(preset.tc)));

function isCurrentTc(tc: TimeControl): boolean {
  if (!lobby.value) return false;
  const cur = lobby.value.timeControl;
  if (cur.kind !== tc.kind) return false;
  if (cur.kind === 'none') return true;
  return cur.baseMin === tc.baseMin && cur.incSec === tc.incSec;
}

const modeBusy = ref(false);
function changeMode(mode: GameMode): void {
  modeBusy.value = true;
  socket.timeout(5000).emit('lobby:set-mode', mode, (err, ack) => { modeBusy.value = false; if (err || !ack?.ok) showNotification(ack?.error ?? (i18n.locale === 'en' ? 'Unable to change mode' : 'Не удалось сменить режим')); });
}

const shuffleBusy = ref(false);
const canShuffle = computed(() => !!lobby.value && supportsShuffledStart(lobby.value.mode));
const shuffleBlockedByBots = computed(() => !quick.value && !!lobby.value?.players.some(p => p.isBot));
const shuffleDisabled = computed(() => !isHost.value || !canShuffle.value || shuffleBlockedByBots.value || modeBusy.value || shuffleBusy.value || !!lobby.value?.started);
const shuffleHint = computed(() => {
  const en = i18n.locale === 'en';
  if (!canShuffle.value) return en ? 'Not available for this mode.' : 'В этом режиме недоступно.';
  if (!isHost.value) return en ? 'The host chooses the starting setup.' : 'Расстановку выбирает хост.';
  if (shuffleBlockedByBots.value) return en ? 'Remove bots to enable this option.' : 'Уберите ботов, чтобы включить этот вариант.';
  if (quick.value) return en
    ? 'Turns this into a human-only table and stops auto-start.'
    : 'Стол станет обычным, без ботов и автостарта.';
  return en ? 'Human players only. No castling or rating changes.' : 'Только с людьми. Без рокировки и изменений рейтинга.';
});
function changeStartLayout(enabled: boolean): void {
  if (shuffleDisabled.value) return;
  shuffleBusy.value = true;
  const layout: StartLayout = enabled ? 'shuffled' : 'standard';
  socket.timeout(5000).emit('lobby:set-start-layout', layout, (err, ack) => {
    shuffleBusy.value = false;
    if (err || !ack?.ok) showNotification(i18n.locale === 'en' ? 'Could not change the starting setup.' : 'Не удалось изменить расстановку.');
  });
}

function setTimeControl(tc: TimeControl): void {
  if (!canSetTimeControl.value) return;
  socket.emit('lobby:set-time-control', tc);
}

function addBot(): void {
  socket.timeout(8000).emit('lobby:add-bot', (timeout, ack) => {
    if (timeout) { showNotification(i18n.locale === 'en' ? 'Server did not respond. Try again.' : 'Сервер не ответил. Попробуйте ещё раз.'); return; }
    if (!ack?.ok && ack?.error) {
      showNotification(ack.error);
    }
  });
}

const toastText = ref('');
let toastTimer: number | undefined;

function showNotification(text: string) {
  toastText.value = text;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toastText.value = ''), 2500);
}

function scrollChat(): void {
  setTimeout(() => {
    if (chatBox.value) chatBox.value.scrollTop = chatBox.value.scrollHeight;
  }, 30);
}

function joinLobby(): void {
  socket.timeout(8000).emit('lobby:join', lobbyId.value, (timeout, ack) => {
    if (timeout || !ack) { error.value = i18n.locale === 'en' ? 'Could not connect. Check your connection and try again.' : 'Не удалось подключиться. Проверьте связь и повторите попытку.'; return; }
    if (ack.activeGameId) { gameStarting = true; void router.replace(`/game/${ack.activeGameId}`); return; }
    if (ack.ok && ack.data) {
      error.value = '';
      lobby.value = ack.data.lobby;
      if (!trackedLobbyView && ack.data.lobby.analyticsPublic === true) {
        trackedLobbyView = true;
        trackPublicLobby(ack.data.lobby);
      }
    } else if (!lobby.value) {
      error.value = ack.error ?? (i18n.locale === 'en' ? 'Failed to join lobby' : 'Не удалось войти в лобби');
    }
  });
}

let offResync: (() => void) | null = null;
let gameStarting = false;

onMounted(() => {
  joinLobby();
  // Реконнект сокета теряет комнату лобби — войти заново
  offResync = onSocketResync(joinLobby);

  socket.on('lobby:state', (state) => {
    if (state.id !== lobbyId.value) return;
    lobby.value = state;
    if (state.autoCountdown !== undefined && state.autoCountdown !== null) {
      countdown.value = {
        seconds: state.autoCountdown,
        paused: state.pausedBy?.length ? true : false,
        pausedCount: state.pausedBy?.length || 0,
        neededCount: state.players.filter((p) => !p.isBot).length,
      };
    } else {
      countdown.value = null;
    }
  });
  socket.on('lobby:countdown', (payload) => {
    if (payload.lobbyId === lobbyId.value) {
      if (payload.seconds !== null && payload.seconds > 0 && !payload.paused && payload.seconds !== countdown.value?.seconds) {
        try { playMoveSound(); } catch {}
      }
      countdown.value = payload;
    }
  });
  socket.on('lobby:chat', (msg) => {
    chat.value.push(msg);
    scrollChat();
  });
  socket.on('lobby:chat:clear-countdown', () => {
    chat.value = chat.value.filter((m) => !m.isCountdown);
  });
  socket.on('lobby:started', ({ gameId }) => {
    gameStarting = true;
    if (lobby.value?.rematchOf) trackPublicLobby(lobby.value, 'rematch_started');
    router.push(`/game/${gameId}`);
  });
  socket.on('lobby:closed', (reason) => {
    error.value = reason;
    lobby.value = null;
  });
});

onBeforeUnmount(() => {
  offResync?.();
  offResync = null;
  if (!gameStarting) {
    socket.emit('lobby:leave');
  }
  socket.off('lobby:state');
  socket.off('lobby:countdown');
  socket.off('lobby:chat');
  socket.off('lobby:chat:clear-countdown');
  socket.off('lobby:started');
  socket.off('lobby:closed');
});

function setReady(): void {
  socket.emit('lobby:ready', !iAmReady.value);
}

function togglePause(): void {
  socket.emit('lobby:pause-toggle');
}

function setTeamMode(m: 'auto' | 'random' | 'manual'): void {
  socket.emit('lobby:set-team-mode', m);
}

function chooseTeam(team: 1 | 2 | null): void {
  socket.emit('lobby:set-team', team);
}

function kick(userId: number, username?: string, isBot?: boolean): void {
  if (isBot) {
    // Удаляем бота мгновенно без раздражающего системного confirm
    socket.emit('lobby:kick', userId);
    return;
  }
  const confirmMsg = i18n.locale === 'en'
    ? `Remove player ${username ?? ''} from table?`
    : `Исключить игрока ${username ?? ''} из стола?`;
  if (confirm(confirmMsg)) {
    socket.emit('lobby:kick', userId);
  }
}

function summon(): void {
  if ('Notification' in window && Notification.permission === 'default') {
    void Notification.requestPermission();
  }
  socket.emit('lobby:summon');
  showNotification(i18n.locale === 'en' ? 'Browser notification sent to participants' : 'Участникам отправлено браузерное уведомление');
}

function start(): void {
  socket.timeout(8000).emit('lobby:start', (timeout, ack) => {
    if (timeout || !ack) { showNotification(i18n.locale === 'en' ? 'Server did not respond. Try again.' : 'Сервер не ответил. Попробуйте ещё раз.'); return; }
    if (!ack.ok) {
      const err = ack.error ?? (i18n.locale === 'en' ? 'Failed to start game' : 'Не удалось начать игру');
      error.value = err;
      showNotification(err);
      setTimeout(() => (error.value = ''), 4000);
      return;
    }
    if (ack.data?.gameId) {
      gameStarting = true;
      router.push(`/game/${ack.data.gameId}`);
    }
  });
}

function cancelStart(): void {
  socket.emit('lobby:cancel-start', (ack) => {
    if (ack && !ack.ok) {
      const err = ack.error ?? (i18n.locale === 'en' ? 'Failed to cancel' : 'Не удалось отменить старт');
      showNotification(err);
    }
  });
}

function sendChat(): void {
  const t = chatText.value.trim();
  if (!t) return;
  socket.emit('lobby:chat', t);
  chatText.value = '';
}

async function copyLink(): Promise<void> {
  try { await navigator.clipboard.writeText(link.value); } catch { showNotification(i18n.locale === 'en' ? 'Could not copy. Copy the address from your browser.' : 'Не удалось скопировать. Скопируйте адрес из строки браузера.'); return; }
  showNotification(i18n.locale === 'en' ? 'Direct table link copied' : 'Прямая ссылка скопирована');
}

async function copyCode(): Promise<void> {
  if (!lobby.value?.code) return;
  try { await navigator.clipboard.writeText(lobby.value.code); } catch { showNotification(i18n.locale === 'en' ? 'Could not copy. Select the code manually.' : 'Не удалось скопировать. Выделите код вручную.'); return; }
  showNotification(i18n.locale === 'en' ? `Code ${lobby.value.code} copied` : `Код ${lobby.value.code} скопирован`);
}

async function shareTable(): Promise<void> {
  if (!navigator.share) return copyLink();
  try { await navigator.share({ title: 'Каисса', url: link.value }); } catch(e) { if (!(e instanceof Error && e.name === 'AbortError')) await copyLink(); }
}

function modeLabel(m: GameMode): string { return sharedModeLabel(m, i18n.locale); }
</script>

<template>
  <div v-if="error && !lobby" class="empty">
    <p role="alert">{{ error }}</p>
    <button @click="joinLobby">{{ i18n.locale === 'en' ? 'Try again' : 'Повторить' }}</button>
    <router-link to="/" class="primary">{{ i18n.locale === 'en' ? 'Back to Home' : 'На главную' }}</router-link>
  </div>

  <div v-else-if="lobby" class="lobby-page">
    <!-- Блок заголовка стола с КРУПНЫМ кодом для подключения -->
    <header class="lobby-hero panel">
      <div class="hero-left">
        <div class="hero-title-row">
          <h1>{{ lobbyDisplayName }}</h1>
        </div>
        <p class="dim hero-desc">
          {{ lobby.rematchOf
            ? (i18n.locale === 'en' ? 'Play again with the same teams and settings.' : 'Ещё одна партия с прежними командами и настройками.')
            : (i18n.locale === 'en' ? 'Wait for people or start with bots filling the available seats.' : 'Подождите людей или начните с ботами на свободных местах.') }}
        </p>
      </div>

      <!-- Крупный код для входа -->
      <div class="code-box">
        <div class="code-main">
          <span class="code-label">{{ i18n.locale === 'en' ? 'Room code to join:' : 'Код стола для входа:' }}</span>
          <div class="code-display" role="button" tabindex="0" @click="copyCode" @keydown.enter.space.prevent="copyCode" :title="i18n.t.lobby.copyCode" :aria-label="i18n.t.lobby.copyCode">
            <span class="code-text mono">{{ lobby.code || '------' }}</span>
            <span class="copy-icon"><AppIcon name="copy" :size="16" /></span>
          </div>
        </div>
        <div class="code-actions">
          <button class="small ghost" @click="shareTable">{{ i18n.locale === 'en' ? 'Share' : 'Поделиться' }}</button>
          <button class="small ghost" @click="copyLink">
            <AppIcon name="copy" :size="14" /> {{ i18n.locale === 'en' ? 'Copy table link' : 'Скопировать ссылку' }}
          </button>
        </div>
      </div>
    </header>

    <!-- Settings and players on the left; fixed preview and bounded chat on the right. -->
    <div class="lobby-layout">
      <div class="lobby-primary">
        <section class="mode-panel panel">
          <div class="setting-heading">
            <label for="lobby-mode" class="setting-label">{{ i18n.locale === 'en' ? 'Game mode' : 'Режим игры' }}</label>
            <router-link class="mode-rules" :to="modeRulesPath(lobby.mode)" target="_blank">
              <AppIcon name="book-open" :size="13" />
              {{ i18n.locale === 'en' ? 'Rules' : 'Правила' }}
            </router-link>
          </div>
          <div class="mode-select-wrap" :class="{ disabled: !isHost || modeBusy }">
            <select id="lobby-mode" :value="lobby.mode" :disabled="!isHost || modeBusy || shuffleBusy" @change="changeMode(($event.target as HTMLSelectElement).value as GameMode)">
              <option v-for="mode in (lobby.startLayout === 'shuffled' ? GAME_MODES.filter(supportsShuffledStart) : GAME_MODES)" :key="mode" :value="mode">{{ modeLabel(mode) }}</option>
            </select>
            <AppIcon class="mode-chevron" name="chevron-down" :size="16" aria-hidden="true" />
          </div>
          <div class="lobby-shuffle">
            <ShuffledStartSwitch :model-value="lobby.startLayout === 'shuffled'" :disabled="shuffleDisabled"
              details-id="lobby-shuffle-details" @update:model-value="changeStartLayout" />
            <small id="lobby-shuffle-details" class="dim">{{ shuffleHint }}</small>
          </div>
        </section>

        <section class="tc-selector time-control-panel panel" :class="{ 'is-readonly': !canSetTimeControl }" aria-labelledby="lobby-time-control">
          <span id="lobby-time-control" class="setting-label">{{ i18n.locale === 'en' ? 'Time control' : 'Контроль времени' }}</span>
          <strong v-if="!canSetTimeControl" class="current-time-control mono">{{ currentTimeLabel }}</strong>
          <div v-else class="tc-pills">
            <strong v-if="!hasCurrentPreset" class="current-time-control mono">{{ currentTimeLabel }}</strong>
            <button
              v-for="preset in tcOptions"
              :key="preset.label"
              type="button"
              class="tiny pill mono"
              :class="{ active: isCurrentTc(preset.tc) }"
              :aria-pressed="isCurrentTc(preset.tc)"
              @click="setTimeControl(preset.tc)"
            >
              {{ preset.label }}
            </button>
          </div>
        </section>
        <!-- 4 слота игроков -->
        <section class="panel players-panel" aria-labelledby="lobby-players-heading">
          <div class="panel-head">
            <h2 id="lobby-players-heading">{{ i18n.locale === 'en' ? 'Players at Table' : 'Игроки за столом' }}</h2>
            <span class="hint">{{ lobby.players.length }}/{{ capacity }} {{ i18n.t.home.playersCount }}</span>
          </div>

          <div class="panel-body">
            <!-- Режим команд (для хоста обычных столов) -->
            <div v-if="!quick && !lobby.rematchOf && isHost && !isFreeForAll(lobby.mode)" class="team-mode-selector">
              <span class="dim tiny">{{ i18n.locale === 'en' ? 'Team mode:' : 'Режим команд:' }}</span>
              <div class="team-mode-pills">
                <button
                  type="button"
                  class="tiny pill"
                  :class="{ active: lobby.teamMode === 'auto' }"
                  @click="setTeamMode('auto')"
                >
                  {{ i18n.t.createModal.teamBalanceAuto }}
                </button>
                <button
                  type="button"
                  class="tiny pill"
                  :class="{ active: lobby.teamMode === 'random' }"
                  @click="setTeamMode('random')"
                >
                  {{ i18n.t.createModal.teamBalanceRandom }}
                </button>
                <button
                  type="button"
                  class="tiny pill"
                  :class="{ active: lobby.teamMode === 'manual' }"
                  @click="setTeamMode('manual')"
                >
                  {{ i18n.locale === 'en' ? 'Custom' : 'Ручной' }}
                </button>
              </div>
            </div>

            <div class="slots">
              <div
                v-for="(p, i) in lobby.players"
                :key="p.userId"
                class="slot-card"
                :class="{ 'is-ready': p.ready, 'is-me': p.userId === me?.id }"
              >
                <div class="slot-idx mono">{{ i + 1 }}</div>
                <div class="slot-avatar">
                  <span class="dot" :class="{ on: p.online }" :title="p.online ? (i18n.locale === 'en' ? 'Online' : 'В сети') : (i18n.locale === 'en' ? 'Offline' : 'Не в сети')"></span>
                </div>
                <div class="slot-info">
                  <div class="slot-name-row">
                    <span class="slot-name">{{ p.username }}</span>
                    <span v-if="p.host" class="host-crown" :title="i18n.locale === 'en' ? 'Table creator' : 'Создатель стола'">
                      <AppIcon name="crown" :size="12" /> {{ i18n.locale === 'en' ? 'Host' : 'Хост' }}
                    </span>
                  </div>
                  <div v-if="lobby.teamMode === 'manual' && !isFreeForAll(lobby.mode)" class="team-picker">
                    <button
                      type="button"
                      class="tiny pill"
                      :class="{ active: p.teamChoice === 1 }"
                      :disabled="p.userId !== me?.id || (p.teamChoice !== 1 && team1Count >= capacity / 2)"
                      @click="chooseTeam(p.teamChoice === 1 ? null : 1)"
                    >
                      {{ lobby.mode === 'bughouse' ? (i18n.locale === 'en' ? 'Team 1' : 'Команда 1') : (i18n.locale === 'en' ? 'White' : 'Белые') }} ({{ team1Count }}/{{ capacity / 2 }})
                    </button>
                    <button
                      type="button"
                      class="tiny pill"
                      :class="{ active: p.teamChoice === 2 }"
                      :disabled="p.userId !== me?.id || (p.teamChoice !== 2 && team2Count >= capacity / 2)"
                      @click="chooseTeam(p.teamChoice === 2 ? null : 2)"
                    >
                      {{ lobby.mode === 'bughouse' ? (i18n.locale === 'en' ? 'Team 2' : 'Команда 2') : (i18n.locale === 'en' ? 'Black' : 'Чёрные') }} ({{ team2Count }}/{{ capacity / 2 }})
                    </button>
                  </div>
                  <span class="slot-rating mono dim">{{ p.isGuest ? (i18n.locale === 'en' ? 'Guest · training games' : 'Гость · тренировочные партии') : p.isBot ? (i18n.locale === 'en' ? `Bot strength: ${p.rating}` : `Уровень бота: ${p.rating}`) : `Elo · ${modeLabel(lobby.mode)}: ${p.rating}` }}</span>
                </div>

                <div class="slot-status">
                  <BotHoverCard v-if="p.isBot" :username="p.username" :rating="p.rating">
                    <span class="bot-badge">
                      {{ i18n.locale === 'en' ? 'Bot Lvl.' : 'Бот Ур.' }}{{ p.botLevel || eloToLevel(p.rating) }} · {{ (i18n.locale === 'en' && getBotPersonality(p.username)?.badgeEn) || getBotPersonality(p.username)?.badge || (i18n.locale === 'en' ? 'AI' : 'ИИ') }}
                    </span>
                  </BotHoverCard>
                  <span class="ready-badge" :class="p.ready ? 'ready' : 'waiting'">
                    <AppIcon v-if="p.ready" name="check" :size="12" /><span>{{ p.ready ? (i18n.locale === 'en' ? 'Ready' : 'Готов') : (i18n.locale === 'en' ? 'Waiting…' : 'Ждём…') }}</span>
                  </span>
                  <button
                    v-if="isHost && !quick && p.userId !== me?.id"
                    class="small danger icon-only"
                    :title="p.isBot ? (i18n.locale === 'en' ? `Remove bot ${p.username}` : `Убрать бота ${p.username}`) : (i18n.locale === 'en' ? 'Kick player' : 'Исключить игрока')"
                    :aria-label="p.isBot ? (i18n.locale === 'en' ? `Remove bot ${p.username}` : `Убрать бота ${p.username}`) : (i18n.locale === 'en' ? `Kick ${p.username}` : `Исключить ${p.username}`)"
                    @click="kick(p.userId, p.username, p.isBot)"
                  >
                    <AppIcon name="close" :size="14" />
                  </button>
                </div>
              </div>

              <!-- Пустые слоты -->
              <div
                v-for="i in capacity - lobby.players.length"
                :key="'empty' + i"
                class="slot-card empty-slot"
              >
                <div class="slot-idx mono">{{ lobby.players.length + i }}</div>
                <div class="slot-info">
                  <span class="slot-name dim">{{ i18n.locale === 'en' ? 'Waiting for player…' : 'Ожидание игрока…' }}</span>
                  <span v-if="hasPockets(lobby.mode)" class="dim tiny">{{ i18n.locale === 'en' ? 'You can fill empty seats with bots' : 'Свободные места можно заполнить ботами' }}</span>
                </div>
                <button
                  v-if="isHost && !quick && lobby.startLayout !== 'shuffled'"
                  type="button"
                  class="small ghost add-bot-slot-btn"
                  :title="i18n.locale === 'en' ? 'Add bot with random style' : 'Добавить бота со случайным стилем'"
                  @click="addBot"
                >
                  <AppIcon name="plus" :size="13" />
                  <span>{{ i18n.locale === 'en' ? 'Bot' : 'Бот' }}</span>
                </button>
              </div>
            </div>

            <!-- Нижняя панель: только когда есть кого призвать -->
            <div v-if="offlinePlayers.length" class="lobby-tools">
              <button
                class="brass"
                @click="summon"
                :title="i18n.locale === 'en' ? 'Send browser notification to offline players' : 'Отправить браузерное уведомление офлайн-игрокам'"
              >
                <AppIcon name="bell" :size="15" />
                {{ i18n.locale === 'en' ? `Summon players (${offlinePlayers.length} offline)` : `Призвать игроков (${offlinePlayers.length} не в сети)` }}
              </button>
            </div>
          </div>
        </section>

        <section class="start-section panel" :class="`phase-${startPhase}`" aria-labelledby="lobby-start-heading">
          <!-- Автостарт и пауза рядом с действиями -->
          <div v-if="quick || lobby.rematchOf" class="auto-lobby-banner">
            <div class="auto-banner-info">
              <span class="countdown-chip" :class="{ paused: countdown?.paused }">
                <span v-if="countdown?.paused">{{ i18n.locale === 'en' ? 'Paused' : 'Пауза' }} ({{ countdown?.pausedCount }}/{{ countdown?.neededCount }})</span>
                <span v-else>{{ countdown?.seconds != null
                  ? (i18n.locale === 'en' ? `Auto-start in ${countdown.seconds}s` : `Автостарт через ${countdown.seconds} с`)
                  : (i18n.locale === 'en' ? 'Waiting for auto-start' : 'Ожидание автостарта') }}</span>
              </span>
              <p class="dim tiny auto-hint">
                {{ lobby.rematchOf
                  ? (i18n.locale === 'en' ? 'Same players, bot strength and settings. You can pause the countdown.' : 'Тот же состав, сила ботов и настройки. Отсчёт можно приостановить.')
                  : lobby.mode === 'crazyhouse'
                    ? (i18n.locale === 'en' ? 'People replace bots. You can wait for an opponent.' : 'Человек заменяет бота. Можно дождаться соперника.')
                    : (i18n.locale === 'en' ? 'Incoming humans displace bots. Teams are balanced adaptively.' : 'Вход человека вытесняет бота. При 2 игроках команды балансируются адаптивно.') }}
              </p>
            </div>
            <button
              v-if="quick"
              class="small brass pause-btn"
              :class="{ active: isPausedByMe }"
              @click="togglePause"
            >
              {{ isPausedByMe ? i18n.t.lobby.cancelWaitBtn : i18n.t.lobby.waitBtn }}
            </button>
          </div>
          <!-- Нижняя полоса управления готовностью и стартом (Lichess style) -->
          <div class="start-bar">
            <div class="start-info">
              <div class="start-heading-row">
                <span class="start-state-icon" aria-hidden="true"><AppIcon :name="startPhase === 'ready' ? 'check' : startPhase === 'error' ? 'close' : 'clock'" :size="17" /></span>
                <h2 id="lobby-start-heading">{{ startHeading }}</h2>
              </div>
              <p v-if="!quick && !lobby.rematchOf && countdown?.seconds != null" class="countdown-live-hint" role="status">
                {{ countdown.paused ? (i18n.locale === 'en' ? 'Start paused' : 'Старт приостановлен') : (i18n.locale === 'en' ? `Starting in ${countdown.seconds}s` : `Старт через ${countdown.seconds} с`) }}
              </p>
              <p v-if="error" class="error-text start-error" role="alert">
                {{ error }}
              </p>
              <p v-else-if="countdown?.paused" class="dim start-detail">
                {{ i18n.locale === 'en' ? 'You can finish preparing before the game starts.' : 'Можно закончить подготовку перед началом партии.' }}
              </p>
              <p v-else-if="countdown?.seconds != null" class="dim start-detail">
                {{ i18n.locale === 'en' ? 'The game will open automatically.' : 'Партия откроется автоматически.' }}
              </p>
              <p v-else-if="lobby.players.length < capacity" class="dim start-detail">
                {{ i18n.locale === 'en' ? `${capacity} players needed to start. Current: ${lobby.players.length}/${capacity}.` : `Для начала матча нужно ${capacity} игрока. Сейчас: ${lobby.players.length}/${capacity}.` }}
              </p>
              <p v-else-if="!allReady" class="dim start-detail">
                {{ i18n.locale === 'en' ? 'All players must confirm readiness.' : 'Все игроки должны подтвердить готовность.' }}
              </p>
            </div>

            <div class="start-btns">
              <button
                class="ready-toggle-btn"
                :class="{ active: iAmReady, 'ready-prominent': !isHost && !iAmReady }"
                :aria-pressed="iAmReady"
                @click="setReady"
              >
                <AppIcon v-if="iAmReady" name="check" :size="14" />
                {{ iAmReady ? (i18n.locale === 'en' ? 'Cancel readiness' : 'Отменить готовность') : (i18n.locale === 'en' ? 'I am ready' : 'Я готов') }}
              </button>

              <button
                v-if="isHost && !quick && countdown?.seconds !== null && countdown?.seconds !== undefined && countdown.seconds > 0 && !countdown.paused"
                class="cancel-start-btn big"
                @click="cancelStart"
              >
                <AppIcon name="close" :size="14" />
                {{ i18n.locale === 'en' ? `Cancel (${countdown.seconds}s)` : `Отмена (${countdown.seconds} с)` }}
              </button>

              <button
                v-else-if="isHost"
                class="primary big start-game-btn"
                :disabled="!quick && !allReady"
                @click="start"
              >
                <AppIcon name="play" :size="14" />
                {{ i18n.locale === 'en' ? 'Start Game' : 'Начать игру' }}
              </button>
            </div>
          </div>
        </section>
      </div>
      <div class="lobby-secondary">
        <section class="lobby-mode-preview panel" aria-labelledby="lobby-preview-heading">
          <div class="panel-head">
            <h2 id="lobby-preview-heading">{{ i18n.locale === 'en' ? 'Board preview' : 'Поле для игры' }}</h2>
            <span class="hint">{{ modeLabel(lobby.mode) }}</span>
          </div>
          <div class="preview-frame">
            <ModeBoardPreview :mode="lobby.mode" :start-layout="lobby.startLayout" />
          </div>
          <div class="preview-description">
            <strong>{{ modeGuide(lobby.mode, i18n.locale).players }}</strong>
            <p>{{ modeGuide(lobby.mode, i18n.locale).summary }}</p>
            <p>{{ modeGuide(lobby.mode, i18n.locale).goal }}</p>
            <p v-if="hasPockets(lobby.mode)">{{ i18n.locale === 'en' ? 'Bots can use pocket pieces.' : 'Боты умеют выставлять фигуры из кармана.' }}</p>
          </div>
        </section>

        <!-- Чат лобби -->
        <section class="panel chat-panel">
          <div class="panel-head">
            <h3>{{ i18n.t.lobby.chatTitle }}</h3>
            <span class="hint">{{ chat.length }} {{ i18n.locale === 'en' ? 'messages' : 'сообщений' }}</span>
          </div>
          <div class="panel-body chat-body">
            <div ref="chatBox" class="chat-log">
              <div v-for="m in chat" :key="m.id" class="chat-msg" :class="{ system: m.system }">
                <template v-if="m.system">
                  <span class="dim system-msg">{{ m.text }}</span>
                </template>
                <template v-else>
                  <span class="chat-user">{{ m.username }}:</span>
                  <span class="chat-text">{{ m.text }}</span>
                </template>
              </div>
              <div v-if="!chat.length" class="empty-chat dim">
                {{ i18n.locale === 'en' ? 'No messages yet. Say hello!' : 'Сообщений пока нет. Напишите что-нибудь игрокам!' }}
              </div>
            </div>
            <form class="chat-input-row" @submit.prevent="sendChat">
              <input v-model="chatText" :placeholder="i18n.t.lobby.chatPlaceholder" maxlength="300" />
              <button type="submit" class="primary">{{ i18n.t.lobby.sendBtn }}</button>
            </form>
          </div>
        </section>
      </div>
    </div>

    <!-- Всплывающее уведомление -->
    <div v-if="toastText" class="toast">{{ toastText }}</div>
  </div>

  <div v-else class="empty">{{ i18n.locale === 'en' ? 'Loading table…' : 'Загрузка стола…' }}</div>
</template>

<style scoped>
.lobby-page {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.lobby-hero {
  padding: 22px 28px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 24px;
  flex-wrap: wrap;
  border-color: color-mix(in srgb, var(--accent-2) 30%, var(--line));
}

.hero-title-row {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 6px;
}

.hero-title-row h1 {
  font-size: 24px;
}

.hero-desc {
  margin: 0;
  max-width: 580px;
}

/* Код лобби */
.code-box {
  display: grid;
  grid-template-areas: "actions code";
  grid-template-columns: auto auto;
  align-items: center;
  gap: 16px;
  min-width: 0;
}
.code-main {
  grid-area: code;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
}
@media (max-width: 640px) {
  .code-box {
    grid-template-areas: "code" "actions";
    grid-template-columns: minmax(0, 1fr);
    gap: 10px;
    width: 100%;
  }
  .code-main { align-items: flex-start; }
  .code-box .code-actions { flex-direction: row; flex-wrap: wrap; }
}

.code-label {
  font-size: 11.5px;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--ink-3);
  font-weight: 600;
}

.code-display {
  background: var(--surface-inset);
  border: 2px dashed var(--accent-2);
  padding: 8px 18px;
  border-radius: var(--r-m);
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 10px;
  transition: all 0.15s;
}

.code-display:hover {
  background: color-mix(in srgb, var(--accent-2) 12%, var(--surface-inset));
  border-color: var(--accent);
  transform: scale(1.02);
}

.code-text {
  font-size: 24px;
  font-weight: 800;
  letter-spacing: 0.22em;
  color: var(--accent-2);
}

.copy-icon {
  display: inline-flex;
  color: var(--ink-3);
}

.code-actions {
  grid-area: actions;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 6px;
}

/* Сетка страницы: панели равной высоты */
.lobby-layout {
  display: grid;
  grid-template-columns: 1.35fr 1fr;
  gap: 20px;
  align-items: stretch;
}
@media (max-width: 900px) {
  .lobby-layout {
    grid-template-columns: 1fr;
  }
}

.players-panel,
.chat-panel {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.players-panel > .panel-body,
.chat-panel > .panel-body {
  flex: 1;
  display: flex;
  flex-direction: column;
}

/* Слоты */
.slots {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.slot-card {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 12px 16px;
  border: 1px solid var(--line);
  border-radius: var(--r-m);
  background: var(--surface-inset);
  transition: all 0.15s;
}

.slot-card.is-ready {
  border-color: color-mix(in srgb, var(--ok) 45%, var(--line));
  background: color-mix(in srgb, var(--ok) 6%, var(--surface-inset));
}

.slot-card.is-me {
  box-shadow: inset 0 0 0 1.5px var(--accent-2);
}

.slot-idx {
  font-size: 16px;
  font-weight: 700;
  color: var(--ink-3);
  width: 20px;
}

.slot-info {
  flex: 1;
  min-width: 0;
}

.slot-name-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.slot-name {
  font-size: 15px;
  font-weight: 600;
}

.host-crown {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--accent);
  font-size: 11.5px;
  font-weight: 700;
  background: var(--accent-soft);
  padding: 2px 8px;
  border-radius: var(--r-xs);
}

.slot-status {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

.ready-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 4px 12px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  border: 1px solid;
  white-space: nowrap;
  flex-shrink: 0;
  line-height: 1;
}

.ready-badge.ready {
  color: var(--ok);
  border-color: var(--ok);
  background: color-mix(in srgb, var(--ok) 12%, transparent);
}

.ready-badge.waiting {
  color: var(--ink-3);
  border-color: var(--line-2);
  background: transparent;
}

.empty-slot {
  border-style: dashed;
  background: transparent;
  opacity: 0.75;
}

.add-bot-slot-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  font-size: 11.5px;
  border-radius: var(--r-xs);
  border: 1px dashed var(--line-2);
  color: var(--ink-2);
  background: var(--surface);
  cursor: pointer;
  transition: all 0.15s ease;
}

.add-bot-slot-btn:hover {
  border-color: var(--accent);
  color: var(--accent);
  background: var(--surface-2);
}

.lobby-tools {
  margin-top: 16px;
  display: flex;
  gap: 10px;
}

/* Чат */
.chat-panel {
  display: flex;
  flex-direction: column;
}

.chat-body {
  flex: 1;
  height: auto;
  min-height: 320px;
  display: flex;
  flex-direction: column;
}

.chat-log {
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-right: 4px;
}

.chat-msg {
  font-size: 13.5px;
  line-height: 1.4;
  word-break: break-word;
}

.chat-user {
  font-weight: 600;
  color: var(--accent-2);
  margin-right: 6px;
}

.system-msg {
  font-style: italic;
  font-size: 12.5px;
  color: var(--accent-1, #eab308);
}

.empty-chat {
  margin: auto;
  font-size: 13px;
}

.chat-input-row {
  display: flex;
  gap: 8px;
  margin-top: 12px;
}

/* Старт-бар */
.start-bar {
  padding: 16px 24px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
  flex-wrap: wrap;
}

.start-info p {
  margin: 0;
  font-size: 14px;
}

.start-error {
  color: var(--danger, #ef4444) !important;
  font-weight: 600;
}

.ok-hint {
  color: var(--ok);
  font-weight: 600;
}

.start-btns {
  display: flex;
  align-items: center;
  gap: 12px;
}

.ready-toggle-btn {
  padding: 9px 18px;
  font-size: 14px;
  font-weight: 600;
  border-color: var(--line-2);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}

.ready-toggle-btn.active {
  background: color-mix(in srgb, var(--ok) 16%, var(--surface-2));
  color: var(--ok);
  border-color: var(--ok);
}

.cancel-start-btn {
  background: color-mix(in srgb, var(--danger, #ef4444) 16%, var(--surface-2));
  color: var(--danger, #ef4444);
  border: 1px solid var(--danger, #ef4444);
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
}

.cancel-start-btn:hover {
  background: color-mix(in srgb, var(--danger, #ef4444) 26%, var(--surface-2));
}

.countdown-live-hint {
  color: var(--accent-2);
  font-weight: 700;
  animation: pulse-countdown 1s ease-in-out infinite alternate;
}

@keyframes pulse-countdown {
  from { opacity: 0.75; }
  to { opacity: 1; }
}

.auto-lobby-banner {
  display: flex;
  justify-content: space-between;
  align-items: center;
  background: color-mix(in srgb, var(--accent) 10%, var(--surface-inset));
  border: 1px solid var(--accent-2);
  border-radius: var(--r-m);
  padding: 12px 16px;
  margin-bottom: 16px;
  gap: 12px;
}

.countdown-chip {
  display: inline-flex;
  font-weight: 700;
  font-size: 14px;
  color: var(--accent-2);
}

.countdown-chip.paused {
  color: var(--warn, #e5a50a);
}

.auto-hint {
  margin: 4px 0 0 0;
  font-size: 12px;
}

.pause-btn.active {
  background: var(--warn, #e5a50a);
  color: #000;
}

.bot-badge {
  font-size: 11px;
  font-weight: 600;
  background: color-mix(in srgb, var(--accent) 16%, var(--surface-2));
  color: var(--accent-2);
  border: 1px solid var(--accent-2);
  border-radius: 999px;
  padding: 2px 8px;
  display: inline-flex;
  align-items: center;
  white-space: nowrap;
}

.team-mode-selector {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 12px;
}

.tc-selector {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 16px;
  flex-wrap: wrap;
}

.team-mode-pills, .team-picker, .tc-pills {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 6px;
}

.pill {
  padding: 3px 9px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: var(--surface-inset);
  cursor: pointer;
  font-size: 12px;
  transition: all 0.15s;
}

.pill.active {
  background: var(--accent-2);
  color: var(--surface);
  border-color: var(--accent-2);
}

.toast {
  position: fixed;
  bottom: 24px;
  left: 50%;
  transform: translateX(-50%);
  background: var(--surface-2);
  color: var(--ink);
  border: 1px solid var(--accent-2);
  border-radius: var(--r-m);
  padding: 12px 20px;
  box-shadow: var(--shadow-l);
  z-index: 2000;
  font-size: 14px;
}
</style>

<style scoped>
.lobby-layout { grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); align-items: stretch; gap: 20px; }
.lobby-primary, .lobby-secondary { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.mode-panel, .time-control-panel { padding: 16px 20px; }
.mode-panel .tc-selector, .time-control-panel { margin-bottom: 0; }
.mode-selector select { flex: 1; min-width: 0; }
.players-panel { height: auto; }
.lobby-mode-preview { min-width: 0; overflow: hidden; }
.lobby-mode-preview > .panel-head { height: 52px; min-height: 52px; }
.lobby-mode-preview > .panel-head h2 { font-size: 16px; white-space: nowrap; }
.lobby-mode-preview > .panel-head .hint { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.preview-frame { height: 252px; display: flex; align-items: center; justify-content: center; padding: 8px 16px; background: var(--surface-inset); border-bottom: 1px solid var(--line); }
.preview-frame :deep(.mode-preview) { max-width: 440px; }
.preview-frame :deep(.multi-board-wrap:not(.double)) { width: min(100%, 225px); height: auto; aspect-ratio: 1; }
.preview-frame :deep(.standard-boards svg) { max-height: 220px; }
.preview-frame :deep(.bughouse .standard-boards svg) { max-width: 195px; }
.preview-description { padding: 10px 16px; min-height: 98px; }
.preview-description strong { font-size: 12px; }
.preview-description p { margin: 4px 0 0; font-size: 12px; line-height: 1.35; color: var(--ink-2); }
.chat-panel { height: 280px; min-height: 0; overflow: hidden; }
.chat-panel > .chat-body { min-height: 0; overflow: hidden; }
.chat-log { min-height: 0; overscroll-behavior: contain; }
.chat-input-row { flex: none; }
.chat-input-row input { min-width: 0; flex: 1; }
.start-section { overflow: hidden; }
.start-section .auto-lobby-banner { margin: 0; border: 0; border-radius: 0; border-bottom: 1px solid var(--line); }
.start-bar { padding: 16px 20px; }
.start-btns { flex-wrap: wrap; gap: 8px; }
.start-info .countdown-live-hint { margin-bottom: 6px; }
.slot-name { overflow-wrap: anywhere; }
.slot-name-row { flex-wrap: wrap; }
.slot-status { flex-wrap: wrap; justify-content: flex-end; max-width: 45%; }
@media (width > 900px) {
  .lobby-primary .start-section { margin-top: auto; }
  .preview-description { height: 98px; overflow-y: auto; overscroll-behavior: contain; }
  /* Messages scroll inside the chat rather than determining the height of both columns. */
  .lobby-secondary .chat-panel { flex: 1 0 0; height: auto; min-height: 220px; contain: size; }
}
@media (max-width: 900px) {
  .lobby-layout { display: flex; flex-direction: column; gap: 16px; }
  .lobby-primary, .lobby-secondary { display: contents; }
  .lobby-layout > *, .lobby-primary > *, .lobby-secondary > * { min-width: 0; width: 100%; }
  .mode-panel { order: 1; }
  .lobby-mode-preview { order: 2; }
  .time-control-panel { order: 3; }
  .players-panel { order: 4; }
  .start-section { order: 5; }
  .chat-panel { order: 6; }
}
@media (max-width: 480px) {
  .lobby-page { gap: 14px; }
  .lobby-hero { padding: 16px; gap: 16px; }
  .hero-title-row h1 { font-size: 21px; }
  .code-actions { flex-wrap: wrap; }
  .mode-panel, .time-control-panel, .start-bar { padding: 14px; }
  .preview-frame { height: auto; min-height: clamp(208px, 62vw, 252px); padding: 8px 10px; }
  .preview-description { padding: 10px 14px; }
  .slot-card { padding: 10px; gap: 7px; flex-wrap: wrap; }
  .slot-idx { width: 14px; }
  .slot-info { flex: 1; min-width: 130px; }
  .slot-status { max-width: 100%; margin-left: auto; gap: 6px; }
  .slot-name { font-size: 14px; }
  .start-btns { width: 100%; }
  .start-btns > button { flex: 1; }
  .chat-panel { height: 270px; }
  .auto-lobby-banner { align-items: flex-start; padding: 12px 14px; }
  .pause-btn { flex: none; }
}
.setting-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 10px; }
.setting-label { font-size: 12px; font-weight: 600; color: var(--ink-2); }
.mode-rules { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; color: var(--ink-3); text-decoration: none; }
.mode-rules:hover { color: var(--accent); text-decoration: underline; }
.lobby-shuffle { display: grid; gap: 5px; margin-top: 9px; }
.lobby-shuffle small { font-size: 11.5px; line-height: 1.4; }
.mode-select-wrap { position: relative; min-width: 0; }
.mode-select-wrap select { appearance: none; -webkit-appearance: none; width: 100%; min-width: 0; min-height: 42px; padding: 9px 40px 9px 12px; border: 1px solid var(--line); border-radius: var(--r-s); background: var(--surface-inset); color: var(--ink); font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; text-overflow: ellipsis; }
.mode-select-wrap select:hover:not(:disabled) { border-color: var(--line-2); background: var(--surface-2); }
.mode-select-wrap select:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.mode-select-wrap.disabled select { cursor: default; opacity: .65; }
.mode-chevron { position: absolute; right: 12px; top: 50%; transform: translateY(-50%); color: var(--ink-3); pointer-events: none; }
.time-control-panel { flex-direction: column; align-items: flex-start; gap: 10px; }
.time-control-panel .tc-pills { min-width: 0; }
.time-control-panel.is-readonly { flex-direction: row; align-items: center; justify-content: space-between; min-height: 60px; }
.current-time-control { display: inline-flex; align-items: center; padding: 3px 10px; border-radius: var(--r-s); border: 1px solid var(--line); background: var(--surface-inset); color: var(--ink); font-size: 13px; }
@media (width > 900px) { .time-control-panel { flex-flow: row wrap; align-items: center; gap: 8px 12px; } }
.start-section { border-color: color-mix(in srgb, var(--accent) 28%, var(--line)); }
.start-section.phase-ready { border-color: color-mix(in srgb, var(--ok) 45%, var(--line)); }
.start-section.phase-error { border-color: var(--danger, #ef4444); }
.start-bar { display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; }
.start-heading-row { display: flex; align-items: center; gap: 9px; margin-bottom: 7px; }
.phase-ready .start-heading-row { margin-bottom: 0; }
.phase-ready .start-heading-row h2 { font-size: 14px; color: var(--ok); }
.start-heading-row h2 { font-size: 16px; font-weight: 650; line-height: 1.3; margin: 0; }
.start-state-icon { width: 28px; height: 28px; display: inline-flex; align-items: center; justify-content: center; flex: none; border-radius: 50%; background: var(--surface-inset); color: var(--ink-3); }
.phase-ready .start-state-icon { background: color-mix(in srgb, var(--ok) 12%, var(--surface)); color: var(--ok); }
.phase-countdown .start-state-icon, .phase-paused .start-state-icon { background: var(--accent-soft); color: var(--accent); }
.phase-error .start-state-icon { color: var(--danger, #ef4444); }
.start-info p { font-size: 12px; line-height: 1.5; }
.start-info .start-detail { color: var(--ink-2); }
.start-btns { display: flex; align-items: stretch; gap: 8px; width: 100%; }
.start-btns > button { min-height: 42px; border-radius: var(--r-s); display: inline-flex; align-items: center; justify-content: center; gap: 7px; font-size: 13px; }
.start-btns .ready-toggle-btn { flex: 1; padding: 9px 12px; white-space: normal; background: var(--surface); }
.start-btns .ready-toggle-btn.active { background: color-mix(in srgb, var(--ok) 7%, var(--surface)); }
.start-btns .start-game-btn, .start-btns .cancel-start-btn { flex: 1.35; padding: 9px 16px; font-weight: 650; }
.start-btns .ready-prominent { background: var(--accent); color: var(--surface); border-color: var(--accent); }
.start-game-btn:disabled { opacity: .45; cursor: not-allowed; }
.start-btns > button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
@media (max-width: 480px) { .start-heading-row h2 { font-size: 15px; } .start-btns > button { padding-inline: 9px; } }
@media (prefers-reduced-motion: reduce) { .countdown-live-hint { animation: none; } }
</style>
