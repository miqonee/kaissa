import { expect, it } from 'vitest';
import { BughouseGame } from 'shared/bughouse';
import { puzzleFen, solution } from '../src/collection/pocket';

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
