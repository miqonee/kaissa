<script setup lang="ts">
import type { Assist } from '../composables/useAssist';
import { useI18n } from '../stores/i18n';
import AppIcon from './AppIcon.vue';
const props = defineProps<{ assist: Assist }>();
const i18n = useI18n();
function toggle() {
  props.assist.cancel();
  props.assist.state.pen = !props.assist.state.pen;
}
</script>

<template>
  <button type="button" class="ghost small pen" :aria-pressed="assist.state.pen" @click="toggle">
    <AppIcon :name="assist.state.pen ? 'check' : 'arrow-right'" :size="16" />
    {{ assist.state.pen ? (i18n.locale === 'en' ? 'Done' : 'Готово') : (i18n.locale === 'en' ? 'Arrows' : 'Стрелки') }}
  </button>
</template>

<style scoped>
button.pen { display:none; }
@media (max-width:740px), (pointer:coarse) {
  button.pen { display:inline-flex; gap:4px; padding:4px 7px; min-height:36px; box-shadow:none; flex:none; }
  button.pen[aria-pressed=true] { color:var(--ok); }
  button.pen[aria-pressed=false] :deep(svg) { transform:rotate(-45deg); }
}
</style>
