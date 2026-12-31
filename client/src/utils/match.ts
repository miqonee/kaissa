import { isFreeForAll, normalizedResult, type GameSummary, type GameParticipantInfo } from "shared";

export function participantName(player: Pick<GameParticipantInfo, 'username' | 'isArchived'>, en: boolean) {
  return player.isArchived ? (en ? 'Deleted player' : 'Удалённый игрок') : player.username;
}

// Assign short guest labels in seat order, even when the standings are sorted by place.
// Keep actual names for players who registered after starting a guest game.
export function resultPlayerName(player: GameParticipantInfo, seats: GameParticipantInfo[], en: boolean) {
  if (player.isArchived) return participantName(player, en);
  if (!player.isGuest || !/^Guest_[a-f0-9]{16}$/.test(player.username)) return player.username;
  const index = seats.findIndex((p) => p.userId === player.userId);
  return index < 0 ? player.username : (en ? "Guest " : "Гость ") + (index + 1);
}

export function matchOutcome(
  game: GameSummary,
  viewerId?: number,
  locale = "ru",
): string {
  const en = locale === "en";
  if (game.status === "active") return en ? "In progress" : "Идёт партия";
  if (game.status === "abandoned")
    return en
      ? "Abandoned · no rating change"
      : "Не завершена · без изменения рейтинга";
  if (isFreeForAll(game.mode)) {
    const me = game.participants.find((p) => p.userId === viewerId);
    if (me && me.place != null) {
      const pts = me.score ?? 0;
      return en
        ? `#${me.place} place · ${pts} pts`
        : `${me.place}-е место · ${pts} очк.`;
    }
    const winner = game.participants.find((p) => p.place === 1);
    if (winner) {
      const pts = winner.score ?? 0;
      return en
        ? `Winner: ${participantName(winner, en)} (${pts} pts)`
        : `Победил ${participantName(winner, en)} (${pts} очк.)`;
    }
    return en ? "FFA finished" : "Партия завершена";
  }
  const result = normalizedResult(game);
  if (result === "1/2-1/2") return en ? "Draw" : "Ничья";
  if (result === "*") return en ? "Result unavailable" : "Результат не указан";
  const winner = result === "1-0" ? 1 : 2;
  const me = game.participants.find((p) => p.userId === viewerId);
  return me
    ? me.team === winner
      ? en
        ? "Your team won"
        : "Ваша команда победила"
      : en
        ? "Your team lost"
        : "Ваша команда проиграла"
    : en
      ? `Team ${winner} won`
      : `Победила команда ${winner}`;
}
export function ratingLabel(
  game: Pick<GameSummary, "ratingKind">,
  locale = "ru",
): string {
  const en = locale === "en";
  if (game.ratingKind === "casual") return en ? "Unrated" : "Без рейтинга";
  if (game.ratingKind === "early-resign") return en ? "Early resignation · unrated" : "Ранняя сдача · без рейтинга";
  if (game.ratingKind === "shuffled") return en ? "Shuffled setup · unrated" : "Случайная расстановка · без рейтинга";
  return game.ratingKind === "rated"
    ? en
      ? "Rated"
      : "Рейтинговая"
    : game.ratingKind === "guest"
      ? en
        ? "Training · guest in match"
        : "Тренировочная · с гостем"
      : game.ratingKind === "bots"
        ? en
          ? "Training · against bots"
          : "Тренировочная · против ботов"
        : en
          ? "Archive · former common rating"
          : "Архив · прежний общий рейтинг";
}
export function endReason(game: Pick<GameSummary, 'mode' | 'reason' | 'endBoardIndex'>, locale = "ru"): string {
  const en = locale === "en";
  const reasons: Record<string, string> = en
    ? {
        checkmate: "Checkmate",
        resign: "Resignation",
        timeout: "Time ran out",
        stalemate:
          game.mode === "bughouse"
            ? "Stalemate — loss under Bughouse rules"
            : "Stalemate",
        material: "Insufficient material",
        repetition: "Threefold repetition",
        fifty: "50-move rule",
        abandoned: "Game interrupted",
        "last-standing": "Last player standing",
        "points-lead": "Victory by points",
      }
    : {
        checkmate: "Мат",
        resign: "Сдача",
        timeout: "Время истекло",
        stalemate:
          game.mode === "bughouse"
            ? "Пат — поражение по правилам багхауса"
            : "Пат",
        material: "Недостаточно материала",
        repetition: "Троекратное повторение",
        fifty: "Правило 50 ходов",
        abandoned: "Партия прервана",
        "last-standing": "Последний выживший",
        "points-lead": "Победа по очкам",
      };
  const reason = reasons[game.reason ?? ""] ?? "";
  return (
    reason +
    (game.mode === "bughouse" && game.endBoardIndex != null
      ? en
        ? ` · board ${game.endBoardIndex + 1}`
        : ` · доска №${game.endBoardIndex + 1}`
      : "")
  );
}
