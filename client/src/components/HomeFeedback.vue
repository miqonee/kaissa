<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, useId, watch, watchPostEffect } from 'vue';
import type { FeedbackStatus } from 'shared';
import { useRouter } from 'vue-router';
import { accountApi, ApiError } from '../api/rest';
import { getSocket } from '../api/socket';
import { observeFeedbackButton } from '../utils/feedbackUsage';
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
// Wait for the account's stored preference before mounting a measurable button.
const dismissed = ref(true);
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
const dock = ref<HTMLElement>();
const panel = ref<HTMLDialogElement>();
const launcher = ref<HTMLButtonElement>();
const returnHint = ref<HTMLElement>();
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
let socket: ReturnType<typeof getSocket> | undefined;
let hintTimer: number | undefined;
let justClosedAt = -Infinity;

const DAY = 86_400_000;
let hiddenUntil = 0;
let cooldownTimer: number | undefined;

function scheduleReturn() {
  clearTimeout(cooldownTimer);
  const remaining = hiddenUntil - Date.now();
  dismissed.value = remaining > 0;
  // Thirty days exceeds the signed 32-bit timeout limit. Recheck the
  // absolute deadline after waking up instead of starting another cooldown.
  if (remaining > 0) cooldownTimer = window.setTimeout(scheduleReturn, Math.min(remaining, 2_147_483_647));
}

function dismiss() {
  // Two tabs closing the same prompt share one pause. Keep expired deadlines
  // so the next empty dismissal lasts thirty days, even after a reload.
  if (hiddenUntil > Date.now()) return;
  hiddenUntil = Date.now() + (hiddenUntil ? 30 : 14) * DAY;
  try { localStorage.setItem(hiddenKey, String(hiddenUntil)); } catch { /* This document only. */ }
  scheduleReturn();
}

function syncDismissal(event?: StorageEvent) {
  if (event && event.key !== hiddenKey && event.key !== null) return;
  try {
    const raw = localStorage.getItem(hiddenKey);
    // The permanent flag has no timestamp. Migrate once on first use.
    if (raw === '1') { dismiss(); return; }
    const deadline = Number(raw);
    hiddenUntil = Number.isSafeInteger(deadline) && deadline > 1 && deadline <= Date.now() + 30 * DAY ? deadline : 0;
  } catch { /* Retain the in-memory deadline if storage is unavailable. */ }
  scheduleReturn();
}

watchPostEffect(onCleanup => {
  if (!open.value && activity.value && launcher.value) {
    onCleanup(observeFeedbackButton(launcher.value, props.playerId));
  }
});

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
function visibleAgain() {
  if (document.hidden) return;
  scheduleReturn();
  void refresh(true);
}
function restored(event: PageTransitionEvent) {
  if (!event.persisted) return;
  syncDismissal();
  void refresh(true);
}
function reconnected() {
  // Don't supersede the status request choosing the panel's initial thread.
  void refresh();
}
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
  if (!draftState.sending && draft.value === undefined && !status.value?.waiting) dismiss();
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

// Keep the dock itself fixed. In a short viewport or a scrolled list, the
// shortcut or hint can move just clear of a Play / Join button. Hit-testing the
// corner avoids measuring every row (including rows clipped by the list).
let layoutFrame = 0;
let observer: ResizeObserver | undefined;
function positionShortcut() {
  if (layoutFrame || open.value || (!launcher.value && !returnHint.value)) return;
  layoutFrame = requestAnimationFrame(() => {
    layoutFrame = 0;
    const shortcut = launcher.value ?? returnHint.value;
    const anchor = dock.value?.getBoundingClientRect();
    if (!anchor?.height || !shortcut || open.value) return;
    const gap = 8;
    const obstacle = (x: number, y: number) => {
      const half = anchor.width / 2 - gap;
      // The hint spans several controls, unlike the round shortcut.
      const columns = returnHint.value ? [x, x - half, x + half] : [x];
      for (const column of columns) {
        for (const row of [y - 2, y - anchor.height / 2, y - anchor.height + 2]) {
          const hit = document.elementsFromPoint(column, row)
            .find(el => !dock.value?.contains(el) && el.matches('button, a[href], input, select'));
          if (hit) return hit;
        }
      }
    };
    let bottom = anchor.bottom;
    let right = anchor.right;
    for (let i = 0; i < 3; i++) {
      const hit = obstacle(right - anchor.width / 2, bottom);
      if (!hit) break;
      const target = hit.getBoundingClientRect();
      // A column of Join buttons can fill the screen. Prefer the free space
      // immediately beside one rather than climbing past all of them.
      const group = hit.closest('[data-shortcut-group]')?.getBoundingClientRect();
      const beside = (group && group.width <= anchor.width * 4 ? group.left : target.left) - gap;
      if (beside >= anchor.width + gap && target.width <= anchor.width * 2 &&
          !obstacle(beside - anchor.width / 2, bottom)) {
        right = beside;
        break;
      }
      if (target.top < anchor.height + gap * 2) break;
      bottom = target.top - gap;
    }
    shortcut.style.right = (anchor.right - right) + 'px';
    shortcut.style.bottom = (anchor.bottom - bottom) + 'px';
  });
}
function onScroll() {
  if (hint.value) hideHint();
  positionShortcut();
}
onMounted(() => {
  if (dock.value && typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(positionShortcut);
    observer.observe(dock.value);
    if (dock.value.parentElement) observer.observe(dock.value.parentElement);
  }
  window.addEventListener('resize', positionShortcut);
  window.addEventListener('scroll', onScroll, true);
  syncDismissal();
  socket = getSocket();
  socket.on('feedback:changed', visibleAgain);
  socket.on('connect', reconnected);
  window.addEventListener('pageshow', restored);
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
  clearTimeout(cooldownTimer);
  socket?.off('feedback:changed', visibleAgain);
  socket?.off('connect', reconnected);
  window.removeEventListener('pageshow', restored);
  observer?.disconnect();
  cancelAnimationFrame(layoutFrame);
  window.removeEventListener('resize', positionShortcut);
  window.removeEventListener('scroll', onScroll, true);
  clearTimeout(hintTimer);
  window.removeEventListener('storage', syncDismissal);
  window.removeEventListener('focus', visibleAgain);
  document.removeEventListener('visibilitychange', visibleAgain);
  document.removeEventListener('focusin', protectBackgroundFocus);
});
</script>

<template>
  <div ref="dock" class="feedback-dock ym-disable-clickmap" :class="{ present: activity || open || hint }">
    <button v-if="activity || open" v-show="!open" ref="launcher" type="button" class="feedback-launcher"
      :data-activity="activity" :aria-haspopup="privateHome ? 'dialog' : undefined"
      :aria-expanded="privateHome ? open : undefined" :aria-controls="privateHome ? uid : undefined"
      @click="activate">
      <AppIcon name="message-text" :size="24" />
      <span v-if="activityLabel" class="activity-badge" aria-hidden="true">
        <AppIcon v-if="activity !== 'unread'" :name="activity === 'draft' ? 'pencil' : 'clock'" :size="12" :stroke-width="2.4" />
      </span>
      <span class="launcher-copy">
        <strong>{{ title }}</strong>
        <span v-if="activityLabel" class="activity-label">{{ activityLabel }}</span>
      </span>
    </button>
    <div role="status">
      <p v-if="hint" ref="returnHint" class="return-hint">
        {{ txt('Открыть снова:', 'To reopen:') }}
        <strong>{{ txt('Профиль → Обратная связь', 'Profile → Feedback') }}</strong>
      </p>
    </div>
    <dialog v-if="privateHome" ref="panel" :id="uid" class="feedback-dock-panel ym-hide-content"
      :aria-labelledby="uid + '-heading'" @close="closed" @keydown.esc="onEscape">
      <header class="dock-header">
        <AppIcon name="message-text" :size="20" />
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
  --edge: clamp(.75rem, 2vw, 1.5rem);
  --right: max(var(--edge), env(safe-area-inset-right, 0px));
  --bottom: max(var(--edge), env(safe-area-inset-bottom, 0px));
  --available-width: calc(100vi - var(--right) - max(var(--edge), env(safe-area-inset-left, 0px)));
  position: fixed;
  z-index: 70;
  inset: auto var(--right) var(--bottom) auto;
  max-inline-size: var(--available-width);
  pointer-events: none;
}
.feedback-launcher, .feedback-dock-panel { pointer-events: auto; }
.feedback-launcher {
  position: relative;
  inline-size: 3rem;
  block-size: 3rem;
  padding: 0;
  border-radius: 50%;
  border-color: var(--felt-2);
  color: var(--felt-ink);
  background: var(--felt);
  box-shadow: 0 0 0 2px var(--surface), var(--shadow-m);
}
.feedback-launcher:hover { background: var(--felt-2); }
.feedback-launcher:focus-visible { outline: 3px solid var(--accent); outline-offset: 3px; }
.activity-badge {
  position: absolute;
  inset: -3px -3px auto auto;
  display: grid;
  place-items: center;
  padding: 2px;
  border-radius: 50%;
  background: var(--surface);
  color: var(--ink);
  border: 2px solid var(--surface);
}
[data-activity=unread] .activity-badge {
  inline-size: 14px;
  block-size: 14px;
  background: var(--accent-2);
}
.launcher-copy {
  position: absolute;
  inset-inline-end: calc(100% + var(--gap-s));
  display: grid;
  padding: var(--gap-xs) var(--gap-s);
  border: 1px solid var(--line-2);
  border-radius: var(--r-s);
  background: var(--surface);
  color: var(--ink);
  font-size: .875rem;
  box-shadow: var(--shadow-m);
  text-align: start;
  pointer-events: none;
  opacity: 0;
}
.feedback-launcher:focus-visible .launcher-copy { opacity: 1; }
@media (hover: hover) {
  .feedback-launcher:hover .launcher-copy { opacity: 1; }
}
.activity-label { color: var(--ink-2); font-size: .8125rem; }
[data-activity=unread] .activity-label { color: var(--ok); }
.return-hint {
  position: relative;
  display: grid;
  gap: .125rem;
  margin: 0;
  max-inline-size: min(20rem, var(--available-width));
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
  position: fixed;
  inset: auto var(--right) var(--bottom) auto;
  inline-size: min(22rem, var(--available-width));
  max-inline-size: none;
  max-block-size: min(34rem, calc(100vh - 2 * var(--edge)));
  max-block-size: min(34rem, calc(100dvh - var(--bottom) - max(var(--edge), env(safe-area-inset-top, 0px))));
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
.dock-header > svg { color: var(--accent); }
.dock-header h2 { margin: 0; font-family: var(--font-ui); font-size: 1.0625rem; }
.dock-close { margin-inline-start: auto; padding: 0; min-inline-size: 3rem; min-block-size: 3rem; }
.dock-loading { margin: var(--gap-m); }
.dock-close:focus-visible { outline: 2px solid var(--accent); outline-offset: -5px; box-shadow: none; }
</style>
