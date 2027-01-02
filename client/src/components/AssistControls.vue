<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref } from 'vue';
import type { Assist } from '../composables/useAssist';
import { colors } from '../composables/useAssist';
import AppIcon from './AppIcon.vue';
import AssistPen from './AssistPen.vue';
import { useI18n } from '../stores/i18n';

const props = defineProps<{ assist:Assist; externalPen?:boolean; sidebar?:boolean; toolsOnly?:boolean }>();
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
    :class="{ sidebar, mobile, expanded:s.pen, panel:!mobile || s.pen, 'tools-only':toolsOnly }">
    <AssistPen v-if="mobile && !externalPen" :assist="assist" />
    <template v-if="!mobile || s.pen">
      <div v-if="!mobile" class="heading" :title="hint">
        <AppIcon name="assist" :size="18" />
        {{ en ? 'Arrows' : 'Стрелки' }} <kbd>{{ en ? 'RMB' : 'ПКМ' }}</kbd>
      </div>
      <div v-if="!toolsOnly && s.canShare" class="recipient" :class="{ local:s.personalOnly }" role="group" :aria-label="en ? 'Who sees new arrows' : 'Кто видит новые стрелки'">
        <button type="button" class="self" :aria-pressed="s.personalOnly" @click="assist.choose(true)"
          :title="en ? 'Dashed arrows are only visible to you' : 'Пунктирные стрелки видны только вам'">
          <AppIcon name="lock" :size="14" />{{ en ? 'Only me' : 'Себе' }}
        </button>
        <button type="button" class="team" :aria-pressed="!s.personalOnly" @click="assist.choose(false)"
          :title="en ? 'Your partner sees new solid arrows' : 'Напарник видит новые сплошные стрелки'">
          <AppIcon name="users" :size="16" />{{ en ? 'Partner' : 'Напарнику' }}
        </button>
      </div>
      <span v-else-if="!toolsOnly" class="private"><AppIcon name="lock" :size="13" />{{ en ? 'Only me' : 'Только мне' }}</span>
      <div v-if="mobile" class="swatches" role="group" :aria-label="en ? 'Arrow colour' : 'Цвет стрелки'">
        <button v-for="(hex, key) in colors" :key="key" class="swatch" type="button" :style="{ '--hue':hex }"
          :aria-pressed="s.color === key" :aria-label="colorNames[key]" @click="s.color = key">
          <i><AppIcon v-if="s.color === key" name="check" :size="14" :stroke-width="3" /></i>
        </button>
      </div>
      <div class="actions">
        <button type="button" :disabled="!s.history.length" :aria-label="en ? 'Undo' : 'Отменить'" :title="en ? 'Undo (Ctrl+Z)' : 'Отменить (Ctrl+Z)'" @click="assist.undo">
          <AppIcon name="undo" />
        </button>
        <button type="button" :disabled="!s.arrows.length && !s.personal.length" :aria-label="en ? 'Clear my arrows' : 'Очистить мои стрелки'" :title="en ? 'Clear my arrows' : 'Очистить мои стрелки'" @click="assist.clear">
          <AppIcon name="trash" />
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.arrow-controls,.heading,.private,.actions,.swatches,.swatch i { display:flex; align-items:center; }
.arrow-controls { gap:5px 10px; flex-wrap:wrap; flex:none; justify-content:center; min-width:0; font-size:12px; }
.arrow-controls.panel { padding:5px 8px; border-radius:var(--r-m); }
.arrow-controls:not(.sidebar):not(.mobile) { column-gap:6px; }
.heading,.private { gap:6px; white-space:nowrap; }
.private { color:var(--ink-2); }
.heading { font-size:13px; font-weight:600; color:var(--ink); cursor:help; }
.heading :deep(svg) { color:var(--accent); }
kbd {
  border:1px solid var(--line-2); border-bottom-width:2px; border-radius:5px;
  font:500 10px var(--font-ui); color:var(--ink-2); padding:1px 5px;
}
.arrow-controls button:not(.pen) {
  box-shadow:none; border:none; min-height:32px; background:none; padding:4px 8px;
  gap:6px; color:var(--ink-2); font-weight:500; font-size:13px;
}
.arrow-controls button:not(.pen):hover:enabled { color:var(--ink); background:var(--surface-2); }
.recipient {
  display:grid; grid-template-columns:repeat(2, 1fr);
  isolation:isolate; position:relative; background:var(--surface-inset); padding:3px;
  border-radius:9px; container:recipients / inline-size;
}
.arrow-controls:not(.sidebar):not(.mobile) .recipient { flex:1 0 165px; max-width:228px; }
.recipient::before {
  content:''; position:absolute; inset:3px auto 3px 3px; z-index:-1;
  width:calc(50% - 3px); border-radius:7px; transform:translateX(100%);
  background:var(--ok-soft); box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ok) 36%,transparent);
}
.recipient.local::before {
  transform:none; background:var(--accent-soft);
  box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 45%,transparent);
}
.recipient button { white-space:nowrap; border-radius:7px; }
.arrow-controls .recipient button[aria-pressed=true]:enabled {
  background:transparent; color:color-mix(in srgb,var(--ok) 78%,var(--ink)); font-weight:600;
}
.arrow-controls .recipient button.self[aria-pressed=true]:enabled { color:color-mix(in srgb,var(--accent) 80%,var(--ink)); }
.arrow-controls.sidebar:not(.mobile) .recipient,.arrow-controls.sidebar:not(.mobile) .private { order:2; flex:1 0 100%; }
.sidebar .heading { padding-left:3px; }
.sidebar .actions { margin-left:auto; }
.sidebar:not(.mobile) .private { justify-content:center; padding-bottom:4px; }
.actions { gap:2px; }
.actions button:last-child:enabled:hover { color:var(--bad); }
.mobile.expanded { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:3px 6px; padding-block:5px; }
.mobile .recipient,.mobile .private { grid-area:1/1; }
.mobile .private { padding-left:8px; }
.mobile .pen { grid-area:1/2; justify-self:end; }
.mobile:not(:has(.pen)) .recipient { grid-column:1/-1; }
.mobile .swatches { grid-area:2/1; }
.mobile .actions { grid-area:2/2; }
.mobile.tools-only .swatches, .mobile.tools-only .actions { grid-row:1; }
.mobile .actions button,.mobile .swatches button { width:44px; min-height:44px; padding:0; }
.mobile .swatches button { min-width:0; }
.mobile .recipient button { min-height:38px; padding-inline:4px; }
.swatch i {
  justify-content:center; background:var(--hue); border-radius:50%; width:23px; height:23px; color:white;
  box-shadow:inset 0 0 0 1px #ffffff24;
}
.swatch[aria-pressed=true] i { box-shadow:0 0 0 2px var(--surface),0 0 0 4px var(--hue); }
@media(prefers-reduced-motion:no-preference) {
  .recipient::before { transition:transform var(--t-med),background var(--t-med),box-shadow var(--t-med); }
  .swatch i { transition:box-shadow var(--t-fast); }
}
@container recipients (max-width:214px) {
  .arrow-controls .recipient button :deep(svg) { display:none; }
  .arrow-controls .recipient button { padding-inline:3px; }
}
</style>
