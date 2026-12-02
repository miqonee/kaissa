<script setup lang="ts">
import { useId } from 'vue';
import { shuffledStartLabel } from 'shared';
import { useI18n } from '../stores/i18n';

defineProps<{ modelValue: boolean; disabled?: boolean; compact?: boolean }>();
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>();
const i18n = useI18n();
const id = useId();
</script>

<template>
  <button
    type="button"
    role="switch"
    class="shuffle-switch"
    :class="{ compact }"
    :aria-checked="modelValue"
    :aria-labelledby="`${id}-label`"
    :aria-describedby="`${id}-hint`"
    :disabled="disabled"
    @click="emit('update:modelValue', !modelValue)"
  >
    <span class="switch-copy">
      <strong :id="`${id}-label`">{{ shuffledStartLabel(i18n.locale) }}</strong>
      <small :id="`${id}-hint`">{{ i18n.locale === 'en'
        ? 'Inspired by Fischer Random Chess'
        : 'По мотивам шахмат Фишера' }}</small>
    </span>
    <span class="switch-track" aria-hidden="true"></span>
  </button>
</template>

<style scoped>
.shuffle-switch {
  display: flex;
  align-items: center;
  justify-content: space-between;
  text-align: start;
  gap: 12px;
  min-height: 44px;
  border: 1px solid var(--line);
  border-radius: var(--r-s);
  padding: 6px 10px;
  color: var(--ink);
  background: var(--surface);
}
.shuffle-switch:hover:not(:disabled) { border-color: var(--accent-2); }
.shuffle-switch:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.switch-copy { display: grid; gap: 2px; font-size: 13px; line-height: 1.2; }
.switch-copy small { color: var(--ink-2); font-size: 11px; }
.compact { gap: 7px; padding-inline: 8px; }
.compact .switch-copy { font-size: 11px; }
.compact .switch-copy small { font-size: 10px; }
.switch-track {
  flex: none;
  display: block;
  width: 30px;
  height: 18px;
  padding: 2px;
  color: var(--ink-2);
  background: var(--surface-inset);
  border: 1px solid var(--line-2);
  border-radius: 999px;
}
.switch-track::after {
  content: '';
  display: block;
  height: 12px;
  width: 12px;
  border-radius: 50%;
  background: currentColor;
  transition: transform 140ms ease;
}
[aria-checked="true"] .switch-track { color: var(--on-accent, #fff); background: var(--accent); border-color: var(--accent); }
[aria-checked="true"] .switch-track::after { transform: translateX(12px); }
@media (prefers-reduced-motion: reduce) { .switch-track::after { transition: none; } }
</style>
