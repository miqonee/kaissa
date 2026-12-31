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

  it('keeps the guide open if the visitor expanded it before mount', async () => {
    const guide = '<details class="home-guide-disclosure"><summary>Rules</summary></details>';
    const root = document.querySelector('#app')!;
    root.innerHTML = guide;
    harness.mount.mockImplementationOnce(() => { root.innerHTML = guide; });
    let ready!: () => void;
    harness.ready.mockReturnValue(new Promise<void>(resolve => { ready = resolve; }));
    await import('../src/main');
    root.querySelector('summary')!.click();
    ready();
    await Promise.resolve();
    expect(harness.mount).toHaveBeenCalledOnce();
    expect(root.querySelector('details')!.open).toBe(true);
  });

  it('keeps the static guide available if the home chunk fails', async () => {
    const root = document.querySelector('#app')!;
    root.innerHTML = '<div class="home-preview starting"><details><summary>Rules</summary></details></div>';
    harness.ready.mockRejectedValueOnce(new Error('Home unavailable'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await import('../src/main');
      expect(harness.mount).not.toHaveBeenCalled();
      expect(root.querySelector('.starting')).toBeNull();
      expect(root.querySelector('summary')?.textContent).toBe('Rules');
    } finally {
      log.mockRestore();
    }
  });

  it('mounts game routes immediately', async () => {
    history.replaceState(null, '', '/game/99');
    await import('../src/main');
    expect(harness.ready).not.toHaveBeenCalled();
    expect(harness.mount.mock.calls).toEqual([['#app']]);
  });
});
