<script setup lang="ts">
import { computed, useId } from 'vue';
import type { FeedbackStats } from 'shared';
import AppIcon from './AppIcon.vue';

const props = defineProps<{ stats: FeedbackStats; english: boolean }>();
const titleId = useId();
const t = (ru: string, en: string) => props.english ? en : ru;
const locale = computed(() => t('ru-RU', 'en-US'));
const since = computed(() => props.stats.trackingSince && new Date(props.stats.trackingSince)
  .toLocaleDateString(locale.value, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }));
const rows = computed(() => [
  ['shown', t('Показ кнопки на главной', 'Home button shown')],
  ['opened', t('Открытие формы', 'Form opened')],
  ['home', t('С главной', 'From home')],
  ['direct', t('Из профиля или по ссылке', 'From profile or direct link')],
  ['attempt', t('Попытка отправки', 'Submission attempted')],
  ['sent', t('Обращение получено', 'Submission received')],
] as const);
</script>

<template>
  <article class="panel feedback-stats">
    <header>
      <h3 :id="titleId"><AppIcon name="message-text" :size="19" />{{ t('Новые обращения', 'New feedback') }}</h3>
      <span>{{ stats.period === 'all' ? t('Всё время', 'All time') : stats.period + t(' дней', ' days') }} · UTC</span>
    </header>
    <p>{{ t('Уникальные зарегистрированные игроки на каждом этапе', 'Unique registered players at each step') }}</p>
    <table :aria-labelledby="titleId">
      <thead>
        <tr><th scope="col">{{ t('Этап', 'Step') }}</th><th scope="col">{{ t('Игроки', 'Players') }}</th><th scope="col">{{ t('События', 'Events') }}</th></tr>
      </thead>
      <tbody>
        <tr v-for="[key, label] in rows" :key="key" :class="{ source: key === 'home' || key === 'direct' }">
          <th scope="row">{{ label }}</th>
          <td>{{ stats.counts[key].users.toLocaleString(locale) }}</td>
          <td>{{ stats.counts[key].events.toLocaleString(locale) }}</td>
        </tr>
      </tbody>
    </table>
    <p>{{ t('За сутки учитываем один показ кнопки и по одному открытию формы из каждого источника. Считаем все попытки и все новые обращения, сохранённые сервером.',
      'One impression per day and one opening per entry point per day. Each attempt and each new conversation saved by the server count separately.') }}</p>
    <p v-if="since">{{ t('Начало сбора данных', 'Tracking started') }} · {{ since }}</p>
  </article>
</template>

<style scoped>
.feedback-stats { min-inline-size: 0; padding: clamp(14px, 3vw, 20px); font-size: 14px; }
header, h3 { display: flex; align-items: center; gap: 8px; }
header { justify-content: space-between; flex-wrap: wrap; }
h3 { font: 650 18px/1.3 var(--font-ui); color: var(--ink); margin: 0; }
h3 svg { color: var(--ok); }
p, header span, thead, .source { color: var(--ink-2); font-size: 13px; }
p { margin: 6px 0 0; line-height: 1.45; }
table { margin-block: 12px; inline-size: 100%; border-collapse: collapse; text-align: end; font-variant-numeric: tabular-nums; }
th, td { padding-block: 8px; border-bottom: 1px solid var(--line); }
th { font-weight: 500; }
th:first-child { text-align: start; overflow-wrap: anywhere; }
th + th, td { padding-inline-start: clamp(6px, 2vw, 20px); }
.source th { padding-inline-start: 1rem; font-weight: 400; }
tbody tr:last-child { color: var(--ok); font-weight: 650; }
</style>
