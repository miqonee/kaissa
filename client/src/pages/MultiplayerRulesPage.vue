<script setup lang="ts">
import { computed } from 'vue';
import { CROSS_TOPOLOGY, HEX_TOPOLOGY } from 'shared/multi';
import AppIcon from '../components/AppIcon.vue';
import ModeBoardPreview from '../components/ModeBoardPreview.vue';
import { usePageSeo } from '../composables/useSeo';
import pages from '../content/seo-pages.json';
import { useI18n } from '../stores/i18n';

const i18n = useI18n();
const page = computed(() => pages['/rules/multiplayer'][i18n.locale]);
const three = HEX_TOPOLOGY.pieceValues();
const four = CROSS_TOPOLOGY.pieceValues();
usePageSeo({ canonical: '/rules/multiplayer' });
</script>

<template>
  <article class="content-page" itemscope itemtype="https://schema.org/TechArticle">
    <nav class="breadcrumbs" :aria-label="i18n.locale === 'en' ? 'Breadcrumbs' : 'Хлебные крошки'">
      <router-link :to="i18n.localizedPage('/')">
        <AppIcon name="chevron-left" :size="12" />
        {{ i18n.locale === 'en' ? 'Home' : 'Главная' }}
      </router-link>
      <span class="sep">/</span>
      <span class="current" aria-current="page">{{ i18n.t.footer.rulesMultiplayer }}</span>
    </nav>

    <header class="article-hero">
      <h1 itemprop="headline">{{ page.heading }}</h1>
      <p class="article-lead" itemprop="description">{{ page.intro }}</p>
      <nav class="rule-guides" :aria-label="page.choose">
        <router-link v-for="(guide, mode) in page.guides" :key="mode"
          :to="i18n.localizedPage(`/play/${mode}`)" class="rule-guide">
          <span class="guide-text">
            <strong>{{ guide.label }}</strong>
            <span>{{ guide.board }}</span>
            <span class="guide-action">{{ page.open }} <AppIcon name="arrow-right" /></span>
          </span>
          <ModeBoardPreview :mode="mode" aria-hidden="true" />
        </router-link>
      </nav>
    </header>

    <section class="article-section">
      <h2 id="points">{{ page.points }}</h2>
      <p>{{ page.summary }}</p>
      <table aria-labelledby="points" class="points-table">
        <thead>
          <tr>
            <th scope="col">{{ page.capture }}</th>
            <th v-for="(guide, mode) in page.guides" :key="mode" scope="col">{{ guide.label }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(name, role) in page.pieces" :key="role" :class="{ difference: three[role] !== four[role] }">
            <th scope="row"><img :src="`/pieces/cburnett/w${role.toUpperCase()}.svg`" width="26" height="26" alt="" /> {{ name }}</th>
            <td>+{{ three[role] }}</td>
            <td>+{{ four[role] }}</td>
          </tr>
        </tbody>
      </table>
      <p>{{ page.example }}</p>
    </section>

    <section class="article-section">
      <h2>{{ page.questions }}</h2>
      <div class="faq-list">
        <details v-for="section in page.sections" :key="section.heading" class="faq-item">
          <summary class="faq-question">
            {{ section.heading }}
            <AppIcon name="chevron-down" class="faq-icon" />
          </summary>
          <div class="faq-answer">
            <p v-for="paragraph in section.paragraphs" :key="paragraph">{{ paragraph }}</p>
          </div>
        </details>
      </div>
    </section>

    <section class="cta-box">
      <h2>{{ page.quick }}</h2>
      <p>{{ page.quickIntro }}</p>
      <div class="cta-buttons">
        <router-link v-for="(guide, mode) in page.guides" :key="mode" class="button primary"
          :to="pages[`/play/${mode}` as const][i18n.locale].actions[0].href">
          <AppIcon name="play" :size="14" /> {{ guide.play }}
        </router-link>
      </div>
    </section>

    <nav class="other-guides" :aria-label="i18n.locale === 'en' ? 'More on DuoChess' : 'Другие разделы'">
      <router-link :to="i18n.localizedPage('/rules/duo')">{{ i18n.t.footer.rulesDuo }}</router-link>
      <router-link :to="i18n.localizedPage('/rules/bughouse')">{{ i18n.t.footer.rulesBughouse }}</router-link>
      <router-link :to="i18n.localizedPage('/leaderboard')">{{ i18n.t.nav.leaderboard }}</router-link>
    </nav>
  </article>
</template>

<style scoped>
.rule-guides {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 22rem), 1fr));
  gap: var(--gap-m);
}
.rule-guide {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 39%;
  align-items: center;
  gap: var(--gap-s);
  padding: clamp(.875rem, 2vw, 1.375rem);
  border: 1px solid var(--line-2);
  border-radius: var(--r-m);
  background: var(--surface);
  color: var(--ink);
  text-decoration: none;
}
.rule-guide:is(:hover, :focus-visible) {
  border-color: var(--accent);
  background: var(--surface-hover);
  text-decoration: none;
}
.rule-guide:focus-visible, .faq-question:focus-visible {
  outline: 3px solid var(--accent);
  outline-offset: 3px;
}
.faq-question:focus-visible { outline-offset: -3px; }
.guide-text {
  display: flex;
  align-items: flex-start;
  flex-direction: column;
  gap: var(--gap-xs);
  font-size: .875rem;
  color: var(--ink-2);
}
.guide-text strong {
  font: 700 clamp(1.25rem, 2vw, 1.5rem)/1.2 var(--font-display);
  color: var(--ink);
}
.guide-action {
  display: inline-flex;
  gap: var(--gap-xs);
  align-items: center;
  padding: .55rem .75rem;
  margin-top: var(--gap-xs);
  color: var(--felt-ink);
  background: var(--felt);
  border-radius: var(--r-s);
  font-weight: 600;
}
.rule-guide:is(:hover, :focus-visible) .guide-action { background: var(--felt-2); }
.points-table {
  width: 100%;
  border-spacing: 0;
  border: 1px solid var(--line);
  border-radius: var(--r-m);
  background: var(--surface);
  text-align: center;
  font-variant-numeric: tabular-nums;
  overflow: hidden;
}
.points-table :is(th, td) { padding: .5rem clamp(.25rem, 1.5vw, 1rem); }
.points-table th { font-weight: 500; }
.points-table th:first-child { text-align: left; }
.points-table thead { background: var(--surface-2); color: var(--ink-2); font-size: .875rem; }
.points-table tbody :is(th, td) { border-top: 1px solid var(--line); }
.points-table img { vertical-align: middle; margin-inline-end: .375rem; }
.points-table .difference { background: var(--accent-soft); }
.difference :is(th, td) { font-weight: 700; }
.other-guides { display: flex; flex-wrap: wrap; justify-content: center; gap: var(--gap-m); }
.other-guides a { text-decoration: underline; text-underline-offset: .2em; }
@media (max-width: 39rem) {
  .article-lead { font-size: 1rem; }
  .rule-guides { gap: var(--gap-s); }
  .rule-guide { grid-template-columns: minmax(0, 1fr) min(35%, 8rem); }
  .guide-action { font-size: .8125rem; padding: .5rem; gap: .25rem; }
  .points-table { font-size: .875rem; }
  .points-table thead { font-size: .8125rem; }
}
</style>
