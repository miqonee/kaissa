// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createApp, nextTick } from 'vue';
import { createPinia, disposePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import App from '../src/App.vue';
import GameViewers from '../src/components/GameViewers.vue';
import { useAuthStore } from '../src/stores/auth';
import { useConnectionStore } from '../src/stores/connection';
import { useI18nStore } from '../src/stores/i18n';

const emit = vi.hoisted(() => vi.fn());
vi.mock('../src/api/socket', () => ({
  getSocket: () => ({ connected: false, on: vi.fn(), off: vi.fn(), timeout: () => ({ emit }) }),
}));

const trigger = () => document.querySelector<HTMLButtonElement>('.viewer-trigger')!;
const list = () => document.querySelector('.viewer-list');
let dispose: () => void;

beforeEach(async () => {
  emit.mockClear();
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  const router = createRouter({ history: createMemoryHistory(), routes: [
    { path: '/game/:id', name: 'game', component: GameViewers, props: { gameId: 7 } },
    { path: '/:pathMatch(.*)*', component: { render: () => null } },
  ] });
  const pinia = createPinia();
  useAuthStore(pinia).checked = true;
  await router.push('/game/7');
  const root = document.createElement('div');
  document.body.appendChild(root);
  const app = createApp(App).use(pinia).use(router);
  app.mount(root);
  dispose = () => { app.unmount(); disposePinia(pinia); root.remove(); };
});

afterEach(() => {
  dispose();
  vi.unstubAllGlobals();
});

it('keeps the footer after the game viewport, requests names on hover and cleans up on navigation', async () => {
  const connection = useConnectionStore();
  expect(document.querySelector('.game-viewport + .app-footer .footer-rules')).not.toBeNull();
  expect(trigger()).toBeNull();
  connection.viewers[7] = 3;
  await nextTick();
  expect(trigger().getAttribute('aria-label')).toBe('Зрители: 3');
  expect(emit).not.toHaveBeenCalled();
  const badge = trigger().parentElement!;
  badge.dispatchEvent(Object.assign(new Event('pointerenter'), { pointerType: 'mouse' }));
  await nextTick();
  expect(emit).toHaveBeenCalledWith('game:viewer-names', 7, expect.any(Function));
  emit.mock.calls[0][2](null, ['Alice']);
  await nextTick();
  expect(list()?.textContent).toContain('Alice');
  expect(list()?.textContent).toContain('Гости · 2');
  badge.dispatchEvent(Object.assign(new Event('pointerleave'), { pointerType: 'mouse' }));
  await nextTick();
  expect(list()).toBeNull();

  document.querySelector<HTMLAnchorElement>('.brand')!.click();
  await vi.waitFor(() => expect(document.querySelector('.game-viewport')).toBeNull());
  expect(document.querySelectorAll('.app-footer')).toHaveLength(1);
  expect(trigger()).toBeNull();
});

it('refreshes an open list, ignores out-of-order replies and hides it on disconnect', async () => {
  const connection = useConnectionStore();
  connection.viewers[7] = 1;
  await nextTick();
  trigger().click();
  await nextTick();
  connection.viewers[7] = 2;
  await nextTick();
  emit.mock.calls[1][2](null, ['Bob', 'Carol']);
  emit.mock.calls[0][2](null, ['Alice']);
  await nextTick();
  expect([...list()!.querySelectorAll('li')].map(li => li.textContent)).toEqual(['Bob', 'Carol']);
  connection.set('reconnecting');
  await nextTick();
  expect(list()).toBeNull();
  expect(trigger()).toBeNull();
});

it('handles zero viewers, keyboard dismissal, an unavailable list and a tap outside', async () => {
  const connection = useConnectionStore();
  useI18nStore().setLocale('en', false);
  connection.viewers[7] = 0;
  await nextTick();
  trigger().focus();
  await nextTick();
  expect(list()?.textContent).toContain('No spectators yet');
  expect(emit).not.toHaveBeenCalled();
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  await nextTick();
  expect(trigger().getAttribute('aria-expanded')).toBe('false');
  connection.viewers[7] = 1;
  await nextTick();
  trigger().click();
  await nextTick();
  emit.mock.calls[0][2](new Error('timeout'));
  await nextTick();
  expect(list()?.textContent).toContain('List unavailable');
  document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  await nextTick();
  expect(list()).toBeNull();
});
