import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue';
import { defineStore } from 'pinia';
import { seasonYear, type GuestPreview, type MyCollection } from 'shared';
import { ApiError, accountApi } from '../api/rest';
import { collectionHeaders } from '../utils/analytics';
import { useAuthStore } from '../stores/auth';
import { useI18n } from '../stores/i18n';
import { useToast } from '../stores/toast';
import type { Piece } from './catalog';

export const useCollection = defineStore('collection', () => {
  const auth = useAuthStore(),
    i18n = useI18n(),
    toast = useToast();
  const uid = computed(() => (auth.user && !auth.user.isGuest && !auth.user.isBot ? auth.user.id : null));
  const preview = shallowRef<GuestPreview>(null);
  const mine = shallowRef<MyCollection | null>(null);
  // A finished guest ceremony in this tab counts as a viewing only after
  // the server returns the permanent bronze pawn for the same player.
  const guestCeremony = 'duochess.guestCeremony';
  function watchedPawn(id: number) {
    try {
      return sessionStorage.getItem(guestCeremony) === String(id);
    } catch {
      return false;
    }
  }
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
  function openYear() {
    if (!clubYear.value) return;
    // Cancel a ceremony even if its module is still loading.
    close();
    yearOpen.value = true;
  }
  watch(
    [uid, () => auth.user?.id],
    () => {
      request++;
      preview.value = null;
      mine.value = null;
      clearTimeout(expiration);
      close();
    },
    { flush: 'sync' },
  );

  async function refreshGuest(dismiss = false) {
    const id = auth.user?.isGuest && !auth.user.isBot ? auth.user.id : null;
    if (!id) return;
    const token = ++request;
    try {
      const row = await accountApi(id).post<GuestPreview>('/api/collection/guest', { dismiss });
      if (token === request && (!row || row.userId === id)) preview.value = row;
    } catch (error) {
      if (token !== request) return;
      // A stale offer may have been dismissed in another tab. Only keep it to retry a failed dismissal.
      if (!dismiss || (error instanceof ApiError && [401, 403, 409].includes(error.status))) preview.value = null;
      if (dismiss) failed();
    }
  }

  async function refresh() {
    const id = uid.value;
    if (!id) return;
    const token = ++request;
    try {
      const row = await accountApi(id).get<MyCollection>('/api/collection/me');
      if (token !== request || id !== uid.value || id !== row.userId) return;
      mine.value = row;
      if (watchedPawn(id)) {
        const pawn = row.pending.find((a) => a.id === 1 && a.grade === 1);
        if (pawn) void acknowledge(id, pawn);
        try {
          sessionStorage.removeItem(guestCeremony);
        } catch {
          /* Optional. */
        }
      }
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
    toast.show(
      i18n.locale === 'en' ? 'Could not save. Try again.' : 'Не удалось сохранить. Попробуйте ещё раз.',
    );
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

  async function acknowledge(userId: number, item: Pick<Piece, 'id' | 'grade'>, publicGameId?: number) {
    if (uid.value !== userId) return;
    const matches = (a: { id: number; grade: number }) => a.id === item.id && a.grade === item.grade;
    if (!mine.value?.pending.some(matches)) return;
    try {
      await accountApi(userId, { headers: collectionHeaders(publicGameId) })
        .post('/api/collection/seen', { id: item.id, grade: item.grade });
      if (mine.value?.userId === userId)
        mine.value = { ...mine.value, pending: mine.value.pending.filter((a) => !matches(a)) };
    } catch {
      failed();
    }
  }
  async function playScene(
    items: Piece[],
    done: (piece: Piece) => void,
    mode: 'earned' | 'guest' | 'catalog',
    publicGameId?: number,
  ) {
    const id = uid.value;
    if (!items.length || (mode === 'earned' && !id) || (mode === 'guest' && !preview.value)) return;
    yearOpen.value = false;
    const token = ++sceneSession;
    const current = () => token === sceneSession && id === uid.value;
    try {
      const { default: scene } = await import('./scene.js');
      if (!current()) return;
      closeScene = scene.close;
      scene.show(items, () => { if (current()) done(items.at(-1)!); }, {
        mode,
        onShown: (a) => {
          if (!current()) return;
          if (mode === 'earned' && id) void acknowledge(id, a, publicGameId);
          if (mode === 'guest' && preview.value && preview.value.userId === auth.user?.id) {
            try {
              sessionStorage.setItem(guestCeremony, String(preview.value.userId));
            } catch {
              /* Optional. */
            }
          }
        },
      });
    } catch {
      if (current()) toast.show(i18n.locale === 'en' ? 'Unable to load the award.' : 'Не удалось загрузить награду.');
    }
  }

  function watchPrizes(items: Piece[], done: (piece: Piece) => void, publicGameId?: number) {
    return playScene(items, done, 'earned', publicGameId);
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
  return {
    uid,
    mine,
    preview,
    refreshGuest,
    playScene,
    clubYear,
    refresh,
    savePins,
    watchPrizes,
    close,
    openYear,
    yearOpen,
    saveYear,
  };
});
