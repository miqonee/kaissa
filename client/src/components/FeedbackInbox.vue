<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, toRef, useId, watch, watchPostEffect } from 'vue';
import { FEEDBACK_KINDS, FEEDBACK_TEXT_LIMIT, type FeedbackDetail, type FeedbackKind, type FeedbackList } from 'shared';
import { accountApi, ApiError } from '../api/rest';
import { trackFeedback } from '../utils/feedbackUsage';
import { useAuthStore } from '../stores/auth';
import { useI18n } from '../stores/i18n';
import { feedbackDrafts, useFeedbackDraftStore, type FeedbackTarget } from '../stores/feedbackDrafts';
import AppIcon from './AppIcon.vue';

const props = withDefaults(defineProps<{
  playerId: number; admin?: boolean; refresh?: number; compact?: boolean; startAt?: FeedbackTarget;
  active?: boolean;
}>(), { active: true });
const api = accountApi(props.playerId);
const auth = useAuthStore();
const suspended = ref(typeof document !== 'undefined' && document.hidden);
const sessionError = ref(false);
const history = ref<HTMLElement>();
const i18n = useI18n();
const txt = (ru: string, en: string) => i18n.locale === 'en' ? en : ru;
const label = (kind: FeedbackKind) => ({
  feedback: txt('Отзыв', 'Feedback'), idea: txt('Предложение', 'Suggestion'), bug: txt('Ошибка', 'Bug'),
})[kind];
const date = (value: string) => new Date(value).toLocaleString(i18n.locale === 'en' ? 'en-GB' : 'ru-RU', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
});
const base = props.admin ? '/api/admin/feedback' : '/api/feedback';
const uid = useId();
const title = ref<HTMLElement>();
const writeButton = ref<HTMLButtonElement>();
const field = ref<HTMLTextAreaElement>();
const list = ref<FeedbackList>({ threads: [], next: null });
const waiting = ref(!!props.admin);
const selected = ref<FeedbackTarget | null>(null);
const detail = ref<FeedbackDetail>();
const creating = computed(() => selected.value === 'new');
const draftState = props.admin ? feedbackDrafts() : useFeedbackDraftStore().current;
const drafts = draftState.items;
const kind = toRef(draftState, 'kind');
const topicCopy = computed(() => ({
  feedback: {
    title: label('feedback'),
    hint: txt('Что понравилось или чего не хватило?', 'What worked well or felt missing?'),
  },
  idea: {
    title: txt('Идея', 'Idea'),
    hint: txt('Что добавить или сделать удобнее?', 'What could we add or make easier?'),
  },
  bug: {
    title: label('bug'),
    hint: txt('Где и что пошло не так?', 'Where did it happen, and what went wrong?'),
  },
}));
const draft = computed({
  get: () => selected.value === null ? '' : drafts.get(selected.value) ?? '',
  set(value: string) {
    if (selected.value === null) return;
    drafts.delete(selected.value);
    if (value) drafts.set(selected.value, value);
  },
});
const loading = ref(false);
const sending = toRef(draftState, 'sending');
const busy = computed(() => loading.value || sending.value);
const invalid = ref(false);
const error = ref('');
const status = ref('');
let disposed = false;
const heading = computed(() => {
  if (detail.value) return [label(detail.value.thread.kind), detail.value.thread.owner?.username].filter(Boolean).join(' · ');
  return props.admin ? txt('Обращения игроков', 'Player feedback') : txt('Мои обращения', 'My conversations');
});

function message(error: unknown) {
  const code = error instanceof ApiError ? error.status : 0;
  if (code === 401 || code === 403) return txt('Проверьте, что вы вошли в свой аккаунт.', 'Check that you are signed in.');
  if (code === 404) return txt('Обращение недоступно.', 'This conversation is unavailable.');
  if (code === 409) return txt('Есть новые сообщения. Обновите переписку перед отправкой. Черновик сохранится.',
    'There are new messages. Refresh the conversation before sending. Your draft will be kept.');
  if (code === 429) return txt('Слишком много сообщений. Повторите через минуту.', 'Too many messages. Try again in a minute.');
  return txt('Не удалось выполнить запрос. Попробуйте ещё раз.', 'Request failed. Please try again.');
}

function fail(e: unknown) {
  if (e instanceof ApiError && [401, 403, 404].includes(e.status)) {
    if (e.status === 404 && typeof selected.value === 'number') drafts.delete(selected.value);
    else drafts.clear();
    changeView(null);
    list.value = { threads: [], next: null };
  }
  error.value = message(e);
}

function changeView(id: typeof selected.value) {
  selected.value = id;
  detail.value = undefined;
  invalid.value = false;
  error.value = status.value = '';
}

async function loadList(more = false) {
  const params = new URLSearchParams();
  if (waiting.value) params.set('waiting', '1');
  if (more && list.value.next) params.set('before', list.value.next);
  const page = await api.get<FeedbackList>(base + (params.size ? '?' + params : ''));
  if (more) page.threads.unshift(...list.value.threads);
  list.value = page;
  if (!props.admin && !page.threads.length) changeView('new');
}

async function loadThread(id: number, older = false) {
  const before = older && detail.value?.before;
  const path = base + '/' + id;
  const data = await api.get<FeedbackDetail>(path + (before ? '?before=' + before : ''));
  if (before && detail.value) {
    // Keep the original revision: loading history does not show newer posts.
    detail.value.messages.unshift(...data.messages);
    detail.value.before = data.before;
    return;
  }
  detail.value = data;
}

// Count the mounted new-message form, never an inbox, reply or loading shell.
watchPostEffect(() => {
  if (!props.admin && props.active && creating.value && !suspended.value && field.value?.isConnected) {
    void trackFeedback(props.playerId, props.compact ? 'home' : 'direct');
  }
});

// Loading history or opening a background tab must not acknowledge an unseen reply.
watchPostEffect(onCleanup => {
  const thread = detail.value?.thread;
  if (props.admin || !props.active || !thread?.unread || suspended.value) return;
  const latest = history.value?.lastElementChild;
  if (!latest || typeof IntersectionObserver === 'undefined') return;
  const observer = new IntersectionObserver(entries => {
    if (!props.active || !entries.some(entry => entry.isIntersecting) || document.hidden || suspended.value) return;
    if (!latest.isConnected || detail.value?.thread !== thread) return;
    observer.disconnect();
    void api.post(base + '/' + thread.id + '/read', { revision: thread.revision })
      .then(() => {
        thread.unread = false;
        draftState.event = { type: 'read', id: thread.id };
      })
      .catch(() => { /* Keep the notice if a newer reply arrived or the network failed. */ });
  });
  observer.observe(latest);
  onCleanup(() => observer.disconnect());
});

function focusTitle() {
  // A compact editor already has a visible title in the dialog header.
  // Focus its selected topic instead of the visually hidden form heading.
  if (props.compact && creating.value) field.value?.form?.querySelector<HTMLInputElement>('input:checked')?.focus();
  else title.value?.focus();
}

async function load(more = false, focus = false) {
  if (busy.value || creating.value) return;
  loading.value = true;
  error.value = '';
  try {
    if (typeof selected.value === 'number') await loadThread(selected.value, more);
    else await loadList(more);
  } catch (e) {
    fail(e);
  } finally { loading.value = false; }
  if (focus && !disposed && props.active) {
    await nextTick();
    const target = history.value?.lastElementChild as HTMLElement | undefined;
    if (target) target.focus();
    else focusTitle();
    target?.scrollIntoView?.({ block: 'nearest' });
  }
}

async function open(id: typeof selected.value) {
  if (busy.value) return;
  const returningToList = creating.value && id === null;
  changeView(id);
  if (id === 'new') { await nextTick(); focusTitle(); }
  else {
    await load(false, !returningToList);
    if (returningToList) {
      await nextTick();
      (writeButton.value ?? title.value)?.focus();
    }
  }
}

function filter(pending: boolean) {
  if (busy.value || waiting.value === pending) return;
  waiting.value = pending;
  list.value = { threads: [], next: null };
  void load();
}

async function send() {
  const target = selected.value;
  if (!target || busy.value) return;
  const original = draft.value;
  const text = original.trim();
  const chosenKind = kind.value;
  if (!text) {
    invalid.value = true;
    await nextTick();
    field.value?.focus();
    return;
  }
  sending.value = true;
  if (!props.admin && target === 'new') void trackFeedback(props.playerId, 'attempt');
  status.value = error.value = '';
  try {
    const result = target === 'new'
      ? await api.post<{ id: number }>(base, { kind: chosenKind, text })
      : await api.post<{ id: number }>(base + '/' + target + '/messages', { revision: detail.value!.thread.revision, text });
    if (drafts.get(target) === original && (target !== 'new' || kind.value === chosenKind)) {
      drafts.delete(target);
      if (target === 'new') kind.value = 'feedback';
    }
    if (!props.admin) draftState.event = { type: 'sent', id: result.id };
    if (disposed || !props.active) return;
    changeView(result.id);
    status.value = txt('Сообщение отправлено', 'Message sent');
  } catch (e) {
    fail(e);
    return;
  } finally { sending.value = false; }
  await load(false, true);
}

// Preserve drafts across app switches, but never show them to a different account.
function suspend() { suspended.value = true; }
async function resume() {
  if (document.hidden) return suspend();
  if (!suspended.value) return;
  sessionError.value = false;
  if (!await auth.check()) { sessionError.value = true; return; }
  // A changed identity replaces this keyed component. Never redirect a game
  // that the user may have opened while the session check was pending.
  if (document.hidden || !title.value?.isConnected || auth.user?.id !== props.playerId ||
      auth.user.isGuest || auth.user.isBot || (props.admin && !auth.user.isAdmin)) return;
  suspended.value = false;
}
onMounted(() => {
  document.addEventListener('visibilitychange', resume);
  window.addEventListener('pagehide', suspend);
  window.addEventListener('pageshow', resume);
  if (typeof props.startAt === 'number') void open(props.startAt);
  else void load().then(() => {
    if (!disposed && props.startAt === 'new' && !creating.value && !error.value) void open('new');
  });
});
onBeforeUnmount(() => {
  disposed = true;
  document.removeEventListener('visibilitychange', resume);
  window.removeEventListener('pagehide', suspend);
  window.removeEventListener('pageshow', resume);
});
watch(() => props.refresh, () => load());
</script>

<template>
  <slot v-if="!creating" name="page-heading" />
  <button v-if="sessionError" type="button" @click="resume">{{ txt('Повторить проверку сессии', 'Retry session check') }}</button>
  <section v-show="!suspended" class="feedback ym-disable-clickmap ym-hide-content" :class="{ 'compose-view': creating, 'feedback-compact': compact }"
    :aria-labelledby="creating ? undefined : uid + '-title'">
    <div v-if="!creating" class="toolbar">
      <button v-if="selected" type="button" class="ghost back" :disabled="busy"
        :aria-label="txt('К обращениям', 'Back to inbox')" @click="open(null)">
        <AppIcon name="arrow-left" /><span>{{ txt('К обращениям', 'Back to inbox') }}</span>
      </button>
      <component :is="compact ? 'h3' : 'h2'" ref="title" tabindex="-1" :id="uid + '-title'">{{ heading }}</component>
      <button v-if="!admin" type="button" class="ghost refresh" :disabled="busy"
        :aria-label="txt('Обновить', 'Refresh')" @click="load()">
        <AppIcon name="refresh" /><span>{{ txt('Обновить', 'Refresh') }}</span>
      </button>
      <button v-if="!admin && !selected && list.threads.length" ref="writeButton" type="button" class="primary" :disabled="busy" @click="open('new')">
        <AppIcon name="plus" />{{ txt('Написать', 'Write') }}
      </button>
      <div v-if="admin && !selected" class="filters" role="group" :aria-label="txt('Показать обращения', 'Show conversations')">
        <button type="button" :aria-pressed="waiting" :disabled="busy" @click="filter(true)">{{ txt('Ждут ответа', 'Awaiting reply') }}</button>
        <button type="button" :aria-pressed="!waiting" :disabled="busy" @click="filter(false)">{{ txt('Все', 'All') }}</button>
      </div>
    </div>
    <button v-else-if="list.threads.length" type="button" class="ghost compose-back" :disabled="busy" @click="open(null)">
      <AppIcon name="arrow-left" />{{ txt('К обращениям', 'Back to inbox') }}
    </button>
    <p class="confirmation" role="status">{{ status }}</p>

    <div v-if="!selected" class="listing">
      <ul v-if="list.threads.length" class="panel" role="list">
        <li v-for="thread in list.threads" :key="thread.id">
          <button type="button" class="thread" :disabled="busy" @click="open(thread.id)">
            <span class="meta">
              <strong v-if="thread.owner">{{ thread.owner.username }}</strong>
              <span>{{ label(thread.kind) }}</span>
              <time :datetime="thread.lastPostedAt">{{ date(thread.lastPostedAt) }}</time>
            </span>
            <span class="preview">{{ thread.preview }}</span>
            <span class="state" :class="{ highlighted: admin ? thread.waiting : thread.unread }">
              {{ thread.waiting ? txt('Ждёт ответа', 'Awaiting reply')
                : admin ? txt('Отвечено', 'Answered') : thread.unread ? txt('Новый ответ', 'New reply') : txt('Есть ответ', 'Replied') }}
            </span>
            <AppIcon name="chevron-right" />
          </button>
        </li>
      </ul>
      <p v-else-if="!loading && !error" class="muted">{{ waiting ? txt('Сейчас никто не ждёт ответа.', 'No one is waiting for a reply.') : txt('Обращений пока нет.', 'No conversations yet.') }}</p>
      <button v-if="list.next" type="button" :disabled="busy" @click="load(true)">{{ txt('Ещё обращения', 'More conversations') }}</button>
    </div>

    <div v-if="detail" class="history">
      <button v-if="detail.before" type="button" :disabled="busy" @click="load(true)">{{ txt('Более ранние сообщения', 'Earlier messages') }}</button>
      <ol ref="history" role="list">
        <li v-for="post in detail.messages" :key="post.seq" class="panel post" tabindex="-1" :class="{ team: post.fromAdmin }">
          <div class="meta">
            <strong>{{ post.fromAdmin ? txt('Команда DuoChess', 'DuoChess team') : detail.thread.owner?.username ?? txt('Вы', 'You') }}</strong>
            <time :datetime="post.createdAt">{{ date(post.createdAt) }}</time>
          </div>
          <p dir="auto">{{ post.text }}</p>
        </li>
      </ol>
    </div>

    <form v-if="creating || detail" class="composer" :class="creating ? 'composer-new' : 'panel'"
      :aria-labelledby="uid + '-title'" :aria-describedby="creating ? uid + '-privacy' : undefined" method="post"
      :action="creating ? base : base + '/' + selected + '/messages'" @submit.prevent="send">
      <header v-if="creating" class="compose-head">
        <div>
          <component :is="compact ? 'h3' : 'h1'" :class="{ 'sr-only': compact }" ref="title" tabindex="-1" :id="uid + '-title'">
            {{ txt('Написать команде', 'Contact the team') }}
          </component>
          <p :id="uid + '-privacy'" class="muted">
            {{ compact ? txt('Только для вас и команды DuoChess', 'Only you and the DuoChess team can see this')
              : txt('Переписка видна только вам и команде DuoChess.', 'Only you and the DuoChess team can see this.') }}
          </p>
        </div>
        <span v-if="!compact" class="postmark" aria-hidden="true">
          <svg width="52" height="26" viewBox="0 0 52 26" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
            <path d="M1 6 Q9 1 18 6 T35 6 T51 6 M1 13 Q9 8 18 13 T35 13 T51 13 M1 20 Q9 15 18 20 T35 20 T51 20" />
          </svg>
          <img src="/pieces/cburnett/wN.svg" width="48" height="54" alt="" />
        </span>
      </header>
      <fieldset v-if="creating" :disabled="sending">
        <legend class="sr-only">{{ txt('Тема', 'Topic') }}</legend>
        <div class="choices">
          <label v-for="value in FEEDBACK_KINDS" :key="value" class="choice" :for="uid + value">
            <input v-model="kind" type="radio" name="kind" :id="uid + value" :value="value" />
            <span>{{ topicCopy[value].title }}</span>
          </label>
        </div>
      </fieldset>
      <div :class="{ letter: creating && !compact }">
        <div v-if="creating && !compact" class="message-caption">
          <label :for="uid + '-message'">{{ txt('Сообщение', 'Message') }} <span aria-hidden="true">*</span></label>
          <span class="muted count" :id="uid + '-limit'">{{ draft.length }} / {{ FEEDBACK_TEXT_LIMIT }}</span>
        </div>
        <label v-else-if="compact" class="sr-only" :for="uid + '-message'">
          {{ creating ? txt('Сообщение', 'Message') : txt('Дополнить обращение', 'Add a message') }}
        </label>
        <label v-else :for="uid + '-message'">{{ admin ? txt('Ответ игроку', 'Reply to player') : txt('Дополнить обращение', 'Add a message') }}</label>
        <textarea ref="field" v-model="draft" :id="uid + '-message'" name="text" autocomplete="off" :rows="compact ? (creating ? 4 : 2) : (creating ? 5 : 3)"
          :readonly="sending" :maxlength="FEEDBACK_TEXT_LIMIT" required :aria-invalid="invalid"
          :aria-describedby="uid + (invalid ? '-invalid' : '-limit')"
          :placeholder="creating ? topicCopy[kind].hint : compact ? txt('Дополнить обращение…', 'Add a message…') : undefined"
          @invalid="invalid = true" @input="invalid = false" />
        <p v-if="invalid" :id="uid + '-invalid'" class="error-text">{{ txt('Введите текст сообщения.', 'Enter a message.') }}</p>
      </div>
      <p v-if="creating && error" role="alert" class="error-text compose-error">{{ error }}</p>
      <div class="actions" :class="{ 'compose-actions': creating }">
        <p v-if="creating && !compact" class="muted">
          <AppIcon name="message-square" />
          {{ txt('Ответ появится в этом диалоге.', 'Replies will appear here.') }}
        </p>
        <span v-else class="muted count" :id="uid + '-limit'">{{ draft.length }} / {{ FEEDBACK_TEXT_LIMIT }}</span>
        <button type="submit" class="primary" :disabled="busy">
          {{ sending ? txt('Отправка…', 'Sending…') : admin ? txt('Ответить', 'Reply') : txt('Отправить', 'Send') }}
          <AppIcon v-if="creating && !sending" name="arrow-right" />
        </button>
      </div>
    </form>
    <p v-if="loading" class="muted">{{ txt('Загрузка…', 'Loading…') }}</p>
    <div v-if="error && !creating" role="alert" class="error-text">
      {{ error }}
      <button v-if="!creating" type="button" :disabled="busy" @click="load(false, true)">{{ txt('Обновить переписку', 'Refresh conversations') }}</button>
    </div>
  </section>
</template>

<style scoped>
.feedback { min-inline-size: 0; }
.toolbar, .filters, .actions, .meta {
  display: flex; align-items: center; flex-wrap: wrap; gap: var(--gap-xs);
}
.toolbar, .history { margin-block-end: var(--gap-m); }
.toolbar :is(h2, h3) { margin-inline-end: auto; overflow-wrap: anywhere; scroll-margin-block-start: 9rem; }
.toolbar .ghost:first-child { padding-inline-start: 0; }
.toolbar .refresh { padding-inline: var(--gap-xs); }
.filters { padding: 3px; gap: 2px; border-radius: var(--r-m); background: var(--surface-inset); }
.filters button { border-color: transparent; background: transparent; }
.filters button[aria-pressed=true] { background: var(--surface); border-color: var(--line-2); }
.feedback button { min-block-size: var(--control-size); }
.feedback :is(button, input):focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }
.feedback textarea:focus-visible { outline: 2px solid var(--accent); outline-offset: -1px; box-shadow: none; }
.feedback .thread:focus-visible { outline-offset: -4px; }
ul, ol { list-style: none; margin: 0; padding: 0; }
.listing > button { margin-block-start: var(--gap-m); }
li + li .thread { border-top: 1px solid var(--line); }
.thread {
  display: grid; inline-size: 100%; grid-template-columns: minmax(0, 1fr) auto auto;
  gap: var(--gap-xs) var(--gap-m); padding: var(--panel-pad); text-align: start;
  border: none; border-radius: 0; background: transparent; white-space: normal;
}
.thread:hover { background: var(--surface-hover); }
.thread .meta, .preview { grid-column: 1; }
.meta { gap: 3px var(--gap-s); font-size: .8125rem; font-weight: 400; color: var(--ink-2); }
.meta strong { color: var(--ink); overflow-wrap: anywhere; }
.preview { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: .9375rem; }
.state { grid-column: 2; grid-row: 1 / 3; color: var(--ink-2); }
.highlighted { font-weight: 600; color: var(--ok); background: var(--ok-soft); border-radius: var(--r-pill); padding: 4px 10px; }
.thread svg { grid-column: 3; grid-row: 1 / 3; color: var(--ink-2); }
.history, ol, .composer { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--gap-s); }
.history > button { justify-self: center; }
.post, .composer { padding: clamp(1rem, 2vw, 1.5rem); }
.post { scroll-margin-block-start: 9rem; }
.post .meta { justify-content: space-between; }
.post p { margin-block: var(--gap-xs) 0; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 1rem; }
.post.team { border-inline-start: 3px solid var(--accent); background: var(--surface-2); }
.team strong { color: var(--ink); }
.composer { gap: var(--gap-m); }
legend, label { font-weight: 500; }
textarea {
  display: block; resize: vertical; min-block-size: 5rem; margin-block-start: var(--gap-xs);
  font: inherit; font-size: 1rem; line-height: 1.5; border-color: var(--ink-3); scroll-margin-block-start: 9rem;
}
textarea:is(:user-invalid, [aria-invalid=true]) { border-color: var(--bad); }
.actions { justify-content: space-between; font-size: .8125rem; }
.actions button { min-inline-size: 8rem; }
.confirmation { color: var(--ok); }
.confirmation:empty { margin: 0; }

.compose-view {
  container: compose / inline-size;
  max-inline-size: 41rem;
  margin-inline: auto;
  padding-block-start: clamp(0rem, 8vw - 2rem, 2rem);
}
.compose-back { margin-block-end: var(--gap-s); padding-inline: var(--gap-xs); }
.composer-new {
  --gutter: clamp(1rem, 4cqi, 1.75rem);
  padding: 0;
  gap: 0;
  border: 1px solid var(--line-2);
  border-radius: var(--r-l);
  background: var(--surface);
  box-shadow: var(--shadow-m);
}
.compose-head {
  display: flex; justify-content: space-between; align-items: center; gap: var(--gap-s);
  padding: var(--gutter) var(--gutter) var(--gap-s);
}
.compose-head :is(h1, h3) {
  font-size: clamp(1.375rem, 5cqi, 2rem); text-wrap: balance;
  overflow-wrap: break-word; scroll-margin-block-start: 9rem;
}
.compose-head h1:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; box-shadow: none; }
.compose-head p { margin: var(--gap-xxs) 0 0; text-wrap: pretty; }
.postmark { display: flex; align-items: center; flex: none; color: var(--line-3); }
.postmark img {
  background-color: var(--felt); padding: var(--gap-xxs);
  border: 3px dotted var(--surface); outline: 1px solid var(--accent-2); outline-offset: -7px;
  transform: rotate(7deg);
}
.sr-only {
  position: absolute; clip-path: inset(50%); overflow: hidden;
  inline-size: 1px; block-size: 1px; margin: -1px; padding: 0; border: 0; white-space: nowrap;
}
.composer-new fieldset {
  padding: 0; border: 0; margin: 0; min-inline-size: 0; box-shadow: inset 0 -1px var(--line-2);
}
.choices { display: flex; flex-wrap: wrap; padding-inline: var(--gutter); gap: var(--gap-l); }
.choice { position: relative; cursor: pointer; color: var(--ink-2); }
.choice input {
  position: absolute; inset: 0; margin: 0;
  inline-size: 100%; block-size: 100%; opacity: 0; cursor: inherit;
}
.choice span {
  display: flex; align-items: center; justify-content: center; min-block-size: 3rem; min-inline-size: 3.5rem;
  padding-inline: var(--gap-xxs); border-block-end: 3px solid transparent; font-weight: 600;
}
.choice:hover span { color: var(--ink); border-color: var(--line-3); }
.choice input:checked + span { color: var(--ink); border-color: var(--accent); }
.choice input:focus-visible + span { outline: 2px solid var(--accent); outline-offset: -2px; }
.choice input:active + span { background: var(--accent-soft); }
.letter { background: var(--surface-inset); padding-block-start: var(--gutter); }
.message-caption {
  display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: var(--gap-xxs) var(--gap-s);
  font-size: .8125rem; color: var(--ink-2); padding-inline: var(--gutter);
}
.message-caption label span { color: var(--accent); }
.count { font-variant-numeric: tabular-nums; }
.letter textarea {
  /* Keep the native scrollbar and resize grip inside the focus ring. */
  field-sizing: content; inline-size: calc(100% - 1rem); block-size: auto;
  margin: 0 .5rem .5rem; padding: var(--gap-xs) calc(var(--gutter) - .5rem) calc(var(--gutter) - .5rem);
  min-block-size: 9rem; max-block-size: max(10rem, 36vh);
  border: 0; border-radius: 0; background: var(--surface-inset);
  line-height: 1.55; caret-color: var(--accent); font-size: 1.0625rem;
}
.letter textarea::placeholder { color: var(--ink-2); opacity: 1; }
.letter .error-text { margin: 0; padding: 0 var(--gutter) var(--gutter); }
.feedback .letter textarea:focus-visible { outline-offset: -2px; }
@supports selector(:has(:focus-visible)) {
  .letter:has(textarea:focus-visible) { outline: 2px solid var(--accent); outline-offset: -7px; }
  .letter:has(textarea[aria-invalid=true]) { outline: 2px solid var(--bad); outline-offset: -7px; }
  .feedback .letter:has(textarea:focus-visible) textarea { outline: none; box-shadow: none; }
}
.compose-error { margin: var(--gap-s) var(--gutter); }
.compose-actions {
  padding: var(--gap-m) var(--gutter); border-block-start: 1px solid var(--line-2);
  gap: var(--gap-s); font-size: .875rem;
}
.compose-actions p { display: flex; align-items: center; gap: var(--gap-xs); margin: 0; }
.compose-actions button { min-block-size: 3rem; padding-inline: var(--gap-l); font-size: 1rem; gap: var(--gap-s); }
@container compose (inline-size < 30rem) {
  .postmark svg { display: none; }
  .compose-head { align-items: start; }
  .compose-head p { font-size: .875rem; }
  .choices { gap: 0; padding-inline: 0; }
  .choice { flex: 1 1 5rem; }
  .compose-actions button { inline-size: 100%; }
  .compose-actions { justify-content: center; }
}
@container compose (inline-size < 21rem) {
  .postmark img { inline-size: 2.625rem; block-size: 3rem; }
}
/* The dock reuses this editor without changing the full conversation page. */
.feedback-compact { padding: var(--gap-m); }
.feedback-compact.compose-view { padding-block-start: var(--gap-s); }
.feedback-compact h3 { font-size: 1rem; }
.feedback-compact .composer {
  display: grid;
  gap: var(--gap-s);
  border: 0;
  border-radius: 0;
  box-shadow: none;
  padding: 0;
  overflow: visible;
}
.feedback-compact .compose-head { padding: 0; }
.feedback-compact .compose-head p { margin: 0; font-size: .8125rem; color: var(--ink-2); }
.feedback-compact .compose-back { margin: 0 0 var(--gap-xs); }
.feedback-compact fieldset { box-shadow: none; }
.feedback-compact .choices {
  gap: 2px;
  padding: 3px;
  background: var(--surface-inset);
  border-radius: var(--r-m);
}
.feedback-compact .choice { flex: 1 1 auto; font-size: .875rem; }
.feedback-compact .choice span {
  min-block-size: var(--control-size);
  border: 1px solid transparent;
  border-radius: var(--r-s);
}
.feedback-compact .choice input:checked + span {
  color: var(--ink);
  background: var(--surface-hover);
  border-color: var(--accent);
  box-shadow: var(--shadow-s);
}
.feedback-compact textarea {
  field-sizing: content;
  inline-size: 100%;
  min-block-size: 4.5rem;
  max-block-size: max(7rem, 30dvh);
  margin: 0;
  padding: var(--gap-s);
  scroll-margin-block-start: var(--gap-xs);
  border-radius: var(--r-m);
}
.feedback-compact .composer-new textarea { min-block-size: 7rem; }
.feedback-compact textarea::placeholder { color: var(--ink-2); opacity: 1; }
.feedback-compact textarea:focus-visible { outline-offset: 1px; }
.feedback-compact .error-text { margin: var(--gap-xs) 0 0; }
.feedback-compact .actions {
  gap: var(--gap-xs);
  justify-content: space-between;
  padding: 0;
  border: 0;
  font-size: .8125rem;
}
.feedback-compact .actions button { inline-size: auto; min-block-size: 2.75rem; padding-inline: var(--gap-m); font-size: .9375rem; gap: var(--gap-xs); }
.feedback-compact .toolbar { margin-block-end: var(--gap-xs); }
.feedback-compact .toolbar :is(.back, .refresh) { min-inline-size: 2.75rem; padding-inline: var(--gap-xs); }
.feedback-compact .toolbar :is(.back, .refresh) span { display: none; }
.feedback-compact .history, .feedback-compact ol { gap: var(--gap-xs); }
.feedback-compact .history { margin-block-end: var(--gap-s); }
.feedback-compact .post { padding: var(--gap-xs) var(--gap-s); }
.feedback-compact .post p { margin-block-start: var(--gap-xxs); font-size: .9375rem; }
.feedback-compact .thread {
  grid-template-columns: minmax(0, 1fr) auto; gap: var(--gap-xs);
}
.feedback-compact .thread svg { grid-column: 2; grid-row: 1 / 4; }
.feedback-compact .state { grid-column: 1; grid-row: 3; justify-self: start; }
.feedback-compact .post, .feedback-compact .toolbar h3 { scroll-margin-block-start: .5rem; }
.feedback-compact .post .meta { flex-wrap: wrap; }

@media (forced-colors: active) {
  .choice input:checked + span { border-color: Highlight; text-decoration: underline; }
  .choice input:focus-visible + span { outline-color: CanvasText; }
}
@media (max-width: 560px) {
  .toolbar .refresh { min-inline-size: 48px; }
  .refresh span { display: none; }
  .thread { grid-template-columns: minmax(0, 1fr) auto; gap: var(--gap-xs); }
  .thread svg { grid-column: 2; grid-row: 1 / 4; }
  .state { grid-column: 1; grid-row: 3; justify-self: start; }
}
@media (max-width: 360px) {
  .toolbar .back { min-inline-size: 48px; padding-inline: var(--gap-xs); }
  .back span { display: none; }
}
@media (pointer: coarse) {
  .feedback button, .choice, .feedback-compact .choice span, .feedback-compact .actions button { min-block-size: 48px; }
}
</style>
