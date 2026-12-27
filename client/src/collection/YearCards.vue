<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import type { ClubReview, ReviewDeck, YearReview } from 'shared';
import AppIcon from '../components/AppIcon.vue';
import { useAuthStore } from '../stores/auth';
import { useI18n } from '../stores/i18n';
import { accountApi } from '../api/rest';
import { useCollection } from './store';
import { renderCard } from './yearArt';
import { yearCards, clubCards } from './yearDeck';
import { trackUsage } from './usage';

const auth = useAuthStore(),
  collection = useCollection(),
  i18n = useI18n();
const english = computed(() => i18n.locale === 'en');
const t = (ru: string, en: string) => (english.value ? en : ru);
const dialog = ref<HTMLDialogElement>(),
  mount = ref<HTMLDivElement>();
const year = collection.clubYear!;
const playerId = auth.user?.id;
const hasPersonal = computed(() => !!collection.mine?.season);
const club = ref(!hasPersonal.value);
const personalPage = ref(collection.mine?.season?.step ?? 0);
const clubPage = ref(0),
  character = ref(0);
const personal = shallowRef<YearReview>(),
  common = shallowRef<ClubReview>();
const failed = ref(false),
  file = shallowRef<File>(),
  copied = ref(false);
let version = 0,
  request = 0;
const cards = computed(() =>
  club.value
    ? common.value
      ? clubCards(common.value, english.value)
      : []
    : personal.value
      ? yearCards(personal.value, english.value, character.value, auth.user?.username ?? '')
      : [],
);
const page = computed(() => (club.value ? clubPage.value : personalPage.value));
const card = computed(() => cards.value[page.value]);
const last = computed(() => page.value === cards.value.length - 1);
const canShare = computed(() => !!file.value && navigator.canShare?.({ files: [file.value] }));
const canCopy = !!navigator.clipboard?.write && typeof ClipboardItem !== 'undefined';
const shareLabel = computed(() =>
  canShare.value ? t('Поделиться', 'Share') : copied.value ? t('Скопировано', 'Copied') : t('Скопировать', 'Copy'),
);

const shown = new Set<ReviewDeck>();
function review() {
  const deck: ReviewDeck = club.value ? 'club' : 'personal';
  return { year, deck, multiple: cards.value.length > 1 };
}
function recordVisibleCard() {
  if (!playerId || playerId !== auth.user?.id || !dialog.value?.open || document.hidden || !file.value) return;
  const info = review();
  if (last.value && info.multiple) {
    // This also records the opening when resuming directly on the last card.
    void trackUsage(playerId, { ...info, event: 'year_last' });
  } else if (!shown.has(info.deck)) {
    void trackUsage(playerId, { ...info, event: 'year_open' });
  }
  shown.add(info.deck);
}

function completePersonal() {
  if (!club.value && last.value && file.value) void collection.saveYear(0, true);
}
function exit() {
  completePersonal();
  dialog.value?.close();
  collection.yearOpen = false;
}
function changeDeck(showClub: boolean) {
  if (club.value === showClub) return;
  completePersonal();
  club.value = showClub;
  void load();
}
function go(index: number) {
  if (index < 0 || index >= cards.value.length || !file.value) return;
  if (club.value) clubPage.value = index;
  else personalPage.value = index;
}
function advance() {
  if (!last.value || !club.value) next();
}
function next() {
  if (!file.value) return;
  if (!last.value) go(page.value + 1);
  else if (!club.value) changeDeck(true);
  else exit();
}
let startX = 0,
  startY = 0;
function begin(e: TouchEvent) {
  startX = e.touches[0].clientX;
  startY = e.touches[0].clientY;
}
function swipe(e: TouchEvent) {
  const touch = e.changedTouches[0];
  const dx = touch.clientX - startX,
    dy = touch.clientY - startY;
  if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy) * 1.5) {
    if (dx < 0) advance();
    else go(page.value - 1);
  }
}

async function load() {
  const id = auth.user?.id,
    token = ++request;
  if (!id) return;
  failed.value = false;
  if (card.value) return;
  try {
    if (club.value) {
      const data = await accountApi(id).get<ClubReview>('/api/collection/club');
      if (token !== request || auth.user?.id !== id) return;
      if (data.year !== year) throw Error();
      common.value = data;
    } else {
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
      const data = await accountApi(id).get<YearReview>('/api/collection/year?zone=' + encodeURIComponent(zone));
      if (token !== request || auth.user?.id !== id) return;
      if (data.year !== year) throw Error();
      personal.value = data;
      personalPage.value = Math.min(personalPage.value, cards.value.length - 1);
    }
  } catch {
    if (token === request) failed.value = true;
  }
}
async function paint() {
  const token = ++version,
    current = card.value;
  file.value = undefined;
  copied.value = failed.value = false;
  mount.value?.replaceChildren();
  if (!current || !auth.user) return;
  try {
    const owner = club.value
      ? t('ВЕСЬ КЛУБ', 'THE CLUB')
      : current.art === 'summary'
        ? t('МОЙ ГОД', 'MY YEAR')
        : auth.user.username;
    const canvas = await renderCard(current, year, owner, page.value, cards.value.length, english.value);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (token !== version || !mount.value) return;
    if (!blob) throw Error();
    mount.value.replaceChildren(canvas);
    file.value = new File([blob], `DuoChess-${year}-${current.art}.png`, { type: blob.type });
    recordVisibleCard();
    // A club visit or a failed render should never move the personal bookmark.
    if (!club.value && collection.mine?.season?.step !== page.value) void collection.saveYear(page.value);
  } catch {
    if (token === version) failed.value = true;
  }
}
watch(card, paint);
function save() {
  if (!file.value) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file.value);
  a.download = file.value.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
async function share() {
  if (!file.value) return;
  try {
    if (canShare.value) {
      const info = review();
      await navigator.share({ files: [file.value] });
      if (playerId && playerId === auth.user?.id) void trackUsage(playerId, { ...info, event: 'year_share' });
    } else if (canCopy) {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': file.value })]);
      copied.value = true;
    }
  } catch (error) {
    if ((error as Error).name !== 'AbortError') save();
  }
}
onMounted(() => {
  dialog.value?.showModal();
  document.addEventListener('visibilitychange', recordVisibleCard);
  void load();
});
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', recordVisibleCard);
  version++;
  request++;
  dialog.value?.close();
});
</script>

<template>
  <dialog
    ref="dialog"
    class="year-cards ym-disable-clickmap"
    :aria-label="t('Итоги года', 'Year in review')"
    @cancel.prevent="exit"
    @click.self="exit"
    @keydown.left.prevent="go(page - 1)"
    @keydown.right.prevent="advance()"
  >
    <article>
      <button class="dismiss" :aria-label="t('Закрыть', 'Close')" @click="exit">
        <AppIcon name="close" :size="21" />
      </button>
      <div class="visual" @touchstart.passive="begin" @touchend.passive="swipe">
        <div ref="mount" class="art" role="img" :aria-label="card?.alt" :aria-busy="!file && !failed"></div>
        <div v-if="failed" class="message" role="alert">
          {{ t('Не удалось открыть карточку', 'Could not load card') }}
          <button @click="card ? paint() : load()">{{ t('Повторить', 'Try again') }}</button>
        </div>
        <div v-else-if="!file" class="message" role="status">{{ t('Загрузка…', 'Loading…') }}</div>
      </div>
      <div class="details">
        <header>
          <div
            class="tabs"
            v-if="hasPersonal"
            role="group"
            :aria-label="t('Раздел итогов', 'Year in review sections')"
          >
            <button :aria-pressed="!club" @click="changeDeck(false)">{{ t('Мои итоги', 'My year') }}</button>
            <button class="club-tab" :aria-pressed="club" @click="changeDeck(true)">
              {{ t('Итоги клуба', 'Club year') }}
            </button>
          </div>
          <strong v-else>{{ t('Итоги клуба', 'Club year') }} · {{ year }}</strong>
          <span v-if="cards.length">{{ page + 1 }} / {{ cards.length }}</span>
        </header>
        <nav :aria-label="t('Карточки', 'Cards')">
          <button
            v-for="(slide, i) in cards"
            :key="slide.art"
            :aria-label="i + 1 + '. ' + slide.title"
            :class="{ past: i < page }"
            :aria-current="i === page ? 'step' : undefined"
            @click="go(i)"
          ></button>
        </nav>
        <div class="story" aria-live="polite">
          <h2>{{ card?.title }}</h2>
          <p>{{ card?.copy }}</p>
        </div>
        <footer>
          <button :disabled="!page || !file" :aria-label="t('Назад', 'Back')" @click="go(page - 1)">
            <AppIcon name="arrow-left" :size="19" />
          </button>
          <button class="primary" :disabled="!file" @click="next">
            {{ !last ? t('Дальше', 'Next') : club ? t('Готово', 'Done') : t('Итоги клуба', 'Club year') }}
            <AppIcon v-if="!last || !club" name="arrow-right" :size="18" />
          </button>
          <button
            class="download"
            :disabled="!file"
            :title="t('Скачать PNG', 'Save PNG')"
            :aria-label="t('Скачать PNG', 'Save PNG')"
            @click="save"
          >
            <AppIcon name="download" :size="18" />
          </button>
          <button
            v-if="canShare || canCopy"
            :disabled="!file"
            class="share"
            :title="shareLabel"
            :aria-label="shareLabel"
            @click="share"
          >
            <svg
              v-if="canShare"
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M12 15V3m-5 5 5-5 5 5M5 11H3v10h18V11h-2" />
            </svg>
            <AppIcon v-else :name="copied ? 'check' : 'copy'" :size="18" />
            <span>{{ shareLabel }}</span>
          </button>
        </footer>
        <div class="options">
          <button
            v-if="!club && card?.art.startsWith('style-') && personal && personal.titles.length > 1"
            class="another"
            @click="character = (character + 1) % personal.titles.length"
          >
            {{ t('Другой характер', 'Another style') }} · {{ character + 1 }}/{{ personal.titles.length }}
          </button>
          <span v-else-if="club && card?.art === 'club'">{{
            t('Завершённые партии с записью ходов', 'Finished games with recorded moves')
          }}</span>
          <span v-else-if="!club && personal?.recordedGames === 0">{{
            t('По сохранённым результатам', 'From saved results')
          }}</span>
          <span v-else-if="!club && personal && personal.recordedGames < personal.games"
            >{{ t('Партий с ходами', 'Games with moves') }} · {{ personal.recordedGames }} {{ t('из', 'of') }}
            {{ personal.games }}</span
          >
          <span v-else>{{ t('Доступно по 10 января', 'Available through January 10') }}</span>
        </div>
      </div>
    </article>
  </dialog>
</template>
<style scoped>
:global(html:has(.year-cards[open])) {
  overflow: hidden;
}
.year-cards {
  --card: min(430px, calc((100dvh - 80px) * 0.5625), 42vw);
  --paper: #fff6e2;
  --gold: #f3cf86;
  color: var(--paper);
  color-scheme: dark;
  background: none;
  border: none;
  margin: auto;
  padding: 0;
  width: fit-content;
  max-width: 100%;
  max-height: 100dvh;
  overflow: visible;
  font:
    500 15px/1.35 YearSans,
    var(--font-ui);
}
.year-cards::backdrop {
  background: radial-gradient(ellipse at 38% 36%, #214d3df9, #071914fc 78%);
  backdrop-filter: blur(19px);
}
article {
  display: flex;
  align-items: center;
  gap: clamp(28px, 6vw, 96px);
  padding: 16px;
}
.visual {
  isolation: isolate;
  border-radius: calc(var(--card) * 0.05);
  background: #173e30;
  position: relative;
  width: var(--card);
  aspect-ratio: 9/16;
  overflow: hidden;
  touch-action: pan-y pinch-zoom;
  user-select: none;
  box-shadow: 0 24px 70px #0005;
}
.art,
.art :deep(canvas) {
  width: 100%;
  height: 100%;
  display: block;
}
.art {
  position: absolute;
  inset: 0;
}
.message {
  position: absolute;
  inset: 0;
  display: grid;
  place-content: center;
  text-align: center;
  gap: 16px;
  padding: 24px;
}
.details {
  width: min(390px, 41vw);
  min-width: 0;
}
.year-cards button {
  min-width: 0;
  min-height: 0;
  padding: 0;
  background: none;
  color: inherit;
  border: 0;
  border-radius: 10px;
  font: inherit;
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  cursor: pointer;
}
.year-cards button:focus-visible {
  outline: 2px solid var(--gold);
  outline-offset: 3px;
}
.year-cards button:disabled {
  opacity: 0.36;
  cursor: default;
}
.year-cards .dismiss {
  position: fixed;
  right: max(22px, env(safe-area-inset-right));
  top: max(22px, env(safe-area-inset-top));
  z-index: 2;
  border-radius: 50%;
  width: 44px;
  height: 44px;
  border: 1px solid #fff3cc47;
  background: #142f26aa;
}
header,
nav,
footer,
.tabs,
.options {
  display: flex;
  align-items: center;
  gap: 10px;
}
header {
  justify-content: space-between;
}
header > span {
  font:
    500 14px YearMono,
    var(--font-mono);
  color: #ccddce;
}
header > strong {
  font-size: 18px;
}
.tabs {
  gap: 4px;
  padding: 4px;
  background: #06191691;
  border: 1px solid #fff4d421;
  border-radius: 13px;
}
.tabs button {
  height: 36px;
  padding: 0 15px;
  color: #c5dacf;
}
.tabs button[aria-pressed='true'] {
  background: #305947;
  color: #fff4d8;
  box-shadow: 0 1px 5px #081c1877;
}
.tabs button:hover {
  color: white;
}
nav {
  gap: 6px;
  margin: 9px 0;
}
nav button {
  height: 27px;
  flex: 1;
}
nav button::before {
  content: '';
  height: 3px;
  width: 100%;
  background: #ffffff32;
  border-radius: 3px;
}
nav button.past:before {
  background: #e8c178;
}
nav button[aria-current]:before,
nav button:hover:before {
  background: var(--paper);
}
.story {
  min-height: 236px;
  padding: 20px 0 28px;
}
.story h2 {
  color: inherit;
  font:
    700 clamp(33px, 3.8vw, 48px) / 1.07 YearDisplay,
    var(--font-display);
  letter-spacing: -0.03em;
  text-wrap: balance;
  overflow-wrap: anywhere;
}
.story p {
  font-size: 18px;
  line-height: 1.45;
  color: #d5e5d7;
  margin: 15px 0 0;
  text-wrap: pretty;
}
.year-cards footer button,
.year-cards .message button {
  flex: none;
  height: 49px;
  min-width: 49px;
  border: 1px solid #fff1d34a;
  border-radius: 13px;
}
.year-cards .message button {
  padding-inline: 18px;
}
.year-cards footer .primary {
  flex: 1;
  background: var(--gold);
  color: #102b22;
  font-weight: 600;
  box-shadow: none;
  padding-inline: 8px;
  border-color: transparent;
}
.year-cards footer .primary:hover {
  background: #ffe5a7;
}
footer .share {
  padding-inline: 13px;
}
footer button:not(.primary, :disabled):hover,
.dismiss:hover,
.message button:hover {
  background: #ffffff16;
}
.options {
  margin-top: 15px;
  min-height: 35px;
  font-size: 13px;
  color: #b5ccbd;
}
.options .another {
  min-height: 35px;
  text-decoration: underline;
  text-underline-offset: 5px;
  text-decoration-color: #f5e1b466;
  font-size: 15px;
  color: var(--gold);
}
@media (max-width: 990px) {
  .year-cards footer .share {
    padding-inline: 0;
  }
  .share span {
    display: none;
  }
  .story {
    min-height: 205px;
  }
  .story p {
    font-size: 16px;
  }
  .tabs button {
    padding-inline: 10px;
  }
  .year-cards .dismiss {
    right: 12px;
    top: 12px;
  }
}
@media (max-width: 700px) and (orientation: portrait), (max-aspect-ratio: 4/5) {
  .year-cards {
    --card: min(
      445px,
      calc(100vw - 28px),
      calc((100dvh - 184px - env(safe-area-inset-top) - env(safe-area-inset-bottom)) * 0.5625)
    );
  }
  article {
    display: grid;
    justify-items: center;
    gap: 0;
    position: relative;
    padding: 0;
    width: min(460px, calc(100vw - 28px));
  }
  .details {
    display: contents;
  }
  .year-cards .dismiss {
    position: absolute;
    top: 3px;
    right: 0;
    width: 38px;
    height: 38px;
  }
  header {
    order: -2;
    font-size: 14px;
    width: 100%;
    min-height: 44px;
    padding-right: 52px;
  }
  header > span {
    font-size: 12px;
  }
  nav {
    order: -1;
    width: 100%;
    margin: 1px 0 4px;
  }
  nav button {
    height: 24px;
  }
  .story {
    position: absolute;
    clip-path: inset(100%);
    width: 1px;
    height: 1px;
    min-height: 0;
    overflow: hidden;
    padding: 0;
  }
  footer {
    width: 100%;
    margin-top: 13px;
    gap: 8px;
  }
  .year-cards footer button,
  .year-cards footer .share {
    min-width: 45px;
    height: 46px;
    padding: 0;
  }
  .year-cards footer .primary {
    padding: 0 5px;
  }
  .options {
    margin: 5px 0 0;
    font-size: 12px;
    min-height: 32px;
    text-align: center;
  }
}
@media (max-width: 360px) {
  .tabs button {
    padding: 0 7px;
    font-size: 13px;
  }
  .year-cards .primary {
    font-size: 13px;
    gap: 4px;
  }
  header {
    padding-right: 44px;
  }
}
@media (max-height: 610px) and (orientation: landscape) {
  .year-cards {
    --card: min(40vw, calc((100dvh - 32px) * 0.5625));
  }
  article {
    gap: 24px;
    padding: 8px;
  }
  .details {
    width: clamp(280px, 44vw, 390px);
  }
  .year-cards .dismiss {
    width: 32px;
    height: 32px;
    top: 7px;
    right: 8px;
  }
  header,
  .tabs {
    font-size: 13px;
  }
  .tabs button {
    height: 31px;
  }
  .story {
    min-height: 0;
    padding: 5px 0 20px;
  }
  .story h2 {
    font-size: 29px;
  }
  .story p {
    font-size: 14px;
    margin-top: 8px;
  }
  .options,
  nav {
    margin: 4px 0;
  }
  footer {
    gap: 6px;
  }
  .year-cards footer button {
    height: 41px;
    min-width: 41px;
  }
  .year-cards footer .primary {
    font-size: 14px;
  }
}
@media (max-height: 400px) and (orientation: landscape) {
  .story p {
    display: none;
  }
  .story h2 {
    font-size: 25px;
  }
  .details {
    max-width: 54vw;
  }
}
@media (prefers-reduced-motion: no-preference) {
  .art :deep(canvas) {
    animation: deal 0.22s ease-out;
  }
  @keyframes deal {
    from {
      opacity: 0.45;
      transform: translateY(4px);
    }
    to {
      opacity: 1;
      transform: none;
    }
  }
}
</style>
