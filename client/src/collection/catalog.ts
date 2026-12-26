import { PIECES, type FigureLevel, type PieceProgress } from 'shared';

const ru = [
  [
    'Путь пешки',
    'Партии',
    'Заверши партию с людьми или ботами. Считаем победы, ничьи и поражения во всех режимах.',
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
    'Играй в паре с другим человеком в режимах «Одна доска 2×2», «Двойные шахматы», «Багхаус» или Crazyhouse 2×2. Можно менять напарников.',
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
    'Выиграй у других игроков хотя бы раз в каждом из семи режимов. Для серебра нужно по 5 побед в каждом, для золота — по 15.',
  ],
  [
    'Хранитель коллекции',
    'Фигурки',
    'Собери остальные 15 фигурок. Серебряный кубок откроется, когда каждая достигнет хотя бы серебра, золотой — когда все станут золотыми.',
  ],
];
const en = [
  ["Pawn's journey", 'Games', 'Finish a game against people or bots. Wins, draws and losses count.'],
  ['Move by move', 'Your moves', 'Only your own moves count, including on a shared board.'],
  ['Winning ways', 'Wins', 'Win solo or as a team, including in training. For free-for-all games, finish first.'],
  ['Side by side', 'Team games', 'Play Duo, Double Chess, Bughouse or team Crazyhouse with a human partner.'],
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
    'Beat other players in each of the seven modes. Silver takes five wins per mode and gold takes fifteen.',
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
