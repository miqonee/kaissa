<script setup lang="ts">
import { computed, ref, onBeforeUnmount, watch } from 'vue';
import type { Piece } from './catalog';
import type { CardFormat, ProfileCard } from './poster';
import AppIcon from '../components/AppIcon.vue';
import { useI18n } from '../stores/i18n';
import { BASE_CANONICAL_DOMAIN } from '../composables/useSeo';

const props = defineProps<{ piece?: Piece; player?: string; profile?: ProfileCard }>();
const i18n = useI18n();
const en = computed(() => i18n.locale === 'en');
const label = computed(() => {
  if (props.profile) return en.value ? 'Share profile' : 'Поделиться профилем';
  if (props.piece) return en.value ? 'Share piece' : 'Поделиться фигуркой';
  return en.value ? 'Share puzzle' : 'Поделиться задачей';
});
const description = computed(() => {
  if (props.profile) return label.value + ' · ' + props.profile.username;
  return props.piece?.name || (en.value ? 'Mate in one' : 'Мат в один ход');
});
const formats = ['4:5', '1:1', '9:16'] as const;
const format = ref<CardFormat>('4:5');
const formatLabels = computed(() =>
  en.value ? ['Post', 'Square', 'Story'] : ['Пост', 'Квадрат', 'История'],
);
const dialog = ref<HTMLDialogElement | null>(null);
const preview = ref('');
const file = ref<File>();
const copied = ref(false);
const failed = ref(false);
const fallback = ref(false);
const name = ref(false);

const url = computed(() => {
  let path = '/rules/bughouse#pocket-mate';
  if (props.profile) path = '/players/' + encodeURIComponent(props.profile.username);
  else if (props.piece) {
    path =
      name.value && props.player
        ? '/players/' + encodeURIComponent(props.player) + '?piece=' + props.piece.id
        : '/achievements#piece-' + props.piece.id + '-' + props.piece.grade;
  }
  return BASE_CANONICAL_DOMAIN + i18n.localizedDestination(path);
});

// Test the exact native payload. Some mobile browsers accept a link but reject files.
const native = computed<ShareData | null>(() => {
  if (typeof navigator.share !== 'function') return null;
  const link = { url: url.value, title: description.value + ' · DuoChess' };
  try {
    if (file.value) {
      const both = { ...link, files: [file.value] };
      if (navigator.canShare?.(both)) return both;
    }
    return !navigator.canShare || navigator.canShare(link) ? link : null;
  } catch {
    return null;
  }
});

let version = 0;
function clear() {
  version++;
  if (preview.value) URL.revokeObjectURL(preview.value);
  preview.value = '';
  file.value = undefined;
  copied.value = failed.value = fallback.value = false;
}
async function paint() {
  clear();
  const token = version;
  try {
    const { renderPoster } = await import('./poster');
    if (token !== version) return;
    const result = await renderPoster(
      en.value,
      format.value,
      props.profile ??
        (props.piece ? { piece: props.piece, player: name.value ? props.player : undefined } : undefined),
    );
    if (version !== token) return;
    file.value = result;
    preview.value = URL.createObjectURL(result);
  } catch {
    if (version === token) failed.value = true;
  }
}
watch(
  [format, name, en, () => props.piece, () => props.profile, () => props.player],
  () => {
    if (dialog.value?.open) void paint();
  },
  { flush: 'sync' },
);
function open() {
  name.value = false;
  format.value = '4:5';
  dialog.value?.showModal();
  void paint();
}
async function copy() {
  const token = version;
  try {
    await navigator.clipboard.writeText(url.value);
    if (token === version) copied.value = true;
  } catch {
    if (token === version) fallback.value = true;
  }
}
async function share() {
  if (!native.value) return;
  const token = version;
  try {
    await navigator.share(native.value);
  } catch (e) {
    if (token === version && (e as Error).name !== 'AbortError') fallback.value = true;
  }
}
onBeforeUnmount(() => {
  dialog.value?.close();
  clear();
});
</script>

<template>
  <button
    type="button"
    class="ghost"
    :class="profile ? 'profile-share' : 'share'"
    aria-haspopup="dialog"
    :aria-label="label"
    :title="label"
    @click="open"
  >
    <AppIcon name="share" :size="profile ? 18 : 15" />
    <span v-if="profile" :class="{ compact: profile.username.length > 12 }">{{
      en ? 'Share' : 'Поделиться'
    }}</span>
    <template v-else>{{ label }}</template>
  </button>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="poster ym-disable-clickmap"
      :aria-label="label"
      @click.self="dialog?.close()"
      @close="clear"
    >
      <article>
        <header>
          <h2>{{ label }}</h2>
          <button class="ghost" :aria-label="en ? 'Close' : 'Закрыть'" @click="dialog?.close()">
            <AppIcon name="close" />
          </button>
        </header>
        <div class="paper" :style="{ aspectRatio: format.replace(':', '/') }">
          <img v-if="preview" :src="preview" :alt="description" />
          <button v-else-if="failed" @click="paint">{{ en ? 'Try again' : 'Повторить' }}</button>
          <p v-else role="status">{{ en ? 'Preparing image…' : 'Готовим карточку…' }}</p>
        </div>
        <div
          class="formats"
          v-if="profile || piece"
          role="group"
          :aria-label="en ? 'Card format' : 'Формат карточки'"
        >
          <button
            v-for="(size, i) in formats"
            :key="size"
            type="button"
            :aria-pressed="format === size"
            @click="format = size"
          >
            {{ formatLabels[i] }} <small>{{ size }}</small>
          </button>
        </div>
        <label v-if="piece && player">
          <input type="checkbox" v-model="name" />{{
            en ? 'Include my name and profile link' : 'Добавить ник и ссылку на профиль'
          }}
        </label>
        <div class="actions">
          <button v-if="native && (file || failed)" class="primary send" @click="share">
            <AppIcon name="share" />{{
              native.files
                ? en
                  ? 'Share card'
                  : 'Отправить карточку'
                : en
                  ? 'Share link'
                  : 'Отправить ссылку'
            }}
          </button>
          <button :class="native ? 'ghost' : 'primary'" @click="copy" aria-live="polite">
            <AppIcon :name="copied ? 'check' : 'copy'" />
            {{ copied ? (en ? 'Copied' : 'Скопировано') : en ? 'Copy link' : 'Копировать ссылку' }}
          </button>
          <a v-if="preview" class="button ghost" :href="preview" :download="file?.name">
            <AppIcon name="download" />{{ en ? 'Save PNG' : 'Скачать PNG' }}
          </a>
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
  min-height: 36px;
  text-align: center;
  white-space: normal;
  font-size: 14px;
}
.profile-share {
  font-size: 14px;
  min-height: 42px;
  min-width: 40px;
  gap: 7px;
  padding: 0 9px;
  color: var(--ink);
  white-space: nowrap;
}
.profile-share .compact {
  display: none;
}
@container (max-width: 321px) {
  .profile-share span {
    display: none;
  }
}
@container (max-width: 378px) {
  .profile-share:has(+ .profile-feedback) span {
    display: none;
  }
}
.poster {
  max-width: calc(100vw - 20px);
  width: 418px;
  height: fit-content;
  max-height: calc(100dvh - 20px);
  padding: 0;
  border: 1px solid var(--line);
  border-radius: var(--r-l);
  margin: auto;
  color: var(--ink);
  background: var(--surface);
  overscroll-behavior: contain;
  overflow-y: auto;
}
.poster::backdrop {
  background: #101612c2;
  backdrop-filter: blur(6px);
}
article {
  padding: 10px clamp(12px, 4vw, 18px) 16px;
  display: grid;
  gap: 12px;
  min-width: 0;
  grid-template-columns: minmax(0, 1fr);
}
header,
label {
  display: flex;
  align-items: center;
  gap: 8px;
  justify-content: space-between;
}
header h2 {
  margin: 0;
  font: 700 clamp(20px, 5.9vw, 24px) / 1.1 var(--font-display);
  letter-spacing: -0.025em;
}
header button {
  padding: 8px;
  min-width: 38px;
}
.paper {
  display: grid;
  place-items: center;
  width: 100%;
  min-width: 0;
  max-height: max(172px, 100dvh - 245px);
  justify-self: center;
  overflow: hidden;
  color: var(--ink-2);
}
article:has(.send) .paper {
  max-height: max(172px, 100dvh - 300px);
}
.paper img {
  display: block;
  width: auto;
  height: 100%;
  max-width: 100%;
  min-height: 0;
  object-fit: contain;
  border-radius: 10px;
}
.actions,
.formats {
  display: grid;
  grid-template-columns: 1.15fr 1fr;
  align-items: stretch;
  gap: 6px;
}
.actions > * {
  font-size: 14px;
  min-height: 42px;
  padding: 6px;
  white-space: normal;
  line-height: 1.15;
  text-align: center;
}
.send {
  grid-column: 1/-1;
}
.formats {
  grid-template-columns: repeat(3, minmax(0, 1fr));
  padding: 3px;
  background: var(--surface-inset);
  border-radius: var(--r-m);
  gap: 2px;
}
.formats button {
  flex-wrap: wrap;
  gap: 2px 6px;
  font-size: 13px;
  line-height: 1.1;
  background: transparent;
  border: 1px solid transparent;
  color: var(--ink-2);
  padding: 5px 2px;
  min-height: 39px;
  white-space: normal;
}
.formats small {
  font: 500 11px/1.2 var(--font-mono);
  color: var(--ink-2);
}
.formats button[aria-pressed='true'] {
  background: var(--surface);
  border-color: var(--line);
  color: var(--ink);
  box-shadow: 0 1px 3px #0001;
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
@media (max-width: 389px) {
  .actions > * {
    font-size: 13px;
    gap: 4px;
  }
  .formats button {
    flex-direction: column;
  }
  article {
    gap: 8px;
  }
}
@media (min-width: 600px) and (max-height: 550px) {
  .poster {
    width: 660px;
  }
  article {
    grid-template-columns: minmax(0, 1fr) minmax(285px, 1.3fr);
    align-content: center;
    gap: 8px 18px;
  }
  article > * {
    grid-column: 2;
  }
  article .paper,
  article:has(.send) .paper {
    grid-column: 1;
    grid-row: 1/6;
    align-self: center;
    max-height: calc(100dvh - 58px);
  }
}
</style>
