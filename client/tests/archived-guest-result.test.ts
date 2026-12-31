// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter, RouterView } from 'vue-router';
import type { GameState, GuestMatchReceipt } from 'shared';
import GameRoute from '../src/pages/GameRoute.vue';
import { api, ApiError } from '../src/api/rest';
import { useAuthStore } from '../src/stores/auth';
import { useI18n } from '../src/stores/i18n';
import pages from '../src/content/seo-pages.json';

const events = vi.hoisted(() => new Map<string, (value: GameState) => void>());
vi.mock('../src/api/socket', () => ({ getSocket: () => ({
  on: (key: string, fn: (value: GameState) => void) => events.set(key, fn),
  off: (key: string) => events.delete(key),
  emit: vi.fn(),
}) }));
vi.mock('../src/api/rest', async importOriginal => {
  const original = await importOriginal<typeof import('../src/api/rest')>();
  return { ...original, api: { get: vi.fn() } };
});
vi.mock('../src/pages/GamePage.vue', async () => {
  const { usePageSeo } = await import('../src/composables/useSeo');
  return { default: {
    template: '<p>ordinary match</p>',
    setup: () => { usePageSeo({ title: 'Loaded match fixture' }); },
  } };
});
vi.mock('../src/pages/MultiGamePage.vue', () => ({ default: { template: '<p>multiplayer match</p>' } }));
vi.mock('../src/components/GameReplayModal.vue', () => ({ default: { template: '<div role="dialog">replay</div>' } }));

const get = vi.mocked(api.get);
const missing = () => Promise.reject(new ApiError('missing', 404));
const owner = { id: 1, username: 'TestPlayer', isGuest: true, rating: 1200, wins: 0, losses: 0, draws: 0, isAdmin: false, createdAt: '2026-12-01' };
const stored: GuestMatchReceipt = { ownerId: 1, gameId: 7, place: 2, before: 1200, after: 1200 };
const notice = () => root.querySelector<HTMLAnchorElement>('.guest-notice a');
function deferred<T>() { let resolve!: (v: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { resolve, promise }; }
let app: App;
let root: HTMLDivElement;
beforeEach(() => { events.clear(); get.mockReset(); root = document.createElement('div'); document.body.append(root); });
afterEach(() => { app.unmount(); root.remove(); localStorage.clear(); });

async function mount({ guest = true, signedIn = true, id = '7', en = false } = {}) {
  const router = createRouter({ history: createMemoryHistory(), routes: [
    { path: '/game/:id', component: GameRoute }, { path: '/', component: { render: () => null } },
    { path: '/login', name: 'login', component: { render: () => null } },
  ] });
  const pinia = createPinia();
  setActivePinia(pinia);
  const auth = useAuthStore();
  auth.user = signedIn ? { ...owner, isGuest: guest } : null;
  auth.checked = true;
  useI18n().setLocale(en ? 'en' : 'ru', false);
  await router.push('/game/' + id + (en ? '?lang=en' : ''));
  app = createApp({ render: () => h(RouterView) }).use(pinia).use(router);
  app.mount(root); return { router, auth };
}

describe('restoring the personal guest result', () => {
  it('renders an unchanged provisional rating and sends the guest back to this game after claim', async () => {
    get.mockImplementation(url => url.endsWith('/state') ? missing() : Promise.resolve(stored));
    await mount();
    await vi.waitFor(() => expect(notice()?.textContent).toContain('Сохранить рейтинг и партии'));
    expect(root.textContent).toContain('1200 → 1200 (0)');
    expect(root.textContent).toContain('2 из 4');
    const link = new URL(notice()!.href);
    expect(link.searchParams.get('claim')).toBe('1');
    expect(link.searchParams.get('redirect')).toBe('/game/7');
    expect(root.textContent).not.toContain('Смотреть повтор');
    expect(get.mock.calls.map(args => args[0])).toEqual(['/api/games/7/state', '/api/games/7/my-guest-result']);
  });

  it('keeps the claimed player on their score and replay when early/late archived sockets race the lookup', async () => {
    const req = deferred<GuestMatchReceipt>();
    get.mockImplementation(url => url.endsWith('/state') ? missing() : req.promise);
    await mount({ guest: false, en: true });
    await vi.waitFor(() => expect(get).toHaveBeenCalledWith('/api/games/7/my-guest-result'));
    const emit = () => events.get('game:state')?.({ gameId: 7, mode: 'four-player', status: 'finished' } as GameState);
    emit(); await nextTick();
    expect(root.textContent).not.toContain('multiplayer match');
    req.resolve({ ...stored, after: 1205 });
    await vi.waitFor(() => expect(root.querySelector('.guest-result__rating')?.textContent).toContain('(+5)'));
    expect(notice()).toBeNull();
    root.querySelector<HTMLButtonElement>('.guest-result__actions button')!.click();
    await nextTick(); emit(); await nextTick();
    expect(root.querySelector('[role=dialog]')).not.toBeNull();
    expect(root.textContent).toContain('Your place');
  });

  it('never shows another account’s receipt under a stale client identity', async () => {
    get.mockImplementation(async url => {
      if (url.endsWith('/state')) return missing();
      if (url === '/api/auth/me') return { user: owner };
      return { ...stored, ownerId: 2, after: 901 };
    });
    await mount();
    await vi.waitFor(() => expect(root.textContent).toContain('Не удалось загрузить'));
    expect(get).toHaveBeenCalledWith('/api/auth/me');
    expect(root.textContent).not.toContain('901');
    expect(notice()).toBeNull();
  });

  it('discards the previous game’s delayed response after navigation', async () => {
    const old = deferred<GuestMatchReceipt>();
    get.mockImplementation(url => url.endsWith('/7/my-guest-result') ? old.promise : missing());
    const { router } = await mount();
    await vi.waitFor(() => expect(get).toHaveBeenCalledWith('/api/games/7/my-guest-result'));
    await router.push('/game/9');
    await vi.waitFor(() => expect(root.textContent).toContain('ordinary match'));
    old.resolve(stored); await nextTick(); await nextTick();
    expect(notice()).toBeNull();
    expect(root.textContent).toContain('ordinary match');
  });

  it('keeps the registered archive socket response if there is no personal award', async () => {
    const state = deferred<{ state: GameState }>();
    get.mockImplementation(url => url.endsWith('/state') ? state.promise.then(missing) : missing());
    await mount({ guest: false });
    events.get('game:state')?.({ gameId: 7, mode: 'four-player', status: 'finished' } as GameState);
    state.resolve({ state: {} as GameState });
    await vi.waitFor(() => expect(root.textContent).toContain('multiplayer match'));
    expect(notice()).toBeNull();
  });

  it.each([{id:'7',signedIn:false}, {id:'-1',signedIn:true}])('does not query archived scores for signed-out sessions or demo games ($id)', async args => {
    get.mockImplementation(missing);
    await mount(args);
    await vi.waitFor(() => expect(root.textContent).toContain('ordinary match'));
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('keeps neutral metadata while switching from a loaded match to a personal result', async () => {
    const state = deferred<{ state: GameState }>();
    get.mockImplementation(url => {
      if (url.endsWith('/7/state')) return Promise.resolve({ state: { gameId: 7, mode: 'team' } });
      if (url.endsWith('/9/state')) return state.promise.then(missing);
      return Promise.resolve({ ...stored, gameId: 9 });
    });
    const og = (key: string) => document.querySelector(`meta[property="og:${key}"]`)?.getAttribute('content');
    const { router } = await mount({ en: true });
    await vi.waitFor(() => expect(root.textContent).toContain('ordinary match'));
    expect(document.title).toBe('Loaded match fixture');
    expect(og('title')).toBe(pages['/'].en.title);
    await router.push('/game/9?lang=en');
    await vi.waitFor(() => expect(root.textContent).toContain('Loading match'));
    expect(document.title).toBe('Match | DuoChess');
    expect(og('url')).toBe('https://duochess.ru/?lang=en');
    expect(document.querySelector('link[rel="canonical"]')).toBeNull();
    state.resolve({ state: {} as GameState });
    await vi.waitFor(() => expect(root.textContent).toContain('Your place'));
    expect(og('title')).toBe(pages['/'].en.title);
    expect(og('description')).toBe(pages['/'].en.description);
  });

  it('shows the invalid-link fallback without querying any game', async () => {
    await mount({ id:'nonsense' });
    expect(root.textContent).toContain('Некорректный ID партии');
    expect(get).not.toHaveBeenCalled();
  });
});
