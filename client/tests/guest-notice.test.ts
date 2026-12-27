// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { createApp, nextTick } from 'vue';
import { createPinia, disposePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import App from '../src/App.vue';
import { useAuthStore } from '../src/stores/auth';
import { useMyTableStore } from '../src/stores/myTable';

vi.mock('../src/api/socket', () => ({
  getSocket: () => ({ connected: false, on: vi.fn(), off: vi.fn() }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

it('shows the general save link only on the free guest’s own profile', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  const blank = { render: () => null };
  const router = createRouter({ history: createMemoryHistory(), routes: [
    { path: '/players/:username', name: 'profile', component: blank },
    { path: '/login', name: 'login', component: blank },
    { path: '/lobby/:id', name: 'lobby', component: blank },
    { path: '/:pathMatch(.*)*', component: blank },
  ] });
  const pinia = createPinia();
  const auth = useAuthStore(pinia);
  auth.checked = true;
  auth.user = {
    id: 5, username: 'Guest_5', isGuest: true, isAdmin: false, rating: 1200,
    wins: 0, losses: 1, draws: 0, createdAt: '',
  };
  const table = useMyTableStore(pinia);
  const root = document.createElement('div');
  const link = () => root.querySelector<HTMLAnchorElement>('.guest-notice a');
  const app = createApp(App).use(pinia).use(router);
  await router.push('/players/Guest_5');
  app.mount(root);
  try {
    expect(link()).toBeNull();
    table.connected = true;
    await nextTick();
    expect(link()?.getAttribute('href')).toBe('/login?claim=1');
    table.snapshot = { state: { phase: 'playing' }, gameId: 7 };
    await nextTick();
    expect(link()).toBeNull();
    table.snapshot = { state: { phase: 'none' } };
    for (const path of ['/players/Guest_6', '/lobby/123', '/my-table', '/achievements', '/rules/duo']) {
      await router.push(path);
      await nextTick();
      expect(link()).toBeNull();
    }
  } finally {
    app.unmount();
    disposePinia(pinia);
  }
});
