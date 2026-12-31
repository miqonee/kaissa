<script setup lang="ts">
import type { GameMode } from 'shared';
import { useI18n } from '../stores/i18n';
import AppIcon from './AppIcon.vue';
import OpeningBoard from './OpeningBoard.vue';

defineProps<{ selected: GameMode }>();
const emit = defineEmits<{ select: [mode: 'crazyhouse' | 'crazyhouse-team'] }>();
const i18n = useI18n();
const formats = [
  { mode: 'crazyhouse', label: '1×1', ru: 'Личный резерв', en: 'Your own reserve' },
  { mode: 'crazyhouse-team', label: '2×2', ru: 'Резерв команды', en: 'Team reserve' },
] as const;
</script>

<template>
  <div class="crazyhouse-choices" role="group" :aria-label="i18n.locale === 'en' ? 'Crazyhouse format' : 'Формат Crazyhouse'">
    <button
      v-for="format in formats" :key="format.mode" type="button" class="format-choice"
      :data-format="format.mode" :aria-pressed="selected === format.mode"
      @click="emit('select', format.mode)"
    >
      <span class="format-title">
        <strong>{{ format.label }}</strong>
        <AppIcon v-if="selected === format.mode" name="check" :size="16" />
        <span v-else class="players" aria-hidden="true">
          <AppIcon name="user" :size="14" />
          <AppIcon v-if="format.mode === 'crazyhouse-team'" name="user" :size="14" />
        </span>
      </span>
      <OpeningBoard class="format-board" aria-hidden="true" />
      <span class="format-reserve">{{ i18n.locale === 'en' ? format.en : format.ru }}</span>
    </button>
  </div>
</template>

<style scoped>
.crazyhouse-choices {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  width: 100%;
}
.format-choice {
  width: 100%;
  min-width: 0;
  padding: 8px;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 7px;
  background: var(--surface-inset);
  border: 1px solid var(--line);
  border-radius: var(--r-s);
  white-space: normal;
}
.format-choice:hover, .format-choice[aria-pressed="true"] {
  background: var(--ok-soft);
  border-color: var(--accent);
}
.format-choice:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.format-title { display: flex; justify-content: space-between; align-items: center; padding-inline: 1px; }
strong { font: 600 16px/1.2 var(--font-ui); color: var(--ink); }
.format-title > svg { color: var(--accent); }
.players { display: flex; color: var(--ink-2); }
.players svg + svg { margin-left: -3px; }
.format-board { width: 100%; aspect-ratio: 1; border-radius: 4px; overflow: hidden; pointer-events: none; }
.format-reserve { font: 500 12px/1.3 var(--font-ui); color: var(--ink-2); text-align: center; }
</style>
