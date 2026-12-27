import { computed, shallowRef, watch, type Ref } from 'vue';
import type { ProfilePayload, PublicCollection } from 'shared';
import { PIECES } from 'shared';
import { api } from '../api/rest';
import { useI18n } from '../stores/i18n';
import { useCollection } from './store';
import { pieceInfo } from './catalog';

export function useCabinet(profile: Ref<ProfilePayload | null>) {
  const collection = useCollection(),
    i18n = useI18n();
  const visitor = shallowRef<PublicCollection | null>(null);
  const own = computed(() => profile.value?.user.id === collection.uid);
  watch(
    [() => profile.value?.user.id, own],
    async (_, __, onCleanup) => {
      let cancelled = false;
      onCleanup(() => {
        cancelled = true;
      });
      visitor.value = null;
      const player = profile.value?.user;
      if (!player || player.isGuest || player.isBot) return;
      if (own.value) return collection.refresh();
      try {
        const row = await api.get<PublicCollection>(`/api/collection/player/${player.id}`);
        if (!cancelled && row.userId === player.id) visitor.value = row;
      } catch {
        /* Keep the normal profile, rating and archive available. */
      }
    },
    { immediate: true },
  );

  return computed(() => {
    const row = own.value ? collection.mine : visitor.value;
    const player = profile.value?.user;
    if (!player || player.isGuest || player.isBot || row?.userId !== player.id) return null;
    const pieces = row.pieces.map((a) => pieceInfo(a, i18n.locale === 'en'));
    const earned = pieces.filter((a) => a.grade);
    const display = row.pinned.flatMap((id) => earned.filter((a) => a.id === id));
    const remaining = earned
      .filter((a) => !row.pinned.includes(a.id))
      .sort((a, b) => b.grade - a.grade || b.tier - a.tier || a.id - b.id);
    return {
      mine: own.value,
      pieces,
      display,
      remaining,
      pinned: row.pinned,
      total: PIECES.length,
      count: earned.length,
      games: profile.value?.completedGames ?? player.wins + player.losses + player.draws,
      wins: profile.value?.completedWins ?? player.wins,
      moves: own.value ? (collection.mine?.moves ?? 0) : 0,
    };
  });
}
export type Cabinet = NonNullable<ReturnType<typeof useCabinet>['value']>;
