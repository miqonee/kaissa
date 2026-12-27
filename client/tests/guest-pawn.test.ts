// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia, disposePinia } from 'pinia';
import { useAuthStore } from '../src/stores/auth';
import { useCollection } from '../src/collection/store';
import { pieceInfo } from '../src/collection/catalog';

const requests = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), show: vi.fn() }));
vi.mock('../src/api/rest', () => ({ accountApi: () => requests, ApiError: class extends Error {} }));
vi.mock('../src/api/socket', () => ({ resetSocket: vi.fn() }));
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
