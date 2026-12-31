import { Chess, type Piece } from 'chess.js';

export const puzzleFen = 'r2q2rk/ppp3pp/2np4/4p3/2B1P3/3P4/PPP2PPP/R2Q1RK1 w - - 0 1';
export const solution = 'f7';
const knight = { color: 'w', type: 'n' } as const;
const icon = (piece: Piece | null) =>
  piece ? '/pieces/cburnett/' + piece.color + piece.type.toUpperCase() + '.svg' : '';
export const knightIcon = icon(knight);
export const board = new Chess(puzzleFen)
  .board()
  .flat()
  .map((piece, i) => ({
    square: 'abcdefgh'[i % 8] + (8 - Math.floor(i / 8)),
    dark: ((i % 8) + Math.floor(i / 8)) % 2 === 1,
    piece,
    src: icon(piece),
  }));

const english = { p: 'pawn', r: 'rook', n: 'knight', b: 'bishop', q: 'queen', k: 'king' };
const russian = { p: 'пешка', r: 'ладья', n: 'конь', b: 'слон', q: 'ферзь', k: 'король' };
function pieceLabel(piece: Piece | null, en: boolean) {
  if (!piece) return en ? 'empty' : 'свободно';
  const { color, type } = piece;
  if (en) return (color === 'w' ? 'white ' : 'black ') + english[type];
  const feminine = type === 'p' || type === 'r';
  return (color === 'w' ? 'бел' : 'чёрн') + (feminine ? 'ая ' : 'ый ') + russian[type];
}

export function lessonSquares(en: boolean, solved: boolean) {
  return board.map(({ square, dark, piece }) => {
    const visible = solved && square === solution ? knight : piece;
    return { square, dark, src: icon(visible), label: square + ', ' + pieceLabel(visible, en) };
  });
}
