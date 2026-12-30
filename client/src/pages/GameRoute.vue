<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { GameMode, GameState, GuestMatchReceipt } from 'shared';
import { isMultiplayer } from 'shared';
import { api, ApiError } from '../api/rest';
import { trackPublicGameView } from '../utils/analytics';
import { getSocket } from '../api/socket';
import { useAuthStore } from '../stores/auth';
import { useI18n } from '../stores/i18n';
import ArchivedGuestResult from '../components/ArchivedGuestResult.vue';
import AppIcon from '../components/AppIcon.vue';
import { useConnectionStore } from '../stores/connection';
import ClashGamePage from './ClashGamePage.vue';
import GamePage from './GamePage.vue';
import MultiGamePage from './MultiGamePage.vue';

const route = useRoute();
const conn = useConnectionStore();
const auth = useAuthStore();
const i18n = useI18n();
const socket = getSocket();
const detectedMode = ref<GameMode | null>(null);
const initialState = ref<GameState | null>(null);
const receipt = ref<GuestMatchReceipt | null>(null);
const failed = ref(false);
const invalid = ref(false);
let generation = 0;
let trackedGameId: number | null = null;
// A finished socket state may be reconstructed from the registered archive.
// Keep it as fallback until HTTP distinguishes a live game from a saved receipt.
let source: 'pending' | 'socket' | 'personal' = 'pending';
let socketState: GameState | null = null;

function displayState(state: GameState): void {
  if (state.analyticsPublic === true && trackedGameId !== state.gameId) {
    trackedGameId = state.gameId;
    trackPublicGameView(state.gameId, state.analyticsPublic);
  }
  initialState.value = state;
  detectedMode.value = state.mode;
  failed.value = false;
}

function onGameState(st: GameState): void {
  if (st.gameId !== Number(route.params.id) || invalid.value || source === 'personal') return;
  socketState = st;
  if (source === 'socket' || st.status === 'active') displayState(st);
}

function ordinaryMatch(): void {
  source = 'socket';
  if (socketState) displayState(socketState);
  else detectedMode.value = 'team';
}

async function loadMode(): Promise<void> {
  const run = ++generation;
  const rawId = String(route.params.id);
  const id = Number(rawId);
  const current = () => run === generation && rawId === String(route.params.id);
  source = 'pending';
  socketState = null;
  detectedMode.value = null;
  initialState.value = null;
  receipt.value = null;
  failed.value = false;
  // Negative IDs are the live demo games; positive archive IDs are PostgreSQL Int.
  invalid.value = !/^-?[1-9]\d*$/.test(rawId) || !Number.isSafeInteger(id) || id > 2147483647;
  if (invalid.value) return;

  socket.emit('game:watch', id);
  try {
    const { state } = await api.get<{ state: GameState }>(`/api/games/${id}/state`);
    if (current()) {
      source = 'socket';
      // Prefer a newer terminal socket event over a racing active HTTP snapshot.
      if (state?.gameId === id) displayState(socketState ?? state);
      else ordinaryMatch();
    }
    return;
  } catch (e) {
    if (!current()) return;
    if (!(e instanceof ApiError) || e.status !== 404 || id < 1) {
      ordinaryMatch();
      return;
    }
  }

  if (!auth.checked && !await auth.check()) {
    if (current()) failed.value = true;
    return;
  }
  if (!current()) return;
  const owner = auth.user?.id;
  if (owner) {
    try {
      const result = await api.get<GuestMatchReceipt>(`/api/games/${id}/my-guest-result`);
      if (!current()) return;
      if (owner !== auth.user?.id || result.ownerId !== owner || result.gameId !== id) {
        // A second tab can switch the cookie independently of this tab's store.
        // A changed identity triggers a fresh lookup; never show a mismatched receipt.
        await auth.check();
        if (current()) failed.value = true;
        return;
      }
      source = 'personal';
      detectedMode.value = null;
      initialState.value = null;
      receipt.value = result;
      return;
    } catch (e) {
      if (!current() || owner !== auth.user?.id) return;
      if (!(e instanceof ApiError) || ![401, 403, 404].includes(e.status)) {
        failed.value = true;
        return;
      }
    }
  }
  ordinaryMatch();
}

watch(() => route.params.id, loadMode);
watch(() => auth.user?.id, (_next, previous) => {
  if (previous != null && source !== 'socket') void loadMode();
});
onMounted(() => {
  socket.on('game:state', onGameState);
  void loadMode();
});
onBeforeUnmount(() => {
  ++generation;
  socket.off('game:state', onGameState);
});
</script>

<template>
  <ArchivedGuestResult
    v-if="receipt && receipt.ownerId === auth.user?.id"
    :key="`result-${receipt.gameId}`"
    :result="receipt"
  />
  <ClashGamePage v-else-if="initialState?.clash && detectedMode === 'duo-clash'"
    :key="initialState.gameId" :initial-state="initialState" />
  <MultiGamePage
    v-else-if="detectedMode && isMultiplayer(detectedMode)"
    :key="`multi-${route.params.id}`"
    :initial-state="initialState"
  />
  <GamePage v-else-if="detectedMode" :key="`classic-${route.params.id}`" />
  <div v-else-if="invalid" class="panel route-status">
    <p>{{ i18n.locale === 'en' ? 'Invalid match ID.' : 'Некорректный ID партии.' }}</p>
    <router-link to="/" class="button ghost">{{ i18n.locale === 'en' ? 'To lobby' : 'К столам' }}</router-link>
  </div>
  <div v-else class="panel route-status">
    <p role="status">{{ failed ? (i18n.locale === 'en' ? 'Could not load your result.' : 'Не удалось загрузить ваши итоги.') : (i18n.locale === 'en' ? 'Loading match…' : 'Загружаем партию…') }}</p>
    <button v-if="failed" @click="loadMode">{{ i18n.locale === 'en' ? 'Try again' : 'Попробовать ещё раз' }}</button>
  </div>
  <div v-if="initialState?.status === 'active' && conn.viewers[initialState.gameId] != null"
    class="viewers" :title="i18n.locale === 'en' ? 'Spectators' : 'Зрители'">
    <AppIcon name="eye" :size="16" />{{ conn.viewers[initialState.gameId] }}
  </div>
</template>

<style scoped>
.viewers { position:fixed; bottom:calc(12px + env(safe-area-inset-bottom)); left:12px; z-index:12; display:flex; align-items:center; gap:6px; padding:5px 10px; border:1px solid var(--line); background:var(--surface); color:var(--ink-2); border-radius:20px; font:600 12px var(--font-ui); box-shadow:0 2px 6px #0001; pointer-events:none; }
@media (max-width:640px), (max-height:500px) { .viewers { bottom:calc(5px + env(safe-area-inset-bottom)); left:5px; padding:3px 7px; opacity:.9; } }
.route-status { padding: 1.5rem; text-align: center; }
</style>
