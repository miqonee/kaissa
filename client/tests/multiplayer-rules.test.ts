// @vitest-environment jsdom
import { createPinia } from 'pinia';
import { expect, it } from 'vitest';
import { createApp, nextTick } from 'vue';
import { createMemoryHistory, createRouter, RouterView } from 'vue-router';
import MultiplayerRulesPage from '../src/pages/MultiplayerRulesPage.vue';
import MultiplayerPlayPage from '../src/pages/MultiplayerPlayPage.vue';
import { useI18nStore } from '../src/stores/i18n';

it.each(['ru', 'en'] as const)('opens either board guide without starting a game (%s)', async locale => {
  const pinia = createPinia();
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/rules/multiplayer', component: MultiplayerRulesPage },
      { path: '/play/:mode', component: MultiplayerPlayPage, props: true },
      { path: '/:pathMatch(.*)*', component: { render: () => null } },
    ],
  });
  const suffix = locale === 'en' ? '?lang=en' : '';
  const overview = '/rules/multiplayer' + suffix;
  await router.push(overview);
  const root = document.createElement('div');
  const app = createApp(RouterView).use(pinia).use(router);
  useI18nStore(pinia).setLocale(locale, false);
  app.mount(root);
  try {
    const modes = ['three-player', 'four-player'];
    const links = (selector: string) => Array.from(root.querySelectorAll(selector), a => a.getAttribute('href'));
    for (const [index, mode] of modes.entries()) {
      const path = '/play/' + mode + suffix;
      const guide = root.querySelector(`header nav a[href="${path}"]`)!;
      expect(guide.textContent).toContain(locale === 'en' ? 'Read the rules' : 'Открыть правила');
      expect(guide.querySelectorAll('[data-cell]')).toHaveLength(index === 0 ? 96 : 160);
      expect(guide.querySelector('button, a, input')).toBeNull();
      const navigated = new Promise<void>(resolve => {
        const off = router.afterEach(() => { off(); resolve(); });
      });
      guide.querySelector('.mode-preview')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      await navigated;
      await nextTick();
      expect(router.currentRoute.value.fullPath).toBe(path);
      expect(links('article nav a')).toEqual([overview, '/play/' + modes[1 - index] + suffix]);
      await router.push(overview);
      await nextTick();
    }
    expect(links('.cta-buttons a')).toEqual(
      modes.map(mode => `/?action=quick&mode=${mode}${locale === 'en' ? '&lang=en' : ''}`),
    );
  } finally {
    app.unmount();
  }
});
