import type { ClashBoard, ClashState } from 'shared';

export function clashResult(board: ClashBoard, team: number | undefined, en: boolean): string {
  if (!board.outcome) return '–';
  if (board.outcome === 'draw') return en ? 'Draw' : 'Ничья';
  if (!team) return board.outcome === 'w' ? '1–0' : '0–1';
  const won = (board.whiteTeam === team) === (board.outcome === 'w');
  return won ? (en ? 'Win' : 'Победа') : (en ? 'Loss' : 'Поражение');
}

// Explain the next step from the live player's perspective. Both 1:1 outcomes
// have different continuations, so the score alone cannot identify the round.
export function clashHint(clash: ClashState, team: number | undefined, en: boolean): string {
  if (clash.stage === 'team-final') {
    return en ? 'Alternate moves. A draw ends the match.' : 'Ходите по очереди. Ничья завершит матч.';
  }
  if (clash.stage === 'final') {
    return en ? 'A win takes the match. A draw leads to 2×2.' : 'Победа решит матч. При ничьей играем 2×2.';
  }
  if (team && clash.boards.some(b => b.outcome)) {
    const points = clash.score[team - 1];
    if (points === 1) return en ? 'A draw is enough to win the match.' : 'Для победы в матче хватит ничьей.';
    if (points === 0) return en ? 'Win this duel to reach the final.' : 'Для выхода в финал нужна победа.';
    return en ? 'A win takes the match. A draw leads to 2×2.' : 'Победа решит матч. При ничьей играем 2×2.';
  }
  return en ? 'Two duels · one team score' : 'Две дуэли · общий счёт';
}

export function clashMoveCue(before: ClashBoard, after: ClashBoard | undefined) {
  if (!after || after.id !== before.id || after.moves.length !== before.moves.length + 1) return;
  const san = after.moves.at(-1)!;
  if (/[+#]$/.test(san)) return 'check';
  if (san.startsWith('O-O')) return 'castle';
  return san.includes('x') ? 'capture' : 'move';
}
