import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { profileCardData } from 'shared/figures';

const spawn = vi.hoisted(() => vi.fn());
vi.mock('node:worker_threads', () => ({ Worker: spawn }));

class Renderer extends EventEmitter {
  ref = vi.fn();
  unref = vi.fn();
  postMessage = vi.fn();
  terminate = vi.fn().mockResolvedValue(1);
}

const card = profileCardData('rook', 12, 4, [{ id: 1, grade: 1 }], [1], false);
const jpeg = Uint8Array.of(255, 216, 255, 217);
let getProfileCard: typeof import('../src/seo/profileCardQueue.js').getProfileCard;
let worker: Renderer;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  spawn.mockReset().mockImplementation(() => (worker = new Renderer()));
  ({ getProfileCard } = await import('../src/seo/profileCardQueue.js'));
});
afterEach(() => {
  vi.useRealTimers();
});

it('lazily shares one render per key, releases the idle worker and expires cached bytes', async () => {
  expect(spawn).not.toHaveBeenCalled();
  const first = getProfileCard(card);
  expect(getProfileCard({ ...card })).toBe(first);
  const english = getProfileCard({ ...card, en: true });
  expect(worker.postMessage).toHaveBeenCalledTimes(1);
  worker.emit('message', jpeg);
  expect(worker.postMessage).toHaveBeenLastCalledWith({ ...card, en: true });
  worker.emit('message', jpeg);
  expect(await first).toEqual(Buffer.from(jpeg));
  await english;
  expect(worker.unref).toHaveBeenCalledOnce();
  expect(await getProfileCard(card)).toEqual(Buffer.from(jpeg));
  expect(worker.postMessage).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(300_000);
  const refresh = getProfileCard(card);
  expect(worker.postMessage).toHaveBeenCalledTimes(3);
  worker.emit('message', jpeg);
  await refresh;
  expect(spawn).toHaveBeenCalledOnce();
});

it('evicts the least recently used card and skips oversized JPEGs', async () => {
  async function render(games: number, bytes = jpeg) {
    const result = getProfileCard({ ...card, games });
    worker.emit('message', bytes);
    await result;
  }
  for (let games = 1; games <= 64; games++) await render(games);
  await getProfileCard({ ...card, games: 1 });
  await render(65);
  await getProfileCard({ ...card, games: 1 });
  expect(worker.postMessage).toHaveBeenCalledTimes(65);
  await render(2);
  await render(66, new Uint8Array(600_000));
  await render(66);
  expect(worker.postMessage).toHaveBeenCalledTimes(68);
});

it('limits distinct work and continues after one failed render without caching the failure', async () => {
  const jobs = Array.from({ length: 8 }, (_, i) => getProfileCard({ ...card, games: i + 12 }));
  expect(getProfileCard(card)).toBe(jobs[0]);
  await expect(getProfileCard({ ...card, en: true })).rejects.toThrow('busy');
  worker.emit('message', null);
  await expect(jobs[0]).rejects.toThrow('Cannot render');
  const retry = getProfileCard(card);
  for (let i = 0; i < 8; i++) worker.emit('message', jpeg);
  await Promise.all([...jobs.slice(1), retry]);
  expect(worker.postMessage).toHaveBeenCalledTimes(9);
  expect(vi.getTimerCount()).toBe(0);
});

it.each(['timeout', 'error', 'exit'])('rejects all jobs on %s and recovers after worker exit', async (cause) => {
  const results = Promise.allSettled([getProfileCard(card), getProfileCard({ ...card, en: true })]);
  const original = worker;
  if (cause === 'timeout') await vi.advanceTimersByTimeAsync(5_000);
  if (cause === 'error') original.emit('error', new Error('native module unavailable'));
  if (cause !== 'exit') {
    expect(original.terminate).toHaveBeenCalledOnce();
    original.emit('message', jpeg);
    await expect(getProfileCard({ ...card, games: 99 })).rejects.toThrow('busy');
  }
  original.emit('exit', 1);
  expect((await results).map((r) => r.status)).toEqual(['rejected', 'rejected']);
  const retry = getProfileCard(card);
  expect(spawn).toHaveBeenCalledTimes(2);
  worker.emit('message', jpeg);
  await expect(retry).resolves.toEqual(Buffer.from(jpeg));
  expect(vi.getTimerCount()).toBe(0);
});
