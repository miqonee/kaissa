<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import type { FeedbackStatus } from 'shared';
import { useRouter } from 'vue-router';
import { accountApi, ApiError } from '../api/rest';
import { useAuthStore } from '../stores/auth';
import { latestDraft, useFeedbackDraftStore, type FeedbackTarget } from '../stores/feedbackDrafts';
import { useI18n } from '../stores/i18n';
import AppIcon from './AppIcon.vue';

const FeedbackInbox = defineAsyncComponent(() => import('./FeedbackInbox.vue'));
const props = defineProps<{ playerId: number; privateHome: boolean; fallbackFocus?: HTMLElement }>();
const auth = useAuthStore();
const router = useRouter();
const api = accountApi(props.playerId);
const draftState = useFeedbackDraftStore().current;
const i18n = useI18n();
const txt = (ru: string, en: string) => i18n.locale === 'en' ? en : ru;
const uid = useId();
const hiddenKey = 'duochess:feedback:hidden:' + props.playerId;
const openKey = 'duochess:feedback:open:' + props.playerId;
const title = computed(() => txt('Обратная связь', 'Feedback'));
const dismissed = ref(false);
const authorized = ref(true);
const status = ref<FeedbackStatus>();
const draft = computed(() => latestDraft(draftState.items));
const activity = computed(() => {
  if (!authorized.value) return null;
  if (status.value?.unread) return 'unread';
  if (draftState.sending) return 'sending';
  if (draft.value !== undefined) return 'draft';
  if (status.value?.waiting) return 'waiting';
  return dismissed.value ? null : 'intro';
});
const activityLabel = computed(() => ({
  unread: txt('Новый ответ', 'New reply'),
  draft: txt('Не отправлено', 'Unsent draft'),
  waiting: txt('Ждём ответа', 'Awaiting reply'),
  sending: txt('Отправляем…', 'Sending…'),
  intro: '',
})[activity.value ?? 'intro']);
const panel = ref<HTMLDialogElement>();
const launcher = ref<HTMLButtonElement>();
const open = ref(false);
const inboxReady = ref(false);
const startAt = ref<FeedbackTarget>();
const hint = ref(false);
let modal = false;
let coveredFocus: HTMLElement | undefined;
let live = true;
let version = 0;
let panelVersion = 0;
let checking = false;
let pollTimer: number | undefined;
let hintTimer: number | undefined;
let justClosedAt = -Infinity;

function syncDismissal(event?: StorageEvent) {
  if (event && event.key !== hiddenKey && event.key !== null) return;
  try { dismissed.value = localStorage.getItem(hiddenKey) === '1'; } catch { /* In-memory dismissal is enough. */ }
}

async function refresh(force = false) {
  if (!live || !authorized.value || document.hidden || (checking && !force)) return;
  checking = true;
  const request = ++version;
  try {
    const next = await api.get<FeedbackStatus>('/api/feedback/status' + (props.privateHome ? '?targets=1' : ''));
    if (live && request === version) status.value = next;
  } catch (e) {
    if (live && request === version && e instanceof ApiError && [401, 403].includes(e.status)) {
      // The cookie could have changed in a different tab. Do not show old drafts.
      authorized.value = false;
      draftState.items.clear();
      panel.value?.close();
      void auth.check();
    }
    // A failed refresh must not silently mark a pending or unread reply as gone.
  } finally {
    if (request === version) checking = false;
  }
}

// The cookie may have changed while an earlier status request was still in
// flight. Discard that snapshot when the user returns to the tab.
function visibleAgain() { if (!document.hidden) void refresh(true); }
watch(() => draftState.event, (event) => {
  if (!authorized.value) return;
  if (event?.type === 'sent') {
    // A confirmed POST keeps the launcher visible even if the status GET
    // hasn't caught up, or the network drops immediately after acceptance.
    const previous = status.value;
    const unread = !!previous?.unread && previous.unreadThreadId !== event.id;
    status.value = {
      unread, waiting: true, unreadThreadId: unread ? previous?.unreadThreadId : null, waitingThreadId: event.id,
    };
  }
  void refresh(true);
}, { flush: 'sync' });

function hideHint() { clearTimeout(hintTimer); hint.value = false; }
function showReturnHint() {
  if (hint.value || activity.value || open.value || !authorized.value || Date.now() - justClosedAt >= 5000) return;
  hint.value = true;
  hintTimer = window.setTimeout(hideHint, 8000);
}
watch(activity, (state, previous) => {
  if (state) hideHint();
  else if (previous && !open.value) {
    const returnFocus = document.activeElement === launcher.value;
    showReturnHint();
    if (returnFocus) void nextTick(() => props.fallbackFocus?.focus({ preventScroll: true }));
  }
});

async function openPanel(checkFirst = false) {
  if (!panel.value || open.value || !authorized.value) return;
  hideHint();
  justClosedAt = -Infinity;
  modal = window.matchMedia('(max-width: 38rem), (max-height: 33rem)').matches;
  const opening = ++panelVersion;
  open.value = true;
  inboxReady.value = draftState.sending;
  if (modal) panel.value.showModal();
  else panel.value.show();
  if (checkFirst || !status.value) await refresh(true);
  if (!open.value || !live || !authorized.value || opening !== panelVersion) return;
  startAt.value = status.value?.unreadThreadId ?? draft.value ?? status.value?.waitingThreadId ??
    (status.value ? 'new' : undefined);
  inboxReady.value = true;
}

function activate() {
  if (props.privateHome) { void openPanel(); return; }
  // Analytics is confined to public documents. Opening a private conversation
  // must leave that document, even though the new page still shows the lobby.
  try {
    sessionStorage.setItem(openKey, String(Date.now()));
    window.location.assign(router.resolve(i18n.localizedPage('/feedback/home')).href);
  } catch {
    window.location.assign(router.resolve(i18n.localizedPage('/feedback')).href);
  }
}

async function closed() {
  open.value = inboxReady.value = false;
  if (!authorized.value || !live) return;
  if (coveredFocus) {
    const target = coveredFocus;
    coveredFocus = undefined;
    target.focus({ preventScroll: true });
    return;
  }
  justClosedAt = Date.now();
  dismissed.value = true;
  try { localStorage.setItem(hiddenKey, '1'); } catch { /* Keep the in-memory dismissal. */ }
  showReturnHint();
  void refresh(true);
  await nextTick();
  if (open.value || !live) return;
  (activity.value ? launcher.value : props.fallbackFocus)?.focus({ preventScroll: true });
}

// Non-modal on desktop: never leave the newly focused lobby control under
// the panel. This is a quiet minimize, not a dismissal of the shortcut.
function protectBackgroundFocus(event: FocusEvent) {
  const dialog = panel.value;
  const target = event.target;
  if (modal || !dialog?.open || !(target instanceof HTMLElement) || dialog.contains(target)) return;
  const box = target.getBoundingClientRect();
  const overlay = dialog.getBoundingClientRect();
  if (box.left < overlay.right && box.right > overlay.left && box.top < overlay.bottom && box.bottom > overlay.top) {
    coveredFocus = target;
    dialog.close();
  }
}

function onEscape(event: KeyboardEvent) {
  if (modal || event.isComposing || event.defaultPrevented) return;
  event.preventDefault();
  event.stopPropagation();
  panel.value?.close();
}

onMounted(() => {
  syncDismissal();
  window.addEventListener('storage', syncDismissal);
  window.addEventListener('focus', visibleAgain);
  document.addEventListener('visibilitychange', visibleAgain);
  document.addEventListener('focusin', protectBackgroundFocus);
  pollTimer = window.setInterval(() => { void refresh(); }, 60_000);
  let requested = false;
  if (props.privateHome) {
    try {
      const age = Date.now() - Number(sessionStorage.getItem(openKey));
      requested = age >= 0 && age < 30_000;
      sessionStorage.removeItem(openKey);
    } catch { /* The private home still has its explicit launcher. */ }
  }
  if (requested) void openPanel(true);
  else visibleAgain();
});
onBeforeUnmount(() => {
  live = false;
  clearInterval(pollTimer);
  clearTimeout(hintTimer);
  window.removeEventListener('storage', syncDismissal);
  window.removeEventListener('focus', visibleAgain);
  document.removeEventListener('visibilitychange', visibleAgain);
  document.removeEventListener('focusin', protectBackgroundFocus);
});
</script>

<template>
  <div class="feedback-dock ym-disable-clickmap" :class="{ present: activity || open || hint }">
    <button v-if="activity || open" v-show="!open" ref="launcher" type="button" class="feedback-launcher"
      :data-activity="activity" :aria-haspopup="privateHome ? 'dialog' : undefined"
      :aria-expanded="privateHome ? open : undefined" :aria-controls="privateHome ? uid : undefined"
      @click="activate">
      <span class="launcher-symbol"><AppIcon name="message-square" :size="18" /></span>
      <span class="launcher-copy">
        <strong>{{ title }}</strong>
        <span v-if="activityLabel" class="activity-label">{{ activityLabel }}</span>
      </span>
    </button>
    <div role="status">
      <p v-if="hint" class="return-hint">
        {{ txt('Открыть снова:', 'To reopen:') }}
        <strong>{{ txt('Профиль → Обратная связь', 'Profile → Feedback') }}</strong>
      </p>
    </div>
    <dialog v-if="privateHome" ref="panel" :id="uid" class="feedback-dock-panel ym-hide-content"
      :aria-labelledby="uid + '-heading'" @close="closed" @keydown.esc="onEscape">
      <header class="dock-header">
        <AppIcon name="message-square" :size="18" />
        <h2 :id="uid + '-heading'">{{ title }}</h2>
        <button type="button" autofocus class="ghost dock-close" :aria-label="txt('Закрыть', 'Close')" @click="panel?.close()">
          <AppIcon name="close" :size="20" />
        </button>
      </header>
      <FeedbackInbox v-if="authorized && ((open && inboxReady) || draftState.sending)"
        :player-id="playerId" :start-at="startAt" :active="open" compact />
      <p v-else-if="open && authorized" class="muted dock-loading">
        {{ txt('Загрузка…', 'Loading…') }}
      </p>
    </dialog>
  </div>
</template>

<style scoped>
.feedback-dock {
  position: sticky;
  z-index: 12;
  inset-block-end: max(1rem, env(safe-area-inset-bottom, 0px));
  align-self: end;
  margin-block-start: auto;
  inline-size: fit-content;
  max-inline-size: 100%;
}
.feedback-dock:not(.present) { margin-block-start: calc(-1 * var(--section-gap)); }
.feedback-dock.present { min-block-size: 3rem; }
.feedback-launcher {
  position: relative;
  justify-content: start;
  min-block-size: 3rem;
  max-inline-size: 100%;
  padding: .3rem .875rem .3rem .375rem;
  border-radius: var(--r-pill);
  border-color: var(--line-2);
  background: var(--surface);
  box-shadow: var(--shadow-m);
  white-space: normal;
  text-align: start;
}
.launcher-symbol {
  display: grid;
  place-items: center;
  flex: none;
  inline-size: 2.25rem;
  block-size: 2.25rem;
  border-radius: 50%;
  background: var(--felt);
  color: var(--felt-ink);
}
.launcher-copy { display: grid; }
.launcher-copy strong { font-size: .875rem; }
.activity-label { font-size: .75rem; color: var(--ink-2); }
[data-activity=unread] .activity-label { color: var(--ok); font-weight: 600; }
.return-hint {
  display: grid;
  gap: .125rem;
  margin: 0;
  max-inline-size: 20rem;
  border: 1px solid var(--line-2);
  border-radius: var(--r-m);
  padding: .625rem .875rem;
  background: var(--surface);
  box-shadow: var(--shadow-m);
  color: var(--ink-2);
  font-size: .875rem;
}
.return-hint strong { color: var(--ink); }
.feedback-dock-panel {
  position: absolute;
  inset: auto 0 0 auto;
  inline-size: min(27rem, calc(100vi - 2 * var(--page-gutter)));
  max-inline-size: none;
  max-block-size: min(36rem, calc(100vh - 10rem));
  max-block-size: min(36rem, calc(100dvh - 10rem));
  margin: 0;
  padding: 0;
  color: var(--ink);
  background: var(--surface);
  border: 1px solid var(--line-2);
  border-radius: var(--r-l);
  box-shadow: var(--shadow-l);
  overflow: auto;
  overscroll-behavior: contain;
  scroll-padding-block-start: 3.75rem;
}
.feedback-dock-panel:modal {
  position: fixed;
  inset: auto max(var(--page-gutter), env(safe-area-inset-right, 0px)) max(.625rem, env(safe-area-inset-bottom, 0px)) auto;
  max-inline-size: calc(100vi - max(var(--page-gutter), env(safe-area-inset-right, 0px)) - max(var(--page-gutter), env(safe-area-inset-left, 0px)));
  max-block-size: calc(100vh - 1.25rem);
  max-block-size: calc(100dvh - max(.625rem, env(safe-area-inset-top, 0px)) - max(.625rem, env(safe-area-inset-bottom, 0px)));
}
.feedback-dock-panel::backdrop {
  background: rgb(0 0 0 / .24);
  overflow: hidden;
  overscroll-behavior: contain;
}
.dock-header {
  position: sticky; inset-block-start: 0; z-index: 1;
  display: flex; align-items: center; gap: var(--gap-xs);
  padding-inline: var(--gap-m) var(--gap-xxs);
  border-block-end: 1px solid var(--line-2);
  background: var(--surface);
}
.dock-header > svg { color: var(--accent-3); }
.dock-header h2 { margin: 0; font-size: 1rem; }
.dock-close { margin-inline-start: auto; padding: 0; min-inline-size: 3rem; min-block-size: 3rem; }
.dock-loading { margin: var(--gap-m); }
.feedback-dock :is(button, a):focus-visible { outline: 2px solid var(--ink); outline-offset: -2px; }
@media (max-width: 38rem) and (max-height: 45rem) {
  /* Short phone screens: a touch-sized bubble leaves room for lobby actions. */
  .feedback-launcher { min-inline-size: 3rem; justify-content: center; padding: 0; }
  .launcher-copy {
    position: absolute; overflow: hidden; clip-path: inset(50%);
    inline-size: 1px; block-size: 1px; white-space: nowrap;
  }
  [data-activity=unread] .launcher-symbol::after {
    content: ""; position: absolute; inset-block-start: 3px; inset-inline-end: 3px;
    inline-size: 10px; block-size: 10px; border: 2px solid var(--surface);
    border-radius: 50%; background: var(--ok);
  }
}
</style>
