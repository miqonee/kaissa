import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue';
import { defineStore } from 'pinia';
import { seasonYear, type MyCollection } from 'shared';
import { ApiError, accountApi } from '../api/rest';
import { useAuthStore } from '../stores/auth';
import { useI18n } from '../stores/i18n';
import { useToast } from '../stores/toast';
import type { Piece } from './catalog';

export const useCollection = defineStore('collection', () => {
  const auth = useAuthStore(),
    i18n = useI18n(),
    toast = useToast();
  const uid = computed(() => (auth.user && !auth.user.isGuest && !auth.user.isBot ? auth.user.id : null));
  const mine = shallowRef<MyCollection | null>(null);
  const yearOpen = ref(false);
  // Guests have no personal collection. Keep their club entry seasonal even
  // when the tab stays open over midnight. The API checks UTC independently.
  const currentYear = ref(seasonYear(new Date()));
  const clubYear = computed(() =>
    auth.user && !auth.user.isBot ? (mine.value?.season?.year ?? currentYear.value) : null,
  );
  let rollover: number | undefined, expiration: number | undefined;
  let closeScene: (() => void) | undefined;
  function refreshDate() {
    const now = new Date();
    currentYear.value = seasonYear(now);
    if (!clubYear.value) yearOpen.value = false;
    const nextDay = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
    rollover = window.setTimeout(refreshDate, nextDay - now.getTime());
  }
  if (typeof window !== 'undefined') refreshDate();
  onScopeDispose(() => {
    clearTimeout(rollover);
    clearTimeout(expiration);
  });
  let request = 0,
    sceneSession = 0;

  function close() {
    sceneSession++;
    closeScene?.();
    yearOpen.value = false;
  }
  watch(
    [uid, () => auth.user?.id],
    () => {
      request++;
      mine.value = null;
      clearTimeout(expiration);
      close();
    },
    { flush: 'sync' },
  );

  async function refresh() {
    const id = uid.value;
    if (!id) return;
    const token = ++request;
    try {
      const row = await accountApi(id).get<MyCollection>('/api/collection/me');
      if (token !== request || id !== uid.value || id !== row.userId) return;
      mine.value = row;
      clearTimeout(expiration);
      if (row.season) {
        expiration = window.setTimeout(
          () => {
            yearOpen.value = false;
            if (mine.value) mine.value = { ...mine.value, season: null };
          },
          Math.max(0, row.season.expires - row.season.now),
        );
      } else if (!clubYear.value) yearOpen.value = false;
    } catch (error) {
      if (token === request && error instanceof ApiError && [401, 403, 409].includes(error.status)) {
        mine.value = null;
        close();
      }
    }
  }

  function failed() {
    toast.show(i18n.locale === 'en' ? 'Could not save. Try again.' : 'Не удалось сохранить. Попробуйте ещё раз.');
  }
  async function savePins(ids: number[]) {
    const id = uid.value;
    if (!id) return;
    try {
      const data = await accountApi(id).post<{ pinned: number[] }>('/api/collection/pins', { ids });
      if (mine.value?.userId === id) mine.value = { ...mine.value, pinned: data.pinned };
    } catch {
      failed();
    }
  }

  async function acknowledge(userId: number, item: Piece) {
    if (uid.value !== userId) return;
    const matches = (a: { id: number; grade: number }) => a.id === item.id && a.grade === item.grade;
    if (!mine.value?.pending.some(matches)) return;
    try {
      await accountApi(userId).post('/api/collection/seen', { id: item.id, grade: item.grade });
      if (mine.value?.userId === userId)
        mine.value = { ...mine.value, pending: mine.value.pending.filter((a) => !matches(a)) };
    } catch {
      failed();
    }
  }
  async function watchPrizes(items: Piece[], done: (piece: Piece) => void) {
    const id = uid.value;
    if (!id || !items.length) return;
    const token = ++sceneSession;
    try {
      const { default: scene } = await import('./scene.js');
      if (token !== sceneSession || id !== uid.value) return;
      closeScene = scene.close;
      scene.show(items, () => done(items.at(-1)!), { onShown: (a) => acknowledge(id, a) });
    } catch {
      toast.show(i18n.locale === 'en' ? 'Unable to load the award.' : 'Не удалось загрузить награду.');
    }
  }

  let writing = Promise.resolve();
  function saveYear(step: number, dismiss = false) {
    const row = mine.value;
    if (!row?.season || !uid.value) return;
    const { year } = row.season,
      hidden = row.season.hidden || dismiss;
    mine.value = { ...row, season: { ...row.season, step, hidden } };
    // Keep fast page turns and the final dismissal in order.
    writing = writing
      .then(async () => {
        if (uid.value === row.userId)
          await accountApi(row.userId).post('/api/collection/year', { year, step, hidden });
      })
      .catch(failed);
    return writing;
  }
  return { uid, mine, clubYear, refresh, savePins, watchPrizes, close, yearOpen, saveYear };
});
