// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import { createPinia } from 'pinia';
import { Chess } from 'chess.js';
import { MultiChess, shuffledStartFen, type GameSummary, type MoveRecord, type GameMode, type StartLayout } from 'shared';
import CreateLobbyModal from '../src/components/CreateLobbyModal.vue';
import { buildReplay, START_FEN } from '../src/game/replay';

const rank = 'bnrqknrb';
const game = (mode: GameMode): GameSummary => ({
  id: 1, mode, startLayout: 'shuffled', shuffledRank: rank, status: 'finished', result: '*',
  reason: null, timeControl: { kind: 'none', baseMin: 0, incSec: 0 },
  participants: [], startedAt: '', endedAt: '',
});
const move = (from: string, to: string, fenAfter: string): MoveRecord => ({
  boardIndex: 0, ply: 1, userId: 1, from, to, fenAfter, clocksAfter: null,
});

describe('shuffled replay', () => {
  it('loads a usable team start, then matches recorded SAN/FEN', () => {
    const fen = shuffledStartFen(rank), chess = new Chess(fen);
    const m = chess.move({ from: 'f1', to: 'g3' });
    const replay = buildReplay(game('team'), [move(m.from, m.to, chess.fen())]);
    expect(replay.frames[0].boards[0].fen).toBe(fen);
    expect(replay.frames[1].boards[0].fen).toBe(chess.fen());
    expect(replay.moves[0]).toMatchObject({ san: m.san, ok: true });
    expect(buildReplay({ ...game('team'), startLayout: undefined }, []).frames[0].boards[0].fen).toBe(START_FEN);
  });

  it.each(['three-player', 'four-player'] as const)('uses the recorded rank from ply zero for %s', mode => {
    const chess = MultiChess.create(mode, rank);
    const fen = chess.serialize();
    const [from, to] = [...chess.legalMoves()][0];
    chess.move(0, from, to[0]);
    const replay = buildReplay(game(mode), [move(from, to[0], chess.serialize())]);
    expect(replay.frames[0].boards[0].fen).toBe(fen);
    expect(replay.frames[1].boards[0].fen).toBe(chess.serialize());
    expect(replay.moves[0].ok).toBe(true);
  });
});

describe('shuffled create modal', () => {
  let app: App | undefined;
  let host: HTMLDivElement | undefined;
  afterEach(() => { app?.unmount(); host?.remove(); });
  const open = async (initialMode: GameMode, initialLayout: StartLayout = 'shuffled') => {
    const calls: Record<string, unknown>[] = [];
    host = document.createElement('div'); document.body.append(host);
    app = createApp({ render: () => h(CreateLobbyModal, { initialMode, initialLayout, onCreate: p => calls.push(p) }) });
    app.use(createPinia()).mount(host);
    await nextTick();
    return {
      toggle: () => host?.querySelector<HTMLButtonElement>('#shuffled-start[role=switch]'),
      submit: () => host?.querySelector<HTMLButtonElement>('.modal-foot .primary')?.click(),
      calls,
    };
  };

  it.each(['team', 'three-player', 'four-player'] as const)('preselects shuffled for a supported %s CTA', async mode => {
    const modal = await open(mode);
    expect(modal.toggle()?.getAttribute('aria-checked')).toBe('true');
    modal.submit();
    expect(modal.calls[0]).toMatchObject({ mode, startLayout: 'shuffled' });
  });

  it('defaults off for ordinary creation and can be turned on', async () => {
    const modal = await open('team', 'standard');
    expect(modal.toggle()?.getAttribute('aria-checked')).toBe('false');
    modal.submit();
    expect(modal.calls[0]).not.toHaveProperty('startLayout');
    modal.toggle()?.click();
    await nextTick();
    modal.submit();
    expect(modal.calls[1]).toMatchObject({ mode: 'team', startLayout: 'shuffled' });
  });

  it('does not emit shuffled for unsupported modes even if passed an initial shuffle option', async () => {
    const modal = await open('bughouse');
    expect(modal.toggle()).toBeNull();
    modal.submit();
    expect(modal.calls[0]).toMatchObject({ mode: 'bughouse' });
    expect(modal.calls[0]).not.toHaveProperty('startLayout');
  });
});
