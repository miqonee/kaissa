import { ref, onMounted, onBeforeUnmount } from 'vue';
import type { LobbySummary, LiveGameInfo } from 'shared';
import { getSocket, onSocketResync } from '../api/socket';
import { api } from '../api/rest';
import { useI18n } from '../stores/i18n';

export function useHomeFeed(onInvite: (lobbyId?: string, name?: string, isRematch?: boolean) => void) {
  const i18n = useI18n();
  const lobbies = ref<LobbySummary[]>([]);
  const liveGames = ref<LiveGameInfo[]>([]);
  const liveLoaded = ref(false);
  const loadingLobbies = ref(true);
  const lobbyError = ref('');
  let socket = getSocket();
  let socketVersion = 0;
  let httpRequest = 0;
  async function loadLobbies() {
    loadingLobbies.value = true; lobbyError.value = '';
    const capturedVersion = socketVersion, request = ++httpRequest;
    const current = () => request === httpRequest && capturedVersion === socketVersion;
    try {
      const res = await api.get<{ lobbies: LobbySummary[] }>('/api/lobbies');
      if (current() && res.lobbies) lobbies.value = res.lobbies;
    } catch { if (current()) lobbyError.value = i18n.locale === 'en' ? 'Could not load tables. Check your connection.' : 'Не удалось загрузить столы. Проверьте соединение.'; } finally {
      if (current()) loadingLobbies.value = false;
    }
  }
  function removeLiveGame({ gameId }: { gameId: number }) {
    liveGames.value = liveGames.value.filter((x) => x.gameId !== gameId);
  }
  function subscribeLive() {
    // Реконнект сокета теряет комнаты live/lobby-list — подписаться заново
    offResync = onSocketResync(() => {
      socket.emit('live:subscribe');
      socket.emit('lobby-list:subscribe');
    });
    socket.on('lobby:list:update', (list) => {
      socketVersion++;
      lobbies.value = list; lobbyError.value = ''; loadingLobbies.value = false;
    });
    socket.on('live:snapshot', (games) => { liveGames.value = games; liveLoaded.value = true; });
    socket.on('live:new', (g) => {
      liveGames.value = [g, ...liveGames.value.filter((x) => x.gameId !== g.gameId)];
    });
    socket.on('live:update', (g) => {
      const i = liveGames.value.findIndex((x) => x.gameId === g.gameId);
      if (i >= 0) liveGames.value.splice(i, 1, g);
      else liveGames.value.unshift(g);
    });
    socket.on('live:hide', removeLiveGame);
    socket.on('live:end', removeLiveGame);
    socket.on('user:notif', (n) => {
      if (n.type === 'lobby_invite' || n.type === 're_match' || n.type === 'game_invite') {
        onInvite(n.lobbyId, n.lobbyName, n.type === 're_match');
      }
    });
    socket.emit('live:subscribe');
    socket.emit('lobby-list:subscribe');
  }
  let offResync: (() => void) | null = null;

  function unsubscribeLive() {
    offResync?.();
    offResync = null;
    socket.off('lobby:list:update');
    socket.off('live:snapshot');
    socket.off('live:new');
    socket.off('live:update');
    socket.off('live:hide', removeLiveGame);
    socket.off('live:end', removeLiveGame);
    socket.off('user:notif');
  }
  onBeforeUnmount(unsubscribeLive);
  function refreshSocket() { if (socket !== getSocket()) { unsubscribeLive(); socket = getSocket(); subscribeLive(); } }

  onMounted(subscribeLive);
  return { lobbies, liveGames, liveLoaded, loadingLobbies, lobbyError, loadLobbies, refreshSocket };
}
