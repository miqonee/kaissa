import { expect, it } from 'vitest';
import type { ClubReview, YearReview } from 'shared';
import { yearCards, clubCards } from '../src/collection/yearDeck';

const review: YearReview = {
  year: 2026,
  games: 58,
  recordedGames: 23,
  moves: 140,
  wins: 8,
  bestStreak: 0,
  teamGames: 0,
  titles: [],
  activeDays: 11,
  hours: Array.from({ length: 24 }, (_, i) => (i === 23 ? 23 : 0)),
  knightPasses: 0,
  duo: null,
  rating: null,
};

it('labels partial move counts and never presents missing history as a zero', () => {
  const cards = yearCards(review, false, 0, 'Vega');
  expect(cards[0].copy).toContain('23 из 58');
  expect(cards.at(-1)?.alt).toContain('58 партий');
  expect(cards.at(-1)?.alt).toContain('140 ходов в архиве');
  expect(cards.find((c) => c.art === 'rhythm')?.alt).toContain('23:00–00:00');
  const saved = yearCards({ ...review, moves: 0, recordedGames: 0 }, true, 0, 'Vega');
  expect(saved.map((a) => a.alt)).toEqual(['58 games · 8 wins · 14%']);
});

it('fits six pages, keeps the style selector in place and shows real rating changes', () => {
  const titles = [
    { id: 8, value: 15, total: 23 },
    { id: 9, value: 20, total: 23 },
  ];
  const data: YearReview = {
    ...review,
    titles,
    knightPasses: 5,
    duo: { username: 'Nord', games: 12, wins: 4 },
    rating: { mode: 'team', games: 4, start: 1200, end: 1180 },
  };
  const cards = yearCards(data, true, 1, 'Vega');
  expect(cards.map((c) => c.art)).toEqual(['moves', 'duo', 'pass', 'style-9', 'rating-down', 'summary']);
  expect(cards[1].alt).toContain('Vega × Nord');
  expect(cards[3].title).toBe('Sprinter');
  expect(cards[4].alt).toContain('-20 Elo');
  for (const [end, art] of [
    [1200, 'rating-even'],
    [1248, 'rating'],
  ] as const) {
    const deck = yearCards({ ...data, rating: { ...data.rating!, end } }, false, 1, 'Vega');
    expect(deck[4].art).toBe(art);
  }
  expect(yearCards({ ...data, rating: null }, false, 0, 'Vega')[3].title).toBe('Ночной стратег');
});

it('renders a separate club series with a public record or a per-game average', () => {
  const club: ClubReview = {
    year: 2026,
    games: 150,
    players: 23,
    moves: 4500,
    humanMoves: 3100,
    modes: [
      { mode: 'team', games: 149 },
      { mode: 'bughouse', games: 1 },
    ],
    record: null,
  };
  const cards = clubCards(club, true);
  expect(cards.map((c) => c.art)).toEqual(['club', 'modes', 'record']);
  expect(cards[0].alt).toBe('4,500 moves · 150 games · 23 players');
  expect(cards[0].copy).toContain('1,400');
  expect(cards[1].alt).toContain('Bughouse <1%');
  expect(cards[2].alt).toContain('30 moves');
  const recorded = clubCards(
    { ...club, record: { mode: 'team', moves: 171, minutes: 62, day: '2026-10-12' } },
    false,
  );
  expect(recorded[2].alt).toContain('171 ход');
  expect(recorded[2].alt).toContain('12 октября');
  expect(recorded[2].alt).toContain('1 ч 2 мин');
  expect(clubCards({ ...club, games: 0, moves: 0, players: 0, humanMoves: 0, modes: [] }, true)).toHaveLength(1);
});
