import { describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import type { PublicUser } from 'shared';
import { useAuthStore } from '../src/stores/auth';
import { useFeedbackDraftStore, latestDraft } from '../src/stores/feedbackDrafts';

describe('in-document feedback drafts', () => {
  it('keeps the most recent meaningful draft without reusing values across account changes', () => {
    setActivePinia(createPinia());
    const auth = useAuthStore();
    auth.user = { id: 1 } as PublicUser;
    const store = useFeedbackDraftStore();
    const old = store.current;
    old.kind = 'idea';
    old.items.set(42, 'Draft in a conversation');
    old.items.set('new', 'A new idea');
    old.items.set(43, ' ');
    expect(latestDraft(store.current.items)).toBe('new');
    expect(useFeedbackDraftStore().current.kind).toBe('idea');
    // An auth refresh for the same member is not an account change.
    auth.user = { id: 1 } as PublicUser;
    expect(store.current).toBe(old);
    auth.user = { id: 2 } as PublicUser;
    expect(old.items.size).toBe(0);
    expect(store.current).not.toBe(old);
    expect(latestDraft(store.current.items)).toBeUndefined();
    expect(store.current.kind).toBe('feedback');
    // A request finishing after the account switch cannot change the new store.
    old.items.set('new', 'Previous member');
    old.event = { type: 'sent', id: 99 };
    expect(store.current.items.size).toBe(0);
    expect(store.current.event).toBeNull();
    auth.user = { id: 1 } as PublicUser;
    expect(store.current.items.size).toBe(0);
  });
});
