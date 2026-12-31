<script setup lang="ts">
import { computed } from 'vue';
import pages from '../content/seo-pages.json';
import AppIcon from '../components/AppIcon.vue';
import OpeningBoard from '../components/OpeningBoard.vue';
import ClashBracket from '../components/ClashBracket.vue';
import AssistPractice from '../components/AssistPractice.vue';
import { useI18n } from '../stores/i18n';
import { usePageSeo } from '../composables/useSeo';

const i18n = useI18n();
const en = computed(() => i18n.locale === 'en');
const page = computed(() => pages['/rules/duo-clash'][i18n.locale]);
const section = (id: string) => computed(() => page.value.sections.find(s => s.id === id)!);
const duels = section('duels');
const final = section('final');
const assist = section('assist');
const gestures = section('gestures');
const team = section('team-final');
const questions = computed(() => page.value.sections.filter(s => ['start', 'end', 'history'].includes(s.id)));
usePageSeo({ path:'/rules/duo-clash' });
</script>

<template>
  <article class="content-page clash-rules">
    <nav class="breadcrumbs" :aria-label="en ? 'Breadcrumbs' : 'Навигация'">
      <router-link :to="i18n.localizedPage('/')"><AppIcon name="chevron-left" :size="12" />{{ en ? 'Home' : 'Главная' }}</router-link>
      <span class="sep">/</span><span class="current" aria-current="page">Duo Clash</span>
    </nav>
    <header class="article-hero">
      <div class="article-meta-row">
        <h1>{{ page.heading }}</h1>
        <span class="badge">{{ en ? 'Unrated' : 'Без рейтинга' }}</span>
      </div>
      <p class="article-lead">{{ page.intro }}</p>
      <div class="actions">
        <router-link v-for="(action, i) in page.actions" :key="action.href" :to="action.href" class="button" :class="{ primary: !i }">
          <AppIcon :name="i ? 'plus' : 'play'" :size="14" />{{ action.label }}
        </router-link>
      </div>
      <div class="boards" aria-hidden="true"><OpeningBoard /><OpeningBoard /></div>
    </header>

    <ClashBracket :bracket="page.bracket" />

    <div class="rounds">
      <section v-for="part in [duels, final]" :key="part.id" class="article-section">
        <h2>{{ part.heading }}</h2>
        <p v-for="line in part.paragraphs" :key="line">{{ line }}</p>
      </section>
    </div>

    <section id="assist" class="article-section">
      <h2><AppIcon name="arrow-right" :size="21" />{{ assist.heading }}</h2>
      <div class="practice-row">
        <div class="copy">
          <p v-for="line in assist.paragraphs" :key="line">{{ line }}</p>
          <h3>{{ gestures.heading }}</h3>
          <p v-for="line in gestures.paragraphs" :key="line">{{ line }}</p>
        </div>
        <AssistPractice />
      </div>
    </section>

    <section id="team-final" class="article-section">
      <h2><AppIcon name="clock" :size="19" />{{ team.heading }}</h2>
      <p>{{ team.paragraphs[0] }}</p>
      <p>{{ team.paragraphs[1] }}</p>
      <ol class="rotation" :aria-label="en ? 'Turn order' : 'Очередь ходов'">
        <li v-for="(label, i) in (en ? ['White 1','Black 1','White 2','Black 2'] : ['Белые 1','Чёрные 1','Белые 2','Чёрные 2'])" :key="label">
          <AppIcon v-if="i" name="arrow-right" :size="14" /><i :class="{ black:i % 2 }"></i>{{ label }}
        </li>
      </ol>
      <p>{{ team.paragraphs[2] }}</p>
      <router-link class="more" :to="i18n.localizedPage('/rules/duo')">{{ en ? 'Classic 2v2 rules' : 'Правила классического 2×2' }} →</router-link>
    </section>

    <section class="article-section faq">
      <h2>{{ en ? 'Frequently asked questions' : 'Частые вопросы' }}</h2>
      <details v-for="part in questions" :key="part.id">
        <summary>{{ part.heading }}<AppIcon name="chevron-down" /></summary>
        <p v-for="line in part.paragraphs" :key="line">{{ line }}</p>
      </details>
    </section>
    <footer class="actions">
      <router-link class="button primary" :to="page.actions[0].href"><AppIcon name="play" :size="14" />{{ en ? 'Play Duo Clash' : 'Играть в Duo Clash' }}</router-link>
      <router-link :to="i18n.localizedPage('/rules/double')">{{ en ? 'Double Chess and Assist' : '«Двойные» с Assist' }}</router-link>
      <router-link :to="i18n.localizedPage('/rules/bughouse')">{{ en ? 'Bughouse rules' : 'Правила багхауса' }}</router-link>
    </footer>
  </article>
</template>

<style scoped>
.clash-rules { max-width:936px; }
.article-hero { position:relative; border:0; padding:0 31% 0 0; justify-content:center; min-height:176px; }
.boards { display:flex; position:absolute; width:28%; right:1%; top:50%; transform:translateY(-50%); pointer-events:none; }
.boards svg { width:54%; flex-shrink:0; border-radius:var(--r-s); box-shadow:var(--shadow-m); border:3px solid var(--surface); }
.boards svg:first-child { transform:translateY(-10%) rotate(-7deg); }
.boards svg:last-child { margin-left:-8%; transform:translateY(10%) rotate(7deg); }
.actions { display:flex; align-items:center; flex-wrap:wrap; gap:var(--gap-s); }
.actions .primary { font-weight:600; }
.rounds { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:var(--gap-xl); }
.article-section { gap:12px; }
.article-section h2 svg { color:var(--accent); }
#assist h2 svg { transform:rotate(-40deg); }
.practice-row { display:grid; grid-template-columns:1fr minmax(270px,36%); gap:var(--gap-xl); }
.copy { display:grid; gap:12px; align-content:center; }
.copy h3 { margin-top:6px; }
ol.rotation { display:flex; flex-direction:row; padding:9px 10px; align-items:center; justify-content:center; gap:clamp(4px,2vw,18px); font-weight:600; font-size:14px; background:var(--surface-2); border:1px solid var(--line); border-radius:var(--r-s); }
.rotation li { display:flex; align-items:center; gap:6px; white-space:nowrap; }
.rotation i { width:12px; height:12px; border-radius:50%; background:white; border:1px solid #938b7f; }
.rotation .black { background:#151410; }
.rotation svg { color:var(--ink-3); margin-right:clamp(0px,1vw,12px); }
.more { align-self:flex-start; }
.faq { gap:0; }
details { border-bottom:1px solid var(--line); }
summary { display:flex; align-items:center; gap:12px; justify-content:space-between; padding-block:15px; font-size:16px; font-weight:600; cursor:pointer; }
summary::-webkit-details-marker { display:none; }
summary svg { color:var(--ink-2); }
details[open] svg { transform:rotate(180deg); }
details p { padding-bottom:12px; }
footer.actions { gap:22px; font-size:14px; }
@media (max-width:760px) {
  .rounds,.practice-row { grid-template-columns:1fr; gap:var(--gap-l); }
  .article-hero { min-height:0; padding-right:0; }
  .boards { display:none; }
  .article-lead { font-size:16px; }
  .article-section h2 { font-size:21px; }
  footer.actions { gap:12px; }
}
@media (max-width:520px) {
  .actions { gap:6px; }
  .actions .button { padding:7px 10px; }
  ol.rotation { gap:4px; padding:8px 4px; font-size:12px; }
  .rotation li { gap:3px; }
  .rotation i { display:none; }
  .rotation svg { margin:0; width:12px; }
}
@media (max-width:365px) {
  .article-meta-row { gap:6px; }
  .article-hero h1 { font-size:22px; }
  .actions .button { font-size:12px; }
  .actions .button svg { display:none; }
  ol.rotation { font-size:11px; }
}
</style>
