// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import { createPinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { DEFAULT_POCKET, type GameParticipantInfo, type GameState } from 'shared';
import GamePage from '../src/pages/GamePage.vue';
import { useAuthStore } from '../src/stores/auth';
import { useConnectionStore } from '../src/stores/connection';
import { useI18n } from '../src/stores/i18n';

const wire = vi.hoisted(() => ({
  handlers: new Map<string, (data: unknown) => void>(),
  connected: true,
  get: vi.fn(),
}));
vi.mock('../src/api/socket', () => ({
  getSocket: () => ({
    get connected() { return wire.connected; },
    emit: vi.fn(),
    on: (name: string, cb: (data: unknown) => void) => { wire.handlers.set(name, cb); },
    off: vi.fn(),
  }),
  onSocketResync: () => () => {},
  resetSocket: vi.fn(),
}));
vi.mock('../src/api/rest', () => ({
  accountApi: (userId: number) => ({ get: vi.fn().mockResolvedValue({ userId, pending: [], season: null }) }),
  api: { get: wire.get },
}));
vi.mock('../src/composables/useSeo', () => ({ usePageSeo: vi.fn() }));
vi.mock('../src/utils/analytics', () => ({ trackGoal: vi.fn(), trackPublicGameGoal: vi.fn() }));
vi.mock('../src/audio/sounds', () => ({
  playMoveSound: vi.fn(), playCaptureSound: vi.fn(), playCheckSound: vi.fn(), playCastleSound: vi.fn(),
  playDropSound: vi.fn(), playQueenLossSound: vi.fn(), playGameEndSound: vi.fn(),
}));
vi.mock('../src/components/ChessBoard.vue', async () => {
  const { h } = await import('vue');
  return { default: {
    props: ['canPremove'],
    setup: (props: { canPremove: boolean }) => () =>
      h('div', { class: 'mock-team-board', 'data-premove': String(props.canPremove) }),
  } };
});

const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const seats: GameParticipantInfo[] = [
  { userId: 1, username: 'Oak', team: 1, color: 'w', boardIndex: 0, moveSlot: 0, ratingBefore: 1200, ratingAfter: null },
  { userId: 2, username: 'Cedar', team: 2, color: 'b', boardIndex: 0, moveSlot: 0, ratingBefore: 1200, ratingAfter: null },
  { userId: 3, username: 'Birch', team: 1, color: 'w', boardIndex: 0, moveSlot: 1, ratingBefore: 1200, ratingAfter: null },
  { userId: 4, username: 'Ash', team: 2, color: 'b', boardIndex: 0, moveSlot: 1, ratingBefore: 1200, ratingAfter: null },
];
function position(actor: number, extra: Partial<GameState> = {}): GameState {
  const active = seats.find(p => p.userId === actor);
  const color = active?.color ?? 'w';
  return {
    gameId: 36, mode: 'team', status: 'active', result: '*', reason: null,
    timeControl: { kind: 'clock', baseMin: 3, incSec: 0 },
    participants: structuredClone(seats), fens: [startFen.replace(' w ', ` ${color} `)],
    pockets: null, moveNumber: 4, turns: [color], turnUserIds: [actor], turnSlots: { w: 0, b: 0 },
    clocks: [[150_000, 155_000]], clocksActive: [color], startedAt: Date.now() - 15_000,
    ...extra,
  };
}

let app: App | undefined;
let root: HTMLElement;
async function mount(options: { compact?: boolean; guest?: boolean; id?: number; locale?: 'en' | 'ru' } = {}) {
  const { compact = true, guest = false, id = 1, locale = 'ru' } = options;
  vi.stubGlobal('matchMedia', () => ({ matches: compact, addEventListener() {}, removeEventListener() {} }));
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/game/:id', component: GamePage },
      { path: '/:pathMatch(.*)*', component: { render: () => null } },
    ],
  });
  await router.push('/game/36');
  app = createApp({ render: () => h(GamePage) });
  app.use(createPinia()).use(router);
  useAuthStore().user = { id, username: 'Oak', rating: 1200, wins: 0, losses: 0, draws: 0, createdAt: '', isAdmin: false, isGuest: guest };
  useConnectionStore().set('connected');
  useI18n().setLocale(locale, false);
  app.mount(root);
  await Promise.resolve();
  await nextTick();
}
const cue = () => root.querySelector<HTMLElement>('.mobile-team-turn');
const text = () => cue()?.querySelector('strong')?.textContent;
const premove = () => root.querySelector('.mobile-team-premove')?.textContent?.trim();
async function receive(name: string, payload: unknown) {
  wire.handlers.get(name)!(payload);
  await nextTick();
}
const snapshot = (st: GameState) => receive('game:state', st);

beforeEach(() => {
  wire.handlers.clear();
  wire.connected = true;
  wire.get.mockReset().mockResolvedValue({});
  localStorage.clear();
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  root = document.createElement('div');
  document.body.append(root);
});
afterEach(() => { app?.unmount(); app = undefined; root.remove(); vi.unstubAllGlobals(); });

describe('compact classic team turn cue', () => {
  it.each([
    ['ru', true, 'Ваш ход', 'Ход напарника', 'Ход соперника', 'Можно сделать премув'],
    ['en', false, 'Your turn', 'Partner’s turn', 'Opponent’s turn', 'Premove available'],
  ] as const)('shows %s states for human participants including guests', async (locale, guest, mine, team, opposing, prep) => {
    await mount({ guest, locale });
    await snapshot(position(1));
    const strip = cue()!;
    expect(root.querySelectorAll('.mobile-team-turn')).toHaveLength(1);
    expect(strip.getAttribute('role')).toBe('status');
    expect(strip.nextElementSibling?.classList.contains('board-frame')).toBe(true);
    expect(text()).toBe(mine);
    expect(premove()).toBeUndefined();
    // The live move update, not a separate guessed turn sequence.
    await receive('game:move', { gameId: 36, boardIndex: 0, userId: 1, from: 'e2', to: 'e4',
      fenAfter: startFen.replace(' w ', ' b '), turnUserIds: [2], turnSlots: { w: 1, b: 0 } });
    expect(cue()).toBe(strip);
    expect(text()).toBe(opposing);
    expect(premove()).toBeUndefined();

    await snapshot(position(3, { turnSlots: { w: 1, b: 0 } }));
    expect(text()).toBe(team);
    expect(premove()).toBeUndefined();
    await snapshot(position(4));
    expect(cue()?.dataset.turn).toBe('opponent');
    expect(text()).toBe(opposing);
    expect(premove()).toBe(prep);
    expect(root.querySelector('.mock-team-board')?.getAttribute('data-premove')).toBe('true');
    await snapshot(position(4, { turnSlots: undefined }));
    expect(text()).toBe(opposing);
    expect(premove()).toBeUndefined(); // Do not present eligibility without an authoritative slot.
  });

  it('keeps REST-only, lost, resumed, and unrelated socket states from advertising a stale turn', async () => {
    wire.get.mockResolvedValue({ state: position(1) });
    await mount();
    const strip = cue()!;
    expect(text()).toBe('Уточняем ход…');
    await snapshot(position(1, { gameId: 37 }));
    expect(cue()?.dataset.turn).toBe('waiting');
    await snapshot(position(1));
    expect(text()).toBe('Ваш ход');
    const connection = useConnectionStore();
    wire.connected = false;
    connection.set('reconnecting');
    await snapshot(position(4));
    expect(text()).toBe('Уточняем ход…');
    expect(premove()).toBeUndefined();
    wire.connected = true;
    connection.set('connected');
    await nextTick();
    expect(cue()).toBe(strip);
    expect(cue()?.dataset.turn).toBe('waiting');
    await receive('game:move', { gameId: 36, boardIndex: 0, userId: 2, from: 'e7', to: 'e5',
      fenAfter: startFen, turnUserIds: [1], turnSlots: { w: 0, b: 1 } });
    expect(cue()?.dataset.turn).toBe('waiting');
    await snapshot(position(1, { gameId: 37 }));
    expect(cue()?.dataset.turn).toBe('waiting');
    await snapshot(position(1));
    expect(text()).toBe('Ваш ход');
    // Back-to-back connection transitions without a rendered intermediate state.
    connection.set('offline');
    connection.set('connected');
    await nextTick();
    expect(cue()?.dataset.turn).toBe('waiting');
    await snapshot(position(4));
    expect(premove()).toBe('Можно сделать премув');
    await receive('game:unavailable', { gameId: 37, error: 'Unavailable' });
    expect(cue()?.dataset.turn).toBe('opponent');
    await receive('game:unavailable', { gameId: 36, error: 'Unavailable' });
    expect(cue()?.dataset.turn).toBe('waiting');
  });

  it('uses a stable neutral slot for pause, saving, or an invalid turn, then hides it after the game', async () => {
    await mount();
    await snapshot(position(4));
    const strip = cue();
    await snapshot(position(4, { botPacing: { controlledBoard: 0, waiting: false, paused: true, pauseAllowed: true } }));
    expect(cue()).toBe(strip);
    expect(text()).toBe('Пауза');
    expect(premove()).toBeUndefined();
    await snapshot(position(1, { savingResult: true }));
    expect(cue()).toBe(strip);
    expect(cue()?.dataset.turn).toBe('waiting');
    await snapshot(position(955));
    expect(cue()?.dataset.turn).toBe('waiting');
    await snapshot(position(1, { turns: ['b'] }));
    expect(cue()?.dataset.turn).toBe('waiting');
    await snapshot(position(1, { status: 'finished', result: '1-0', reason: 'resign' }));
    expect(cue()).toBeNull();
  });

  it('leaves the desktop queue in place with no second announcement', async () => {
    await mount({ compact: false });
    await snapshot(position(1));
    expect(cue()).toBeNull();
    expect(root.querySelectorAll('.queue-panel .queue-item')).toHaveLength(4);
  });

  it('does not appear for spectators or bots', async () => {
    await mount({ id: 99 });
    await snapshot(position(1));
    expect(cue()).toBeNull();
    useAuthStore().user!.id = 1;
    await snapshot(position(1, { participants: seats.map(p => ({ ...p, isBot: p.userId === 1 })) }));
    expect(cue()).toBeNull();
  });

  it.each(['bughouse', 'crazyhouse', 'crazyhouse-team'] as const)('does not change the %s live board', async mode => {
    await mount();
    const participants = mode === 'crazyhouse' ? seats.slice(0, 2) : seats.map(p => ({
      ...p, boardIndex: (mode === 'bughouse' && p.userId > 2 ? 1 : 0) as 0 | 1,
    }));
    const multiBoard = mode === 'bughouse';
    await snapshot(position(1, {
      mode, participants, fens: multiBoard ? [startFen, startFen] : [startFen],
      pockets: participants.map(() => DEFAULT_POCKET()), clocksActive: multiBoard ? ['w','w'] : ['w'],
    }));
    expect(cue()).toBeNull();
    expect(root.querySelectorAll('.board-frame')).toHaveLength(multiBoard ? 2 : 1);
  });
});
