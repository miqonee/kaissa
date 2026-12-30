import { defineStore } from 'pinia';
import { ref } from 'vue';

export type ConnectionState = 'connected' | 'connecting' | 'reconnecting' | 'offline';

export const useConnectionStore = defineStore('connection', () => {
  const state = ref<ConnectionState>('connecting');
  const lastSeen = ref<number | null>(null);

  const online = ref<number | null>(null);
  const viewers = ref<Record<number, number>>({});
  function set(s: ConnectionState) {
    if (state.value === 'connected' && s !== 'connected') lastSeen.value = Date.now();
    if (s !== 'connected') {
      online.value = null;
      viewers.value = {};
    }
    state.value = s;
  }

  return { state, lastSeen, set, online, viewers };
});
