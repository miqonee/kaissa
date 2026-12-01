// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, nextTick, type App } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import ShuffledChessPage from '../src/pages/ShuffledChessPage.vue';
import { useI18n } from '../src/stores/i18n';

let app: App | undefined;
let root: HTMLDivElement | undefined;
afterEach(() => { app?.unmount(); root?.remove(); });

describe('Shuffled chess landing', () => {
  it.each(['ru', 'en'] as const)('shows the supported formats and sends %s visitors to a preselected table', async (locale) => {
    const component = { render: () => null };
    const router = createRouter({ history: createMemoryHistory(), routes: [
      { path: '/', component },
      { path: '/play/shuffled-chess', component },
    ] });
    await router.push('/play/shuffled-chess' + (locale === 'en' ? '?lang=en' : ''));
    const pinia = createPinia();
    setActivePinia(pinia);
    useI18n().setLocale(locale, false);
    root = document.createElement('div');
    document.body.append(root);
    app = createApp(ShuffledChessPage).use(pinia).use(router);
    app.mount(root);
    await nextTick();
    expect(root.querySelector('h1')?.textContent).toContain(locale === 'en' ? 'Shuffled chess' : 'случайной расстановкой');
    expect(root.textContent).toContain(locale === 'en' ? 'not official Chess960' : 'не официальный Chess960');
    const choices = Array.from(root.querySelectorAll('nav a'));
    expect(choices).toHaveLength(3);
    for (const [i, mode] of ['team', 'three-player', 'four-player'].entries()) {
      const target = router.resolve(choices[i].getAttribute('href')!);
      expect(target.path).toBe('/');
      expect(target.query).toEqual({ mode, action: 'create', layout: 'shuffled', ...(locale === 'en' ? { lang: 'en' } : {}) });
    }
    expect(document.head.querySelector('link[rel=canonical]')?.getAttribute('href')).toBe(
      'https://duochess.ru/play/shuffled-chess' + (locale === 'en' ? '?lang=en' : ''),
    );
  });
});
