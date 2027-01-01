<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref } from 'vue';
import type { Assist } from '../composables/useAssist';
import { colors } from '../composables/useAssist';
import AppIcon from './AppIcon.vue';
import AssistPen from './AssistPen.vue';
import { useI18n } from '../stores/i18n';

const props = defineProps<{ assist:Assist; externalPen?:boolean; sidebar?:boolean }>();
const s = props.assist.state;
const i18n = useI18n();
const en = computed(() => i18n.locale === 'en');
const colorNames = computed(() => en.value ?
  { green:'Green', red:'Red', blue:'Blue', purple:'Purple' } :
  { green:'Зелёный', red:'Красный', blue:'Синий', purple:'Фиолетовый' });
const mobile = ref(false);
let media: MediaQueryList | undefined;
function changed() {
  mobile.value = !!media?.matches;
  if (!mobile.value && s.pen) { props.assist.cancel(); s.pen = false; }
}
onMounted(() => {
  media = window.matchMedia?.('(max-width:740px), (pointer:coarse)');
  media?.addEventListener?.('change', changed);
  changed();
});
onBeforeUnmount(() => media?.removeEventListener?.('change', changed));
const hint = computed(() => en.value
  ? 'Right-drag to draw. Shift for red, Ctrl for blue, Shift + Ctrl for purple.'
  : 'Зажмите ПКМ и проведите стрелку. Shift — красная, Ctrl — синяя, Shift + Ctrl — фиолетовая.');
</script>

<template>
  <div v-if="!mobile || s.pen || !externalPen" class="arrow-controls"
    :class="{ sidebar, mobile, expanded:s.pen, panel:!mobile || s.pen }">
    <AssistPen v-if="mobile && !externalPen" :assist="assist" />
    <template v-if="!mobile || s.pen">
      <div v-if="!mobile" class="heading" :title="hint">
        <AppIcon name="arrow-right" :size="15" />
        {{ en ? 'Arrows' : 'Стрелки' }} <kbd>{{ en ? 'RMB' : 'ПКМ' }}</kbd>
      </div>
      <div v-if="s.canShare" class="recipient" role="group" :aria-label="en ? 'Who sees new arrows' : 'Кто видит новые стрелки'">
        <button type="button" class="self" :aria-pressed="s.personalOnly" @click="assist.choose(true)"
          :title="en ? 'Dashed arrows are only visible to you' : 'Пунктирные стрелки видны только вам'">
          <AppIcon name="lock" :size="14" />{{ en ? 'Only me' : 'Себе' }}
        </button>
        <button type="button" class="team" :aria-pressed="!s.personalOnly" @click="assist.choose(false)"
          :title="en ? 'Your partner sees new solid arrows' : 'Напарник видит новые сплошные стрелки'">
          <AppIcon name="users" :size="16" />{{ en ? 'Partner' : 'Напарнику' }}
        </button>
      </div>
      <span v-else class="private"><AppIcon name="lock" :size="13" />{{ en ? 'Only me' : 'Только мне' }}</span>
      <div v-if="mobile" class="swatches" role="group" :aria-label="en ? 'Arrow colour' : 'Цвет стрелки'">
        <button v-for="(hex, key) in colors" :key="key" class="swatch" type="button" :style="{ '--hue':hex }"
          :aria-pressed="s.color === key" :aria-label="colorNames[key]" @click="s.color = key">
          <i><AppIcon v-if="s.color === key" name="check" :size="14" :stroke-width="3" /></i>
        </button>
      </div>
      <div class="actions">
        <button type="button" :disabled="!s.history.length" :aria-label="en ? 'Undo' : 'Отменить'" :title="en ? 'Undo' : 'Отменить'" @click="assist.undo">
          <AppIcon name="undo" />
        </button>
        <button type="button" :disabled="!s.arrows.length && !s.personal.length" :aria-label="en ? 'Clear my arrows' : 'Очистить мои стрелки'" :title="en ? 'Clear' : 'Очистить'" @click="assist.clear">
          <AppIcon name="trash" />
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.arrow-controls,.heading,.private,.recipient,.actions,.swatches,.swatch i { display:flex; align-items:center; }
.arrow-controls { gap:5px 8px; flex-wrap:wrap; flex:none; justify-content:center; min-width:0; font-size:12px; }
.arrow-controls.panel { padding:5px 8px; border-radius:var(--r-m); }
.heading,.private { gap:4px; color:var(--ink-2); white-space:nowrap; }
.heading { text-transform:uppercase; font-weight:600; font-size:11px; cursor:help; }
.heading :deep(svg) { transform:rotate(-45deg); }
kbd { border:1px solid var(--line); border-radius:4px; font:500 10px var(--font-ui); padding:2px 5px; }
.arrow-controls button:not(.pen) { box-shadow:none; border:none; min-height:30px; background:none; padding:4px 7px; gap:5px; color:var(--ink-2); font-weight:500; font-size:13px; }
.arrow-controls button:not(.pen):hover:enabled { color:var(--ink); background:var(--surface-2); }
.recipient { background:var(--surface-inset); padding:3px; border-radius:var(--r-s); gap:3px; }
.recipient button { flex:1; white-space:nowrap; border-radius:6px; }
.arrow-controls .recipient button[aria-pressed=true] { background:var(--ok-soft); color:var(--ok); box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ok) 38%,transparent); }
.arrow-controls .recipient button.self[aria-pressed=true] { background:var(--accent-soft); color:var(--accent); box-shadow:inset 0 0 0 1px var(--accent-2); }
.arrow-controls.sidebar:not(.mobile) .recipient,.arrow-controls.sidebar:not(.mobile) .private { order:2; flex:1 0 100%; }
.sidebar .actions { margin-left:auto; }
.mobile { justify-content:center; }
.mobile.expanded { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:3px 4px; padding-block:4px; }
.mobile .recipient,.mobile .private { grid-area:1/1; }
.mobile .private { padding-left:8px; }
.mobile .pen { grid-area:1/2; justify-self:end; }
.mobile:not(:has(.pen)) .recipient { grid-column:1/-1; }
.mobile .swatches { grid-area:2/1; }
.mobile .actions { grid-area:2/2; }
.mobile .actions button,.mobile .swatches button { width:44px; min-height:44px; padding:0; }
.mobile .recipient button { min-height:37px; padding-inline:4px; }
.swatch i { justify-content:center; background:var(--hue); border-radius:50%; width:21px; height:21px; color:#fff; }
.swatch[aria-pressed=true] i { box-shadow:0 0 0 3px var(--surface),0 0 0 5px var(--hue); }
@media(max-width:355px) {
  .mobile .recipient button :deep(svg) { display:none; }
  .mobile .swatches button { width:40px; }
}
</style>
