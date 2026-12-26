import { expect, it } from 'vitest';
import type { YearReview } from 'shared';
import { yearCards } from '../src/collection/yearArt';

const review: YearReview = {
  year: 2026,
  games: 58,
  recordedGames: 23,
  moves: 140,
  wins: 8,
  bestStreak: 0,
  teamGames: 0,
  titles: [],
  clubGames: 0,
  clubMoves: 0,
};

it('labels partial move counts and never presents missing history as a zero', () => {
  const cards = yearCards(review, false, 0, []);
  expect(cards[0].note).toContain('23 из 58');
  expect(cards.at(-1)?.value).toBe('58 партий');
  expect(cards.at(-1)?.note).toContain('Ходов в архиве');
  const saved = yearCards({ ...review, moves: 0, recordedGames: 0 }, true, 0, []);
  expect(saved.map((a) => a.title)).toEqual(['Your wins', 'Year in review']);
  expect(saved.at(-1)?.note).toBe('Wins · 8');
});

it('keeps the style selector immediately before the summary with or without a streak', () => {
  const titles = [
    { id: 8, value: 15, total: 23 },
    { id: 9, value: 20, total: 23 },
  ];
  for (const bestStreak of [0, 3]) {
    const data = { ...review, titles, bestStreak, clubGames: 200, clubMoves: 7400 };
    const cards = yearCards(data, true, 1, []);
    expect(cards.at(-2)?.value).toBe('Sprinter');
    expect(cards).toHaveLength(bestStreak ? 6 : 5);
  }
});
