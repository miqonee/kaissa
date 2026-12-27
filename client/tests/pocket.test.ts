// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { createApp, nextTick } from 'vue';
import { createPinia, disposePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { BughouseGame } from 'shared/bughouse';
import { board, knightIcon, puzzleFen, solution } from 'shared/pocket';
import RuleLesson from '../src/collection/RuleLesson.vue';
import { useI18n } from '../src/stores/i18n';

vi.mock('../src/collection/ShareCard.vue', () => ({ default: { render: () => null } }));

it('has exactly one mate in one in the public bughouse puzzle, including ordinary moves', () => {
  const game = new BughouseGame([puzzleFen, puzzleFen]);
  game.pocketOf(0, 'w').n = 1;
  const wins = game.legalMoves(0, 'w').filter((move) => {
    const next = BughouseGame.fromSnapshot(game.snapshot());
    next.apply(move);
    return next.isBughouseCheckmate(0);
  });
  expect(wins).toEqual([{ board: 0, to: solution, piece: 'n' }]);
});

it('names the pieces on the board in both languages and announces the dropped knight until reset', async () => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:pathMatch(.*)*', component: RuleLesson }],
  });
  await router.push('/rules/bughouse');
  const pinia = createPinia();
  const app = createApp(RuleLesson).use(pinia).use(router);
  const root = document.createElement('div');
  const cell = (square: string) => root.querySelector<HTMLButtonElement>(`[data-square="${square}"]`)!;
  const label = (square: string) => cell(square).getAttribute('aria-label');
  app.mount(root);
  try {
    expect(root.querySelectorAll('[data-square]')).toHaveLength(64);
    expect(label('h8')).toBe('h8, чёрный король');
    expect(label('h7')).toBe('h7, чёрная пешка');
    expect(label('a1')).toBe('a1, белая ладья');
    expect(label('c4')).toBe('c4, белый слон');
    expect(label('f7')).toBe('f7, свободно');

    useI18n().setLocale('en', false);
    await nextTick();
    expect(label('h8')).toBe('h8, black king');
    expect(label('c6')).toBe('c6, black knight');
    expect(label('d1')).toBe('d1, white queen');
    expect(label('f7')).toBe('f7, empty');

    cell('f7').click();
    await nextTick();
    expect(label('f7')).toBe('f7, white knight');
    expect(cell('f7').querySelector('img')?.getAttribute('src')).toBe(knightIcon);
    expect(board.find((c) => c.square === 'f7')?.src).toBe('');
    useI18n().setLocale('ru', false);
    await nextTick();
    expect(label('f7')).toBe('f7, белый конь');
    root.querySelector<HTMLButtonElement>('.tools .ghost')!.click();
    await nextTick();
    expect(label('f7')).toBe('f7, свободно');
    expect(cell('f7').querySelector('img')).toBeNull();
  } finally {
    app.unmount();
    disposePinia(pinia);
  }
});
