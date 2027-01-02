<script setup lang="ts">
import { computed } from 'vue';
import type { Assist } from '../composables/useAssist';
import { useI18n } from '../stores/i18n';
import AppIcon from './AppIcon.vue';
const props = defineProps<{ assist: Assist; iconOnly?: boolean }>();
const i18n = useI18n();
const label = computed(() => props.assist.state.pen
  ? (i18n.locale === 'en' ? 'Done' : 'Готово')
  : (i18n.locale === 'en' ? 'Arrows' : 'Стрелки'));
function toggle() {
  props.assist.cancel();
  props.assist.state.pen = !props.assist.state.pen;
}
</script>

<template>
  <button type="button" class="ghost small pen" :aria-pressed="assist.state.pen"
    :aria-label="label" :title="iconOnly ? label : undefined" @click="toggle">
    <AppIcon :name="assist.state.pen ? 'check' : 'assist'" :size="16" />
    <template v-if="!iconOnly || assist.state.pen">{{ label }}</template>
  </button>
</template>

<style scoped>
button.pen { display:none; }
@media (max-width:740px), (pointer:coarse) {
  button.pen { display:inline-flex; gap:5px; padding:4px 9px; min-height:38px; box-shadow:none; flex:none; font-weight:600; }
  button.pen[aria-pressed=true] { color:var(--ok); background:var(--ok-soft); }
  button.pen[aria-pressed=false] { color:var(--ink); }
  button.pen[aria-pressed=false] :deep(svg) { color:var(--accent); }
}
</style>
