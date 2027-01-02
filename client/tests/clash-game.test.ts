// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, shallowRef, type App } from 'vue';
import { Chess } from 'chess.js';
import { createPinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import type { ClashBoard, GameState } from 'shared';
import { useAuthStore } from '../src/stores/auth';
import { useConnectionStore } from '../src/stores/connection';
import { clashHint, clashMoveCue, clashResult } from '../src/game/clash';
import ClashGamePage from '../src/pages/ClashGamePage.vue';

const wire = vi.hoisted(() => ({ connected:true, handlers: new Map<string, Function>(), emit:vi.fn() }));
vi.mock('../src/api/socket', () => ({
  getSocket: () => ({ ...wire, on: (event:string, fn:Function) => wire.handlers.set(event, fn), off:vi.fn() }),
  onSocketResync: () => () => {},
}));
vi.mock('../src/components/ChessBoard.vue', () => ({ default: {
  props:['fen'], render() { return h('div', { class:'fake-board' }); },
} }));

const board = (id:0|1, extra:Partial<ClashBoard> = {}): ClashBoard => ({
  id, white:id === 0 ? [1] : [4], black:id === 0 ? [3] : [2], whiteTeam:id === 0 ? 1 : 2,
  mover:id === 0 ? 1 : 4, turn:'w', fen:new Chess().fen(), last:null, moves:[],
  clocks:[180000,180000], active:'w', outcome:null, reason:null, ...extra,
});
const start = (): GameState => ({
  gameId:7, mode:'duo-clash', status:'active', result:'*', reason:null, assist:true,
  timeControl:{ kind:'clock', baseMin:3, incSec:0 }, startedAt:Date.now(), moveNumber:1,
  turnUserIds:[1,4], fens:[], turns:['w','w'], clocks:[], clocksActive:['w','w'], pockets:null,
  clash:{ stage:'duels', score:[0,0], boards:[board(0),board(1)] },
  participants:[1,2,3,4].map(userId => ({
    userId, username:'Player'+userId, team:userId < 3 ? 1 : 2, color:[1,4].includes(userId) ? 'w' : 'b',
    boardIndex:userId % 2 ? 0 : 1, moveSlot:0, ratingBefore:1200, ratingAfter:null,
  })),
});
const state = shallowRef(start());
let root: HTMLElement;
let app: App;
const button = (selector:string) => document.querySelector<HTMLButtonElement>(selector)!;

describe('Duo Clash match', () => {
  beforeEach(async () => {
    wire.handlers.clear(); wire.emit.mockClear(); localStorage.clear();
    state.value = start();
    const router = createRouter({ history:createMemoryHistory(), routes:[{path:'/:path(.*)',component:{render:()=>null}}] });
    await router.push('/game/7');
    root = document.createElement('div'); document.body.appendChild(root);
    app = createApp({ render: () => h(ClashGamePage, { initialState:state.value }) });
    const pinia = createPinia();
    app.use(pinia).use(router);
    useAuthStore(pinia).user = { id:1, username:'Player1' } as any;
    app.mount(root);
  });
  afterEach(() => {
    app.unmount(); root.remove(); vi.unstubAllGlobals();
  });
  it('puts the player’s duel first and keeps the spectator counter outside the board grid on desktop', async () => {
    useAuthStore().user = { id:2, username:'Player2' } as any;
    useConnectionStore().viewers[7] = 3;
    await nextTick();
    const first = root.querySelector('.table')!;
    expect(first.querySelector('.table-head strong')?.textContent).toBe('Ваша доска');
    expect(first.querySelector('.bottom .player')?.textContent).toContain('Player2');
    expect(root.querySelector('.arrow-controls, .recipient-toggle, .edit-arrows')).toBeNull();
    expect(document.body.querySelector(':scope > .viewers:not(.inline) .viewer-trigger')?.textContent).toContain('3');
    expect(root.querySelector('.chat-fab')).toBeTruthy();
    button('.resign').click(); await nextTick();
    button('.resign-dialog .danger').click();
    expect(wire.emit).toHaveBeenCalledWith('game:resign',7,1);
  });
  it('offers the compact destination switch only when the teammate can receive arrows', async () => {
    state.value = { ...state.value, clash:{ stage:'duels', score:[0,1],
      boards:[board(0,{outcome:'b',reason:'timeout',mover:null}), board(1)] } };
    await nextTick();
    expect(root.querySelector('.arrow-controls')).toBeNull();
    expect(root.querySelector('.completed .recipient-toggle')).toBeNull();
    const target = button('.table:not(.completed) .recipient-toggle');
    expect(target.getAttribute('aria-pressed')).toBe('true');
    target.click(); await nextTick();
    expect(target.textContent).toContain('Себе');
    expect(target.getAttribute('aria-pressed')).toBe('false');
    target.click(); await nextTick();
    expect(target.textContent).toContain('Напарнику');
    state.value = { ...state.value, assist:false };
    await nextTick();
    expect(root.querySelector('.recipient-toggle')).toBeNull();
  });
  it('keeps touch drawing tools folded until the pen is explicitly selected', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches:true }));
    vi.stubGlobal('innerWidth',390);
    window.dispatchEvent(new Event('resize')); await nextTick();
    expect(root.querySelector('.arrow-controls')).toBeNull();
    const pen = button('.table-head .pen');
    expect(pen.getAttribute('aria-label')).toBe('Стрелки');
    expect(pen.textContent?.trim()).toBe('');
    pen.click(); await nextTick();
    expect(pen.textContent).toContain('Готово');
    expect(root.querySelectorAll('.tools .swatch')).toHaveLength(4);
    expect(root.querySelector('.tools .recipient, .tools .private')).toBeNull();
    button('.table-head .pen').click(); await nextTick();
    expect(root.querySelector('.arrow-controls')).toBeNull();
  });
  it('lets players return directly to a live turn without a resignation button over the other board', async () => {
    vi.stubGlobal('innerWidth',390);
    window.dispatchEvent(new Event('resize')); await nextTick();
    button('.select-board').click(); await nextTick();
    expect(button('.return').textContent).toContain('Ваш ход');
    expect(button('.resign')).toBeNull();
    button('.return').click(); await nextTick();
    expect(button('.resign')).toBeTruthy();
    expect(root.querySelector('.table:not(.compact) .your-turn')).toBeTruthy();
  });
  it('invalidates an open resignation if the partner loses and the stakes change', async () => {
    button('.resign').click(); await nextTick();
    expect(document.querySelector('.resign-dialog')?.textContent).toContain('дуэль');
    state.value = { ...state.value, clash:{ stage:'duels', score:[0,1],
      boards:[board(0), board(1,{outcome:'w',reason:'timeout',mover:null})] } };
    await nextTick();
    expect(button('.resign-dialog .danger')).toBeNull();
    expect(wire.emit).not.toHaveBeenCalledWith('game:resign',7,0);
    button('.resign').click(); await nextTick();
    expect(document.querySelector('.resign-dialog')?.textContent).toContain('весь матч');
    button('.resign-dialog .danger').click();
    expect(wire.emit).toHaveBeenCalledWith('game:resign',7,0);
  });
  it('cancels the dialog when the socket disconnects and waits for a new snapshot', async () => {
    button('.resign').click(); await nextTick();
    wire.handlers.get('disconnect')!();
    await nextTick();
    expect(button('.resign-dialog .danger')).toBeNull();
    expect(button('.resign')).toBeNull();
    state.value = start(); await nextTick();
    expect(button('.resign')).toBeTruthy();
  });
  it('shows team-relative results and navigates an archived board with keys or the move list', async () => {
    const chess = new Chess();
    chess.move('e4'); chess.move('e5');
    state.value = { ...state.value, status:'finished', result:'1-0', endBoardIndex:1,
      clash:{ stage:'duels', score:[2,0], boards:[
        board(0,{outcome:'w',mover:null,reason:'resign'}),
        board(1,{outcome:'b',mover:null,reason:'resign', moves:['e4','e5'],fen:chess.fen()}),
      ] } };
    await nextTick();
    expect([...root.querySelectorAll('.receipt span')].map(e=>e.textContent)).toEqual(['Победа','Победа']);
    window.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft'})); await nextTick();
    expect(root.querySelector('.replay-controls')?.textContent).toContain('1 / 2');
    button('.move-log button:last-child').click(); await nextTick();
    expect(root.querySelector('[aria-current=step]')?.textContent).toBe('e5');
    button('.receipt').click(); await nextTick();
    expect(root.querySelector('.replay-controls')?.textContent).toContain('0 / 0');
  });
});

describe('Duo Clash feedback', () => {
  it('explains each way to win or force a final while a partner waits', () => {
    const duel = start().clash!;
    duel.boards[1].outcome = 'b';
    duel.score = [1,0];
    expect(clashHint(duel,1,false)).toContain('хватит ничьей');
    expect(clashHint(duel,2,false)).toContain('нужна победа');
    expect(clashResult(duel.boards[1],undefined,true)).toBe('0–1');
    duel.boards[1].outcome = 'draw';
    duel.score = [0.5,0.5];
    expect(clashHint(duel,1,true)).toContain('2×2');
    expect(clashHint({...duel,stage:'team-final'},1,false)).toContain('Ничья завершит матч');
  });
  it('only plays feedback for one new move on the same board', () => {
    const before = board(0);
    expect(clashMoveCue(before,board(1,{moves:['e4']}))).toBeUndefined();
    expect(clashMoveCue(before,board(0,{moves:['e4','e5']}))).toBeUndefined();
    expect(clashMoveCue(before,board(0))).toBeUndefined();
    expect(clashMoveCue(before,board(0,{moves:['Bxf7+']}))).toBe('check');
    expect(clashMoveCue(before,board(0,{moves:['O-O']}))).toBe('castle');
    expect(clashMoveCue(before,board(0,{moves:['Nxe4']}))).toBe('capture');
  });
});
