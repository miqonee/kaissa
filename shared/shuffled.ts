export type StartLayout = 'standard' | 'shuffled';
export type BackRankRole = 'r' | 'n' | 'b' | 'q' | 'k';

export const supportsShuffledStart = (mode: unknown): boolean =>
  mode === 'team' || mode === 'three-player' || mode === 'four-player';
export const shuffledStartLabel = (locale: string) =>
  locale === 'en' ? 'Shuffled setup' : 'Случайная расстановка';

export function isShuffledRank(rank: unknown): rank is string {
  if (typeof rank !== 'string' || [...rank].sort().join('') !== 'bbknnqrr') return false;
  const king = rank.indexOf('k');
  return king > rank.indexOf('r') && king < rank.lastIndexOf('r')
    && rank.indexOf('b') % 2 !== rank.lastIndexOf('b') % 2;
}

export function shuffledStartFen(rank: string): string {
  if (!isShuffledRank(rank)) throw new Error('Invalid shuffled back rank');
  return `${rank}/pppppppp/8/8/8/8/PPPPPPPP/${rank.toUpperCase()} w - - 0 1`;
}
