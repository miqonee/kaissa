import type { Piece } from './catalog';

async function image(src: string) {
  const img = new Image();
  img.src = src;
  await img.decode();
  return img;
}

// A fresh canvas and the immutable initial position keep the answer, player
// names and game identifiers out of the puzzle even after it has been solved.
export async function renderPoster(en: boolean, piece?: Piece, player?: string) {
  const [logo] = await Promise.all([
    image('/favicon.svg'),
    document.fonts.load('700 48px Spectral', 'Фигурка'),
    document.fonts.load('500 21px "IBM Plex Sans"', 'Фигурка'),
    document.fonts.load('500 15px "IBM Plex Mono"', 'Фигурка'),
  ]);
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  const c = canvas.getContext('2d', { alpha: false })!;
  c.scale(2, 2);
  const ink = '#fcf1d9',
    gold = '#e4c078',
    white = '#fffbf0';
  const rect = (x: number, y: number, w: number, h: number, fill: string | CanvasGradient) => {
    c.fillStyle = fill;
    c.fillRect(x, y, w, h);
  };
  const text = (
    s: string,
    x: number,
    y: number,
    font: string,
    color = ink,
    align: CanvasTextAlign = 'left',
    tracking = 0,
    maxWidth = 480,
  ) => {
    c.font = font;
    c.textAlign = align;
    c.letterSpacing = tracking + 'px';
    c.fillStyle = color;
    c.fillText(s, x, y, maxWidth);
  };
  const serif = (n: number) => '700 ' + n + 'px Spectral, Georgia, serif',
    mono = (n: number) => '500 ' + n + 'px "IBM Plex Mono",monospace',
    sans = (n: number) => '500 ' + n + 'px "IBM Plex Sans",sans-serif';
  const bg = c.createLinearGradient(0, 0, 540, 675);
  bg.addColorStop(0, '#1d493a');
  bg.addColorStop(0.72, '#122f27');
  bg.addColorStop(1, '#0e2723');
  rect(0, 0, 540, 675, bg);
  c.drawImage(logo, 30, 23, 36, 36);
  text('DuoChess', 75, 50, serif(25), ink, 'left', -0.7);
  if (!piece) {
    const { board, knightIcon } = await import('shared/pocket');
    const icons = new Map(
      await Promise.all(
        [...new Set([knightIcon, ...board.map((s) => s.src).filter(Boolean)])].map(
          async (src) => [src, await image(src)] as const,
        ),
      ),
    );
    text(en ? 'BUGHOUSE  /  01' : 'БАГХАУС  /  01', 510, 46, mono(13), gold, 'right', 1.25);
    text(en ? 'Mate in one' : 'Мат в один ход', 270, 112, serif(43), white, 'center', -1);
    text(
      en ? 'White to move. Where do you drop the knight?' : 'Ход белых. На какое поле поставить коня?',
      270,
      141,
      sans(18),
      ink,
      'center',
    );
    const s = 50,
      start = 70,
      y0 = 168;
    c.strokeStyle = '#c2a870';
    c.lineWidth = 0.8;
    c.strokeRect(start - 6.5, y0 - 6.5, 413, 413);
    board.forEach(({ dark, src, square }, i) => {
      const x = start + s * (i % 8),
        y = y0 + s * (i >> 3);
      rect(x, y, s, s, dark ? '#628670' : '#f3debc');
      if (src) c.drawImage(icons.get(src)!, x + 3, y + 3, 44, 44);
      if (i % 8 === 0) text(square[1], start - 19, y + 30, mono(14), ink, 'center');
      if (i > 55) text(square[0], x + 25, y0 + 425, mono(14), ink, 'center');
    });
    c.drawImage(icons.get(knightIcon)!, 28, 615, 39, 39);
    text(en ? 'Knight in pocket' : 'Конь в кармане', 76, 642, sans(18));
  } else {
    text(en ? 'MY COLLECTION' : 'МОЯ КОЛЛЕКЦИЯ', 510, 46, mono(13), gold, 'right', 1.25);
    const art = await image(piece.src);
    const shine = c.createRadialGradient(270, 258, 8, 270, 258, 255);
    shine.addColorStop(0, '#be9d61b0');
    shine.addColorStop(0.55, '#78957545');
    shine.addColorStop(1, '#86aa8000');
    rect(0, 0, 540, 540, shine);
    c.beginPath();
    c.arc(270, 254, 163, 0, 2 * Math.PI);
    c.strokeStyle = '#ddc38c77';
    c.lineWidth = 0.8;
    c.stroke();
    c.save();
    c.shadowBlur = 42;
    c.shadowColor = '#080c09a6';
    c.shadowOffsetY = 25;
    c.drawImage(art, 90, 81, 360, 360);
    c.restore();
    text((piece.rarity + '   /   ' + piece.metal).toUpperCase(), 270, 475, mono(14), gold, 'center', 1.4);
    text(piece.name, 270, 540, serif(52), white, 'center', -1.6);
    text(piece.fact, 270, 577, sans(20), ink, 'center');
    text(
      player || (en ? 'Chess achievements' : 'Шахматные достижения'),
      32,
      642,
      sans(17),
      ink,
      'left',
      0,
      300,
    );
  }
  rect(30, 606, 480, 0.65, '#d7c39170');
  text('duochess.ru', 508, 642, mono(17), gold, 'right');
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Empty image');
  return new File([blob], piece ? `DuoChess-${piece.id}-${piece.grade}.png` : 'DuoChess-bughouse.png', {
    type: 'image/png',
  });
}
