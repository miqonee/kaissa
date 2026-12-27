<script setup lang="ts">
import { computed, ref, watch, nextTick } from "vue";
import { useRoute } from "vue-router";
import {
  GAME_MODES,
  emptyModeRating,
  PROVISIONAL_GAMES,
  modeLabel,
  type GameMode,
  type ProfilePayload,
} from "shared";
import { api } from "../api/rest";
import { useAuthStore } from "../stores/auth";
import { useI18n } from "../stores/i18n";
import { BASE_CANONICAL_DOMAIN, usePageSeo } from "../composables/useSeo";
import { isMuted, toggleSound } from "../audio/sounds";
import { useSettingsStore, type AnimationMode, type AutoQueenMode } from "../stores/settings";
import FeedbackLink from "../components/FeedbackLink.vue";
import ModeTabs from "../components/ModeTabs.vue";
import MatchCard from "../components/MatchCard.vue";
import GameReplayModal from "../components/GameReplayModal.vue";
import { profileCopy } from 'shared/figures';
import { useCollection } from '../collection/store';
import { useCabinet } from '../collection/cabinet';
import ProfileShowcase from '../collection/ProfileShowcase.vue';
import PublicCollection from '../collection/PublicCollection.vue';
import CabinetDialog from '../collection/CabinetDialog.vue';
import PrizeNotice from '../collection/PrizeNotice.vue';
const route = useRoute();
const auth = useAuthStore();
const settings = useSettingsStore();
const i18n = useI18n();
const en = computed(() => i18n.locale === "en");
const animationOptions = computed<Array<{ value: AnimationMode; label: string }>>(() => [
  { value: "normal", label: i18n.t.settings.animNormal },
  { value: "fast", label: i18n.t.settings.animFast },
  { value: "off", label: i18n.t.settings.animOff },
  { value: "adaptive", label: i18n.t.settings.animAdaptive },
]);
const autoQueenOptions = computed<Array<{ value: AutoQueenMode; label: string }>>(() => [
  { value: "premove", label: i18n.t.settings.autoQueenPremove },
  { value: "always", label: i18n.t.settings.autoQueenAlways },
  { value: "never", label: i18n.t.settings.autoQueenNever },
]);
const mode = ref<GameMode>(
  GAME_MODES.includes(route.query.mode as GameMode)
    ? (route.query.mode as GameMode)
    : "team",
);
const profile = ref<ProfilePayload | null>(null);
const collection = useCollection();
const shelf = useCabinet(profile);
const cabinet = ref<InstanceType<typeof CabinetDialog> | null>(null);
const sharedPiece = computed(() => shelf.value?.pieces.find(
  p => p.grade > 0 && String(p.id) === route.query.piece,
));
let opened = false;
watch([sharedPiece, () => auth.checking], async ([piece, checking]) => {
  if (!piece || opened || checking) return;
  await nextTick();
  if (!cabinet.value || piece !== sharedPiece.value || opened) return;
  opened = true;
  await cabinet.value.open(piece);
});
const error = ref("");
const loading = ref(true);
const replayId = ref<number | null>(null);
let version = 0;
const stats = computed(
  () =>
    profile.value?.user.modeRatings?.find((r) => r.mode === mode.value) ??
    emptyModeRating(mode.value),
);
const totals = computed(() => ({
  wins: stats.value.wins + stats.value.trainingWins + (stats.value.carriedWins ?? 0),
  losses: stats.value.losses + stats.value.trainingLosses + (stats.value.carriedLosses ?? 0),
  draws: stats.value.draws + stats.value.trainingDraws + (stats.value.carriedDraws ?? 0),
}));
const totalModeGames = computed(() => totals.value.wins + totals.value.losses + totals.value.draws);
const ratedGames = computed(
  () => stats.value.wins + stats.value.losses + stats.value.draws,
);
const completedGames = computed(() => {
  const player = profile.value?.user;
  return profile.value?.completedGames ?? (player ? player.wins + player.draws + player.losses : 0);
});
const canonical = computed(() => '/players/' + encodeURIComponent(String(route.params.username)));
const noindex = computed(() => !!error.value || !!profile.value?.user.isGuest || !!profile.value?.user.isBot);
const seo = computed(() => profileCopy(
  String(route.params.username),
  completedGames.value,
  shelf.value?.pieces ?? [],
  shelf.value?.pinned ?? [],
  en.value,
  sharedPiece.value?.id,
  profile.value && !noindex.value ? profile.value.completedWins ?? profile.value.user.wins : undefined,
));
// Keep the initial server preview intact while the two public requests resolve.
const initialCanonical = document.querySelector('link[rel="canonical"]')?.getAttribute('href');
usePageSeo({
  active: () => noindex.value || !!shelf.value ||
    initialCanonical !== BASE_CANONICAL_DOMAIN + canonical.value + (en.value ? '?lang=en' : ''),
  noindex,
  description: () => seo.value.description,
  title: () => seo.value.title,
  ogTitle: () => seo.value.ogTitle,
  ogDescription: () => seo.value.ogDescription,
  ogImage: () => seo.value.image,
  ogImageAlt: () => seo.value.alt,
  profilePiece: computed(() => sharedPiece.value?.id),
  profileUser: computed(() => profile.value?.user),
  canonical,
});
async function load() {
  const current = ++version;
  loading.value = true;
  error.value = "";
  try {
    const data = await api.get<ProfilePayload>(
      `/api/users/${encodeURIComponent(String(route.params.username))}?mode=${mode.value}`,
    );
    if (current === version) profile.value = data;
  } catch (e) {
    if (current === version) error.value = String(e);
  } finally {
    if (current === version) loading.value = false;
  }
}
watch(mode, load, { immediate: true });
const sparkPath = computed(() => {
  const pts = profile.value?.ratingHistory ?? [];
  const min = Math.min(...pts.map((p) => p.rating));
  const span = Math.max(1, Math.max(...pts.map((p) => p.rating)) - min);
  return pts
    .map(
      (p, i) =>
        `${i ? "L" : "M"}${((i * 560) / Math.max(1, pts.length - 1)).toFixed(1)},${(115 - ((p.rating - min) * 110) / span).toFixed(1)}`,
    )
    .join(" ");
});
</script>
<template>
  <div class="profile">
    <template v-if="shelf && profile">
      <PrizeNotice v-if="shelf.mine" place="profile" :open-piece="piece => cabinet?.open(piece)" />
      <ProfileShowcase :user="profile.user" :record="shelf" @inspect="cabinet?.open($event)" />
      <PublicCollection v-if="!shelf.mine && shelf.remaining.length" :pieces="shelf.remaining" @inspect="cabinet?.open($event)" />
      <CabinetDialog v-if="shelf.pieces.length" ref="cabinet" :key="profile.user.id + '-' + shelf.mine + '-' + i18n.locale" :pieces="shelf.pieces"
        :pinned="shelf.pinned" :player="profile.user.username" :mine="shelf.mine" :total="shelf.total" @save="collection.savePins" />
    </template>
    <header v-else class="panel profile-head">
      <h1>{{ route.params.username }}</h1>
      <span v-if="profile?.user.isGuest" class="badge">{{
        en ? "Guest" : "Гость"
      }}</span
      ><span v-if="profile?.user.isBot" class="badge">{{
        en ? "Bot" : "Бот"
      }}</span>
      <FeedbackLink v-if="auth.user && !auth.user.isGuest && !auth.user.isBot && auth.user.id === profile?.user.id"
        :key="auth.user.id" :player-id="auth.user.id" class="profile-feedback" />
    </header>
    <router-link v-if="profile && !profile.user.isBot" class="guide-link" :to="i18n.localizedPage('/achievements')">{{ en ? 'How to earn all 16 pieces' : 'Как получить все 16 фигурок' }} →</router-link>
    <section class="panel">
      <ModeTabs v-model="mode" />
      <div v-if="loading" class="empty" role="status">
        {{ en ? "Loading…" : "Загрузка…" }}
      </div>
      <div v-else-if="error" class="empty" role="alert">
        <p>
          {{ en ? "Could not load profile." : "Не удалось загрузить профиль." }}
        </p>
        <button @click="load">{{ en ? "Try again" : "Повторить" }}</button>
      </div>
      <div v-else-if="profile" class="panel-body profile-stats">
        <div class="rating-heading">
          <strong class="rating-number">{{
            profile.user.isGuest || profile.user.isBot ? "—" : stats.rating
          }}</strong>
          <div>
            <strong>{{ modeLabel(mode, i18n.locale) }} · Elo</strong>
            <p class="dim">
              {{
                profile.user.isGuest || profile.user.isBot
                  ? en
                    ? "Not in public rankings"
                    : "Не участвует в публичном рейтинге"
                  : stats.carriedRating == null && ratedGames < PROVISIONAL_GAMES
                    ? en
                      ? `Preliminary · ${ratedGames}/${PROVISIONAL_GAMES} games`
                      : `Предварительный · ${ratedGames}/${PROVISIONAL_GAMES} партий`
                    : en
                      ? `${totalModeGames} games`
                      : `${totalModeGames} партий`
              }}
            </p>
          </div>
        </div>
        <div v-if="profile.guestRating != null" class="guest-rating-profile">
          <strong>{{ en ? 'Preliminary guest Elo' : 'Предварительный гостевой Elo' }}: {{ profile.guestRating }}</strong>
          <p class="dim">{{ en ? 'Saved separately from the public ladder.' : 'Сохраняется отдельно от публичного рейтинга.' }}</p>
        </div>
        <p><strong>{{ en ? 'Total games, all modes' : 'Всего партий во всех режимах' }}: {{ completedGames }}</strong></p>
        <div class="stat-groups">
          <div><h2>{{ en ? 'Total games in this mode' : 'Всего партий в этом режиме' }}</h2><strong>{{ totalModeGames }}</strong></div>
          <div><h2>{{ en ? 'Wins / Draws / Losses' : 'Победы / Ничьи / Поражения' }}</h2><strong>{{ totals.wins }} / {{ totals.draws }} / {{ totals.losses }}</strong></div>
        </div>
        <p class="dim">
          {{
            en
              ? "Each mode has its own Elo. Your rating carries over from game to game."
              : "У каждого режима свой Elo. Накопленный рейтинг сохраняется и продолжается в следующих партиях."
          }}
          <router-link to="/leaderboard">{{
            en ? "How ratings work" : "Как считается рейтинг"
          }}</router-link>
        </p>
        <svg
          v-if="profile.ratingHistory.length >= 2"
          viewBox="0 0 560 120"
          class="spark"
          role="img"
          :aria-label="en ? 'Rating history' : 'История рейтинга'"
        >
          <title>{{ modeLabel(mode, i18n.locale) }}</title>
          <path
            :d="sparkPath"
            fill="none"
            stroke="var(--accent)"
            stroke-width="2"
          />
        </svg>
      </div>
    </section>
    <section
      v-if="auth.user && profile && auth.user.id === profile.user.id"
      class="panel profile-settings"
    >
      <div class="settings-row">
        <span class="settings-label">{{ i18n.t.settings.sounds }}</span>
        <button class="small ghost" @click="toggleSound">
          {{ isMuted ? i18n.t.settings.enableSound : i18n.t.settings.disableSound }}
        </button>
      </div>
      <div class="settings-row">
        <span class="settings-label">{{ i18n.t.settings.haptics }}</span>
        <button class="small ghost" :aria-pressed="settings.hapticsEnabled" @click="settings.setHapticsEnabled(!settings.hapticsEnabled)">
          {{ settings.hapticsEnabled ? i18n.t.settings.hapticsOn : i18n.t.settings.hapticsOff }}
        </button>
      </div>
      <div class="settings-row">
        <span class="settings-label">{{ i18n.t.settings.moveAnimation }}</span>
        <div class="anim-tabs" role="group" :aria-label="i18n.t.settings.moveAnimation">
          <button
            v-for="opt in animationOptions"
            :key="opt.value"
            type="button"
            class="small"
            :class="{ primary: settings.animationMode === opt.value, ghost: settings.animationMode !== opt.value }"
            :aria-pressed="settings.animationMode === opt.value"
            @click="settings.setAnimationMode(opt.value)"
          >
            {{ opt.label }}
          </button>
        </div>
      </div>
      <div class="settings-row">
        <span class="settings-label">{{ i18n.t.settings.autoQueen }}</span>
        <div class="anim-tabs" role="group" :aria-label="i18n.t.settings.autoQueen">
          <button
            v-for="opt in autoQueenOptions"
            :key="opt.value"
            type="button"
            class="small"
            :class="{ primary: settings.autoQueen === opt.value, ghost: settings.autoQueen !== opt.value }"
            :aria-pressed="settings.autoQueen === opt.value"
            @click="settings.setAutoQueen(opt.value)"
          >
            {{ opt.label }}
          </button>
        </div>
      </div>
    </section>
    <section v-if="profile && !loading && !error" class="panel">
      <div class="panel-head">
        <h2>{{ en ? "Recent games" : "Последние партии" }}</h2>
        <router-link :to="{ path: '/history', query: { playerId: profile.user.id, player: profile.user.username, mode, tab: 'all' } }">{{
          en ? "Full archive" : "Весь архив"
        }}</router-link>
      </div>
      <div class="match-list">
        <MatchCard
          v-for="g in profile.recentGames"
          :key="g.id"
          :game="g"
          :viewer-id="auth.user?.id"
          @replay="replayId = $event"
        />
        <p v-if="!profile.recentGames.length" class="empty">
          {{
            !auth.user || auth.user.isGuest
              ? (en ? "Sign in or save your guest account to see the archive." : "Войдите или сохраните гостевой аккаунт, чтобы увидеть архив.")
              : (en ? "No games in this mode yet." : "В этом режиме партий пока нет.")
          }}
        </p>
      </div>
    </section>
    <GameReplayModal
      v-if="replayId !== null"
      :game-id="replayId"
      :title="`${en ? 'Game' : 'Партия'} #${replayId}`"
      @close="replayId = null"
    />
  </div>
</template>
<style scoped>
.guide-link{align-self:flex-start;font-size:14px;color:var(--ink-2);text-underline-offset:3px}
.profile {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--section-gap);
}
.guest-rating-profile { border: 1px solid var(--line); border-radius: var(--r-s); padding: var(--gap-s); }
.guest-rating-profile p { margin:4px 0; }
.profile-head {
  display: flex;
  align-items: center;
  gap: var(--gap-s);
  padding: var(--panel-pad);
  flex-wrap: wrap;
}
.profile-feedback { margin-inline-start: auto; }
.profile-head h1 {
  overflow-wrap: anywhere;
}
.profile-settings {
  display: flex;
  flex-direction: column;
  gap: var(--gap-s);
  padding: var(--panel-pad);
}
.settings-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--gap-s);
  flex-wrap: wrap;
}
.settings-label {
  font-weight: 500;
  font-size: 14px;
}
.anim-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: var(--gap-xs);
}
.anim-tabs button {
  min-height: var(--control-small);
  padding: var(--gap-xxs) var(--gap-xs);
  white-space: normal;
  font-size: 13px;
}
.panel .profile-stats {
  padding-top: 0;
  display: grid;
  gap: var(--gap-m);
}
.profile-stats > p { margin: 0; }
.rating-heading {
  display: flex;
  align-items: center;
  gap: var(--gap-m);
}
.rating-number {
  font-size: 40px;
}
.stat-groups {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: var(--gap-m);
}
.stat-groups h2 {
  font-size: 16px;
}
.stat-groups p {
  font-size: 13px;
  color: var(--ink-2);
}
.stat-groups strong {
  font-size: 24px;
}
.spark {
  width: 100%;
  height: 140px;
}
.match-list {
  padding: var(--panel-pad);
  display: grid;
  gap: var(--section-gap);
}
</style>
