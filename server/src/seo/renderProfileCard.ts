// Loaded only inside the card worker. All fonts and artwork ship with the client.
import { createCanvas, GlobalFonts, loadImage, type SKRSContext2D } from '@napi-rs/canvas';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { PIECES } from 'shared';
import { pieceInfo, type ProfileCardData } from 'shared/figures';

const root = new URL('../../../client/', import.meta.url);
const assets = existsSync(new URL('public/', root)) ? 'public/' : 'dist/';
const asset = (path: string) => new URL(assets + path, root);
for (const font of ['Spectral700', 'Sans500']) {
  if (!GlobalFonts.registerFromPath(fileURLToPath(asset('collection/year/' + font + '.woff2')), font)) {
    throw new Error('Missing DuoChess card font: ' + font);
  }
}
const cream = '#fff8e6',
  gold = '#eaca86';
const width = 1200,
  height = 630,
  center = 867,
  floor = 508;

function backdrop(ctx: SKRSContext2D) {
  const bg = ctx.createRadialGradient(center, 271, 16, center, 244, 820);
  bg.addColorStop(0, '#4e7955');
  bg.addColorStop(0.4, '#1b4e3e');
  bg.addColorStop(0.78, '#10372f');
  bg.addColorStop(1, '#0c2e28');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, width, floor);
  ctx.clip();
  const tiles = ctx.createLinearGradient(380, 0, 1190, 0);
  tiles.addColorStop(0, '#ffffff00');
  tiles.addColorStop(1, '#ffecb60c');
  ctx.fillStyle = tiles;
  for (let col = 0; col < 8; col++) {
    for (let row = 0; row < 5; row++) {
      if ((row + col) % 2) ctx.fillRect(center + (col - 3.5) * 103, floor - (row + 1) * 103, 103, 103);
    }
  }
  const glow = ctx.createRadialGradient(center, 305, 15, center, 305, 356);
  glow.addColorStop(0, '#ffcf74a8');
  glow.addColorStop(0.54, '#edc57632');
  glow.addColorStop(1, '#edc57600');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, floor);
  for (const radius of [272, 286]) {
    ctx.beginPath();
    ctx.arc(center, 392, radius, 0, 2 * Math.PI);
    ctx.strokeStyle = radius === 272 ? '#ffde9688' : '#f5e3a32e';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }
  ctx.restore();

  const edge = ctx.createLinearGradient(545, 0, width, 0);
  edge.addColorStop(0, '#eaca8600');
  edge.addColorStop(0.55, '#ffdf95');
  edge.addColorStop(1, '#ddb57599');
  ctx.fillStyle = edge;
  ctx.fillRect(545, floor - 2, width - 545, 3);
  const surface = ctx.createRadialGradient(center, floor, 5, center, floor, 370);
  surface.addColorStop(0, '#91ba9566');
  surface.addColorStop(1, '#102e2800');
  ctx.fillStyle = surface;
  ctx.fillRect(470, floor + 1, width - 470, height - floor);
}

function lettering(ctx: SKRSContext2D, card: ProfileCardData) {
  const display = (size: number) => `700 ${size}px Spectral700`;
  const left = 64;
  // The four squares are the DuoChess brand mark on the site.
  const mark = ['#579579', cream, gold, '#579579'];
  mark.forEach((tone, i) => {
    ctx.fillStyle = tone;
    ctx.beginPath();
    ctx.roundRect(left + (i % 2) * 28, 73 + Math.floor(i / 2) * 28, 23, 23, 5);
    ctx.fill();
  });
  ctx.fillStyle = cream;
  ctx.font = display(48);
  ctx.letterSpacing = '-1.6px';
  ctx.fillText('DuoChess', left + 69, 116);
  ctx.font = display(112);
  ctx.letterSpacing = '0px';
  const fitted = Math.min(112, (112 * 482) / Math.max(ctx.measureText(card.username).width, 1));
  // Do not truncate handles, including two players with the same long prefix.
  const lines =
    fitted < 42
      ? [
          card.username.slice(0, Math.ceil(card.username.length / 2)),
          card.username.slice(Math.ceil(card.username.length / 2)),
        ]
      : [card.username];
  const size = lines.length === 1 ? fitted : Math.min(58, fitted * 1.9);
  ctx.font = display(size);
  ctx.letterSpacing = -size * 0.032 + 'px';
  lines.forEach((line, i) =>
    ctx.fillText(line, left - 3, 255 + size * 0.3 + (i - (lines.length - 1) / 2) * size, 484),
  );
  ctx.letterSpacing = '0px';
  ctx.fillStyle = '#ffdf9666';
  ctx.fillRect(left, 350, 460, 1.5);
  const number = new Intl.NumberFormat(card.en ? 'en-US' : 'ru-RU');
  const stats = [number.format(card.games), number.format(card.wins), String(card.earned)];
  const labels = card.en ? ['Games', 'Wins', 'Pieces'] : ['Партии', 'Победы', 'Фигурки'];
  stats.forEach((value, i) => {
    const x = left + 166 * i;
    if (i) {
      ctx.fillStyle = '#ffdf9645';
      ctx.fillRect(x - 20, 402, 1.4, 105);
    }
    ctx.font = display(66);
    ctx.fillStyle = cream;
    ctx.fillText(value, x, 451, 135);
    if (i === 2) {
      const offset = ctx.measureText(value).width;
      ctx.fillStyle = '#ffedc9';
      ctx.font = display(42);
      ctx.fillText('/ ' + PIECES.length, x + offset + 8, 451, 143 - offset);
    }
    ctx.font = '500 34px Sans500';
    ctx.fillStyle = gold;
    ctx.fillText(labels[i], x, 504, i === 2 ? 150 : 135);
  });
}

async function trophies(ctx: SKRSContext2D, card: ProfileCardData) {
  const paths = card.display.slice(0, 3).map((level) => pieceInfo(level, card.en).src.slice(1));
  // An empty collection gets the same two ordinary knights as the exported profile.
  if (!paths.length) paths.push('pieces/cburnett/wN.svg', 'pieces/cburnett/bN.svg');
  const images = await Promise.all(paths.map(async (path) => loadImage(await readFile(asset(path)))));
  const three = images.length === 3;
  const positions = three
    ? [center - 212, center, center + 212]
    : images.length === 2
      ? [center - 139, center + 139]
      : [center];
  // Paint side pieces first, keeping the centre plinth in the foreground.
  for (const i of three ? [0, 2, 1] : images.map((_, i) => i)) {
    const size = !card.display.length ? 242 : three ? (i === 1 ? 347 : 270) : images.length === 2 ? 334 : 390;
    const x = positions[i];
    const y = floor - size * (card.display.length ? 0.951 : 0.9) + (three && i === 1 ? 5 : 0);
    ctx.save();
    ctx.translate(x, 0);
    if (!card.display.length && !i) ctx.scale(-1, 1);
    ctx.save();
    ctx.translate(0, floor + 2);
    ctx.scale(size * 0.43, size * 0.068);
    const shadow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    shadow.addColorStop(0, '#020f0ee6');
    shadow.addColorStop(0.65, '#020f0e78');
    shadow.addColorStop(1, '#020f0e00');
    ctx.fillStyle = shadow;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
    ctx.shadowColor = '#05151166';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 7;
    ctx.drawImage(images[i], -size / 2, y, size, size);
    ctx.restore();
  }
}

export async function renderProfileCard(card: ProfileCardData): Promise<Buffer> {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  backdrop(ctx);
  ctx.save();
  ctx.translate(0, 22);
  lettering(ctx, card);
  ctx.restore();
  await trophies(ctx, card);
  return canvas.encode('jpeg', 91);
}
