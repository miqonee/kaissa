<script setup lang="ts">
import { computed } from 'vue';
import { colors, type Assist } from '../composables/useAssist';
import { useI18n } from '../stores/i18n';
import AppIcon from './AppIcon.vue';
const props = defineProps<{ assist: Assist; toggle?: boolean }>();
const s = props.assist.state;
const i18n = useI18n();
const en = computed(() => i18n.locale === 'en');
const labels = computed(() => en.value ?
  { green:'Green', red:'Red · Shift', blue:'Blue · Ctrl', purple:'Purple · Shift + Ctrl' } :
  { green:'Зелёный', red:'Красный · Shift', blue:'Синий · Ctrl', purple:'Фиолетовый · Shift + Ctrl' });
function togglePen() { props.assist.cancel(); s.pen = !s.pen; }
</script>

<template>
  <div class="palette" @keydown.esc="assist.cancel">
    <button v-if="toggle" type="button" class="pen" :aria-pressed="s.pen" @click="togglePen">
      <AppIcon name="arrow-right" :size="17" /> Assist {{ s.pen ? (en ? '· Done' : '· Готово') : '' }}
    </button>
    <strong v-else>Assist</strong>
    <template v-if="s.pen">
      <button v-for="(hex, key) in colors" :key="key" class="swatch" type="button" :style="{ '--hue':hex }"
        :aria-pressed="s.color === key" :aria-label="labels[key]" :title="labels[key]" @click="s.color = key" />
      <button :disabled="!s.history.length" :aria-label="en ? 'Undo' : 'Отменить'" :title="en ? 'Undo' : 'Отменить'" @click="assist.undo">
        <AppIcon name="arrow-left" :size="17" />
      </button>
      <button :disabled="!s.arrows.length" :aria-label="en ? 'Clear' : 'Очистить'" :title="en ? 'Clear' : 'Очистить'" @click="assist.clear">
        <AppIcon name="trash" :size="16" />
      </button>
      <small v-if="s.start">{{ s.start }} → {{ s.end || '…' }}</small>
      <button v-else class="hint" @click="assist.preview">{{ en ? 'Show gesture' : 'Показать жест' }}</button>
    </template>
    <span v-else>{{ en ? 'Draw for your partner' : 'Стрелки для напарника' }}</span>
    <small v-if="s.demo" class="instructions">{{ en ? 'Drag or tap two squares' : 'Проведите пальцем или коснитесь двух клеток' }}</small>
  </div>
</template>

<style scoped>
.palette { display:flex; align-items:center; flex-wrap:wrap; justify-content:center; gap:4px; padding:6px; font-size:12px; color:var(--ink-2); background:var(--surface); border-radius:var(--r-m); border:1px solid var(--line); }
.palette strong { color:var(--ok); margin-inline:5px; font-weight:700; font-size:14px; }
.palette button { min-height:34px; min-width:34px; padding:4px; border:none; display:inline-flex; align-items:center; justify-content:center; background:none; color:var(--ink-2); font-size:12px; box-shadow:none; }
.palette .pen { font-weight:700; padding-inline:10px; }
.palette .pen svg { transform:rotate(-40deg); }
.palette .pen[aria-pressed=true] { background:var(--felt); color:var(--felt-ink); }
.palette button:hover { background:var(--surface-2); }
.swatch::before { content:''; width:17px; height:17px; border-radius:50%; background:var(--hue); }
.swatch[aria-pressed=true]::before { outline:2px solid var(--hue); outline-offset:3px; }
.palette small { font-size:12px; font-weight:600; }
.instructions { width:100%; text-align:center; }
@media(max-height:500px) { .palette { padding:0; } .palette .hint { display:none; } }
</style>
