// ============================================================
// «Каисса» — общие типы фронтенда и бэкенда
// ============================================================

import type { StartLayout } from './shuffled.js';
export { isShuffledRank, shuffledStartFen, shuffledStartLabel, supportsShuffledStart, type StartLayout } from './shuffled.js';

import type { MultiSnapshot, SeatStatus } from './multi/engine.js';

export * from './clash.js';

export type Team = 1 | 2 | 3 | 4;

export const GAME_MODES = ['team', 'bughouse', 'crazyhouse', 'crazyhouse-team', 'four-player', 'three-player', 'double', 'duo-clash'] as const;
export type GameMode = typeof GAME_MODES[number];
/** A single historical placement for the signed-in player, not an archive/replay. */
export interface GuestMatchReceipt {
  ownerId: number;
  gameId: number;
  place: number;
  before: number;
  after: number;
}

export type MultiMode = 'four-player' | 'three-player' | 'double';
export type MultiColor = 'red' | 'blue' | 'yellow' | 'green';

export const SEAT_COLORS: Record<MultiMode, readonly MultiColor[]> = {
  'four-player': ['red', 'blue', 'yellow', 'green'],
  'three-player': ['red', 'blue', 'yellow'],
  double: ['yellow', 'green', 'red', 'blue'],
};

export const supportsTeamAssist = (mode: GameMode): boolean =>
  mode === 'team' || mode === 'bughouse' || mode === 'crazyhouse-team' || mode === 'double' || mode === 'duo-clash';
export const teamAssistEnabled = (mode: GameMode, requested?: boolean): boolean =>
  supportsTeamAssist(mode) && (requested ?? mode === 'duo-clash');

export const isCrazyhouse = (mode: GameMode): boolean => mode === 'crazyhouse' || mode === 'crazyhouse-team';
export const isMultiplayer = (mode: GameMode): mode is MultiMode => mode === 'four-player' || mode === 'three-player' || mode === 'double';
export const isFreeForAll = (mode: GameMode): boolean => mode === 'four-player' || mode === 'three-player';
export const hasPockets = (mode: GameMode): boolean => mode === 'bughouse' || isCrazyhouse(mode);
export const lobbyCapacity = (mode: GameMode): number =>
  mode === 'crazyhouse' ? 2 : mode === 'three-player' ? 3 : 4;
export function modeLabel(mode: GameMode, locale = 'ru'): string {
  const en = locale === 'en';
  return ({
    'duo-clash': 'Duo Clash',
    team: en ? 'One board 2×2' : 'Одна доска 2×2',
    bughouse: en ? 'Bughouse' : 'Багхаус',
    crazyhouse: 'Crazyhouse 1×1',
    'crazyhouse-team': 'Crazyhouse 2×2',
    'four-player': en ? '4 Players FFA' : '4 игрока (FFA)',
    'three-player': en ? '3 Players FFA' : '3 игрока (FFA)',
    double: en ? 'Double Chess' : 'Двойные шахматы',
  })[mode];
}
export const defaultTimeControl = (mode: GameMode): TimeControl =>
  mode === 'team' || mode === 'duo-clash'
    ? { kind: 'clock', baseMin: 3, incSec: 0 }
    : { kind: 'none', baseMin: 0, incSec: 0 };

// Контроль времени: без часов либо base+increment (минуты/секунды)
export interface TimeControl {
  kind: 'none' | 'clock';
  baseMin: number;   // базовое время в минутах
  incSec: number;    // инкремент в секундах
}

export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export type DropPieceType = Exclude<PieceType, 'k'>;

/** Карманы в багхаусе: 0 — пусто, иначе число фигур, доступных к дропу */
export type Pocket = Record<PieceType, number>;

// ---------- REST-модели ----------

// Private account endpoints only. Never include these in PublicUser.
export const EMAIL_CODE_MINUTES = 10;
export const EMAIL_RESEND_SECONDS = 60;
export const EMAIL_CODE_ATTEMPTS = 5;
export type VerificationStatus = 'sent' | 'limited' | 'unavailable';
export interface PrivateEmail {
  masked: string | null;
  pending: { email: string; retryAfter: number } | null;
}

export interface PublicUser {
  isGuest?: boolean;
  modeRatings?: ModeRating[];
  id: number;
  username: string;
  rating: number;
  wins: number;
  losses: number;
  draws: number;
  createdAt: string;
  isAdmin: boolean;
  isBot?: boolean;
  botLevel?: number | null;
}

export const FEEDBACK_KINDS = ['feedback', 'idea', 'bug'] as const;
export type FeedbackKind = typeof FEEDBACK_KINDS[number];
export const FEEDBACK_TEXT_LIMIT = 2000;
export const FEEDBACK_EVENTS = ['shown', 'home', 'direct', 'attempt'] as const;
export type FeedbackEvent = typeof FEEDBACK_EVENTS[number];
export type FeedbackStats = {
  trackingSince: string | null;
  period: AdminActivityPeriod;
  counts: Record<FeedbackEvent | 'opened' | 'sent', { users: number; events: number }>;
};

export interface FeedbackThread {
  id: number;
  kind: FeedbackKind;
  preview: string;
  lastPostedAt: string;
  waiting: boolean;
  unread?: boolean; // Only visible to the player, never a read receipt for admins.
  revision: number;
  owner?: { username: string }; // Only returned in the admin inbox.
}
export interface FeedbackList {
  threads: FeedbackThread[];
  next: string | null;
}
/** Activity needed by the home shortcut; never includes conversation text. */
export interface FeedbackStatus {
  unread: boolean;
  waiting: boolean;
  unreadThreadId?: number | null;
  waitingThreadId?: number | null;
}
export interface FeedbackDetail {
  thread: FeedbackThread;
  messages: { seq: number; fromAdmin: boolean; text: string; createdAt: string }[];
  before: number | null;
}

/** Строка списка пользователей в админке */
export interface AdminUserRow {
  isGuest?: boolean;
  id: number;
  username: string;
  rating: number;
  wins: number;
  losses: number;
  games: number;
  isAdmin: boolean;
  online: boolean;
  isBot?: boolean;
  botLevel?: number | null;
  createdAt: string;
}

/** Read-only administration views. The legacy rating is retained for compatibility. */
export interface AdminUserDetail extends AdminUserRow {
  lastSeenAt: string;
  activeGameId: number | null;
  modeRatings: {
    mode: string;
    rating: number;
    wins: number;
    losses: number;
    draws: number;
    trainingWins: number;
    trainingLosses: number;
    trainingDraws: number;
  }[];
}

export interface AdminGameRow {
  id: number;
  mode: string;
  status: string;
  result: string;
  reason: string | null;
  ratingKind: string | null;
  guestEloAwarded: boolean;
  baseMin: number;
  incSec: number;
  noClock: boolean;
  startedAt: string;
  endedAt: string | null;
  moves: number;
  participants: {
    id: number;
    username: string;
    isArchived?: boolean;
    isGuest: boolean;
    wasGuest: boolean;
    isBot: boolean;
    team: number;
    online: boolean;
  }[];
  diagnostics: {
    inMemory: boolean;
    paused: boolean;
    waitingForHuman: boolean;
    disconnectedUserIds: number[];
    offlineUserIds: number[];
    lastMove: { ply: number; boardIndex: number; userId: number } | null;
    pendingResult: boolean;
    warnings: string[];
  };
}

export interface AdminPageInfo {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/** Current persisted account rows, independent of activity periods and search filters. */
export interface AdminAccountCounts {
  registered: number;
  guests: number;
  bots: number;
  /** Distinct persisted human accounts with an active connection. */
  online: number;
}

export interface AdminUserSearchResult extends AdminPageInfo {
  users: AdminUserDetail[];
  accounts: AdminAccountCounts;
}

export interface LobbyPlayer {
  isGuest?: boolean;
  userId: number;
  username: string;
  rating: number;
  ready: boolean;
  online: boolean;
  host: boolean;
  isBot?: boolean;
  botLevel?: number | null;
  teamChoice?: 1 | 2 | null;
}

export type TeamMode = 'auto' | 'random' | 'manual';

export interface LobbySummary {
  assist?: boolean;
  /** Server-owned eligibility for privacy-preserving public analytics. */
  analyticsPublic?: boolean;
  startLayout?: StartLayout;
  rematchOf?: number | null;
  id: string;
  name: string;
  mode: GameMode;
  timeControl: TimeControl;
  players: LobbyPlayer[];
  code: string;
  started: boolean;
  isAuto?: boolean;
  isQuick?: boolean;
  teamMode?: TeamMode;
  autoCountdown?: number | null;
  pausedBy?: number[];
}

export type GameStatus = 'active' | 'finished' | 'abandoned';

export type GameResult = '1-0' | '0-1' | '1/2-1/2' | '*' | 'ffa';

export type EndReason =
  | 'checkmate'      // мат
  | 'resign'          // сдача
  | 'timeout'         // флаг
  | 'stalemate'       // пат (только режим 'team', см. правила)
  | 'material'        // недостаток материала (только 'team')
  | 'repetition'      // троекратное повторение (только 'team')
  | 'fifty'           // правило 50 ходов (только 'team')
  | 'last-standing'   // остался один активный игрок (FFA)
  | 'points-lead'     // недосягаемый отрыв по очкам (FFA)
  | 'abandoned';      // сервер умер / все ушли

export interface GameParticipantInfo {
  isGuest?: boolean;
  isArchived?: boolean;
  userId: number;
  username: string;
  team: Team;
  color: 'w' | 'b';
  boardIndex: 0 | 1;       // 0 — единственная доска в 'team', 0/1 в багхаусе
  moveSlot: 0 | 1;         // порядок хода внутри команды (team-режим)
  ratingBefore: number;
  ratingAfter: number | null;
  guestRatingBefore?: number | null;
  guestRatingAfter?: number | null;
  isBot?: boolean;
  botLevel?: number | null;
  /** Для режимов 3/4 игроков (FFA) */
  seat?: number | null;
  multiColor?: MultiColor | null;
  score?: number | null;
  place?: number | null;
  outcome?: SeatStatus | string | null;
}

export interface MultiStatePayload {
  snapshot: MultiSnapshot;
  clocksMs: number[];
  clockActiveSeat: number | null;
  checkedKingSquares: string[];
  legalMoves: Record<string, string[]>;
}

export interface GameSummary {
  /** Personal archive only, for interrupted games. */
  ownMovesBeforeInterruption?: number;
  startLayout?: StartLayout;
  shuffledRank?: string | null;
  ratingKind?: RatingKind | null;
  endBoardIndex?: number | null;
  id: number;
  rulesVersion?: number | null;
  mode: GameMode;
  status: GameStatus;
  result: GameResult;
  reason: EndReason | null;
  timeControl: TimeControl;
  participants: GameParticipantInfo[];
  startedAt: string;
  endedAt: string | null;
}

export interface MoveRecord {
  boardIndex: 0 | 1;
  ply: number;
  userId: number;
  from: string;
  to: string;
  promotion?: PieceType;
  dropPiece?: DropPieceType;
  fenAfter: string;
  /** часы после хода: [белые, чёрные] в мс */
  clocksAfter: [number, number] | null;
}

// ---------- Лобби ----------

export const MAX_LOBBY_SLOTS = 4;

export type TableAdmissionCode = 'waiting' | 'starting' | 'playing' | 'stale' | 'forbidden' | 'not_seated';
export type MyTableState =
  | { phase: 'none' }
  | { phase: 'waiting' | 'starting'; revision: string }
  | { phase: 'playing' };
export type MyTableSnapshot = {
  state: MyTableState;
  lobby?: Pick<LobbySummary, 'id' | 'name' | 'mode' | 'players' | 'rematchOf' | 'isQuick'>;
  gameId?: number;
  ownReady?: boolean;
  canReady?: boolean;
};
export interface RematchProgress {
  phase: 'none' | 'waiting' | 'starting' | 'started';
  joined: number;
  total: number;
  bots: number;
  selfJoined: boolean;
  gameId?: number;
}

export interface CreateLobbyPayload {
  assist?: boolean;
  startLayout?: StartLayout;
  name: string;
  mode: GameMode;
  timeControl: TimeControl;
  private: boolean;
  teamMode?: TeamMode;
}

export type LobbyViewTicket = { lobbyId: string; revision: string; view: number };
export type LobbyControl =
  | { type: 'ready'; value: boolean }
  | { type: 'kick'; value: number }
  | { type: 'chat'; value: string }
  | { type: 'set-mode'; value: GameMode }
  | { type: 'set-assist'; value: boolean }
  | { type: 'set-team'; value: 1 | 2 | null }
  | { type: 'set-team-mode'; value: TeamMode }
  | { type: 'set-start-layout'; value: StartLayout }
  | { type: 'set-time-control'; value: TimeControl }
  | { type: 'summon' | 'pause-toggle' | 'add-bot' | 'start' | 'cancel-start' };

// ---------- WebSocket события ----------

// --- Клиент -> Сервер ---
export type ClientToServerEvents = {
  'game:assist': (update: import('./clash.js').AssistUpdate) => void;
  'lobby:set-assist': (enabled: boolean) => void;
  'game:set-paused': (data: { gameId: number; paused: boolean }, cb: (res: Ack<null>) => void) => void;
  // Лобби
  'lobby:join': (code: string, cb: (res: Ack<{ lobby: LobbySummary } | null>) => void) => void;
  'lobby:observe': (lobbyId: string, playerId: number, view: number, cb: (res: Ack<{ lobby: LobbySummary; ticket: LobbyViewTicket }>) => void) => void;
  'lobby:unobserve': (view: number) => void;
  'lobby:control': (ticket: LobbyViewTicket, action: LobbyControl, cb: (res: Ack<{ gameId?: number } | null>) => void) => void;
  'my-table:get': (playerId: number, cb: (res: Ack<MyTableSnapshot>) => void) => void;
  'my-table:action': (action: { type: 'leave' | 'ready'; revision: string; playerId: number; ready?: boolean }, cb: (res: Ack<MyTableSnapshot>) => void) => void;
  'lobby:leave': () => void;
  'lobby:ready': (ready: boolean) => void;
  'lobby:kick': (userId: number) => void;
  'lobby:chat': (text: string) => void;
  'lobby:summon': () => void;
  'lobby:start': (cb: (res: Ack<{ gameId?: number } | null>) => void) => void;
  'lobby:cancel-start': (cb?: (res: Ack<null>) => void) => void;
  'lobby:rematch': (cb: (res: Ack<{ lobbyId: string } | null>) => void) => void;
  'lobby:set-team': (team: 1 | 2 | null) => void;
  'lobby:pause-toggle': () => void;
  'lobby:set-team-mode': (mode: TeamMode) => void;
  'lobby:set-mode': (mode: GameMode, cb: (ack: Ack<null>) => void) => void;
  'lobby:set-start-layout': (layout: StartLayout, cb: (ack: Ack<null>) => void) => void;
  'lobby:set-time-control': (payload: TimeControl | { lobbyId: string; tc: TimeControl }) => void;
  'lobby:add-bot': (cb: (res: Ack<null>) => void) => void;

  // Игра
  'game:move': (data: { gameId: number; clashBoard?: number; boardIndex: 0 | 1; from: string; to: string; promotion?: PieceType; dropPiece?: DropPieceType; premove?: boolean }, cb: (res: Ack<null>) => void) => void;
  'game:multi-move': (data: { gameId: number; from: string; to: string; promotion?: PieceType }, cb: (res: Ack<null>) => void) => void;
  'game:resign': (gameId: number, clashBoard?: number) => void;
  'game:chat': (gameId: number, text: string) => void;

  // Подписки
  'game:watch': (gameId: number) => void;
  'game:viewer-names': (gameId: number, reply: (names: string[] | null) => void) => void;
  'game:leave': (gameId: number) => void;
  'live:subscribe': () => void;
  'lobby-list:subscribe': () => void;
};

// --- Сервер -> Клиент ---
export type ServerToClientEvents = {
  'presence:online': (count: number) => void;
  'game:viewers': (value: { gameId: number; count: number }) => void;
  'game:assist': (value: import('./clash.js').AssistUpdate & { fromId: number }) => void;
  // Лобби
  'lobby:list:update': (lobbies: LobbySummary[]) => void;
  'my-table:changed': () => void;
  'feedback:changed': () => void;
  'rematch:changed': (gameId: number) => void;
  'lobby:state': (lobby: LobbySummary) => void;
  'lobby:chat': (msg: ChatMessage & { lobbyId: string }) => void;
  'lobby:chat:clear-countdown': (lobbyId: string) => void;
  'lobby:summoned': (payload: { lobbyId: string; lobbyName: string }) => void;
  'lobby:started': (payload: { gameId: number; lobbyId: string }) => void;
  'lobby:closed': (reason: string, lobbyId: string) => void;
  'lobby:countdown': (payload: { lobbyId: string; seconds: number | null; paused: boolean; pausedCount: number; neededCount: number }) => void;

  // Игра
  'game:state': (state: GameState) => void;
  'game:move': (mv: {
    gameId: number;
    boardIndex: 0 | 1;
    ply: number;
    userId: number;
    from: string;
    to: string;
    promotion?: PieceType;
    dropPiece?: DropPieceType;
    clocksAfter: [number, number] | null;
    fenAfter?: string;
    turnUserIds?: number[];
    turnSlots?: Record<'w' | 'b', 0 | 1>;
    pockets?: Pocket[] | null;
    legalDrops?: Partial<Record<DropPieceType, string[]>>[];
  }) => void;
  'game:clock': (payload: { gameId: number; clocks: [number, number][]; running: boolean }) => void;
  'game:unavailable': (payload: { gameId: number; error: string }) => void;
  'game:end': (payload: { status?: GameStatus; ratingKind?: RatingKind; endBoardIndex?: number; gameId: number; result: GameResult; reason: EndReason; participants: GameParticipantInfo[] }) => void;
  'game:chat': (msg: ChatMessage & { gameId: number }) => void;
  'game:players-left': (payload: { gameId: number; left: { userId: number; username: string; reconnected: boolean; leftCount: number }[] }) => void;
  'game:summoned': (payload: { gameId: number }) => void;
  'game:rematch': (payload: { gameId: number; lobbyId: string }) => void;
  'game:next': (payload: { nextGameId: number }) => void;

  // Live-трансляция на главной
  'live:new': (info: LiveGameInfo) => void;
  'live:update': (info: LiveGameInfo) => void;
  'live:hide': (payload: { gameId: number }) => void;
  'live:end': (payload: { gameId: number; result: GameResult }) => void;
  'live:snapshot': (games: LiveGameInfo[]) => void;

  // Личные события
  'user:notif': (payload: { type: 'lobby_invite' | 're_match' | 'game_invite'; lobbyId: string; lobbyName?: string }) => void;
};

export interface Ack<T> {
  activeGameId?: number;
  code?: TableAdmissionCode;
  revision?: string;
  ok: boolean;
  error?: string;
  data?: T;
}

export interface ChatMessage {
  adminSpectator?: boolean;
  spectator?: boolean;
  id: number;
  userId: number;
  username: string;
  text: string;
  at: number;
  system?: boolean;
  isCountdown?: boolean;
}

// ---------- Игровое состояние (полная синхронизация) ----------

export interface GameState {
  /** Independent position revisions on Bughouse's two boards. */
  boardPlies?: [number, number];
  assist?: boolean;
  clash?: import('./clash.js').ClashState;
  /** True only for a server-confirmed public game, never inferred from its URL. */
  analyticsPublic?: boolean;
  startLayout?: StartLayout;
  shuffledRank?: string | null;
  savingResult?: boolean;
  ratingKind?: RatingKind | null;
  endBoardIndex?: number | null;
  /** Server-owned pacing for a clock-free bughouse board occupied by bots. */
  botPacing?: { controlledBoard: 0 | 1; waiting: boolean; paused: boolean; pauseUntil?: number; pauseAllowed: boolean };
  gameId: number;
  rulesVersion?: number | null;
  /** Server-authoritative destinations for each board's side to move. */
  legalDrops?: Partial<Record<DropPieceType, string[]>>[];
  mode: GameMode;
  status: GameStatus;
  result: GameResult;
  reason: EndReason | null;
  timeControl: TimeControl;
  participants: GameParticipantInfo[];
  /** текущие FEN по доскам (1 для team, 2 для bughouse) */
  fens: string[];
  /** карманы по игрокам в порядке participants (только bughouse) */
  pockets: Pocket[] | null;
  moveNumber: number;
  /** история ходов SAN (для team-режима) */
  moves?: string[];
  /** чей ход на каждой доске ('w'|'b') */
  turns: ('w' | 'b')[];
  /** кто должен ходить на каждой доске (userId; в team-режиме 1 элемент) */
  turnUserIds: number[];
  /** текущий слот хода для каждой стороны (только team-режим) */
  turnSlots?: Record<'w' | 'b', 0 | 1>;
  /** часы в мс по доскам: [board][colorIdx] colorIdx: 0=w, 1=b */
  clocks: [number, number][];
  /** какой цвет тикает на каждой доске (null — часы стоят) */
  clocksActive: ('w' | 'b' | null)[];
  startedAt: number;
  chat?: ChatMessage[];
  /** Полное состояние для режимов 3 и 4 игрока (FFA) */
  multi?: MultiStatePayload;
}

// ---------- Live-трансляция (главная) ----------

export interface LiveGameInfo {
  startLayout?: StartLayout;
  isDemo?: boolean;
  gameId: number;
  mode: GameMode;
  players: { userId: number; username: string; rating: number; team: Team; isBot?: boolean }[];
  fens: string[];
  moveNumber: number;
  startedAt: number;
}

// ---------- Профиль / история ----------

export interface RatingPoint {
  at: string;
  rating: number;
}

export interface ProfilePayload {
  /** All-mode results from the most complete of the archive, lifetime and mode counters. */
  completedGames?: number;
  completedWins?: number;
  mode?: GameMode;
  user: PublicUser;
  ratingHistory: RatingPoint[];
  /** Separate from the public mode Elo; returned only to the profile owner. */
  guestRating?: number | null;
  recentGames: GameSummary[];
}

export type LeaderboardSort = 'rank' | 'username' | 'rating' | 'totalGames' | 'archived' | 'wins' | 'draws' | 'losses';

export interface LeaderboardPage {
  mode: GameMode | 'all';
  page: number;
  pageSize: number;
  total: number;
  leaderboard: LeaderboardRow[];
}

export interface LeaderboardRow {
  /** Position in the default standings, independent of the selected column or page. */
  rank: number;
  hasRating?: boolean;
  unarchivedGames: number;
  totalGames: number;
  ratedGames: number;
  trainingGames: number;
  legacyGames: number;
  legacyRating: number;
  provisional?: boolean;
  userId: number;
  username: string;
  rating: number;
  wins: number;
  losses: number;
  draws: number;
}

// ---------- HTTP-ответы ----------

export type AuthResponse = { user: PublicUser } | { error: string };

// ---------- Утилиты ----------

export const START_RATING = 1200;
export const PROVISIONAL_GAMES = 10;
export const UNRATED_KINDS = ['bots', 'guest', 'shuffled', 'early-resign', 'casual'] as const;
export type RatingKind = 'rated' | typeof UNRATED_KINDS[number];
export interface ModeRating {
  carriedRating?: number | null;
  carriedWins?: number;
  carriedLosses?: number;
  carriedDraws?: number;
  mode: GameMode;
  rating: number;
  wins: number;
  losses: number;
  draws: number;
  trainingWins: number;
  trainingLosses: number;
  trainingDraws: number;
}
export function emptyModeRating(mode: GameMode): ModeRating {
  return { mode, rating: START_RATING, wins: 0, losses: 0, draws: 0, trainingWins: 0, trainingLosses: 0, trainingDraws: 0 };
}
/** Old team games used * for draws; unfinished/abandoned games must remain distinct. */
export function normalizedResult(game: Pick<GameSummary, 'status' | 'result' | 'reason'>): GameResult {
  return game.status === 'finished' && game.result === '*' && ['stalemate', 'material', 'repetition', 'fifty'].includes(game.reason ?? '') ? '1/2-1/2' : game.result;
}
export const ELO_K = 32;

export function expectedScoreElo(a: number, b: number): number {
  return 1 / (1 + Math.pow(10, (b - a) / 400));
}

export function eloDelta(rating: number, opponentRating: number, score: 0 | 0.5 | 1): number {
  const exp = expectedScoreElo(rating, opponentRating);
  return Math.round(ELO_K * (score - exp));
}

export const DEFAULT_POCKET = (): Pocket => ({ p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 });

/** Пресеты контроля времени для UI */
export const TIME_PRESETS: { label: string; tc: TimeControl }[] = [
  { label: 'Без часов', tc: { kind: 'none', baseMin: 0, incSec: 0 } },
  { label: '3+2', tc: { kind: 'clock', baseMin: 3, incSec: 2 } },
  { label: '5+0', tc: { kind: 'clock', baseMin: 5, incSec: 0 } },
  { label: '5+3', tc: { kind: 'clock', baseMin: 5, incSec: 3 } },
  { label: '10+5', tc: { kind: 'clock', baseMin: 10, incSec: 5 } },
] as { label: string; tc: TimeControl }[];

export function timeControlLabel(tc: TimeControl): string {
  return tc.kind === 'none' ? '∞' : `${tc.baseMin}+${tc.incSec}`;
}

/**
 * Форматирование длительности (в секундах) в человекочитаемый вид: "8м 56с", "45с", "1ч 15м".
 */
export function fmtDuration(sec: number): string {
  if (!sec || isNaN(sec) || sec <= 0) return '0с';
  const totalSec = Math.round(sec);
  if (totalSec === 0) return '0с';

  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;

  if (h > 0) {
    if (m === 0 && s === 0) return `${h}ч`;
    if (s === 0) return `${h}ч ${m}м`;
    return `${h}ч ${m}м ${s}с`;
  }
  if (m > 0) {
    if (s === 0) return `${m}м`;
    return `${m}м ${s}с`;
  }
  return `${s}с`;
}


// ---------- Описание режимов (для UI создания лобби) ----------

export interface ModeInfo {
  mode: GameMode;
  title: string;
  short: string;
  rules: string[];
  shortEn?: string;
  rulesEn?: string[];
}

export const MODE_INFO: ModeInfo[] = [
  {
    mode: 'duo-clash', title: 'Duo Clash',
    short: 'Две дуэли. Если команды выиграли по одной, победители играют финал.',
    shortEn: 'Two duels. If the teams split the wins, the winners play a final.',
    rules: [
      'Две команды по два игрока играют на отдельных досках одновременно. Взятые фигуры остаются вне игры.',
      'Две победы или победа и ничья приносят победу в матче. Если включён Assist, после поражения или ничьей можно помогать напарнику стрелками.',
      'Если победы разделились, победители играют новую партию 1×1 с тем же контролем времени.',
      'После двух ничьих или ничьей в финале все четверо играют классический 2×2 на одной доске. Напарники ходят по очереди, Assist выключен. Цвета определяет жребий.',
      'В 2×2 у каждой команды 5 минут без добавления. Если эта партия заканчивается вничью, весь матч завершается вничью.',
    ],
    rulesEn: [
      'Teams of two play simultaneous games on separate boards. Captured pieces stay out of play.',
      'Two wins or a win and a draw clinch the match. With Assist enabled, you can send your partner arrows after a loss or draw.',
      'After one win each, the winners play a fresh head-to-head final with the same time control.',
      'After two draws or a drawn final, all four players play classic 2×2 on one board. Partners alternate moves with Assist off. Colours are random.',
      'Each team gets five minutes with no increment. A draw in the 2×2 game means the match is drawn.',
    ],
  },
  {
    mode: 'double', title: 'Двойные шахматы',
    short: 'Общая длинная доска 16×8. У каждого свои фигуры, у команды общая победа.',
    shortEn: 'One shared 16×8 board. Four armies, two teams, one shared victory.',
    rules: [
      'Жёлтые и красные против зелёных и синих. Порядок ходов: жёлтые, зелёные, красные, синие.',
      'Каждый управляет своим цветом. Фигуры свободно пересекают середину доски; союзников брать нельзя.',
      'Мат проверяется только в начале хода игрока под шахом. До этого союзник может помочь или поставить решающий мат сопернику раньше.',
      'Если в начале хода можно легально взять короля соперника, команда сразу побеждает.',
      'Рокировка — в пределах исходной половины. Пешка превращается на дальнем краю; доступны ферзь, ладья, слон и конь.',
      'Взятие на проходе — только следующим ходом после двойного хода вражеской пешки.',
      'Мат, сдача или флаг проигрывают матч всей команде. Пат, троекратное повторение и 50 кругов без взятий и ходов пешками дают ничью.',
    ],
    rulesEn: [
      'Yellow and Red play against Green and Blue. Turn order: Yellow, Green, Red, Blue.',
      'Each player controls one colour. Pieces may cross the central seam; allies cannot capture each other.',
      'Mate is checked only when the checked player is to move. An ally may rescue them or create an earlier decisive mate.',
      'If a player can legally capture an enemy king at the start of their turn, their team wins immediately.',
      'Castling stays within the starting half. Pawns promote at the far edge to a queen, rook, bishop or knight.',
      'En passant is available only on the immediately following turn after an enemy pawn’s double step.',
      'Checkmate, resignation or timeout loses for the whole team. Stalemate, threefold repetition and 50 quiet rounds are draws.',
    ],
  },
  {
    mode: 'crazyhouse', title: 'Crazyhouse 1×1',
    shortEn: 'One board, two players. Captured pieces become your reserve.',
    rulesEn: ['Captured pieces change colour and enter your reserve.', 'Drop a piece instead of moving; pawns may only be dropped on ranks 2–7.', 'Drops can defend check, give check or mate.', 'Captured promoted pieces return as pawns.', 'Stalemate and threefold repetition are draws. No fifty-move or insufficient-material rule.'],
    short: 'Одна доска, два игрока. Взятые фигуры становятся вашим резервом.',
    rules: ['Взятая фигура меняет цвет и попадает в ваш карман.', 'Вместо хода можно выставить фигуру на пустую клетку; пешку — только на 2–7 горизонтали.', 'Выставлением можно защититься от шаха, объявить шах или мат.', 'Превращённая фигура после взятия возвращается пешкой.', 'Пат и троекратное повторение — ничья. Правило 50 ходов и недостаток материала не применяются.'],
  },
  {
    mode: 'crazyhouse-team', title: 'Crazyhouse 2×2',
    shortEn: 'Club team format: one board, a shared reserve and alternating partners.',
    rulesEn: ['Partners play one colour and alternate every move.', 'Captures enter the shared team reserve.', 'A move or drop passes the next turn to your partner.', 'Other rules match Crazyhouse 1×1.'],
    short: 'Командный формат клуба: одна доска, общий резерв, ходы по очереди.',
    rules: ['Два игрока команды играют одним цветом и чередуют ходы.', 'Взятые фигуры попадают в общий резерв своей команды.', 'Обычный ход и выставление из резерва одинаково передают очередь партнёру.', 'Остальные правила совпадают с Crazyhouse 1×1.'],
  },
  {
    mode: 'bughouse',
    title: 'Багхаус',
    short: 'Две доски. Сбитые фигуры переходят партнёру и ставятся на его доску.',
    rules: [
      'Играют две доски одновременно: партнёры по команде всегда разного цвета.',
      'Взятая фигура попадает в карман партнёра на другой доске.',
      'Вместо обычного хода можно поставить фигуру из кармана на любое пустое поле.',
      'Пешку нельзя ставить на первую и восьмую горизонтали.',
      'Мат, пат, сдача или флаг на любой из досок завершают весь матч.',
      'Ничьих нет: партия всегда заканчивается результатом.',
    ],
  },
  {
    mode: 'team',
    title: 'Одна доска 2×2',
    short: 'Одна доска. Команда играет одним цветом, партнёры ходят через одного.',
    rules: [
      'Одна доска: команда 1 — белые, команда 2 — чёрные.',
      'Внутри команды ходы чередуются: первый игрок, затем партнёр, затем снова первый.',
      'Совещаться можно, но ход делает только тот, чья очередь.',
      'Правила классические: рокировка, взятие на проходе, превращение пешки.',
      'Пат, повторение позиции, правило 50 ходов и недостаток материала дают ничью.',
      'Партия завершается матом, патом, сдачей или флагом.',
    ],
  },
  {
    mode: 'four-player',
    title: '4 игрока (FFA)',
    short: 'Крестообразная доска 14×14, 4 цвета, каждый сам за себя на очки.',
    shortEn: '14×14 cross board, 4 colours, free-for-all played for points.',
    rules: [
      'Четыре игрока (красные, синие, жёлтые, зелёные) ходят по очереди по часовой стрелке.',
      'Очки за взятия живых фигур: пешка 1, конь 3, слон 5, ладья 5, ферзь 9, мат +20.',
      'Пешки превращаются в ферзя (стоимостью 1 очко при взятии) на 8-й линии от своего края.',
      'Фигуры выбывшего игрока становятся серыми, остаются на доске, не дают шах и стоят 0 очков.',
      'Побеждает игрок, набравший больше всех очков к концу партии.',
    ],
    rulesEn: [
      'Four players (Red, Blue, Yellow, Green) move in clockwise order.',
      'Points for live captures: pawn 1, knight 3, bishop 5, rook 5, queen 9, checkmate +20.',
      'Pawns promote to a 1-point queen on the 8th rank from their starting edge.',
      'Eliminated players’ pieces turn grey, remain on the board, do not give check and are worth 0 points.',
      'The player with the highest score at the end wins.',
    ],
  },
  {
    mode: 'three-player',
    title: '3 игрока (FFA)',
    short: 'Шестиугольная доска на 96 клеток, 3 цвета, каждый сам за себя на очки.',
    shortEn: '96-square hexagonal board, 3 colours, free-for-all played for points.',
    rules: [
      'Три игрока (красные, синие, жёлтые) сражаются на шестиугольной доске из 96 клеток.',
      'Очки за взятия живых фигур: пешка 1, конь 3, слон 3, ладья 5, ферзь 9, мат +20.',
      'Пешки превращаются в ферзя на первой горизонтали любого соперника.',
      'Фигуры выбывшего игрока становятся серыми и приносят 0 очков при взятии.',
      'Места распределяются по набранным очкам.',
    ],
    rulesEn: [
      'Three players (Red, Blue, Yellow) battle on a 96-square hexagonal board.',
      'Points for live captures: pawn 1, knight 3, bishop 3, rook 5, queen 9, checkmate +20.',
      'Pawns promote to a queen on the first rank of either opponent.',
      'Eliminated players’ pieces turn grey and are worth 0 points when captured.',
      'Final placements are decided by total points.',
    ],
  },
];

export * from './multi/index.js';

// ---------- Боты и ИИ ----------

export interface BotPersonality {
  id: string;
  username: string;
  name: string;
  title: string;
  badge: string;
  description: string;
  nameEn?: string;
  titleEn?: string;
  badgeEn?: string;
  descriptionEn?: string;
  defaultElo: number;
  openingsPreference: string[];
}

export const BOT_PERSONALITIES: Record<string, BotPersonality> = {
  bot_tal: {
    id: 'tal',
    username: 'bot_tal',
    name: 'Михаил Таль',
    title: 'Атакующий романтик',
    badge: 'Романтик',
    description: 'жертвы за инициативу, шахи, вскрытие короля',
    nameEn: 'Mikhail Tal',
    titleEn: 'Attacking Romantic',
    badgeEn: 'Romantic',
    descriptionEn: 'sacrifices for initiative, checks, king hunts',
    defaultElo: 1550,
    openingsPreference: ['e4', 'c5', 'f4', 'd4'],
  },
  bot_karpov: {
    id: 'karpov',
    username: 'bot_karpov',
    name: 'Анатолий Карпов',
    title: 'Позиционный стратег',
    badge: 'Стратег',
    description: 'позиционное удушение, профилактика, захват линий',
    nameEn: 'Anatoly Karpov',
    titleEn: 'Positional Strategist',
    badgeEn: 'Strategist',
    descriptionEn: 'positional squeeze, prophylaxis, open file control',
    defaultElo: 1450,
    openingsPreference: ['d4', 'c6', 'e6', 'c4'],
  },
  bot_kasparov: {
    id: 'kasparov',
    username: 'bot_kasparov',
    name: 'Гарри Каспаров',
    title: 'Динамический напор',
    badge: 'Динамика',
    description: 'темповая игра, захват центра, агрессивное давление',
    nameEn: 'Garry Kasparov',
    titleEn: 'Dynamic Force',
    badgeEn: 'Dynamic',
    descriptionEn: 'tempo play, center domination, aggressive pressure',
    defaultElo: 1600,
    openingsPreference: ['e4', 'd4', 'c5', 'Nf6'],
  },
  bot_petrosian: {
    id: 'petrosian',
    username: 'bot_petrosian',
    name: 'Тигран Петросян',
    title: 'Железная крепость',
    badge: 'Крепость',
    description: 'глубокая профилактика, плотная защита, выжидание ошибки',
    nameEn: 'Tigran Petrosian',
    titleEn: 'Iron Fortress',
    badgeEn: 'Fortress',
    descriptionEn: 'deep prophylaxis, solid defense, patient maneuvering',
    defaultElo: 1300,
    openingsPreference: ['d4', 'c6', 'e6', 'Nf3'],
  },
  bot_capablanca: {
    id: 'capablanca',
    username: 'bot_capablanca',
    name: 'Хосе Капабланка',
    title: 'Чистый классик',
    badge: 'Классик',
    description: 'кристально чистые размены, образцовый переход в эндшпиль',
    nameEn: 'José Capablanca',
    titleEn: 'Pure Classic',
    badgeEn: 'Classic',
    descriptionEn: 'crystal-clear trades, exemplary endgame technique',
    defaultElo: 1200,
    openingsPreference: ['d4', 'e4', 'e5', 'd5'],
  },
  bot_morphy: {
    id: 'morphy',
    username: 'bot_morphy',
    name: 'Пол Морфи',
    title: 'Гамбитный гений',
    badge: 'Гамбит',
    description: 'быстрейшее развитие фигур, жертвы пешек, открытые диагонали',
    nameEn: 'Paul Morphy',
    titleEn: 'Gambit Genius',
    badgeEn: 'Gambit',
    descriptionEn: 'rapid piece development, pawn sacrifices, open diagonals',
    defaultElo: 750,
    openingsPreference: ['e4', 'e5', 'Bc4', 'f4'],
  },
  bot_fischer: {
    id: 'fischer',
    username: 'bot_fischer',
    name: 'Бобби Фишер',
    title: 'Бескомпромиссная точность',
    badge: 'Точность',
    description: 'классические ветки, острейшая тактика и безупречная техника',
    nameEn: 'Bobby Fischer',
    titleEn: 'Uncompromising Precision',
    badgeEn: 'Precision',
    descriptionEn: 'classical lines, razor-sharp tactics, flawless technique',
    defaultElo: 1650,
    openingsPreference: ['e4', 'c5', 'Nf6', 'e5'],
  },
  bot_spassky: {
    id: 'spassky',
    username: 'bot_spassky',
    name: 'Борис Спасский',
    title: 'Универсал',
    badge: 'Универсал',
    description: 'гибкий баланс атаки и позиционной игры',
    nameEn: 'Boris Spassky',
    titleEn: 'Universalist',
    badgeEn: 'Universal',
    descriptionEn: 'flexible balance of attack and positional play',
    defaultElo: 1000,
    openingsPreference: ['e4', 'd4', 'c5', 'e5'],
  },
  bot_aljechin: {
    id: 'aljechin',
    username: 'bot_aljechin',
    name: 'Александр Алехин',
    title: 'Комбинационный вихрь',
    badge: 'Вихрь',
    description: 'глубокие многоходовые комбинации, атака на двух флангах',
    nameEn: 'Alexander Alekhine',
    titleEn: 'Combinational Storm',
    badgeEn: 'Storm',
    descriptionEn: 'deep multi-move combinations, flank attacks',
    defaultElo: 1500,
    openingsPreference: ['d4', 'e4', 'Nf6', 'c4'],
  },
  bot_carlsen: {
    id: 'carlsen',
    username: 'bot_carlsen',
    name: 'Магнус Карлсен',
    title: 'Эндшпильный эвапоратор',
    badge: 'Эндшпиль',
    description: 'игра на микро-плюсы, позиционное выжимание в равных позициях',
    nameEn: 'Magnus Carlsen',
    titleEn: 'Endgame Grinder',
    badgeEn: 'Endgame',
    descriptionEn: 'micro-advantages, squeezing wins in equal positions',
    defaultElo: 1750,
    openingsPreference: ['d4', 'Nf3', 'c5', 'e4'],
  },
  bot_botvinnik: {
    id: 'botvinnik',
    username: 'bot_botvinnik',
    name: 'Михаил Ботвинник',
    title: 'Железная логика',
    badge: 'Логика',
    description: 'фундаментальный пешечный центр, методичный расчёт',
    nameEn: 'Mikhail Botvinnik',
    titleEn: 'Iron Logic',
    badgeEn: 'Logic',
    descriptionEn: 'fundamental pawn center, methodical calculation',
    defaultElo: 1400,
    openingsPreference: ['d4', 'c4', 'd5', 'e6'],
  },
  bot_nakamura: {
    id: 'nakamura',
    username: 'bot_nakamura',
    name: 'Хикару Накамура',
    title: 'Блиц-провокатор',
    badge: 'Провокатор',
    description: 'острые провокационные выпады, нестандартные ловушки',
    nameEn: 'Hikaru Nakamura',
    titleEn: 'Blitz Provocateur',
    badgeEn: 'Provocateur',
    descriptionEn: 'sharp provocations, unconventional tricks',
    defaultElo: 1580,
    openingsPreference: ['e4', 'c5', 'b3', 'Nf3'],
  },
};

export interface BotLevelConfig {
  level: number;
  name: string;
  minElo: number;
  maxElo: number;
  nominalElo: number;
  skillLevel: number; // Stockfish Skill Level 0..20
  depth: number;
}

export const BOT_LEVELS: BotLevelConfig[] = [
  { level: 1, name: 'Начинающий', minElo: 0, maxElo: 699, nominalElo: 600, skillLevel: 2, depth: 4 },
  { level: 2, name: 'Младший любитель', minElo: 700, maxElo: 899, nominalElo: 800, skillLevel: 4, depth: 5 },
  { level: 3, name: 'Любитель', minElo: 900, maxElo: 1074, nominalElo: 1000, skillLevel: 5, depth: 6 },
  { level: 4, name: 'Клубный любитель', minElo: 1075, maxElo: 1249, nominalElo: 1150, skillLevel: 7, depth: 7 },
  { level: 5, name: '3-й разряд', minElo: 1250, maxElo: 1424, nominalElo: 1350, skillLevel: 10, depth: 8 },
  { level: 6, name: '2-й разряд', minElo: 1425, maxElo: 1574, nominalElo: 1500, skillLevel: 12, depth: 9 },
  { level: 7, name: '1-й разряд', minElo: 1575, maxElo: 1724, nominalElo: 1650, skillLevel: 14, depth: 10 },
  { level: 8, name: 'Сильный 1-й разряд', minElo: 1725, maxElo: 1874, nominalElo: 1800, skillLevel: 16, depth: 11 },
  { level: 9, name: 'Кандидат в мастера', minElo: 1875, maxElo: 2024, nominalElo: 1950, skillLevel: 18, depth: 12 },
  { level: 10, name: 'Мастер FIDE', minElo: 2025, maxElo: 2199, nominalElo: 2100, skillLevel: 19, depth: 13 },
  { level: 11, name: 'Международный мастер', minElo: 2200, maxElo: 2399, nominalElo: 2300, skillLevel: 20, depth: 14 },
  { level: 12, name: 'Гроссмейстер', minElo: 2400, maxElo: 9999, nominalElo: 2500, skillLevel: 20, depth: 15 },
];

export function eloToLevel(elo: number): number {
  const found = BOT_LEVELS.find((l) => elo >= l.minElo && elo <= l.maxElo);
  return found ? found.level : (elo < 700 ? 1 : 12);
}

export function levelToElo(level: number): number {
  const found = BOT_LEVELS.find((l) => l.level === level);
  return found ? found.nominalElo : 1150;
}

export function getBotPersonality(usernameOrId?: string | null): BotPersonality | undefined {
  if (!usernameOrId) return undefined;
  const key = usernameOrId.trim().toLowerCase();
  return BOT_PERSONALITIES[key] || Object.values(BOT_PERSONALITIES).find((p) => p.id === key || p.username.toLowerCase() === key);
}

export function getBotTooltip(usernameOrId?: string | null, elo?: number | null, lang: 'ru' | 'en' = 'ru'): string {
  const p = getBotPersonality(usernameOrId);
  const currentElo = elo ?? (p ? p.defaultElo : 1150);
  const level = eloToLevel(currentElo);
  const isEn = lang === 'en';
  if (!p) {
    return isEn
      ? `Chess Bot (Lvl.${level} · ${currentElo} Elo)`
      : `Шахматный бот (Ур.${level} · ${currentElo} Elo)`;
  }
  const name = isEn && p.nameEn ? p.nameEn : p.name;
  const title = isEn && p.titleEn ? p.titleEn : p.title;
  const desc = isEn && p.descriptionEn ? p.descriptionEn : p.description;
  const lvlPrefix = isEn ? 'Lvl.' : 'Ур.';
  return `${p.username}: ${name} · ${title} — ${desc} (${lvlPrefix}${level} · ${currentElo} Elo)`;
}

export interface BotConfig {
  level: number; // 1 to 12
  name: string;
  username: string;
  elo: number;
  depth: number;
  errorRate: number; // базовая вероятность ошибки
  errorJitter: number; // разброс ошибки (+- на партию)
}

export const BOT_PRESETS: BotConfig[] = Object.values(BOT_PERSONALITIES).map((p) => ({
  level: eloToLevel(p.defaultElo),
  name: p.name,
  username: p.username,
  elo: p.defaultElo,
  depth: BOT_LEVELS[eloToLevel(p.defaultElo) - 1]?.depth || 6,
  errorRate: 0.05,
  errorJitter: 0.02,
}));

// ---------- Метрики платформы и ботов (Админка) ----------

export interface BotLevelMetric {
  level: number;
  name: string;
  elo: number;
  totalGames: number;
  wins: number;
  losses: number;
  draws: number;
  winRate: number;
  checkmateCount: number;
  timeoutCount: number;
  stalemateCount: number;
  avgMoves: number;
}

export interface BotPersonalityMetric {
  username: string;
  name: string;
  title: string;
  badge: string;
  description: string;
  defaultElo: number;
  bestEloText: string;
  totalGames: number;
  wins: number;
  losses: number;
  draws: number;
  winRate: number;
  checkmateCount: number;
  timeoutCount: number;
  stalemateCount: number;
  avgMoves: number;
}

export interface BotPairMetric {
  pairKey: string;
  bot1Name: string;
  bot1Badge: string;
  bot2Name: string;
  bot2Badge: string;
  totalGames: number;
  wins: number;
  losses: number;
  draws: number;
  winRate: number;
}

export interface DurationByTimeControl {
  label: string;
  avgSec: number;
  count: number;
}

export interface GameDurationStats {
  avgSec: number;
  timedAvgSec: number;
  timedCount: number;
  noClockAvgSec: number;
  noClockCount: number;
  byMode: {
    teamSec: number;
    bughouseSec: number;
  };
  byTimeControl: DurationByTimeControl[];
}

export type AdminActivityPeriod = '7' | '30' | 'all';
export interface AdminModeActivity {
  mode: string;
  finished: number;
  /** Tracked matches with an opportunity to help a human teammate, regardless of the switch. */
  assistEligible: number;
  /** Eligible matches with at least one team arrow. */
  assistUsed: number;
}
export interface AdminActivity {
  period: AdminActivityPeriod;
  from: string | null;
  asOf: string;
  started: number;
  finished: number;
  abandoned: number;
  active: number;
  abandonedWithMoves: number;
  abandonedWithoutMoves: number;
  recordedMoves: number;
  distinctHumanMovers: number;
  byMode: AdminModeActivity[];
  assistTrackingSince: string | null;
}

export interface PlatformMetrics {
  accounts: AdminAccountCounts;
  activity?: AdminActivity;
  collection?: import('./collection.js').CollectionStats;
  feedback?: FeedbackStats;
  onlineUsers: number;
  totalUsers: number;
  totalGames: number;
  totalMoves: number;
  avgGameDurationSec: number;
  durationStats?: GameDurationStats;
  botMetrics: BotLevelMetric[];
  botMetricsVsHuman: BotLevelMetric[];
  botMetricsVsBot: BotLevelMetric[];
  personalityMetricsVsHuman: BotPersonalityMetric[];
  personalityMetricsVsBot: BotPersonalityMetric[];
  bestPair?: BotPairMetric | null;
  worstPair?: BotPairMetric | null;
  topLevel?: { level: number; name: string; elo: number; winRate: number; totalGames: number } | null;
  topPersonality?: { username: string; name: string; badge: string; winRate: number; totalGames: number } | null;
}

export * from './openings.js';



export function modeRulesPath(mode: GameMode): string {
  return mode === 'duo-clash' ? '/rules/duo-clash' : mode === 'double' ? '/rules/double' : mode === 'team' ? '/rules/duo' :
    mode === 'bughouse' ? '/rules/bughouse' : isFreeForAll(mode) ? '/rules/multiplayer' : '/rules/crazyhouse';
}

export const MODE_GROUPS: { id: string; ru: string; en: string; modes: GameMode[] }[] = [
  { id: 'team', ru: 'Командные', en: 'Team play', modes: ['team', 'double', 'bughouse', 'duo-clash'] },
  { id: 'reserve', ru: 'С резервом', en: 'With reserves', modes: ['crazyhouse', 'crazyhouse-team'] },
  { id: 'ffa', ru: 'Каждый за себя', en: 'Free for all', modes: ['three-player', 'four-player'] },
];

export function modeGuide(mode: GameMode, locale = 'ru') {
  const en = locale === 'en';
  const info = MODE_INFO.find(i => i.mode === mode)!;
  const details = {
    'duo-clash': en ? ['Two 8×8 boards', '4 players · two teams', 'Two duels, one team score'] : ['Две доски 8×8', '4 игрока · две команды', 'Две дуэли, общий счёт'],
    team: en ? ['8×8 · one board', '4 players · two teams', 'Checkmate the opposing team'] : ['8×8 · одна доска', '4 игрока · две команды', 'Поставить мат команде соперника'],
    double: en ? ['16×8 · shared long board', '4 colours · two teams', 'The first confirmed mate wins for the team'] : ['16×8 · общая длинная доска', '4 цвета · две команды', 'Первый подтверждённый мат — победа команды'],
    bughouse: en ? ['Two 8×8 boards', '4 players · two teams', 'Checkmate on either board wins the match'] : ['Две доски 8×8', '4 игрока · две команды', 'Мат на любой доске завершает матч'],
    crazyhouse: en ? ['8×8 · your own reserve', '2 players · one against one', 'Use captured pieces to checkmate'] : ['8×8 · личный резерв', '2 игрока · один на один', 'Поставить мат, используя взятые фигуры'],
    'crazyhouse-team': en ? ['8×8 · shared team reserve', '4 players · two teams', 'Partners alternate moves and share a reserve'] : ['8×8 · резерв команды', '4 игрока · две команды', 'Напарники чередуют ходы и делят резерв'],
    'three-player': en ? ['96 cells · hexagonal board', '3 colours · free for all', 'Score the most points from captures and mates'] : ['96 клеток · шестиугольная доска', '3 цвета · каждый за себя', 'Набрать больше очков за взятия и маты'],
    'four-player': en ? ['14×14 · cross board', '4 colours · free for all', 'Score the most points from captures and mates'] : ['14×14 · доска-крест', '4 цвета · каждый за себя', 'Набрать больше очков за взятия и маты'],
  }[mode];
  const fallback: Record<string, string> = {
    team: 'Partners share one colour and alternate moves.',
    bughouse: 'Captures on one board become your partner’s reserve on the other.',
  };
  return { name: modeLabel(mode, locale), summary: en ? info.shortEn ?? fallback[mode] ?? info.short : info.short,
    board: details[0], players: details[1], goal: details[2], rules: en ? info.rulesEn ?? [] : info.rules, path: modeRulesPath(mode) };
}
export * from './collection.js';
