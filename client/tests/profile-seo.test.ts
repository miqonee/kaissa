// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { createApp, nextTick, type App } from 'vue';
import { createPinia, disposePinia, type Pinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import ProfilePage from '../src/pages/ProfilePage.vue';
import { DEFAULT_OG_IMAGE } from '../src/composables/useSeo';
import { useI18n } from '../src/stores/i18n';

const get = vi.hoisted(() => vi.fn());
vi.mock('../src/api/rest', () => ({ api: { get }, accountApi: vi.fn(), ApiError: class extends Error {} }));
vi.mock('../src/collection/ProfileShowcase.vue', () => ({ default: { render: () => null } }));
vi.mock('../src/collection/CabinetDialog.vue', () => ({ default: { methods: { open: vi.fn() }, render: () => null } }));

let app: App, pinia: Pinia;
const url = 'https://duochess.ru/players/Player';
const player = { id: 8, username: 'Player', wins: 0, draws: 0, losses: 0, createdAt: '2025-01-03T11:00:00Z' };
const payload = { user: player, ratingHistory: [], recentGames: [], completedGames: 2, completedWins: 1 };
const collection = { userId: 8, pieces: [{ id: 1, grade: 2 }], pinned: [1] };
const meta = (key: string) => document.querySelector(`meta[${key.startsWith('og:') ? 'property' : 'name'}="${key}"]`)?.getAttribute('content');
const canonical = () => document.querySelector('link[rel="canonical"]')?.getAttribute('href');

async function mount(query = '') {
  const router = createRouter({ history: createMemoryHistory(), routes: [
    { path: '/players/:username', component: ProfilePage },
    { path: '/:pathMatch(.*)*', component: { render: () => null } },
  ] });
  await router.push('/players/Player' + query);
  pinia = createPinia();
  app = createApp(ProfilePage).use(pinia).use(router);
  app.mount(document.createElement('main'));
}

afterEach(() => {
  app?.unmount();
  disposePinia(pinia);
  document.head.replaceChildren();
  get.mockReset();
});

it('preserves the server preview while loading and localizes the public card even for a missing piece', async () => {
  document.head.innerHTML = `<link rel="canonical" href="${url}"><meta property="og:image" content="initial">`;
  let resolve!: (row: typeof collection) => void;
  get.mockResolvedValueOnce(payload).mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
  await mount('?piece=16');
  await vi.waitFor(() => expect(get).toHaveBeenCalledWith('/api/collection/player/8'));
  expect(meta('og:image')).toBe('initial');
  resolve(collection);
  await vi.waitFor(() => expect(meta('og:image')).toBe(url + '/card.jpg?v=1-2-1-1-1-2'));
  expect(meta('og:image:alt')).toContain('2 партии, 1 победа');
  expect(meta('og:url')).toBe(url);
  expect(meta('og:title')).toBe('Player — профиль игрока');
  expect(meta('og:description')).toBe('2 партии · 1 победа · 1 из 16 фигурок');
  expect(canonical()).toBe(url);
  useI18n().setLocale('en', false);
  await nextTick();
  expect(meta('og:image')).toBe(url + '/card.en.jpg?v=1-2-1-1-1-2');
  expect(meta('twitter:image')).toBe(meta('og:image'));
  expect(meta('twitter:image:alt')).toContain('2 games, 1 win');
  expect(meta('twitter:image:alt')).toBe(meta('og:image:alt'));
  expect(meta('og:image:type')).toBe('image/jpeg');
  expect(meta('og:image:width')).toBe('1200');
  expect(meta('og:image:height')).toBe('630');
  expect(meta('og:url')).toBe(url + '?lang=en');
  expect(meta('og:title')).toBe('Player — player profile');
  expect(meta('twitter:description')).toBe('2 games · 1 win · 1 of 16 pieces');
  expect(canonical()).toBe(meta('og:url'));
});

it('uses the dedicated trophy for an earned piece without changing the canonical', async () => {
  get.mockResolvedValueOnce(payload).mockResolvedValueOnce(collection);
  await mount('?piece=1');
  await vi.waitFor(() => expect(meta('og:image')).toBe('https://duochess.ru/collection/v1/social/01-2.jpg'));
  expect(meta('og:url')).toBe(url + '?piece=1');
  expect(canonical()).toBe(url);
});

it('still gives a new player a card with no awards or matches', async () => {
  get.mockResolvedValueOnce({ ...payload, completedGames: 0, completedWins: 0 })
    .mockResolvedValueOnce({ userId: 8, pieces: [], pinned: [] });
  await mount();
  await vi.waitFor(() => expect(meta('og:image')).toBe(url + '/card.jpg?v=1-0-0-0'));
});

it.each(['isGuest', 'isBot'])('keeps the generic image when %s is set', async (flag) => {
  get.mockResolvedValueOnce({ ...payload, user: { ...player, [flag]: true } });
  await mount('?piece=1');
  await vi.waitFor(() => expect(meta('robots')).toBe('noindex, follow'));
  expect(get).toHaveBeenCalledTimes(1);
  expect(meta('og:image')).toBe(DEFAULT_OG_IMAGE);
  expect(meta('twitter:image')).toBe(DEFAULT_OG_IMAGE);
  expect(document.getElementById('kaissa-schema')).toBeNull();
});
