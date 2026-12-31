// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, ref, type App } from 'vue';
import { createPinia } from 'pinia';
import { createRouter, createMemoryHistory } from 'vue-router';
import type { GameMode, LiveGameInfo } from 'shared';
import HomeLiveGames from '../src/components/HomeLiveGames.vue';
import { useHomeFeed } from '../src/composables/useHomeFeed';
import { useI18n } from '../src/stores/i18n';
import { ru } from '../src/i18n/ru';

const listeners = vi.hoisted(() => new Map<string, (data: unknown) => void>());
vi.mock('../src/api/socket', () => ({
  getSocket: () => ({
    on: (event: string, handler: (data: unknown) => void) => listeners.set(event, handler),
    off: (event: string) => listeners.delete(event),
    emit: vi.fn(),
  }),
  onSocketResync: () => () => {},
}));

vi.mock('../src/components/MultiBoard.vue', () => ({ default: { props: ['mode', 'fen', 'mini'], template: '<div class="multi-board-wrap" :data-mode="mode" :data-mini="mini" />' } }));
let app: App, root: HTMLElement;
const game = (mode: GameMode, gameId = 1): LiveGameInfo => ({
  gameId, mode, players: Array.from({ length: mode === 'three-player' ? 3 : 4 }, (_, n) => ({
    userId: n + 1, username: `Длинное_имя_участника_${n + 1}`, rating: 1200 + n, team: (n % 2 + 1) as 1 | 2,
  })), fens: mode === 'bughouse' ? ['position-a', 'position-b'] : ['position'], moveNumber: 1, startedAt: 1,
});
const makeRouter = () => createRouter({ history: createMemoryHistory(), routes: [{ path: '/:pathMatch(.*)*', component: { render: () => null } }] });
function mount(games: LiveGameInfo[], feed = ref(games)) {
  const router = makeRouter();
  app = createApp({ render: () => h(HomeLiveGames, { games: feed.value, liveLoaded: true }) });
  app.use(createPinia()).use(router).mount(root);
  return router;
}
beforeEach(() => { localStorage.clear(); root = document.createElement('div'); document.body.appendChild(root); });
afterEach(() => { app?.unmount(); root.remove(); });
describe('live game previews', () => {
  it('uses the correct Russian noun for teens and compound counts', () => {
    expect([4, 5, 11, 12, 14, 21, 22, 111].map(ru.home.liveCount)).toEqual([
      '4 партии', '5 партий', '11 партий', '12 партий', '14 партий', '21 партия', '22 партии', '111 партий',
    ]);
  });
  it('updates the live count when the language or feed changes and hides it for an empty list', async () => {
    const feed = ref([game('team')]);
    mount([], feed);
    const badge = () => root.querySelector('.panel-head .badge')?.textContent;
    expect(badge()).toBe('1 партия');
    useI18n().setLocale('en', false);
    await nextTick();
    expect(badge()).toBe('1 match');
    feed.value.push(game('double', 2));
    await nextTick();
    expect(badge()).toBe('2 matches');
    useI18n().setLocale('ru', false);
    await nextTick();
    expect(badge()).toBe('2 партии');
    feed.value = [];
    await nextTick();
    expect(badge()).toBeUndefined();
  });
  it('counts and displays only player games while a mixed table is live, even with a late demo update', async () => {
    const demo = { ...game('team', -1), isDemo: true };
    demo.players.forEach(p => { p.isBot = true; });
    const mixed = game('bughouse', 42);
    mixed.players.slice(1).forEach(p => { p.isBot = true; });
    const feed = ref([demo] as LiveGameInfo[]);
    mount([], feed);
    expect(root.querySelectorAll('article.live-game')).toHaveLength(1);
    feed.value = [mixed, { ...demo, moveNumber: 5 }];
    await nextTick();
    expect(root.querySelector('.live-list.single-game .live-boards.two')).not.toBeNull();
    expect(root.querySelector('.panel-head .badge')?.textContent).toBe('1 партия');
    feed.value = [demo, mixed, game('double', 12)];
    await nextTick();
    expect(root.querySelectorAll('article.live-game')).toHaveLength(2);
    expect(root.querySelector('.live-boards.double')).not.toBeNull();
    feed.value = [demo];
    await nextTick();
    expect(root.querySelectorAll('article.live-game')).toHaveLength(1);
    expect(root.querySelector('.live-boards.two')).toBeNull();
  });
  it('removes and restores just the paused preview on the mounted home feed', async () => {
    const router = makeRouter();
    app = createApp({ setup() {
      const { liveGames, liveLoaded } = useHomeFeed(() => {});
      return () => h(HomeLiveGames, { games: liveGames.value, liveLoaded: liveLoaded.value });
    } });
    app.use(createPinia()).use(router).mount(root);
    const training = game('bughouse', 42);
    listeners.get('live:snapshot')!([training, game('double', 12)]);
    await nextTick();
    expect(root.querySelectorAll('article.live-game')).toHaveLength(2);
    listeners.get('live:hide')!({ gameId: 42 });
    await nextTick();
    expect(root.querySelectorAll('article.live-game')).toHaveLength(1);
    expect(root.querySelector('.live-boards.double')).not.toBeNull();
    listeners.get('live:new')!(training);
    listeners.get('live:new')!(training);
    await nextTick();
    expect(root.querySelectorAll('article.live-game')).toHaveLength(2);
    expect(root.querySelectorAll('.live-boards.two')).toHaveLength(1);
    listeners.get('live:end')!({ gameId: 12, result: '*' });
    await nextTick();
    expect(root.querySelector('.live-boards.double')).toBeNull();
    expect(root.querySelector('.live-boards.two')).not.toBeNull();
  });
  it('keeps Double as one rectangular miniature with all four named players', () => {
    mount([game('double')]);
    expect(root.querySelector('.live-boards.double')).not.toBeNull();
    expect(root.querySelectorAll('.multi-board-wrap')).toHaveLength(1);
    expect(root.querySelector('.multi-board-wrap')?.getAttribute('data-mini')).toBe('true');
    expect(root.querySelectorAll('.multi-player')).toHaveLength(4);
    expect(root.querySelectorAll('.multi-player[title]')).toHaveLength(4);
    expect(root.querySelector('.live-boards.two')).toBeNull();
  });
  it('keeps both bughouse boards and renders every irregular-mode participant', () => {
    mount([game('bughouse'), game('three-player', 2), game('four-player', 3)]);
    expect(root.querySelectorAll('.live-boards.two .home-board-preview')).toHaveLength(2);
    expect(root.querySelectorAll('.multi-player')).toHaveLength(7);
  });
  it('paints live Crazyhouse FEN placement without a move engine, updates it, and leaves invalid positions empty', async () => {
    const initial = { ...game('crazyhouse'), fens: ['4k3/8/8/3Q~4/8/8/8/4K3[PNn] w - - 0 1'] };
    const feed = ref([initial]);
    mount([initial], feed);
    const positions = () => [...root.querySelectorAll('.home-board-preview image')].map(el =>
      [el.getAttribute('href'), el.getAttribute('x'), el.getAttribute('y')]);
    expect(positions()).toEqual([
      ['/pieces/cburnett/bK.svg', '4', '0'],
      ['/pieces/cburnett/wQ.svg', '3', '3'],
      ['/pieces/cburnett/wK.svg', '4', '7'],
    ]);
    feed.value = [{ ...initial, fens: ['4k3/8/8/8/3Q4/8/8/4K3 b - - 1 1'] }];
    await nextTick();
    expect(positions()[1]).toEqual(['/pieces/cburnett/wQ.svg', '3', '4']);
    feed.value = [{ ...initial, fens: ['unknown position'] }];
    await nextTick();
    expect(root.querySelector('.home-board-preview')).not.toBeNull();
    expect(positions()).toEqual([]);
  });
  it('opens the selected game with keyboard without creating a game', async () => {
    const router = mount([game('double', 42)]);
    const push = vi.spyOn(router, 'push');
    root.querySelector('article')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await nextTick();
    expect(push).toHaveBeenCalledWith('/game/42');
  });
});
