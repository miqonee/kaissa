<script setup lang="ts">
import { computed } from 'vue';
import pages from '../content/seo-pages.json';
import ModeBoardPreview from '../components/ModeBoardPreview.vue';
import { useI18n } from '../stores/i18n';
import { usePageSeo } from '../composables/useSeo';
const i18n = useI18n();
const page = computed(() => pages['/rules/duo-clash'][i18n.locale]);
usePageSeo({ title:computed(() => page.value.title), description:computed(() => page.value.description),
  canonical:'/rules/duo-clash', canonicalLocale:computed(() => i18n.locale) });
</script>
<template>
  <article class="content-page">
    <header class="article-hero">
      <h1>{{ page.heading }}</h1><p class="article-lead">{{ page.intro }}</p>
      <router-link class="button primary" to="/?action=quick&mode=duo-clash">{{ i18n.locale === 'en' ? 'Play Duo Clash' : 'Играть в Duo Clash' }}</router-link>
    </header>
    <section v-for="(section, i) in page.sections" :key="i" class="panel text-section">
      <ModeBoardPreview v-if="!i" mode="duo-clash" />
      <h2>{{ section.heading }}</h2>
      <p v-for="p in section.paragraphs" :key="p">{{ p }}</p>
    </section>
  </article>
</template>
<style scoped>
.mode-preview { margin:0 auto 18px; max-width:440px; }
</style>
