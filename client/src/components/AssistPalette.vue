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
const gestureLabel = computed(() => en.value ? 'Show gesture' : 'Показать жест');
</script>

<template>
  <div class="palette" @keydown.esc="assist.cancel">
    <button v-if="toggle" type="button" class="pen" :aria-pressed="s.pen" @click="togglePen">
      <AppIcon name="arrow-right" :size="17" /> {{ s.pen ? (en ? 'Done' : 'Готово') : 'Assist' }}
    </button>
    <strong v-else>Assist</strong>
    <template v-if="s.pen">
      <div class="swatches" role="group" :aria-label="en ? 'Arrow colour' : 'Цвет стрелки'">
        <button v-for="(hex, key) in colors" :key="key" class="swatch" type="button" :style="{ '--hue':hex }"
          :aria-pressed="s.color === key" :aria-label="labels[key]" :title="labels[key]" @click="s.color = key">
          <AppIcon v-if="s.color === key" name="check" :size="14" :stroke-width="3" />
        </button>
      </div>
      <button :disabled="!s.history.length" :aria-label="en ? 'Undo' : 'Отменить'" :title="en ? 'Undo' : 'Отменить'" @click="assist.undo">
        <AppIcon name="arrow-left" :size="17" />
      </button>
      <button :disabled="!s.arrows.length" :aria-label="en ? 'Clear' : 'Очистить'" :title="en ? 'Clear' : 'Очистить'" @click="assist.clear">
        <AppIcon name="trash" :size="16" />
      </button>
      <button class="hint" :aria-label="gestureLabel" :title="gestureLabel" @click="assist.preview">
        <AppIcon name="play" :size="14" /><span>{{ gestureLabel }}</span>
      </button>
      <span v-if="s.start || s.demo" class="instructions" :class="{ gesture:!!s.start }">
        {{ s.start ? s.start + ' → ' + (s.end || '…') : (en ? 'Drag or tap two squares' : 'Проведите или коснитесь двух клеток') }}
      </span>
    </template>
    <span v-else>{{ en ? 'Draw for your partner' : 'Стрелки для напарника' }}</span>
  </div>
</template>

<style scoped>
.palette { position:relative; display:flex; align-items:center; flex-wrap:wrap; justify-content:center; gap:3px; padding:5px; font-size:12px; color:var(--ink-2); background:var(--surface); border-radius:var(--r-m); border:1px solid var(--line); }
.palette strong { color:var(--ok); margin-inline:5px; font-weight:700; font-size:14px; }
.palette button { min-height:36px; min-width:36px; padding:3px; border:none; display:inline-flex; align-items:center; justify-content:center; gap:4px; background:none; color:var(--ink-2); font-size:12px; box-shadow:none; }
.palette .pen { font-weight:700; padding-inline:10px; }
.palette .pen svg { transform:rotate(-40deg); }
.palette .pen[aria-pressed=true] { background:var(--felt); color:var(--felt-ink); }
.palette button:hover:enabled { background:var(--surface-2); }
.swatches { display:flex; padding-inline-end:4px; border-right:1px solid var(--line); }
.swatch { position:relative; }
.swatch::before { content:''; width:19px; height:19px; border-radius:50%; background:var(--hue); }
.swatch[aria-pressed=true]::before { outline:2px solid var(--hue); outline-offset:3px; }
.swatch svg { color:white; position:absolute; }
.instructions { pointer-events:none; position:absolute; bottom:calc(100% + 6px); left:50%; transform:translateX(-50%); color:var(--ink); background:var(--surface); border-radius:var(--r-s); padding:4px 10px; box-shadow:var(--shadow-m); white-space:nowrap; z-index:21; }
.gesture { font:600 11px var(--font-mono); }
.palette:has(> strong) .gesture { bottom:auto; left:4px; top:50%; transform:translateY(-50%); padding-inline:3px; box-shadow:none; }
@container (max-width:430px) {
  .hint span { display:none; }
}
@container (max-width:295px) {
  .palette strong { display:none; }
  .palette:has(> strong) .gesture { top:auto; bottom:calc(100% + 5px); transform:none; }
}
@media(max-width:850px), (max-height:600px) {
  .hint span { display:none; }
}
@media(max-width:430px) {
  .palette { gap:0; justify-content:space-evenly; padding:4px 2px; }
  .palette strong { margin-inline:1px; font-size:13px; }
  .palette .pen { padding-inline:4px; }
  .pen svg { display:none; }
}
@media(max-height:740px) and (max-width:740px) {
  .palette { padding-block:2px; }
}
@media(max-width:365px), (max-height:600px) and (orientation:landscape) {
  .palette button { min-width:32px; }
  .swatches { padding-inline-end:1px; }
  .palette strong { font-size:12px; }
  .palette .pen { padding-inline:2px; }
  .gesture { font-size:10px; }
}
</style>
