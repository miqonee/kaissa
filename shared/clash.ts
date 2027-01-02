import type { EndReason, TimeControl } from './index.js';

export type ClashBoardId = 0 | 1 | 2 | 3;
export type ClashStage = 'duels' | 'final' | 'team-final';
// The last game always has a shared five-minute clock per team, even in an untimed match.
export function clashTimeControl(board: ClashBoardId, opening: TimeControl): TimeControl {
  return board === 3 ? { kind: 'clock', baseMin: 5, incSec: 0 } : opening;
}

export interface ClashBoard {
  id: ClashBoardId;
  // Sides are independent of the team that has white in the first game.
  white: number[];
  black: number[];
  whiteTeam: 1 | 2;
  fen: string;
  turn: 'w' | 'b';
  mover: number | null;
  clocks: [number, number] | null;
  active: 'w' | 'b' | null;
  outcome: 'w' | 'b' | 'draw' | null;
  reason: EndReason | null;
  last: [string, string] | null;
  moves: string[];
}
export interface ClashState {
  stage: ClashStage;
  boards: ClashBoard[];
  score: [number, number];
}
export function currentBoards(state: ClashState): ClashBoard[] {
  return state.stage === 'duels' ? state.boards.slice(0, 2) : state.boards.slice(-1);
}
export function boardColor(board: ClashBoard, uid: number) {
  return board.white.includes(uid) ? 'w' : board.black.includes(uid) ? 'b' : null;
}
export function clashAssistBoard(state: ClashState, uid: number, partnerId: number) {
  if (state.stage === 'team-final') return;
  const board = currentBoards(state).find(b => !b.outcome && boardColor(b, partnerId));
  if (!board || boardColor(board, uid)) return;
  const own = state.boards.slice(0, 2).find(b => boardColor(b, uid));
  if (own?.outcome && own.outcome !== boardColor(own, uid)) return board;
}
export interface AssistArrow {
  from: string;
  to: string;
  color: 'green' | 'red' | 'blue' | 'purple';
  /** Moves on this board since the arrow was drawn. Fresh arrows omit the field. */
  age?: 1 | 2;
}

// The same rule drives local marks and the private snapshot restored on reconnect.
export function advanceAssistArrows(arrows: AssistArrow[], plies: number): AssistArrow[] {
  if (plies === 0) return arrows;
  if (plies < 0 || plies > 2) return [];
  return arrows.flatMap(arrow => {
    const age = (arrow.age ?? 0) + plies;
    return age === 1 || age === 2 ? [{ ...arrow, age }] : [];
  });
}

export interface AssistUpdate {
  gameId: number;
  board: number;
  ply: number;
  arrows: AssistArrow[];
}
