// @vitest-environment jsdom
import { createApp, nextTick } from 'vue';
import { createPinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { expect, it } from 'vitest';
import AppFooter from '../src/components/AppFooter.vue';
import { useI18nStore } from '../src/stores/i18n';

it('keeps the source link usable in both languages when switching without reloading', async () => {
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
