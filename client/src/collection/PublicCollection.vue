<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, watch, nextTick } from 'vue';
import AppIcon from '../components/AppIcon.vue';
import type { Piece } from './catalog';
import { labels } from './catalog';
import { useI18n } from '../stores/i18n';
const i18n = useI18n();
const en = computed(() => i18n.locale === 'en');
const Awards = computed(() => labels(en.value));
const props = defineProps<{ pieces: Piece[] }>();
const emit = defineEmits<{ inspect: [piece: Piece] }>();
const rail = ref<HTMLElement | null>(null);
const canBack = ref(false);
const canNext = ref(false);
const thumb = (a: Piece) => a.thumb;
let observer: ResizeObserver | undefined;
function measure() {
  const box = rail.value;
  if (!box) return;
  canBack.value = box.scrollLeft > 2;
  canNext.value = box.scrollLeft + box.clientWidth < box.scrollWidth - 2;
}
function page(dir: number) {
  const box = rail.value;
  if (!box) return;
  box.scrollBy({
    left: dir * box.clientWidth,
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
  });
}
onMounted(() => {
  observer = new ResizeObserver(measure);
  if (rail.value) observer.observe(rail.value);
  measure();
});
watch(
  () => props.pieces,
  async () => {
    await nextTick();
    measure();
  },
);
onBeforeUnmount(() => observer?.disconnect());
</script>
<template>
  <section class="panel more" aria-labelledby="more-title">
    <div class="top">
      <h2 id="more-title">{{ en ? 'More achievements' : 'Другие достижения' }}</h2>
      <span class="number">{{ pieces.length }}</span>
      <div v-if="canBack || canNext" class="arrows">
        <button
          aria-controls="extra-pieces"
          :aria-label="en ? 'Previous achievements' : 'Предыдущие достижения'"
          :disabled="!canBack"
          @click="page(-1)"
        >
          <AppIcon name="chevron-left" />
        </button>
        <button
          aria-controls="extra-pieces"
          :aria-label="en ? 'Next achievements' : 'Следующие достижения'"
          :disabled="!canNext"
          @click="page(1)"
        >
          <AppIcon name="chevron-right" />
        </button>
      </div>
    </div>
    <div id="extra-pieces" ref="rail" class="rail" @scroll.passive="measure">
      <button
        v-for="piece in pieces"
        :key="piece.id"
        :data-piece="piece.id"
        :aria-label="piece.name + ', ' + Awards.grades[piece.grade]"
        @click="emit('inspect', piece)"
      >
        <span class="object"><img :src="thumb(piece)" alt="" width="90" height="90" /></span>
        <span class="word">{{ piece.name }}</span>
        <span class="stars" :class="'stars-' + piece.grade" aria-hidden="true">
          <svg v-for="n in piece.grade" :key="n" width="10" height="10" viewBox="0 0 20 20" fill="currentColor">
            <path d="M10 .5l2.8 6.1 6.7.8-5 4.7 1.4 6.5-5.9-3.3-5.9 3.3 1.4-6.5-5-4.7 6.7-.8z" />
          </svg>
        </span>
      </button>
    </div>
  </section>
</template>
<style scoped>
.more {
  --shown: 8;
  min-width: 0;
  padding: 10px 16px 14px;
}
.top {
  display: flex;
  align-items: center;
  gap: 11px;
  min-height: 44px;
  margin: 0 6px 6px 8px;
}
.top h2 {
  font-size: 21px;
  letter-spacing: -0.02em;
}
.number {
  color: var(--ink-2);
  background: var(--surface-2);
  border: 1px solid var(--line);
  font-size: 12px;
  padding: 1px 8px;
  border-radius: 20px;
  font-weight: 500;
}
.arrows {
  display: flex;
  gap: 7px;
  margin-left: auto;
}
.arrows button {
  padding: 0;
  width: 34px;
  height: 34px;
  border-color: var(--line);
  background: transparent;
}
.arrows button:disabled {
  cursor: auto;
}
.arrows button:not(:disabled):hover {
  background: var(--surface-inset);
}
.rail {
  display: flex;
  overflow-x: auto;
  scrollbar-width: none;
  scroll-snap-type: x mandatory;
  overscroll-behavior-x: contain;
}
.rail::-webkit-scrollbar {
  display: none;
}
.rail button {
  scroll-snap-align: start;
  min-width: 0;
  flex: 0 0 calc(100% / var(--shown));
  display: grid;
  place-items: center;
  grid-template-rows: auto 34px 11px;
  background: transparent;
  padding: 4px 5px 8px;
  gap: 5px;
  border: none;
  white-space: normal;
  overflow-wrap: anywhere;
  position: relative;
  touch-action: pan-x pan-y pinch-zoom;
}
.rail button:focus-visible {
  outline-offset: -2px;
  box-shadow: none;
}
.rail button:hover {
  background: var(--surface-2);
}
.object {
  position: relative;
  display: grid;
  place-items: center;
  width: 92px;
  max-width: 100%;
  aspect-ratio: 1;
}
.object:before {
  content: '';
  position: absolute;
  inset: auto 11% 1%;
  height: 13%;
  background: radial-gradient(closest-side, #0c080544, transparent);
}
.object img {
  display: block;
  width: 100%;
  height: auto;
  position: relative;
  transition: transform 0.28s ease;
}
.word {
  font: 500 14px/1.16 var(--font-ui);
  text-wrap: balance;
}
.stars {
  display: inline-flex;
  gap: 2px;
}
.stars-1 {
  color: #aa6c44;
}
.stars-2 {
  color: #7a8a99;
}
.stars-3 {
  color: #b58931;
}
[data-theme='dark'] .stars-1 {
  color: #efb483;
}
[data-theme='dark'] .stars-2 {
  color: #c3d2e0;
}
[data-theme='dark'] .stars-3 {
  color: #ebc668;
}
@media (hover: hover) and (prefers-reduced-motion: no-preference) {
  .rail button:hover img {
    transform: translateY(-3px);
  }
}
@media (max-width: 1120px) {
  .more {
    --shown: 7;
  }
}
@media (max-width: 950px) {
  .more {
    --shown: 6;
  }
}
@media (max-width: 815px) {
  .more {
    --shown: 5;
  }
}
@media (max-width: 700px) {
  .more {
    --shown: 4;
  }
}
@media (max-width: 640px) {
  .more {
    padding: 7px 6px 11px;
  }
  .top {
    margin-inline: 8px 4px;
    gap: 7px;
  }
  .top h2 {
    font-size: 18px;
  }
  .arrows {
    gap: 2px;
  }
  .arrows button {
    width: 38px;
    height: 40px;
    border: none;
  }
  .arrows svg {
    width: 18px !important;
    height: 18px !important;
  }
  .word {
    font-size: 13px;
  }
  .object {
    width: 82px;
  }
  .rail button {
    padding: 4px 3px 6px;
    gap: 3px;
  }
}
@media (max-width: 515px) {
  .more {
    --shown: 3;
  }
}
@media (max-width: 359px) {
  .more {
    --shown: 2;
  }
  .top h2 {
    font-size: 16px;
  }
  .top {
    gap: 4px;
  }
  .number {
    font-size: 11px;
    padding: 1px 5px;
  }
}
</style>
