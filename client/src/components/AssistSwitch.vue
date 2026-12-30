<script setup lang="ts">
import { useI18n } from '../stores/i18n';
defineProps<{ modelValue: boolean; disabled?: boolean }>();
defineEmits<{ 'update:modelValue': [value:boolean] }>();
const i18n = useI18n();
</script>
<template>
  <button class="assist-switch" role="switch" type="button" :aria-checked="modelValue" :disabled="disabled"
    @click="$emit('update:modelValue', !modelValue)">
    <i /><strong>Assist</strong>
    <span>{{ i18n.locale === 'en' ? 'Private arrows for partners' : 'Стрелки для напарника' }}</span>
    <svg viewBox="0 0 96 48" aria-hidden="true">
      <rect width="96" height="48" fill="#e1cfaa" />
      <path d="M0 0h24v24H0zM48 0h24v24H48zM24 24h24v24H24zM72 24h24v24H72z" fill="#ab936e" />
      <image href="/pieces/cburnett/wN.svg" x="1" y="24" width="23" height="23" />
      <g transform="translate(12 36) rotate(-26.565)">
        <path class="stroke" d="M0 0H44" stroke="#168456" stroke-width="5" stroke-linecap="round" />
        <path class="head" d="M55 0L42 -8V8Z" fill="#168456" />
        <circle r="4" fill="white" stroke="#168456" stroke-width="1.5" />
      </g>
    </svg>
  </button>
</template>
<style scoped>
button.assist-switch { display:flex; align-items:center; justify-content:flex-start; flex-wrap:wrap; gap:7px; padding:6px 10px; height:auto; margin:6px 0 0; font-size:13px; font-weight:400; background:var(--surface-2); box-shadow:none; border-radius:var(--r-s); }
.assist-switch span { color:var(--ink-2); }
i { display:flex; padding:3px; width:32px; border-radius:12px; background:var(--ink-3,#787770); }
i::after { content:''; width:13px; height:13px; border-radius:50%; background:var(--surface); }
[aria-checked=true] i { justify-content:flex-end; background:var(--felt); }
svg { border-radius:5px; width:62px; margin-left:auto; }
.stroke { stroke-dasharray:44; }
circle { transform:translateX(54px); }
@media(prefers-reduced-motion:no-preference) {
  button:is(:hover,:focus-visible) .stroke { animation:trace 1.65s ease infinite; }
  button:is(:hover,:focus-visible) .head { animation:tip 1.65s ease infinite; }
  button:is(:hover,:focus-visible) circle { animation:drag 1.65s ease infinite; }
}
@keyframes trace { 0%,12% { stroke-dashoffset:44; } 70%,100% { stroke-dashoffset:0; } }
@keyframes tip { 0%,57% { opacity:0; } 70%,100% { opacity:1; } }
@keyframes drag { 0%,12% { transform:translateX(0); } 70%,100% { transform:translateX(54px); } }
</style>
