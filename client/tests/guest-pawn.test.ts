// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia, disposePinia } from 'pinia';
import { createApp, nextTick } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import LoginPage from '../src/pages/LoginPage.vue';
import { useAuthStore } from '../src/stores/auth';
import { useI18n } from '../src/stores/i18n';
import { useCollection } from '../src/collection/store';
import { pieceInfo } from '../src/collection/catalog';

const requests = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), show: vi.fn() }));
vi.mock('../src/api/rest', () => ({ accountApi: () => requests, ApiError: class extends Error {} }));
vi.mock('../src/api/socket', () => ({ resetSocket: vi.fn() }));
vi.mock('../src/composables/useSeo', () => ({ usePageSeo: vi.fn() }));
vi.mock('../src/collection/scene.js', () => ({ default: { show: requests.show, close: vi.fn() } }));
let instance: ReturnType<typeof createPinia>;
const player = {
  id: 5,
  username: 'rook',
  rating: 1200,
  wins: 0,
  losses: 1,
  draws: 0,
  createdAt: '',
  isAdmin: false,
};
const pawn = pieceInfo({ id: 1, grade: 1 }, false);
const awards = [
  { id: 1, grade: 1, gameId: 8 },
  { id: 1, grade: 2, gameId: 72 },
  { id: 3, grade: 1, gameId: 11 },
];

beforeEach(() => {
  instance = createPinia();
  setActivePinia(instance);
  useAuthStore().user = { ...player, isGuest: true };
  useCollection().preview = { userId: player.id, gameId: 8 };
  requests.post.mockResolvedValue(null);
});
afterEach(() => {
  disposePinia(instance);
  vi.resetAllMocks();
  sessionStorage.clear();
});

it.each([true, false])('describes the pawn at registration only for a verified offer (%s)', async (eligible) => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/login', name: 'login', component: LoginPage }],
  });
  await router.push('/login?claim=1&piece=1');
  if (eligible) requests.post.mockResolvedValueOnce({ userId: player.id, gameId: 8 });
  const root = document.createElement('div');
  const app = createApp(LoginPage).use(instance).use(router);
  app.mount(root);
  try {
    await vi.waitFor(() => expect(root.textContent).toContain(eligible ? 'пешка появится в профиле' : 'историю партий'));
    expect(root.querySelector('.keepsake') !== null).toBe(eligible);
    expect(root.textContent).not.toContain(useI18n().t.footer.brandDesc);
    expect(root.textContent).toContain('не переносятся в другой аккаунт');
    useI18n().setLocale('en', false);
    await nextTick();
    expect(root.textContent).toContain(eligible ? 'pawn on your profile' : 'game history');
    root.querySelector<HTMLAnchorElement>('.switch-mode a')!.click();
    await nextTick();
    expect(root.querySelector('.keepsake')).toBeNull();
    expect(root.textContent).toContain('won’t transfer to another account');
  } finally {
    app.unmount();
  }
});

it('does not advertise a cached pawn when the new check fails during registration', async () => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/login', name: 'login', component: LoginPage }],
  });
  await router.push('/login?claim=1&piece=1');
  useCollection().preview = { userId: player.id, gameId: 8 };
  let fail!: (e: Error) => void;
  requests.post.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
  const root = document.createElement('div');
  const app = createApp(LoginPage).use(instance).use(router);
  app.mount(root);
  try {
    expect(root.querySelector('.claim-summary')).not.toBeNull();
    expect(root.textContent).toContain('историю партий');
    expect(root.querySelector('.keepsake')).toBeNull();
    fail(new Error('offline'));
    await vi.waitFor(() => expect(useCollection().preview).toBeNull());
    expect(root.querySelector('.keepsake')).toBeNull();
    expect(root.querySelector('#username')).not.toBeNull();
  } finally {
    app.unmount();
  }
});

it.each([
  { watched: true, account: 5, expectSeen: true },
  { watched: false, account: 5, expectSeen: false },
  { watched: true, account: 6, expectSeen: false },
])(
  'acknowledges only a watched bronze pawn and only for the same player ($watched, $account)',
  async ({ watched, account, expectSeen }) => {
    const store = useCollection();
    await store.playScene([pawn], () => {}, 'guest');
    if (watched) requests.show.mock.calls[0][2].onShown(pawn);
    expect(requests.post).not.toHaveBeenCalled();
    useAuthStore().user = { ...player, id: account, isGuest: false };
    requests.get.mockResolvedValue({ userId: account, pending: awards, season: null });
    await store.refresh();
    expect(requests.post).toHaveBeenCalledTimes(expectSeen ? 1 : 0);
    if (expectSeen) expect(requests.post).toHaveBeenCalledWith('/api/collection/seen', { id: 1, grade: 1 });
    expect(store.mine?.pending).toEqual(expectSeen ? awards.slice(1) : awards);
  },
);
