import type { YearReview } from 'shared';

const titles = [
  ['Маг резерва', 'Pocket magician', 14],
  ['Король реваншей', 'Rematch king', 10],
  ['Гроза фаворитов', 'Giant slayer', 13],
  ['Универсал', 'All-rounder', 15],
  ['Гладиатор', 'Gladiator', 11],
  ['Командный игрок', 'Team player', 4],
  ['Марафонец', 'Marathoner', 12],
  ['Ночной стратег', 'Night strategist', 8],
  ['Спринтер', 'Sprinter', 7],
] as const;

export function yearCards(r: YearReview, en: boolean, character: number, pinned: string[]) {
  const t = (ru: string, english: string) => (en ? english : ru);
  const n = (value: number) => value.toLocaleString(en ? 'en-US' : 'ru-RU');
  const figure = (id: number) => `/collection/v1/trophies/${String(id).padStart(2, '0')}-3.png`;
  const trait = r.titles[character];
  const partial = r.recordedGames < r.games;
  const cards = [];
  if (r.recordedGames) {
    cards.push({
      title: t('Твои ходы', 'Your moves'),
      value: n(r.moves),
      images: [figure(2)],
      note: partial
        ? t('Партий с записью ходов', 'Games with move data') +
          '  ·  ' +
          n(r.recordedGames) +
          t(' из ', ' of ') +
          n(r.games)
        : t('Завершено партий', 'Games played') + '  ·  ' + n(r.games),
    });
  }
  cards.push({
    title: t('Твои победы', 'Your wins'),
    value: n(r.wins),
    images: [figure(3)],
    note: t('Завершено партий', 'Games played') + '  ·  ' + n(r.games),
  });
  if (r.bestStreak) {
    cards.push({
      title: t('Лучшая серия', 'Best streak'),
      value: n(r.bestStreak),
      images: [figure(8)],
      note: t('Побед подряд против людей', 'Consecutive wins against people'),
    });
  }
  if (r.clubGames)
    cards.push({
      title: t('За досками клуба', 'Around the club'),
      value: n(r.clubGames),
      images: [figure(4)],
      note: t('Публичные партии. Ходов', 'Public matches. Moves') + '  ·  ' + n(r.clubMoves),
    });
  if (trait) {
    const [ru, english, id] = titles[trait.id - 1];
    const v = n(trait.value),
      ratio = en ? v + ' of ' + n(trait.total) : v + ' из ' + n(trait.total);
    const explanations = [
      t('Дней с матом из кармана', 'Days with a pocket mate'),
      t('Победы в реваншах', 'Rematches won'),
      t('Победы над фаворитами', 'Upsets'),
      t('Режимов с пятью партиями и более', 'Modes with at least five games'),
      t('Первые места в FFA', 'First places in FFA'),
      t('Партий в команде', 'Team games'),
      t('Недель игры подряд', 'Consecutive weeks'),
      t('Ночных партий', 'Games at night'),
      t('Партий на коротком контроле', 'Fast games'),
    ];
    cards.push({
      title: t('Характер года', 'Playing style'),
      value: t(ru, english),
      images: [figure(id)],
      note: explanations[trait.id - 1] + '  ·  ' + ([1, 4, 7].includes(trait.id) ? v : ratio),
    });
  } else if (r.teamGames) {
    cards.push({
      title: t('За одной доской', 'Together'),
      value: n(r.teamGames),
      images: [figure(5)],
      note: t('Партий с напарником', 'Games played with a partner'),
    });
  }
  const games = en
    ? r.games === 1
      ? 'game'
      : 'games'
    : ({ one: 'партия', few: 'партии', many: 'партий', other: 'партий' } as Record<string, string>)[
        new Intl.PluralRules('ru').select(r.games)
      ];
  cards.push({
    title: t('Итоги года', 'Year in review'),
    value: n(r.games) + ' ' + games,
    images: pinned.length ? pinned : [figure(1)],
    note:
      t('Побед', 'Wins') +
      ' · ' +
      n(r.wins) +
      (r.recordedGames
        ? '     ' + (partial ? t('Ходов в архиве', 'Moves on record') : t('Ходов', 'Moves')) + ' · ' + n(r.moves)
        : ''),
  });
  return cards;
}

type Card = ReturnType<typeof yearCards>[number];
export async function renderCard(card: Card, year: number, username: string): Promise<HTMLCanvasElement> {
  const pictures = await Promise.all(
    card.images.map(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      return img;
    }),
  );
  const c = document.createElement('canvas');
  c.width = 1080;
  c.height = 1920;
  const g = c.getContext('2d')!;
  g.scale(2, 2);
  const gold = '#edce90',
    white = '#fff6df';
  const wash = g.createRadialGradient(270, 425, 0, 270, 430, 570);
  wash.addColorStop(0, '#316953');
  wash.addColorStop(0.64, '#12372d');
  wash.addColorStop(1, '#071d19');
  g.fillStyle = wash;
  g.fillRect(0, 0, 540, 960);
  g.fillStyle = '#ffefbe08';
  for (let i = 0; i < 10; i++) for (let j = 0; j < 18; j++) if ((i + j) % 2) g.fillRect(i * 54, j * 54, 54, 54);
  g.strokeStyle = '#fedb925c';
  g.lineWidth = 0.85;
  g.beginPath();
  if (g.roundRect) g.roundRect(15, 15, 510, 930, 14);
  else g.rect(15, 15, 510, 930);
  g.stroke();
  function text(str: string, y: number, size: number, color = white, serif = false, width = 458) {
    g.textAlign = 'center';
    g.fillStyle = color;
    const font = serif ? '"Spectral", Georgia, serif' : '"IBM Plex Sans", system-ui, sans-serif';
    g.font = `${serif ? 700 : 500} ${size}px ${font}`;
    const fit = Math.min(1, width / Math.max(1, g.measureText(str).width));
    if (fit < 1) g.font = `${serif ? 700 : 500} ${size * fit}px ${font}`;
    g.fillText(str, 270, y);
  }
  text('DuoChess   ·   ' + year, 78, 25, gold, true);
  text(card.title, 166, 36, white, true);
  for (const radius of [196, 205]) {
    g.beginPath();
    g.arc(270, 417, radius, 0, 2 * Math.PI);
    g.stroke();
  }
  g.save();
  g.shadowColor = '#041b15a8';
  g.shadowBlur = 35;
  g.shadowOffsetY = 16;
  const order = pictures.length === 3 ? [0, 2, 1] : pictures.map((_, i) => i);
  for (const i of order) {
    const dim = pictures.length === 1 ? 370 : pictures.length === 2 ? 262 : i === 1 ? 270 : 220;
    const x = 270 + (i - (pictures.length - 1) / 2) * (pictures.length === 2 ? 182 : 144);
    g.drawImage(pictures[i], x - dim / 2, 416 - dim / 2, dim, dim);
  }
  g.restore();
  text(card.value, 730, 88, gold, true);
  text(card.note, 790, 23);
  text(username, 902, 22, gold);
  return c;
}
