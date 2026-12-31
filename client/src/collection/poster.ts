import { PIECES, type FigureLevel } from 'shared';
import { pieceInfo, type Piece } from './catalog';
import { loadCardFonts } from './cardFonts';

export type CardFormat = '1:1' | '4:5' | '9:16';
export type ProfileCard = {
  username: string;
  games: number;
  wins: number;
  earned: number;
  display: FigureLevel[];
};
type Subject = ProfileCard | { piece: Piece; player?: string };

async function image(src: string) {
  const img = new Image();
  img.src = src;
  await img.decode();
  return img;
}

// Coordinates in a 540px-wide layout. Stories leave space for the app's
// account header and reply bar. Each ratio has its own stage and baseline.
const layouts = {
  '1:1': { height: 540, inset: 0, stage: 263, art: 200, title: 323, stats: 397 },
  '4:5': { height: 675, inset: 0, stage: 356, art: 290, title: 435, stats: 523 },
  '9:16': { height: 960, inset: 95, stage: 484, art: 318, title: 576, stats: 684 },
};

export async function renderPoster(en: boolean, format: CardFormat, subject?: Subject) {
  const profile = subject && 'username' in subject ? subject : null;
  const piece = subject && 'piece' in subject ? subject.piece : null;
  const { height, inset, stage, art, title, stats } = layouts[subject ? format : '4:5'];
  const figures = profile
    ? profile.display.slice(0, 3).map((level) => pieceInfo(level, en))
    : piece
      ? [piece]
      : [];
  const [logo, trophies] = await Promise.all([
    image('/favicon.svg'),
    Promise.all(figures.map((figure) => image(figure.src))),
    loadCardFonts(),
  ]);
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = height * 2;
  const c = canvas.getContext('2d', { alpha: false })!;
  c.scale(2, 2);
  const ink = '#fcf1d9',
    gold = '#e4c078',
    white = '#fffbf0';
  const serif = (n: number) => '700 ' + n + 'px YearDisplay, Georgia, serif',
    mono = (n: number) => '500 ' + n + 'px YearMono, monospace',
    sans = (n: number) => '500 ' + n + 'px YearSans, sans-serif';
  function rect(x: number, y: number, w: number, h: number, fill: string | CanvasGradient) {
    c.fillStyle = fill;
    c.fillRect(x, y, w, h);
  }
  function text(
    s: string,
    x: number,
    y: number,
    font: string,
    color = ink,
    align: CanvasTextAlign = 'left',
    tracking = 0,
    maxWidth = 480,
  ) {
    c.font = font;
    c.textAlign = align;
    c.letterSpacing = tracking + 'px';
    c.fillStyle = color;
    c.fillText(s, x, y, maxWidth);
  }
  function headline(s: string, y: number, size: number) {
    c.font = serif(size);
    c.letterSpacing = '0px';
    const fitted = Math.min(size, (size * 477) / Math.max(1, c.measureText(s).width));
    if (profile && fitted < 25) {
      // Long handles can be 30 characters. Keep the two lines legible at phone size.
      const middle = Math.ceil(s.length / 2);
      const twoLineSize = Math.min(30, fitted * 1.94);
      text(s.slice(0, middle), 270, y - 19, serif(twoLineSize), white, 'center', -0.6);
      text(s.slice(middle), 270, y + 11, serif(twoLineSize), white, 'center', -0.6);
    } else text(s, 270, y, serif(fitted), white, 'center', -fitted * 0.024);
  }
  const bg = c.createLinearGradient(0, 0, 340, height);
  bg.addColorStop(0, '#1d493a');
  bg.addColorStop(0.72, '#122f27');
  bg.addColorStop(1, '#0b2621');
  rect(0, 0, 540, height, bg);

  function showcase() {
    const center = stage - art * 0.47;
    const glow = c.createRadialGradient(270, center, 8, 270, center, 260);
    glow.addColorStop(0, '#e1bd7396');
    glow.addColorStop(0.58, '#81a57740');
    glow.addColorStop(1, '#86aa8000');
    rect(0, 0, 540, stage, glow);
    c.save();
    c.beginPath();
    c.rect(0, 0, 540, stage);
    c.clip();
    for (let i = 0; i < 10; i++) {
      for (let j = 0; j < Math.ceil(stage / 54); j++) {
        if ((i + j) % 2) rect(i * 54, stage - (j + 1) * 54, 54, 54, '#ffecb608');
      }
    }
    for (const scale of [0.62, 0.65, 0.96]) {
      c.beginPath();
      c.arc(270, stage - 12, art * scale, Math.PI, Math.PI * 2);
      c.strokeStyle = scale === 0.62 ? '#ffe4a75c' : '#ffe4a724';
      c.lineWidth = 0.85;
      c.stroke();
    }
    c.restore();
    const edge = c.createLinearGradient(0, 0, 540, 0);
    edge.addColorStop(0, '#846e44');
    edge.addColorStop(0.5, '#fff0b3');
    edge.addColorStop(1, '#846e44');
    rect(0, stage - 1, 540, 1.5, edge);
    const lip = c.createLinearGradient(0, stage, 0, stage + 22);
    lip.addColorStop(0, '#adce9944');
    lip.addColorStop(1, '#adce9900');
    rect(0, stage, 540, 22, lip);
    const positions = trophies.length === 3 ? [108, 270, 432] : trophies.length === 2 ? [158, 382] : [270];
    const order = trophies.length === 3 ? [0, 2, 1] : trophies.map((_, i) => i);
    for (const i of order) {
      const size =
        trophies.length === 3
          ? i === 1
            ? Math.min(art, 256)
            : Math.min(art * 0.79, 197)
          : trophies.length === 2
            ? Math.min(art, 248)
            : art;
      c.save();
      c.shadowBlur = 24;
      c.shadowColor = '#04110ad4';
      c.shadowOffsetY = 16;
      c.drawImage(trophies[i], positions[i] - size / 2, stage - size * 0.95, size, size);
      c.restore();
    }
  }

  if (!subject) {
    // Always use the initial position even after the player has solved the puzzle.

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
    showcase();
    if (profile) {
      text(en ? 'PLAYER PROFILE' : 'ПРОФИЛЬ ИГРОКА', 508, inset + 46, mono(13), gold, 'right', 1.15);
      // A new player gets a chess illustration rather than an unearned trophy.
      if (!trophies.length) {
        const icons = await Promise.all(['wN', 'bN'].map((p) => image('/pieces/cburnett/' + p + '.svg')));
        const side = Math.min(art * 0.67, 158);
        c.save();
        c.translate(270, stage + side * 0.063);
        c.scale(-1, 1);
        c.drawImage(icons[0], 0, -side, side, side);
        c.scale(-1, 1);
        c.drawImage(icons[1], 0, -side, side, side);
        c.restore();
      }
      headline(profile.username, title, format === '1:1' ? 49 : 59);
      const n = new Intl.NumberFormat(en ? 'en-US' : 'ru-RU');
      const values = [
        n.format(profile.games),
        n.format(profile.wins),
        profile.earned + ' / ' + PIECES.length,
      ];
      const labels = en ? ['Games', 'Wins', 'Pieces'] : ['Партии', 'Победы', 'Фигурки'];
      values.forEach((value, i) => {
        const x = 104 + 166 * i;
        if (i) rect(x - 83, stats - 32, 0.8, 63, '#d7c39155');
        text(value, x, stats, serif(37), white, 'center', -1, 146);
        text(labels[i], x, stats + 29, sans(18), ink, 'center');
      });
      text(
        'duochess.ru/players/' + profile.username,
        270,
        height - inset - 32,
        mono(16),
        gold,
        'center',
        0,
        474,
      );
    } else if ('piece' in subject) {
      const { piece, player } = subject;
      text(en ? 'MY COLLECTION' : 'МОЯ КОЛЛЕКЦИЯ', 508, inset + 46, mono(13), gold, 'right', 1.25);
      const baseline = title + (format === '1:1' ? 45 : 60);
      text(
        (piece.rarity + '   /   ' + piece.metal).toUpperCase(),
        270,
        baseline - 60,
        mono(14),
        gold,
        'center',
        1.25,
      );
      headline(piece.name, baseline, format === '1:1' ? 44 : 52);
      text(piece.fact, 270, baseline + 38, sans(20), ink, 'center');
      text(
        player || (en ? 'Chess achievements' : 'Шахматные достижения'),
        32,
        height - inset - 33,
        sans(17),
        ink,
        'left',
        0,
        300,
      );
    }
  }
  c.drawImage(logo, 30, inset + 23, 36, 36);
  text('DuoChess', 75, inset + 50, serif(25), ink, 'left', -0.7);
  rect(30, height - inset - 69, 480, 0.65, '#d7c39170');
  if (!profile) text('duochess.ru', 508, height - inset - 33, mono(17), gold, 'right');
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Empty image');
  const slug = profile ? 'profile' : piece ? piece.id + '-' + piece.grade : 'bughouse';
  return new File([blob], 'DuoChess-' + slug + '.png', { type: 'image/png' });
}
