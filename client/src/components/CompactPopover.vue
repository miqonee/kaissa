
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useId, useSlots } from 'vue';

const props = withDefaults(defineProps<{
  label: string; panelLabel: string; triggerClass: string; width: number; belowHeader?: boolean;
}>(), { belowHeader: false });
const slots = useSlots();
const id = useId();
const trigger = ref<HTMLButtonElement | null>(null);
const panel = ref<HTMLElement | null>(null);
const host = ref<HTMLElement | null>(null);
const open = ref(false);
const preview = ref(false);
const native = typeof HTMLElement !== 'undefined' && 'popover' in HTMLElement.prototype;
let pending: ReturnType<typeof setTimeout> | undefined;

function position() {
  if (!trigger.value || !host.value) return;
  const rect = trigger.value.getBoundingClientRect(), width = Math.min(props.width, window.innerWidth - 24);
  const headerBottom = props.belowHeader ? document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 0 : 0;
  host.value.style.setProperty('--popup-top', Math.max(8, rect.bottom + 7, headerBottom + 5) + 'px');
  host.value.style.setProperty('--popup-left', Math.max(12, Math.min(rect.right - width, innerWidth - width - 12)) + 'px');
  host.value.style.setProperty('--popup-width', width + 'px');
}
function clearPreview() { clearTimeout(pending); preview.value = false; }
function toggle() {
  open.value = panel.value?.matches(':popover-open') ?? false;
  if (open.value) clearPreview();
}
function activate() {
  clearPreview();
  position();
  if (!native) open.value = !open.value;
}
function close(focus = true) {
  clearPreview();
  if (native && panel.value?.matches(':popover-open')) panel.value.hidePopover();
  open.value = false;
  if (focus) trigger.value?.focus();
}
function pointerEnter() {
  if (!slots.preview || open.value || !window.matchMedia('(pointer:fine) and (hover:hover)').matches) return;
  clearTimeout(pending);
  pending = setTimeout(() => { position(); preview.value = !open.value; }, 400);
}
function keepPreview() { clearTimeout(pending); }
function pointerLeave() { clearTimeout(pending); pending = setTimeout(clearPreview, 190); }
function outside(event: PointerEvent) {
  if (!native && open.value && !host.value?.contains(event.target as Node)) close(false);
}
function escape(event: KeyboardEvent) {
  if (event.key !== 'Escape') return;
  clearPreview();
  if (!native && open.value) { event.preventDefault(); close(); }
}
onMounted(() => {
  window.addEventListener('resize', position);
  window.addEventListener('scroll', position, { passive: true });
  document.addEventListener('pointerdown', outside);
  document.addEventListener('keydown', escape);
});
onBeforeUnmount(() => {
  clearPreview();
  window.removeEventListener('resize', position);
  window.removeEventListener('scroll', position);
  document.removeEventListener('pointerdown', outside);
  document.removeEventListener('keydown', escape);
});
const popover = computed(() => native ? 'auto' : undefined);
</script>

<template>
  <span ref="host" class="compact-popover">
    <button ref="trigger" type="button" :class="triggerClass" :popovertarget="native ? id : undefined"
      :aria-expanded="open" :aria-controls="id" :aria-label="label"
      @click="activate" @pointerenter="pointerEnter" @pointerleave="pointerLeave"><slot name="trigger" /></button>
    <section :id="id" ref="panel" class="compact-popover-panel" :popover="popover" :aria-label="panelLabel"
      v-show="native || open" @beforetoggle="position" @toggle="toggle"><slot :close="close" /></section>
    <div v-if="$slots.preview && preview" class="compact-popover-panel compact-popover-preview" aria-hidden="true"
      @pointerenter="keepPreview" @pointerleave="pointerLeave"><slot name="preview" /></div>
  </span>
</template>

<style scoped>
.compact-popover { display:inline-flex; align-items:center; }
.compact-popover-panel {
  position:fixed; z-index:60; inset:auto; top:var(--popup-top); left:var(--popup-left);
  width:var(--popup-width); max-height:calc(100dvh - var(--popup-top) - 12px); overflow:auto;
  margin:0; padding:0; box-sizing:border-box; color:var(--ink); background:var(--surface);
  border:1px solid var(--line-2); border-radius:var(--r-m); box-shadow:0 10px 32px #0004,0 2px 6px #0002;
  font:500 13px/1.3 var(--font-ui);
}
.compact-popover-preview { padding:8px 13px; width:min(var(--popup-width),240px); }
</style>

