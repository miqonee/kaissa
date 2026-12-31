<script setup lang="ts">
import { computed, ref } from 'vue';
import type { AdminActivityPeriod, CollectionStats, ReviewDeck } from 'shared';
import AppIcon from './AppIcon.vue';

const props = defineProps<{ stats: CollectionStats; english: boolean }>();
const period = defineModel<AdminActivityPeriod>('period', { required: true });
const periods: AdminActivityPeriod[] = ['7', '30', 'all'];
const deck = ref<ReviewDeck>('personal');
const t = (ru: string, en: string) => props.english ? en : ru;
const locale = computed(() => t('ru-RU', 'en-US'));
const total = (n: number) => n.toLocaleString(locale.value);
const since = computed(() => props.stats.trackingSince && new Date(props.stats.trackingSince)
  .toLocaleDateString(locale.value, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }));
type Metric = { label: string; value: number | null; of?: number; note: string; empty?: string };
const achievements = computed<Metric[]>(() => {
  const s = props.stats;
  return [
    { label: t('Открыли коллекцию', 'Opened collection'), value: since.value ? s.opened : null,
      note: t('По своей инициативе', 'On their own initiative') },
    { label: t('Вернулись в другой день', 'Returned on another day'), value: s.returned,
      of: since.value ? s.opened : 0, note: t('открывших', 'of those who opened it'),
      empty: t('Пока нет открытий', 'No openings yet') },
    { label: t('Посмотрели вручение', 'Watched an award'), value: s.viewed,
      of: s.awarded, note: t('получивших награду', 'of award recipients'),
      empty: t('За период нет новых наград', 'No awards in this period') },
  ];
});
const review = computed<Metric[]>(() => {
  const s = props.stats.season?.[deck.value];
  if (!s) return [];
  return [
    { label: t('Открыли итоги', 'Opened review'), value: since.value ? s.opened : null,
      note: t('Увидели карточку', 'Saw a card') },
    { label: t('Дошли до последней', 'Reached the last card'), value: s.reachedLast,
      of: since.value ? s.multiple : 0, note: t('в наборах от 2 карточек', 'of viewers with 2+ cards'),
      empty: t('Нет открытий наборов от 2 карточек', 'No views of sets with 2+ cards') },
    { label: t('Через «Поделиться»', 'Used Share'), value: since.value ? s.shared : null,
      note: t('Передали на отправку', 'Handed off for sharing') },
  ];
});
</script>

<template>
  <article class="panel collection-stats">
    <section v-for="(rows, i) of stats.season ? [achievements, review] : [achievements]" :key="i">
      <template v-if="i === 0">
        <header>
          <h3><AppIcon name="crown" :size="19" />{{ t('Достижения', 'Achievements') }}</h3>
          <div class="switch" role="group" :aria-label="t('Период достижений', 'Achievements period')">
            <button v-for="p in periods" :key="p" type="button" class="small ghost" :aria-pressed="period === p"
              @click="period = p">{{ p === 'all' ? t('Всё время', 'All time') : p + t(' дней', ' days') }}</button>
          </div>
        </header>
        <p>{{ t('Уникальные игроки за период · дни по UTC', 'Unique players in period · UTC days') }}</p>
      </template>
      <template v-else-if="stats.season">
        <header>
          <h3><AppIcon name="book-open" :size="19" />{{ t('Итоги года', 'Year in review') }} · {{ stats.season.year }}</h3>
          <div class="switch" role="group" :aria-label="t('Тип итогов', 'Review type')">
            <button type="button" class="small ghost" :aria-pressed="deck === 'personal'" @click="deck = 'personal'">{{ t('Личные', 'Personal') }}</button>
            <button type="button" class="small ghost" :aria-pressed="deck === 'club'" @click="deck = 'club'">{{ t('Клубные', 'Club') }}</button>
          </div>
        </header>
        <p>{{ t('За весь сезон · 26 декабря — 10 января', 'Full season · Dec 26 – Jan 10') }}{{ deck === 'club' ? t(' · включая гостей', ' · including guests') : '' }}</p>
      </template>
      <dl aria-live="polite">
        <div v-for="row in rows" :key="row.label">
          <dt>{{ row.label }}</dt>
          <dd>
            <span class="value">
              <strong class="mono">{{ row.value === null || row.of === 0 ? '—' : total(row.value) }}</strong>
              <span v-if="row.of">{{ t('из', 'of') }} {{ total(row.of) }}</span>
            </span>
            <span v-if="row.of === 0" class="note">{{ row.empty }}</span>
            <span v-else class="note"><b v-if="row.of && row.value !== null">{{ Math.round(100 * row.value / row.of) }}% </b>{{ row.note }}</span>
          </dd>
        </div>
      </dl>
    </section>
    <footer v-if="since">{{ stats.season ? t('Данные об открытиях и отправках с', 'Openings and shares since') : t('Открытия коллекции с', 'Collection openings since') }} {{ since }}</footer>
  </article>
</template>

<style scoped>
.collection-stats { min-width: 0; padding: 18px 20px; font-size: 14px; line-height: 1.35; }
section + section { margin-top: 18px; padding-top: 16px; border-top: 1px solid var(--line); }
header, h3, .switch, .value { display: flex; align-items: center; }
header { flex-wrap: wrap; justify-content: space-between; gap: 10px; }
h3 { gap: 8px; font: 650 18px/1.3 var(--font-ui); color: var(--ink); margin: 0; }
h3 svg, b { color: var(--ok); }
section + section h3 svg { color: var(--accent); }
.switch { flex-wrap: wrap; padding: 3px; border: 1px solid var(--line); border-radius: var(--r-s); }
.switch button { border: 0; border-radius: 6px; min-height: var(--control-small); color: var(--ink-2); padding: 4px 11px; font: 500 13px/1.25 var(--font-ui); }
.switch button[aria-pressed=true] { color: var(--ok); background: var(--ok-soft); font-weight: 650; }
p, dd, footer { font-size: 13px; color: var(--ink-2); margin: 0; }
p { margin-top: 5px; }
dl { margin: 16px 0 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
dl > div + div { padding-left: 16px; border-left: 1px solid var(--line); }
dt { color: var(--ink); font-weight: 500; }
.value { align-items: baseline; gap: 6px; margin: 6px 0; flex-wrap: wrap; }
strong { font-size: 25px; line-height: 1.2; color: var(--ink); letter-spacing: -.04em; }
footer { margin-top: 16px; font-size: 12px; }
@media (max-width: 750px) {
  .collection-stats { padding: 15px; }
  .switch button { padding-inline: 8px; }
  dl { grid-template-columns: 1fr; gap: 12px; }
  dl > div + div { padding-left: 0; border-left: 0; }
  dl > div { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 6px; }
  dt { font-weight: 600; }
  dd { display: contents; }
  .value { grid-area: 1 / 2 / 3; align-self: center; margin: 0; justify-content: flex-end; max-width: 40vw; }
  strong { font-size: 22px; }
}
</style>
