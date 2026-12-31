<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { PIECES } from 'shared';
import { bronzeGoal, guideForPiece } from 'shared/figures';
import { labels, pieceInfo, type Piece } from '../collection/catalog';
import { useCollection } from '../collection/store';
import { useI18n } from '../stores/i18n';
import { usePageSeo } from '../composables/useSeo';
import AppIcon from '../components/AppIcon.vue';
import pages from '../content/seo-pages.json';

const i18n = useI18n(),
  collection = useCollection(),
  route = useRoute();
const en = computed(() => i18n.locale === 'en');
const copy = computed(() => pages['/achievements'][i18n.locale]);
usePageSeo({ canonical: '/achievements' });
const tier = ref(-1),
  selected = ref(0),
  grade = ref(1);
const tierNames = computed(() =>
  en.value
    ? ['All', 'Common', 'Uncommon', 'Rare', 'Epic', 'Legendary']
    : ['Все', 'Обычные', 'Необычные', 'Редкие', 'Эпические', 'Легендарные'],
);
const colors = ['#89958c', '#428766', '#3883b4', '#87549d', '#bb851a'];
const order = [1, 9, 14, 16, 5, 7, 10, 15, 2, 6, 8, 11, 3, 4, 12, 13];
const figure = (id: number, grade = 1) => pieceInfo({ id, grade }, en.value);
const pieces = computed(() =>
  order.map((id) => figure(id)).filter((a) => tier.value < 0 || a.tier === tier.value),
);
const active = computed(() => (selected.value ? figure(selected.value, grade.value) : null));
const detail = ref<HTMLDialogElement | null>(null),
  stand = ref<HTMLElement | null>(null);
let setGrade: ((grade: number) => void) | undefined;
async function open(id: number, level = 1) {
  if (!PIECES[id - 1]) return;
  setGrade = undefined;
  selected.value = id;
  grade.value = level;
  await nextTick();
  const host = stand.value;
  if (!host || !detail.value) return;
  detail.value.showModal();
  detail.value.scrollTop = 0;
  const renderer = await import('../collection/mesh.js').catch(() => null);
  if (renderer && host === stand.value && detail.value?.open) {
    setGrade = renderer.default.viewer(host, id, en.value);
    setGrade(grade.value);
  }
}
function select(level: number) {
  grade.value = level;
  setGrade?.(level);
}
function play(items: Piece[], series = false) {
  void collection.playScene(
    items,
    (piece) => {
      if (series) void open(piece.id, piece.grade);
    },
    'catalog',
  );
}
function series() {
  play([figure(1), figure(5, 2), figure(9, 2), figure(14, 2), figure(16, 3)], true);
}
function guide(id: number) {
  const url = guideForPiece(id);
  return i18n.localizedDestination(
    url + (url === '/rules/bughouse' ? '#pocket-mate' : url === '/rules/duo' ? '#team-turns' : ''),
  );
}
onMounted(() => {
  const target = /^#piece-(\d+)(?:-([123]))?$/.exec(route.hash);
  if (target) void open(Number(target[1]), Number(target[2] ?? 1));
});
</script>

<template>
  <article class="collection-guide">
    <header>
      <div>
        <h1>{{ copy.heading }}</h1>
        <p>{{ copy.intro }}</p>
      </div>
      <button class="primary" @click="series">
        <AppIcon name="play" :size="14" />{{ en ? 'Watch award ceremonies' : 'Смотреть награждения' }}
      </button>
    </header>
    <div class="filters" role="group" :aria-label="en ? 'Rarity' : 'Редкость'">
      <button v-for="(label, i) in tierNames" :key="i" :aria-pressed="tier === i - 1" @click="tier = i - 1">
        <i v-if="i" :style="{ background: colors[i - 1] }" />{{ label }}
      </button>
    </div>
    <div class="pieces">
      <button
        v-for="a in pieces"
        :id="'piece-' + a.id"
        :key="a.id"
        class="tile"
        aria-haspopup="dialog"
        @click="open(a.id)"
      >
        <img :src="a.thumb" alt="" width="180" height="180" loading="lazy" />
        <span class="rarity"><i :style="{ background: colors[a.tier] }" />{{ a.rarity }}</span>
        <strong>{{ a.name }}</strong>
        <span class="goal">{{ bronzeGoal(a) }}</span>
      </button>
    </div>
    <section class="start">
      <div>
        <h2>{{ copy.sections[0].heading }}</h2>
        <p v-for="line in copy.sections[0].paragraphs" :key="line">{{ line }}</p>
      </div>
      <router-link class="button primary" :to="i18n.localizedDestination('/?action=create&mode=team')">{{
        en ? 'Create a 2v2 table' : 'Создать стол 2×2'
      }}</router-link>
    </section>
    <details class="clash-notes">
      <summary>{{ copy.sections[1].heading }}</summary>
      <p v-for="line in copy.sections[1].paragraphs" :key="line">{{ line }}</p>
      <router-link :to="i18n.localizedPage('/rules/duo-clash')">
        {{ en ? 'Duo Clash rules' : 'Правила Duo Clash' }} →
      </router-link>
    </details>
    <details class="requirements">
      <summary>{{ en ? 'Requirements for all 48 levels' : 'Условия для всех 48 уровней' }}</summary>
      <div class="rule-list">
        <section v-for="spec in PIECES" :key="spec.id">
          <h3>
            <button class="ghost" aria-haspopup="dialog" @click="open(spec.id)">
              {{ figure(spec.id).name }} <AppIcon name="external" :size="14" />
            </button>
          </h3>
          <p>{{ figure(spec.id).rule }}</p>
          <ul>
            <li v-for="level in 3" :key="level">
              {{ labels(en).grades[level] }} · {{ figure(spec.id, level).fact }}
            </li>
          </ul>
          <router-link :to="guide(spec.id)">{{ en ? 'How to play' : 'Правила игры' }} →</router-link>
        </section>
      </div>
    </details>
    <dialog ref="detail" aria-labelledby="guide-piece" @close="selected = 0" @click.self="detail?.close()">
      <div v-if="active" class="showroom">
        <button class="close" :aria-label="en ? 'Close' : 'Закрыть'" @click="detail?.close()">
          <AppIcon name="close" />
        </button>
        <div class="booth">
          <div ref="stand" :key="selected" class="spin"><img :src="active.thumb" :alt="active.name" /></div>
        </div>
        <div class="spec">
          <small><i :style="{ background: colors[active.tier] }" />{{ active.rarity }}</small>
          <h2 id="guide-piece">{{ active.name }}</h2>
          <p>{{ active.rule }}</p>
          <div class="grades" role="group" :aria-label="en ? 'Level' : 'Уровень'">
            <button v-for="level in 3" :key="level" :aria-pressed="grade === level" @click="select(level)">
              {{ labels(en).grades[level] }}
            </button>
          </div>
          <strong aria-live="polite">{{ active.fact }}</strong>
          <button class="primary" @click="play([active])">
            <AppIcon name="play" :size="14" />{{ en ? 'Watch award' : 'Посмотреть награждение' }}
          </button>
          <router-link :to="guide(active.id)"
            >{{
              [9, 14].includes(active.id)
                ? en
                  ? 'Solve a bughouse puzzle'
                  : 'Решить задачу по багхаусу'
                : en
                  ? 'Learn the rules'
                  : 'Правила игры'
            }}
            →</router-link
          >
        </div>
      </div>
    </dialog>
  </article>
</template>

<style scoped>
.collection-guide {
  max-width: 1100px;
  margin: 12px auto 28px;
}
header,
.start {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
}
h1,
h2,
.tile strong {
  font: 700 clamp(32px, 4vw, 48px) / 1.08 var(--font-display);
  letter-spacing: -0.032em;
  margin: 0;
}
p {
  font-size: 16px;
  line-height: 1.55;
  max-width: 660px;
  color: var(--ink-2);
  margin: 10px 0 0;
  text-wrap: pretty;
}
header button,
.start a {
  flex: none;
}
.filters,
.grades {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin: 26px 0 18px;
}
.filters button,
.grades button {
  border: 1px solid transparent;
  background: transparent;
  color: var(--ink-2);
  padding: 7px 12px;
  min-height: 36px;
  font-size: 14px;
}
.filters button:hover,
.grades button:hover {
  border-color: var(--line-2);
}
button[aria-pressed='true'] {
  color: var(--ink);
  background: var(--ok-soft);
  border-color: color-mix(in srgb, var(--ok) 36%, var(--line));
}
i {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 100%;
}
.pieces {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;
}
.tile {
  display: flex;
  flex-direction: column;
  justify-content: flex-start;
  gap: 8px;
  height: auto;
  white-space: normal;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--r-l);
  padding: 12px 8px 20px;
}
.tile:hover {
  background: var(--surface-hover);
  border-color: var(--line-3);
}
.tile img {
  width: min(85%, 185px);
  height: auto;
  filter: drop-shadow(0 6px 6px #4021001f);
}
.tile strong {
  font-size: clamp(19px, 2vw, 24px);
}
.tile .goal {
  color: var(--ink-2);
  font-weight: 400;
  font-size: 14px;
  line-height: 1.4;
  text-wrap: balance;
  max-width: 24ch;
}
.tile .rarity,
small {
  display: flex;
  align-items: center;
  gap: 7px;
  color: var(--ink-2);
  font-size: 13px;
  font-weight: 500;
}
.start {
  margin: 28px 0;
  padding-top: 24px;
  border-top: 1px solid var(--line);
}
.start h2 {
  font-size: 26px;
}
.clash-notes {
  border-top: 1px solid var(--line);
}
.clash-notes p {
  margin: 0 0 10px;
}
.clash-notes a {
  display: inline-block;
  margin-bottom: 18px;
  text-decoration: underline;
  text-underline-offset: 3px;
}
.requirements {
  border-block: 1px solid var(--line);
}
summary {
  font-weight: 600;
  padding-block: 17px;
  cursor: pointer;
}
.rule-list {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(345px, 100%), 1fr));
  gap: 0 40px;
}
.rule-list section {
  border-top: 1px solid var(--line);
  padding: 18px 0;
}
.rule-list h3 {
  margin: 0;
}
.rule-list button {
  padding: 0;
  border: none;
  font: 700 22px/1.2 var(--font-display);
  text-align: left;
  white-space: normal;
}
.rule-list ul {
  padding-left: 17px;
}
.rule-list ul,
.rule-list p,
.rule-list a {
  font-size: 14px;
  line-height: 1.55;
}
dialog {
  background: var(--surface);
  border: none;
  margin: auto;
  padding: 0;
  border-radius: var(--r-l);
  box-shadow: var(--shadow-l);
  color: var(--ink);
  width: min(840px, 100vw - 28px);
  max-width: 100%;
  max-height: calc(100dvh - 26px);
  overscroll-behavior: contain;
}
dialog::backdrop {
  background: #161912ac;
  backdrop-filter: blur(7px);
}
.showroom {
  display: grid;
  grid-template-columns: 42% 1fr;
}
.close {
  position: absolute;
  z-index: 1;
  right: 9px;
  top: 9px;
  min-width: 38px;
  min-height: 38px;
  border-radius: 50%;
  padding: 0;
  background: var(--surface);
}
.booth {
  background: radial-gradient(ellipse at 50% 38%, #326750 0%, #13382f 72%);
  display: grid;
  place-items: center;
  position: relative;
  padding: 16px 16px 38px;
}
.spin {
  width: 100%;
  display: grid;
  aspect-ratio: 1;
}
.spin img,
.spin :deep(canvas) {
  width: 100%;
  min-width: 0;
  grid-area: 1/1;
  cursor: grab;
  user-select: none;
  touch-action: none;
}
.spin.interactive img {
  visibility: hidden;
}
.spin :deep(.turntable) {
  position: absolute;
  bottom: 10px;
  right: 12px;
  border-radius: 30px;
  background: #11392c;
  color: #f6dfa6;
  border-color: #a28b55;
  padding: 6px 12px;
  min-height: 38px;
}
.spin :deep(.turntable svg) {
  width: 20px;
}
.spec {
  padding: 38px 34px 22px;
  align-self: center;
  min-width: 0;
}
.spec h2 {
  font-size: 34px;
  margin-top: 8px;
}
.spec p {
  font-size: 15px;
  min-height: 75px;
}
small {
  font: 500 12px/1.35 var(--font-mono);
  text-transform: uppercase;
  letter-spacing: 0.07em;
  color: var(--accent);
}
.grades {
  gap: 3px;
  border-bottom: 1px solid var(--line);
  padding-bottom: 10px;
  margin: 16px 0 10px;
}
.spec strong {
  display: block;
  font-weight: 600;
  margin-bottom: 20px;
  font-size: 15px;
}
.spec > .primary,
.spec a {
  display: flex;
  width: 100%;
  justify-content: center;
  text-align: center;
  font-size: 14px;
}
.spec a {
  margin-top: 16px;
  text-underline-offset: 4px;
  color: var(--ink-2);
}
@media (max-width: 950px) {
  .pieces {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
@media (max-width: 730px) {
  .pieces {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }
  header,
  .start {
    align-items: stretch;
    flex-direction: column;
    gap: 15px;
  }
  p {
    font-size: 15px;
  }
  .filters {
    margin: 16px 0;
    gap: 3px;
  }
  .filters button,
  .grades button {
    font-size: 13px;
    padding: 5px 7px;
  }
  .tile {
    padding: 8px 4px 15px;
  }
  .tile strong {
    font-size: clamp(16px, 4.6vw, 22px);
  }
  .tile img {
    width: 85%;
  }
  .tile .rarity {
    font-size: 12px;
  }
  .tile .goal {
    font-size: 13px;
    padding-inline: 5px;
  }
  dialog {
    max-width: 430px;
  }
  .showroom {
    grid-template-columns: 1fr;
  }
  .booth {
    padding: 9px;
  }
  .spin {
    width: min(64%, 27dvh);
  }
  .spec {
    padding: 18px;
  }
  .spec h2 {
    font-size: 28px;
  }
  .spec p {
    min-height: 0;
    font-size: 14px;
  }
  .grades {
    margin-top: 9px;
  }
  .spec strong {
    font-size: 14px;
    margin-bottom: 14px;
  }
  .spec a {
    margin-top: 10px;
  }
}
@media (max-width: 460px) {
  .filters {
    display: grid;
    grid-template-columns: repeat(3, auto);
  }
  .filters button {
    min-height: 40px;
    padding-inline: 3px;
  }
}
@media (max-width: 360px) {
  .filters button {
    font-size: 12px;
    gap: 4px;
  }
  .spec {
    padding: 12px;
  }
  .grades button {
    padding-inline: 5px;
  }
  .spec > .primary {
    white-space: normal;
  }
}
</style>
