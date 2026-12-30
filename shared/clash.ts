import type { EndReason } from './index.js';

export const ARMAGEDDON_MS = { w: 180_000, b: 120_000 };
export type ClashBoardId = 0 | 1 | 2 | 3;
export type ClashStage = 'duels' | 'final' | 'armageddon';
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
  if (state.stage === 'armageddon') return;
  const board = currentBoards(state).find(b => !b.outcome && boardColor(b, partnerId));
  if (!board || boardColor(board, uid)) return;
  const own = state.boards.slice(0, 2).find(b => boardColor(b, uid));
  if (own?.outcome && own.outcome !== boardColor(own, uid)) return board;
}
export interface AssistArrow {
  from: string;
  to: string;
  color: 'green' | 'red' | 'blue' | 'purple';
}
export interface AssistUpdate {
  gameId: number;
  board: number;
  ply: number;
  arrows: AssistArrow[];
}
