import { describe, expect, it } from 'vitest';
import { GAME_MODES, PIECES } from 'shared';
import {
  annualStats,
  countMatch,
  initialProgress,
  levels,
  seasonYear,
  titles,
  type Match,
} from '../src/collection/rules.js';

const end = Date.UTC(2026, 11, 14);
function match(changes: Partial<Match> = {}): Match {
  return {
    id: 1,
    mode: 'team',
    status: 'finished',
    result: '1-0',
    reason: 'checkmate',
    ratingKind: 'rated',
    startedAt: new Date(end - 300000),
    endedAt: new Date(end),
    noClock: false,
    baseMin: 3,
    incSec: 0,
    endBoardIndex: 0,
    participants: [1, 2, 3, 4].map((userId) => ({
      userId,
      team: userId % 2 ? 1 : 2,
      ratingBefore: userId % 2 ? 1200 : 1350,
      place: null,
      user: { isBot: false },
    })),
    moves: [1, 2, 3, 4].map((userId) => ({
      userId,
      boardIndex: 0,
      from: 'a2',
      to: 'a3',
      promotion: null,
      dropPiece: null,
    })),
    ...changes,
  };
}
describe('player collection', () => {
  it('counts a Duo Clash match once while preserving the original Seven boards goals', () => {
    const p = initialProgress();
    expect(countMatch(p, match({ mode: 'duo-clash', ratingKind: 'casual' }), 1)).toBe(true);
    expect(p).toMatchObject({ games: 1, teamGames: 1, wins: 1, moves: 1, upsets: 0 });
    expect(levels(p)[14]).toMatchObject({ grade: 0, current: 0, required: 7 });
    for (const mode of GAME_MODES) if (mode !== 'duo-clash') p.modeWins[mode] = 15;
    delete p.modeWins['duo-clash'];
    expect(levels(p)[14]).toMatchObject({ grade: 3, current: 7, required: 7 });

    const year = annualStats();
    for (const mode of Object.keys(p.modeWins)) year.modes[mode] = 5;
    p.games = 35;
    expect(titles(p, year)).toContainEqual({ id: 4, value: 7, total: 35 });
  });

  it('uses inclusive cumulative thresholds, including all seven modes and the dependent cup', () => {
    const p = initialProgress();
    expect(levels(p).every((a) => a.grade === 0)).toBe(true);
    for (let grade = 1; grade <= 3; grade++) {
      for (const { id, key, goals } of PIECES.slice(0, -1)) {
        const n = goals[grade - 1];
        if (key === 'complete') continue;
        if (key === 'modeWins') {
          for (const m of GAME_MODES) p.modeWins[m] = n;
          p.modeWins.double--;
        } else p[key] = n - 1;
        expect(levels(p)[id - 1].grade).toBe(grade - 1);
        expect(levels(p)[15].grade).toBe(grade - 1);
        if (key === 'modeWins') p.modeWins.double++;
        else p[key]++;
        expect(levels(p)[id - 1].grade).toBe(grade);
      }
      expect(levels(p)[15].grade).toBe(grade);
    }
  });

  it('rejects unfinished games, short resignations, bot accounts and participants who never moved', () => {
    const p = initialProgress(),
      mixed = match();
    mixed.participants[3].user.isBot = true;
    for (const g of [
      match({ status: 'active' }),
      match({ status: 'abandoned' }),
      match({ reason: 'resign' }),
      match({ ratingKind: 'early-resign' }),
      match({ moves: match().moves.slice(1) }),
    ])
      expect(countMatch(p, g, 1)).toBe(false);
    expect(countMatch(p, mixed, 4)).toBe(false);
    expect(p.games).toBe(0);
    expect(countMatch(p, match({ reason: 'resign', moves: Array(10).fill(match().moves[0]) }), 1)).toBe(true);
    expect(countMatch(p, match(), 1)).toBe(true);
    expect(p).toMatchObject({ games: 2, moves: 11, wins: 2, speedWins: 2, pairWins: 2, upsets: 2, teamGames: 2 });
  });

  it('recovers ordinary activity at mixed tables without treating bots as partners or opponents', () => {
    const p = initialProgress();
    const mixed = match();
    for (const seat of [2, 3]) {
      mixed.participants[seat].user.isBot = true;
      mixed.participants[seat].ratingBefore = seat === 2 ? 2000 : 800;
    }
    expect(countMatch(p, mixed, 1)).toBe(true);
    expect(p).toMatchObject({ games: 1, wins: 1, speedWins: 1, teamGames: 0, pairWins: 0, upsets: 1 });
    const practice = match({ ratingKind: 'bots' });
    for (const seat of practice.participants.slice(1)) seat.user.isBot = true;
    for (let i = 0; i < 44; i++) expect(countMatch(p, practice, 1)).toBe(true);
    expect(p).toMatchObject({
      games: 45,
      moves: 45,
      wins: 45,
      byYear: { 2026: 45 },
      speedWins: 1,
      winStreak: 1,
      modeWins: { team: 1 },
      pairWins: 0,
      teamGames: 0,
      upsets: 1,
    });
    expect(levels(p)[0]).toMatchObject({ grade: 2, current: 45 });
    expect(countMatch(p, match({ ratingKind: null, participants: practice.participants.slice(0, 1) }), 1)).toBe(
      true,
    );
    expect(p).toMatchObject({ games: 46, wins: 46, speedWins: 1, winStreak: 1 });
  });

  it('does not turn saved counters into fictitious moves, streaks or dated games', () => {
    const p = initialProgress({ games: 35, wins: 7, year: null });
    expect(
      levels(p)
        .filter((a) => a.grade)
        .map((a) => [a.id, a.grade]),
    ).toEqual([
      [1, 2],
      [3, 1],
    ]);
    expect(p).toMatchObject({ moves: 0, byYear: {}, winStreak: 0, teamGames: 0 });
    expect(Object.keys(p.byYear)).toHaveLength(0);
    const year = annualStats();
    for (const game of [
      match({ status: 'abandoned' }),
      match({ ratingKind: 'early-resign' }),
      match({ moves: [] }),
    ]) {
      expect(countMatch(p, game, 1, year)).toBe(false);
    }
    expect(year).toMatchObject({ games: 2, wins: 2 });
    expect(p).toMatchObject({ games: 35, wins: 7, byYear: { 2026: 2 } });
    expect(titles(p, year)).toEqual([]);
  });

  it('uses the moving player, actual knight type and deciding board in bughouse', () => {
    const p = initialProgress();
    const move = match().moves[0];
    const moves = [
      { ...move, userId: 2, from: 'b8', to: 'c6' },
      { ...move, from: 'd5', to: 'c6' },
      { ...move, userId: 2, from: 'a2', to: 'a1', promotion: 'n' },
      { ...move, from: 'b2', to: 'a1' },
      { ...move, userId: 2, from: '-', to: 'c4', dropPiece: 'n' },
      { ...move, from: 'b3', to: 'c4' },
      { ...move, from: '-', to: 'c7', dropPiece: 'q' },
      { ...move, boardIndex: 1, userId: 3, promotion: 'q' },
    ];
    countMatch(p, match({ mode: 'bughouse', moves }), 1);
    expect(p).toMatchObject({ knightPasses: 2, dropMates: 1, games: 1, promotions: 0, moves: 4 });
    for (const endBoardIndex of [1, null]) countMatch(p, match({ mode: 'bughouse', moves, endBoardIndex }), 1);
    expect(p.dropMates).toBe(1);
  });

  it('counts rematches at fifteen minutes with swapped colours but not after intervening games', () => {
    const p = initialProgress();
    const next = match({ result: '0-1', startedAt: new Date(end + 900000), endedAt: new Date(end + 920000) });
    next.participants.forEach((a) => (a.team = 3 - a.team));
    countMatch(p, match({ result: '0-1' }), 1);
    countMatch(p, next, 1);
    expect(p.rematchWins).toBe(1);
    for (const other of [
      match({ status: 'abandoned' }),
      match({ ratingKind: 'bots' }),
      match({ result: '1/2-1/2' }),
    ]) {
      countMatch(p, match({ result: '0-1' }), 1);
      countMatch(p, other, 1);
      countMatch(p, next, 1);
    }
    expect(p.rematchWins).toBe(1);
  });

  it('uses Monday UTC, breaks win streaks on draws, recognizes first place, and ignores unrated upsets', () => {
    const p = initialProgress();
    for (const delta of [-1, 0, 100, 604800000, 2 * 604800000]) {
      countMatch(
        p,
        match({
          endedAt: new Date(end + delta),
          result: delta === 100 ? '1/2-1/2' : '1-0',
          incSec: 2,
          ratingKind: 'guest',
        }),
        1,
      );
    }
    expect(p).toMatchObject({ weekStreak: 4, winStreak: 2, wins: 4, upsets: 0, speedWins: 0 });
    const game = match({ mode: 'four-player', result: 'ffa' });
    game.participants[0].place = 1;
    countMatch(p, game, 1);
    expect(p).toMatchObject({ arenaWins: 1, teamGames: 5, wins: 5, upsets: 0 });
  });

  it('selects independently qualified titles in priority order starting at 20 games', () => {
    const p = initialProgress(),
      year = annualStats('UTC');
    for (let i = 0; i < 20; i++) {
      expect(titles(p, year)).toEqual([]);
      countMatch(p, match({ startedAt: new Date(end + i * 86400000) }), 1, year);
    }
    expect(titles(p, year).map((t) => t.id)).toEqual([3, 8, 9]);
  });
  it('groups recorded games in local time and pairs wins with the actual teammate', () => {
    const year = annualStats('Asia/Novosibirsk');
    const p = initialProgress();
    countMatch(p, match({ startedAt: new Date('2026-10-01T16:55:00Z') }), 1, year);
    countMatch(p, match({ startedAt: new Date('2026-10-01T17:05:00Z'), result: '0-1' }), 1, year);
    countMatch(p, match({ moves: [] }), 1, year);
    expect(year.days).toEqual(new Set(['2026-10-01', '2026-10-02']));
    expect([year.hours[23], year.hours[0], year.nights.size]).toEqual([1, 1, 1]);
    expect(year.partners).toEqual({ 3: 2 });
    expect(year.duoWins).toEqual({ 3: 1 });
    expect([year.games, p.games]).toEqual([3, 2]);
  });

  it('limits each release to December 26 through January 10 UTC', () => {
    for (let year = 2025; year <= 2031; year++) {
      const first = Date.UTC(year, 11, 26),
        expires = Date.UTC(year + 1, 0, 11);
      expect(seasonYear(new Date(first - 1))).toBe(null);
      expect(seasonYear(new Date(first))).toBe(year);
      expect(seasonYear(new Date(expires - 1))).toBe(year);
      expect(seasonYear(new Date(expires))).toBe(null);
    }
  });
});
