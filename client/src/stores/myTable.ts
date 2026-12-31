
import { defineStore } from 'pinia';
import { ref, shallowRef } from 'vue';
import type { MyTableSnapshot } from 'shared';
import { getSocket } from '../api/socket';

type Wire = ReturnType<typeof getSocket>;

export const useMyTableStore = defineStore('myTable', () => {
  const snapshot = shallowRef<MyTableSnapshot>({ state: { phase: 'none' } });
  const connected = ref(false);
  const busy = ref(false);
  const gameHost = shallowRef<HTMLElement | null>(null);
  let wire: Wire | undefined, identity: number | undefined, epoch = 0, serial = 0;
  let refreshPending = false, refreshAgain = false;
  let retryTimer: ReturnType<typeof setTimeout> | undefined, delay = 900;

  function refresh() {
    const socket = wire;
    if (!socket?.connected || identity === undefined) return;
    if (refreshPending || busy.value) { refreshAgain = true; return; }
    clearTimeout(retryTimer);
    refreshPending = true;
    const bound = epoch;
    const request = ++serial;
    socket.timeout(6000).emit('my-table:get', identity, (error, ack) => {
      if (bound !== epoch) return;
      refreshPending = false;
      if (request === serial && !error && ack?.ok && ack.data) {
        snapshot.value = ack.data;
        connected.value = true;
        delay = 900;
      } else if (request === serial) {
        if (ack?.code === 'stale') snapshot.value = { state: { phase: 'none' } };
        connected.value = false;
        retryTimer = setTimeout(refresh, delay);
        delay = Math.min(delay * 2, 12_000);
      }
      if (refreshAgain) { refreshAgain = false; refresh(); }
    });
  }
  function disconnect() {
    epoch++;
    clearTimeout(retryTimer);
    delay = 900;
    connected.value = false;
    busy.value = false;
    refreshPending = refreshAgain = false;
  }
  function bind(socket: Wire, uid: number | undefined) {
    if (wire === socket && identity === uid) return;
    wire?.off('connect', refresh);
    wire?.off('my-table:changed', refresh);
    wire?.off('disconnect', disconnect);
    const changedIdentity = identity !== uid;
    disconnect();
    wire = socket;
    identity = uid;
    if (changedIdentity) snapshot.value = { state: { phase: 'none' } };
    wire.on('connect', refresh);
    wire.on('my-table:changed', refresh);
    wire.on('disconnect', disconnect);
    refresh();
  }
  async function act(type: 'leave' | 'ready', ready?: boolean): Promise<boolean> {
    const socket = wire;
    const current = snapshot.value.state;
    if (!socket?.connected || identity === undefined || !connected.value || busy.value || (current.phase !== 'waiting' && !(current.phase === 'starting' && type === 'leave'))) return false;
    busy.value = true;
    const bound = epoch, request = ++serial, playerId = identity;
    return new Promise(resolve => {
      socket.timeout(6000).emit('my-table:action', { type, revision: current.revision, playerId, ready }, (error, ack) => {
        if (bound !== epoch) return resolve(false);
        busy.value = false;
        if (request === serial && !error && ack?.data) snapshot.value = ack.data;
        if (error || refreshAgain) { refreshAgain = false; refresh(); }
        resolve(!error && !!ack?.ok);
      });
    });
  }

  return { snapshot, connected, busy, gameHost, bind, refresh, act };
});

