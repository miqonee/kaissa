// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import { createPinia, disposePinia, type Pinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import HomePage from '../src/pages/HomePage.vue';
import AccountMenu from '../src/components/AccountMenu.vue';
import { useAuthStore } from '../src/stores/auth';
import { useI18n } from '../src/stores/i18n';
import { useMyTableStore } from '../src/stores/myTable';
import { useCollection } from '../src/collection/store';

const post = vi.hoisted(() => vi.fn());
vi.mock('../src/api/rest', () => ({
  accountApi: () => ({ post }),
  ApiError: class extends Error {},
  api: { get: async () => ({ lobbies: [] }) },
}));
vi.mock('../src/api/socket', () => ({
  getSocket: () => ({ on: vi.fn(), off: vi.fn(), emit: vi.fn() }),
  onSocketResync: () => () => {},
}));
vi.mock('../src/utils/geographyVisit', () => ({ recordLobbyVisit: vi.fn() }));
vi.mock('../src/components/QuickPlayPanel.vue', () => ({ default: { render: () => null } }));
vi.mock('../src/components/HomeFeedback.vue', () => ({ default: { render: () => null } }));
vi.mock('../src/components/HomeLiveGames.vue', () => ({ default: { render: () => null } }));

let app: App, pinia: Pinia, root: HTMLElement;
const offer = { userId: 5, gameId: 18 };
const reminder = () => root.querySelector('.keepsake');
const save = () => root.querySelector<HTMLAnchorElement>('.account-actions a[href^="/login"]');

beforeEach(async () => {
  post.mockReset().mockResolvedValue(null);
  const placeholder = { render: () => null };
  const router = createRouter({ history: createMemoryHistory(), routes: [
    { path: '/', name: 'home', component: placeholder },
    { path: '/login', name: 'login', component: placeholder },
    { path: '/:pathMatch(.*)*', component: placeholder },
  ] });
  await router.push('/');
  pinia = createPinia();
  const auth = useAuthStore(pinia);
  auth.user = {
    id: 5, isGuest: true, username: 'guest', rating: 1200, wins: 0,
    losses: 0, draws: 0, createdAt: '', isAdmin: false,
  };
  root = document.createElement('div');
  document.body.append(root);
  app = createApp({ render: () => h('div', [
    h(AccountMenu, { user: auth.user!, connection: 'connected', connectionLabel: 'Connected' }),
    h(HomePage),
  ]) }).use(pinia).use(router);
  app.mount(root);
});
afterEach(() => {
  app.unmount();
  root.remove();
  disposePinia(pinia);
});

it('keeps account saving available without a pawn and removes it after registration', async () => {
  useMyTableStore().connected = true;
  root.querySelector<HTMLButtonElement>('.account-trigger')!.click();
  await nextTick();
  await vi.waitFor(() => expect(post).toHaveBeenCalledOnce());
  expect(save()?.textContent).toContain('Сохранить аккаунт');
  expect(save()?.getAttribute('href')).toBe('/login?claim=1');
  expect(reminder()).toBeNull();
  useAuthStore().user!.isGuest = false;
  await nextTick();
  expect(save()).toBeNull();
});

it('waits for a free table and keeps the ordinary save action after dismissal', async () => {
  const table = useMyTableStore();
  useI18n().setLocale('en', false);
  post.mockResolvedValueOnce(offer);
  table.snapshot = { state: { phase: 'playing' }, gameId: 19 };
  table.connected = true;
  await nextTick();
  expect(post).not.toHaveBeenCalled();
  table.snapshot = { state: { phase: 'none' } };
  await vi.waitFor(() => expect(reminder()).not.toBeNull());
  expect(root.querySelector('.play-panel')?.nextElementSibling).toBe(reminder());
  reminder()!.querySelector<HTMLButtonElement>('.close')!.click();
  await vi.waitFor(() => expect(reminder()).toBeNull());
  expect(post).toHaveBeenLastCalledWith('/api/collection/guest', { dismiss: true });
  expect(save()?.textContent).toContain('Save account');
  expect(save()?.getAttribute('href')).toBe('/login?claim=1&lang=en');
});

it('does not flash a cached reminder while checking for a dismissal in another tab', async () => {
  post.mockReturnValueOnce(new Promise(() => {}));
  useCollection().preview = offer;
  useMyTableStore().connected = true;
  await vi.waitFor(() => expect(post).toHaveBeenCalledOnce());
  expect(reminder()).toBeNull();
});
