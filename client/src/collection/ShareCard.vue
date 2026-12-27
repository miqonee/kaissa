<script setup lang="ts">
import { computed, ref, onBeforeUnmount } from 'vue';
import type { Piece } from './catalog';
import AppIcon from '../components/AppIcon.vue';
import { useI18n } from '../stores/i18n';
import { BASE_CANONICAL_DOMAIN } from '../composables/useSeo';

const props = defineProps<{ piece?: Piece; player?: string }>();
const i18n = useI18n(),
  en = computed(() => i18n.locale === 'en');
const label = computed(() =>
  props.piece
    ? en.value
      ? 'Share piece'
      : 'Поделиться фигуркой'
    : en.value
      ? 'Share puzzle'
      : 'Поделиться задачей',
);
const dialog = ref<HTMLDialogElement | null>(null),
  preview = ref(''),
  copied = ref(false),
  failed = ref(false),
  name = ref(false);
const file = ref<File>();
const url = computed(
  () =>
    BASE_CANONICAL_DOMAIN +
    i18n.localizedDestination(
      !props.piece
        ? '/rules/bughouse#pocket-mate'
        : name.value && props.player
          ? '/players/' + encodeURIComponent(props.player) + '?piece=' + props.piece.id
          : '/achievements#piece-' + props.piece.id + '-' + props.piece.grade,
    ),
);
const canShare = computed(() => !!file.value && !!navigator.canShare?.({ files: [file.value] }));
let version = 0;
function clear() {
  version++;
  if (preview.value) URL.revokeObjectURL(preview.value);
  preview.value = '';
  file.value = undefined;
  copied.value = false;
  failed.value = false;
}
async function paint() {
  clear();
  const token = version;
  try {
    const { renderPoster } = await import('./poster');
    const result = await renderPoster(en.value, props.piece, name.value ? props.player : undefined);
    if (version !== token) return;
    file.value = result;
    preview.value = URL.createObjectURL(result);
  } catch {
    if (version === token) failed.value = true;
  }
}
function open() {
  name.value = false;
  dialog.value?.showModal();
  void paint();
}
const fallback = ref(false);
async function copy() {
  try {
    await navigator.clipboard.writeText(url.value);
    copied.value = true;
  } catch {
    fallback.value = true;
  }
}
async function share() {
  if (!file.value) return;
  try {
    await navigator.share({ files: [file.value], url: url.value, title: 'DuoChess' });
  } catch (e) {
    if ((e as Error).name !== 'AbortError') fallback.value = true;
  }
}
onBeforeUnmount(() => {
  dialog.value?.close();
  clear();
});
</script>

<template>
  <button type="button" class="ghost share" aria-haspopup="dialog" @click="open">
    <AppIcon name="external" :size="14" /> {{ label }}
  </button>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="poster ym-disable-clickmap"
      :aria-label="label"
      @click.self="dialog?.close()"
      @close="
        clear();
        fallback = false;
      "
    >
      <article>
        <header>
          <h2>{{ label }}</h2>
          <button class="ghost" :aria-label="en ? 'Close' : 'Закрыть'" @click="dialog?.close()">
            <AppIcon name="close" />
          </button>
        </header>
        <img v-if="preview" :src="preview" :alt="piece?.name || (en ? 'Mate in one' : 'Мат в один ход')" />
        <button v-else-if="failed" @click="paint">{{ en ? 'Try again' : 'Повторить' }}</button>
        <p v-else role="status">{{ en ? 'Preparing image…' : 'Готовим карточку…' }}</p>
        <label v-if="piece && player"
          ><input type="checkbox" v-model="name" @change="paint" />{{
            en ? 'Include my name and profile link' : 'Добавить ник и ссылку на профиль'
          }}</label
        >
        <div class="actions">
          <a v-if="preview" class="button primary" :href="preview" :download="file?.name"
            ><AppIcon name="download" />{{ en ? 'Save PNG' : 'Скачать PNG' }}</a
          >
          <button v-if="canShare" @click="share">{{ en ? 'Share' : 'Поделиться' }}</button>
          <button class="ghost" @click="copy">
            {{
              copied ? (en ? 'Link copied' : 'Ссылка скопирована') : en ? 'Copy link' : 'Скопировать ссылку'
            }}
          </button>
        </div>
        <input
          v-if="fallback"
          readonly
          :value="url"
          aria-label="URL"
          @focus="($event.target as HTMLInputElement).select()"
        />
      </article>
    </dialog>
  </Teleport>
</template>

<style scoped>
.share {
  width: 100%;
  margin-top: 7px;
  min-height: 34px;
  text-align: center;
  white-space: normal;
  font-size: 14px;
}
.poster {
  max-width: calc(100vw - 24px);
  width: 434px;
  height: fit-content;
  max-height: calc(100dvh - 26px);
  padding: 0;
  border: 1px solid var(--line);
  border-radius: var(--r-l);
  margin: auto;
  color: var(--ink);
  background: var(--surface);
  overscroll-behavior: contain;
}
.poster::backdrop {
  background: #121711bd;
  backdrop-filter: blur(6px);
}
article {
  padding: 12px 18px 18px;
  display: grid;
  gap: 12px;
  min-width: 0;
  grid-template-columns: minmax(0, 1fr);
}
header,
.actions,
label {
  display: flex;
  align-items: center;
  gap: 8px;
  justify-content: space-between;
}
header h2 {
  margin: 0;
  font: 700 23px/1.1 var(--font-display);
}
header button {
  padding: 8px;
  min-width: 38px;
}
img {
  display: block;
  width: 100%;
  max-height: max(200px, 100dvh - 256px);
  object-fit: contain;
  aspect-ratio: 4/5;
  border-radius: 12px;
}
.actions {
  flex-wrap: wrap;
  justify-content: center;
}
.actions > * {
  flex: 1;
  font-size: 14px;
  min-height: 40px;
  padding-inline: 9px;
  white-space: nowrap;
}
label {
  justify-content: center;
  font-size: 13px;
  color: var(--ink-2);
  cursor: pointer;
}
input[type='checkbox'] {
  width: 17px;
  height: 17px;
  accent-color: var(--ok);
  flex: none;
}
</style>
