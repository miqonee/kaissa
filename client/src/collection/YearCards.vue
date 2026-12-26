<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import type { YearReview } from 'shared';
import AppIcon from '../components/AppIcon.vue';
import { useAuthStore } from '../stores/auth';
import { useI18n } from '../stores/i18n';
import { accountApi } from '../api/rest';
import { useCollection } from './store';
import { pieceInfo } from './catalog';
import { renderCard, yearCards } from './yearArt';

const auth = useAuthStore(),
  collection = useCollection(),
  i18n = useI18n();
const t = (ru: string, en: string) => (i18n.locale === 'en' ? en : ru);
const dialog = ref<HTMLDialogElement>(),
  mount = ref<HTMLDivElement>();
const page = ref(collection.mine?.season?.step ?? 0),
  character = ref(0);
const data = shallowRef<YearReview>();
const failed = ref(false),
  file = shallowRef<File>();
let version = 0;
const cards = computed(() => {
  const row = collection.mine;
  if (!data.value || !row) return [];
  const art = row.pinned.flatMap((id) =>
    row.pieces.filter((a) => a.id === id && a.grade > 0).map((a) => pieceInfo(a, false).src),
  );
  return yearCards(data.value, i18n.locale === 'en', character.value, art);
});
const card = computed(() => cards.value[page.value]);
const last = computed(() => page.value === cards.value.length - 1);
const canShare = computed(() => !!file.value && navigator.canShare?.({ files: [file.value] }));
const canCopy = !!navigator.clipboard?.write && typeof ClipboardItem !== 'undefined';
const copied = ref(false);

function exit() {
  if (last.value && file.value) void collection.saveYear(0, true);
  dialog.value?.close();
  collection.yearOpen = false;
}
function turn(change: number) {
  if (!file.value || page.value + change < 0) return;
  if (last.value && change > 0) {
    exit();
  } else {
    page.value += change;
    void collection.saveYear(page.value);
  }
}
async function load() {
  if (!collection.uid) return;
  failed.value = false;
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    const review = await accountApi(collection.uid).get<YearReview>(
      '/api/collection/year?zone=' + encodeURIComponent(zone),
    );
    if (review.year !== collection.mine?.season?.year) return;
    data.value = review;
    page.value = Math.min(page.value, cards.value.length - 1);
  } catch {
    failed.value = true;
  }
}
watch(card, async (current) => {
  const token = ++version;
  file.value = undefined;
  copied.value = false;
  if (!current || !data.value || !auth.user) return;
  try {
    const { year } = data.value;
    const canvas = await renderCard(current, year, auth.user.username);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (token !== version || !mount.value) return;
    if (!blob) throw Error();
    mount.value.replaceChildren(canvas);
    file.value = new File([blob], `DuoChess-${year}-${page.value + 1}.png`, { type: blob.type });
  } catch {
    if (token === version) failed.value = true;
  }
});
function save() {
  if (!file.value) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file.value);
  a.download = file.value.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
}
async function share() {
  if (!file.value) return;
  try {
    if (canShare.value) await navigator.share({ files: [file.value] });
    else if (canCopy) {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': file.value })]);
      copied.value = true;
    }
  } catch (error) {
    if ((error as Error).name !== 'AbortError') save();
  }
}
onMounted(() => {
  dialog.value?.showModal();
  void load();
});
onBeforeUnmount(() => {
  version++;
  dialog.value?.close();
});
</script>
<template>
  <dialog
    ref="dialog"
    class="year-cards"
    aria-labelledby="year-title"
    @cancel.prevent="exit"
    @click.self="exit"
    @keydown.left.prevent="turn(-1)"
    @keydown.right.prevent="turn(1)"
  >
    <article>
      <header>
        <strong id="year-title">{{ t('Итоги года', 'Year in review') }}</strong>
        <span v-if="cards.length">{{ page + 1 }} / {{ cards.length }}</span>
        <button class="ghost" type="button" :aria-label="t('Закрыть', 'Close')" @click="exit">
          <AppIcon name="close" />
        </button>
      </header>
      <div
        v-show="!failed"
        ref="mount"
        class="art"
        role="img"
        aria-live="polite"
        :aria-label="card ? [card.title, card.value, card.note].join('. ') : t('Загрузка…', 'Loading…')"
      />
      <p v-if="failed" role="alert">
        {{ t('Не удалось открыть карточку', 'Could not load card') }}
        <button @click="load">{{ t('Повторить', 'Try again') }}</button>
      </p>
      <button
        v-if="data && data.titles.length > 1 && page === cards.length - 2"
        class="ghost another"
        @click="character = (character + 1) % data.titles.length"
      >
        {{ t('Другой характер', 'Another style') }} · {{ character + 1 }}/{{ data.titles.length }}
      </button>
      <footer>
        <button :disabled="!page || !file" :aria-label="t('Назад', 'Back')" @click="turn(-1)">
          <AppIcon name="arrow-left" />
        </button>
        <button :disabled="!file" @click="save">{{ t('Скачать', 'Save') }}</button>
        <button v-if="canShare || canCopy" :disabled="!file" @click="share">
          {{ canShare ? t('Поделиться', 'Share') : copied ? t('Скопировано', 'Copied') : t('Копировать', 'Copy') }}
        </button>
        <button class="primary" :disabled="!file" @click="turn(1)">
          {{ last ? t('Готово', 'Done') : t('Дальше', 'Next') }}
        </button>
      </footer>
    </article>
  </dialog>
</template>
<style scoped>
.year-cards {
  margin: auto;
  padding: 0;
  width: min(486px, 96vw);
  max-height: 98dvh;
  color: var(--ink);
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--r-l);
}
.year-cards::backdrop {
  background: #03100edf;
  backdrop-filter: blur(8px);
}
article {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 6px 12px 12px;
  gap: 8px;
}
header,
footer {
  display: flex;
  align-items: center;
  width: 100%;
  gap: 8px;
}
header strong {
  flex: 1;
  font-family: var(--font-display);
  font-size: 19px;
}
header span {
  font: 500 13px var(--font-mono);
  color: var(--ink-2);
}
.art {
  width: min(100%, calc((95dvh - 163px) * 0.5625));
  aspect-ratio: 9/16;
  border-radius: 12px;
  background: #13382d;
  overflow: hidden;
}
.art :deep(canvas) {
  width: 100%;
  display: block;
}
.another {
  min-height: 32px;
  font-size: 13px;
}
footer button {
  padding: 8px;
  flex: auto;
  min-height: 43px;
  white-space: normal;
}
@media (max-width: 425px) {
  footer {
    gap: 4px;
  }
  footer button {
    font-size: 12px;
    padding: 5px;
  }
}
@media (max-height: 490px) and (orientation: landscape) {
  article {
    display: grid;
    grid-template-columns: 1fr 1fr;
  }
  .art {
    grid-area: 1/1/5/2;
    width: min(100%, 48dvh);
  }
  footer {
    flex-wrap: wrap;
  }
}
</style>
