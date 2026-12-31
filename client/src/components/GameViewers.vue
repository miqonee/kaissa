<script setup lang="ts">
import { useConnectionStore } from '../stores/connection';
import { useI18n } from '../stores/i18n';
import AppIcon from './AppIcon.vue';

defineProps<{ gameId: number; inline?: boolean }>();
const conn = useConnectionStore();
const i18n = useI18n();
</script>

<template>
  <div v-if="conn.viewers[gameId] != null" class="viewers" :class="{ inline }"
    :title="i18n.locale === 'en' ? 'Spectators' : 'Зрители'">
    <AppIcon name="eye" :size="16" /><span class="viewer-label">{{ i18n.locale === 'en' ? 'Spectators' : 'Зрители' }}</span>
    {{ conn.viewers[gameId] }}
  </div>
</template>

<style scoped>
.viewer-label { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); }
.viewers { position:fixed; bottom:calc(12px + env(safe-area-inset-bottom)); left:12px; z-index:12; display:flex; align-items:center; gap:6px; padding:5px 10px; border:1px solid var(--line); background:var(--surface); color:var(--ink-2); border-radius:20px; font:600 12px var(--font-ui); box-shadow:0 2px 6px #0001; pointer-events:none; }
@media (max-width:640px), (max-height:500px) { .viewers { bottom:calc(5px + env(safe-area-inset-bottom)); left:5px; padding:3px 7px; opacity:.9; } }
.viewers.inline { position:static; justify-self:start; pointer-events:auto; background:none; box-shadow:none; border:none; font-variant-numeric:tabular-nums; }
</style>
