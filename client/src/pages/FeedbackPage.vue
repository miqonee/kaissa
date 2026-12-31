<script setup lang="ts">
import { computed } from 'vue';
import { usePageSeo } from '../composables/useSeo';
import { useAuthStore } from '../stores/auth';
import { useI18n } from '../stores/i18n';
import FeedbackInbox from '../components/FeedbackInbox.vue';

const auth = useAuthStore();
const i18n = useI18n();
const title = computed(() => i18n.locale === 'en' ? 'Feedback' : 'Обратная связь');
usePageSeo({ title: computed(() => title.value + ' | DuoChess'), canonical: '/feedback', noindex: true });
</script>

<template>
  <div v-if="auth.user && !auth.user.isGuest && !auth.user.isBot" class="feedback-page">
    <FeedbackInbox :key="auth.user.id" :player-id="auth.user.id">
      <template #page-heading>
        <h1>{{ title }}</h1>
        <p class="muted intro">{{ i18n.locale === 'en'
          ? 'Only you and the DuoChess team can see these conversations. Replies appear here.'
          : 'Переписку видите только вы и команда DuoChess. Ответы появятся здесь.' }}</p>
      </template>
    </FeedbackInbox>
  </div>
  <router-link v-else :to="i18n.localizedPage('/')">{{ i18n.t.nav.lobbies }}</router-link>
</template>

<style scoped>
.feedback-page { max-inline-size: 48rem; margin-inline: auto; }
.intro { margin-block: var(--gap-xs) var(--gap-l); }
</style>
