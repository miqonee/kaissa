import { randomBytes, randomUUID } from 'crypto';
import type { Server as SocketServer } from 'socket.io';
import type {
  ChatMessage,
  CreateLobbyPayload,
  GameMode,
  LobbyPlayer,
  LobbySummary,
  ServerToClientEvents,
  TeamMode,
  StartLayout,
  TimeControl,
  TableAdmissionCode,
  MyTableSnapshot,
  RematchProgress,
} from 'shared';
import { supportsTeamAssist, teamAssistEnabled, GAME_MODES, isMultiplayer, isFreeForAll, lobbyCapacity, defaultTimeControl, modeLabel, eloToLevel, supportsShuffledStart } from 'shared';
import { recordGuestRematch } from '../collection/guest.js';
import { loadPlayerRatings } from '../ratings/service.js';
import { isNewcomer, newcomerOpponentRating } from './newcomer.js';
import { presence } from '../socket/presence.js';
import { prisma } from '../prisma.js';
import { env } from '../env.js';
import type { GamesManager } from '../game/manager.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface LobbyMember {
  uid: number;
  username: string;
  rating: number;
  ready: boolean;
  host: boolean;
  joinedAt: number;
  revision?: string;
  isGuest?: boolean;
  isBot?: boolean;
  botLevel?: number | null;
  teamChoice?: 1 | 2 | null;
}

type AdmissionFailure = { ok: false; error: string; code?: TableAdmissionCode; revision?: string };
type Admission = { ok: true; prior?: Lobby } | AdmissionFailure;
export class TableAdmissionError extends Error {
  constructor(readonly admission: AdmissionFailure) { super(admission.error); }
}

export class Lobby {
  id: string;
  code: string;
  name: string;
  mode: GameMode;
  startLayout: StartLayout;
  assist = false;
  timeControl: TimeControl;
  private: boolean;
  // Retain the originating privacy boundary even if rematchOf is cleared later.
  private analyticsOriginPublic: boolean;
  get analyticsPublic(): boolean { return this.private === false && this.analyticsOriginPublic; }
  teamMode: TeamMode = 'auto';
  isAuto = false;
  quickStart = false;
  get isQuick(): boolean { return this.isAuto || this.quickStart; }
  autoCountdown: number | null = null;
  isPaused = false;
  countdownTimer: NodeJS.Timeout | null = null;
  pausedBy: Set<number> = new Set();
  members: Map<number, LobbyMember> = new Map();
  chatIdSeq = 1;
  createdAt = Date.now();
  staleWarned = false;
  started = false;
  launching = false;
  gameId: number | null = null;
  rematchAudience: ReadonlySet<number> | null = null;
  rematchOf: number | null = null;
  rematchTeams: [number[], number[]] | null = null;

  constructor(
    data: CreateLobbyPayload & { id: string; code: string },
    host: LobbyMember,
    rematchOf?: number | null,
    rematchPublic = false,
  ) {
    this.id = data.id;
    this.code = data.code;
    this.name = data.name;
    this.mode = data.mode;
    this.assist = teamAssistEnabled(data.mode, data.assist);
    this.startLayout = data.startLayout ?? 'standard';
    this.timeControl = false && isMultiplayer(data.mode) && data.timeControl.kind === 'none'
      ? defaultTimeControl(data.mode)
      : data.timeControl;
    this.private = data.private;
    this.analyticsOriginPublic = data.private === false && (rematchOf == null || rematchPublic === true);
    this.teamMode = data.teamMode || 'auto';
    this.rematchOf = rematchOf ?? null;
    this.members.set(host.uid, { ...host, ...(host.isBot ? {} : { revision: randomUUID() }) });
  }

  clearCountdown(): void {
    if (this.countdownTimer) {
      clearInterval(this.countdownTimer);
      this.countdownTimer = null;
    }
    this.autoCountdown = null;
    this.isPaused = false;
    this.pausedBy.clear();
  }

  summary(): LobbySummary {
    const players: LobbyPlayer[] = [...this.members.values()].map((m) => ({
      userId: m.uid,
      username: m.username,
      rating: m.rating,
      ready: m.ready,
      online: m.isBot ? true : presence.isOnline(m.uid),
      host: m.host,
      isGuest: m.isGuest,
      isBot: m.isBot,
      botLevel: m.botLevel,
      teamChoice: m.teamChoice,
    }));
    return {
      id: this.id,
      analyticsPublic: this.analyticsPublic,
      name: this.name,
      mode: this.mode,
      ...(supportsTeamAssist(this.mode) ? { assist: this.assist } : {}),
      ...(this.startLayout === 'shuffled' ? { startLayout: this.startLayout } : {}),
      timeControl: this.timeControl,
      players,
      code: this.code,
      started: this.started,
      isAuto: this.isAuto,
      isQuick: this.isQuick,
      rematchOf: this.rematchOf,
      teamMode: this.teamMode,
      autoCountdown: this.autoCountdown,
      pausedBy: [...this.pausedBy],
    };
  }
}

function genCode(): string {
  let s = '';
  const bytes = randomBytes(6);
  for (let i = 0; i < 6; i++) s += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return s;
}

export class LobbiesManager {
  private lobbies = new Map<string, Lobby>();
  private idSeq = 1;
  private io: SocketServer<never, ServerToClientEvents> | null = null;
  private games: GamesManager | null = null;
  private cleanupInterval: NodeJS.Timeout | null = null;
  private startedRematches = new Map<number, { gameId: number; members: Set<number>; expires: number }>();

  reservation(uid: number): { lobby: Lobby; member: LobbyMember } | undefined {
    for (const lobby of this.lobbies.values()) {
      if (lobby.gameId !== null) continue;
      const member = lobby.members.get(uid);
      if (member && !member.isBot) return { lobby, member };
    }
  }

  myTable(uid: number, detail: boolean): MyTableSnapshot {
    const gameId = this.games?.activeGameOf(uid);
    if (gameId != null) return { state: { phase: 'playing' }, ...(detail ? { gameId } : {}) };
    const found = this.reservation(uid);
    const revision = found?.member.revision;
    if (!found || !revision) return { state: { phase: 'none' } };
    const { lobby, member } = found;
    const canReady = !lobby.isQuick && !lobby.started;
    const base: MyTableSnapshot = { state: { phase: lobby.started ? 'starting' : 'waiting', revision }, ...(canReady ? { canReady: true, ownReady: member.ready } : {}) };
    if (!detail) return base;
    const { id, name, mode, players, rematchOf, isQuick } = lobby.summary();
    return { ...base, lobby: { id, name, mode, players, rematchOf, isQuick } };
  }

  private admission(uid: number, target: Lobby | undefined, replace?: string): Admission {
    if (this.games?.activeGameOf(uid) != null) return { ok: false, code: 'playing', error: 'У вас уже идёт партия' };
    const prior = this.reservation(uid);
    if (target && prior?.lobby === target) return { ok: true };
    if (prior?.lobby.started) return { ok: false, code: 'starting', error: 'Партия уже начинается' };
    if (replace && replace !== prior?.member.revision) return { ok: false, code: 'stale', error: 'Ваш стол изменился. Попробуйте ещё раз' };
    if (prior && !replace) return { ok: false, code: 'waiting', error: 'Вы уже за другим столом', revision: prior.member.revision };
    return { ok: true, prior: prior?.lobby };
  }

  leaveMyTable(uid: number, revision: string): boolean {
    const prior = this.reservation(uid);
    if (!prior || prior.member.revision !== revision || prior.lobby.launching || prior.lobby.gameId !== null || this.games?.activeGameOf(uid) != null) return false;
    this.leave(prior.lobby.id, uid);
    return true;
  }

  readyMyTable(uid: number, revision: string, ready: boolean): boolean {
    const prior = this.reservation(uid);
    if (!prior || prior.member.revision !== revision || prior.lobby.started || prior.lobby.isQuick) return false;
    this.setReady(prior.lobby.id, uid, ready);
    return true;
  }

  mayJoinRematch(lobby: Lobby, uid: number): boolean {
    return !lobby.rematchAudience || lobby.rematchAudience.has(uid);
  }

  private mayJoin(lobby: Lobby, uid: number, privateCode?: string): boolean {
    if (lobby.rematchAudience) return this.mayJoinRematch(lobby, uid);
    return !lobby.private || lobby.members.has(uid) || (typeof privateCode === 'string' && privateCode === lobby.code);
  }

  rematchProgress(gameId: number, uid: number, total: number, bots: number): RematchProgress {
    const started = this.startedRematches.get(gameId);
    if (started && started.expires > Date.now()) {
      const selfJoined = started.members.has(uid);
      return { phase: 'started', joined: started.members.size, total, bots, selfJoined,
        ...(selfJoined && this.games?.activeGameOf(uid) === started.gameId ? { gameId: started.gameId } : {}) };
    }
    const lobby = [...this.lobbies.values()].find(l => l.rematchOf === gameId);
    if (!lobby) return { phase: 'none', joined: 0, total, bots, selfJoined: false };
    return { phase: lobby.started ? 'starting' : 'waiting',
      joined: [...lobby.members.values()].filter(m => !m.isBot).length, total, bots, selfJoined: lobby.members.has(uid) };
  }

  private notify(lobby: Lobby): void {
    for (const member of lobby.members.values()) if (!member.isBot) presence.tableChanged(member.uid);
    if (lobby.rematchAudience && lobby.rematchOf !== null) {
      for (const uid of lobby.rematchAudience) presence.emitToDetails(uid, 'rematch:changed', lobby.rematchOf);
    }
  }

  private detachMember(lobby: Lobby, uid: number): void {
    const view = 'lobby-view:' + lobby.id + ':' + uid;
    this.io?.in(view).socketsLeave([this.room(lobby.id), view]);
    presence.tableChanged(uid);
  }

  attach(io: SocketServer<never, ServerToClientEvents>, games: GamesManager): void {
    this.io = io;
    this.games = games;
    void this.ensureAutoLobby();
    this.startCleanupTimer();
  }

  startCleanupTimer(intervalMs = 30_000): void {
    if (this.cleanupInterval) clearInterval(this.cleanupInterval);
    this.cleanupInterval = setInterval(() => {
      this.cleanupStaleLobbies();
    }, intervalMs);
    if (this.cleanupInterval && typeof this.cleanupInterval.unref === 'function') {
      this.cleanupInterval.unref();
    }
  }

  stopCleanupTimer(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
  }

  closeLobby(lobbyId: string, reason: string): boolean {
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby || lobby.launching) return false;

    lobby.clearCountdown();
    this.io?.to(this.room(lobbyId)).emit('lobby:closed', reason, lobbyId);
    this.io?.in(this.room(lobbyId)).socketsLeave(this.room(lobbyId));
    this.lobbies.delete(lobbyId);
    for (const member of lobby.members.values()) this.detachMember(lobby, member.uid);
    this.notify(lobby);
    this.broadcastList();

    if (lobby.isAuto) {
      void this.ensureAutoLobby();
    }

    return true;
  }

  cleanupStaleLobbies(now: number = Date.now()): string[] {
    for (const [game, record] of this.startedRematches) if (record.expires <= now) this.startedRematches.delete(game);
    const ttlMs = env.lobbyTtlMinutes * 60 * 1000;
    const warnMs = env.lobbyWarnMinutes * 60 * 1000;
    const warnThresholdMs = Math.max(0, ttlMs - warnMs);
    const dropped: string[] = [];

    for (const [id, lobby] of this.lobbies.entries()) {
      if (lobby.started) continue;

      // Авто-лобби без людей считается дежурным пулом ожидания
      if (lobby.isAuto) {
        const hasHumans = [...lobby.members.values()].some((m) => !m.isBot);
        if (!hasHumans) {
          lobby.createdAt = now;
          lobby.staleWarned = false;
          continue;
        }
      }

      const ageMs = now - lobby.createdAt;

      // 1. Предупреждение за lobbyWarnMinutes минут до закрытия
      if (ageMs >= warnThresholdMs && ageMs < ttlMs && !lobby.staleWarned) {
        lobby.staleWarned = true;
        const minutesLeft = Math.max(1, Math.round((ttlMs - ageMs) / 60_000));
        const warnMsg: ChatMessage = {
          id: lobby.chatIdSeq++,
          userId: 0,
          username: 'Система',
          text: `Внимание: игра не началась. Стол будет автоматически расформирован через ${minutesLeft} мин. из-за неактивности.`,
          at: now,
          system: true,
        };
        this.io?.to(this.room(lobby.id)).emit('lobby:chat', { ...warnMsg, lobbyId: lobby.id });
      }

      // 2. Закрытие по истечении TTL
      if (ageMs >= ttlMs) {
        this.closeLobby(id, `Стол закрыт: игра не началась в течение ${env.lobbyTtlMinutes} минут`);
        dropped.push(id);
      }
    }

    return dropped;
  }

  renamePlayer(uid: number, username: string): void {
    for (const lobby of this.lobbies.values()) {
      const member = lobby.members.get(uid);
      if (member) { member.username = username; member.isGuest = false; this.broadcastState(lobby); }
    }
    this.broadcastList();
  }

  publicList(): Lobby[] {
    return [...this.lobbies.values()].filter((l) => !l.started && !l.private && !l.rematchAudience);
  }

  private autoLobbyJobs = new Map<GameMode, Promise<void>>();
  async ensureAutoLobby(): Promise<void> {
    await Promise.all(GAME_MODES.map(mode => {
      const existing = this.autoLobbyJobs.get(mode);
      if (existing) return existing;
      const job = this.createAutoLobby(mode).finally(() => this.autoLobbyJobs.delete(mode));
      this.autoLobbyJobs.set(mode, job);
      return job;
    }));
  }

  private async createAutoLobby(mode: GameMode): Promise<void> {
    const existing = [...this.lobbies.values()].find((l) => l.isAuto && !l.started && l.mode === mode);
    if (existing) return;

    const botUsers = await prisma.user.findMany({
      where: { isBot: true },
    });
    if (botUsers.length < lobbyCapacity(mode)) return;

    // Перемешиваем и выбираем 4 разных ботов
    const shuffled = botUsers.slice().sort(() => Math.random() - 0.5);
    const chosen = shuffled.slice(0, lobbyCapacity(mode));

    const id = `AUTO_${this.idSeq++}`;
    const code = genCode();
    const host = chosen[0];
    // Ротация силы столов из ботов: Любительский (~950), Клубный (~1200), Разрядный (~1500), Мастерский (~1800)
    const tiers = [950, 1200, 1500, 1800];
    const baseElo = tiers[Math.floor(Math.random() * tiers.length)];

    const lobby = new Lobby(
      {
        id,
        code,
        name: `Быстрый стол · ${modeLabel(mode)}`,
        mode,
        timeControl: defaultTimeControl(mode),
        private: false,
        teamMode: 'auto',
      },
      {
        uid: host.id,
        username: host.username,
        rating: baseElo,
        ready: true,
        host: true,
        joinedAt: Date.now(),
        isBot: true,
        botLevel: eloToLevel(baseElo),
      },
    );
    lobby.isAuto = true;

    for (let i = 1; i < lobbyCapacity(mode); i++) {
      const b = chosen[i];
      const botElo = baseElo + Math.floor(Math.random() * 80 - 40);
      lobby.members.set(b.id, {
        uid: b.id,
        username: b.username,
        rating: botElo,
        ready: true,
        host: false,
        joinedAt: Date.now(),
        isBot: true,
        botLevel: eloToLevel(botElo),
      });
    }

    this.lobbies.set(id, lobby);
    this.broadcastList();
  }

  adaptAutoLobbyRatings(lobby: Lobby): void {
    if (!lobby.isQuick || lobby.started) return;

    const humans = [...lobby.members.values()].filter((m) => !m.isBot);
    const bots = [...lobby.members.values()].filter((m) => m.isBot);
    if (!bots.length) return;

    if (humans.length === 0) {
      // Нет людей — сохраняем выбранную категорию рейтинга стола
      const base = bots[0]?.rating || 1200;
      for (const b of bots) {
        if (!b.rating || Math.abs(b.rating - base) > 250) {
          const jitter = Math.floor(Math.random() * 80 - 40);
          b.rating = base + jitter;
        }
        b.botLevel = eloToLevel(b.rating);
      }
      return;
    }

    if (humans.length === 1) {
      const hElo = humans[0].rating;
      // 3 бота: напарник и 2 соперника со сдвигом на 1 уровень вниз (~80-100 Elo)
      // для комфортной игры человека и естественных зевков/неточностей ботов
      const baseOppElo = Math.max(500, hElo - 90);
      const delta1 = Math.floor(Math.random() * 140 - 70); // partner
      const delta2 = Math.floor(Math.random() * 140 - 70); // opp1
      const rPartner = Math.max(500, Math.min(2550, hElo + delta1));
      const rOpp1 = Math.max(500, Math.min(2550, baseOppElo + delta2));
      const rOpp2 = Math.max(500, Math.min(2550, baseOppElo + Math.floor(Math.random() * 140 - 70)));

      if (bots.length >= 3) {
        bots[0].rating = rPartner;
        bots[0].botLevel = eloToLevel(rPartner);

        bots[1].rating = rOpp1;
        bots[1].botLevel = eloToLevel(rOpp1);

        bots[2].rating = rOpp2;
        bots[2].botLevel = eloToLevel(rOpp2);
      } else {
        for (const b of bots) {
          const spread = Math.floor(Math.random() * 160 - 100);
          b.rating = Math.max(500, Math.min(2550, baseOppElo + spread));
          b.botLevel = eloToLevel(b.rating);
        }
      }
      return;
    }

    if (humans.length === 2) {
      const [hA, hB] = humans.slice().sort((a, b) => b.rating - a.rating);
      // hA (выше) играет в команде с более слабым ботом, hB (ниже) с более сильным
      const jitterA = Math.floor(Math.random() * 60 - 30);
      const jitterB = Math.floor(Math.random() * 60 - 30);
      const rBotA = Math.max(500, Math.min(2550, hA.rating + jitterA));
      const rBotB = Math.max(500, Math.min(2550, hB.rating + jitterB));

      if (bots.length >= 2) {
        bots[0].rating = rBotA;
        bots[0].botLevel = eloToLevel(rBotA);

        bots[1].rating = rBotB;
        bots[1].botLevel = eloToLevel(rBotB);
      }
      return;
    }

    if (humans.length === 3) {
      const sorted = humans.slice().sort((a, b) => b.rating - a.rating);
      const targetBotElo = Math.max(500, Math.min(2550, sorted[1].rating + sorted[2].rating - sorted[0].rating));
      bots[0].rating = targetBotElo;
      bots[0].botLevel = eloToLevel(targetBotElo);
    }
  }

  async refillAutoBots(lobby: Lobby): Promise<void> {
    if (!lobby.isQuick || lobby.started) return;
    const botUsers = await prisma.user.findMany({
      where: { isBot: true },
    });
    if (lobby.started || this.lobbies.get(lobby.id) !== lobby) return;
    const shuffled = botUsers.slice().sort(() => Math.random() - 0.5);
    for (const b of shuffled) {
      if (lobby.members.size >= lobbyCapacity(lobby.mode)) break;
      if (!lobby.members.has(b.id)) {
        lobby.members.set(b.id, {
          uid: b.id,
          username: b.username,
          rating: b.rating,
          ready: true,
          host: lobby.members.size === 0,
          joinedAt: Date.now(),
          isBot: true,
          botLevel: eloToLevel(b.rating),
        });
      }
    }
    // Гарантируем, что у лобби всегда есть хост
    if (![...lobby.members.values()].some((m) => m.host)) {
      const first = lobby.members.values().next().value;
      if (first) first.host = true;
    }
    this.adaptAutoLobbyRatings(lobby);
    this.broadcastState(lobby);
    this.broadcastList();
  }

  async joinWithUser(lobbyId: string, uid: number, privateCode?: string): Promise<{ ok: true } | AdmissionFailure> {
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby) return { ok: false, error: 'Лобби не найдено' };
    if (!this.mayJoin(lobby, uid, privateCode)) return { ok: false, code: 'forbidden', error: 'Стол не найден' };
    const user = await prisma.user.findUnique({ where: { id: uid, isArchived: false }, include: { modeRatings: true } });
    if (!user) return { ok: false, error: 'Пользователь не найден' };
    return this.join(lobby, {
      uid: user.id,
      username: user.username,
      rating: user.modeRatings.find(r => r.mode === lobby.mode)?.rating ?? 1200,
      isGuest: user.isGuest,
      isBot: user.isBot,
      botLevel: user.botLevel,
    }, undefined, privateCode);
  }

  private room(lobbyId: string): string {
    return `lobby:${lobbyId}`;
  }

  broadcastList(): void {
    if (!this.io) return;
    const list = this.publicList().map(l => l.summary());
    this.io.to('lobby-list').emit('lobby:list:update', list);
  }

  broadcastState(lobby: Lobby): void {
    this.io?.to(this.room(lobby.id)).emit('lobby:state', lobby.summary());
    this.notify(lobby);
  }

  create(
    host: { uid: number; username: string; rating: number; isGuest?: boolean },
    payload: CreateLobbyPayload,
    replace?: string,
  ): { lobby: Lobby; code: string } {
    const allowed = this.admission(host.uid, undefined, replace);
    if (!allowed.ok) throw new TableAdmissionError(allowed);
    const id = `L${this.idSeq++}`;
    const code = genCode();
    const lobby = new Lobby(
      { ...payload, id, code },
      { uid: host.uid, username: host.username, rating: host.rating, isGuest: host.isGuest, ready: true, host: true, joinedAt: Date.now() },
    );
    if (allowed.prior) this.leave(allowed.prior.id, host.uid);
    this.lobbies.set(id, lobby);
    this.notify(lobby);
    this.broadcastList();
    return { lobby, code };
  }

  memberIds(): number[] { return [...this.lobbies.values()].flatMap(lobby => [...lobby.members.keys()]); }

  getByCode(code: string): Lobby | undefined {
    const c = code.trim().toUpperCase();
    return [...this.lobbies.values()].find((l) => l.code === c && !l.started);
  }

  getById(id: string): Lobby | undefined {
    return this.lobbies.get(id);
  }

  join(
    lobby: Lobby,
    member: { uid: number; username: string; rating: number; isGuest?: boolean; isBot?: boolean; botLevel?: number | null; host?: boolean },
    replace?: string,
    privateCode?: string,
  ): { ok: true } | AdmissionFailure {
    if (this.lobbies.get(lobby.id) !== lobby || lobby.started) return { ok: false, code: 'starting', error: 'Стол закрыт или игра уже начинается' };
    if (!this.mayJoin(lobby, member.uid, privateCode)) return { ok: false, code: 'forbidden', error: 'Стол не найден' };
    if (lobby.members.has(member.uid)) return { ok: true };
    const allowed: Admission = member.isBot ? { ok: true } : this.admission(member.uid, lobby, replace);
    if (!allowed.ok) return allowed;

    if (lobby.isQuick && !member.isBot) {
      // Человек вытесняет первого бота
      if (lobby.members.size >= lobbyCapacity(lobby.mode)) {
        const botEntry = [...lobby.members.values()].find((m) => m.isBot);
        if (botEntry) {
          lobby.members.delete(botEntry.uid);
          if (botEntry.host) {
            member.host = true;
          }
        } else {
          return { ok: false, error: 'Лобби заполнено' };
        }
      }
    } else {
      if (lobby.members.size >= lobbyCapacity(lobby.mode)) return { ok: false, error: 'Лобби заполнено' };
    }

    if (allowed.prior) this.leave(allowed.prior.id, member.uid);
    const isHost = lobby.members.size === 0 || (!member.isBot && ![...lobby.members.values()].some((m) => !m.isBot && m.host));
    if (isHost) {
      for (const m of lobby.members.values()) m.host = false;
    }

    lobby.members.set(member.uid, {
      uid: member.uid,
      username: member.username,
      rating: member.rating,
      ready: lobby.isQuick ? true : false,
      host: isHost,
      joinedAt: Date.now(),
      ...(member.isBot ? {} : { revision: randomUUID() }),
      isGuest: member.isGuest,
      isBot: member.isBot,
      botLevel: member.botLevel,
    });

    if (lobby.isQuick) {
      this.adaptAutoLobbyRatings(lobby);
      if (!member.isBot) {
        const humans = [...lobby.members.values()].filter((m) => !m.isBot);
        if (humans.length === 1) {
          lobby.createdAt = Date.now();
          lobby.staleWarned = false;
        }
        this.resetAutoCountdown(lobby);
      }
    }

    if (lobby.rematchOf && !lobby.isQuick) lobby.clearCountdown();
    this.broadcastState(lobby);
    this.broadcastList();
    return { ok: true };
  }

  resetAutoCountdown(lobby: Lobby, preservePause = false): void {
    if ((!lobby.isQuick && !lobby.rematchOf) || lobby.started) return;
    const humans = [...lobby.members.values()].filter((m) => !m.isBot);
    if (!humans.length) {
      lobby.clearCountdown();
      return;
    }

    const previousPause = preservePause ? [...lobby.pausedBy] : [];
    lobby.pausedBy = new Set(previousPause.filter(uid => humans.some(h => h.uid === uid)));
    lobby.autoCountdown = 10;
    lobby.isPaused = humans.every(h => lobby.pausedBy.has(h.uid));

    if (lobby.countdownTimer) clearInterval(lobby.countdownTimer);

    this.broadcastCountdown(lobby);

    lobby.countdownTimer = setInterval(async () => {
      // Лобби могли удалить/перезапустить пока тикает таймер
      if (!this.lobbies.get(lobby.id)) {
        if (lobby.countdownTimer) clearInterval(lobby.countdownTimer);
        lobby.countdownTimer = null;
        return;
      }
      if (lobby.isPaused) return;

      if (lobby.autoCountdown !== null && lobby.autoCountdown > 0) {
        lobby.autoCountdown -= 1;
        this.broadcastCountdown(lobby);
      }

      if (lobby.autoCountdown === 0) {
        lobby.clearCountdown();
        const host = [...lobby.members.values()].find((m) => m.host) || lobby.members.values().next().value;
        if (host) {
          await this.start(lobby.id, host.uid);
        }
      }
    }, 1000);
  }

  beginCountdown(lobbyId: string, uid: number, seconds = 5): { ok: true } | { ok: false; error: string } {
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby) return { ok: false, error: 'Лобби не найдено' };
    if (lobby.started) return { ok: false, error: 'Партия уже начинается' };
    const host = lobby.members.get(uid);
    if (!host?.host && !lobby.isQuick) return { ok: false, error: 'Только хост может начать игру' };
    if (lobby.members.size !== lobbyCapacity(lobby.mode)) return { ok: false, error: `Нужно ${lobbyCapacity(lobby.mode)} игрока` };

    for (const m of lobby.members.values()) {
      if (!m.ready) return { ok: false, error: 'Не все готовы' };
    }

    if (lobby.countdownTimer) {
      clearInterval(lobby.countdownTimer);
      lobby.countdownTimer = null;
    }

    lobby.autoCountdown = seconds;
    this.broadcastCountdown(lobby);
    this.clearCountdownChat(lobby.id);
    this.sendCountdownChat(lobby, `Матч начнётся через ${seconds} с...`);

    lobby.countdownTimer = setInterval(async () => {
      const current = this.lobbies.get(lobby.id);
      if (!current || current !== lobby || lobby.started) {
        if (lobby.countdownTimer) clearInterval(lobby.countdownTimer);
        lobby.countdownTimer = null;
        return;
      }
      if (lobby.isPaused) return;

      if (lobby.autoCountdown !== null && lobby.autoCountdown > 0) {
        lobby.autoCountdown -= 1;
        this.broadcastCountdown(lobby);
        if (lobby.autoCountdown > 0) {
          this.sendCountdownChat(lobby, `${lobby.autoCountdown}...`);
        }
      }

      if (lobby.autoCountdown === 0) {
        lobby.clearCountdown();
        const hostMember = [...lobby.members.values()].find((m) => m.host) || lobby.members.values().next().value;
        if (hostMember) {
          await this.start(lobby.id, hostMember.uid);
        }
      }
    }, 1000);

    return { ok: true };
  }

  cancelCountdown(lobbyId: string, uid: number): { ok: true } | { ok: false; error: string } {
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby) return { ok: false, error: 'Лобби не найдено' };
    const host = lobby.members.get(uid);
    if (!host?.host && !lobby.isQuick) return { ok: false, error: 'Только хост может отменить отсчёт' };
    if (lobby.countdownTimer || lobby.autoCountdown !== null) {
      lobby.clearCountdown();
      this.broadcastCountdown(lobby);
      this.clearCountdownChat(lobby.id);
    }
    return { ok: true };
  }

  sendCountdownChat(lobby: Lobby, text: string): void {
    const msg: ChatMessage = {
      id: lobby.chatIdSeq++,
      userId: 0,
      username: 'Система',
      text,
      at: Date.now(),
      system: true,
      isCountdown: true,
    };
    this.io?.to(this.room(lobby.id)).emit('lobby:chat', { ...msg, lobbyId: lobby.id });
  }

  sendSystemChat(lobby: Lobby, text: string): void {
    const msg: ChatMessage = {
      id: lobby.chatIdSeq++,
      userId: 0,
      username: 'Система',
      text,
      at: Date.now(),
      system: true,
    };
    this.io?.to(this.room(lobby.id)).emit('lobby:chat', { ...msg, lobbyId: lobby.id });
  }

  clearCountdownChat(lobbyId: string): void {
    this.io?.to(this.room(lobbyId)).emit('lobby:chat:clear-countdown', lobbyId);
  }

  broadcastCountdown(lobby: Lobby): void {
    const humans = [...lobby.members.values()].filter((m) => !m.isBot);
    this.io?.to(this.room(lobby.id)).emit('lobby:countdown', {
      lobbyId: lobby.id,
      seconds: lobby.autoCountdown,
      paused: lobby.isPaused,
      pausedCount: lobby.pausedBy.size,
      neededCount: humans.length,
    });
  }

  pauseToggle(lobbyId: string, uid: number): void {
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby || (!lobby.isQuick && !lobby.rematchOf) || lobby.autoCountdown === null) return;
    const m = lobby.members.get(uid);
    if (!m || m.isBot) return;

    if (lobby.pausedBy.has(uid)) {
      lobby.pausedBy.delete(uid);
    } else {
      lobby.pausedBy.add(uid);
    }

    const humans = [...lobby.members.values()].filter((x) => !x.isBot);
    const isPaused = humans.length === 1 ? lobby.pausedBy.has(uid) : lobby.pausedBy.size === humans.length;
    lobby.isPaused = isPaused;

    if (isPaused) {
      this.clearCountdownChat(lobby.id);
    }

    this.broadcastCountdown(lobby);
    this.broadcastState(lobby);
  }

  setTeamChoice(lobbyId: string, uid: number, team: 1 | 2 | null): void {
    if (team !== null && team !== 1 && team !== 2) return;
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby || isFreeForAll(lobby.mode) || lobby.teamMode !== 'manual') return;
    const m = lobby.members.get(uid);
    if (!m) return;

    // Повторный клик снимает выбор
    lobby.rematchTeams = null;
    if (m.teamChoice === team) {
      m.teamChoice = null;
      this.broadcastState(lobby);
      return;
    }

    // Не даём занять команду, где уже 2 игрока
    if (team !== null) {
      const count = [...lobby.members.values()].filter((x) => x.teamChoice === team && x.uid !== uid).length;
      if (count >= lobbyCapacity(lobby.mode) / 2) return;
    }

    m.teamChoice = team;
    this.broadcastState(lobby);
  }

  setTeamMode(lobbyId: string, uid: number, teamMode: TeamMode): void {
    if (teamMode !== 'auto' && teamMode !== 'manual' && teamMode !== 'random') return;
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby || isFreeForAll(lobby.mode)) return;
    const m = lobby.members.get(uid);
    if (!m?.host) return;
    lobby.teamMode = teamMode;
    lobby.rematchTeams = null;
    this.broadcastState(lobby);
  }

  setAssist(lobbyId: string, uid: number, enabled: boolean): void {
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby || !supportsTeamAssist(lobby.mode) || lobby.started || lobby.launching || !lobby.members.get(uid)?.host
      || typeof enabled !== 'boolean' || lobby.assist === enabled) return;
    lobby.assist = enabled;
    if (!lobby.isQuick) {
      lobby.clearCountdown();
      for (const m of lobby.members.values()) if (!m.isBot && !m.host) m.ready = false;
    }
    this.broadcastState(lobby);
  }

  async setMode(lobbyId: string, uid: number, mode: GameMode): Promise<{ ok: boolean; error?: string }> {
    if (!GAME_MODES.includes(mode)) return { ok: false, error: 'Неизвестный режим' };
    const lobby = this.lobbies.get(lobbyId);
    const host = lobby?.members.get(uid);
    if (!lobby || lobby.started || !host?.host) return { ok: false, error: 'Режим меняет хост до начала партии' };
    const originalMode = lobby.mode;
    const valid = () => !lobby.started && this.lobbies.get(lobbyId) === lobby && lobby.mode === originalMode
      && lobby.members.get(uid)?.host && lobby.members.get(uid)?.revision === host.revision;
    if (lobby.mode === mode) return { ok: true };
    if (lobby.rematchAudience) return { ok: false, error: 'В реванше сохраняется режим прошлой партии' };
    if (lobby.startLayout === 'shuffled' && !supportsShuffledStart(mode)) return { ok: false, error: 'Этот режим не поддерживает случайную расстановку' };
    const botUsers = lobby.isQuick ? await prisma.user.findMany({ where: { isBot: true } }) : [];
    // Recheck after the query: a countdown or another request may have changed the table.
    if (!valid()) return { ok: false, error: 'Стол уже изменился' };
    const humans = [...lobby.members.values()].filter(m => !m.isBot);
    if (humans.length > lobbyCapacity(mode)) return { ok: false, error: 'Для 1×1 за столом должно быть не больше двух людей' };
    if (lobby.isQuick && botUsers.filter(b => !humans.some(h => h.uid === b.id)).length < lobbyCapacity(mode) - humans.length) return { ok: false, error: 'Не хватает ботов для нового режима' };
    const beforeRefresh = [...lobby.members.values()];
    const refreshed = await loadPlayerRatings(beforeRefresh, mode);
    if (!valid() || beforeRefresh.length !== lobby.members.size || beforeRefresh.some(member => {
      const current = lobby.members.get(member.uid);
      return !current || current.revision !== member.revision || current.isBot !== member.isBot;
    })) return { ok: false, error: 'Стол уже изменился' };
    if (lobby.startLayout === 'shuffled' && !supportsShuffledStart(mode)) return { ok: false, error: 'Этот режим не поддерживает случайную расстановку' };
    for (const member of refreshed) {
      const current = lobby.members.get(member.uid);
      if (current) current.rating = member.rating;
    }
    const wasAuto = lobby.isAuto;
    const previousPause = [...lobby.pausedBy];
    lobby.clearCountdown();
    if (wasAuto) { lobby.isAuto = false; lobby.quickStart = true; }
    lobby.mode = mode;
    lobby.assist = teamAssistEnabled(lobby.mode);
    if (lobby.isQuick || !lobby.name) lobby.name = modeLabel(mode);
    lobby.timeControl = defaultTimeControl(mode);
    lobby.rematchTeams = null;
    lobby.rematchOf = null;
    for (const m of lobby.members.values()) { m.teamChoice = null; m.ready = Boolean(m.isBot || m.host || lobby.isQuick); }
    for (const m of [...lobby.members.values()].reverse()) {
      if (lobby.members.size <= lobbyCapacity(mode)) break;
      if (m.isBot) lobby.members.delete(m.uid);
    }
    if (lobby.isQuick) {
      for (const b of botUsers) {
        if (lobby.members.size >= lobbyCapacity(mode)) break;
        if (!lobby.members.has(b.id)) lobby.members.set(b.id, { uid: b.id, username: b.username, rating: humans[0]?.rating ?? b.rating, ready: true, host: false, joinedAt: Date.now(), isBot: true, botLevel: eloToLevel(humans[0]?.rating ?? b.rating) });
      }
      lobby.pausedBy = new Set(previousPause);
      this.resetAutoCountdown(lobby, true);
    }
    this.broadcastState(lobby);
    this.broadcastList();
    if (wasAuto) void this.ensureAutoLobby();
    return { ok: true };
  }

  setStartLayout(lobbyId: string, uid: number, layout: StartLayout): boolean {
    const lobby = this.lobbies.get(lobbyId);
    const host = lobby?.members.get(uid);
    if (!lobby || lobby.started || !host?.host || host.isBot) return false;
    if (layout !== 'standard' && layout !== 'shuffled') return false;
    if (lobby.startLayout === layout) return true;
    if (layout === 'shuffled' && !supportsShuffledStart(lobby.mode)) return false;

    const wasAuto = lobby.isAuto;
    const wasQuick = lobby.isQuick;
    if (!wasQuick && layout === 'shuffled' && [...lobby.members.values()].some(m => m.isBot)) return false;

    // The same room, code, clock and human seats survive; a shuffled game
    // cannot auto-start with placeholder bots. Replenish the normal quick table.
    lobby.clearCountdown();
    this.clearCountdownChat(lobby.id);
    if (wasQuick) {
      lobby.isAuto = false;
      lobby.quickStart = false;
      lobby.name = modeLabel(lobby.mode);
      lobby.createdAt = Date.now();
      lobby.staleWarned = false;
      for (const member of lobby.members.values()) {
        if (member.isBot) lobby.members.delete(member.uid);
      }
    }
    lobby.startLayout = layout;
    for (const member of lobby.members.values()) member.ready = Boolean(member.host || member.isBot);
    this.broadcastCountdown(lobby);
    this.broadcastState(lobby);
    this.broadcastList();
    if (wasAuto) void this.ensureAutoLobby().catch(error => console.warn('[lobby] Could not replenish quick table:', error));
    return true;
  }

  setTimeControl(lobbyId: string, uid: number, tc: TimeControl): void {
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby || lobby.started) return;
    const m = lobby.members.get(uid);
    if (!m || m.isBot || (!lobby.isQuick && !m.host)) return;
    if (!tc || !['none', 'clock'].includes(tc.kind) || !Number.isInteger(tc.baseMin) || !Number.isInteger(tc.incSec) || (tc.kind === 'none' ? tc.baseMin !== 0 || tc.incSec !== 0 : tc.baseMin < 1 || tc.baseMin > 120 || tc.incSec < 0 || tc.incSec > 60)) return;
    // All time controls (including 'none' with 5m per-turn limit) are allowed in multiplayer
    lobby.timeControl = tc;
    if (lobby.isQuick) this.resetAutoCountdown(lobby, true);
    this.broadcastState(lobby);
    this.broadcastList();
  }

  async addBot(lobbyId: string, uid: number): Promise<{ ok: boolean; error?: string }> {
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby || lobby.started || lobby.isAuto || lobby.rematchAudience || lobby.startLayout === 'shuffled') return { ok: false, error: 'Нельзя добавить бота' };
    const caller = lobby.members.get(uid);
    if (!caller?.host) return { ok: false, error: 'Только создатель стола может добавлять ботов' };
    if (lobby.members.size >= lobbyCapacity(lobby.mode)) return { ok: false, error: 'Стол уже заполнен' };

    const humans = [...lobby.members.values()].filter((m) => !m.isBot);
    const baseRating = humans.length
      ? Math.round(humans.reduce((s, h) => s + h.rating, 0) / humans.length)
      : 1200;

    // Разброс +-150 Elo
    const jitter = Math.floor(Math.random() * 301) - 150;
    const botElo = Math.max(500, Math.min(2500, baseRating + jitter));
    const botLevel = eloToLevel(botElo);

    // Доступные боты, которых еще нет за столом
    const allBots = await prisma.user.findMany({ where: { isBot: true } });
    if (lobby.started || this.lobbies.get(lobbyId)?.startLayout === 'shuffled' || this.lobbies.get(lobbyId) !== lobby || lobby.members.size >= lobbyCapacity(lobby.mode) || !lobby.members.get(uid)?.host || lobby.members.get(uid)?.revision !== caller.revision) return { ok: false, error: 'Стол уже изменился' };
    const available = allBots.filter((b) => !lobby.members.has(b.id));
    if (!available.length) return { ok: false, error: 'Нет доступных ботов' };

    const chosen = available[Math.floor(Math.random() * available.length)];
    lobby.members.set(chosen.id, {
      uid: chosen.id,
      username: chosen.username,
      rating: botElo,
      ready: true,
      host: false,
      joinedAt: Date.now(),
      isBot: true,
      botLevel,
    });

    this.broadcastState(lobby);
    this.broadcastList();
    return { ok: true };
  }

  leave(lobbyId: string, uid: number): void {
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby || lobby.launching || lobby.gameId !== null || !lobby.members.delete(uid)) return;
    this.detachMember(lobby, uid);
    lobby.pausedBy.delete(uid);

    if (lobby.isQuick) {
      const humans = [...lobby.members.values()].filter((m) => !m.isBot);
      if (humans.length === 0) {
        if (lobby.quickStart) { this.closeLobby(lobbyId, 'Стол закрыт: все игроки ушли'); return; }
        lobby.clearCountdown();
        lobby.assist = teamAssistEnabled(lobby.mode);
        lobby.createdAt = Date.now();
        lobby.staleWarned = false;
      } else {
        if (!humans.some((h) => h.host)) {
          humans[0].host = true;
        }
        const isPaused = humans.length === 1 ? lobby.pausedBy.size === 1 : lobby.pausedBy.size === humans.length;
        lobby.isPaused = isPaused;
        this.broadcastCountdown(lobby);
      }
      this.broadcastState(lobby);
      this.broadcastList();
      void this.refillAutoBots(lobby);
      return;
    }

    if (lobby.rematchOf || lobby.countdownTimer || lobby.autoCountdown !== null) {
      lobby.clearCountdown();
      this.broadcastCountdown(lobby);
      this.clearCountdownChat(lobby.id);
    }
    if (lobby.members.size === 0 || (lobby.rematchOf && [...lobby.members.values()].every(m => m.isBot))) {
      this.closeLobby(lobbyId, 'Стол закрыт: все игроки ушли');
      return;
    }

    if (![...lobby.members.values()].some(m => m.host && !m.isBot)) {
      const first = [...lobby.members.values()].find(m => !m.isBot);
      if (first) first.host = true;
    }
    this.broadcastState(lobby);
    this.broadcastList();
  }

  setReady(lobbyId: string, uid: number, ready: boolean): void {
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby || lobby.started) return;
    const m = lobby.members.get(uid);
    if (!m) return;
    m.ready = ready;
    if (!ready && (lobby.countdownTimer || lobby.autoCountdown !== null)) {
      lobby.clearCountdown();
      this.broadcastCountdown(lobby);
      this.clearCountdownChat(lobby.id);
    }
    this.broadcastState(lobby);
  }

  kick(lobbyId: string, uid: number, targetUid: number): void {
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby || lobby.isAuto || lobby.started) return;
    const kicker = lobby.members.get(uid);
    const target = lobby.members.get(targetUid);
    if (!kicker?.host || !target || (lobby.rematchAudience && target.isBot)) return;
    this.leave(lobby.id, targetUid);
  }

  chat(lobbyId: string, uid: number, text: string): void {
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby) return;
    const m = lobby.members.get(uid);
    if (!m) return;
    const clean = text.trim().slice(0, 300);
    if (!clean) return;
    const msg: ChatMessage = {
      id: lobby.chatIdSeq++,
      userId: uid,
      username: m.username,
      text: clean,
      at: Date.now(),
    };
    this.io?.to(this.room(lobbyId)).emit('lobby:chat', { ...msg, lobbyId });
  }

  summon(lobbyId: string, uid: number): { sentTo: number[] } {
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby) return { sentTo: [] };
    const caller = lobby.members.get(uid);
    if (!caller) return { sentTo: [] };
    const sentTo: number[] = [];
    for (const m of lobby.members.values()) {
      if (m.uid === uid || m.isBot) continue;
      if (presence.isOnline(m.uid)) continue;
      presence.emitToDetails(m.uid, 'user:notif', {
        type: 'lobby_invite',
        lobbyId: lobby.id,
        lobbyName: lobby.name,
      });
      sentTo.push(m.uid);
    }
    return { sentTo };
  }

  async start(lobbyId: string, uid: number): Promise<{ ok: true; gameId: number } | { ok: false; error: string }> {
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby) return { ok: false, error: 'Лобби не найдено' };
    if (lobby.started) return { ok: false, error: 'Партия уже начинается' };
    const host = lobby.members.get(uid);
    if (!host?.host && !lobby.isQuick) return { ok: false, error: 'Только хост может начать игру' };
    if (lobby.members.size !== lobbyCapacity(lobby.mode)) return { ok: false, error: `Нужно ${lobbyCapacity(lobby.mode)} игрока` };


    for (const m of lobby.members.values()) {
      if (!m.ready) return { ok: false, error: 'Не все готовы' };
    }

    lobby.clearCountdown();
    lobby.started = true;
    this.notify(lobby);
    const startingMembers = [...lobby.members.values()];
    const startingHumans = startingMembers.filter(m => !m.isBot);
    const candidate = lobby.isQuick && lobby.mode === 'team' && lobby.teamMode === 'auto'
      && !lobby.rematchOf && startingHumans.length === 1 ? startingHumans[0] : undefined;
    let newcomerUid: number | undefined;
    try {
      let current: LobbyMember[];
      if (candidate) {
        const [loaded, newcomer] = await Promise.all([
          loadPlayerRatings(startingMembers, lobby.mode),
          isNewcomer(candidate.uid).catch(error => {
            // An unavailable eligibility lookup must not block ordinary play.
            console.warn('[lobby] Could not check newcomer training:', error);
            return false;
          }),
        ]);
        current = loaded;
        if (newcomer) newcomerUid = candidate.uid;
      } else {
        current = await loadPlayerRatings(startingMembers, lobby.mode);
      }
      if (this.lobbies.get(lobbyId) !== lobby
        || lobby.members.size !== startingMembers.length
        || startingMembers.some(member => lobby.members.get(member.uid)?.revision !== member.revision || !lobby.members.has(member.uid))) {
        lobby.started = false;
        if (this.lobbies.get(lobbyId) === lobby) {
          this.broadcastState(lobby);
          this.broadcastList();
          if (lobby.isQuick) void this.refillAutoBots(lobby);
        }
        return { ok: false, error: 'Состав стола изменился. Попробуйте ещё раз' };
      }
      for (const member of current) lobby.members.set(member.uid, member);
    } catch (error) {
      lobby.started = false;
      this.broadcastState(lobby);
      this.broadcastList();
      return { ok: false, error: 'Не удалось загрузить игроков. Попробуйте ещё раз' };
    }

    const membersList = [...lobby.members.values()];
    const humans = membersList.filter((m) => !m.isBot);
    const bots = membersList.filter((m) => m.isBot);

    let team1: LobbyMember[];
    let team2: LobbyMember[];

    if (lobby.rematchTeams && lobby.rematchTeams.flat().every(id => lobby.members.has(id))) {
      team1 = lobby.rematchTeams[0].map(id => lobby.members.get(id)!);
      team2 = lobby.rematchTeams[1].map(id => lobby.members.get(id)!);
    } else if (lobby.teamMode === 'manual') {
      const chosenT1 = membersList.filter((m) => m.teamChoice === 1);
      const chosenT2 = membersList.filter((m) => m.teamChoice === 2);
      const unassigned = membersList.filter((m) => !m.teamChoice);

      team1 = [...chosenT1];
      team2 = [...chosenT2];

      for (const u of unassigned) {
        if (team1.length < lobbyCapacity(lobby.mode) / 2) team1.push(u);
        else team2.push(u);
      }

      // Страховка от перекоса: гарантируем строго по 2 игрока в каждой команде
      while (team1.length > lobbyCapacity(lobby.mode) / 2) {
        team2.push(team1.pop()!);
      }
      while (team2.length > lobbyCapacity(lobby.mode) / 2) {
        team1.push(team2.pop()!);
      }
    } else if (lobby.teamMode === 'random') {
      const shuffled = [...membersList].sort(() => Math.random() - 0.5);
      team1 = shuffled.slice(0, lobbyCapacity(lobby.mode) / 2);
      team2 = shuffled.slice(lobbyCapacity(lobby.mode) / 2);
    } else {
      // 'auto' mode
      if (lobby.mode === 'crazyhouse') {
        const ordered = [...membersList].sort(() => Math.random() - 0.5);
        team1 = [ordered[0]]; team2 = [ordered[1]];
      } else if (humans.length === 2 && bots.length === 2) {
        // Балансировка 2 игроков: Человек А против Человека Б
        const [humanA, humanB] = humans.sort((a, b) => b.rating - a.rating);
        const [botA, botB] = bots.sort((a, b) => b.rating - a.rating);
        // humanA (выше) получает botB (ниже), humanB (ниже) получает botA (выше)
        team1 = [humanA, botB];
        team2 = [humanB, botA];
      } else {
        // Змейка по Elo p1+p4 vs p2+p3
        const sorted = [...membersList].sort((a, b) => b.rating - a.rating);
        team1 = [sorted[0], sorted[3]];
        team2 = [sorted[1], sorted[2]];
      }
    }

    let gameId: number;
    // Team balancing must use the original ratings. Apply the assistance
    // only to the actual opposing seats in this match's copied setup.
    const noviceTeam = newcomerUid !== undefined && humans.length === 1 && bots.length === 3
      && lobby.isQuick && lobby.mode === 'team' && lobby.teamMode === 'auto' && !lobby.rematchOf
      ? (team1.some(m => m.uid === newcomerUid) ? team2 : team1)
      : [];
    const toSetup = (m: LobbyMember) => {
      const rating = m.isBot && noviceTeam.includes(m) ? newcomerOpponentRating(m.rating) : m.rating;
      return {
        uid: m.uid, username: m.username, rating, isGuest: m.isGuest, isBot: m.isBot,
        botLevel: m.isBot ? eloToLevel(rating) : m.botLevel,
      };
    };
    const shuffledSeats = lobby.mode === 'double'
      ? [team1[0], team2[0], team1[1], team2[1]].map(toSetup)
      : isMultiplayer(lobby.mode)
      ? [...membersList].sort(() => Math.random() - 0.5).map(toSetup)
      : undefined;
    // Last synchronous boundary before the game owns these seats.
    lobby.launching = true;
    try { gameId = await this.games!.createGame({
      analyticsPublic: lobby.analyticsPublic,
      assist: lobby.assist,
      mode: lobby.mode,
      startLayout: lobby.startLayout,
      timeControl: lobby.timeControl,
      team1: shuffledSeats ? [] : team1.map(toSetup),
      team2: shuffledSeats ? [] : team2.map(toSetup),
      ...(shuffledSeats ? { seats: shuffledSeats } : {}),
    }); } catch (error) {
      lobby.launching = false;
      lobby.started = false;
      console.error('[lobby] Could not start game:', error);
      this.broadcastState(lobby);
      this.broadcastList();
      return { ok: false, error: 'Не удалось начать партию. Попробуйте ещё раз' };
    }
    lobby.gameId = gameId;
    lobby.launching = false;
    if (lobby.rematchOf !== null && lobby.rematchAudience) {
      void recordGuestRematch(lobby.rematchOf, humans.map(m => m.uid))
        .catch(() => console.warn('[collection] Could not record rematch'));
      this.startedRematches.set(lobby.rematchOf, {
        gameId, members: new Set(humans.map(m => m.uid)), expires: Date.now() + 30 * 60_000,
      });
    }
    this.notify(lobby);
    const gameRoom = this.games!.gameRoom(gameId);
    this.io?.in(this.room(lobbyId)).socketsJoin(gameRoom);
    const activeGame = this.games!.getActive(gameId);
    if (activeGame) {
      this.io?.to(gameRoom).emit('game:state', this.games!.toGameState(activeGame));
    }

    this.io?.to(this.room(lobbyId)).emit('lobby:started', { gameId, lobbyId });
    this.broadcastList();

    if (lobby.isAuto) {
      void this.ensureAutoLobby();
    }

    setTimeout(() => {
      this.lobbies.delete(lobbyId);
    }, 2000);

    return { ok: true, gameId };
  }

  async rematch(
    callerUid: number,
    players: { uid: number; username: string; rating: number; isGuest?: boolean; isBot?: boolean; botLevel?: number | null; team?: number; seat?: number }[],
    opts: { gameId: number; mode: GameMode; startLayout?: StartLayout; timeControl: TimeControl; teamMode?: TeamMode; replace?: string },
  ): Promise<{ lobbyId: string; code: string } | null> {
    const me = players.find((p) => p.uid === callerUid);
    if (!me) return null;

    // Analytics failure must not block a rematch; unknown ancestry remains private.
    let rematchPublic = false;
    try {
      const previous = await prisma.game.findUnique({ where: { id: opts.gameId }, select: { analyticsPublic: true } });
      rematchPublic = previous?.analyticsPublic === true;
    } catch { /* Fail closed for analytics only. */ }

    const alreadyStarted = this.startedRematches.get(opts.gameId);
    if (alreadyStarted && alreadyStarted.expires > Date.now()) {
      throw new TableAdmissionError({ ok: false, code: 'starting', error: 'Реванш уже начался' });
    }
    const existing = [...this.lobbies.values()].find(l => l.rematchOf === opts.gameId);
    if (existing) {
      const joined = this.join(existing, me, opts.replace);
      if (!joined.ok) throw new TableAdmissionError(joined);
      return { lobbyId: existing.id, code: existing.code };
    }
    const allowed = this.admission(callerUid, undefined, opts.replace);
    if (!allowed.ok) throw new TableAdmissionError(allowed);

    const id = `L${this.idSeq++}`;
    const code = genCode();
    const lobby = new Lobby(
      {
        id,
        code,
        name: '',
        mode: opts.mode,
        startLayout: opts.startLayout,
        timeControl: opts.timeControl,
        private: !rematchPublic,
        teamMode: opts.teamMode || 'auto',
      },
      {
        uid: me.uid,
        username: me.username,
        rating: me.rating,
        ready: true,
        host: true,
        joinedAt: Date.now(),
        isGuest: me.isGuest,
        isBot: me.isBot,
        botLevel: me.botLevel,
      },
      opts.gameId,
      rematchPublic,
    );

    lobby.rematchAudience = new Set(players.filter(p => !p.isBot).map(p => p.uid));
    // Автоматически переносим ботов из предыдущей игры
    if (!isFreeForAll(opts.mode) && players.every(p => p.team === 1 || p.team === 2)) {
      lobby.rematchTeams = [1, 2].map(team => players.filter(p => p.team === team).sort((a, b) => (a.seat ?? 0) - (b.seat ?? 0)).map(p => p.uid)) as [number[], number[]];
    }
    for (const p of players) {
      if (p.uid !== me.uid && p.isBot) {
        lobby.members.set(p.uid, {
          uid: p.uid,
          username: p.username,
          rating: p.rating,
          ready: true,
          host: false,
          joinedAt: Date.now(),
          isBot: true,
          botLevel: p.botLevel,
        });
      }
    }

    if (allowed.prior) this.leave(allowed.prior.id, callerUid);
    this.lobbies.set(id, lobby);
    if (players.filter(p => !p.isBot).length === 1) this.resetAutoCountdown(lobby);
    this.notify(lobby);
    this.broadcastList();
    return { lobbyId: id, code };
  }
}
