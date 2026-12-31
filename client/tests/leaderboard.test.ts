// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createApp, nextTick, type App } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import LeaderboardPage from '../src/pages/LeaderboardPage.vue';

const mock = vi.hoisted(() => ({ get: vi.fn(), locale: 'ru' }));
vi.mock('../src/api/rest', () => ({ api: mock }));
vi.mock('../src/stores/i18n', () => ({ useI18n: () => mock }));
vi.mock('../src/composables/useSeo', () => ({ usePageSeo: vi.fn() }));

let app: App;
let root: HTMLElement;
const button = (selector: string) => root.querySelector<HTMLButtonElement>(selector)!;
const current = () => root.querySelector('[aria-current=page]')?.textContent;
const request = () => new URL(mock.get.mock.lastCall![0], 'http://localhost').searchParams;
const response = (mode = 'all', page = 1, rank = 1) => ({
  mode, page, total: 201, pageSize: 100,
  leaderboard: [{ rank, username: 'Test' + rank, userId: rank, totalGames: 45, unarchivedGames: 31, wins: 7, draws: 0, losses: 38 }],
});
async function mount() {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:pathMatch(.*)*', component: LeaderboardPage }] });
  root = document.createElement('div');
  document.body.append(root);
  app = createApp(LeaderboardPage);
  app.use(router).mount(root);
  await nextTick();
  await nextTick();
}
beforeEach(() => {
  mock.locale = 'ru';
  mock.get.mockReset().mockImplementation(async (url: string) => {
    const q = new URL(url, 'http://localhost').searchParams;
    const page = Number(q.get('page'));
    return response(q.get('mode')!, page, (page - 1) * 100 + 1);
  });
});
afterEach(() => { app.unmount(); root.remove(); });

it('uses API ranks, resets pages on sort and mode changes and clears a hidden Elo sort', async () => {
  await mount();
  expect(button('[aria-label="Предыдущая страница"]').disabled).toBe(true);
  button('[aria-label="Страница 3"]').click();
  await vi.waitFor(() => expect(current()).toBe('3'));
  expect(root.textContent).toContain('201 из 201');
  expect(button('[aria-label="Следующая страница"]').disabled).toBe(true);
  mock.get.mockResolvedValueOnce(response('all', 1, 167));
  button('th:nth-child(2) button').click();
  await vi.waitFor(() => expect(current()).toBe('1'));
  expect(root.querySelector('td')?.textContent).toBe('167');
  expect(request().get('sort')).toBe('username');
  expect(request().get('direction')).toBe('asc');
  button('th:nth-child(2) button').click();
  expect(request().get('direction')).toBe('desc');
  button('[aria-label="Страница 2"]').click();
  await vi.waitFor(() => expect(current()).toBe('2'));
  button('.rating-tabs button:nth-child(2)').click();
  await vi.waitFor(() => expect(current()).toBe('1'));
  expect(request().get('mode')).toBe('team');
  expect(root.querySelector('.rating-cell strong')?.textContent).toBe('—');
  button('th:nth-child(3) button').click();
  expect(request().get('sort')).toBe('rating');
  button('.rating-tabs button:first-child').click();
  await vi.waitFor(() => expect(request().get('sort')).toBe('rank'));
  expect(request().get('direction')).toBe('asc');
});

it('ignores late success and failure after another mode or page wins', async () => {
  let resolve!: (data: unknown) => void;
  let reject!: (err: Error) => void;
  mock.get.mockReturnValueOnce(new Promise(r => { resolve = r; }));
  await mount();
  expect(root.textContent).toContain('Загрузка');
  button('.rating-tabs button:nth-child(2)').click();
  await vi.waitFor(() => expect(current()).toBe('1'));
  resolve(response('all', 2, 199));
  await nextTick();
  expect(root.textContent).not.toContain('Test199');
  mock.get.mockReturnValueOnce(new Promise((_, fail) => { reject = fail; }));
  button('[aria-label="Страница 2"]').click();
  await nextTick();
  expect(root.querySelector('tbody tr')).toBeNull();
  button('[aria-label="Страница 3"]').click();
  await vi.waitFor(() => expect(current()).toBe('3'));
  reject(new Error('old failure'));
  await nextTick();
  expect(root.querySelector('[role=alert]')).toBeNull();
  expect(root.querySelector('td')?.textContent).toBe('201');
});

it('retries the same page in English and handles an empty or clamped response', async () => {
  mock.locale = 'en';
  await mount();
  mock.get.mockRejectedValueOnce(new Error('offline'));
  button('[aria-label="Next page"]').click();
  await vi.waitFor(() => expect(root.textContent).toContain('Try again'));
  expect(root.querySelector('tbody')).toBeNull();
  mock.get.mockResolvedValueOnce({ ...response(), total: 1 });
  button('[role=alert] button').click();
  await vi.waitFor(() => expect(root.textContent).toContain('Total players 1'));
  expect(request().get('page')).toBe('2');
  expect(root.querySelector('nav')).toBeNull();
  mock.get.mockResolvedValueOnce({ ...response('team'), total: 0, leaderboard: [] });
  button('.rating-tabs button:nth-child(2)').click();
  await vi.waitFor(() => expect(root.textContent).toContain('No results in this mode yet.'));
  expect(root.querySelector('table')).toBeNull();
});

it('uses the same filters and results in the compact standings', async () => {
  await mount();
  const [mode, sort] = Array.from(root.querySelectorAll<HTMLSelectElement>('.mobile-filters select'));
  mode.value = 'team';
  mode.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(request().get('mode')).toBe('team'));
  expect(root.querySelector('.games strong')?.textContent).toBe('45');
  expect(root.querySelector('.archived')?.textContent).toContain('14');
  sort.value = 'totalGames';
  sort.dispatchEvent(new Event('change'));
  expect(request().get('sort')).toBe('totalGames');
  expect(request().get('direction')).toBe('desc');
  button('.mobile-filters button').click();
  expect(request().get('direction')).toBe('asc');
});
