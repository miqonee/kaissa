<script setup lang="ts">
import { computed } from 'vue';
import { usePageSeo } from '../composables/useSeo';
import pages from '../content/seo-pages.json';
import { useI18n } from '../stores/i18n';

const path = '/play/shuffled-chess';
const i18n = useI18n();
const page = computed(() => pages[path][i18n.locale]);
const en = computed(() => i18n.locale === 'en');
const example = ['B', 'R', 'N', 'K', 'Q', 'B', 'N', 'R'];
usePageSeo({ path });
</script>

<template>
  <article class="content-page shuffled-page">
    <header class="article-hero shuffled-intro">
      <div>
        <p class="dim shuffle-kicker">{{ en ? 'Starting position' : 'Стартовая позиция' }}</p>
        <h1>{{ page.heading }}</h1>
        <p class="article-lead">{{ page.intro }}</p>
      </div>
      <figure class="setup-example">
        <div class="setup-rank" aria-hidden="true">
          <div v-for="(piece, index) in example" :key="index" class="setup-square">
            <img :src="'/pieces/cburnett/w' + piece + '.svg'" alt="" width="40" height="40" />
          </div>
          <div v-for="index in 8" :key="'p' + index" class="setup-square">
            <img src="/pieces/cburnett/wP.svg" alt="" width="40" height="40" />
          </div>
        </div>
        <figcaption>{{ en ? 'Example: new back rank, same pawns' : 'Пример: новый задний ряд, те же пешки' }}</figcaption>
      </figure>
    </header>
    <nav class="shuffle-options" :aria-label="en ? 'Create a shuffled chess table' : 'Создать стол со случайной расстановкой'">
      <router-link v-for="(action, index) in page.actions" :key="action.href" :to="action.href" class="shuffle-option">
        <span class="shuffle-format">{{ ['2×2', '3', '4'][index] }}</span>
        <strong>{{ action.label }}</strong>
        <span class="dim">{{ action.detail }}</span>
        <span class="shuffle-cta">{{ en ? 'Create a table' : 'Создать стол' }} <span aria-hidden="true">→</span></span>
      </router-link>
    </nav>
    <section v-for="section in page.sections" :key="section.heading" class="article-section">
      <h2>{{ section.heading }}</h2>
      <p v-for="paragraph in section.paragraphs" :key="paragraph">{{ paragraph }}</p>
    </section>
  </article>
</template>

<style scoped>
.shuffled-intro { display: grid; grid-template-columns: minmax(0, 3fr) minmax(200px, 2fr); align-items: center; gap: 24px; }
.shuffle-kicker { margin: 0 0 8px; font-size: 13px; }
.shuffled-intro .article-lead { margin-bottom: 0; }
.setup-example { margin: 0; text-align: center; }
.setup-rank { display: grid; grid-template-columns: repeat(8, 1fr); overflow: hidden; border-radius: var(--r-s); border: 1px solid var(--line); }
.setup-square { min-width: 0; aspect-ratio: 1; background: var(--board-light); display: grid; place-items: center; }
.setup-square:nth-child(even) { background: var(--board-dark); }
.setup-square:nth-child(n+9):nth-child(odd) { background: var(--board-dark); }
.setup-square:nth-child(n+9):nth-child(even) { background: var(--board-light); }
.setup-square img { display: block; width: 88%; height: auto; }
figcaption { color: var(--ink-2); font-size: 12px; margin-top: 8px; }
.shuffle-options { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--section-gap); }
.shuffle-option { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; min-width: 0; min-height: 140px; padding: var(--panel-pad); border-radius: var(--r-m); border: 1px solid var(--line); color: var(--ink); background: var(--surface); text-decoration: none; }
.shuffle-option:hover, .shuffle-option:focus-visible { border-color: var(--accent); }
.shuffle-format { font-size: 13px; color: var(--ink-2); font-variant-numeric: tabular-nums; }
.shuffle-cta { color: var(--ink); margin-top: auto; font-weight: 600; padding-top: 6px; }
@media (max-width: 650px) {
  .shuffled-intro, .shuffle-options { grid-template-columns: minmax(0, 1fr); }
  .setup-example { width: min(100%, 330px); justify-self: center; }
  .shuffle-option { min-height: auto; }
}
</style>
