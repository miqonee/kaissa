// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import { createPinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { MultiChess, type GameState, type MultiMode } from 'shared';
import MultiGamePage from '../src/pages/MultiGamePage.vue';
import multiGameSource from '../src/pages/MultiGamePage.vue?raw';
import { useAuthStore } from '../src/stores/auth';
import { useI18n } from '../src/stores/i18n';
const wire = vi.hoisted(() => ({ emit: vi.fn() }));
const preview = vi.hoisted(() => vi.fn().mockResolvedValue(null));
vi.mock('../src/api/socket', () => ({ getSocket: () => ({ emit: wire.emit, on: vi.fn(), off: vi.fn() }), onSocketResync: () => () => {}, resetSocket: vi.fn() }));
vi.mock('../src/api/rest', () => ({
  api: { get: vi.fn().mockResolvedValue({}) },
  accountApi: () => ({ post: preview, get: vi.fn().mockResolvedValue({ phase: 'waiting', joined: 0, total: 4 }) }),
}));
vi.mock('../src/composables/useSeo', () => ({ usePageSeo: vi.fn() }));
vi.mock('../src/utils/analytics', () => ({ trackGoal: vi.fn() }));
vi.mock('../src/components/MultiBoard.vue', async () => {
 const { h } = await import('vue');
 return { default: { props: ['viewerSeat', 'myTurn'], setup: (p: any) => () => h('div', { class: 'test-board', 'data-seat': p.viewerSeat, 'data-can-move': p.myTurn }) } };
});
let app: App, root: HTMLElement;
async function mount(mode: MultiMode, id = 99, moveTotal = 0, finished = false) {
 const count = mode === 'three-player' ? 3 : 4;
 const snapshot = new MultiChess(mode).snapshot();
 // Representative server history tail with authoritative global ply indexes.
 if (moveTotal > 0) snapshot.moveLog = Array.from({ length: moveTotal }, (_, i) => ({
  ply: 101 + i, seat: i % 4, role: 'p', from: 'm2', to: 'm4',
 }));
 const state = { gameId: 1, mode, status: 'active', moveNumber: snapshot.moveLog.at(-1)?.ply ?? 0, startedAt: Date.now(), timeControl: { initialMs: 300000, incrementMs: 0 }, fens: [], chat: [],
 participants: Array.from({ length: count }, (_, seat) => ({ userId: seat + 1, username: `Player ${seat}`, seat, boardIndex: seat, team: seat % 2 + 1, ratingBefore: 1500 })),
 multi: { snapshot, clocksMs: Array(count).fill(300000), clockActiveSeat: 0, legalMoves: {} },
 } as unknown as GameState;
 if (finished) {
   Object.assign(state, { status: 'finished', result: 'ffa', reason: 'last-standing', ratingKind: 'guest' });
   Object.assign(state.participants[0], { place: 1, isGuest: true, guestRatingBefore: 1200, guestRatingAfter: 1208 });
 }
 const blank = { render: () => null };
 const router = createRouter({ history: createMemoryHistory(), routes: [
   { path: '/game/:id', component: blank },
   { path: '/players/:username', component: blank },
   { path: '/login', name: 'login', component: blank },
   { path: '/rules/double', component: blank },
   { path: '/', component: blank },
 ] });
 await router.push('/game/1');
 app = createApp({ render: () => h(MultiGamePage, { initialState: state }) });
 const pinia = createPinia(); app.use(pinia).use(router);
 useAuthStore(pinia).user = { id, username: 'User', isGuest: true } as any;
 app.mount(root); await nextTick();
}
beforeEach(() => { wire.emit.mockClear(); root = document.createElement('div'); document.body.appendChild(root); vi.stubGlobal('requestAnimationFrame', () => 1); vi.stubGlobal('cancelAnimationFrame', vi.fn()); });
afterEach(() => { app?.unmount(); root.remove(); vi.unstubAllGlobals(); });
describe('multiplayer layout controls', () => {
 it.each([true, false])('keeps standings first and rematch available with a guest pawn offer (%s)', async offered => {
  preview.mockResolvedValueOnce(offered ? { userId: 1, gameId: 1 } : null);
  await mount('four-player', 1, 0, true);
  const prompt = offered ? '.keepsake.result' : '.guest-notice.compact';
  await vi.waitFor(() => expect(root.querySelector('.result-modal .match-card + ' + prompt)).not.toBeNull());
  expect(root.querySelector('.match-card')?.textContent).toContain('1200 → 1208');
  expect(root.querySelector('.modal-foot .rematch-action button')).not.toBeNull();
  if (!offered) {
   expect(root.querySelector(prompt)?.textContent).toContain('отдельно от публичного рейтинга');
   useI18n().setLocale('en', false);
   await nextTick();
   expect(root.querySelector(prompt)?.textContent).toContain('separately from your public rating');
   const link = root.querySelector<HTMLAnchorElement>(prompt + ' a')!;
   expect(link.classList.contains('primary')).toBe(false);
   const params = new URL(link.href).searchParams;
   expect(params.get('claim')).toBe('1');
   expect(params.get('lang')).toBe('en');
   expect(params.get('redirect')).toBe('/game/1');
  }
 });
 it.each(['double', 'three-player', 'four-player'] as MultiMode[])('spectator can select each seat in %s without game actions', async mode => {
  await mount(mode);
  const select = root.querySelector<HTMLSelectElement>('.spectator-view select')!;
  expect(select.options.length).toBe(mode === 'three-player' ? 3 : 4);
  for (let seat = 0; seat < select.options.length; seat++) {
   select.value = String(seat); select.dispatchEvent(new Event('change')); await nextTick();
   expect(root.querySelector('.test-board')?.getAttribute('data-seat')).toBe(String(seat));
   expect(root.querySelector('.test-board')?.getAttribute('data-can-move')).toBe('false');
  }
  expect(root.querySelector('.seat-actions')).toBeNull();
  expect(root.querySelector('.topbar-right .danger')).toBeNull();
 });
 it('puts recent Double moves after the board and keeps the original ply numbers', async () => {
  await mount('double', 99, 16);
  const moves = root.querySelector('.spectator-moves')!;
  expect(moves.previousElementSibling?.classList.contains('multi-arena')).toBe(true);
  expect(moves.querySelectorAll('li')).toHaveLength(12);
  expect(moves.querySelector('li')?.textContent).toContain('105.');
  expect(moves.textContent).toContain('116.');
  expect(moves.textContent).toContain('Сыграно: 116');
  expect(moves.querySelector('[aria-label="Жёлтые"]')).not.toBeNull();
 });
 it('does not add the spectator move strip to the player or other formats', async () => {
  await mount('three-player', 99, 1);
  expect(root.querySelector('.spectator-moves')).toBeNull();
 });
 it.each([1, 2, 3, 4])('surrender is in player %s own card and needs confirmation', async id => {
  await mount('double', id);
  expect(root.querySelector('.spectator-view')).toBeNull();
  expect(root.querySelector('.spectator-moves')).toBeNull();
  expect(root.querySelectorAll('.seat-actions')).toHaveLength(1);
  expect(root.querySelector('.seat-actions')?.closest('.seat-card')?.textContent).toContain(`Player ${id - 1}`);
  expect(root.querySelector('.topbar-right .danger')).toBeNull();
  const button = root.querySelector<HTMLButtonElement>('.seat-actions .danger')!;
  button.click(); await nextTick();
  expect(wire.emit.mock.calls.some(call => call[0] === 'game:resign')).toBe(false);
  button.click(); await nextTick();
  expect(wire.emit).toHaveBeenCalledWith('game:resign', 1);
 });
 it('cancelling confirmation needs two clicks again', async () => {
  await mount('double', 1);
  root.querySelector<HTMLButtonElement>('.seat-actions .danger')!.click(); await nextTick();
  root.querySelector<HTMLButtonElement>('.seat-actions .ghost')!.click(); await nextTick();
  root.querySelector<HTMLButtonElement>('.seat-actions .danger')!.click(); await nextTick();
  expect(wire.emit.mock.calls.some(call => call[0] === 'game:resign')).toBe(false);
 });
 it('keeps the Double actions menu outside the clipping panel and opens bottom menus upwards', () => {
  // jsdom has no layout engine: assert the exact CSS regression contracts.
  expect(multiGameSource).toContain('.board-stage.double .seat-card { overflow: visible; }');
  expect(multiGameSource).toContain('.board-stage.double .seat-card:has(.seat-actions[open]) { z-index: 30; }');
  expect(multiGameSource).toContain('.double .pos-bottom-right .seat-actions-menu { top: auto; bottom: calc(100% + 4px); }');
 });
 it('opens actions without surrendering and resets confirmation on close and Escape', async () => {
  await mount('double', 1);
  const details = root.querySelector<HTMLDetailsElement>('.seat-actions')!;
  const summary = details.querySelector('summary')!;
  summary.click(); await nextTick();
  expect(details.open).toBe(true);
  expect(wire.emit.mock.calls.some(call => call[0] === 'game:resign')).toBe(false);
  const resignButton = details.querySelector<HTMLButtonElement>('.danger')!;
  resignButton.click(); await nextTick();
  // Native toggle is asynchronous: a delayed opening event must not disarm it.
  details.dispatchEvent(new Event('toggle')); await nextTick();
  expect(resignButton.textContent).toContain('Подтвердить');
  details.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  details.dispatchEvent(new Event('toggle')); await nextTick();
  expect(details.open).toBe(false);
  summary.click(); details.dispatchEvent(new Event('toggle')); await nextTick();
  expect(resignButton.textContent).not.toContain('Подтвердить');
  resignButton.click(); await nextTick();
  expect(wire.emit.mock.calls.some(call => call[0] === 'game:resign')).toBe(false);
  resignButton.click(); await nextTick();
  expect(wire.emit).toHaveBeenCalledWith('game:resign', 1);
 });

});
