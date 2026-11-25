// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const harness = vi.hoisted(() => ({
  ready: vi.fn(),
  mount: vi.fn((selector: string) => { document.querySelector(selector)!.textContent = 'Mounted home'; }),
  use: vi.fn(),
}));
vi.mock('vue', () => ({ createApp: () => {
  const app = { use: harness.use.mockReturnThis(), mount: harness.mount };
  return app;
} }));
vi.mock('pinia', () => ({ createPinia: () => ({}) }));
vi.mock('../src/App.vue', () => ({ default: {} }));
vi.mock('../src/router', () => ({ router: { isReady: harness.ready } }));

beforeEach(() => {
  vi.resetModules();
  harness.use.mockClear();
  harness.mount.mockClear();
  harness.ready.mockReset();
  document.body.innerHTML = '<div id="app"><main>Readable prerender</main></div>';
});
afterEach(() => { history.replaceState(null, '', '/'); });

describe('initial public shell', () => {
  it('leaves the crawlable home in place while the initial route chunk loads', async () => {
    let ready!: () => void;
    harness.ready.mockReturnValue(new Promise<void>(resolve => { ready = resolve; }));
    history.replaceState(null, '', '/?lang=en&action=quick&mode=double');

    await import('../src/main');
    expect(harness.ready).toHaveBeenCalledOnce();
    expect(harness.mount).not.toHaveBeenCalled();
    expect(document.querySelector('#app')!.textContent).toBe('Readable prerender');

    ready();
    await Promise.resolve();
    expect(harness.mount.mock.calls).toEqual([['#app']]);
  });

  it('mounts game routes immediately', async () => {
    history.replaceState(null, '', '/game/99');
    await import('../src/main');
    expect(harness.ready).not.toHaveBeenCalled();
    expect(harness.mount.mock.calls).toEqual([['#app']]);
  });
});
