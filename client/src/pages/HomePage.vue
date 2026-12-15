<script setup lang="ts">
import seoPages from '../content/seo-pages.json';
import HomeLiveGames from '../components/HomeLiveGames.vue';
import HomeFeedback from '../components/HomeFeedback.vue';
import QuickPlayPanel from '../components/QuickPlayPanel.vue';
import { trackGoal } from '../utils/analytics';
import { lobbyCapacity, GAME_MODES, supportsShuffledStart, shuffledStartLabel, modeLabel as sharedModeLabel } from 'shared';
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import type { LobbySummary, GameMode, TimeControl, TeamMode, StartLayout } from 'shared';
import { getBotPersonality, getBotTooltip, timeControlLabel } from 'shared';
import { useHomeFeed } from '../composables/useHomeFeed';
import { api } from '../api/rest';
import { useAuthStore } from '../stores/auth';
import { useI18n } from '../stores/i18n';
import CreateLobbyModal from '../components/CreateLobbyModal.vue';
import AppIcon from '../components/AppIcon.vue';
import { usePageSeo } from '../composables/useSeo';

const i18n = useI18n();

const router = useRouter();
const route = useRoute();
const privateHome = route.name === 'feedback-home';
usePageSeo({ canonical: '/', noindex: privateHome });
const homeTitle = ref<HTMLHeadingElement>();
const auth = useAuthStore();
const quickMode = ref<GameMode>('team');

const showCreateModal = ref(false);
const createLayout = ref<StartLayout>('standard');
const createBusy = ref(false);
const createError = ref('');

const joinCode = ref('');
const joinError = ref('');
const joinBusy = ref(false);

const { lobbies, liveGames, liveLoaded, loadingLobbies, lobbyError, loadLobbies, refreshSocket } = useHomeFeed((lobbyId, name, isRematch) => {
  const label = (isRematch ? i18n.t.game.rematchTable : name) ?? (i18n.locale === 'en' ? 'table' : 'лобби');
  const text = i18n.locale === 'en' ? `Invitation to “${label}”` : `Приглашение в стол «${label}»`;
  notifyBrowser(text);
  showToast(text, () => { if (lobbyId) router.push(`/lobby/${lobbyId}`); });
});
const autoLobbies = computed(() => lobbies.value.filter((l) => l.isAuto).sort((a, b) => a.mode.localeCompare(b.mode)));
const userLobbies = computed(() => lobbies.value.filter(l => !l.isAuto));

onMounted(async () => {
  if (!privateHome) void import('../utils/geographyVisit').then(({ recordLobbyVisit }) => recordLobbyVisit()).catch(() => {});
  await loadLobbies(); handleCtaAction(route.query.action);
});
onBeforeUnmount(() => clearTimeout(toastTimer));

// ---------- Toast ----------
const toast = ref<{ text: string; action?: () => void } | null>(null);
let toastTimer: number | undefined;

function showToast(text: string, action?: () => void): void {
  toast.value = { text, action };
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toast.value = null), 12000);
}

function notifyBrowser(text: string): void {
  try {
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification(i18n.t.nav.brand, { body: text, icon: '/favicon.svg' });
    }
  } catch {}
}

// ---------- Создание и вход ----------

async function openCreateModal(layout: StartLayout = 'standard'): Promise<void> {
  createLayout.value = layout;
  try { await auth.ensureGuest(); refreshSocket(); showCreateModal.value = true; }
  catch(e) { showToast(e instanceof Error ? e.message : 'Не удалось войти'); }
}

async function handleCreate(payload: { name: string; mode: GameMode; timeControl: TimeControl; private: boolean; teamMode?: TeamMode; startLayout?: StartLayout }) {
  createError.value = '';
  createBusy.value = true;
  try {
    await auth.ensureGuest(); refreshSocket();
    const res = await api.post<{ lobby: LobbySummary; code: string }>('/api/lobbies', payload);
    showCreateModal.value = false;
    await router.push(`/lobby/${res.lobby.id}`);
  } catch (e: any) {
    createError.value = e.message || 'Ошибка создания лобби';
  } finally {
    createBusy.value = false;
  }
}

async function joinByCode(): Promise<void> {
  const code = joinCode.value.trim().toUpperCase();
  if (!code || joinBusy.value) return;
  joinBusy.value = true; joinError.value = '';
  try { await auth.ensureGuest(); refreshSocket(); await router.push(`/lobby/${encodeURIComponent(code)}`); }
  catch(e) { joinError.value = e instanceof Error ? e.message : 'Не удалось войти'; }
  finally { joinBusy.value = false; }
}
async function enterLobby(l: LobbySummary): Promise<void> {
  if (joinBusy.value) return;
  joinBusy.value = true;
  try { await auth.ensureGuest(); refreshSocket(); await router.push(`/lobby/${l.id}`); }
  catch(e) { showToast(e instanceof Error ? e.message : 'Не удалось войти'); }
  finally { joinBusy.value = false; }
}

function playQuick(lobby: LobbySummary) { trackGoal('quick_play_clicked', { mode: lobby.mode }); void enterLobby(lobby); }

function handleCtaAction(action: unknown): void {
  if (action === 'quick') {
    quickMode.value = GAME_MODES.includes(route.query.mode as GameMode) ? route.query.mode as GameMode : 'team';
    const target = autoLobbies.value.find(l => l.mode === quickMode.value);
    if (target) {
      enterLobby(target);
    } else if (!lobbyError.value) {
      openCreateModal();
    }
  } else if (action === 'lobbies') {
    setTimeout(() => {
      document.getElementById('lobbies-section')?.scrollIntoView({ behavior: 'smooth' });
    }, 150);
  } else if (action === 'create') {
    const mode = route.query.mode as GameMode;
    if (GAME_MODES.includes(mode)) quickMode.value = mode;
    openCreateModal(route.query.layout === 'shuffled' && supportsShuffledStart(mode) ? 'shuffled' : 'standard');
  }
}

watch(
  () => [route.query.action, route.query.mode, route.query.layout],
  ([act]) => {
    if (act) handleCtaAction(act);
  },
);

function modeLabel(m: GameMode): string { return sharedModeLabel(m, i18n.locale); }

// Краткая сводка игроков лобби: боты — бейджем, люди — ником.
function lobbyRosterLabel(l: LobbySummary): string {
  return l.players
    .map((p) => {
      if (!p.isBot) return p.username;
      const perso = getBotPersonality(p.username);
      if (!perso) return i18n.locale === 'en' ? 'Bot' : 'Бот';
      return (i18n.locale === 'en' && perso.badgeEn) || perso.badge;
    })
    .join(', ');
}

function lobbyRosterTitle(l: LobbySummary): string {
  return l.players
    .map((p) => (p.isBot ? getBotTooltip(p.username, p.rating, i18n.locale) : `${p.username} · ${p.rating}`))
    .join('\n');
}
</script>

<template>
  <div class="home">
    <section class="home-banner" :aria-label="i18n.t.home.quickStartChip">
      <div class="banner-intro">
        <h1 ref="homeTitle" tabindex="-1">{{ seoPages['/'][i18n.locale].heading }}</h1>
        <p class="dim">{{ seoPages['/'][i18n.locale].intro }}</p>
      </div>
    </section>

    <div class="panel play-panel">
      <QuickPlayPanel
        v-model="quickMode"
        :lobby="autoLobbies.find(l => l.mode === quickMode)"
        :busy="joinBusy"
        :loading="loadingLobbies"
        :error="lobbyError"
        @play="playQuick"
        @retry="loadLobbies"
      />
    </div>

    <div class="home-grid">
      <div class="lobbies-col">
        <section class="panel tables-panel" id="lobbies-section" aria-labelledby="open-lobbies-heading">
          <div class="panel-head open-tables-head">
            <div class="open-tables-title">
              <h2 id="open-lobbies-heading">{{ i18n.t.home.openTablesHeading }}</h2>
              <span v-if="!loadingLobbies && !lobbyError" class="badge">{{ userLobbies.length }}</span>
            </div>
            <form class="quick-join ym-disable-clickmap" @submit.prevent="joinByCode">
              <input
                v-model="joinCode"
                :placeholder="i18n.t.home.tableCodePlaceholder"
                maxlength="6"
                class="mono join-input"
                :aria-label="i18n.t.home.tableCodePlaceholder"
                @input="joinError = ''"
              />
              <button type="submit" class="join-btn" :disabled="!joinCode.trim() || joinBusy">
                {{ i18n.t.home.joinTable }}
              </button>
            </form>
            <p v-if="joinError" class="error-text ym-disable-clickmap" role="alert">{{ joinError }}</p>
          </div>

          <div class="panel-body tables-body">
            <div v-if="lobbyError" class="empty ym-disable-clickmap" role="alert">{{ lobbyError }}</div>
            <div v-else-if="loadingLobbies" class="empty" role="status">{{ i18n.t.home.loadingTables }}</div>
            <div v-else-if="userLobbies.length" class="lobby-rows ym-disable-clickmap">
              <article
                v-for="l in userLobbies"
                :key="l.id"
                class="lobby-card"
              >
                <div class="lobby-card-main">
                  <div class="lobby-title-row">
                    <span class="lobby-name">{{ l.rematchOf != null ? i18n.t.game.rematchTable : l.name }}</span>
                    <span class="lobby-format">
                      {{ modeLabel(l.mode) }} · <span class="mono">{{ timeControlLabel(l.timeControl) }}</span>
                      <template v-if="l.startLayout === 'shuffled'"> · {{ shuffledStartLabel(i18n.locale) }}</template>
                    </span>
                  </div>
                  <div class="lobby-players-summary dim" :title="lobbyRosterTitle(l)">
                    {{ lobbyRosterLabel(l) }}
                  </div>
                </div>

                <div class="lobby-card-meta">
                  <span class="seats-indicator" :title="`${l.players.length}/${lobbyCapacity(l.mode)}`">
                    <span
                      v-for="s in lobbyCapacity(l.mode)"
                      :key="s"
                      class="seat-pip"
                      :class="{ filled: s <= l.players.length }"
                    ></span>
                    <span class="seats mono">{{ l.players.length }}/{{ lobbyCapacity(l.mode) }}</span>
                  </span>
                  <button class="primary small" @click.stop="enterLobby(l)">{{ i18n.locale === 'en' ? 'Join' : 'Войти' }}</button>
                </div>
              </article>
            </div>
            <div v-else class="empty empty-tables">
              <div class="table-pieces" aria-hidden="true">
                <img src="/pieces/cburnett/wN.svg" width="44" height="44" alt="" />
                <img src="/pieces/cburnett/bN.svg" width="44" height="44" alt="" />
              </div>
              <div>
                <p class="empty-title">{{ i18n.t.home.noTables }}</p>
                <p>{{ i18n.t.home.createFirstPrompt }}</p>
              </div>
            </div>

            <div class="table-create-actions">
              <button type="button" class="primary" :disabled="joinBusy" @click="openCreateModal()">
                <AppIcon name="plus" :size="17" />{{ i18n.t.home.createTable }}
              </button>
            </div>
          </div>
        </section>

        <section v-if="!auth.user || auth.user.isGuest" class="home-guide" aria-labelledby="home-guide-title">
          <details class="home-guide-disclosure">
            <summary><h2 id="home-guide-title"><span>{{ i18n.locale === 'en' ? 'About the modes and rules' : 'О режимах и правилах' }}</span><AppIcon name="chevron-down" :size="18" /></h2></summary>
            <div class="home-guide-content">
              <div class="guide-grid">
                <article v-for="section in seoPages['/'][i18n.locale].sections" :key="section.heading">
                  <h3>{{ section.heading }}</h3>
                  <p v-for="paragraph in section.paragraphs" :key="paragraph">{{ paragraph }}</p>
                </article>
              </div>
              <nav :aria-label="i18n.locale === 'en' ? 'Play with friends' : 'Игра с друзьями'">
                <router-link :to="i18n.localizedPage('/play/three-player')">{{ seoPages['/play/three-player'][i18n.locale].heading }}</router-link>
                <router-link :to="i18n.localizedPage('/play/four-player')">{{ seoPages['/play/four-player'][i18n.locale].heading }}</router-link>
              </nav>
              <nav :aria-label="i18n.locale === 'en' ? 'Learn the rules' : 'Изучить правила'">
                <router-link :to="i18n.localizedPage('/rules/duo')">{{ i18n.locale === 'en' ? '2v2 rules' : 'Правила 2×2' }}</router-link>
                <router-link :to="i18n.localizedPage('/rules/double')">{{ i18n.locale === 'en' ? 'Double Chess rules' : 'Правила Двойных шахмат' }}</router-link>
                <router-link :to="i18n.localizedPage('/rules/bughouse')">{{ i18n.locale === 'en' ? 'Bughouse rules' : 'Правила багхауса' }}</router-link>
                <router-link :to="i18n.localizedPage('/rules/crazyhouse')">{{ i18n.locale === 'en' ? 'Crazyhouse rules' : 'Правила Crazyhouse' }}</router-link>
                <router-link :to="i18n.localizedPage('/rules/multiplayer')">{{ i18n.locale === 'en' ? '3 & 4 player rules' : 'Правила 3 и 4 игрока' }}</router-link>
              </nav>
            </div>
          </details>
        </section>
      </div>

      <HomeLiveGames class="ym-disable-clickmap" :games="liveGames" :live-loaded="liveLoaded" />
    </div>

    <HomeFeedback v-if="auth.user && !auth.user.isGuest && !auth.user.isBot" :key="auth.user.id"
      :player-id="auth.user.id" :private-home="privateHome" :fallback-focus="homeTitle" />

    <!-- Модальное окно создания стола -->
    <CreateLobbyModal
      v-if="showCreateModal"
      class="ym-disable-clickmap"
      :initial-mode="quickMode"
      :initial-layout="createLayout"
      :busy="createBusy"
      :error="createError"
      @close="showCreateModal = false"
      @create="handleCreate"
    />

    <!-- Toast уведомление -->
    <div v-if="toast" class="toast ym-disable-clickmap" role="status">
      <span>{{ toast.text }}</span>
      <button v-if="toast.action" class="brass small" @click="toast.action?.(); toast = null">Открыть</button>
      <button class="ghost small" @click="toast = null">Закрыть</button>
    </div>
  </div>
</template>

<style scoped>
/* The base overflow-x:hidden would make body a second scroll container and
   strand the sticky dock below the fold. Only the dock's routes opt out. */
:global(body:has(main.page > .home > .feedback-dock.present)) { overflow-x: visible; }
:global(html:has(main.page > .home > .feedback-dock.present)) { scroll-padding-block-end: 4.5rem; }
:global(main.page:has(> .home > .feedback-dock.present)) {
  display: flex;
  flex-direction: column;
}
.home:has(> .feedback-dock.present) { flex: 1; }
.home {
  display: flex;
  flex-direction: column;
  gap: var(--section-gap);
}

.banner-intro h1 {
  font-size: 24px;
  margin-bottom: var(--gap-xxs);
}

.banner-intro p {
  font-size: 14px;
  color: var(--ink-2);
}

.home-grid {
  display: grid;
  grid-template-columns: 1.05fr 1fr;
  gap: 20px;
  align-items: start;
}

.live-col {
  display: flex;
  min-width: 0;
}

.live-col :deep(> .panel) {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: auto;
  contain: layout style;
}

.lobbies-col {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--section-gap);
}

.tables-panel {
  display: flex;
  flex-direction: column;
  scroll-margin-top: 120px;
}

/* Keep the proportions of the table panel independent of the live feed. */
@media (min-width: 981px) {
  .tables-panel {
    width: 100%;
    aspect-ratio: 8 / 5;
    min-height: min-content;
  }
}

.open-tables-title,
.quick-join {
  display: flex;
  align-items: center;
  gap: var(--gap-xs);
}

.open-tables-title .badge {
  min-width: 24px;
  justify-content: center;
  font-variant-numeric: tabular-nums;
}

.join-input,
.join-btn {
  height: var(--control-size);
  padding: 0 var(--gap-s);
  font-weight: 600;
}

.join-input {
  width: 140px;
  min-width: 0;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  text-align: center;
}

.open-tables-head .error-text {
  width: 100%;
  margin: 0;
}

.tables-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: var(--gap-m);
}

.tables-body .empty { padding: 0; }

.empty-tables {
  display: grid;
  justify-items: center;
  gap: var(--gap-s);
}

.empty-tables .empty-title {
  font-size: 16px;
  color: var(--ink);
}

.table-pieces {
  display: flex;
  flex: none;
  overflow: hidden;
  border-radius: var(--r-s);
  background: linear-gradient(90deg, var(--board-dark) 50%, var(--board-light) 50%);
}

.table-pieces img { padding: var(--gap-xxs); }
.table-pieces img:first-child { transform: scaleX(-1); }

.table-create-actions { text-align: center; }
.table-create-actions button { min-height: var(--control-size); }

.lobby-rows {
  flex: 1 1 auto;
  max-height: 520px;
  overflow-y: auto;
}

.lobby-card {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--gap-s);
  padding-block: var(--gap-s);
}

.lobby-card + .lobby-card { border-top: 1px solid var(--line); }
.lobby-card:first-child { padding-top: 0; }
.lobby-card:last-child { padding-bottom: 0; }

.lobby-card-main { min-width: 0; }
.lobby-title-row { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--gap-xxs) var(--gap-s); }
.lobby-name { font-weight: 600; overflow-wrap: anywhere; }
.lobby-format { color: var(--ink-2); font-size: 12px; }

.lobby-players-summary {
  font-size: 12px;
  margin-top: var(--gap-xxs);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.lobby-card-meta {
  display: flex;
  align-items: center;
  gap: var(--gap-s);
  flex-shrink: 0;
}

.lobby-card-meta button { min-height: var(--control-small); }

.seats-indicator {
  display: inline-flex;
  align-items: center;
  gap: var(--gap-xxs);
}

.seat-pip {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--line-2);
}

.seat-pip.filled { background: var(--ok); }

.seats {
  margin-left: var(--gap-xxs);
  font-size: 12px;
  color: var(--ink-2);
  font-weight: 600;
}

.home-guide summary { list-style: none; cursor: pointer; }
.home-guide summary:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.home-guide summary::-webkit-details-marker { display: none; }
.home-guide h2 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--gap-m);
  min-height: 48px;
  font-size: 16px;
}
.home-guide h2 svg { color: var(--ink-2); flex: none; }
.home-guide-disclosure[open] summary svg { transform: rotate(180deg); }
.home-guide-content { padding-block: var(--gap-xs) var(--gap-m); }
.guide-grid { display: grid; gap: var(--gap-m); }
.guide-grid h3 { margin-bottom: var(--gap-xs); }
.guide-grid p { font-size: 13px; color: var(--ink-2); line-height: 1.65; }
.home-guide nav { display: flex; flex-wrap: wrap; gap: var(--gap-xs) var(--gap-m); margin-top: var(--gap-m); }
.home-guide a { font-size: 13px; text-decoration: underline; text-underline-offset: 3px; }

@media (max-width: 980px) {
  .home-grid { grid-template-columns: minmax(0, 1fr); }
  .tables-body { min-height: clamp(188px, 42vw, 316px); }
}

@media (max-width: 740px) {
  .home {
    /* Avoid downloading two extra font subsets just for codes and counts. */
    --font-mono: ui-monospace, 'SF Mono', Menlo, monospace;
  }
  .home-grid { gap: 12px; }
  .live-col :deep(.empty p) { margin: 0; font-size: 12px; line-height: 1.5; }
  .empty-tables { font-size: 13px; }
  .banner-intro h1 { font-size: 20px; }
  .banner-intro p { font-size: 13px; }
}

@media (max-width: 560px) {
  .quick-join { flex: 1 1 100%; }
  .join-input { flex: 1; }
  .lobby-card { flex-direction: column; align-items: stretch; }
  .lobby-card-meta { justify-content: space-between; }
}
</style>
