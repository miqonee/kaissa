import { PIECES, type FigureLevel, type PieceProgress } from './collection.js';

const ru = [
  [
    'Путь пешки',
    'Партии',
    'Сделай свой ход и заверши партию с людьми или ботами. Ничья и поражение тоже идут в зачёт. Сдача раньше десятого полухода не считается.',
  ],
  [
    'Ход за ходом',
    'Личные ходы',
    'Считаем твои ходы во всех режимах. Ход напарника на второй доске засчитывается только ему.',
  ],
  [
    'Победный счёт',
    'Победы',
    'Побеждай в одиночку или в команде, в том числе в тренировках. В FFA нужно занять первое место.',
  ],
  [
    'Рука об руку',
    'Командные партии',
    'Играй в паре с другим человеком в режимах «Одна доска 2×2», «Двойные шахматы», «Багхаус», Crazyhouse 2×2 или Duo Clash. Можно менять напарников.',
  ],
  [
    'Верный дуэт',
    'Победы в паре',
    'Побеждай других игроков с одним и тем же напарником. У каждой пары свой счётчик. Для фигурки берём результат лучшего дуэта.',
  ],
  [
    'Коронация',
    'Превращения',
    'Преврати пешку в другую фигуру. Засчитывается каждое твоё превращение в ферзя, ладью, слона или коня.',
  ],
  [
    'Гроза часов',
    'Короткий контроль',
    'Побеждай других игроков с коротким контролем. Начальное время плюс добавка за 40 ходов должны уложиться в 3 минуты. Например, 3+0 подходит, а 3+2 уже нет.',
  ],
  [
    'Крепость',
    'Победы подряд',
    'Выиграй несколько партий подряд против людей. Ничья или поражение прерывают серию. Игры против ботов на неё не влияют.',
  ],
  [
    'Дай коня!',
    'Передано коней',
    'Передавай коней напарнику в багхаусе. Играй с живым напарником против других игроков. Если конь появился из пешки, в карман он вернётся пешкой.',
  ],
  [
    'Второе дыхание',
    'Выиграно реваншей',
    'После поражения от другого игрока начни следующую партию в течение 15 минут и выиграй её. Нужны тот же режим и те же составы двух сторон. Цвета можно поменять.',
  ],
  [
    'Покоритель арены',
    'Первые места',
    'Займи первое место в FFA с участием других игроков. При равенстве очков учитываем место из итогового протокола.',
  ],
  [
    'Длинная дистанция',
    'Недели подряд',
    'Завершай хотя бы одну партию каждую неделю. Новая неделя начинается в понедельник по UTC. Храним самую длинную серию.',
  ],
  [
    'Вопреки шансам',
    'Победы над фаворитом',
    'Выиграй рейтинговую партию против игрока, чей рейтинг выше минимум на 150 Elo. В командной игре сравниваем средние рейтинги игроков каждой стороны без ботов. FFA не учитываем.',
  ],
  [
    'Мат из кармана',
    'Маты из кармана',
    'В игре против людей поставь мат фигурой из кармана в багхаусе или Crazyhouse. Награду получает автор последнего хода на решающей доске.',
  ],
  [
    'Семь досок',
    'Режимы',
    'Победи других игроков во всех семи режимах с рейтингом. Для бронзы нужна одна победа в каждом, для серебра — по 5, для золота — по 15. Duo Clash не требуется.',
  ],
  [
    'Хранитель коллекции',
    'Фигурки',
    'Собери остальные 15 фигурок. Серебряный кубок откроется, когда каждая достигнет хотя бы серебра, золотой — когда все станут золотыми.',
  ],
];
const en = [
  [
    "Pawn's journey",
    'Games',
    'Make a move and finish a game against people or bots. Draws and losses count. Resigning before the tenth ply does not.',
  ],
  ['Move by move', 'Your moves', 'Only your own moves count, including on a shared board.'],
  [
    'Winning ways',
    'Wins',
    'Win solo or as a team, including in training. For free-for-all games, finish first.',
  ],
  ['Side by side', 'Team games', 'Play Duo, Double Chess, Bughouse, team Crazyhouse or Duo Clash with a human partner.'],
  [
    'Loyal duo',
    'Wins with a partner',
    'Beat other players with the same human partner. Your best partnership counts.',
  ],
  ['Coronation', 'Promotions', 'Promote your pawns. All promotion choices count.'],
  [
    'Beat the clock',
    'Quick wins',
    'Beat other players with a clock of up to three minutes including 40 increments.',
  ],
  [
    'Fortress',
    'Win streak',
    'Win consecutive games against people. A draw or loss ends the streak. Games against bots do not affect it.',
  ],
  [
    'Send a knight!',
    'Knights passed',
    'Send knights to a human partner in Bughouse against other players. Promoted knights return as pawns.',
  ],
  [
    'Second wind',
    'Rematch wins',
    'Win your next game after losing to the same players in the same mode within 15 minutes. Colours may change.',
  ],
  [
    'Arena champion',
    'First places',
    'Place first in a three or four player free-for-all with other human players.',
  ],
  [
    'The long game',
    'Consecutive weeks',
    'Finish a game each week. Weeks start on Mondays UTC. Your best run is kept.',
  ],
  [
    'Against the odds',
    'Upsets',
    'Win a rated match when your side starts at least 150 Elo behind. Only human ratings are averaged. Free-for-all games are excluded.',
  ],
  [
    'Pocket mate',
    'Drop mates',
    'Against other players, deliver checkmate by dropping a piece in Bughouse or Crazyhouse.',
  ],
  [
    'Seven boards',
    'Modes',
    'Beat other players in all seven modes that support ratings. Bronze takes one win per mode, silver takes five and gold takes fifteen. Duo Clash is optional.',
  ],
  [
    'Collection keeper',
    'Pieces',
    'Collect the other fifteen pieces. Bring them all to silver or gold to upgrade the cup.',
  ],
];

export function labels(english: boolean) {
  return english
    ? {
        grades: ['Locked', 'Bronze', 'Silver', 'Gold'],
        rarity: ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary'],
      }
    : {
        grades: ['Не получена', 'Бронза', 'Серебро', 'Золото'],
        rarity: ['Обычная', 'Необычная', 'Редкая', 'Эпическая', 'Легендарная'],
      };
}

export function pieceInfo(level: FigureLevel | PieceProgress, english: boolean) {
  const specification = PIECES[level.id - 1];
  const [name, unit, rule] = (english ? en : ru)[level.id - 1];
  const { grades, rarity } = labels(english);
  const number = specification.goals[level.grade - 1];
  const fact =
    level.id === 16
      ? english
        ? `15 pieces · ${grades[level.grade]}`
        : `15 фигурок · ${grades[level.grade]}`
      : level.id === 15
        ? english
          ? `Wins in each mode · ${number}`
          : `Побед в каждом режиме · ${number}`
        : `${unit} · ${number}`;
  const key = `${String(level.id).padStart(2, '0')}-${Math.max(level.grade, 1)}`;
  return {
    ...specification,
    ...level,
    name,
    unit,
    rule,
    fact,
    english,
    current: 'current' in level ? level.current : 0,
    required: 'required' in level ? level.required : 1,
    metal: grades[level.grade],
    rarity: rarity[specification.tier],
    src: `/collection/v1/trophies/${key}.png`,
    thumb: `/collection/v1/thumbs/${key}.webp`,
  };
}
export type Piece = ReturnType<typeof pieceInfo>;

/** Short bronze goals for the public catalogue. Keep quantities tied to the grant rules. */
export function bronzeGoal(piece: Piece) {
  const n = piece.goals[0];
  const text = (ru: string, en: string) => piece.english ? en : ru;
  switch (piece.key) {
    case 'games': return text('Заверши первую партию', 'Finish your first game');
    case 'moves': return text(`Сделай ${n} ходов`, `Make ${n} moves`);
    case 'wins': return text('Выиграй первую партию', 'Win your first game');
    case 'teamGames': return text(`Сыграй ${n} партий в паре`, `Play ${n} games with a partner`);
    case 'pairWins': return text(`Выиграй ${n} раза в одной паре`, `Win ${n} times with the same partner`);
    case 'promotions': return text('Преврати пешку', 'Promote a pawn');
    case 'speedWins': return text(`Победи ${n} раза на коротком контроле`, `Win ${n} games at a fast time control`);
    case 'winStreak': return text(`Победи ${n} раза подряд`, `Win ${n} games in a row`);
    case 'knightPasses': return text(`Передай напарнику ${n} коней`, `Pass ${n} knights to your partner`);
    case 'rematchWins': return text(`Выиграй ${n} реванша`, `Win ${n} rematches`);
    case 'arenaWins': return text('Займи первое место в игре на троих или четверых', 'Win a 3- or 4-player free-for-all');
    case 'weekStreak': return text(`Играй ${n} недели подряд`, `Play ${n} weeks in a row`);
    case 'upsets': return text(`Победи фаворита ${n} раза`, `Win ${n} games as the underdog`);
    case 'dropMates': return text('Поставь мат фигурой из кармана', 'Give checkmate with a drop');
    case 'modeWins': return text('Победи в семи режимах', 'Win in seven modes');
    case 'complete': return text('Собери остальные 15 фигурок', 'Collect the other 15 pieces');
  }
}

export function guideForPiece(id: number) {
  if (id === 9 || id === 14) return '/rules/bughouse';
  if (id === 11) return '/rules/multiplayer';
  return '/rules/duo';
}

export function previewImage(level: FigureLevel) {
  return '/collection/v1/social/' + String(level.id).padStart(2, '0') + '-' + level.grade + '.jpg';
}

export type ProfileCardData = {
  username: string;
  games: number;
  wins: number;
  earned: number;
  display: FigureLevel[];
  en: boolean;
};

/** Strip private progress and locked levels from an owner's collection. */
export function profileCardData(
  username: string,
  games: number,
  wins: number,
  earned: FigureLevel[],
  pinned: number[],
  en: boolean,
): ProfileCardData {
  const grades = new Map<number, number>();
  for (const { id, grade } of earned) {
    if (!PIECES[id - 1] || !Number.isInteger(grade) || grade < 1 || grade > 3) continue;
    grades.set(id, Math.max(grade, grades.get(id) ?? 0));
  }
  const display = [...new Set(pinned)]
    .filter((id) => grades.has(id))
    .slice(0, 3)
    .map((id) => ({ id, grade: grades.get(id)! }));
  return { username, games, wins, earned: grades.size, display, en };
}

export function profileCardPath(card: ProfileCardData): string {
  const templateVersion = 1;
  // Only public values that affect the rendered image belong in the cache key.
  const levels = card.display.flatMap(({ id, grade }) => [id, grade]);
  const version = [templateVersion, card.games, card.wins, card.earned, ...levels].join('-');
  return '/players/' + encodeURIComponent(card.username) + (card.en ? '/card.en.jpg?v=' : '/card.jpg?v=') + version;
}

export type ProfileIdentity = {
  username: string;
  createdAt: Date | string;
  isGuest?: boolean;
  isBot?: boolean;
};

/** The profile page is about a player. A social card is not a portrait. */
export function profileSchemaJson(
  user: ProfileIdentity | null | undefined,
  canonical: string,
  locale: 'ru' | 'en',
  title: string,
  description: string,
) {
  if (!user?.username || user.isGuest || user.isBot) return null;
  // An old profile response cannot identify the player on a subsequent route.
  if (new URL(canonical).pathname !== '/players/' + encodeURIComponent(user.username)) return null;
  const joined = new Date(user.createdAt);
  const profile = {
    '@context': 'https://schema.org',
    '@type': 'ProfilePage',
    url: canonical,
    inLanguage: locale,
    name: title,
    description,
    ...(Number.isFinite(joined.getTime()) && { dateCreated: joined.toISOString().slice(0, 10) }),
    mainEntity: { '@type': 'Person', name: user.username, url: canonical },
  };
  // Also emitted inside an HTML script element before Vue mounts.
  return JSON.stringify([profile]).replace(/</g, '\\u003c');
}

export function profileCopy(
  username: string,
  total: number,
  earned: FigureLevel[],
  pinned: number[],
  english: boolean,
  requested?: number,
  publicWins?: number,
) {
  const ogTitle = username + (english ? ' — player profile' : ' — профиль игрока');
  const title = ogTitle + ' | DuoChess';
  const ru = new Intl.PluralRules('ru');
  const count = (n: number, en: string, one: string, few: string, many: string) => {
    const form = ru.select(n);
    return n + ' ' + (english ? en + (n === 1 ? '' : 's') : form === 'one' ? one : form === 'few' ? few : many);
  };
  const games = count(total, 'game', 'партия', 'партии', 'партий');
  // A missing public record is distinct from a new player with zero wins.
  if (publicWins === undefined)
    return { title, description: username + ' · ' + games + ' · DuoChess' };

  const card = profileCardData(username, total, publicWins, earned, pinned, english);
  const selected = earned.find((p) => p.id === requested && p.grade > 0);
  const featured = selected && pieceInfo(selected, english);
  const shown = selected ? [selected, ...card.display.filter((p) => p.id !== selected.id)] : card.display;
  const names = shown.slice(0, 3).map((p) => pieceInfo(p, english).name);
  const wins = count(publicWins, 'win', 'победа', 'победы', 'побед');
  const progress = english ? `${card.earned} of ${PIECES.length} pieces` : `${card.earned} из ${PIECES.length} фигурок`;
  const size = english ? progress + ' collected' : 'В коллекции ' + progress;
  const stats = `${games}, ${wins}. ${size}.` + (names.length ? ' ' + names.join(', ') + '.' : '');
  return {
    title,
    description: username + ' · ' + stats,
    // Messengers already show the site name, and narrow previews should leave room for the artwork.
    ogTitle: featured ? undefined : ogTitle,
    ogDescription: featured ? undefined : [games, wins, progress].join(' · '),
    image: featured ? previewImage(featured) : profileCardPath(card),
    alt: featured ? featured.name + ' · ' + featured.metal + ' · DuoChess' : title + '. ' + stats,
  };
}

export function lessonCopy(team: boolean, en: boolean) {
  if (team)
    return en
      ? {
          title: 'Whose turn is it in 2v2 chess?',
          intro:
            'Teammates alternate turns with one colour. White 1 plays e4 and Black 1 answers e5. Who plays the next move?',
          answer:
            'White 2 plays next. After Nf3 it is Black 2’s turn. After Nc6 the cycle starts again with White 1.',
        }
      : {
          title: 'Кто ходит следующим в шахматах 2 на 2?',
          intro:
            'Напарники по очереди играют одним цветом. Первый игрок белых сыграл e4, первый игрок чёрных ответил e5. Чей ход теперь?',
          answer:
            'Ход второго игрока белых. После Кf3 ходит второй игрок чёрных. После Кc6 очередь снова у первого игрока белых.',
        };
  return en
    ? {
        title: 'How do you checkmate with a knight drop?',
        intro:
          'Your partner sent you a knight. White to move. Drop it on an empty square to checkmate in one.',
        answer:
          'A knight dropped on f7 checks h8. Black occupies g8, g7 and h7. The knight cannot be captured and the check cannot be blocked.',
      }
    : {
        title: 'Как поставить мат конём из кармана?',
        intro:
          'Напарник передал тебе коня. Поставь его на свободное поле, чтобы дать мат чёрному королю в один ход. Ход белых.',
        answer:
          'Конь с f7 атакует h8. На g8, g7 и h7 стоят чёрные фигуры. Коня нельзя взять, а от его шаха нельзя закрыться.',
      };
}
