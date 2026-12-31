import type { ClubReview, GameMode, YearReview } from 'shared';
import type { YearCard } from './yearArt';

const modes: Record<GameMode, [string, string]> = {
  team: ['2×2', '2×2'],
  'duo-clash': ['Duo Clash', 'Duo Clash'],
  double: ['Двойные шахматы', 'Double Chess'],
  bughouse: ['Багхаус', 'Bughouse'],
  crazyhouse: ['Crazyhouse 1×1', 'Crazyhouse 1×1'],
  'crazyhouse-team': ['Crazyhouse 2×2', 'Crazyhouse 2×2'],
  'four-player': ['На четверых', 'Four players'],
  'three-player': ['На троих', 'Three players'],
};

function words(en: boolean) {
  const locale = en ? 'en-US' : 'ru-RU';
  const t = (ru: string, eng: string) => (en ? eng : ru);
  const n = (v: number) => v.toLocaleString(locale);
  const ru = new Intl.PluralRules('ru');
  const unit = (v: number, one: string, few: string, many: string, english: string) => {
    const form = ru.select(v);
    return en ? english + (v === 1 ? '' : 's') : form === 'one' ? one : form === 'few' ? few : many;
  };
  const games = (v: number) => unit(v, 'партия', 'партии', 'партий', 'game');
  const moves = (v: number) => unit(v, 'ход', 'хода', 'ходов', 'move');
  const wins = (v: number) => unit(v, 'победа', 'победы', 'побед', 'win');
  const days = (v: number) => unit(v, 'день', 'дня', 'дней', 'day');
  const mode = (m: GameMode) => modes[m]?.[en ? 1 : 0] ?? m;
  return { t, n, unit, games, moves, wins, days, mode, locale };
}

export function clubCards(r: ClubReview, en: boolean): YearCard[] {
  const { t, n, unit, games, moves, mode, locale } = words(en);
  const players = unit(r.players, 'игрок', 'игрока', 'игроков', 'player');
  const facts = `${n(r.games)} ${games(r.games)} · ${n(r.players)} ${players}`;
  const cards: YearCard[] = [
    {
      art: 'club',
      title: t('Год в DuoChess', 'The club’s year'),
      copy: t(
        `Игроки сделали ${n(r.humanMoves)} ${moves(r.humanMoves)}, боты — ${n(r.moves - r.humanMoves)}. Считаем ходы на всех досках, включая тренировки.`,
        `People made ${n(r.humanMoves)} moves and bots made ${n(r.moves - r.humanMoves)} in completed games with move records.`,
      ),
      alt: n(r.moves) + ' ' + moves(r.moves) + ' · ' + facts,
      draw(p) {
        p.big(n(r.moves), 227, 105, p.accent);
        p.label(t('Всего ходов в DuoChess', 'Total moves on DuoChess'), 276, 29);
        p.pair(n(r.games), games(r.games), n(r.players), players);
      },
    },
  ];
  const first = r.modes[0];
  if (!first || !r.games) return cards;
  const percent = (num: number) => {
    const value = (100 * num) / r.games;
    return value > 0 && value < 1 ? '<1%' : Math.round(value) + '%';
  };
  const label = mode(first.mode);
  cards.push({
    art: 'modes',
    title: t('Режим года', 'Most played mode'),
    copy: t(
      `В режиме «${label}» сыграно ${n(first.games)} из ${n(r.games)} партий клуба.`,
      `${label} accounted for ${n(first.games)} of the club’s ${n(r.games)} games.`,
    ),
    alt: r.modes.map((row) => mode(row.mode) + ' ' + percent(row.games)).join(', '),
    draw(p) {
      p.cap(t('Режим года', 'Most played mode'));
      p.big(label, 235, 83);
      p.mono(t('ДОЛЯ ПАРТИЙ', 'SHARE OF GAMES'), 523);
      r.modes.forEach(({ mode: m, games: amount }, i) => {
        const step = Math.min(56, 234 / Math.max(1, r.modes.length - 1));
        const y = 685 + (i - (r.modes.length - 1) / 2) * step;
        p.label(mode(m), y, 22, p.ink, 42, 198, 'left');
        p.bar(250, y - 12, Math.max(3, (175 * amount) / first.games), 10, i ? '#20533f' : '#b47a1d');
        p.mono(percent(amount), y, 21, p.ink, 498, 69, 'right');
      });
    },
  });
  const record = r.record;
  const value = record?.moves ?? Math.round(r.moves / r.games);
  const detail = record ? mode(record.mode) : t('За всеми досками', 'Across all boards');
  const title = record ? t('Рекорд клуба', 'Club record') : t('Ритм клуба', 'Club pace');
  const result = n(value) + ' ' + moves(value);
  let caption = facts;
  if (record) {
    const day = new Date(record.day + 'T00:00:00Z').toLocaleDateString(locale, {
      timeZone: 'UTC',
      day: 'numeric',
      month: 'long',
    });
    const h = Math.floor(record.minutes / 60),
      m = record.minutes % 60;
    const duration =
      (h ? h + t(' ч ', 'h ') : '') + (m ? m + t(' мин', 'm') : h ? '' : t('меньше минуты', 'under a minute'));
    caption = day + '  ·  ' + duration;
  }
  cards.push({
    art: 'record',
    title,
    copy: record
      ? t(
          'Больше всего ходов за одну публичную партию. Считаем ходы на всех досках за этим столом.',
          'The most moves in a single public game, counting every board at the table.',
        )
      : t(
          'Среднее число ходов в завершённых партиях клуба за год.',
          'Average moves per completed club game this year.',
        ),
    alt: [title, result, detail, caption].join(' · '),
    draw(p) {
      p.cap(title, 153);
      p.big(result, 242, 88);
      p.label(
        record
          ? t('за одну публичную партию', 'in one public game')
          : t('в среднем за партию', 'per game on average'),
        289,
        29,
      );
      p.big(detail, 778, 46);
      p.label(caption, 819, 25);
    },
  });
  return cards;
}

const styles = [
  ['Маг|резерва', 'Pocket|magician'],
  ['Король|реваншей', 'Rematch|king'],
  ['Гроза|фаворитов', 'Giant|slayer'],
  ['Универсал', 'All-rounder'],
  ['Гладиатор', 'Gladiator'],
  ['Командный|игрок', 'Team|player'],
  ['Марафонец', 'Marathoner'],
  ['Ночной|стратег', 'Night|strategist'],
  ['Спринтер', 'Sprinter'],
];

function styleCard(trait: YearReview['titles'][number], en: boolean): YearCard {
  const { t, n, unit, days, wins } = words(en);
  const { id, value: v, total } = trait;
  const name = styles[id - 1][en ? 1 : 0].split('|');
  const ratio = n(v) + t(' из ', ' of ') + n(total);
  const evidence = [
    [
      n(v) + ' ' + days(v),
      t('с матом фигурой из кармана', 'with a checkmate by drop'),
      t('в багхаусе или Crazyhouse', 'in Bughouse or Crazyhouse'),
    ],
    [
      n(v) + ' ' + wins(v),
      t('в реваншах после поражений', 'in immediate rematches'),
      t('Всего реваншей — ', 'Rematches played · ') + n(total),
    ],
    [
      n(v) + ' ' + wins(v),
      t('над соперниками с рейтингом', 'against opponents rated'),
      t('минимум на 150 Elo выше', 'at least 150 Elo higher'),
    ],
    [
      t('7 из 7', '7 of 7'),
      t('режимов DuoChess', 'DuoChess modes'),
      t('В каждом от пяти партий', 'At least five games in each'),
    ],
    [
      n(v) + ' ' + wins(v),
      t('в играх на троих и четверых', 'in free-for-all games'),
      t('Всего таких партий — ', 'Free-for-all games · ') + n(total),
    ],
    [ratio, t('партий в команде', 'games played'), t('с напарником-человеком', 'with a human partner')],
    [
      n(v) + ' ' + unit(v, 'неделя', 'недели', 'недель', 'week'),
      t('подряд за доской', 'in a row at the board'),
      t('без единого пропуска', 'without missing a week'),
    ],
    [ratio, t('партий со стартом', 'games started'), t('между 22:00 и 04:00', 'between 10 pm and 4 am')],
    [
      ratio,
      t('партий на коротком контроле', 'games with a time control'),
      t('до трёх минут включительно', 'of three minutes or less'),
    ],
  ][id - 1];
  const title = name.join(' ');
  const copy = evidence[0] + ' ' + evidence[1] + ([2, 4, 5].includes(id) ? '. ' : ' ') + evidence[2] + '.';
  return {
    art: 'style-' + id,
    title,
    copy,
    alt: title + '. ' + copy,
    draw(p) {
      p.cap(t('Шахматный характер года', 'Your playing style'), 145);
      if (name.length === 2) {
        p.big(name[0], 212, 64);
        p.big(name[1], 268, 64);
      } else p.big(title, 236, 74);
      p.big(evidence[0], 740, 76, p.highlight);
      p.label(evidence[1], 783);
      p.label(evidence[2], 816);
    },
  };
}

export function yearCards(r: YearReview, en: boolean, character: number, username: string): YearCard[] {
  const { t, n, unit, games, moves, wins, days, mode } = words(en);
  const cards: YearCard[] = [];
  const total = n(r.games) + ' ' + games(r.games);
  const victories = n(r.wins) + ' ' + wins(r.wins);
  const played = n(r.moves) + ' ' + moves(r.moves);
  const activity = n(r.activeDays) + ' ' + days(r.activeDays) + t(' за доской', ' at the board');
  const partial = r.recordedGames < r.games;
  const source =
    t('Партий с записью ходов', 'Games with move data') +
    ' · ' +
    n(r.recordedGames) +
    t(' из ', ' of ') +
    n(r.games);
  const percent = Math.round((100 * r.wins) / Math.max(1, r.games)) + '%';
  if (!r.recordedGames) {
    const summary = [total, victories, percent].join(' · ');
    cards.push({
      art: 'moves',
      title: t('Твой год за доской', 'Your year at the board'),
      copy: t(
        'Сохранились результаты партий. Для подсчёта ходов нужны записи игр.',
        'Your game results are available. Move totals require game records.',
      ),
      alt: summary,
      draw(p) {
        p.big(n(r.games), 231, 143, p.ink, 266);
        p.label(games(r.games) + t(' за год', ' this year'), 282, 35, p.accent);
        p.pair(n(r.wins), wins(r.wins), percent, t('доля побед', 'win rate'));
      },
    });
  } else {
    const summary = [played, total, activity].join(' · ');
    cards.push({
      art: 'moves',
      title: t('Твой год за доской', 'Your year at the board'),
      copy: partial
        ? source +
          '. ' +
          t(
            'Ходы и игровые дни посчитаны по этим партиям.',
            'Your moves and active days are based on these games.',
          )
        : summary,
      alt: summary + (partial ? ' · ' + source : ''),
      draw(p) {
        p.big(n(r.moves), 231, 143, p.ink, 266);
        const own = unit(r.moves, 'твой ход', 'твоих хода', 'твоих ходов', 'your move');
        p.label(own + (partial ? t(' в архиве', ' on record') : t(' за год', ' this year')), 282, 35, p.accent);
        p.pair(n(r.games), games(r.games), n(r.activeDays), days(r.activeDays) + t(' за доской', ' played'));
      },
    });
  }
  const duo = r.duo;
  if (duo || (r.wins && r.recordedGames >= 3)) {
    const title = duo ? t('Дуэт года', 'Duo of the year') : t('Твои победы', 'Your wins');
    const headline = duo ? username + ' × ' + duo.username : victories;
    const result = duo ? n(duo.wins) + ' ' + wins(duo.wins) : percent;
    const detail = duo
      ? t('Совместных партий · ', 'Games together · ') + n(duo.games)
      : t('Доля побед за год', 'Win rate this year');
    const streak = r.bestStreak
      ? t('Лучшая серия против людей — ', 'Best streak against people · ') +
        n(r.bestStreak) +
        ' ' +
        wins(r.bestStreak) +
        '.'
      : '';
    cards.push({
      art: 'duo',
      title,
      copy: duo
        ? t(
            `Чаще всего ты играл в паре с ${duo.username}. Вместе вы выиграли ${n(duo.wins)} из ${n(duo.games)} партий.`,
            `You teamed up most often with ${duo.username}. Together you won ${n(duo.wins)} out of ${n(duo.games)} games.`,
          )
        : total + '. ' + streak,
      alt: [title, headline, result, detail].join(' · '),
      draw(p) {
        p.cap(title, 162);
        if (duo && headline.length > 24) {
          p.big(username, 210, 48);
          p.big('× ' + duo.username, 256, 48);
        } else p.big(headline, 248, 78);
        p.big(result, 747, 75);
        p.label(detail, 794, 28, p.muted);
      },
    });
  }
  if (r.knightPasses) {
    const value = n(r.knightPasses) + ' ' + unit(r.knightPasses, 'конь', 'коня', 'коней', 'knight');
    const title = t('«Дай коня!»', 'Send a knight!');
    const copy = t(
      'Столько коней ты передал напарникам в багхаусе.',
      'Knights you sent to your partners in Bughouse.',
    );
    cards.push({
      art: 'pass',
      title,
      copy,
      alt: value + ' · ' + copy,
      draw(p) {
        p.cap(t('Багхаус', 'Bughouse'));
        p.big(title, 243, 75);
        p.big(value, 737, 84);
        p.label(t('получили от тебя напарники', 'sent to partners'), 784, 28);
        p.label(t('на соседней доске', 'on the other board'), 819, 28);
      },
    });
  } else if (r.recordedGames >= 3 && r.hours.some(Boolean)) {
    const peak = Math.max(...r.hours),
      hour = r.hours.indexOf(peak);
    const clock = (h: number) => String(h % 24).padStart(2, '0') + ':00';
    const slot = clock(hour) + '–' + clock(hour + 1);
    const title =
      hour < 5 || hour >= 22
        ? t('Ночная смена', 'Night shift')
        : hour < 12
          ? t('Утро за доской', 'Morning games')
          : hour < 17
            ? t('Дневная игра', 'Afternoon play')
            : t('Вечерняя игра', 'Evening games');
    const detail = t('Начато партий · ', 'Games started · ') + n(peak);
    const copy = t(
      'Чаще всего ты начинал играть в этот час по местному времени.',
      'Your busiest starting hour in local time.',
    );
    cards.push({
      art: 'rhythm',
      title: t('Твой ритм', 'Your rhythm'),
      copy,
      alt: [title, slot, detail].join(' · '),
      draw(p) {
        p.cap(t('Твой ритм', 'Your rhythm'), 155);
        p.big(title, 226, 62);
        r.hours.forEach((v, i) => {
          const x = 45 + i * 19,
            h = Math.max(1, (v / peak) * 99);
          p.bar(x, 675 - h, 13, h, i === hour ? p.accent : '#77bcaf');
          if (i === hour || (i % 6 === 0 && Math.abs(i - hour) > 1))
            p.mono(String(i).padStart(2, '0'), 702, 17, i === hour ? p.accent : p.muted, x + 6);
        });
        p.label(detail, 764, 28);
        p.label(slot, 805, 32, p.accent);
      },
    });
  }
  const trait = r.titles[character];
  if (trait) cards.push(styleCard(trait, en));
  const rating = r.rating;
  const delta = rating ? rating.end - rating.start : 0;
  const change = (delta > 0 ? '+' : '') + n(delta) + ' Elo';
  if (rating) {
    const cap = t('Рейтинг · ', 'Rating · ') + mode(rating.mode);
    const result = n(rating.start) + ' → ' + n(rating.end);
    const copy = t(
      `Чаще всего на рейтинг ты играл в режиме «${mode(rating.mode)}». За год — ${n(rating.games)} ${games(rating.games)}.`,
      `${mode(rating.mode)} was your most played rated mode, with ${n(rating.games)} ${games(rating.games)}.`,
    );
    cards.push({
      art: delta > 0 ? 'rating' : delta < 0 ? 'rating-down' : 'rating-even',
      title: cap,
      copy,
      alt: cap + ' · ' + result + ' · ' + change,
      draw(p) {
        p.cap(cap);
        p.big(change, 261, 94);
        const ctx = p.ctx;
        ctx.beginPath();
        const rise = Math.sign(delta);
        const startX = delta < 0 ? 286 : 60;
        ctx.moveTo(startX, 400 + 63 * rise);
        ctx.lineTo(startX + 194, 400 - 63 * rise);
        ctx.strokeStyle = p.muted;
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        ctx.stroke();
        ctx.save();
        ctx.translate(startX + 194, 400 - 63 * rise);
        ctx.rotate(Math.atan2(-126 * rise, 194));
        ctx.beginPath();
        ctx.moveTo(-22, -18);
        ctx.lineTo(0, 0);
        ctx.lineTo(-22, 18);
        ctx.stroke();
        ctx.restore();
        p.big(n(rating.start), 771, 57, p.ink, 134, 182);
        p.big(n(rating.end), 771, 57, p.ink, 406, 182);
        p.label(t('до первой игры', 'before first game'), 808, 23, p.muted, 134, 213);
        p.label(t('после последней', 'after last game'), 808, 23, p.muted, 406, 213);
      },
    });
  }
  if (!r.recordedGames) return cards;
  const stats = [
    [n(r.games), games(r.games)],
    [n(r.wins), wins(r.wins)],
    [n(r.moves), moves(r.moves) + (partial ? t(' в архиве', ' on record') : '')],
    rating
      ? [(delta > 0 ? '+' : '') + n(delta), 'Elo · ' + mode(rating.mode)]
      : [n(r.activeDays), days(r.activeDays) + t(' за доской', ' played')],
  ];
  const foot = partial
    ? source
    : duo
      ? t('Напарник года · ', 'Partner of the year · ') + duo.username
      : r.bestStreak
        ? t('Лучшая серия · ', 'Best streak · ') + n(r.bestStreak) + ' ' + wins(r.bestStreak)
        : 'DuoChess · ' + r.year;
  const summary = stats.map(([v, label]) => v + ' ' + label).join(' · ');
  cards.push({
    art: 'summary',
    title: t('Итоги года', 'Year in review'),
    copy: t(
      'Твой год в одной карточке. Сохрани её или отправь друзьям.',
      'Your year on one card. Save it or share it with friends.',
    ),
    alt: username + ' · ' + summary + ' · ' + foot,
    draw(p) {
      p.big(username, 178, 78);
      stats.forEach(([value, label], i) => {
        const x = i % 2 ? 386 : 154,
          y = i < 2 ? 628 : 747;
        p.big(value, y, 63, p.ink, x, 210);
        p.label(label, y + 33, 23, p.muted, x, 211);
      });
      p.label(foot, 832, 23, p.accent);
    },
  });
  return cards;
}
