<script setup lang="ts">
import { GAME_MODES, modeLabel, type GameMode } from "shared";
import { useI18n } from "../stores/i18n";
defineProps<{ modelValue: GameMode }>();
const emit = defineEmits<{ (e: "update:modelValue", mode: GameMode): void }>();
const i18n = useI18n();
</script>
<template>
  <div
    class="mode-tabs"
    role="group"
    :aria-label="i18n.locale === 'en' ? 'Game mode' : 'Режим игры'"
  >
    <button
      v-for="mode in GAME_MODES"
      :key="mode"
      type="button"
      :class="{ primary: modelValue === mode, ghost: modelValue !== mode }"
      :aria-pressed="modelValue === mode"
      @click="emit('update:modelValue', mode)"
    >
      {{ modeLabel(mode, i18n.locale) }}
    </button>
  </div>
</template>
<style scoped>
.mode-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: var(--gap-xs);
  padding: var(--panel-pad);
}
.mode-tabs button {
  flex: 1 1 auto;
  min-height: var(--control-size);
  padding: var(--gap-xxs) var(--gap-xs);
  white-space: normal;
  font-size: 13px;
}
@media (max-width: 640px) {
  .mode-tabs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .mode-tabs button:first-child:nth-last-child(odd) { grid-column: 1 / -1; }
}
</style>
