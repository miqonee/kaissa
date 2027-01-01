<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { GAME_MODES, modeLabel, type GameMode, type LeaderboardPage, type LeaderboardSort } from "shared";
import { api } from "../api/rest";
import { usePageSeo } from "../composables/useSeo";
import { useI18n } from "../stores/i18n";

import SortableHeader from '../components/SortableHeader.vue';
import SelectField from '../components/SelectField.vue';
import LeaderboardPager from '../components/LeaderboardPager.vue';

const i18n = useI18n();
const en = computed(() => i18n.locale === "en");
usePageSeo({ canonical: '/leaderboard' });
const mode = ref<GameMode | "all">("all");
const data = ref<LeaderboardPage>();
const top = ref<HTMLElement>();
const sortKey = ref<LeaderboardSort>('rank');
const direction = ref<'ascending' | 'descending'>('ascending');
const columns = computed<{ key: LeaderboardSort; label: string; numeric: boolean }[]>(() => [
  { key: 'rank', label: '#', numeric: true },
  { key: 'username', label: en.value ? 'Player' : 'Игрок', numeric: false },
  ...(mode.value === 'all' ? [] : [{ key: 'rating' as const, label: 'Elo', numeric: true }]),
  { key: 'totalGames', label: en.value ? 'Total games' : 'Всего партий', numeric: true },
  { key: 'archived', label: en.value ? 'In archive' : 'В архиве', numeric: true },
  { key: 'wins', label: en.value ? 'W' : 'Победы', numeric: true },
  { key: 'draws', label: en.value ? 'D' : 'Ничьи', numeric: true },
  { key: 'losses', label: en.value ? 'L' : 'Поражения', numeric: true },
]);
const compactSort = computed<LeaderboardSort>({
  get: () => sortKey.value,
  set: (key) => sortBy(key),
});
const forms = new Intl.PluralRules('ru');
function gameUnit(count: number) {
  if (en.value) return count === 1 ? 'game' : 'games';
  const form = forms.select(count);
  return form === 'one' ? 'партия' : form === 'few' ? 'партии' : 'партий';
}
const loading = ref(false);
const error = ref(false);
let version = 0;
const requestedPage = ref(1);

async function load(page = 1) {
  const current = ++version;
  requestedPage.value = page;
  loading.value = true;
  error.value = false;
  try {
    const order = direction.value === 'ascending' ? 'asc' : 'desc';
    const response = await api.get<LeaderboardPage>(
      `/api/users/leaderboard?mode=${mode.value}&page=${page}&sort=${sortKey.value}&direction=${order}`,
    );
    if (current === version) {
      if (response.mode !== mode.value || !response.pageSize || !Array.isArray(response.leaderboard)) {
        throw new Error('Invalid leaderboard');
      }
      data.value = response;
    }
  } catch {
    if (current === version) error.value = true;
  } finally {
    if (current === version) loading.value = false;
  }
}

function sortBy(key: LeaderboardSort) {
  direction.value = sortKey.value === key
    ? (direction.value === 'ascending' ? 'descending' : 'ascending')
    : (key === 'rank' || key === 'username' ? 'ascending' : 'descending');
  sortKey.value = key;
  void load();
}

function fromBottom(page: number) {
  top.value?.focus({ preventScroll: true });
  top.value?.scrollIntoView({ block: 'start' });
  void load(page);
}

watch(mode, () => {
  if (mode.value === 'all' && sortKey.value === 'rating') {
    sortKey.value = 'rank';
    direction.value = 'ascending';
  }
  data.value = undefined;
  void load();
}, { immediate: true });
</script>
<template>
  <section class="panel leaderboard-panel">
    <div class="panel-head">
      <h1 id="ratings-title">{{ en ? "Player ratings" : "Рейтинг игроков" }}</h1>
    </div>
    <div class="rating-tabs" role="group" :aria-label="en ? 'Game mode' : 'Режим игры'">
      <button :aria-pressed="mode === 'all'" :class="{ primary: mode === 'all' }" @click="mode = 'all'">{{ en ? 'All games' : 'Все игры' }}</button>
      <button v-for="m in GAME_MODES.filter(mode => mode !== 'duo-clash')" :key="m" :aria-pressed="mode === m" :class="{ primary: mode === m }" @click="mode = m">{{ modeLabel(m, i18n.locale) }}</button>
    </div>
    <div class="mobile-filters">
      <SelectField>
        <select v-model="mode" :aria-label="en ? 'Game mode' : 'Режим игры'">
          <option value="all">{{ en ? 'All games' : 'Все игры' }}</option>
          <option v-for="m in GAME_MODES" :key="m" :value="m">{{ modeLabel(m, i18n.locale) }}</option>
        </select>
      </SelectField>
      <SelectField>
        <select v-model="compactSort" :aria-label="en ? 'Sort by' : 'Сортировка'">
          <option v-for="col in columns" :key="col.key" :value="col.key">
            {{ col.key === 'rank' ? (en ? 'Rank' : 'Место') : col.label }}
          </option>
        </select>
      </SelectField>
      <button type="button" @click="sortBy(sortKey)"
        :aria-label="direction === 'ascending' ? (en ? 'Sort descending' : 'По убыванию') : (en ? 'Sort ascending' : 'По возрастанию')">
        {{ direction === 'ascending' ? '↑' : '↓' }}
      </button>
    </div>
    <div class="panel-body rating-rules">
      <p>{{ en ? 'Finished games with bots and guests count too. Only rated games affect Elo.' : 'Завершённые партии с ботами и гостями тоже в зачёте. На Elo влияют только рейтинговые игры.' }}</p>
    </div>
    <div ref="top" class="standings-start" tabindex="-1">
      <LeaderboardPager v-if="data && !error" :page="loading ? requestedPage : data.page" :page-size="data.pageSize" :total="data.total" @change="load" />
      <p v-if="loading" class="empty" role="status">{{ en ? "Loading…" : "Загрузка…" }}</p>
      <div v-else-if="error" class="empty" role="alert">
        <p>{{ en ? "Could not load ratings." : "Не удалось загрузить рейтинг." }}</p>
        <button @click="load(requestedPage)">{{ en ? "Try again" : "Повторить" }}</button>
      </div>
      <p v-else-if="!data?.total" class="empty">
        {{ mode === 'all'
          ? (en ? "No finished games yet." : "Пока нет завершённых партий.")
          : (en ? "No results in this mode yet." : "В этом режиме пока нет результатов.") }}
      </p>
    </div>
    <div v-if="data?.total && !error" class="table-wrap" tabindex="0" role="region" aria-labelledby="ratings-title" :aria-busy="loading">
      <table class="club">
        <thead>
          <tr>
            <SortableHeader v-for="column in columns" :key="column.key" :numeric="column.numeric"
              :direction="sortKey === column.key ? direction : undefined" @sort="sortBy(column.key)">
              {{ column.label }}
            </SortableHeader>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in loading ? [] : data.leaderboard" :key="r.userId">
            <td class="position">{{ r.rank }}</td>
            <td class="player-name">
              <router-link :to="`/players/${encodeURIComponent(r.username)}${mode === 'all' ? '' : `?mode=${mode}`}`">{{
                r.username
              }}</router-link>
            </td>
            <td v-if="mode !== 'all'" class="rating-cell">
              <span class="compact">Elo </span>
              <strong>{{ (r.hasRating || r.ratedGames) ? r.rating : "—" }}</strong>
              <span v-if="r.ratedGames && r.provisional" class="provisional" :title="en ? 'Preliminary rating' : 'Предварительный рейтинг'" :aria-label="en ? 'Preliminary rating' : 'Предварительный рейтинг'">?</span>
            </td>
            <td class="games"><strong>{{ r.totalGames }}</strong><span class="compact">{{ gameUnit(r.totalGames) }}</span></td>
            <td class="archived"><span class="compact">{{ en ? 'In archive' : 'В архиве' }}</span>{{ r.totalGames - r.unarchivedGames }}</td>
            <td class="wins" :aria-label="(en ? 'Wins ' : 'Победы ') + r.wins"><abbr class="compact" :title="en ? 'Wins' : 'Победы'">+</abbr>{{ r.wins }}</td>
            <td class="draws" :aria-label="(en ? 'Draws ' : 'Ничьи ') + r.draws"><abbr class="compact" :title="en ? 'Draws' : 'Ничьи'">=</abbr>{{ r.draws }}</td>
            <td class="losses" :aria-label="(en ? 'Losses ' : 'Поражения ') + r.losses"><abbr class="compact" :title="en ? 'Losses' : 'Поражения'">−</abbr>{{ r.losses }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <LeaderboardPager v-if="data && !loading && !error && data.total > data.pageSize" bottom
      :page="data.page" :page-size="data.pageSize" :total="data.total" @change="fromBottom" />
  </section>
</template>
<style scoped>
.rating-tabs {
  display: grid;
  grid-template-columns: repeat(8, minmax(0, 1fr));
  gap: var(--gap-xs);
  padding: var(--panel-pad);
}
.rating-tabs button {
  min-height: var(--control-size);
  padding-inline: var(--gap-xs);
  white-space: normal;
}
h1 { font-size: 22px; }
.leaderboard-panel .rating-rules { padding-top: 0; }
.rating-rules p { margin: 0; font-size: 14px; color: var(--ink-2); }
.standings-start { scroll-margin-top: 80px; }
.table-wrap { overflow-x: auto; }
.table-wrap:focus-visible, .standings-start:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
table { min-width: 560px; }
td { text-align: right; font-variant-numeric: tabular-nums; }
td:nth-child(2) { text-align: left; overflow-wrap: anywhere; min-width: 140px; }
.rating-cell { white-space: nowrap; }
.provisional { margin-left: 4px; color: var(--ink-3); cursor: help; }
@media (max-width: 1180px) {
  .rating-tabs { grid-template-columns: repeat(4, minmax(0, 1fr)); }
}
.mobile-filters, .compact { display: none; }
@media (max-width: 760px) {
  .standings-start { scroll-margin-top: 128px; }
  .rating-tabs { display: none; }
  .mobile-filters {
    padding: var(--panel-pad);
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 0.75fr) 44px;
    gap: var(--gap-xs);
  }
  .mobile-filters select { padding-inline-start: 10px; min-height: 44px; font-size: 13px; }
  .mobile-filters button { height: 44px; padding: 0; justify-content: center; font-size: 19px; }
  .rating-rules p { font-size: 13px; }
  .compact { display: inline; text-decoration: none; }
  table.club, tbody { display: block; min-width: 0; }
  thead { display: none; }
  tbody tr {
    display: grid;
    grid-template-columns: 2em auto auto 1fr auto auto;
    align-items: baseline;
    gap: 5px 10px;
    border-top: 1px solid var(--line);
    padding: 12px var(--panel-pad);
  }
  table.club td { border: 0; padding: 0; white-space: nowrap; }
  .position { grid-column: 1; color: var(--ink-3); }
  table.club .player-name { grid-column: 2 / 5; min-width: 0; font-size: 15px; font-weight: 600; white-space: normal; }
  .rating-cell { grid-column: 5; }
  .rating-cell .compact { color: var(--ink-2); font-size: 12px; }
  .games { grid-column: 6; min-width: 6.1em; }
  .games .compact { margin-left: 0.28em; }
  .archived .compact { margin-right: 0.28em; }
  .archived { grid-row: 2; grid-column: 5 / 7; color: var(--ink-2); font-size: 12.5px; }
  .wins, .draws, .losses { grid-row: 2; font-size: 13px; }
  .wins { grid-column: 2; color: var(--ok); }
  .draws { grid-column: 3; color: var(--ink-2); }
  .losses { grid-column: 4; color: var(--bad); text-align: left; }
}
@media (max-width: 449px) {
  .mobile-filters { grid-template-columns: minmax(0, 1fr) 44px; }
  .mobile-filters > :first-child { grid-column: 1 / -1; }
}
@media (max-width: 389px) {
  tbody tr { column-gap: 6px; grid-template-columns: 1.65em auto auto 1fr auto auto; }
  .games { min-width: 5.2em; }
}
</style>
