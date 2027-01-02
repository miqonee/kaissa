<script setup lang="ts">
import { useId } from 'vue';
import AppIcon from './AppIcon.vue';

defineProps<{
  icon: 'assist' | 'shuffle';
  label: string;
  hint: string;
  detailsId?: string;
  modelValue: boolean;
  disabled?: boolean;
}>();
defineEmits<{ 'update:modelValue': [value:boolean] }>();
const id = useId();
</script>

<template>
  <button class="lobby-option" :class="icon + '-switch'" type="button" role="switch"
    :aria-checked="modelValue" :aria-labelledby="id" :aria-describedby="detailsId || id + '-hint'"
    :disabled="disabled" @click="$emit('update:modelValue', !modelValue)">
    <span class="symbol" aria-hidden="true">
      <AppIcon :name="icon" :size="icon === 'assist' ? 23 : 19" :stroke-width="2" />
    </span>
    <span class="copy">
      <strong :id="id">{{ label }}</strong>
      <small :id="detailsId || id + '-hint'">{{ hint }}</small>
    </span>
    <span class="track" aria-hidden="true" />
  </button>
</template>

<style scoped>
.lobby-option {
  --active: var(--accent);
  display: grid;
  width: 100%;
  grid-template-columns: auto minmax(0, 1fr) auto;
  gap: 11px;
  padding: 10px 9px;
  text-align: start;
  white-space: normal;
  background: transparent;
  border: 0;
  box-shadow: none;
  color: var(--ink);
  transform: none;
}
.assist-switch { --active: var(--ok); }
.lobby-option:disabled { opacity: 1; cursor: default; }
.lobby-option:hover:enabled { background: var(--surface-2); }
.lobby-option:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.copy { display: grid; gap: 3px; line-height: 1.25; }
.copy strong { font-weight: 600; font-size: 13.5px; }
.copy small { color: var(--ink-2); font-size: 12px; font-weight: 400; }
.symbol {
  display: grid;
  place-items: center;
  width: 34px;
  aspect-ratio: 1;
  border-radius: 9px;
  background-color: var(--surface-2);
  color: var(--ink-2);
  transition: color var(--t-med), background-color var(--t-med);
}
.assist-switch .symbol {
  background-image: repeating-conic-gradient(color-mix(in srgb,currentColor 9%,transparent) 0 25%, transparent 0 50%);
  background-size: 50% 50%;
}
[aria-checked="true"] .symbol, .lobby-option:hover:enabled .symbol {
  color: var(--active);
  background-color: color-mix(in srgb, var(--active) 12%, var(--surface));
}
.track {
  display: flex;
  padding: 3px;
  width: 36px;
  border-radius: var(--r-pill);
  background: var(--line-3);
  transition: background var(--t-med);
}
.track::after {
  content: '';
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 3px #0003;
}
[aria-checked="true"] .track { background: color-mix(in srgb, var(--active) 90%, var(--felt)); }
[aria-checked="true"] .track::after { transform: translateX(16px); }
@media (prefers-reduced-motion:no-preference) {
  .track::after { transition: transform var(--t-med); }
  .assist-switch:is(:hover:enabled,:focus-visible,[aria-checked="true"]) :deep(path:first-child) {
    stroke-dasharray: 16;
    animation: draw .5s ease-out;
  }
  .assist-switch:is(:hover:enabled,:focus-visible,[aria-checked="true"]) :deep(path:nth-child(2)) {
    animation: tip .5s ease-out;
  }
}
@keyframes draw { from { stroke-dashoffset: 16; } to { stroke-dashoffset: 0; } }
@keyframes tip { 0%,55% { opacity: 0; } to { opacity: 1; } }
</style>
