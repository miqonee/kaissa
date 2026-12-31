// @vitest-environment jsdom
import { createApp, nextTick } from 'vue';
import { createPinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { expect, it } from 'vitest';
import { GAME_MODES, modeRulesPath } from 'shared';
import AppFooter from '../src/components/AppFooter.vue';
import { useI18nStore } from '../src/stores/i18n';

it('keeps every mode link in the closed footer and localizes the destinations without a reload', async () => {
  const pinia = createPinia();
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:pathMatch(.*)*', component: { render: () => null } }],
  });
  await router.push('/');
  const root = document.createElement('div');
  const app = createApp(AppFooter).use(pinia).use(router);
  app.mount(root);
  try {
    for (const [locale, full] of [
      ['ru', 'Исходный код на GitHub'],
      ['en', 'Source code on GitHub'],
    ] as const) {
      useI18nStore(pinia).setLocale(locale, false);
      await nextTick();
      const disclosure = root.querySelector<HTMLDetailsElement>('footer nav details')!;
      expect(disclosure.open).toBe(false);
      const links = [...disclosure.querySelectorAll<HTMLAnchorElement>('a[href]')];
      const paths = new Set([...GAME_MODES.map(modeRulesPath), '/play/shuffled-chess']);
      const suffix = locale === 'en' ? '?lang=en' : '';
      expect(links.map(a => a.getAttribute('href')).sort()).toEqual([...paths].map(path => path + suffix).sort());
      expect(links.every(a => !!a.textContent?.trim() && !a.relList.contains('nofollow'))).toBe(true);
      expect(root.querySelector(`nav > a[href="/about${suffix}"]`)).not.toBeNull();

      const achievements = root.querySelector(`nav > a[href="/achievements${suffix}"]`);
      expect(achievements?.textContent?.trim()).toBe(locale === 'ru' ? 'Достижения' : 'Achievements');
      disclosure.querySelector('summary')!.click();
      expect(disclosure.open).toBe(true);
      disclosure.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(disclosure.open).toBe(false);
      const link = root.querySelector<HTMLAnchorElement>('footer nav a[href="https://github.com/miqonee/kaissa"]')!;
      expect(link.textContent?.trim()).toBe('');
      expect(link.classList.contains('repository-link--icon')).toBe(true);
      expect(link.getAttribute('aria-label')).toBe(full);
      expect(link.querySelector('svg[aria-hidden="true"][focusable="false"] path[d]')).not.toBeNull();
      expect(link.target).toBe('_blank');
      expect(link.relList.contains('noopener') && link.relList.contains('noreferrer')).toBe(true);
    }
  } finally {
    app.unmount();
  }
});
