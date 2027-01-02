<script setup lang="ts">
import { computed } from 'vue';
import { GAME_MODES, modeLabel, type AdminActivity, type GameMode } from 'shared';
import AppIcon from './AppIcon.vue';

const props = defineProps<{ activity: AdminActivity; english: boolean }>();
const t = (ru: string, en: string) => props.english ? en : ru;
const locale = computed(() => t('ru-RU', 'en-US'));
const numbers = computed(() => new Intl.NumberFormat(locale.value));
const percentages = computed(() => new Intl.NumberFormat(locale.value, { style: 'percent', maximumFractionDigits: 1 }));
const percent = (n: number, total: number) => total ? percentages.value.format(n / total) : '—';
const fraction = (n: number, total: number) => total
  ? numbers.value.format(n) + t(' из ', ' of ') + numbers.value.format(total)
  : t('Нет данных', 'No data');
const since = computed(() => {
  const { assistTrackingSince, from } = props.activity;
  if (!assistTrackingSince || (from && from >= assistTrackingSince)) return '';
  return new Date(assistTrackingSince).toLocaleDateString(locale.value, { timeZone: 'UTC' });
});
const total = computed(() => props.activity.byMode.reduce((sum, row) => ({
  used: sum.used + row.assistUsed, eligible: sum.eligible + row.assistEligible,
}), { used: 0, eligible: 0 }));
const rows = computed(() => {
  // The server ranks modes by completed matches. Keep unplayed modes visible at the end.
  const recorded = new Map(props.activity.byMode.map(row => [row.mode, row]));
  return [...new Set([...recorded.keys(), ...GAME_MODES])].map(mode => ({
    label: GAME_MODES.includes(mode as GameMode) ? modeLabel(mode as GameMode, t('ru', 'en')) : mode,
    ...(recorded.get(mode) ?? { mode, finished: 0, assistEligible: 0, assistUsed: 0 }),
  }));
});
const leader = computed(() => {
  const [first, second] = rows.value;
  return first?.finished > (second?.finished ?? 0) ? first : null;
});
</script>

<template>
  <details class="mode-stats" open>
    <summary>
      <strong>{{ t('Партии по режимам', 'Matches by mode') }}</strong>
      <span v-if="leader" class="leader">{{ leader.label }} <b>{{ percent(leader.finished, activity.finished) }}</b></span>
      <AppIcon class="chevron" name="chevron-down" :size="16" />
    </summary>
    <p v-if="!activity.finished">{{ t('За этот период нет завершённых партий.', 'No matches finished in this period.') }}</p>
    <template v-else>
      <table :aria-label="t('Завершённые партии по режимам', 'Finished matches by mode')">
        <thead>
          <tr>
            <th scope="col">{{ t('Режим', 'Mode') }}</th>
            <th scope="col">{{ t('Сыграно', 'Played') }}</th>
            <th scope="col">{{ t('Доля', 'Share') }}</th>
            <th v-if="total.eligible" scope="col">Assist</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.mode">
            <th scope="row">
              <span class="mode">
                {{ row.label }}
                <span class="meter" aria-hidden="true"><i :style="{ width: (100 * row.finished / activity.finished) + '%' }" /></span>
              </span>
            </th>
            <td>{{ numbers.format(row.finished) }}</td>
            <td>{{ percent(row.finished, activity.finished) }}</td>
            <td v-if="total.eligible" class="assist" :title="fraction(row.assistUsed, row.assistEligible)">
              {{ percent(row.assistUsed, row.assistEligible) }}
            </td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">{{ t('Всего завершено', 'Total finished') }}</th>
            <td>{{ numbers.format(activity.finished) }}</td>
            <td>{{ percent(activity.finished, activity.finished) }}</td>
            <td v-if="total.eligible" class="assist" :title="fraction(total.used, total.eligible)">
              {{ percent(total.used, total.eligible) }}
            </td>
          </tr>
        </tfoot>
      </table>
      <p v-if="total.eligible">
        {{ t('Assist — доля партий с командными стрелками среди тех, где можно было помочь напарнику.',
          'Assist is the share of matches with a team arrow among those where a player could help a teammate.') }}
        <template v-if="since"> {{ t('Данные с', 'Tracked since') }} {{ since }}.</template>
      </p>
    </template>
  </details>
</template>

<style scoped>
.mode-stats { min-width:0; container-type:inline-size; border-top:1px solid var(--line); font-variant-numeric:tabular-nums; }
summary { display:flex; align-items:center; gap:8px; list-style:none; padding-top:12px; font-size:15px; cursor:pointer; }
summary::-webkit-details-marker { display:none; }
strong { margin-right:auto; font-weight:600; }
.leader { display:flex; gap:8px; align-items:center; color:var(--ink-2); font-size:13px; }
.leader b { color:var(--accent); font-weight:600; white-space:nowrap; }
[open] .leader { display:none; }
.chevron { flex:none; color:var(--ink-2); }
summary:hover .chevron { color:var(--accent); }
[open] .chevron { transform:rotate(180deg); }
table { width:100%; margin-top:10px; border-collapse:collapse; text-align:right; font-size:14px; }
th, td { padding:8px 0 8px 12px; font-weight:500; }
th:first-child { width:55%; text-align:left; overflow-wrap:anywhere; padding-left:0; }
thead, p { color:var(--ink-2); font-size:12px; line-height:1.45; }
tr { border-bottom:1px solid var(--line); }
tfoot tr { border:none; }
td { white-space:nowrap; }
tfoot th, tfoot td, tbody td:first-of-type { font-weight:600; }
.assist { font-weight:400; color:var(--ink-2); font-size:13px; }
.mode { display:grid; grid-template-columns:160px 1fr; gap:12px; align-items:center; }
.meter { display:block; height:6px; background:var(--surface-inset); border-radius:3px; }
.meter i { display:block; height:100%; background:var(--accent); border-radius:inherit; }
p { margin:6px 0 0; }
@container (max-width:600px) {
  th:first-child { width:43%; }
  td, th { padding:7px 0 7px 6px; }
  .mode { grid-template-columns:1fr; gap:4px; }
  .meter { height:4px; width:95%; }
  table, summary { font-size:13px; }
  .leader, .assist { font-size:12px; }
  thead { font-size:11px; }
}
@container (max-width:325px) {
  .leader { display:none; }
  th:first-child { width:auto; }
}
</style>
