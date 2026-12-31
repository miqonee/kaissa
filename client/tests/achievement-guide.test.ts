// @vitest-environment jsdom
import { createApp, nextTick } from 'vue';
import { createPinia, disposePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { expect, it, vi } from 'vitest';
import { useI18nStore } from '../src/stores/i18n';
import AchievementsPage from '../src/pages/AchievementsPage.vue';

vi.mock('../src/composables/useSeo', () => ({ usePageSeo: vi.fn() }));

it('explains each bronze goal, keeps all 48 requirements readable and localizes the Duo Clash link', async () => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:pathMatch(.*)*', component: AchievementsPage }],
  });
  await router.push('/achievements');
  const pinia = createPinia();
  const app = createApp(AchievementsPage).use(pinia).use(router);
  const root = document.createElement('div');
  app.mount(root);
  try {
    for (const locale of ['ru', 'en'] as const) {
      useI18nStore(pinia).setLocale(locale, false);
      await nextTick();
      const goals = [...root.querySelectorAll('.pieces .goal')].map(el => el.textContent?.trim());
      expect(goals).toHaveLength(16);
      expect(goals.every(Boolean)).toBe(true);
      expect(root.querySelector('#piece-9 .goal')?.textContent).toBe(
        locale === 'ru' ? 'Передай напарнику 5 коней' : 'Pass 5 knights to your partner',
      );
      expect(root.querySelector('.clash-notes a')?.getAttribute('href')).toBe(
        locale === 'ru' ? '/rules/duo-clash' : '/rules/duo-clash?lang=en',
      );
      const buttons = root.querySelectorAll<HTMLButtonElement>('.filters button');
      buttons[5].click();
      await nextTick();
      expect([...root.querySelectorAll('.pieces button')].map(el => el.id).sort()).toEqual(['piece-15', 'piece-16']);
      expect(root.querySelectorAll('.rule-list li')).toHaveLength(48);
      buttons[0].click();
      await nextTick();
    }
  } finally {
    app.unmount();
    disposePinia(pinia);
  }
});
