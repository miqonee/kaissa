import { randomInt } from 'node:crypto';
import { isShuffledRank } from 'shared';

// Rejection sampling over all unique permutations gives equal weight to every
// valid position. Exclude the standard array (which would merely lose castling).
export function randomShuffledRank(): string {
  for (;;) {
    const pieces = 'rnbqkbnr'.split('');
    for (let i = pieces.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [pieces[i], pieces[j]] = [pieces[j], pieces[i]];
    }
    const rank = pieces.join('');
    if (rank !== 'rnbqkbnr' && isShuffledRank(rank)) return rank;
  }
}
