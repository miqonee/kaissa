import { describe, expect, it } from 'vitest';
import { isGuestRatingMatch, multiplayerEloDelta, ratingKind } from '../src/ratings/service.js';

describe('Multiplayer FFA Elo rating calculation', () => {
  it('rates Double Chess only when both teams contain a permanent human', () => {
    expect(ratingKind([{ team: 1 }, { team: 1 }, { team: 2, isBot: true }, { team: 2, isBot: true }], 'double')).toBe('bots');
    expect(ratingKind([{ team: 1 }, { team: 1, isBot: true }, { team: 2 }, { team: 2, isBot: true }], 'double')).toBe('rated');
    expect(ratingKind([{ team: 1, isGuest: true }, { team: 2 }], 'double')).toBe('guest');
  });
  it('computes pairwise Elo deltas ordered by placement and sums to ~0 for equal ratings', () => {
    const players = [
      { uid: 1, ratingBefore: 1200, place: 1 },
      { uid: 2, ratingBefore: 1200, place: 2 },
      { uid: 3, ratingBefore: 1200, place: 3 },
      { uid: 4, ratingBefore: 1200, place: 4 },
    ];
    const deltas = players.map((p) => multiplayerEloDelta(p, players));
    // 1st beats 3 opponents (+16), 2nd beats 2 and loses 1 (+5), 3rd beats 1 and loses 2 (-5), 4th loses 3 (-16)
    expect(deltas).toEqual([16, 5, -5, -16]);
    expect(deltas.reduce((a, b) => a + b, 0)).toBe(0);
  });

  it('determines ratingKind for multiplayer based on >=2 humans and no guests', () => {
    expect(
      ratingKind(
        [
          { team: 1, isBot: false },
          { team: 2, isBot: false },
          { team: 3, isBot: true },
        ],
        'three-player',
      ),
    ).toBe('rated');

    expect(
      ratingKind(
        [
          { team: 1, isBot: false },
          { team: 2, isBot: true },
          { team: 3, isBot: true },
        ],
        'three-player',
      ),
    ).toBe('bots');

    expect(
      ratingKind(
        [
          { team: 1, isBot: false, isGuest: true },
          { team: 2, isBot: false },
          { team: 3, isBot: false },
        ],
        'three-player',
      ),
    ).toBe('guest');
  });
});

describe('Guest FFA4 Elo eligibility', () => {
  const allGuests = {
    id: 1,
    mode: 'four-player' as const,
    ratingKind: 'guest' as const,
    participants: [1, 2, 3, 4].map(uid => ({
      uid, team: uid, place: uid, isGuest: true, isBot: false, ratingBefore: 1200, ratingAfter: null,
    })),
  };
  it('accepts eligible terminal genuine guest standings on the standard board', () => {
    expect(isGuestRatingMatch(allGuests, 'ffa', 'last-standing')).toBe(true);
    expect(isGuestRatingMatch({ ...allGuests, startLayout: 'standard' }, 'ffa', 'resign')).toBe(true);
  });
  it('leaves public Elo, shuffled games, bots, mixed tables, demos and abandoned games untouched', () => {
    const withSeat = (flags: Record<string, unknown>) => ({
      ...allGuests, participants: allGuests.participants.map((p, i) => i === 0 ? { ...p, ...flags } : p),
    });
    expect(isGuestRatingMatch({ ...allGuests, ratingKind: 'rated' }, 'ffa', 'last-standing')).toBe(false);
    expect(isGuestRatingMatch({ ...allGuests, startLayout: 'shuffled' }, 'ffa', 'last-standing')).toBe(false);
    expect(isGuestRatingMatch({ ...allGuests, mode: 'three-player' }, 'ffa', 'last-standing')).toBe(false);
    expect(isGuestRatingMatch({ ...allGuests, id: -1 }, 'ffa', 'last-standing')).toBe(false);
    expect(isGuestRatingMatch(withSeat({ isBot: true }), 'ffa', 'last-standing')).toBe(false);
    expect(isGuestRatingMatch(withSeat({ isGuest: false }), 'ffa', 'last-standing')).toBe(false);
    expect(isGuestRatingMatch(withSeat({ uid: 2 }), 'ffa', 'last-standing')).toBe(false);
    expect(isGuestRatingMatch(withSeat({ place: null }), 'ffa', 'last-standing')).toBe(false);
    expect(isGuestRatingMatch(allGuests, 'ffa', 'abandoned')).toBe(false);
    expect(isGuestRatingMatch(allGuests, '*', 'resign')).toBe(false);
  });
});
