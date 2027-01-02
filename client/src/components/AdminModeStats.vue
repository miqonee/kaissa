<script setup lang="ts">
import { computed } from 'vue';
import { GAME_MODES, modeLabel, type AdminActivity, type GameMode } from 'shared';
import AppIcon from './AppIcon.vue';

const props = defineProps<{ activity: AdminActivity; english: boolean }>();
const t = (ru: string, en: string) => props.english ? en : ru;
const locale = computed(() => t('ru-RU', 'en-US'));
const numbers = computed(() => new Intl.NumberFormat(locale.value));
const percentages = computed(() => new Intl.NumberFormat(locale.value, { style:'percent', maximumFractionDigits:1 }));
const percent = (n: number, total: number) => total ? percentages.value.format(n / total) : '—';
const fraction = (n: number, total: number) => numbers.value.format(n) + t(' из ', ' of ') + numbers.value.format(total);
const since = computed(() => props.activity.assistTrackingSince
  ? new Date(props.activity.assistTrackingSince).toLocaleDateString(locale.value, { timeZone:'UTC' }) : '');
const total = computed(() => props.activity.byMode.reduce((sum, row) => ({
  used: sum.used + row.assistUsed, eligible: sum.eligible + row.assistEligible,
}), { used:0, eligible:0 }));
const rows = computed(() => {
  const recorded = new Map(props.activity.byMode.map(row => [row.mode, row]));
  return [...new Set([...recorded.keys(), ...GAME_MODES])].map(mode => ({
    label: GAME_MODES.includes(mode as GameMode) ? modeLabel(mode as GameMode, t('ru', 'en')) : mode,
    ...(recorded.get(mode) ?? { mode, finished:0, assistEligible:0, assistEnabled:0, assistUsed:0 }),
  }));
});
</script>

<template>
  <details class="mode-stats">
    <summary>
      <strong>{{ t('Партии по режимам', 'Matches by mode') }}</strong>
      <span class="overview">
        <AppIcon name="assist" :size="17" /> Assist
        <b>{{ percent(total.used, total.eligible) }}</b>
      </span>
      <AppIcon class="chevron" name="chevron-down" :size="16" />
    </summary>
    <p v-if="!activity.finished">{{ t('За этот период нет завершённых партий.', 'No matches finished in this period.') }}</p>
    <template v-else>
      <table :aria-label="t('Завершённые партии и использование Assist', 'Finished matches and Assist usage')">
        <thead>
          <tr>
            <th scope="col">{{ t('Режим', 'Mode') }}</th>
            <th scope="col">{{ t('Сыграно', 'Played') }}</th>
            <th scope="col">{{ t('Assist вкл.', 'Assist on') }}</th>
            <th scope="col">{{ t('Подсказки', 'Assist used') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.mode">
            <th scope="row">
              {{ row.label }}
              <span class="meter" aria-hidden="true"><i :style="{ width: (100 * row.finished / activity.finished) + '%' }" /></span>
            </th>
            <td>{{ numbers.format(row.finished) }}<small>{{ percent(row.finished, activity.finished) }}</small></td>
            <td v-for="key in (['assistEnabled', 'assistUsed'] as const)" :key="key">
              {{ percent(row[key], row.assistEligible) }}
              <small v-if="row.assistEligible">{{ fraction(row[key], row.assistEligible) }}</small>
            </td>
          </tr>
        </tbody>
      </table>
      <p>{{ t('«Сыграно» — число и доля всех завершённых партий за период.',
        'Played shows each mode’s count and share of all finished matches in the period.') }}</p>
      <p>{{ t('Оба процента Assist считаются среди партий, где один человек мог помочь другому. «Подсказки» — хотя бы одна командная стрелка. Прочерк означает, что данных нет.',
        'Both Assist rates use matches where one human could help another. Assist used means at least one team arrow. A dash means no data.') }}
        <template v-if="since"> {{ t('Сбор данных с', 'Tracking since') }} {{ since }}.</template>
      </p>
    </template>
  </details>
</template>

<style scoped>
.mode-stats { min-width:0; container-type:inline-size; border-top:1px solid var(--line); font-variant-numeric:tabular-nums; }
summary, .overview { display:flex; align-items:center; gap:7px; }
summary { list-style:none; padding-top:12px; font-size:14px; cursor:pointer; }
summary::-webkit-details-marker { display:none; }
strong, b { font-weight:600; }
.overview { margin-left:auto; color:var(--ink-2); white-space:nowrap; }
.overview svg, .overview b { color:var(--ok); }
.chevron { color:var(--ink-2); }
summary:hover .chevron { color:var(--accent); }
[open] .chevron { transform:rotate(180deg); }
table { width:100%; margin:12px 0; border-collapse:collapse; text-align:right; font-size:14px; }
th, td { padding:8px 0 8px 10px; font-weight:500; border-bottom:1px solid var(--line); }
th:first-child { width:38%; text-align:left; overflow-wrap:anywhere; padding-left:0; }
td:last-child { font-weight:600; }
small { display:block; font-weight:400; overflow-wrap:anywhere; }
p, thead, small { color:var(--ink-2); font-size:12px; line-height:1.45; }
p { margin:5px 0 0; }
.meter { display:block; margin-top:5px; height:4px; background:var(--surface-inset); width:90%; border-radius:3px; }
.meter i { display:block; height:100%; background:var(--accent); border-radius:inherit; }
@container (max-width:480px) {
  th:first-child { width:32%; }
  td, th { padding-left:5px; }
  table, summary, .overview { font-size:13px; }
  .overview, summary { gap:4px; }
  small, thead { font-size:11px; }
}
</style>
