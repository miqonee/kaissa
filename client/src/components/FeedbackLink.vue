<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { accountApi } from '../api/rest';
import { useI18n } from '../stores/i18n';
import AppIcon from './AppIcon.vue';

const props = defineProps<{ playerId: number }>();
const api = accountApi(props.playerId);
const i18n = useI18n();
const unread = ref(false);
onMounted(async () => {
  // No conversation data on the public home/profile document. The link works
  // even when the optional notice could not be loaded.
  try { unread.value = (await api.get<{ unread: boolean }>('/api/feedback/unread')).unread; }
  catch { /* No alert over the board or lobby. */ }
});
</script>

<template>
  <router-link class="feedback-link ym-disable-clickmap" :to="i18n.localizedPage('/feedback')">
    <AppIcon name="message-square" />
    {{ i18n.locale === 'en' ? 'Feedback' : 'Обратная связь' }}
    <strong v-if="unread">{{ i18n.locale === 'en' ? 'New reply' : 'Новый ответ' }}</strong>
  </router-link>
</template>

<style scoped>
.feedback-link {
  display: inline-flex; justify-self: start; align-items: center; flex-wrap: wrap;
  gap: var(--gap-xs); min-block-size: var(--control-size); padding-inline: var(--gap-xs);
  color: var(--ink-2); font-size: .875rem;
}
.feedback-link strong {
  font-size: .8125rem; background: var(--ok-soft); color: var(--ok);
  border-radius: var(--r-pill); padding: 2px 8px;
}
.feedback-link:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
@media (pointer: coarse) { .feedback-link { min-block-size: 48px; } }
</style>
