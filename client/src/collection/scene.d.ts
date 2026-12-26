import type { Piece } from './catalog';
declare const scene: {
  show(items: Piece[], done: () => void, options?: { onShown?: (item: Piece) => void }): void;
  close(): void;
};
export default scene;
