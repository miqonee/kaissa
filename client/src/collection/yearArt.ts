// Static artwork has no player data. All numbers, captions and charts use the
// live snapshot. The displayed canvas is also the full-resolution shared PNG.
const assets = '/collection/year/';
const cream = '#fff7df',
  pine = '#123e32',
  gold = '#f4c968',
  brass = '#94611c';
const palettes: Record<string, string[]> = {
  moves: [cream, gold, '#b4e2bb'],
  summary: [cream, gold, '#b4e2bb'],
  club: [cream, gold, '#c2e5d1'],
  rhythm: [cream, '#ffcf6d', '#aed6d6'],
  duo: [pine, brass, '#205b48'],
  rating: [pine, brass, '#205b48'],
  'rating-even': [pine, brass, '#205b48'],
  'rating-down': [pine, brass, '#205b48'],
  modes: [pine, brass, '#205b48'],
  pass: [pine, '#5d350f', pine],
  record: [pine, '#5d350f', pine],
  'style-3': [pine, '#83421c'],
  'style-6': [pine, brass],
  'style-7': [pine, '#205842'],
  'style-9': [pine, '#5d350f'],
};

export type YearCard = {
  art: string;
  title: string;
  copy: string;
  alt: string;
  draw: (p: ReturnType<typeof painter>) => void;
};

function painter(ctx: CanvasRenderingContext2D, art: string) {
  const [ink, accent, muted = ink] = palettes[art] ?? [cream, '#ffcf74'];
  function text(
    s: string,
    x: number,
    y: number,
    size: number,
    color: string,
    kind: 'Sans' | 'Display' | 'Mono',
    width: number,
    align: CanvasTextAlign,
  ) {
    ctx.fillStyle = color;
    ctx.textAlign = align;
    const weight = kind === 'Display' ? 700 : 500;
    ctx.font = `${weight} ${size}px Year${kind}, ${kind === 'Display' ? 'Georgia, serif' : 'sans-serif'}`;
    ctx.letterSpacing = (kind === 'Mono' ? 0.045 : kind === 'Display' ? -0.031 : -0.018) * size + 'px';
    const scale = Math.min(1, width / Math.max(1, ctx.measureText(s).width));
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.fillText(s, 0, 0);
    ctx.restore();
  }
  const big = (s: string, y: number, size: number, color = ink, x = 270, width = 472) =>
    text(s, x, y, size, color, 'Display', width, 'center');
  const label = (
    s: string,
    y: number,
    size = 26,
    color = ink,
    x = 270,
    width = 472,
    align: CanvasTextAlign = 'center',
  ) => text(s, x, y, size, color, 'Sans', width, align);
  const mono = (
    s: string,
    y: number,
    size = 17,
    color = accent,
    x = 270,
    width = 472,
    align: CanvasTextAlign = 'center',
  ) => text(s, x, y, size, color, 'Mono', width, align);
  function cap(caption: string, y = 157) {
    mono(caption.toUpperCase(), y, 18, accent, 270, 352);
    const half = Math.min(176, ctx.measureText(caption.toUpperCase()).width / 2) + 17;
    ctx.fillStyle = accent;
    for (const sign of [-1, 1]) {
      const x = 270 + sign * (half + 42);
      ctx.fillRect(x, y - 6, -42 * sign, 1);
      ctx.beginPath();
      ctx.moveTo(x, y - 12);
      ctx.lineTo(x + 3, y - 6);
      ctx.lineTo(x, y);
      ctx.lineTo(x - 3, y - 6);
      ctx.fill();
    }
  }
  function pair(a: string, left: string, b: string, right: string) {
    big(a, 781, 57, ink, 153, 202);
    big(b, 781, 57, ink, 387, 202);
    label(left, 817, 23, muted, 153, 210);
    label(right, 817, 23, muted, 387, 210);
  }
  function bar(x: number, y: number, w: number, h: number, color: string) {
    ctx.fillStyle = color;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, Math.min(w / 2, h / 2, 4));
    else ctx.rect(x, y, w, h);
    ctx.fill();
  }
  return { ctx, ink, accent, muted, big, label, mono, cap, pair, bar, highlight: ink === pine ? pine : accent };
}

let fonts: Promise<void> | undefined;
function loadFonts() {
  return (fonts ??= Promise.all(
    [
      ['Display', 'Spectral700', '700'],
      ['Sans', 'Sans500', '500'],
      ['Mono', 'Mono500', '500'],
    ].map(async ([name, file, weight]) => {
      const face = new FontFace('Year' + name, `url(${assets}${file}.woff2)`, { weight });
      document.fonts.add(await face.load());
    }),
  )
    .then(() => {})
    .catch(() => {
      fonts = undefined;
    }));
}

export async function renderCard(
  card: YearCard,
  year: number,
  owner: string,
  index: number,
  count: number,
  en: boolean,
) {
  const image = new Image();
  image.src = assets + card.art + '.webp';
  await Promise.all([image.decode(), loadFonts()]);
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1920;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(2, 2);
  ctx.drawImage(image, 0, 0, 540, 960);
  const p = painter(ctx, card.art);
  p.mono((en ? 'YEAR IN REVIEW ' : 'ИТОГИ ') + year, 78, 16.5, p.ink, 503, 230, 'right');
  p.mono(owner, 898, 16.5, p.ink, 37, 155, 'left');
  p.mono('duochess.ru', 898, 16.5, p.ink);
  const pad = (n: number) => String(n).padStart(2, '0');
  p.mono(pad(index + 1) + ' / ' + pad(count), 898, 16.5, p.ink, 503, 130, 'right');
  card.draw(p);
  return canvas;
}
