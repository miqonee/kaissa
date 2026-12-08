// @vitest-environment jsdom
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

const origin = 'https://duochess.ru';
const auth = vi.hoisted(() => ({ checked: true, user: null as null | { isGuest: boolean }, check: vi.fn(), ensureGuest: vi.fn() }));
const locale = vi.hoisted(() => ({
  locale: 'ru',
  setLocale: (next: string) => { locale.locale = next; },
}));
vi.mock('../src/stores/auth', () => ({ useAuthStore: () => auth }));
vi.mock('../src/stores/i18n', () => ({ useI18n: () => locale }));
vi.mock('vue-router', async importOriginal => {
  const router = await importOriginal<typeof import('vue-router')>();
  return { ...router, createWebHistory: router.createMemoryHistory };
});

async function boot(path: string) {
  vi.resetModules();
  const realWindow = window;
  const url = new URL(path, origin);
  const assign = vi.fn();
  const replace = vi.fn();
  const fakeWindow = Object.create(realWindow);
  Object.defineProperties(fakeWindow, {
    location: { value: Object.assign(url, { assign, replace }), configurable: true },
    scrollTo: { value: vi.fn() },
  });
  vi.stubGlobal('window', fakeWindow);
  const { router } = await import('../src/router');
  return { router, assign, replace };
}

const invite = '/lobby/QAINVITEONLY?lang=en';

beforeEach(() => {
  const append = document.head.appendChild.bind(document.head);
  vi.spyOn(document.head, 'appendChild').mockImplementation(node => {
    if (node instanceof HTMLScriptElement && node.src.includes('mc.yandex.ru/')) return node;
    return append(node);
  });
  locale.locale = 'ru';
  auth.user = null;
  auth.ensureGuest.mockReset().mockImplementation(async () => { auth.user = { isGuest: true }; });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.querySelectorAll('script[src*="mc.yandex.ru"]').forEach(node => node.remove());
});

describe('analytics privacy and navigation', () => {
  it('keeps public SPA views, but passes the unchanged invite to a new document without committing it to router history', async () => {
    const { router, assign, replace } = await boot('/about');
    await router.push('/about');
    await router.push('/rules/duo');
    expect(router.currentRoute.value.fullPath).toBe('/rules/duo');
    expect(assign).not.toHaveBeenCalled();
    await router.push(invite);
    expect(assign).toHaveBeenCalledOnce();
    expect(assign).toHaveBeenLastCalledWith(invite);
    expect(replace).not.toHaveBeenCalled();
    expect(router.currentRoute.value.fullPath).toBe('/rules/duo');
  });

  it('keeps a clean home transition between locales but leaves the click map behind on other pages', async () => {
    const { router, assign } = await boot('/');
    await router.push('/');
    await router.push('/?lang=en');
    expect(router.currentRoute.value.fullPath).toBe('/?lang=en');
    expect(assign).not.toHaveBeenCalled();
    await router.push('/rules/duo');
    expect(assign).toHaveBeenCalledOnce();
    expect(assign).toHaveBeenLastCalledWith('/rules/duo?lang=en');
    expect(router.currentRoute.value.fullPath).toBe('/?lang=en');
  });

  it('keeps failed guest login and the original redirect in the same private document', async () => {
    const { router, assign, replace } = await boot(invite);
    auth.ensureGuest.mockRejectedValueOnce(new Error('fixture transient failure'));
    await router.push(invite);
    expect(router.currentRoute.value.name).toBe('login');
    expect(router.currentRoute.value.query.redirect).toBe(invite);
    expect(router.currentRoute.value.query.guestError).toBe('1');
    await auth.ensureGuest();
    await router.push(String(router.currentRoute.value.query.redirect));
    await router.push('/game/721?lang=en');
    expect(router.currentRoute.value.fullPath).toBe('/game/721?lang=en');
    router.back();
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe(invite));
    router.forward();
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/game/721?lang=en'));
    expect(assign).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    await router.push('/');
    expect(assign).toHaveBeenCalledWith('/?lang=en');
    expect(router.currentRoute.value.fullPath).toBe('/game/721?lang=en');
  });

  it('reuses the established guest on the new lobby document, not a second guest', async () => {
    const { router } = await boot(invite);
    auth.user = { isGuest: true };
    await router.push(invite);
    expect(router.currentRoute.value.fullPath).toBe(invite);
    expect(auth.ensureGuest).not.toHaveBeenCalled();
  });

  it('preserves a public quick CTA and uses one boundary navigation to the lobby', async () => {
    const cta = '/?action=quick&mode=team';
    const { router, assign } = await boot(cta);
    await router.push(cta);
    expect(router.currentRoute.value.query).toEqual({ action: 'quick', mode: 'team' });
    await router.push('/lobby/quick-fixture');
    expect(assign).toHaveBeenCalledOnce();
    expect(assign).toHaveBeenCalledWith('/lobby/quick-fixture');
    expect(router.currentRoute.value.fullPath).toBe(cta);
  });

  it('uses replace for an initial private route redirected to public instead of leaving a back-loop entry', async () => {
    const { router, assign, replace } = await boot('/admin');
    auth.user = { isGuest: true };
    await router.push('/admin');
    expect(assign).not.toHaveBeenCalled();
    expect(replace).toHaveBeenCalledOnce();
    expect(replace).toHaveBeenCalledWith('/');
  });
});
