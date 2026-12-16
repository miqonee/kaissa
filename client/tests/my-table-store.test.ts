import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
vi.mock('../src/api/socket', () => ({ getSocket: vi.fn() }));
import { useMyTableStore } from '../src/stores/myTable';

function wire() {
  const listeners = new Map<string, () => void>();
  const socket = {
    connected: true,
    on: (name: string, listener: () => void) => listeners.set(name, listener),
    off: (name: string) => listeners.delete(name),
    timeout: () => socket,
    emit: vi.fn(),
  };
  return { socket, listeners };
}

beforeEach(() => { setActivePinia(createPinia()); vi.useFakeTimers(); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

it('retries a transient status timeout without waiting for a new socket connection', () => {
  const { socket } = wire(), table = useMyTableStore();
  table.bind(socket as never, 5);
  expect(socket.emit).toHaveBeenCalledWith('my-table:get', 5, expect.any(Function));
  socket.emit.mock.calls[0][2](new Error('timeout'));
  expect(table.connected).toBe(false);
  vi.advanceTimersByTime(900);
  expect(socket.emit).toHaveBeenCalledTimes(2);
  socket.emit.mock.calls[1][2](null, { ok: true, data: { state: { phase: 'waiting', revision: 'current' } } });
  expect(table.connected).toBe(true);
  expect(table.snapshot.state).toEqual({ phase: 'waiting', revision: 'current' });
  vi.advanceTimersByTime(1800);
  expect(socket.emit).toHaveBeenCalledTimes(2);
});

it('will not display an earlier signed-in identity’s delayed response', async () => {
  const { socket } = wire(), table = useMyTableStore();
  table.bind(socket as never, 5);
  table.bind(socket as never, 7);
  socket.emit.mock.calls[0][2](null, { ok: true, data: { state: { phase: 'playing' }, gameId: 117 } });
  expect(table.snapshot).toEqual({ state: { phase: 'none' } });
  expect(socket.emit.mock.calls[1].slice(0, 2)).toEqual(['my-table:get', 7]);
  socket.emit.mock.calls[1][2](null, { ok: true, data: { state: { phase: 'waiting', revision: 'user7-seat' } } });
  const leave = table.act('leave');
  expect(socket.emit.mock.calls[2][1]).toMatchObject({ playerId: 7, revision: 'user7-seat', type: 'leave' });
  socket.emit.mock.calls[2][2](null, { ok: true, data: { state: { phase: 'none' } } });
  expect(await leave).toBe(true);
});
