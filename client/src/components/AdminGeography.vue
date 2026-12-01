<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { api } from '../api/rest';
import { useI18n } from '../stores/i18n';
import world from '../content/geography-world.json';

type Metric = 'visits' | 'starts';
type Row = { country: string; visits: number; starts: number };
type Geography = { enabled: boolean; from: string; through: string; countries: Row[] };

const props = defineProps<{ refresh: number }>();
const i18n = useI18n();
const txt = (ru: string, en: string) => i18n.locale === 'en' ? en : ru;
const days = ref<7 | 30>(30);
const metric = ref<Metric>('starts');
const period = ref<Geography | null>(null);
const busy = ref(true);
const failed = ref(false);
const selected = ref('');
let seq = 0;

async function load() {
  const version = ++seq;
  busy.value = true;
  failed.value = false;
  period.value = null;
  selected.value = '';
  try {
    const result = await api.get<Geography>(`/api/admin/geography?days=${days.value}`);
    if (version === seq) period.value = result;
  } catch {
    if (version === seq) failed.value = true;
  } finally {
    if (version === seq) busy.value = false;
  }
}
watch([days, () => props.refresh], load, { immediate: true });
onBeforeUnmount(() => { ++seq; });

const names = computed(() => new Intl.DisplayNames([i18n.locale], { type: 'region' }));
const number = computed(() => new Intl.NumberFormat(i18n.locale));
const fmt = (n: number) => number.value.format(n);
const name = (code: string) => code === 'ZZ' ? txt('Не определена', 'Unknown') : names.value.of(code) ?? code;
const rows = computed(() => (period.value?.countries ?? []).filter(r => r[metric.value] > 0)
  .sort((a, b) => b[metric.value] - a[metric.value] || a.country.localeCompare(b.country)));
const known = computed(() => rows.value.filter(row => row.country !== 'ZZ'));
const unknown = computed(() => rows.value.find(row => row.country === 'ZZ')?.[metric.value] ?? 0);
const total = computed(() => rows.value.reduce((sum, row) => sum + row[metric.value], 0));
const byCountry = computed(() => new Map(known.value.map(r => [r.country, r[metric.value]])));
const max = computed(() => Math.max(1, known.value[0]?.[metric.value] ?? 0));
const countries = world.countries as Record<string, string | undefined>;
const activeShapes = computed(() => known.value.flatMap(({ country, [metric.value]: value }) => {
  const shape = countries[country];
  return shape ? [{ country, shape, value, opacity: Math.max(.28, Math.sqrt(value / max.value)) }] : [];
}));
const selectedShape = computed(() => selected.value ? countries[selected.value] : undefined);
function select(code: string) { selected.value = selected.value === code ? '' : code; }
function setMetric(value: Metric) { metric.value = value; selected.value = ''; }
</script>

<template>
  <section class="geo" aria-labelledby="geo-title" :aria-busy="busy">
    <header class="geo-header">
      <div>
        <h2 id="geo-title">{{ txt('География клуба', 'Club geography') }}</h2>
        <p>{{ txt('Страна подключения, а не проживания. VPN может изменить страну.', 'Connection country, not residence. A VPN can change the country shown.') }}</p>
      </div>
      <div class="geo-controls" role="group" :aria-label="txt('Период', 'Period')">
        <button v-for="n in ([7, 30] as const)" :key="n" class="small ghost" :aria-pressed="days === n" @click="days = n">{{ n }} {{ txt('дней', 'days') }}</button>
      </div>
    </header>
    <p><a href="https://db-ip.com/" target="_blank" rel="noopener noreferrer">{{ txt('Данные локальной базы: DB-IP', 'Local database data by DB-IP') }}</a></p>

    <p v-if="busy" class="geo-empty" role="status">{{ txt('Загружаем географию…', 'Loading geography…') }}</p>
    <div v-else-if="failed" class="geo-empty" role="alert">
      <p>{{ txt('Не удалось загрузить географию.', 'Could not load geography.') }}</p>
      <button class="small ghost" @click="load">{{ txt('Повторить', 'Retry') }}</button>
    </div>
    <template v-else-if="period">
      <p v-if="!period.enabled" class="geo-status">{{ txt('Сбор выключен. Если ниже есть цифры, это данные до отключения.', 'Collection is off. Any numbers below were collected before it was disabled.') }}</p>
      <div class="geo-details">
        <div class="geo-controls" role="group" :aria-label="txt('Вид метрики', 'Metric')">
          <button class="small ghost" :aria-pressed="metric === 'visits'" @click="setMetric('visits')">{{ txt('Визиты', 'Visits') }}</button>
          <button class="small ghost" :aria-pressed="metric === 'starts'" @click="setMetric('starts')">{{ txt('Участия в партиях', 'Match participations') }}</button>
        </div>
        <p>{{ period.from }} – {{ period.through }} UTC</p>
      </div>
      <p v-if="metric === 'visits'">{{ txt('Открытия главной лобби. Повторный визит в том же браузере учитывается через 30 минут.', 'Lobby homepage visits. A return visit from the same browser counts after 30 minutes.') }}</p>
      <p v-else>{{ txt('Одно участие за первый сохранённый ход в партии. Реванш считается снова. Это не уникальные игроки: их число есть в «Обзоре». Гости учитываются, боты и демо — нет.', 'One participation per player who made a saved move in a match. Rematches count again. See Overview for unique players. Guests count; bots and demos do not.') }}</p>
      <div class="geo-totals" aria-live="polite">
        <span>{{ metric === 'starts' ? txt('Всего участий', 'Total participations') : txt('Всего визитов', 'Total visits') }} <b>{{ fmt(total) }}</b></span>
        <span>{{ txt('Стран определено', 'Known countries') }} <b>{{ fmt(known.length) }}</b></span>
        <span>{{ txt('Без страны', 'Unknown country') }} <b>{{ fmt(unknown) }}</b></span>
      </div>
      <div class="geo-grid">
        <div class="geo-map">
          <svg viewBox="0 0 270 126" role="img" aria-labelledby="geo-map-title" preserveAspectRatio="xMidYMid meet">
            <title id="geo-map-title">{{ txt('Пиксельная карта активности по странам. Точные числа в таблице.', 'Pixel map of activity by country. See the table for exact counts.') }}</title>
            <defs>
              <pattern id="geo-land-dots" width="1" height="1" patternUnits="userSpaceOnUse">
                <circle cx=".5" cy=".5" r=".41" class="geo-land-dot" />
              </pattern>
              <pattern id="geo-heat-dots" width="1" height="1" patternUnits="userSpaceOnUse">
                <circle cx=".5" cy=".5" r=".41" class="geo-heat-dot" />
              </pattern>
            </defs>
            <path :d="world.land" class="geo-land" aria-hidden="true" />
            <path v-for="item in activeShapes" :key="item.country" :d="item.shape"
              class="geo-heat" :data-country="item.country" :style="{ fillOpacity: item.opacity }" @click="select(item.country)">
              <title>{{ name(item.country) }} · {{ fmt(item.value) }}</title>
            </path>
            <path v-if="selectedShape" :d="selectedShape" class="geo-selected" aria-hidden="true" />
          </svg>
          <p v-if="selected" class="geo-caption">{{ name(selected) }} · {{ fmt(byCountry.get(selected) ?? 0) }}</p>
          <p v-else class="geo-caption">{{ txt('Ярче цвет — больше активности. Границы схематичные.', 'Brighter colors indicate more activity. Borders are approximate.') }}</p>
        </div>
        <div v-if="rows.length" class="geo-table">
          <table>
            <thead><tr><th scope="col">{{ txt('Страна', 'Country') }}</th><th scope="col">{{ metric === 'starts' ? txt('Участия', 'Participations') : txt('Визиты', 'Visits') }}</th></tr></thead>
            <tbody>
              <tr v-for="row in rows" :key="row.country">
                <th scope="row"><button v-if="row.country !== 'ZZ'" class="country-button" :aria-pressed="selected === row.country" @click="select(row.country)">{{ name(row.country) }}</button><span v-else>{{ name(row.country) }}</span></th>
                <td>{{ fmt(row[metric]) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-else class="geo-empty">{{ txt('За выбранный период данных пока нет. Архивные партии не пересчитываются.', 'No data for this period yet. Historical games are not backfilled.') }}</p>
      </div>
    </template>
  </section>
</template>

<style scoped>
.geo{display:grid;gap:14px;min-width:0}.geo h2,.geo p{margin:0}.geo p{color:var(--ink-2);line-height:1.5}
.geo-header,.geo-details{display:flex;justify-content:space-between;align-items:start;gap:12px;flex-wrap:wrap}.geo-controls{display:flex;gap:6px;flex-wrap:wrap}
.geo button[aria-pressed=true]{background:var(--accent-soft);border-color:var(--accent);color:var(--ink)}
.geo-grid{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr);gap:12px;align-items:start}
.geo-map,.geo-table,.geo-empty,.geo-status,.geo-totals{border:1px solid var(--line);border-radius:var(--r-m);background:var(--surface)}
.geo-map{overflow:hidden;padding:12px}.geo-map svg{display:block;width:100%;height:auto;min-height:120px}
.geo-land,.geo-heat{fill-rule:evenodd}
.geo-land{fill:url(#geo-land-dots)}.geo-heat{fill:url(#geo-heat-dots);cursor:pointer}
.geo-land-dot{fill:color-mix(in srgb,var(--line-2),var(--ink) 12%)}.geo-heat-dot{fill:var(--accent)}
.geo-selected{pointer-events:none;fill:none;stroke:var(--ink);stroke-width:.52;stroke-linejoin:round}
.geo-caption{font-size:13px}.geo-table{max-height:430px;overflow:auto}.geo-table table{width:100%;border-collapse:collapse}
.geo-table th,.geo-table td{padding:9px 12px;border-bottom:1px solid var(--line);text-align:start}.geo-table td,.geo-table th:last-child{text-align:end;font-variant-numeric:tabular-nums}
.geo-table th[scope=row]{font-weight:500;text-align:start}.country-button{font:inherit;color:var(--ink);border:1px solid transparent;border-radius:6px;background:transparent;padding:4px 6px;text-align:start}
.geo-empty,.geo-status,.geo-totals{padding:12px}.geo-totals{display:flex;gap:12px 24px;flex-wrap:wrap}
@media(max-width:760px){.geo-grid{grid-template-columns:1fr}.geo-table{max-height:none}}
</style>
