import type { Server as SocketServer } from 'socket.io';
import type { AssistUsage } from '@prisma/client';
import type {
  ChatMessage,
  ClashState,
  EndReason,
  GameMode,
  GameResult,
  GameState,
  LiveGameInfo,
  MultiColor,
  MultiMode,
  PieceType,
  Pocket,
  SeatStatus,
  Team,
  TimeControl,
  StartLayout,
  RatingKind,
} from 'shared';
import {
  DEFAULT_POCKET,
  hasPockets,
  isCrazyhouse,
  isMultiplayer,
  lobbyCapacity,
  eloDelta,
  eloToLevel,
  MultiChess,
  shuffledStartFen,
  supportsTeamAssist,
  supportsShuffledStart,
  SEAT_COLORS,
  type DropPieceType,
} from 'shared';
import { collect } from '../collection/service.js';
import { prepareGuestOffer } from '../collection/guest.js';
import { loadPlayerRatings, ratingKind, saveGameResult } from '../ratings/service.js';
import { prisma } from '../prisma.js';
import { captureGeographyStart } from '../geo/geography.js';
import { presence } from '../socket/presence.js';
import { BughouseGame, isDrop, type Board, type SideColor } from './bughouse.js';
import { CrazyhouseGame } from 'shared/crazyhouse';
import { chooseCrazyhouseMove } from '../ai/crazyhouse.js';
import { randomShuffledRank } from './shuffled.js';
import { DuoClash } from './duoClash.js';
import { advanceAssistArrows, teamAssistEnabled, currentBoards, clashAssistBoard, type AssistUpdate } from 'shared';
import { TeamGame } from './teamGame.js';
import { clockOnMove, clockSnapshot, initClock, type ClockState } from './clock.js';
import {
  initMultiClock,
  MULTI_TURN_LIMIT_MS,
  multiClockOnMove,
  multiClockSnapshot,
  multiClockSwitchSeat,
  type MultiClockState,
} from './multiClock.js';
import { chooseBotMove, getBotThinkingDelayMs } from '../ai/engine.js';
import { chooseBughouseMove, bughouseThinkingDelay } from '../ai/bughouse.js';
import { chooseMultiMove, multiBotThinkingDelayMs } from '../ai/multi.js';
import { botStatsTracker } from '../ai/botStats.js';

// ============================================================
// GamesManager: активные партии в памяти + запись ходов в БД.
//
// Багхаус: обе доски активны одновременно, ходы независимы.
//   Доска 0: team1 — белые, team2 — чёрные.
//   Доска 1: team2 — белые, team1 — чёрные.
// Team 2v2: одна доска, члены команды чередуются (moveSlot).
// Multi FFA (3 / 4 игрока): одна доска MultiChess, ходы по кругу.
// ============================================================

export const PREMOVE_LAG_COMPENSATION_MS = 100;
export const FIRST_MOVE_TIMEOUT_MS = 30_000;
const GUEST_PAUSE_MS = 10 * 60 * 60_000;
const ACCOUNT_PAUSE_MS = 24 * 60 * 60_000;

export interface ParticipantSetup {
  uid: number;
  username: string;
  rating: number;
  isGuest?: boolean;
  isBot?: boolean;
  botLevel?: number | null;
}

export interface CreateGameOpts {
  assist?: boolean;
  analyticsPublic?: boolean;
  startLayout?: StartLayout;
  mode: GameMode;
  timeControl: TimeControl;
  team1: ParticipantSetup[];
  team2: ParticipantSetup[];
  seats?: ParticipantSetup[];
  isDemo?: boolean;
  fixedId?: number;
}

interface ActiveParticipant {
  uid: number;
  username: string;
  team: Team;
  color: SideColor;
  boardIndex: 0 | 1;
  moveSlot: 0 | 1;
  ratingBefore: number;
  ratingAfter: number | null;
  guestRatingBefore?: number;
  guestRatingAfter?: number;
  claimedDuringMatch?: boolean;
  isGuest?: boolean;
  isBot?: boolean;
  botLevel?: number | null;
  botJitter?: number;
  seat?: number;
  multiColor?: MultiColor;
  score?: number | null;
  place?: number | null;
  outcome?: SeatStatus | string | null;
}

interface ActiveGame {
  assist?: boolean;
  assistUsage?: AssistUsage;
  boardPlies?: [number, number];
  drawings?: Map<string, AssistUpdate & { fromId: number }>;
  analyticsPublic?: boolean;
  ratingKind: RatingKind;
  startLayout: StartLayout;
  shuffledRank: string | null;
  endBoardIndex?: number;
  pendingFinish?: { result: GameResult; reason: EndReason; board?: number; trigger?: 'resign' };
  instance: number;
  botEpoch: number;
  pacing?: {
    board: Board;
    credits: number;
    solo?: { uid: number; limitMs: number };
    pauseUntil?: number;
  };
  id: number;
  mode: GameMode;
  timeControl: TimeControl;
  participants: ActiveParticipant[];
  engine: TeamGame | BughouseGame | MultiChess | DuoClash;
  clocks: ClockState[];
  multiClock?: MultiClockState;
  ply: number;
  startedAt: number;
  status: 'active' | 'finished' | 'abandoned';
  result: GameResult;
  reason: EndReason | null;
  disconnected: Set<number>;
  chatIdSeq: number;
  chat: ChatMessage[];
  isDemo?: boolean;
  rulesVersion?: number | null;
  boardsStarted: [boolean, boolean];
}

const TEAM_COLORS_BUGHOUSE: Record<1 | 2, Record<Board, SideColor>> = {
  1: { 0: 'w', 1: 'b' },
  2: { 0: 'b', 1: 'w' },
};

function isLiveGame(game: ActiveGame): boolean {
  return game.status === 'active' && game.pacing?.pauseUntil === undefined &&
    (game.isDemo === true || (game.analyticsPublic === true && game.participants.some(p => !p.isBot)));
}

function hasAssistPair(players: ActiveParticipant[], clash?: ClashState): boolean {
  return players.some(sender => !sender.isBot && players.some(partner =>
    partner.team === sender.team && partner.uid !== sender.uid && !partner.isBot &&
    (!clash || clashAssistBoard(clash, sender.uid, partner.uid))));
}

export class GamesManager {
  onGuestClaimed(uid: number, username: string): void {
    for (const g of this.games.values()) {
      const p = g.participants.find(p => p.uid === uid);
      if (!p) continue;
      p.username = username;
      p.claimedDuringMatch = true;
      // Registration affects future pauses only, not the current deadline or guest-at-start rating.
      if (g.pacing?.solo?.uid === uid) g.pacing.solo.limitMs = ACCOUNT_PAUSE_MS;
      this.io?.to(this.gameRoom(g.id)).emit('game:state', this.toGameState(g));
    }
  }
  private startingUsers = new Set<number>();
  private instanceSeq = 0;
  private games = new Map<number, ActiveGame>();
  private io: SocketServer | null = null;
  private chatGlobalSeq = 1;
  private flagInterval: NodeJS.Timeout | null = null;
  private botTimers = new Map<string, NodeJS.Timeout>();

  private botPending = new Set<string>();
  private gameQueues = new Map<number, Promise<unknown>>();

  private serialize<T>(gameId: number, work: () => Promise<T>): Promise<T> {
    const result = (this.gameQueues.get(gameId) ?? Promise.resolve()).then(work, work);
    const tail = result.then(() => {}, () => {});
    this.gameQueues.set(gameId, tail);
    void tail.then(() => { if (this.gameQueues.get(gameId) === tail) this.gameQueues.delete(gameId); });
    return result;
  }

  private positionKey(g: ActiveGame, board: Board): string {
    if (g.engine instanceof DuoClash) {
      const current = g.engine.current()[board];
      return [g.instance, current?.id, current?.moves.length, current?.fen].join(':');
    }
    if (g.engine instanceof MultiChess) {
      return `${g.instance}:${g.botEpoch}:${g.engine.serialize()}`;
    }
    return `${g.instance}:${g.botEpoch}:${g.engine instanceof BughouseGame ? g.engine.engineFen(board) : g.engine.fen()}`;
  }

  private botMayMove(g: ActiveGame, board: Board): boolean {
    if (g.pendingFinish) return false;
    return !g.pacing || (g.pacing.pauseUntil === undefined && (board !== g.pacing.board || g.pacing.credits > 0));
  }

  // Called inside the same per-game queue as resume and resignation.
  private pauseExpired(g: ActiveGame): boolean {
    return g.pacing?.pauseUntil !== undefined && Date.now() >= g.pacing.pauseUntil;
  }

  private async expirePause(g: ActiveGame): Promise<void> {
    // A deleted or already closed row only needs local cleanup. If the write
    // fails, keep the pause in place and retry on the next sweep.
    try {
      await prisma.game.updateMany({
        where: { id: g.id, status: 'active' },
        data: { status: 'abandoned', reason: 'abandoned', endedAt: new Date() },
      });
    } catch (error) {
      console.error('[game] Failed to persist pause expiry', g.id, error);
      return;
    }
    await this.abortUnrated(g, 'Срок паузы истёк. Тренировка завершена без изменения рейтинга.', false);
  }

  setPaused(gameId: number, uid: number, paused: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
    return this.serialize(gameId, async () => {
      const g = this.games.get(gameId);
      if (!g || g.status !== 'active' || g.pendingFinish || g.pacing?.solo?.uid !== uid) {
        return { ok: false, error: 'Пауза доступна только единственному игроку в партии с ботами' };
      }
      if (this.pauseExpired(g)) {
        await this.expirePause(g);
        return { ok: false, error: 'Срок паузы истёк' };
      }
      if (!paused && g.disconnected.has(uid)) return { ok: false, error: 'Сначала вернитесь в партию' };
      const wasPaused = g.pacing.pauseUntil !== undefined;
      if (wasPaused === paused) return { ok: true };

      if (paused) g.pacing.pauseUntil = Date.now() + g.pacing.solo.limitMs;
      else delete g.pacing.pauseUntil;
      g.botEpoch++;
      this.cancelBotTimers(gameId);
      this.io?.to(this.gameRoom(gameId)).emit('game:state', this.toGameState(g));
      if (paused && g.analyticsPublic) this.io?.to('live').emit('live:hide', { gameId });
      if (!paused) this.publishLiveGame(g);
      if (!paused) this.triggerBotTurn(gameId);
      return { ok: true };
    });
  }

  pauseForDisconnect(gameId: number, uid: number): void {
    const g = this.games.get(gameId);
    if (g?.pacing?.solo?.uid === uid && !presence.isOnline(uid)) {
      void this.setPaused(gameId, uid, true);
    }
  }

  cancelBotTimers(gameId: number): void {
    for (const [key, timer] of this.botTimers.entries()) {
      if (key.startsWith(`${gameId}:`)) {
        clearTimeout(timer);
        this.botTimers.delete(key);
      }
    }
  }

  triggerBotTurn(gameId: number): void {
    const g = this.games.get(gameId);
    if (!g || g.status !== 'active') return;
    const state = this.toGameState(g);

    if (g.engine instanceof MultiChess) {
      const turnUid = state.turnUserIds[0];
      const participant = g.participants.find(p => p.uid === turnUid);
      if (!participant?.isBot || !this.botMayMove(g, 0)) return;
      const key = `${gameId}:${g.instance}:0`;
      if (this.botTimers.has(key) || this.botPending.has(key)) return;
      const remaining = g.timeControl.kind === 'clock' && participant.seat !== undefined
        ? state.multi?.clocksMs[participant.seat]
        : undefined;
      const delay = multiBotThinkingDelayMs(remaining, Boolean(g.isDemo));
      const timer = setTimeout(async () => {
        this.botTimers.delete(key);
        this.botPending.add(key);
        try {
          const current = this.games.get(gameId);
          if (current !== g || current.status !== 'active' || !(current.engine instanceof MultiChess)) return;
          if (this.toGameState(current).turnUserIds[0] !== participant.uid) return;
          const fingerprint = this.positionKey(current, 0);
          const move = chooseMultiMove(current.engine.snapshot(), participant.ratingBefore);
          if (move) {
            await this.applyMultiMove(gameId, participant.uid, move, fingerprint);
          }
        } catch (error) {
          console.warn('[AI] Multi bot turn failed:', error);
        } finally {
          this.botPending.delete(key);
          if (this.games.get(gameId) === g) this.triggerBotTurn(gameId);
        }
      }, delay);
      this.botTimers.set(key, timer);
      return;
    }

    for (let b = 0; b < state.fens.length; b++) {
      const board = b as Board;
      const participant = g.participants.find(p => p.uid === state.turnUserIds[b]);
      if (!participant?.isBot || !this.botMayMove(g, board)) continue;
      const key = `${gameId}:${g.instance}:${b}`;
      if (this.botTimers.has(key) || this.botPending.has(key)) continue;
      const clashBoard = state.clash && currentBoards(state.clash)[b];
      const colorIndex = state.turns[b] === 'w' ? 0 : 1;
      const timed = clashBoard ? !!clashBoard.clocks : g.timeControl.kind === 'clock';
      const remaining = timed ? state.clocks[b][colorIndex] : undefined;
      const teamGame = g.engine instanceof TeamGame ? g.engine : null;
      const history = teamGame?.chess.history({ verbose: true }) ?? [];
      const delay = hasPockets(g.mode) ? (g.pacing || (isCrazyhouse(g.mode) && (remaining === undefined || remaining >= 10_000)) ? 700 + Math.floor(Math.random() * 500) : bughouseThinkingDelay(remaining)) : getBotThinkingDelayMs(state.fens[b], history.at(-1), g.ply, Boolean(g.isDemo));
      const timer = setTimeout(async () => {
        this.botTimers.delete(key);
        this.botPending.add(key);
        try {
          const current = this.games.get(gameId);
          if (current !== g || current.status !== 'active' || !this.botMayMove(current, board) || this.toGameState(current).turnUserIds[b] !== participant.uid) return;
          if (current.engine instanceof DuoClash && current.engine.current()[b]?.id !== clashBoard?.id) return;
          const fingerprint = this.positionKey(current, board);
          const clocks = this.toGameState(current).clocks[b];
          const time = timed ? clocks[colorIndex] : undefined;
          if (current.engine instanceof BughouseGame) {
            const move = current.engine instanceof CrazyhouseGame
              ? await chooseCrazyhouseMove(current.engine.snapshot(), participant.ratingBefore, time)
              : await chooseBughouseMove(current.engine.snapshot(), board, participant.ratingBefore, time);
            if (move) await this.applyMove(gameId, participant.uid, {
              boardIndex: board, from: isDrop(move) ? '-' : move.from, to: move.to,
              ...(isDrop(move) ? { dropPiece: move.piece } : { promotion: move.promotion }),
            }, fingerprint);
          } else if (current.engine instanceof TeamGame || current.engine instanceof DuoClash) {
            const fen = current.engine instanceof DuoClash ? current.engine.fen(board) : current.engine.fen();
            const move = await chooseBotMove(fen, { username: participant.username, elo: participant.ratingBefore, level: participant.botLevel ?? undefined }, participant.botJitter);
            if (move) await this.applyMove(gameId, participant.uid, { boardIndex: board, clashBoard: clashBoard?.id, from: move.from, to: move.to, promotion: move.promotion }, fingerprint);
          }
        } catch (error) { console.warn('[AI] Bot turn failed:', error); }
        finally {
          this.botPending.delete(key);
          if (this.games.get(gameId) === g) this.triggerBotTurn(gameId);
        }
      }, delay);
      this.botTimers.set(key, timer);
    }
  }

  attach(io: SocketServer): void {
    this.io = io;
    if (!this.flagInterval) {
      this.flagInterval = setInterval(() => void this.checkFlags(), 500);
    }
  }

  gameRoom(id: number): string {
    return `game:${id}`;
  }

  broadcastNextDemo(prevGameId: number, nextGameId: number): void {
    this.io?.to(this.gameRoom(prevGameId)).emit('game:next', { nextGameId });
  }

  getActive(id: number): ActiveGame | undefined {
    return this.games.get(id);
  }

  // Recently ended tables can stay in memory for 30 minutes. Reload their
  // anonymized rosters from the archive on the next watch request.
  forgetArchivedGames(uid: number): void {
    for (const [id, game] of this.games) {
      if (game.status !== 'active' && game.participants.some(p => p.uid === uid)) this.games.delete(id);
    }
  }

  /** Найти активную партию, где uid — действующий участник (не выбывший в FFA) */
  activeGameOf(uid: number): number | null {
    for (const g of this.games.values()) {
      if (g.status !== 'active') continue;
      const p = g.participants.find((x) => x.uid === uid);
      if (!p) continue;
      if (g.engine instanceof MultiChess && p.seat !== undefined && g.engine.seatStatus(p.seat) !== 'active') {
        continue;
      }
      return g.id;
    }
    return null;
  }

  // ---------------- Создание ----------------

  async createGame(opts: CreateGameOpts): Promise<number> {
    const allInputs = opts.seats ?? [...opts.team1, ...opts.team2];
    if (opts.startLayout === 'shuffled' && (!supportsShuffledStart(opts.mode) || allInputs.some(p => p.isBot) || opts.isDemo)) {
      throw new Error('Случайная расстановка недоступна в этой партии');
    }
    const humans = allInputs.filter(p => !p.isBot).map(p => p.uid);
    if (humans.some(uid => this.startingUsers.has(uid) || this.activeGameOf(uid) !== null)) throw new Error('Участник уже играет другую партию');
    humans.forEach(uid => this.startingUsers.add(uid));
    try {
      const cap = lobbyCapacity(opts.mode);
      let participants: ActiveParticipant[];
      if (isMultiplayer(opts.mode)) {
        const rawSeats = (opts.seats ?? (opts.mode === 'double'
          ? [opts.team1[0], opts.team2[0], opts.team1[1], opts.team2[1]]
          : [...opts.team1, ...opts.team2])).filter(Boolean).slice(0, cap);
        if (rawSeats.length !== cap || new Set(rawSeats.map(p => p.uid)).size !== cap) {
          throw new Error('Неверный состав игроков');
        }
        const loaded = await loadPlayerRatings(rawSeats, opts.mode);
        participants = buildMultiParticipants(opts.mode, loaded);
      } else {
        const team1 = opts.team1.slice(0, cap / 2);
        const team2 = opts.team2.slice(0, cap / 2);
        if (team1.length !== cap / 2 || team2.length !== team1.length || new Set([...team1, ...team2].map(p => p.uid)).size !== cap) {
          throw new Error('Неверный состав игроков');
        }
        participants = buildParticipants(opts.mode, await loadPlayerRatings(team1, opts.mode), await loadPlayerRatings(team2, opts.mode));
      }

      const noClock = opts.timeControl.kind === 'none';
      const baseMs = opts.timeControl.baseMin * 60_000;
      const incMs = opts.timeControl.incSec * 1000;

      const startLayout = opts.startLayout ?? 'standard';
      const shuffledRank = startLayout === 'shuffled' ? randomShuffledRank() : null;
      const kind: RatingKind = shuffledRank ? 'shuffled' : ratingKind(participants, opts.mode);
      let gameId: number;

      if (opts.isDemo && opts.fixedId) {
        gameId = opts.fixedId;
      } else {
        const dbGame = await prisma.game.create({
          data: {
            mode: opts.mode,
            analyticsPublic: opts.analyticsPublic === true && !opts.isDemo,
            ...(shuffledRank ? { startLayout, shuffledRank } : {}),
            ratingKind: kind,
            rulesVersion: hasPockets(opts.mode) ? 2 : null,
            status: 'active',
            baseMin: opts.timeControl.baseMin,
            incSec: opts.timeControl.incSec,
            noClock,
            participants: {
              create: participants.map((p) => ({
                userId: p.uid,
                team: p.team,
                color: p.color,
                boardIndex: p.boardIndex,
                moveSlot: p.moveSlot,
                ratingBefore: p.ratingBefore,
                wasGuest: Boolean(p.isGuest),
                ...(p.seat !== undefined ? { seat: p.seat } : {}),
                ...(p.score !== undefined ? { score: p.score } : {}),
                ...(p.outcome !== undefined ? { outcome: p.outcome } : {}),
              })),
            },
          },
        });
        gameId = dbGame.id;
      }

      const engine = opts.mode === 'duo-clash' ? new DuoClash(participants, opts.timeControl, Date.now())
        : isMultiplayer(opts.mode)
        ? MultiChess.create(opts.mode, shuffledRank ?? undefined)
        : opts.mode === 'bughouse'
          ? new BughouseGame()
          : isCrazyhouse(opts.mode)
            ? new CrazyhouseGame(opts.mode === 'crazyhouse-team')
            : new TeamGame(shuffledRank ? shuffledStartFen(shuffledRank) : undefined);
      const clockCount = opts.mode === 'bughouse' ? 2 : 1;
      const clocks = Array.from({ length: clockCount }, () => initClock(baseMs, incMs));
      const multiClock = isMultiplayer(opts.mode)
        ? initMultiClock(cap, baseMs, incMs, noClock ? MULTI_TURN_LIMIT_MS : undefined)
        : undefined;

      const assist = teamAssistEnabled(opts.mode, opts.assist);
      const hasPair = supportsTeamAssist(opts.mode) && opts.mode !== 'duo-clash' && hasAssistPair(participants);
      const game: ActiveGame = {
        assist,
        assistUsage: hasPair ? (assist ? 'enabled' : 'off') : undefined,
        boardPlies: opts.mode === 'bughouse' ? [0, 0] : undefined,
        ratingKind: kind,
        startLayout,
        shuffledRank,
        instance: ++this.instanceSeq,
        botEpoch: 0,
        id: gameId,
        mode: opts.mode,
        rulesVersion: hasPockets(opts.mode) ? 2 : null,
        timeControl: opts.timeControl,
        participants,
        engine,
        clocks,
        multiClock,
        ply: 0,
        startedAt: Date.now(),
        status: 'active',
        result: '*',
        reason: null,
        disconnected: new Set(),
        chatIdSeq: 1,
        chat: [],
        isDemo: Boolean(opts.isDemo),
        analyticsPublic: opts.analyticsPublic === true && !opts.isDemo,
        boardsStarted: [false, false],
      };
      if (opts.mode === 'bughouse' && noClock && !opts.isDemo && participants.some(p => !p.isBot)) {
        const board = ([0, 1] as Board[]).find(b => participants.filter(p => p.boardIndex === b).every(p => p.isBot));
        if (board !== undefined) {
          game.pacing = { board, credits: 0 };
          const players = participants.filter(p => !p.isBot);
          if (players.length === 1) {
            const [player] = players;
            game.pacing.solo = { uid: player.uid, limitMs: player.isGuest ? GUEST_PAUSE_MS : ACCOUNT_PAUSE_MS };
          }
        }
      }
      this.cancelBotTimers(game.id);
      this.games.set(game.id, game);
      this.publishLiveGame(game);
      this.triggerBotTurn(game.id);
      return game.id;
    } finally { humans.forEach(uid => this.startingUsers.delete(uid)); }
  }

  // ---------------- Ходы ----------------

  applyMultiMove(
    gameId: number,
    uid: number,
    data: { from: string; to: string; promotion?: PieceType },
    expectedPosition?: string,
    country?: string,
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    return this.serialize(gameId, () => this.applyMultiMoveNow(gameId, uid, data, expectedPosition, country));
  }

  private async applyMultiMoveNow(
    gameId: number,
    uid: number,
    data: { from: string; to: string; promotion?: PieceType },
    expectedPosition?: string,
    country?: string,
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    const g = this.games.get(gameId);
    if (!g || g.status !== 'active' || g.pendingFinish) return { ok: false, error: 'Партия завершена или сохраняется' };
    if (!(g.engine instanceof MultiChess)) return { ok: false, error: 'Неверный режим партии' };
    const p = g.participants.find((x) => x.uid === uid);
    if (!p || p.seat === undefined) return { ok: false, error: 'Вы не участник' };
    if (!data || typeof data.from !== 'string' || typeof data.to !== 'string') {
      return { ok: false, error: 'Некорректный ход' };
    }
    if (expectedPosition !== undefined && this.positionKey(g, 0) !== expectedPosition) {
      return { ok: false, error: 'Позиция изменилась' };
    }

    const now = Date.now();
    if (g.multiClock && g.multiClock.active !== null) {
      const snap = multiClockSnapshot(g.multiClock, now);
      const activeSeat = g.multiClock.active;
      if (snap.remainingMs[activeSeat] <= 0) {
        await this.handleMultiFlag(g, activeSeat, now);
        return { ok: false, error: 'Время вышло' };
      }
    }

    const mc = g.engine;
    if (mc.turn() !== p.seat) return { ok: false, error: 'Сейчас не ваш ход' };
    if (mc.seatStatus(p.seat) !== 'active') return { ok: false, error: 'Вы уже выбыли из партии' };

    const before = mc.snapshot();
    const prevMultiClock = g.multiClock
      ? { ...g.multiClock, remainingMs: [...g.multiClock.remainingMs] }
      : undefined;
    const prevPly = g.ply;

    let outcome;
    try {
      outcome = mc.move(p.seat, data.from, data.to, data.promotion);
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Недопустимый ход' };
    }

    let clocksAfterJson: string | null = null;
    if (g.multiClock) {
      const nextSeat = outcome.over ? null : mc.turn();
      const r = multiClockOnMove(g.multiClock, p.seat, nextSeat, now);
      if (r.flagged) {
        g.engine = MultiChess.fromSnapshot(before);
        await this.handleMultiFlag(g, p.seat, now);
        return { ok: false, error: 'Время вышло' };
      }
      g.multiClock = r.clock;
      const snap = multiClockSnapshot(g.multiClock, now);
      clocksAfterJson = JSON.stringify(snap.remainingMs);
    }

    const serializedFen = mc.serialize();
    g.ply += 1;
    try {
      if (!g.isDemo) {
        await prisma.gameMove.create({
          data: {
            gameId: g.id,
            boardIndex: 0,
            ply: g.ply,
            userId: uid,
            from: data.from,
            to: data.to,
            promotion: outcome.promoted ? data.promotion ?? 'q' : null,
            dropPiece: null,
            fenAfter: serializedFen,
            clocksAfter: clocksAfterJson,
          },
        });
      }
    } catch (error) {
      g.engine = MultiChess.fromSnapshot(before);
      g.multiClock = prevMultiClock;
      g.ply = prevPly;
      console.error('[game] Could not save multi move:', error);
      return { ok: false, error: 'Не удалось сохранить ход. Попробуйте ещё раз' };
    }

    captureGeographyStart(g, uid, p.isBot, country, now);
    g.boardsStarted[0] = true;
    this.advanceDrawings(g);
    this.syncMultiParticipants(g);

    if (outcome.over) {
      await this.finish(g, g.mode === 'double' ? mc.teamResult() : 'ffa', (outcome.endReason ?? 'last-standing') as EndReason, 0);
    }

    this.io?.to(this.gameRoom(g.id)).emit('game:state', this.toGameState(g));
    if (isLiveGame(g)) this.io?.to('live').emit('live:update', this.liveInfo(g));
    if (g.status === 'active' && !g.pendingFinish) {
      this.triggerBotTurn(g.id);
    }
    return { ok: true };
  }

  private syncMultiParticipants(g: ActiveGame): void {
    if (!(g.engine instanceof MultiChess)) return;
    const mc = g.engine;
    const places = mc.placements();
    for (const p of g.participants) {
      if (p.seat !== undefined) {
        p.score = g.mode === 'double' ? undefined : mc.scoreOf(p.seat);
        const next = mc.seatStatus(p.seat);
        const changedEligibility = (p.outcome === 'active' || p.outcome === undefined) !== (next === 'active');
        p.outcome = next;
        if (!p.isBot && g.status === 'active' && changedEligibility) presence.tableChanged(p.uid);
        p.place = g.mode === 'double' ? undefined : places[p.seat];
      }
    }
  }

  private async handleMultiFlag(g: ActiveGame, flaggedSeat: number, now: number): Promise<void> {
    if (!(g.engine instanceof MultiChess) || g.status !== 'active') return;
    const mc = g.engine;
    const outcome = mc.eliminate(flaggedSeat, 'timeout');
    if (g.multiClock) {
      g.multiClock.remainingMs[flaggedSeat] = 0;
      g.multiClock = multiClockSwitchSeat(g.multiClock, outcome.over ? null : mc.turn(), now);
    }
    this.syncMultiParticipants(g);
    const flaggedPlayer = g.participants.find(p => p.seat === flaggedSeat);
    if (flaggedPlayer) {
      this.systemMessage(g, `У игрока ${flaggedPlayer.username} вышло время`);
    }
    if (outcome.over) {
      await this.finish(g, g.mode === 'double' ? mc.teamResult() : 'ffa', (outcome.endReason ?? 'timeout') as EndReason, 0);
    } else {
      this.io?.to(this.gameRoom(g.id)).emit('game:state', this.toGameState(g));
      if (isLiveGame(g)) this.io?.to('live').emit('live:update', this.liveInfo(g));
      this.triggerBotTurn(g.id);
    }
  }

  applyMove(
    gameId: number, uid: number,
    data: { boardIndex: 0 | 1; clashBoard?: number; from: string; to: string; promotion?: PieceType; dropPiece?: DropPieceType; premove?: boolean },
    expectedPosition?: string,
    country?: string,
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    return this.serialize(gameId, () => this.applyMoveNow(gameId, uid, data, expectedPosition, country));
  }

  private async applyMoveNow(
    gameId: number, uid: number,
    data: { boardIndex: 0 | 1; clashBoard?: number; from: string; to: string; promotion?: PieceType; dropPiece?: DropPieceType; premove?: boolean },
    expectedPosition?: string,
    country?: string,
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    const g = this.games.get(gameId);
    if (!g || g.status !== 'active' || g.pendingFinish) return { ok: false, error: 'Партия завершена или сохраняется' };
    if (g.engine instanceof MultiChess) return { ok: false, error: 'Используйте game:multi-move' };
    const p = g.participants.find((x) => x.uid === uid);
    if (!p) return { ok: false, error: 'Вы не участник' };
    if (g.pacing?.pauseUntil !== undefined) return { ok: false, error: 'Партия на паузе' };
    if (p.isBot && !this.botMayMove(g, data?.boardIndex)) return { ok: false, error: 'Ожидание хода на доске людей' };

    if (!data || (data.boardIndex !== 0 && data.boardIndex !== 1) || (g.mode !== 'bughouse' && g.mode !== 'duo-clash' && data.boardIndex !== 0)
      || !/^[a-h][1-8]$/.test(data.to) || (data.dropPiece !== undefined && (!['p','n','b','r','q'].includes(data.dropPiece) || !hasPockets(g.mode) || data.promotion !== undefined))
      || (data.dropPiece === undefined && !/^[a-h][1-8]$/.test(data.from))
      || (data.promotion !== undefined && !['q','r','b','n'].includes(data.promotion))) return { ok: false, error: 'Некорректный ход' };
    if (expectedPosition !== undefined && this.positionKey(g, data.boardIndex) !== expectedPosition) return { ok: false, error: 'Позиция изменилась' };
    const now = Date.now();
    if (g.engine instanceof DuoClash) {
      if (g.engine.checkFlags(now)) {
        await this.publishClash(g);
        // A flag on the other board must not swallow a legal, independent move.
        if (g.engine.result || g.engine.current()[data.boardIndex]?.outcome) return { ok: false, error: 'Время вышло' };
      }
      const table = g.engine.current()[data.boardIndex];
      if (!table || table.id !== data.clashBoard) return { ok: false, error: 'Доска изменилась' };
      try {
        await g.engine.move(uid, table.id, data, now, (fen, clocks) =>
          this.persistMove(g, uid, { ...data, boardIndex: table.id }, fen, clocks, g.ply + 1));
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : 'Недопустимый ход' };
      }
      g.ply++;
      captureGeographyStart(g, uid, p.isBot, country, now);
      await this.publishClash(g);
      return { ok: true };
    }
    // Check both boards before mutating either: a flag ends the whole match.
    if (g.timeControl.kind === 'clock') for (let b = 0; b < g.clocks.length; b++) {
      const clock = g.clocks[b];
      const snap = clockSnapshot(clock, now);
      if (clock.active && (clock.active === 'w' ? snap.whiteMs : snap.blackMs) <= 0) {
        await this.finishByFlag(g, b as Board, clock.active);
        return { ok: false, error: 'Время вышло' };
      }
    }
    const before = g.engine instanceof BughouseGame ? g.engine.snapshot() : null;
    const previousClocks = g.clocks.map(clock => ({ ...clock }));
    const previousPly = g.ply;
    let fen: string;
    let check = false;

    try {
      if (g.engine instanceof BughouseGame) {
        const bg = g.engine as BughouseGame;
        const board = data.boardIndex as Board;
        if (board !== p.boardIndex) return { ok: false, error: 'Это не ваша доска' };
        const moverColor = p.color;
        if (bg.turn(board) !== moverColor) return { ok: false, error: 'Сейчас не ваш ход' };
        if (bg instanceof CrazyhouseGame && bg.currentSlot() !== p.moveSlot) return { ok: false, error: 'Сейчас ход вашего партнёра' };
        const res = bg.apply(
          data.dropPiece
            ? { board, to: data.to, piece: data.dropPiece as DropPieceType }
            : { board, from: data.from, to: data.to, ...(data.promotion ? { promotion: data.promotion } : {}) },
        );
        fen = res.fen;
        check = res.check;
      } else {
        const tg = g.engine as TeamGame;
        if (tg.turn() !== p.color) return { ok: false, error: 'Сейчас не ваш ход' };
        if (tg.currentSlot() !== p.moveSlot) return { ok: false, error: 'Сейчас ход вашего партнёра' };
        const res = tg.applyMove(p.color, p.moveSlot, data.from, data.to, data.promotion);
        fen = res.fen;
        check = res.check;
      }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Недопустимый ход' };
    }

    // Часы
    let clocksAfter: [number, number] | null = null;
    if (g.timeControl.kind === 'clock') {
      const moverColor = g.mode === 'bughouse' ? TEAM_COLORS_BUGHOUSE[p.team as 1 | 2][data.boardIndex as Board] : p.color;
      const r = clockOnMove(g.clocks[data.boardIndex], moverColor, now, Boolean(data.premove));
      g.clocks[data.boardIndex] = r.clock;
      if (r.flagged) {
        // флаг уже упал — завершаем (ход при этом засчитан)
        g.ply += 1;
        await this.persistMove(g, uid, data, fen, null);
        captureGeographyStart(g, uid, p.isBot, country, now);
        await this.finishByFlag(g, data.boardIndex as Board, r.flagged);
        return { ok: true };
      }
      const snap = clockSnapshot(g.clocks[data.boardIndex], now);
      clocksAfter = [snap.whiteMs, snap.blackMs];
    }

    g.ply += 1;
    try { await this.persistMove(g, uid, data, fen, clocksAfter); }
    catch (error) {
      if (before) g.engine = g.engine instanceof CrazyhouseGame ? CrazyhouseGame.fromSnapshot(before) : BughouseGame.fromSnapshot(before);
      else (g.engine as TeamGame).undoLastMove();
      g.clocks = previousClocks;
      g.ply = previousPly;
      console.error('[game] Could not save move:', error);
      return { ok: false, error: 'Не удалось сохранить ход. Попробуйте ещё раз' };
    }

    captureGeographyStart(g, uid, p.isBot, country, now);
    if (g.boardPlies) g.boardPlies[data.boardIndex]++;
    this.advanceDrawings(g);
    g.boardsStarted[data.boardIndex] = true;

    if (g.pacing) {
      if (data.boardIndex === g.pacing.board) g.pacing.credits--;
      else g.pacing.credits = Math.min(2, g.pacing.credits + 1);
    }

    // Рассылка хода
    const moveState = this.toGameState(g);
    this.io?.to(this.gameRoom(g.id)).emit('game:move', {
      gameId: g.id,
      boardIndex: data.boardIndex,
      ply: g.ply,
      userId: uid,
      from: data.dropPiece ? '-' : data.from,
      to: data.to,
      ...(data.promotion ? { promotion: data.promotion } : {}),
      ...(data.dropPiece ? { dropPiece: data.dropPiece } : {}),
      clocksAfter,
      fenAfter: fen,
      turnUserIds: moveState.turnUserIds,
      turnSlots: moveState.turnSlots,
      pockets: moveState.pockets,
      legalDrops: moveState.legalDrops,
    });
    await this.checkEndAfterMove(g, data.boardIndex as Board);
    this.io?.to(this.gameRoom(g.id)).emit('game:state', this.toGameState(g));
    if (isLiveGame(g)) this.io?.to('live').emit('live:update', this.liveInfo(g));
    if (g.status === 'active' && !g.pendingFinish) {
      this.triggerBotTurn(g.id);
    }
    return { ok: true };
  }

  private async persistMove(
    g: ActiveGame,
    uid: number,
    data: { boardIndex: number; from: string; to: string; promotion?: PieceType; dropPiece?: DropPieceType },
    fen: string,
    clocksAfter: [number, number] | null,
    ply = g.ply,
  ): Promise<void> {
    if (g.isDemo) return;
    await prisma.gameMove.create({
      data: {
        gameId: g.id,
        boardIndex: data.boardIndex,
        ply,
        userId: uid,
        from: data.dropPiece ? '-' : data.from,
        to: data.to,
        promotion: data.promotion ?? null,
        dropPiece: data.dropPiece ?? null,
        fenAfter: fen,
        clocksAfter: clocksAfter ? JSON.stringify(clocksAfter) : null,
      },
    });
  }

  /** Автоматические условия завершения после хода */
  private async checkEndAfterMove(g: ActiveGame, board: Board): Promise<void> {
    if (g.status !== 'active') return;
    if (g.engine instanceof CrazyhouseGame) {
      const cg = g.engine;
      if (cg.isBughouseCheckmate(0)) await this.finish(g, cg.turn(0) === 'w' ? '0-1' : '1-0', 'checkmate', board);
      else if (cg.isBughouseStalemate(0)) await this.finish(g, '1/2-1/2', 'stalemate', board);
      else if (cg.isThreefoldRepetition()) await this.finish(g, '1/2-1/2', 'repetition', board);
      return;
    }
    if (g.mode === 'bughouse') {
      const bg = g.engine as BughouseGame;
      if (bg.isBughouseCheckmate(board)) {
        const loserColor = bg.turn(board);
        const loserTeam = teamOfBoardColor(board, loserColor);
        await this.finish(g, loserTeam === 1 ? '0-1' : '1-0', 'checkmate', board);
      } else if (bg.isBughouseStalemate(board)) {
        const loserColor = bg.turn(board);
        const loserTeam = teamOfBoardColor(board, loserColor);
        await this.finish(g, loserTeam === 1 ? '0-1' : '1-0', 'stalemate', board);
      }
      return;
    }
    const tg = g.engine as TeamGame;
    if (tg.isCheckmate()) {
      await this.finish(g, tg.turn() === 'w' ? '0-1' : '1-0', 'checkmate', board);
    } else if (tg.isStalemate()) {
      await this.finish(g, '1/2-1/2', 'stalemate', board);
    } else if (tg.isInsufficientMaterial()) {
      await this.finish(g, '1/2-1/2', 'material', board);
    } else if (tg.isThreefoldRepetition()) {
      await this.finish(g, '1/2-1/2', 'repetition', board);
    } else if (tg.isFiftyMoves()) {
      await this.finish(g, '1/2-1/2', 'fifty', board);
    }
  }

  // ---------------- Часы и первый ход ----------------

  private async publishClash(g: ActiveGame): Promise<void> {
    if (!(g.engine instanceof DuoClash)) return;
    if (g.engine.result) {
      const { result, reason, board } = g.engine.result;
      await this.finish(g, result, reason, board);
    } else if (!g.assistUsage && g.engine.hasResultOnBoard()) {
      // Check the opportunity even when the host turned Assist off. Neither
      // simultaneous duels nor the 2×2 decider are opportunities by themselves.
      if (hasAssistPair(g.participants, g.engine.snapshot())) g.assistUsage = g.assist ? 'enabled' : 'off';
    }
    this.advanceDrawings(g);
    this.io?.to(this.gameRoom(g.id)).emit('game:state', this.toGameState(g));
    if (g.status === 'active' && !g.pendingFinish) {
      this.io?.to('live').emit('live:update', this.liveInfo(g));
      this.triggerBotTurn(g.id);
    }
  }

  isFirstMovePending(g: ActiveGame): boolean {
    if (g.status !== 'active') return false;
    if (g.ply === 0) return !(g.engine instanceof DuoClash && g.engine.hasResultOnBoard());
    if (g.mode === 'bughouse') {
      const humanBoards = ([0, 1] as Board[]).filter((b) => g.participants.some((p) => p.boardIndex === b && !p.isBot));
      if (humanBoards.length > 0 && humanBoards.every((b) => !g.boardsStarted[b])) {
        return true;
      }
    }
    return false;
  }

  async checkFlags(): Promise<void> {
    const now = Date.now();
    await Promise.all([...this.games.values()].filter(g => g.status === 'active').map(g => this.serialize(g.id, async () => {
      if (g.pendingFinish) {
        if (g.engine instanceof DuoClash) await this.publishClash(g);
        else await this.finish(g, g.pendingFinish.result, g.pendingFinish.reason, g.pendingFinish.board);
        return;
      }
      if (g.status !== 'active') return;

      if (this.pauseExpired(g)) return this.expirePause(g);

      // 30 секунд на первый ход (если ход не сделан, матч отменяется без изменения рейтинга)
      if (!g.isDemo && this.isFirstMovePending(g)) {
        if (now - g.startedAt >= FIRST_MOVE_TIMEOUT_MS) {
          await this.abortUnrated(g, 'Время на первый ход вышло (30 с). Матч отменён.');
          return;
        }
      }

      if (g.engine instanceof DuoClash) {
        if (g.engine.checkFlags(now)) await this.publishClash(g);
        return;
      }
      if (g.engine instanceof MultiChess && g.multiClock && g.multiClock.active !== null) {
        const snap = multiClockSnapshot(g.multiClock, now);
        if (snap.remainingMs[g.multiClock.active] <= 0) {
          await this.handleMultiFlag(g, g.multiClock.active, now);
        }
        return;
      }

      if (g.timeControl.kind === 'clock') {
        for (let b = 0; b < g.clocks.length; b++) {
          const clock = g.clocks[b];
          if (clock?.active && (clock.active === 'w' ? clock.whiteMs : clock.blackMs) - (now - clock.sinceMs) <= 0) {
            await this.finishByFlag(g, b as Board, clock.active);
            break;
          }
        }
      }
    })));
  }

  private async finishByFlag(g: ActiveGame, board: Board, flaggedColor: SideColor): Promise<void> {
    const flaggedTeam = teamOfBoardColor(board, flaggedColor);
    await this.finish(g, flaggedTeam === 1 ? '0-1' : '1-0', 'timeout', board);
  }

  // ---------------- Завершение / Elo ----------------

  resign(gameId: number, uid: number, clashBoard?: number): Promise<void> {
    return this.serialize(gameId, () => this.resignNow(gameId, uid, clashBoard));
  }

  private async resignNow(gameId: number, uid: number, clashBoard?: number): Promise<void> {
    const g = this.games.get(gameId);
    if (!g || g.status !== 'active' || g.pendingFinish) return;
    const p = g.participants.find((x) => x.uid === uid);
    if (!p || g.pendingFinish) return;
    if (g.engine instanceof DuoClash) {
      const now = Date.now();
      const flag = g.engine.checkFlags(now);
      if (g.engine.resign(uid, clashBoard, now) || flag) await this.publishClash(g);
      return;
    }
    if (this.pauseExpired(g)) return this.expirePause(g);
    if (g.engine instanceof MultiChess) {
      if (p.seat === undefined || g.engine.seatStatus(p.seat) !== 'active') return;
      const now = Date.now();
      const outcome = g.engine.eliminate(p.seat, 'resigned');
      if (g.multiClock) {
        g.multiClock = multiClockSwitchSeat(g.multiClock, outcome.over ? null : g.engine.turn(), now);
      }
      this.syncMultiParticipants(g);
      this.systemMessage(g, g.mode === 'double' ? `${p.username} сдался. Команда проиграла` : `${p.username} сдался и выбыл из партии`);
      if (outcome.over) {
        await this.finish(g, g.mode === 'double' ? g.engine.teamResult() : 'ffa', (outcome.endReason ?? 'resign') as EndReason, 0, 'resign');
      } else {
        const remainingHumans = g.participants.filter(
          (hp) => !hp.isBot && hp.seat !== undefined && g.engine instanceof MultiChess && g.engine.seatStatus(hp.seat) === 'active' && !g.disconnected.has(hp.uid),
        );
        if (remainingHumans.length === 0) {
          await this.finish(g, 'ffa', 'resign', 0);
          return;
        }
        this.io?.to(this.gameRoom(g.id)).emit('game:state', this.toGameState(g));
        if (isLiveGame(g)) this.io?.to('live').emit('live:update', this.liveInfo(g));
        this.triggerBotTurn(g.id);
      }
      return;
    }
    await this.finish(g, p.team === 1 ? '0-1' : '1-0', 'resign', p.boardIndex);
  }

  private async finish(g: ActiveGame, result: GameResult, reason: EndReason, board?: number, trigger?: 'resign'): Promise<void> {
    if (g.status !== 'active') return;
    if (!g.pendingFinish) {
      g.pendingFinish = { result, reason, board, trigger };
      this.cancelBotTimers(g.id);
      g.clocks = g.clocks.map(c => ({ ...c, ...clockSnapshot(c, Date.now()), active: null }));
      if (g.multiClock) {
        g.multiClock = multiClockSwitchSeat(g.multiClock, null, Date.now());
      }
      if (g.engine instanceof MultiChess) {
        this.syncMultiParticipants(g);
      }
    }
    const pending = g.pendingFinish;
    result = pending.result; reason = pending.reason;
    if (!g.isDemo) {
      try {
        const clash = g.engine instanceof DuoClash ? g.engine.snapshot() : undefined;
        const settlement = await saveGameResult(g, result, reason, pending.board, pending.trigger, clash);
        if (!settlement) {
          g.pendingFinish = undefined;
          return this.abortUnrated(g, undefined, false);
        }
        g.ratingKind = settlement.ratingKind;
        for (const p of g.participants) {
          const rating = settlement.ratings.find(r => r.uid === p.uid);
          if (rating) {
            p.ratingBefore = rating.before; p.ratingAfter = rating.after;
            p.guestRatingBefore = rating.guestBefore; p.guestRatingAfter = rating.guestAfter;
          }
        }
      } catch (error) {
        console.error('[game] Result persistence failed; will retry:', error);
        return;
      }
    }
    g.status = 'finished'; g.result = result; g.reason = reason; g.endBoardIndex = pending.board;
    g.pendingFinish = undefined;
    if (!isMultiplayer(g.mode) && g.participants.every(p => p.isBot)) {
      botStatsTracker.recordBotGame(g.participants, result, reason, g.ply);
    }

    this.io?.to(this.gameRoom(g.id)).emit('game:end', {
      ratingKind: g.ratingKind, endBoardIndex: g.endBoardIndex,
      status: 'finished',
      gameId: g.id,
      result,
      reason,
      participants: g.participants.map(toParticipantInfo),
    });
    for (const p of g.participants) if (!p.isBot) presence.tableChanged(p.uid);
    if (g.analyticsPublic || g.isDemo) this.io?.to('live').emit('live:end', { gameId: g.id, result });

    // The committed participation remains pending if the process exits or this fails.
    // Never delay game:end, rating settlement or a rematch for the collection.
    if (!g.isDemo) {
      for (const p of g.participants) {
        if (p.isBot) continue;
        // Assign the guest's variant even if they immediately leave or choose a rematch.
        const pending = p.isGuest && !p.claimedDuringMatch ? prepareGuestOffer(p.uid) : collect(p.uid);
        void pending.catch(() => console.warn('[collection] Will retry on next read'));
      }
    }

    setTimeout(() => { if (this.games.get(g.id) === g) this.games.delete(g.id); }, g.isDemo ? 10_000 : 30 * 60_000);
  }

  // ---------------- Отключения ----------------

  onPlayerDisconnect(gameId: number, uid: number): void {
    const g = this.games.get(gameId);
    if (!g || g.status !== 'active') return;
    if (!g.participants.some((p) => p.uid === uid)) return;
    if (presence.isOnline(uid)) return; // осталась другая вкладка
    g.disconnected.add(uid);
    this.pauseForDisconnect(gameId, uid);
    this.broadcastDisconnected(g);
    if (!g.isDemo && this.isFirstMovePending(g)) {
      void this.serialize(g.id, () => this.abortUnrated(g, `${this.usernameOf(g, uid)} отключился до первого хода. Матч отменён.`));
      return;
    }
    if (!g.pacing && g.participants.filter(p => !p.isBot).every(p => g.disconnected.has(p.uid))) {
      void this.serialize(g.id, () => this.abandon(g));
    }
  }

  onPlayerLeave(gameId: number, uid: number): void {
    const g = this.games.get(gameId);
    if (!g || g.status !== 'active') return;
    const p = g.participants.find((x) => x.uid === uid);
    if (!p || p.isBot) return;
    if (!g.isDemo && this.isFirstMovePending(g)) {
      void this.serialize(g.id, () => this.abortUnrated(g, `${p.username} покинул партию до первого хода. Матч отменён.`));
    }
  }

  onPlayerReconnect(gameId: number, uid: number): void {
    const g = this.games.get(gameId);
    if (!g) return;
    if (g.disconnected.delete(uid)) {
      this.broadcastDisconnected(g);
      this.systemMessage(g, `${this.usernameOf(g, uid)} вернулся в партию`);
    }
  }

  private broadcastDisconnected(g: ActiveGame): void {
    this.io?.to(this.gameRoom(g.id)).emit('game:players-left', {
      gameId: g.id,
      left: g.participants
        .filter((p) => g.disconnected.has(p.uid))
        .map((p) => ({ userId: p.uid, username: p.username, reconnected: false, leftCount: g.disconnected.size })),
    });
  }

  private systemMessage(g: ActiveGame, text: string): void {
    const msg: ChatMessage & { gameId: number } = {
      id: this.chatGlobalSeq++,
      userId: 0,
      username: 'system',
      text,
      at: Date.now(),
      system: true,
      gameId: g.id,
    };
    g.chat.push(msg);
    if (g.chat.length > 50) g.chat.shift();
    this.io?.to(this.gameRoom(g.id)).emit('game:chat', msg);
  }

  private usernameOf(g: ActiveGame, uid: number): string {
    return g.participants.find((p) => p.uid === uid)?.username ?? 'игрок';
  }

  private async abandon(g: ActiveGame): Promise<void> {
    if (g.pendingFinish) return;
    if (g.status !== 'active') return;
    this.cancelBotTimers(g.id);
    g.status = 'abandoned';
    g.reason = 'abandoned';
    if (!g.isDemo) {
      await prisma.game.update({
        where: { id: g.id },
        data: {
          status: 'abandoned', reason: 'abandoned', endedAt: new Date(),
          ...(g.engine instanceof DuoClash ? { clash: JSON.parse(JSON.stringify(g.engine.snapshot())) } : {}),
        },
      });
    }
    this.io?.to(this.gameRoom(g.id)).emit('game:end', {
      ratingKind: g.ratingKind, endBoardIndex: g.endBoardIndex,
      status: 'abandoned',
      gameId: g.id,
      result: '*',
      reason: 'abandoned',
      participants: g.participants.map(toParticipantInfo),
    });
    for (const p of g.participants) if (!p.isBot) presence.tableChanged(p.uid);
    if (g.analyticsPublic || g.isDemo) this.io?.to('live').emit('live:end', { gameId: g.id, result: '*' });
    setTimeout(() => { if (this.games.get(g.id) === g) this.games.delete(g.id); }, g.isDemo ? 10_000 : 60_000);
  }

  async abortUnrated(g: ActiveGame, message?: string, persist = true): Promise<void> {
    if (g.pendingFinish) return;
    if (g.status !== 'active') return;
    this.cancelBotTimers(g.id);
    g.status = 'abandoned';
    g.reason = 'abandoned';
    if (persist && !g.isDemo) {
      await prisma.game.update({
        where: { id: g.id },
        data: {
          status: 'abandoned', reason: 'abandoned', endedAt: new Date(),
          ...(g.engine instanceof DuoClash ? { clash: JSON.parse(JSON.stringify(g.engine.snapshot())) } : {}),
        },
      });
    }
    if (message) {
      this.systemMessage(g, message);
    }
    this.io?.to(this.gameRoom(g.id)).emit('game:end', {
      ratingKind: g.ratingKind, endBoardIndex: g.endBoardIndex,
      status: 'abandoned',
      gameId: g.id,
      result: '*',
      reason: 'abandoned',
      participants: g.participants.map(toParticipantInfo),
    });
    for (const p of g.participants) if (!p.isBot) presence.tableChanged(p.uid);
    if (g.analyticsPublic || g.isDemo) this.io?.to('live').emit('live:end', { gameId: g.id, result: '*' });
    setTimeout(() => { if (this.games.get(g.id) === g) this.games.delete(g.id); }, g.isDemo ? 10_000 : 30_000);
  }

  async cleanupOnBoot(): Promise<void> {
    await prisma.game.updateMany({
      where: { status: 'active' },
      data: { status: 'abandoned', reason: 'abandoned', endedAt: new Date() },
    });
  }

  // ---------------- Чат ----------------

  // Live clients fade on the move event. Advance the private reconnect snapshot
  // locally too, without emitting a new suggestion or accepting stale packets.
  private advanceDrawings(g: ActiveGame) {
    if (!g.drawings?.size) return;
    const boards = g.engine instanceof DuoClash ? currentBoards(g.engine.snapshot()) : undefined;
    for (const [key, data] of g.drawings) {
      const ply = boards
        ? boards.find(board => board.id === data.board && !board.outcome)?.moves.length
        : g.boardPlies?.[data.board] ?? g.ply;
      if (ply === undefined) {
        g.drawings.delete(key);
        continue;
      }
      const next = { ...data, ply, arrows: advanceAssistArrows(data.arrows, ply - data.ply) };
      if (next.arrows.length && this.assistPartner(g, data.fromId, next)) g.drawings.set(key, next);
      else g.drawings.delete(key);
    }
  }

  private assistPartner(g: ActiveGame, uid: number, data: AssistUpdate) {
    if (!g.assist || g.pendingFinish || g.status !== 'active') return;
    const player = g.participants.find(p => p.uid === uid);
    if (!player || player.isBot) return;
    const partner = g.participants.find(p => p.team === player.team && p.uid !== uid);
    if (!partner) return;
    if (g.mode === 'double' && data.board === 0 && data.ply === g.ply) return partner;
    if (!data.arrows.every(a => /^[a-h][1-8]$/.test(a.from) && /^[a-h][1-8]$/.test(a.to))) return;
    if (g.mode === 'team' || g.mode === 'crazyhouse-team') {
      if (data.board === 0 && data.ply === g.ply) return partner;
    } else if (g.mode === 'bughouse') {
      if ((data.board === 0 || data.board === 1) && g.boardPlies?.[data.board] === data.ply) return partner;
    } else if (g.engine instanceof DuoClash) {
      const board = clashAssistBoard(g.engine.snapshot(), uid, partner.uid);
      if (board && board.id === data.board && board.moves.length === data.ply) return partner;
    }
  }

  assist(uid: number, data: AssistUpdate) {
    const g = this.games.get(data.gameId);
    if (!g) return;
    const partner = this.assistPartner(g, uid, data);
    if (!partner) return;
    if (!partner.isBot && data.arrows.length) g.assistUsage = 'used';
    g.drawings ??= new Map();
    g.drawings.set(`${uid}:${data.board}`, { ...data, fromId: uid });
    for (const id of [partner.uid, uid]) {
      presence.emitToUser(id, 'game:assist', { ...data, fromId: uid });
    }
  }

  // Drawings are transient and never enter a public state or the archive.
  assistState(gameId: number, uid: number) {
    const g = this.games.get(gameId);
    if (!g?.drawings) return [];
    return [...g.drawings.values()].flatMap(data => {
      const { fromId } = data;
      const partner = this.assistPartner(g, fromId, data);
      return partner && (partner.uid === uid || fromId === uid) ? [{ ...data, fromId }] : [];
    });
  }

  chat(gameId: number, uid: number, text: string, senderUsername?: string, isAdmin = false): void {
    const g = this.games.get(gameId);
    if (!g) return;
    const p = g.participants.find((x) => x.uid === uid);
    const username = p ? p.username : senderUsername;
    if (!username) return;
    const clean = text.trim().slice(0, 300);
    if (!clean) return;
    const msg: ChatMessage & { gameId: number } = {
      id: this.chatGlobalSeq++,
      ...(!p ? { spectator: true, adminSpectator: isAdmin } : {}),
      userId: uid,
      username,
      text: clean,
      at: Date.now(),
      gameId,
    };
    g.chat.push(msg);
    if (g.chat.length > 50) g.chat.shift();
    this.io?.to(this.gameRoom(gameId)).emit('game:chat', msg);
  }

  // ---------------- Live ----------------

  hasLivePlayerGame(): boolean {
    for (const game of this.games.values()) {
      if (!game.isDemo && isLiveGame(game)) return true;
    }
    return false;
  }

  private publishLiveGame(game: ActiveGame): void {
    if (!isLiveGame(game)) return;
    if (game.isDemo) {
      // A player game may have started while createGame awaited the rosters.
      if (this.hasLivePlayerGame()) {
        void this.abortUnrated(game);
        return;
      }
    } else {
      for (const demo of this.games.values()) {
        // In-memory demos stop synchronously, including their bot timers.
        if (demo.isDemo && demo.status === 'active') void this.abortUnrated(demo);
      }
    }
    this.io?.to('live').emit('live:new', this.liveInfo(game));
  }

  liveInfo(g: ActiveGame): LiveGameInfo {
    const fens = g.engine instanceof DuoClash ? g.engine.current().map(b => b.fen) :
      g.engine instanceof MultiChess
        ? [g.engine.serialize()]
        : g.mode === 'bughouse'
          ? [(g.engine as BughouseGame).fen(0), (g.engine as BughouseGame).fen(1)]
          : [g.engine instanceof BughouseGame ? g.engine.fen(0) : g.engine.fen()];
    return {
      gameId: g.id,
      isDemo: Boolean(g.isDemo),
      mode: g.mode,
      ...(g.startLayout === 'shuffled' ? { startLayout: g.startLayout } : {}),
      players: g.participants.map((p) => ({
        userId: p.uid,
        username: p.username,
        rating: p.ratingBefore,
        team: p.team,
        isBot: Boolean(p.isBot),
      })),
      fens,
      moveNumber: g.ply,
      startedAt: g.startedAt,
    };
  }

  liveSnapshot(): LiveGameInfo[] {
    return [...this.games.values()]
      .filter(isLiveGame)
      .map((g) => this.liveInfo(g));
  }

  // ---------------- Состояние ----------------

  toGameState(g: ActiveGame): GameState {
    const now = Date.now();
    if (g.engine instanceof DuoClash) {
      const clash = g.engine.snapshot(now);
      const boards = currentBoards(clash);
      const running = g.status === 'active' && !g.pendingFinish;
      return {
        gameId: g.id, analyticsPublic: g.analyticsPublic === true, mode: g.mode,
        ratingKind: g.ratingKind, savingResult: Boolean(g.pendingFinish), endBoardIndex: g.endBoardIndex,
        status: g.status, result: g.result, reason: g.reason, timeControl: g.timeControl,
        participants: g.participants.map(toParticipantInfo), moveNumber: g.ply, startedAt: g.startedAt,
        chat: g.chat.slice(-50), clash, assist: !!g.assist && running && clash.stage !== 'team-final', pockets: null,
        fens: boards.map(b => b.fen), turns: boards.map(b => b.turn),
        clocks: boards.map(b => b.clocks ?? [0, 0]), clocksActive: boards.map(b => running ? b.active : null),
        turnUserIds: boards.map(b => running ? b.mover ?? 0 : 0),
      };
    }

    if (g.engine instanceof MultiChess) {
      this.syncMultiParticipants(g);
      const mc = g.engine;
      const snapClock = g.multiClock
        ? multiClockSnapshot(g.multiClock, now)
        : { remainingMs: g.participants.map(() => 0), active: null, running: false };
      const turnSeat = mc.turn();
      const activePlayer =
        g.status === 'active' && !g.pendingFinish
          ? g.participants.find((p) => p.seat === turnSeat)
          : undefined;
      return {
        gameId: g.id,
        analyticsPublic: g.analyticsPublic === true,
        ratingKind: g.ratingKind,
        ...(g.startLayout === 'shuffled' ? { startLayout: g.startLayout, shuffledRank: g.shuffledRank } : {}),
        endBoardIndex: g.endBoardIndex,
        savingResult: Boolean(g.pendingFinish),
        rulesVersion: g.rulesVersion,
        mode: g.mode,
        status: g.status,
        result: g.result,
        reason: g.reason,
        timeControl: g.timeControl,
        participants: g.participants.map(toParticipantInfo),
        fens: [mc.serialize()],
        pockets: null,
        moveNumber: g.ply,
        turns: ['w'],
        turnUserIds: [activePlayer?.uid ?? 0],
        clocks: [[snapClock.remainingMs[0] ?? 0, snapClock.remainingMs[1] ?? 0]],
        clocksActive: [snapClock.active !== null ? 'w' : null],
        startedAt: g.startedAt,
        chat: g.chat.slice(-50),
        ...(g.assist ? { assist: true } : {}),
        multi: {
          snapshot: mc.snapshot(),
          clocksMs: snapClock.remainingMs,
          clockActiveSeat: snapClock.active,
          checkedKingSquares: mc.checkedKings(),
          legalMoves: g.status === 'active' && !g.pendingFinish ? mc.legalMovesRecord(turnSeat) : {},
        },
      };
    }

    const isBug = g.mode === 'bughouse';
    const fens = isBug
      ? [(g.engine as BughouseGame).fen(0), (g.engine as BughouseGame).fen(1)]
      : [g.engine instanceof BughouseGame ? g.engine.fen(0) : g.engine.fen()];
    const turns: ('w' | 'b')[] = isBug
      ? [(g.engine as BughouseGame).turn(0), (g.engine as BughouseGame).turn(1)]
      : [g.engine instanceof BughouseGame ? g.engine.turn(0) : g.engine.turn()];
    const clocks: [number, number][] = g.clocks.map((c) => {
      if (!c) return [0, 0] as [number, number];
      const s = clockSnapshot(c, now);
      return [s.whiteMs, s.blackMs];
    });
    const clocksActive: ('w' | 'b' | null)[] = g.clocks.map((c) => c?.active ?? null);

    // Кто должен ходить на каждой доске
    const turnUserIds: number[] = [];
    if (g.status === 'active' && !g.pendingFinish) {
      if (isBug) {
        for (const b of [0, 1] as Board[]) {
          const color = (g.engine as BughouseGame).turn(b);
          const team = teamOfBoardColor(b, color);
          const who = g.participants.find((p) => p.team === team && p.boardIndex === b);
          turnUserIds.push(who?.uid ?? 0);
        }
      } else {
        const tg = g.engine as TeamGame | CrazyhouseGame;
        const team: Team = turns[0] === 'w' ? 1 : 2;
        const who = g.participants.find((p) => p.team === team && p.moveSlot === tg.currentSlot());
        turnUserIds.push(who?.uid ?? 0);
      }
    } else {
      turnUserIds.push(0);
    }

    // Карманы по участникам в порядке participants
    let pockets: Pocket[] | null = null;
    if (hasPockets(g.mode)) {
      const bg = g.engine as BughouseGame;
      pockets = g.participants.map((p) => bg.pocketOf(p.boardIndex, p.color));
    }

    const turnSlots = !isBug
      ? {
          w: (g.engine as TeamGame | CrazyhouseGame).nextSlotFor('w'),
          b: (g.engine as TeamGame | CrazyhouseGame).nextSlotFor('b'),
        }
      : undefined;

    const moves = g.engine instanceof TeamGame ? (g.engine as TeamGame).chess.history() : undefined;

    return {
      gameId: g.id,
      analyticsPublic: g.analyticsPublic === true,
      ratingKind: g.ratingKind,
      ...(g.startLayout === 'shuffled' ? { startLayout: g.startLayout, shuffledRank: g.shuffledRank } : {}),
      endBoardIndex: g.endBoardIndex,
      savingResult: Boolean(g.pendingFinish),
      rulesVersion: g.rulesVersion,
      ...(g.pacing ? { botPacing: {
        controlledBoard: g.pacing.board,
        waiting: g.pacing.credits === 0,
        paused: g.status === 'active' && g.pacing.pauseUntil !== undefined,
        pauseUntil: g.status === 'active' ? g.pacing.pauseUntil : undefined,
        pauseAllowed: !!g.pacing.solo,
      } } : {}),
      ...(g.engine instanceof BughouseGame ? { legalDrops: isBug ? [g.engine.legalDrops(0), g.engine.legalDrops(1)] : [g.engine.legalDrops(0)] } : {}),
      mode: g.mode,
      status: g.status,
      result: g.result,
      reason: g.reason,
      timeControl: g.timeControl,
      participants: g.participants.map(toParticipantInfo),
      fens,
      ...(g.boardPlies ? { boardPlies: [...g.boardPlies] as [number, number] } : {}),
      ...(g.assist ? { assist: true } : {}),
      pockets,
      moveNumber: g.ply,
      moves,
      turns,
      turnUserIds,
      turnSlots,
      clocks,
      clocksActive,
      startedAt: g.startedAt,
      chat: g.chat.slice(-50),
    };
  }

  /** Данные игроков для реванша */
  async rematchPlayers(
    gameId: number,
  ): Promise<{ uid: number; username: string; rating: number; isGuest?: boolean; isBot?: boolean; botLevel?: number | null; team: number; seat: number }[] | null> {
    const parts = await prisma.gameParticipant.findMany({
      where: { gameId },
      include: { user: { include: { modeRatings: true } }, game: true },
    });
    if (parts.some(p => p.user.isArchived)) return null;
    return parts.map((p) => ({
      uid: p.userId,
      username: p.user.username,
      rating: p.user.isBot ? p.ratingBefore : (p.user.modeRatings.find(r => r.mode === p.game.mode)?.rating ?? 1200),
      isGuest: p.user.isGuest,
      team: p.team,
      seat: p.seat ?? (p.boardIndex * 2 + p.moveSlot),
      isBot: p.user.isBot,
      botLevel: p.user.isBot ? eloToLevel(p.ratingBefore) : p.user.botLevel,
    }));
  }

  broadcastRematch(gameId: number, lobbyId: string): void {
    this.io?.to(this.gameRoom(gameId)).emit('game:rematch', { gameId, lobbyId });
  }
}

// ---------------- Вспомогательные ----------------

function teamOfBoardColor(board: Board, color: SideColor): 1 | 2 {
  // Доска 0: w=team1, b=team2. Доска 1: w=team2, b=team1.
  if (board === 0) return color === 'w' ? 1 : 2;
  return color === 'w' ? 2 : 1;
}

function toParticipantInfo(p: ActiveParticipant): import('shared').GameParticipantInfo {
  return {
    userId: p.uid,
    username: p.username,
    team: p.team,
    color: p.color,
    boardIndex: p.boardIndex,
    moveSlot: p.moveSlot,
    ratingBefore: p.ratingBefore,
    ratingAfter: p.ratingAfter,
    ...(p.guestRatingBefore !== undefined ? { guestRatingBefore: p.guestRatingBefore, guestRatingAfter: p.guestRatingAfter } : {}),
    isGuest: p.isGuest,
    isBot: p.isBot,
    botLevel: p.botLevel,
    ...(p.seat !== undefined ? { seat: p.seat } : {}),
    ...(p.multiColor !== undefined ? { multiColor: p.multiColor } : {}),
    ...(p.score !== undefined ? { score: p.score } : {}),
    ...(p.place !== undefined ? { place: p.place } : {}),
    ...(p.outcome !== undefined ? { outcome: p.outcome } : {}),
  };
}

function buildMultiParticipants(mode: MultiMode, seats: ParticipantSetup[]): ActiveParticipant[] {
  const colors = SEAT_COLORS[mode];
  return seats.map((s, idx) => ({
    uid: s.uid,
    username: s.username,
    team: (mode === 'double' ? idx % 2 + 1 : idx + 1) as Team,
    color: idx % 2 === 0 ? 'w' : 'b',
    boardIndex: 0,
    moveSlot: 0,
    ratingBefore: s.rating,
    ratingAfter: null,
    isGuest: s.isGuest,
    isBot: s.isBot,
    botLevel: s.botLevel,
    botJitter: (Math.random() * 2 - 1) * 0.05,
    seat: idx,
    multiColor: colors[idx],
    ...(mode === 'double' ? {} : { score: 0, place: idx + 1 }),
    outcome: 'active',
  }));
}

function buildParticipants(mode: GameMode, team1: ParticipantSetup[], team2: ParticipantSetup[]): ActiveParticipant[] {
  const mk = (s: ParticipantSetup, team: Team, color: SideColor, boardIndex: 0 | 1, moveSlot: 0 | 1): ActiveParticipant => ({
    uid: s.uid,
    username: s.username,
    team,
    color,
    boardIndex,
    moveSlot,
    ratingBefore: s.rating,
    ratingAfter: null,
    isGuest: s.isGuest,
    isBot: s.isBot,
    botLevel: s.botLevel,
    botJitter: (Math.random() * 2 - 1) * 0.05,
  });
  if (mode === 'bughouse' || mode === 'duo-clash') {
    return [
      mk(team1[0], 1, 'w', 0, 0), // доска 0, белые
      mk(team1[1], 1, 'b', 1, 0), // доска 1, чёрные
      mk(team2[0], 2, 'b', 0, 0), // доска 0, чёрные
      mk(team2[1], 2, 'w', 1, 0), // доска 1, белые
    ];
  }
  if (mode === 'crazyhouse') return [mk(team1[0], 1, 'w', 0, 0), mk(team2[0], 2, 'b', 0, 0)];
  return [
    mk(team1[0], 1, 'w', 0, 0),
    mk(team1[1], 1, 'w', 0, 1),
    mk(team2[0], 2, 'b', 0, 0),
    mk(team2[1], 2, 'b', 0, 1),
  ];
}
