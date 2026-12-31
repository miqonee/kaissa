// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import { createPinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { useI18nStore } from '../src/stores/i18n';
import ClashRulesPage from '../src/pages/ClashRulesPage.vue';

const getSocket = vi.hoisted(() => vi.fn());
vi.mock('../src/api/socket', () => ({ getSocket }));
vi.mock('../src/composables/useSeo', () => ({ usePageSeo:vi.fn() }));

let app: App;
let root: HTMLElement;
let locale: ReturnType<typeof useI18nStore>;
beforeEach(async () => {
  const router = createRouter({ history:createMemoryHistory(), routes:[
    { path:'/', component:{ render:() => null } },
    { path:'/rules/:name', component:ClashRulesPage },
  ] });
  await router.push('/rules/duo-clash');
  const pinia = createPinia();
  app = createApp({ render:() => h(ClashRulesPage) }).use(router).use(pinia);
  locale = useI18nStore(pinia);
  locale.setLocale('ru', false);
  root = document.createElement('div');
  app.mount(root);
});
afterEach(() => { app.unmount(); localStorage.clear(); vi.clearAllMocks(); });

describe('Duo Clash guide', () => {
  it('distinguishes a split from two draws at the same score', async () => {
    const scenarios = root.querySelectorAll<HTMLButtonElement>('.scenarios button');
    expect(scenarios).toHaveLength(4);
    expect(root.querySelector('.junction b')?.textContent).toBe('1:1');
    expect(root.querySelector('.final')?.textContent).toContain('1×1');
    expect(root.querySelector('.if-draw')?.textContent).toBe('Ничья');
    scenarios[3].click();
    await nextTick();
    expect(root.querySelector('.junction b')?.textContent).toBe('1:1');
    expect(root.querySelector('.final')).toBeNull();
    expect(root.querySelector('.decider')?.textContent).toContain('5+0');
    expect(root.querySelectorAll('.player b')).toHaveLength(4);
    expect([...root.querySelectorAll('.player b')].every(b => b.textContent === '½')).toBe(true);
    expect(root.querySelector('#team-final')?.textContent).toContain('матч завершается вничью');
  });

  it.each([[1,'2:0'], [2,'1½:½']] as const)('shows a direct win for example %d', async (index,score) => {
    const button = root.querySelectorAll<HTMLButtonElement>('.scenarios button')[index];
    button.click();
    await nextTick();
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(root.querySelector('.junction b')?.textContent).toBe(score);
    expect(root.querySelector('.winner')).not.toBeNull();
    expect(root.querySelector('.final, .decider')).toBeNull();
  });

  it('retains the chosen outcome and localizes the play links when switching languages', async () => {
    root.querySelectorAll<HTMLButtonElement>('.scenarios button')[3].click();
    locale.setLocale('en', false);
    await nextTick();
    expect(root.querySelector('.scenarios [aria-pressed=true]')?.textContent).toBe('Two draws');
    expect(root.querySelector('#team-final')?.textContent).toContain('Armageddon');
    expect(root.querySelector('#team-final')?.textContent).toContain('A draw is a drawn match');
    expect([...root.querySelectorAll('header .actions a')].map(a => a.getAttribute('href')))
      .toEqual(['/?action=quick&mode=duo-clash&lang=en','/?action=create&mode=duo-clash&lang=en']);
  });

  it('lets a visitor add, undo and clear practice arrows without a game connection', async () => {
    const board = root.querySelector('.practice > svg')!;
    const marks = () => board.querySelectorAll('.assist-marks > g');
    expect(marks()).toHaveLength(2);
    root.querySelectorAll<HTMLButtonElement>('.swatch')[3].click();
    for (const key of ['Enter','ArrowUp','ArrowUp','Enter']) {
      board.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles:true }));
    }
    await nextTick();
    expect(marks()).toHaveLength(3);
    expect(marks()[2].getAttribute('color')).toBe('#9047ba');
    root.querySelector<HTMLButtonElement>('[aria-label="Отменить"]')!.click();
    await nextTick();
    expect(marks()).toHaveLength(2);
    root.querySelector<HTMLButtonElement>('[aria-label="Очистить"]')!.click();
    await nextTick();
    expect(marks()).toHaveLength(0);
    expect(getSocket).not.toHaveBeenCalled();
  });
});
