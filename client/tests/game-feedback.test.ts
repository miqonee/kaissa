// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import { createPinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import type { GameState } from 'shared';
import { vibrateMove } from '../src/utils/haptics';
import GamePage from '../src/pages/GamePage.vue';
import { useAuthStore } from '../src/stores/auth';

const wire = vi.hoisted(() => ({ handlers: new Map<string, Function>(), ack: null as Function | null, payload: null as any }));
vi.mock('../src/api/socket', () => {
  const socket = {
    connected: true, on: (event: string, fn: Function) => wire.handlers.set(event, fn), off: vi.fn(),
    timeout: () => socket,
    emit: (event: string, payload: unknown, ack?: Function) => {
      if (event === 'game:move') { wire.payload = payload; wire.ack = ack ?? null; }
    },
  };
  return { getSocket: () => socket, onSocketResync: () => () => {}, resetSocket: vi.fn() };
});
const preview = vi.hoisted(() => vi.fn().mockResolvedValue(null));
vi.mock('../src/api/rest', () => ({
  ApiError: class extends Error {},
  accountApi: (userId: number) => ({ get: vi.fn().mockResolvedValue({ userId, pending: [], season: null }), post: preview }),
  api: { get: vi.fn().mockResolvedValue({}) },
}));
vi.mock('../src/utils/haptics', () => ({ vibrateMove: vi.fn() }));
vi.mock('../src/composables/useSeo', () => ({ usePageSeo: vi.fn() }));
vi.mock('../src/audio/sounds', () => ({ playMoveSound: vi.fn(), playCaptureSound: vi.fn(), playCheckSound: vi.fn(), playCastleSound: vi.fn(), playDropSound: vi.fn(), playQueenLossSound: vi.fn(), playGameEndSound: vi.fn() }));
vi.mock('../src/components/ChessBoard.vue', async () => {
  const { h } = await import('vue');
  return { default: { emits: ['move', 'drop'], setup(_: unknown, { emit, expose }: any) {
    expose({ resetView: vi.fn() });
    return () => h('div', [
      h('button', { class: 'test-move', onClick: () => emit('move', { from: 'e2', to: 'e4' }) }, 'move'),
      h('button', { class: 'test-drop', onClick: () => emit('drop', { piece: 'p', to: 'e4' }) }, 'drop'),
      h('button', { class: 'test-premove', onClick: () => emit('move', { from: 'e2', to: 'e4', premove: true }) }, 'premove'),
      h('button', { class: 'test-promo', onClick: () => emit('move', { from: 'e7', to: 'e8' }) }, 'promo'),
    ]);
  } } };
});

let app: App;
let root: HTMLElement;
const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
function state(): GameState {
  return {
    gameId: 1, mode: 'team', status: 'active', result: '*', reason: null,
    timeControl: { kind: 'none', baseMin: 0, incSec: 0 },
    participants: [
      { userId: 1, username: 'White', team: 1, color: 'w', boardIndex: 0, moveSlot: 0, ratingBefore: 1500, ratingAfter: null },
      { userId: 2, username: 'Black', team: 2, color: 'b', boardIndex: 0, moveSlot: 0, ratingBefore: 1500, ratingAfter: null },
    ], fens: [startFen], pockets: null, moveNumber: 1, turns: ['w'], turnUserIds: [1],
    clocks: [[0, 0]], clocksActive: [null], startedAt: Date.now(),
  };
}
beforeEach(async () => {
  vi.clearAllMocks(); wire.handlers.clear(); wire.ack = null; wire.payload = null;
  localStorage.clear();
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  const placeholder = { render: () => null };
  const router = createRouter({ history: createMemoryHistory(), routes: [
    { path: '/game/:id', component: GamePage },
    { path: '/', component: placeholder },
    { path: '/login', name: 'login', component: placeholder },
    { path: '/rules/bughouse', component: placeholder },
    { path: '/rules/crazyhouse', component: placeholder },
    { path: '/players/:name', component: placeholder },
  ] });
  await router.push('/game/1'); await router.isReady();
  root = document.createElement('div'); document.body.appendChild(root);
  app = createApp({ render: () => h(GamePage) }); app.use(createPinia()).use(router);
  useAuthStore().user = { id: 1, username: 'White', rating: 1500, wins: 0, losses: 0, draws: 0, createdAt: '', isAdmin: false };
  app.mount(root);
  wire.handlers.get('game:state')!(state()); await nextTick();
});
afterEach(() => { app?.unmount(); root?.remove(); vi.unstubAllGlobals(); });

describe('finished game actions', () => {
  it('keeps guest ids out of the result copy while linking to the right profiles', async () => {
    const game = state();
    game.mode = 'crazyhouse';
    game.pockets = game.participants.map(() => ({ p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 }));
    game.status = 'finished';
    game.result = '0-1';
    game.reason = 'checkmate';
    game.participants.forEach((p, index) => {
      p.isGuest = true;
      p.username = 'Guest_' + String(index).repeat(16);
    });
    wire.handlers.get('game:state')!(game);
    await nextTick();
    const modal = root.querySelector('.result-modal')!;
    expect(modal.textContent).toContain('Победа чёрных');
    expect(modal.textContent).not.toContain('Guest_');
    const links = Array.from(modal.querySelectorAll<HTMLAnchorElement>('.match-card .player-identity a'));
    expect(links.map(a => a.textContent?.trim())).toEqual(['Гость 1', 'Гость 2']);
    expect(links.map(a => a.getAttribute('href'))).toEqual(game.participants.map(p => '/players/' + p.username));
  });

  it('offers guest players one way to save their account and return to the game', async () => {
    useAuthStore().user!.isGuest = true;
    wire.handlers.get('game:state')!({ ...state(), status: 'finished', result: '1-0' });
    await nextTick();

    const modal = root.querySelector('.result-modal')!;
    await vi.waitFor(() => expect(modal.querySelector('.guest-notice')).not.toBeNull());
    const links = modal.querySelectorAll<HTMLAnchorElement>('a[href^="/login"]');
    expect(links).toHaveLength(1);
    expect(links[0].closest('.match-card + .guest-notice.compact')).not.toBeNull();
    expect(links[0].classList.contains('primary')).toBe(false);
    expect(modal.querySelector('.modal-foot .rematch-action')).not.toBeNull();
    const params = new URL(links[0].href).searchParams;
    expect(params.get('claim')).toBe('1');
    expect(params.get('redirect')).toBe('/game/1');
    expect(modal.querySelector('.analysis-box')).toBeNull();
  });

  it('keeps rematch available while the server checks a guest piece and shows it only for the earning game', async () => {
    useAuthStore().user!.isGuest = true;
    expect(root.querySelector('.keepsake')).toBeNull();
    let resolve!: (value: {userId:number; gameId:number}) => void;
    preview.mockImplementationOnce(() => new Promise(r => { resolve = r; }));
    wire.handlers.get('game:state')!({ ...state(), status: 'finished', result: '0-1' });
    await nextTick();
    expect(preview).toHaveBeenCalledWith('/api/collection/guest', {dismiss:false});
    expect(root.querySelector('.rematch-action')).not.toBeNull();
    resolve({userId:1,gameId:1});
    await vi.waitFor(() => expect(root.querySelector('.keepsake h3')?.textContent).toBe('Путь пешки'));
    const modal = root.querySelector('.result-modal')!;
    expect(modal.querySelector('.guest-notice')).toBeNull();
    expect(modal.querySelector('.match-card + .keepsake.result')).not.toBeNull();
    expect(modal.querySelector('.rematch-action button')).not.toBeNull();
    expect(modal.querySelector('.keepsake a')?.getAttribute('href')).toBe('/login?claim=1&piece=1');
    useAuthStore().user = null;
    await nextTick();
    expect(modal.querySelector('.keepsake')).toBeNull();
  });

  it('keeps archive sign-in for spectators and analysis for signed-in players', async () => {
    const auth = useAuthStore();
    const player = auth.user;
    auth.user = null;
    wire.handlers.get('game:state')!({ ...state(), status: 'finished', result: '1-0' });
    await nextTick();

    const modal = root.querySelector('.result-modal')!;
    const link = modal.querySelector<HTMLAnchorElement>('a[href^="/login"]')!;
    expect(new URL(link.href).searchParams.get('redirect')).toBe('/history');
    expect(modal.querySelector('.guest-notice')).toBeNull();

    auth.user = player;
    await nextTick();
    expect(modal.querySelector('a[href^="/login"]')).toBeNull();
    expect(modal.querySelector('.analysis-box')).not.toBeNull();
  });
});

describe('confirmed move feedback', () => {
  it('keeps desktop one-board chat open and folds it for two boards', async () => {
    expect(root.querySelector('.match-chat.drawer')).toBeNull();
    const bughouse = { ...state(), mode: 'bughouse' as const, fens: [startFen, startFen], turns: ['w', 'w'] as ('w' | 'b')[], turnUserIds: [1, 2] };
    wire.handlers.get('game:state')!(bughouse);
    await nextTick();
    expect(root.querySelector('.match-chat')).toBeNull();
    expect(root.querySelector('.chat-widget-root')).not.toBeNull();
    expect(root.querySelector('.game-notes')?.closest('.chat-widget-root')).not.toBeNull();
  });
  it('renders turn queue without expanding chips and switches spectator chat to floating widget', async () => {
    const teamState: GameState = {
      ...state(),
      participants: [
        { userId: 1, username: 'Me', team: 1, color: 'w', boardIndex: 0, moveSlot: 0, ratingBefore: 1500, ratingAfter: null },
        { userId: 2, username: 'Opponent1', team: 2, color: 'b', boardIndex: 0, moveSlot: 0, ratingBefore: 1500, ratingAfter: null },
        { userId: 3, username: 'Partner', team: 1, color: 'w', boardIndex: 0, moveSlot: 1, ratingBefore: 1500, ratingAfter: null },
        { userId: 4, username: 'Opponent2', team: 2, color: 'b', boardIndex: 0, moveSlot: 1, ratingBefore: 1500, ratingAfter: null },
      ],
      turnUserIds: [3],
    };
    wire.handlers.get('game:state')!(teamState);
    await nextTick();

    const queueItems = root.querySelectorAll('.queue-item');
    expect(queueItems).toHaveLength(4);
    const partnerItem = root.querySelector('.queue-item.partner');
    expect(partnerItem).not.toBeNull();
    expect(partnerItem?.classList.contains('current')).toBe(true);
    expect(root.querySelector('.turn-now-chip')).toBeNull();
    expect(root.querySelector('.queue-color-tag.w')).not.toBeNull();

    // Spectator / viewing mode: match chat removed from sidebar column, replaced by floating widget
    const finishedState: GameState = {
      ...teamState,
      status: 'mate',
      result: '1-0',
    };
    wire.handlers.get('game:state')!(finishedState);
    await nextTick();

    expect(root.querySelector('.match-chat')).toBeNull();
    expect(root.querySelector('.chat-widget-root')).not.toBeNull();
  });

  it.each(['move', 'drop', 'premove'])('vibrates once after the %s ack, never on a replayed socket update', async (kind) => {
    root.querySelector<HTMLButtonElement>(`.test-${kind}`)!.click();
    expect(vibrateMove).not.toHaveBeenCalled();
    wire.ack!(null, { ok: true });
    expect(vibrateMove).toHaveBeenCalledTimes(1);
    expect(vibrateMove).toHaveBeenCalledWith(true);
    wire.handlers.get('game:state')!(state());
    wire.handlers.get('game:move')!({ gameId: 1, userId: 1, boardIndex: 0, from: 'e2', to: 'e4', ply: 1, fenAfter: startFen.replace(' w ', ' b '), clocksAfter: null });
    await nextTick();
    expect(vibrateMove).toHaveBeenCalledTimes(1);
  });

  it('does not vibrate for rejected or timed-out moves', () => {
    root.querySelector<HTMLButtonElement>('.test-move')!.click();
    wire.ack!(null, { ok: false, error: 'rejected' });
    root.querySelector<HTMLButtonElement>('.test-move')!.click();
    wire.ack!(new Error('timeout'));
    expect(vibrateMove).not.toHaveBeenCalled();
  });

  it('sends premove flag in socket payload to ensure 0s deduction', () => {
    root.querySelector<HTMLButtonElement>('.test-premove')!.click();
    expect(wire.payload?.premove).toBe(true);

    root.querySelector<HTMLButtonElement>('.test-move')!.click();
    expect(wire.payload?.premove).toBe(false);
  });

  it('displays on-board promotion overlay on the board frame and cancels on backdrop click', async () => {
    const promoFen = '4k3/4P3/8/8/8/8/8/4K3 w - - 0 1';
    wire.handlers.get('game:state')!({ ...state(), fens: [promoFen] });
    await nextTick();

    root.querySelector<HTMLButtonElement>('.test-promo')!.click();
    await nextTick();

    const overlay = root.querySelector('.promotion-backdrop');
    expect(overlay).not.toBeNull();
    const column = root.querySelector('.promotion-column');
    expect(column).not.toBeNull();
    const buttons = root.querySelectorAll('.promo-square-btn');
    expect(buttons).toHaveLength(4);

    // Clicking Queen promotes to 'q'
    (buttons[0] as HTMLButtonElement).click();
    await nextTick();
    expect(wire.payload?.promotion).toBe('q');
    expect(root.querySelector('.promotion-backdrop')).toBeNull();
  });
});
