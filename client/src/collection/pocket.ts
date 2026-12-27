import { Chess } from 'chess.js';

export const puzzleFen = 'r2q2rk/ppp3pp/2np4/4p3/2B1P3/3P4/PPP2PPP/R2Q1RK1 w - - 0 1';
export const solution = 'f7';
export const knightIcon = '/pieces/cburnett/wN.svg';
export const board = new Chess(puzzleFen)
  .board()
  .flat()
  .map((piece, i) => ({
    square: 'abcdefgh'[i % 8] + (8 - Math.floor(i / 8)),
    dark: ((i % 8) + Math.floor(i / 8)) % 2 === 1,
    src: piece ? '/pieces/cburnett/' + piece.color + piece.type.toUpperCase() + '.svg' : '',
  }));
