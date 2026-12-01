import { describe, expect, it } from 'vitest';
import { isShuffledRank, MultiChess, shuffledStartFen, supportsShuffledStart } from 'shared';
import { TeamGame } from '../src/game/teamGame.js';
import { randomShuffledRank } from '../src/game/shuffled.js';
import { buildPgn } from '../src/games/pgn.js';
import { archiveFilters } from '../src/users/archiveFilters.js';

const rank = 'bnrqknrb';

describe('shuffled support and first position', () => {
  it('produces a variety of legal nonstandard back ranks', () => {
    const draws = Array.from({ length: 50 }, randomShuffledRank);
    expect(new Set(draws).size).toBeGreaterThan(10);
    for (const draw of draws) {
      expect(draw).not.toBe('rnbqkbnr');
      expect(isShuffledRank(draw)).toBe(true);
    }
    expect(isShuffledRank('rnbqnbkr')).toBe(true);
    expect(isShuffledRank('kqrrnbbn')).toBe(false);
    expect(isShuffledRank('rbnqkbnr')).toBe(false);
  });

  it('keeps pawn ranks and alternating partners on team, without castling', () => {
    const fen = shuffledStartFen(rank);
    const game = new TeamGame(fen);
    expect(game.fen()).toBe(fen);
    expect(game.chess.moves({ square: 'e2' })).toEqual(['e3', 'e4']);
    game.applyMove('w', 0, 'e2', 'e4');
    expect(game.fen().split(' ')[2]).toBe('-');
    expect(game.turn()).toBe('b');
    expect(game.nextSlotFor('w')).toBe(1);
    expect(new TeamGame().fen().split(' ')[2]).toBe('KQkq');
  });

  it.each(['three-player', 'four-player'] as const)('installs the same oriented order and leaves every pawn in %s', mode => {
    const standard = MultiChess.create(mode).snapshot();
    const engine = MultiChess.create(mode, rank);
    const before = engine.snapshot();
    for (let seat = 0; seat < engine.topology.seats; seat++) {
      const pieces = Object.entries(before.board).filter(([, piece]) => piece.seat === seat);
      const pawns = pieces.filter(([, piece]) => piece.role === 'p');
      expect(pawns).toHaveLength(8);
      for (const [sq, p] of pawns) expect(standard.board[sq]).toEqual(p);
      const row = pieces.filter(([, p]) => p.role !== 'p');
      if (mode === 'four-player' && (seat === 1 || seat === 2)) row.reverse();
      expect(row.map(([, p]) => p.role).join('')).toBe(rank);
      expect(before.castling[seat]).toEqual([false, false]);
      expect(engine.legalMoves(seat).size).toBeGreaterThan(0);
    }
    const restored = MultiChess.fromSnapshot(before);
    const [from, targets] = [...engine.legalMoves()][0]!;
    engine.move(0, from, targets[0]!);
    restored.move(0, from, targets[0]!);
    expect(restored.serialize()).toBe(engine.serialize());
    expect(standard.castling[0]).toEqual([true, true]);
  });

  it('whitelists the exact implemented modes and filters archive rows', () => {
    expect(['team', 'three-player', 'four-player', 'double', 'bughouse', 'crazyhouse', 'crazyhouse-team'].filter(supportsShuffledStart)).toEqual(['team', 'three-player', 'four-player']);
    expect(() => MultiChess.create('double', rank)).toThrow();
    expect(archiveFilters({ layout: 'shuffled' })).toEqual([{ startLayout: 'shuffled' }]);
    expect(archiveFilters({ layout: 'invalid' })).toEqual([]);
  });

  it('writes standard PGN setup tags and derives SAN from the shuffled board', () => {
    const pgn = buildPgn({
      id: 10, mode: 'team', shuffledRank: rank, result: '*', reason: null,
      noClock: true, baseMin: 0, incSec: 0, startedAt: new Date(0), endedAt: null, participants: [],
    }, [{ boardIndex: 0, ply: 1, from: 'b2', to: 'b4', promotion: null, dropPiece: null }]);
    expect(pgn).toContain('[SetUp "1"]');
    expect(pgn).toContain(`[FEN "${shuffledStartFen(rank)}"]`);
    expect(pgn).toContain('1. b4 *');
    expect(pgn).not.toContain('Chess960');
  });
});
