// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createApp, nextTick, type App } from 'vue';
import YearCards from '../src/collection/YearCards.vue';
import CabinetDialog from '../src/collection/CabinetDialog.vue';
import { trackUsage } from '../src/collection/usage';

const f = vi.hoisted(() => ({
  post: vi.fn(), get: vi.fn(), render: vi.fn(), share: vi.fn(),
  user: { id: 100, username: 'test' },
  store: { clubYear: 2026, uid: 100, mine: { season: { step: 0 } }, saveYear: vi.fn() },
}));
vi.mock('../src/api/rest', () => ({ accountApi: () => f }));
vi.mock('../src/stores/auth', () => ({ useAuthStore: () => ({ user: f.user }) }));
vi.mock('../src/stores/i18n', () => ({ useI18n: () => ({ locale: 'ru', localizedPage: (p: string) => p }) }));
vi.mock('../src/collection/store', () => ({ useCollection: () => f.store }));
vi.mock('../src/collection/yearArt', () => ({ renderCard: f.render }));
vi.mock('../src/collection/ShareCard.vue', () => ({ default: { render: () => null } }));

const year = 2026;
const review = { year, games: 5, moves: 33, recordedGames: 5, activeDays: 2, hours: Array(24).fill(0),
  titles: [], wins: 2, teamGames: 0, bestStreak: 1, knightPasses: 0, duo: null, rating: null };
const personal = { year, deck: 'personal', multiple: true };
let app: App | undefined;
const root = document.createElement('main');
function click(selector: string) { root.querySelector<HTMLButtonElement>(selector)!.click(); }
function events() { return f.post.mock.calls.map(([, body]) => body); }
async function loaded() {
  await vi.waitFor(() => expect(root.querySelector('.art canvas')).toBeTruthy());
}
beforeEach(() => {
  f.user.id++;
  f.store.uid = f.user.id;
  f.store.mine.season.step = 0;
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true, value(this: HTMLDialogElement) { this.open = true; },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true, value(this: HTMLDialogElement) { this.open = false; },
  });
  f.render.mockImplementation(async () => {
    const canvas = document.createElement('canvas');
    canvas.toBlob = cb => cb(new Blob(['fixture'], { type: 'image/png' }));
    return canvas;
  });
  f.get.mockResolvedValue(review);
  f.post.mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { canShare: () => true, share: f.share });
  document.body.append(root);
});
afterEach(() => {
  app?.unmount();
  app = undefined;
  root.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetAllMocks();
  sessionStorage.clear();
});

it('counts only a manually opened owner dialog, once per player even after a second click', async () => {
  for (const mine of [false, true]) {
    app = createApp(CabinetDialog, { mine, pinned: [], pieces: [], total: 16, player: 'test' });
    app.component('RouterLink', { render: () => null });
    const instance = app.mount(root) as unknown as InstanceType<typeof CabinetDialog>;
    await instance.open();
    expect(events()).toEqual([]);
    const dialog = root.querySelector('dialog')!;
    dialog.close();
    for (let i = 0; i < 2; i++) {
      await instance.open(undefined, 'showcase');
      dialog.close();
    }
    expect(events()).toEqual(mine ? [{ event: 'collection_open' }] : []);
    app.unmount();
    app = undefined;
  }
});

it('does not count a failed or background render, middle page, cancelled share or a single card as last', async () => {
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  f.render.mockRejectedValueOnce(new Error('no canvas'));
  app = createApp(YearCards);
  app.mount(root);
  await vi.waitFor(() => expect(root.querySelector('[role=alert]')).toBeTruthy());
  expect(events()).toEqual([]);
  click('.message button');
  await loaded();
  expect(events()).toEqual([]);
  hidden.mockReturnValue(false);
  document.dispatchEvent(new Event('visibilitychange'));
  expect(events()).toEqual([{ ...personal, event: 'year_open' }]);
  click('nav button:nth-child(2)');
  await nextTick();
  await loaded();
  expect(events()).toHaveLength(1);
  click('nav button:last-child');
  await nextTick();
  await loaded();
  expect(events().at(-1)).toEqual({ ...personal, event: 'year_last' });
  f.share.mockRejectedValueOnce(new DOMException('cancelled', 'AbortError'));
  click('.share');
  await nextTick();
  expect(events()).toHaveLength(2);
  click('.share');
  await nextTick();
  expect(events().at(-1)).toEqual({ ...personal, event: 'year_share' });
  f.get.mockResolvedValueOnce({ year, games: 0, players: 0, moves: 0, humanMoves: 0, modes: [], record: null });
  click('.club-tab');
  await nextTick();
  await loaded();
  expect(events().slice(3)).toEqual([{ deck: 'club', year, event: 'year_open', multiple: false }]);
});

it('records a visible resumed final card in one request covering the opening too', async () => {
  f.store.mine.season.step = 5;
  app = createApp(YearCards);
  app.mount(root);
  await loaded();
  expect(events()).toEqual([{ ...personal, event: 'year_last' }]);
});

it('retries failures, coalesces in-flight requests and reports a multi-card upgrade once', async () => {
  f.post.mockRejectedValueOnce(new Error('offline'));
  const send = (multiple: boolean) => trackUsage(f.user.id, { ...personal, deck: 'club', event: 'year_open', multiple });
  await Promise.all([send(false), send(false)]);
  await send(false);
  await send(false);
  await send(true);
  await send(true);
  expect(events().map(e => e.multiple)).toEqual([false, false, true]);
});
