import { reactive, shallowRef, watch } from 'vue';
import { defineStore } from 'pinia';
import type { FeedbackKind } from 'shared';
import { useAuthStore } from './auth';

export type FeedbackTarget = number | 'new';

export function feedbackDrafts() {
  return reactive({
    items: new Map<FeedbackTarget, string>(),
    kind: 'feedback' as FeedbackKind,
    event: null as { type: 'read' | 'sent'; id: number } | null,
    sending: false,
  });
}

export function latestDraft(items: Map<FeedbackTarget, string>): FeedbackTarget | undefined {
  let target: FeedbackTarget | undefined;
  for (const [id, text] of items) if (text.trim()) target = id;
  return target;
}

// The current document only. No message, topic or thread ID is persisted in storage.
export const useFeedbackDraftStore = defineStore('feedback-drafts', () => {
  const auth = useAuthStore();
  const current = shallowRef(feedbackDrafts());
  watch(() => auth.user && !auth.user.isGuest && !auth.user.isBot ? auth.user.id : null, () => {
    current.value.items.clear();
    // Async work from an old view can only touch the detached draft state.
    current.value = feedbackDrafts();
  }, { flush: 'sync' });
  return { current };
});
