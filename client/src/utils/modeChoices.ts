import { isCrazyhouse, type GameMode } from 'shared';

// Release snapshot by distinct players in the public leaderboard. Count the
// union of both Crazyhouse leaderboards once. Keep the order stable while playing.
// 2×2 (87), four (39), double (25), three (20), Crazyhouse (11), bughouse (9).
// Duo Clash has no leaderboard yet. The wire protocol still has eight modes.
export const MODE_CHOICES = [
  'team', 'four-player', 'double', 'three-player', 'crazyhouse', 'bughouse', 'duo-clash',
] as const satisfies readonly GameMode[];

export function modeChoice(mode: GameMode) {
  return isCrazyhouse(mode) ? 'crazyhouse' : mode;
}
