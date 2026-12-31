<script setup lang="ts">
import { ref, computed, nextTick } from 'vue';
import AppIcon from '../components/AppIcon.vue';
import ShareCard from './ShareCard.vue';
import { useCollection } from './store';
import { trackUsage } from './usage';
const collection = useCollection();
import type { Piece } from './catalog';
import { labels } from './catalog';
import { useI18n } from '../stores/i18n';
const i18n = useI18n();
const en = computed(() => i18n.locale === 'en');
const Awards = computed(() => labels(en.value));
const props = defineProps<{ pieces: Piece[]; pinned: number[]; player: string; mine: boolean; total: number }>();
const emit = defineEmits<{ save: [ids: number[]] }>();
const dialog = ref<HTMLDialogElement | null>(null);
const panel = ref<HTMLElement | null>(null);
const viewer = ref<HTMLElement | null>(null);
const back = ref<HTMLButtonElement | null>(null);
const active = ref<Piece | null>(null);
const replace = ref(false);
const source = ref(false);
const gallery = computed(() => {
  if (props.mine) return props.pieces;
  const byId = (id: number) => props.pieces.find((p) => p.id === id)!;
  const rest = props.pieces.filter((p) => p.grade && !props.pinned.includes(p.id));
  rest.sort((a, b) => b.grade - a.grade || b.tier - a.tier || a.id - b.id);
  return [...props.pinned.map(byId).filter(Boolean), ...rest];
});
const index = computed(() => gallery.value.findIndex((p) => p.id === active.value?.id));
function step(n: number) {
  const size = gallery.value.length;
  if (props.mine || !active.value || size < 2) return;
  show(gallery.value[(index.value + n + size) % size]);
}
function keyboard(e: KeyboardEvent) {
  if (
    props.mine ||
    !active.value ||
    (e.target instanceof Element && e.target.closest('canvas')) ||
    e.altKey ||
    e.ctrlKey ||
    e.metaKey
  )
    return;
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    e.preventDefault();
    step(e.key === 'ArrowRight' ? 1 : -1);
  }
}
const locked = computed(() => props.pieces.filter((a) => !a.grade).length);
const count = computed(() => props.pieces.length - locked.value);
const progress = computed(() =>
  !active.value || active.value.grade === 3
    ? 100
    : Math.min(100, (active.value.current / active.value.required) * 100),
);
const thumb = (a: Piece) => a.thumb;
let scroll = 0,
  returnId = 0;
async function open(piece?: Piece, origin?: 'showcase') {
  source.value = Boolean(piece);
  scroll = 0;
  returnId = 0;
  await show(piece, origin === 'showcase' && props.mine ? collection.uid : null);
}
async function show(piece?: Piece, openedBy?: number | null) {
  if (piece && !props.mine && !gallery.value.some((p) => p.id === piece.id)) return;
  const changing = !!active.value && !!piece;
  if (piece && !active.value && panel.value) {
    scroll = panel.value.scrollTop;
    returnId = piece.id;
  }
  replace.value = false;
  active.value = piece || null;
  await nextTick();
  if (!dialog.value || !panel.value) return;
  if (!dialog.value.open) {
    dialog.value.showModal();
    if (openedBy && props.mine && collection.uid === openedBy && dialog.value.open && !document.hidden)
      void trackUsage(openedBy, { event: 'collection_open' });
  }
  if (piece) {
    if (!changing) back.value?.focus({ preventScroll: true });
    panel.value.scrollTop = 0;
    const host = viewer.value;
    if (host) {
      const renderer = await import('./mesh.js').catch(() => null);
      if (host === viewer.value && host.isConnected && dialog.value?.open)
        renderer?.default.viewer(host, piece.id, en.value)(piece.grade || 1);
    }
  } else {
    panel.value.scrollTop = scroll;
    const focus =
      dialog.value.querySelector('[data-id="' + returnId + '"]') || dialog.value.querySelector('.close');
    (focus as HTMLElement | null)?.focus({ preventScroll: true });
  }
}
function goBack() {
  if (replace.value) replace.value = false;
  else if (active.value && !source.value) show();
  else dialog.value?.close();
}
function save(index: number) {
  if (
    !props.mine ||
    !active.value?.grade ||
    props.pinned.includes(active.value.id) ||
    index < 0 ||
    index >= props.pinned.length
  )
    return;
  const ids = [...props.pinned];
  ids[index] = active.value.id;
  emit('save', ids);
  dialog.value?.close();
}
defineExpose({ open });
</script>
<template>
  <dialog
    ref="dialog"
    :class="{ small: active, public: !mine }"
    @keydown="keyboard"
    aria-labelledby="gallery-title"
    @cancel.prevent="goBack"
    @click.self="dialog?.close()"
    @close="active = null"
  >
    <article>
      <header>
        <button
          ref="back"
          class="back"
          type="button"
          v-if="active"
          @click="
            source = false;
            show();
          "
        >
          <AppIcon name="arrow-left" /> {{ en ? 'All achievements' : 'Все достижения' }}
        </button>
        <template v-else>
          <h2 id="gallery-title">
            {{
              mine
                ? en
                  ? 'My achievements'
                  : 'Мои достижения'
                : (en ? 'Achievements · ' : 'Достижения ') + player
            }}
          </h2>
          <span class="meter">{{ count }} {{ en ? 'of' : 'из' }} {{ total }}</span>
        </template>
        <button class="close" type="button" :aria-label="en ? 'Close' : 'Закрыть'" @click="dialog?.close()">
          <AppIcon name="close" :size="20" />
        </button>
      </header>
      <div ref="panel" class="body">
        <template v-if="active">
          <div class="detail">
            <div class="stage">
              <div :key="active.id" class="spin" ref="viewer"><img :src="active.src" alt="" /></div>
            </div>
            <div class="description">
              <div class="notes">
                <span>{{ active.rarity }}</span
                ><span>{{ active.metal }}</span>
              </div>
              <h2 id="gallery-title">{{ active.name }}</h2>
              <template v-if="!mine">
                <p class="condition">{{ active.fact }}</p>
                <router-link class="earn" :to="i18n.localizedDestination('/achievements#piece-' + active.id + '-' + active.grade)">
                  {{ en ? 'How to earn this piece' : 'Как получить эту фигурку' }} →
                </router-link>
                <div class="browse" v-if="gallery.length > 1">
                  <button
                    type="button"
                    class="earlier"
                    @click="step(-1)"
                    :aria-label="en ? 'Previous piece' : 'Предыдущая фигурка'"
                  >
                    <AppIcon name="chevron-left" />
                  </button>
                  <span aria-live="polite">{{ index + 1 }} {{ en ? 'of' : 'из' }} {{ gallery.length }}</span>
                  <button
                    type="button"
                    class="later"
                    @click="step(1)"
                    :aria-label="en ? 'Next piece' : 'Следующая фигурка'"
                  >
                    <AppIcon name="chevron-right" />
                  </button>
                </div>
              </template>
              <template v-else>
                <p>{{ active.rule }}</p>
                <div class="steps">
                  <span>{{
                    active.grade === 3 ? (en ? 'Highest level' : 'Максимальный уровень') : active.unit
                  }}</span>
                  <strong>{{
                    active.grade === 3 ? active.metal : active.current + (en ? ' of ' : ' из ') + active.required
                  }}</strong>
                </div>
                <div class="track"><div :style="{ width: progress + '%' }"></div></div>
                <div class="next" v-if="active.grade !== 3">
                  {{ en ? 'Next level' : 'Следующий уровень' }} · {{ Awards.grades[active.grade + 1] }}
                </div>
                <button
                  v-if="active.grade && !replace"
                  class="rewatch ghost"
                  @click="collection.watchPrizes([active], () => {})"
                >
                  <AppIcon name="play" :size="14" /> {{ en ? 'Replay award' : 'Повторить награждение' }}
                </button>
                <ShareCard v-if="active.grade && !replace" :piece="active" :player="player" />
                <div v-if="pinned.includes(active.id)" class="shown">
                  <AppIcon name="check" /> {{ en ? 'On display' : 'На витрине' }}
                </div>
                <template v-else-if="active.grade">
                  <button class="primary pin" v-if="!replace" @click="replace = true">
                    {{ en ? 'Show on profile' : 'Поставить на витрину' }}
                  </button>
                  <template v-else>
                    <h3>{{ en ? 'Which piece should it replace?' : 'Какую фигурку заменить?' }}</h3>
                    <div class="options">
                      <button v-for="(id, index) in pinned" :key="id" @click="save(index)">
                        <img :src="thumb(pieces.find((x) => x.id === id)!)" alt="" />
                        {{ pieces.find((x) => x.id === id)!.name }}
                      </button>
                    </div>
                  </template>
                </template>
              </template>
            </div>
          </div>
        </template>
        <template v-else>
          <div class="collection">
            <p v-if="mine" class="eligibility">
              {{
                en
                  ? 'Games with bots count for basic achievements. Make at least one move. Resignations before 10 plies do not count.'
                  : 'Для первых фигурок подходят и игры с ботами. Сделай хотя бы один ход. Сдачи до 10 полуходов не учитываются.'
              }}
              <span v-if="collection.mine?.unarchivedGames" class="carried">{{
                en
                  ? `Games without a replay (${collection.mine.unarchivedGames}) count towards games and wins only.`
                  : `Партий без записи в архиве — ${collection.mine.unarchivedGames}. Для них учитываем только число партий и побед.`
              }}</span>
            </p>
            <button
              type="button"
              v-for="piece in gallery"
              :key="piece.id"
              :data-id="piece.id"
              @click="show(piece)"
              :aria-label="
                piece.name +
                ', ' +
                Awards.grades[piece.grade] +
                (pinned.includes(piece.id) ? (en ? ', on display' : ', на витрине') : '')
              "
              :class="{ chosen: pinned.includes(piece.id), locked: !piece.grade }"
            >
              <AppIcon v-if="pinned.includes(piece.id)" class="check" name="check" :size="15" />
              <img :src="thumb(piece)" alt="" />
              <b>{{ piece.name }}</b>
              <span>{{ piece.metal }}</span>
            </button>
          </div>
          <router-link class="guide-link" :to="i18n.localizedPage('/achievements')">
            {{ en ? `How to earn all ${total} pieces` : `Как получить все ${total} фигурок` }}
            <AppIcon name="arrow-right" :size="16" />
          </router-link>
        </template>
      </div>
    </article>
  </dialog>
</template>
<style scoped>
.guide-link {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 7px;
  min-height: 48px;
  padding: 8px 14px;
  border-top: 1px solid var(--line);
  font-size: 14px;
  text-align: center;
}
.carried {
  display: block;
  margin-top: 4px;
}
.eligibility {
  grid-column: 1/-1;
  color: var(--text-muted);
  line-height: 1.45;
  margin: 0 0 6px;
  font-size: 14px;
}
:global(html:has(dialog[open])) {
  overflow: hidden;
}
dialog {
  margin: auto;
  padding: 0;
  border: 1px solid var(--line);
  border-radius: var(--r-l);
  box-shadow: var(--shadow-l);
  color: var(--ink);
  background: var(--surface);
  width: min(810px, calc(100vw - 24px));
  max-width: none;
  max-height: calc(100dvh - 26px);
  overflow: hidden;
}
dialog::backdrop {
  background: rgba(9, 15, 12, 0.64);
  backdrop-filter: blur(4px);
}
article {
  display: flex;
  flex-direction: column;
  max-height: calc(100dvh - 30px);
}
header {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 14px 8px 22px;
  position: relative;
  border-bottom: 1px solid var(--line);
  flex-shrink: 0;
}
header h2 {
  font-weight: 700;
  font-size: 23px;
  min-width: 0;
  overflow-wrap: anywhere;
}
header .meter,
header .close {
  flex: none;
}
.browse {
  margin-top: 17px;
  border-top: 1px solid var(--line);
  display: flex;
  align-items: center;
  padding-top: 18px;
  gap: 14px;
}
.browse button {
  width: 41px;
  height: 41px;
  padding: 0;
  background: transparent;
  border-color: var(--line);
}
.browse button:hover {
  background: var(--surface-2);
}
.browse span {
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  color: var(--ink-2);
}
.public .notes {
  font-size: 14px;
}
.public .earn { display: inline-flex; align-items: center; min-height: 36px; font-size: 15px; }
.public .description .condition {
  font-size: 16px;
  min-height: 3em;
  line-height: 1.5;
}
.public .description h2 {
  overflow-wrap: anywhere;
  text-wrap: balance;
}
.public .collection:has(button:nth-child(2):last-child) {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.public:has(.collection button:nth-child(2):last-child) {
  width: min(440px, calc(100vw - 24px));
}
.public:has(.collection button:only-child) {
  width: min(360px, calc(100vw - 24px));
}
.public .collection:has(button:only-child) {
  grid-template-columns: minmax(0, 1fr);
}
.meter {
  color: var(--ink-2);
  font-size: 14px;
}
header button,
.back:hover,
.close:hover {
  background: none;
  border: 0;
  padding: 0;
  min-height: 42px;
}
.back:hover,
.close:hover {
  color: var(--accent);
}
.close {
  margin-left: auto;
  width: 42px;
}
.body {
  overflow-y: auto;
  overscroll-behavior: contain;
}
.collection {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
  padding: 18px;
}
.collection button,
.options button {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 10px 6px 12px;
  white-space: normal;
  line-height: 1.2;
  background: var(--surface-2);
  border-color: var(--line);
}
.collection .chosen,
.options button:hover,
.collection button:hover {
  border-color: var(--accent-2);
}
.check {
  position: absolute;
  right: 9px;
  top: 9px;
  color: var(--accent);
}
.collection img {
  width: min(98px, 100%);
  height: auto;
}
.collection .locked img {
  filter: grayscale(0.98);
  opacity: 0.54;
}
.collection span {
  font-size: 12px;
  color: var(--ink-2);
}
.collection b {
  font: 600 16px/1.1 var(--font-display);
}
.detail {
  display: grid;
  grid-template-columns: minmax(0, 0.96fr) minmax(0, 1fr);
  align-items: stretch;
}
.rewatch {
  font-size: 13px;
  padding: 8px;
  min-height: 40px;
}
.stage {
  display: grid;
  place-items: center;
  position: relative;
  min-height: 362px;
  background: radial-gradient(ellipse at 50% 34%, #336e50, #174132 57%, #0d3027);
  isolation: isolate;
}
.stage:before {
  content: '';
  position: absolute;
  inset: 0;
  background: repeating-conic-gradient(#ffecb609 0 25%, transparent 0 50%) center/65px 65px;
  z-index: -1;
}
.spin {
  width: 88%;
  aspect-ratio: 1;
  display: grid;
  place-items: center;
  user-select: none;
  isolation: isolate;
}
.spin:before {
  content: '';
  grid-area: 1/1;
  width: 70%;
  height: 12%;
  align-self: end;
  margin-bottom: 1%;
  background: radial-gradient(closest-side, #00110de6, transparent);
  z-index: -1;
}
.spin img,
.spin :deep(canvas) {
  grid-area: 1/1;
  width: 100%;
  height: auto;
  max-width: 100%;
  min-width: 0;
  display: block;
}
.spin.interactive img {
  visibility: hidden;
}
.spin :deep(canvas) {
  touch-action: none;
  cursor: grab;
}
.spin :deep(canvas:active) {
  cursor: grabbing;
}
.spin :deep(.turntable) {
  background: #173c31b0;
  color: #ffe9b6;
  border: 1px solid #ffdfa052;
  border-radius: 22px;
  position: absolute;
  bottom: 12px;
  right: 12px;
  padding: 7px 10px;
  gap: 5px;
  font-weight: 600;
  min-height: 38px;
}
.spin :deep(.turntable svg) {
  width: 21px;
  height: 21px;
}
.description {
  align-self: center;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 28px;
}
.description p {
  color: var(--ink-2);
  margin: 0;
  text-wrap: pretty;
}
.description h2 {
  font-size: 31px;
  line-height: 1.05;
  font-weight: 700;
  letter-spacing: -0.03em;
}
.notes,
.steps,
.next,
.shown {
  display: flex;
  align-items: center;
  font-size: 13px;
  font-weight: 500;
  gap: 8px;
}
.notes,
.next {
  color: var(--accent);
}
.notes span + span:before {
  content: '·';
  margin-right: 8px;
}
.steps {
  margin-top: 8px;
  justify-content: space-between;
}
.track {
  height: 5px;
  background: var(--line);
  border-radius: 6px;
  overflow: hidden;
}
.track div {
  height: 100%;
  background: var(--accent-2);
  border-radius: 5px;
}
.shown {
  color: var(--ok);
  font-size: 14px;
}
.pin,
.description h3,
.shown {
  margin-top: 12px;
  min-height: 38px;
}
.options {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}
.options button {
  justify-content: flex-start;
  font-size: 12px;
}
.options img {
  width: min(66px, 100%);
}
@media (max-width: 680px) {
  header {
    gap: 7px;
    padding: 4px 9px 4px 15px;
  }
  header h2 {
    font-size: 19px;
  }
  .browse {
    margin-top: 6px;
    justify-content: space-between;
    padding-top: 12px;
  }
  .browse button {
    width: 44px;
    height: 42px;
  }
  .public .description .condition {
    font-size: 15px;
  }
  .public .notes {
    font-size: 13px;
  }
  .meter {
    font-size: 12px;
  }
  .collection {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 7px;
    padding: 10px;
  }
  .collection b {
    font-size: 15px;
  }
  .collection img {
    width: 85px;
  }
  .detail {
    display: flex;
    flex-direction: column;
  }
  .stage {
    min-height: 0;
  }
  .spin {
    width: min(65%, 29dvh, 256px);
  }
  .description {
    padding: 18px;
    width: 100%;
    gap: 8px;
  }
  .description h2 {
    font-size: 26px;
  }
  .spin :deep(.turntable) {
    font-size: 12px;
    padding: 6px;
    bottom: 8px;
    right: 8px;
  }
  .pin,
  .description h3,
  .shown {
    margin-top: 4px;
  }
}
</style>
