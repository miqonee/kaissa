// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPinia, disposePinia, setActivePinia, type Pinia } from 'pinia';
import { createApp, nextTick } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import { useAuthStore } from '../src/stores/auth';
import { useI18n } from '../src/stores/i18n';
import { pieceInfo, type Piece } from '../src/collection/catalog';
import { useCollection } from '../src/collection/store';
import PrizeNotice from '../src/collection/PrizeNotice.vue';

const scene = vi.hoisted(() => ({ show: vi.fn(), close: vi.fn() }));
const post = vi.hoisted(() => vi.fn());
vi.mock('../src/collection/scene.js', () => ({ default: scene }));
vi.mock('../src/api/rest', () => ({ accountApi: () => ({ post }), ApiError: class extends Error {} }));
vi.mock('../src/api/socket', () => ({ resetSocket: vi.fn() }));

let pinia: Pinia;
const pending = [
  { id: 1, grade: 1, gameId: 8 },
  { id: 1, grade: 2, gameId: 72 },
  { id: 3, grade: 1, gameId: 72 },
];
const awards = pending.map((a) => pieceInfo(a, false));
const season = { year: 2026, step: 2, hidden: false, now: 100, expires: 200 };

beforeEach(() => {
  pinia = createPinia();
  setActivePinia(pinia);
  useAuthStore().user = {
    id: 5, username: 'rook', rating: 1200, wins: 1, losses: 24, draws: 0, createdAt: '', isAdmin: false,
  };
  useCollection().mine = {
    userId: 5, pinned: [], pieces: [], moves: 70, unarchivedGames: 0, pending, season,
  };
});

afterEach(() => {
  disposePinia(pinia);
  vi.clearAllMocks();
});

it('cancels the loading ceremony even if the player immediately closes the year review', async () => {
  const store = useCollection();
  const loading = store.watchPrizes(awards, vi.fn());
  store.openYear();
  expect(store.yearOpen).toBe(true);
  store.yearOpen = false;
  await loading;
  expect(scene.show).not.toHaveBeenCalled();
  expect(post).not.toHaveBeenCalled();
  expect(store.mine?.pending).toEqual(pending);
});

it('lets the later action win in both directions without dismissing or acknowledging either offer', async () => {
  const store = useCollection();
  const done = vi.fn();
  store.openYear();
  const loading = store.watchPrizes(awards, done);
  expect(store.yearOpen).toBe(false);
  await loading;
  const [, finish, { onShown }] = scene.show.mock.calls[0];
  store.openYear();
  expect(scene.close).toHaveBeenCalledOnce();
  expect(store.yearOpen).toBe(true);
  onShown(awards[0]);
  finish();
  expect(post).not.toHaveBeenCalled();
  expect(done).not.toHaveBeenCalled();
  expect(store.mine?.season).toEqual(season);
});

it('counts all levels, names each piece once and plays the complete queue in order', async () => {
  const router = createRouter({ history: createMemoryHistory(), routes: [
    { path: '/', component: { render: () => null } },
  ] });
  await router.push('/');
  const root = document.createElement('div');
  const app = createApp(PrizeNotice, { place: 'header' }).use(pinia).use(router);
  app.mount(root);
  try {
    const button = root.querySelector('button')!;
    expect(button.getAttribute('aria-label')).toBe('3 новые награды. «Путь пешки», «Победный счёт». Смотреть награждение');
    expect(button.querySelector('.compact-label')?.textContent).toBe('3');
    expect(button.querySelectorAll('img')).toHaveLength(2);
    useI18n().setLocale('en', false);
    await nextTick();
    expect(button.getAttribute('aria-label')).toContain('3 new awards');
    button.click();
    await vi.waitFor(() => expect(scene.show).toHaveBeenCalledOnce());
    const [queue, , { onShown }] = scene.show.mock.calls[0];
    expect(queue.map(({ id, grade }: Piece) => [id, grade])).toEqual([[1, 1], [1, 2], [3, 1]]);
    onShown(queue[0]);
    onShown(queue[2]);
    await vi.waitFor(() => expect(button.getAttribute('aria-label')).toContain('New level'));
    expect(button.querySelector('.compact-label')?.textContent).toBe('1');
    onShown(queue[1]);
    await vi.waitFor(() => expect(root.querySelector('button')).toBeNull());
    expect(post).toHaveBeenCalledTimes(3);
  } finally {
    app.unmount();
  }
});
