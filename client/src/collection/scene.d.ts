import type { Piece } from './catalog';
declare const scene: {
  show(items: Piece[], done: () => void, options?: { mode?: 'earned'|'guest'|'catalog'; onShown?: (item: Piece) => void }): void;
  close(): void;
};
export default scene;
