// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import { createPinia } from 'pinia';
import HomeFeedback from '../src/components/HomeFeedback.vue';
import { useFeedbackDraftStore } from '../src/stores/feedbackDrafts';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
const socket = vi.hoisted(() => ({ on: vi.fn(), off: vi.fn() }));
vi.mock('../src/api/rest', () => ({ accountApi: () => api }));
vi.mock('../src/api/socket', () => ({ getSocket: () => socket }));
vi.mock('vue-router', () => ({ useRouter: () => ({}) }));
vi.mock('../src/components/FeedbackInbox.vue', () => ({ __esModule: true, default: { render: () => null } }));

const day = 86_400_000;
const key = 'duochess:feedback:hidden:7';
let app: App;
let root: HTMLElement;
let intersect: (ratio: number) => void;
let covered = false;
let hidden = false;
const launcher = () => root.querySelector<HTMLButtonElement>('.feedback-launcher');
const dialog = () => root.querySelector('dialog')!;
const flush = async () => { for (let i = 0; i < 5; i++) await nextTick(); };

async function mount(playerId = 7) {
  app = createApp({ render: () => h(HomeFeedback, { playerId, privateHome: true }) });
  app.use(createPinia()).mount(root);
  dialog().show = () => { dialog().open = true; };
  await flush();
}
async function close() {
  launcher()!.click();
  await flush();
  expect(dialog().open).toBe(true);
  dialog().open = false;
  dialog().dispatchEvent(new Event('close'));
  await flush();
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-29T18:00:00Z'));
  hidden = covered = false;
  localStorage.clear();
  sessionStorage.clear();
  api.get.mockResolvedValue({ unread: false, waiting: false });
  api.post.mockResolvedValue({});
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 10, 48, 48));
  document.elementFromPoint = () => covered ? document.body : launcher();
  vi.stubGlobal('IntersectionObserver', class {
    constructor(cb: Function) {
      intersect = ratio => cb([{ isIntersecting: ratio > 0, intersectionRatio: ratio }]);
    }
    observe() {} disconnect() {}
  });
  root = document.createElement('div');
  document.body.append(root);
});
afterEach(() => {
  app.unmount();
  root.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('home feedback', () => {
  it('only brings back the shortcut after 14 days and then 30 days, including the timer limit', async () => {
    await mount();
    await close();
    expect(launcher()).toBeNull();
    expect(Number(localStorage.getItem(key))).toBe(Date.now() + 14 * day);
    vi.advanceTimersByTime(14 * day - 1);
    await flush();
    expect(launcher()).toBeNull();
    vi.advanceTimersByTime(1);
    await flush();
    expect(launcher()?.dataset.activity).toBe('intro');
    expect(dialog().open).toBe(false);
    app.unmount();
    await mount();
    await close();
    expect(Number(localStorage.getItem(key))).toBe(Date.now() + 30 * day);
    vi.advanceTimersByTime(30 * day - 1);
    await flush();
    expect(launcher()).toBeNull();
    vi.advanceTimersByTime(1);
    await flush();
    expect(launcher()?.dataset.activity).toBe('intro');
    expect(dialog().open).toBe(false);
  });

  it('migrates once, isolates accounts and resyncs across tabs and sleep', async () => {
    localStorage.setItem(key, '1');
    await mount();
    const deadline = Date.now() + 14 * day;
    expect(launcher()).toBeNull();
    expect(localStorage.getItem(key)).toBe(String(deadline));
    app.unmount();
    vi.setSystemTime(Date.now() + day);
    await mount(8);
    expect(launcher()).not.toBeNull();
    app.unmount();
    await mount();
    expect(localStorage.getItem(key)).toBe(String(deadline));
    vi.setSystemTime(deadline + 1);
    window.dispatchEvent(new Event('focus'));
    await flush();
    expect(launcher()).not.toBeNull();
    localStorage.setItem(key, String(Date.now() + 30 * day));
    window.dispatchEvent(new StorageEvent('storage', { key }));
    await flush();
    expect(launcher()).toBeNull();
    localStorage.setItem(key, 'bogus');
    window.dispatchEvent(new StorageEvent('storage', { key }));
    await flush();
    expect(launcher()).not.toBeNull();
  });

  it('retains drafts and waiting or unread notifications without extending a pause', async () => {
    await mount();
    const drafts = useFeedbackDraftStore().current;
    drafts.items.set('new', 'Idea');
    await close();
    expect(localStorage.getItem(key)).toBeNull();
    expect(launcher()?.dataset.activity).toBe('draft');
    drafts.items.clear();
    await close();
    const until = localStorage.getItem(key);
    const changed = socket.on.mock.calls.find(([event]) => event === 'feedback:changed')![1];
    for (const activity of ['waiting', 'unread']) {
      api.get.mockResolvedValue({ [activity]: true });
      changed();
      await flush();
      expect(launcher()?.dataset.activity).toBe(activity);
      expect(dialog().open).toBe(false);
      await close();
      expect(localStorage.getItem(key)).toBe(until);
    }
  });

  it('honors an in-memory pause when storage writes fail', async () => {
    await mount();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Storage unavailable'); });
    await close();
    window.dispatchEvent(new Event('focus'));
    await flush();
    expect(launcher()).toBeNull();
    vi.setSystemTime(Date.now() + 14 * day);
    document.dispatchEvent(new Event('visibilitychange'));
    await flush();
    expect(launcher()?.dataset.activity).toBe('intro');
  });

  it('counts an exposed foreground button once, separately from any form', async () => {
    await mount(99);
    intersect(0.1);
    hidden = true;
    intersect(1);
    expect(api.post).not.toHaveBeenCalled();
    covered = true;
    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(api.post).not.toHaveBeenCalled();
    covered = false;
    vi.advanceTimersByTime(1000);
    intersect(1);
    expect(api.post.mock.calls).toEqual([['/api/feedback/usage', { event: 'shown' }]]);
    app.unmount();
    await mount(99);
    intersect(1);
    expect(api.post).toHaveBeenCalledTimes(1);
  });
});
