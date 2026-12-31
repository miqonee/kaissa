<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from '../stores/i18n';
import { useAssistDrawing } from '../composables/useAssist';
import AssistLayer from './AssistLayer.vue';
import AssistPalette from './AssistPalette.vue';
import OpeningBoard from './OpeningBoard.vue';

const i18n = useI18n();
const en = computed(() => i18n.locale === 'en');
const assist = useAssistDrawing();
const { state } = assist;
state.arrows = [
  { from:'d2', to:'d4', color:'green' },
  { from:'g1', to:'f3', color:'blue' },
];
const x = ref(4);
const y = ref(6);
const square = computed(() => 'abcdefgh'[x.value] + (8-y.value));

function keydown(e: KeyboardEvent) {
  if (e.altKey || e.metaKey) return;
  switch (e.key) {
    case 'ArrowLeft': x.value = Math.max(0, x.value-1); break;
    case 'ArrowRight': x.value = Math.min(7, x.value+1); break;
    case 'ArrowUp': y.value = Math.max(0, y.value-1); break;
    case 'ArrowDown': y.value = Math.min(7, y.value+1); break;
    case 'Escape': assist.cancel(); break;
    case ' ':
    case 'Enter':
      if (state.demo) assist.cancel();
      if (state.start === square.value) assist.cancel();
      else if (!state.start) state.start = square.value;
      else assist.commit({ from:state.start, to:square.value, color:state.color });
      break;
    default: return;
  }
  e.preventDefault();
}
</script>

<template>
  <div class="practice">
    <OpeningBoard tabindex="0" role="group" :aria-label="en ? 'Practice board. Use arrow keys and Enter to pick two squares.' : 'Учебная доска. Выберите две клетки стрелками и клавишей Enter.'"
      @keydown="keydown">
      <AssistLayer :assist="assist" :files="8" draw />
      <rect class="cursor" :x="x+.05" :y="y+.05" width=".9" height=".9" fill="none" stroke="white" stroke-width=".08" pointer-events="none" />
    </OpeningBoard>
    <AssistPalette :assist="assist" />
    <span class="sr-only" aria-live="polite">{{ state.start }} {{ square }} · {{ en ? 'Arrows' : 'Стрелки' }} {{ state.arrows.length }}</span>
  </div>
</template>

<style scoped>
.practice { width:100%; max-width:332px; container-type:inline-size; align-self:center; justify-self:center; }
.practice > svg { display:block; width:100%; aspect-ratio:1; border-radius:var(--r-s); margin-bottom:8px; overflow:hidden; user-select:none; }
.practice > svg:focus-visible { outline:2px solid var(--accent); outline-offset:3px; }
.sr-only { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap; }
.cursor { display:none; }
svg:focus-visible .cursor { display:block; }
</style>
