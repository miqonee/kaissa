import type { Server, Socket } from 'socket.io';
import type { Ack, ClientToServerEvents, ServerToClientEvents } from 'shared';
import { z } from 'zod';
import { currentBoards, type ClashState } from 'shared';
import { Chess } from 'chess.js';
import { CrazyhouseGame } from 'shared/crazyhouse';
import {
  normalizedResult,
  isCrazyhouse,
  isMultiplayer,
  hasPockets,
  MultiChess,
  isShuffledRank,
  shuffledStartFen,
  SEAT_COLORS,
  type GameMode,
  type MultiMode,
} from 'shared';
import { BughouseGame } from 'shared/bughouse';
import type { Pocket, DropPieceType, PieceType } from 'shared';
import { gamesManager, lobbies } from '../state.js';
import { presence } from './presence.js';
import { authEvents } from '../auth/auth.js';
import { socketAuth } from './authSocket.js';
import { env } from '../env.js';
import { prisma } from '../prisma.js';
import { countryForRequest } from '../geo/geography.js';

// ============================================================
// Socket-роутер: связывает события клиентов с менеджерами.
// Сокет авторизуется JWT-cookie из handshake.
// ============================================================

const assistSchema = z.object({
  gameId: z.number().int().positive(),
  board: z.number().int().min(0).max(3),
  ply: z.number().int().nonnegative(),
  arrows: z.array(z.object({
    from: z.string().regex(/^[a-p][1-8]$/),
    to: z.string().regex(/^[a-p][1-8]$/),
    color: z.enum(['green', 'red', 'blue', 'purple']),
  }).refine(a => a.from !== a.to)).max(32),
});

interface SocketCtx {
  uid: number;
  username: string;
  lobbyId: string | null;
  /** id активной партии, где пользователь участник */
  gameId: number | null;
}

/** uid -> таймер льготного периода: отключение не сразу помечает игрока ушедшим */
const graceTimers = new Map<number, ReturnType<typeof setTimeout>>();
/** uid -> timestamp последнего призыва (защита от спама) */
const lastSummon = new Map<number, number>();

function cancelGrace(uid: number): void {
  const t = graceTimers.get(uid);
  if (t) {
    clearTimeout(t);
    graceTimers.delete(uid);
  }
}

function safeAsync<T extends unknown[]>(handler: (...args: T) => Promise<unknown>): (...args: T) => void {
  return (...args) => {
    void handler(...args).catch(error => {
      console.error('[socket] Request failed:', error);
      const ack = args.at(-1);
      if (typeof ack === 'function') ack({ ok: false, error: 'Не удалось выполнить запрос. Попробуйте ещё раз' });
    });
  };
}

export function registerSocketHandlers(io: Server<ClientToServerEvents, ServerToClientEvents>): void {
  presence.attach(io as never);
  gamesManager.attach(io as never);
  lobbies.attach(io as never, gamesManager);

  io.use((socket, next) => {
    socketAuth(socket).then(auth => { socket.data.auth = auth; next(); }, () => next(new Error('Authentication unavailable')));
  });
  authEvents.on('changed', (uid: number, username?: string) => {
    if (username) { gamesManager.renamePlayer(uid, username); lobbies.renamePlayer(uid, username); }
    io.in(presence.userRoom(uid)).disconnectSockets(true);
  });
  const online = new Set<number>();
  const audiences = new Map<number, Map<string, string | number>>();
  io.on('connection', (socket) => {
    const auth = socket.data.auth;
    const geographyCountry = countryForRequest(socket.handshake.headers);
    socket.use((_packet, next) => {
      if (!auth) return next();
      socketAuth(socket).then(current => {
        if (!current || current.uid !== auth.uid) { socket.disconnect(true); return next(new Error('Session expired')); }
        auth.isAdmin = current.isAdmin;
        next();
      }, () => next(new Error('Authentication unavailable')));
    });
    const ctx: SocketCtx | null = auth ? { ...auth, lobbyId: null, gameId: null } : null;

    const watching = new Set<number>();
    function updateViewers(id: number, watchingNow: boolean) {
      const room = audiences.get(id) ?? new Map<string, string | number>();
      if (watchingNow) {
        watching.add(id);
        audiences.set(id, room);
        room.set(socket.id, ctx?.uid ?? socket.id);
      } else {
        if (!watching.delete(id)) return;
        room.delete(socket.id);
        if (!room.size) audiences.delete(id);
      }
      io.to(gamesManager.gameRoom(id)).emit('game:viewers', { gameId: id, count: new Set(room.values()).size });
    }
    if (ctx && !auth.isBot && !online.has(ctx.uid)) {
      online.add(ctx.uid);
      io.emit('presence:online', online.size);
    } else socket.emit('presence:online', online.size);

    if (ctx) {
      // Личные комнаты + presence
      cancelGrace(ctx.uid);
      socket.join(presence.userRoom(ctx.uid));
      presence.onConnect(ctx.uid, socket.id);

      // Найти активную партию игрока (реконнект)
      const activeGame = gamesManager.activeGameOf(ctx.uid);
      if (activeGame) {
        ctx.gameId = activeGame;
        socket.join(gamesManager.gameRoom(activeGame));
        gamesManager.onPlayerReconnect(activeGame, ctx.uid);
        socket.emit('game:state', gamesManager.toGameState(gamesManager.getActive(activeGame)!));
      }
    }

    // ---------- LOBBY ----------

    socket.on('lobby:join', safeAsync(async (codeOrId, cb) => {
      if (!ctx) {
        cb?.({ ok: false, error: 'Требуется авторизация' });
        return;
      }
      const activeGameId = gamesManager.activeGameOf(ctx.uid);
      if (activeGameId !== null) { cb?.({ ok: false, error: 'У вас уже идёт партия', activeGameId }); return; }
      let lobby = lobbies.getByCode(String(codeOrId)) ?? lobbies.getById(String(codeOrId));
      if (!lobby) {
        cb?.({ ok: false, error: 'Лобби не найдено' });
        return;
      }
      if (!lobby.members.has(ctx.uid)) {
        const r = await lobbies.joinWithUser(lobby.id, ctx.uid);
        if (!r.ok) {
          cb?.({ ok: false, error: r.error });
          return;
        }
      }
      ctx.lobbyId = lobby.id;
      socket.join(`lobby:${lobby.id}`);
      cb?.({ ok: true, data: { lobby: lobby.summary() } });
      lobbies.broadcastState(lobby);
    }));

    socket.on('lobby:leave', () => {
      if (ctx?.lobbyId) {
        socket.leave(`lobby:${ctx.lobbyId}`);
        lobbies.leave(ctx.lobbyId, ctx.uid);
        ctx.lobbyId = null;
      }
    });

    socket.on('lobby:ready', (ready) => {
      if (ctx?.lobbyId) lobbies.setReady(ctx.lobbyId, ctx.uid, Boolean(ready));
    });

    socket.on('lobby:kick', (targetUid) => {
      if (ctx?.lobbyId) lobbies.kick(ctx.lobbyId, ctx.uid, Number(targetUid));
    });

    socket.on('lobby:chat', (text) => {
      if (ctx?.lobbyId) lobbies.chat(ctx.lobbyId, ctx.uid, String(text));
    });

    socket.on('lobby:summon', () => {
      if (!ctx?.lobbyId) return;
      const now = Date.now();
      const last = lastSummon.get(ctx.uid) ?? 0;
      if (now - last < 10_000) return; // 10 сек кулдаун
      lastSummon.set(ctx.uid, now);
      lobbies.summon(ctx.lobbyId, ctx.uid);
    });

    socket.on('lobby:pause-toggle', () => {
      if (ctx?.lobbyId) lobbies.pauseToggle(ctx.lobbyId, ctx.uid);
    });

    socket.on('lobby:set-team', (team) => {
      if (ctx?.lobbyId) lobbies.setTeamChoice(ctx.lobbyId, ctx.uid, team);
    });

    socket.on('lobby:set-mode', safeAsync(async (mode, cb) => {
      if (!ctx?.lobbyId) return cb?.({ ok: false, error: 'Вы не в лобби' });
      const result = await lobbies.setMode(ctx.lobbyId, ctx.uid, mode);
      cb(result.ok ? { ok: true, data: null } : { ok: false, error: result.error ?? 'Не удалось сменить режим' });
    }));

    socket.on('lobby:set-assist', enabled => {
      if (ctx?.lobbyId && typeof enabled === 'boolean') lobbies.setAssist(ctx.lobbyId, ctx.uid, enabled);
    });

    socket.on('lobby:set-team-mode', (mode) => {
      if (ctx?.lobbyId) lobbies.setTeamMode(ctx.lobbyId, ctx.uid, mode);
    });

    socket.on('lobby:set-start-layout', (layout, cb) => {
      if (typeof cb !== 'function') return;
      const ok = !!ctx?.lobbyId && lobbies.setStartLayout(ctx.lobbyId, ctx.uid, layout);
      cb(ok ? { ok: true, data: null } : { ok: false });
    });

    socket.on('lobby:set-time-control', (payload: any) => {
      const lobbyId = (payload && typeof payload === 'object' && 'lobbyId' in payload) ? payload.lobbyId : ctx?.lobbyId;
      const tc = (payload && typeof payload === 'object' && 'tc' in payload) ? payload.tc : payload;
      if (lobbyId && ctx?.uid) lobbies.setTimeControl(lobbyId, ctx.uid, tc);
    });

    socket.on('lobby:add-bot', safeAsync(async (cb) => {
      if (!ctx?.lobbyId) return cb?.({ ok: false, error: 'Вы не в лобби' });
      const r = await lobbies.addBot(ctx.lobbyId, ctx.uid);
      cb?.(r.ok ? { ok: true, data: null } : { ok: false, error: r.error });
    }));

    socket.on('lobby:start', safeAsync(async (cb) => {
      if (!ctx?.lobbyId) {
        cb?.({ ok: false, error: 'Вы не в лобби' });
        return;
      }
      const lobby = lobbies.getById(ctx.lobbyId);
      if (lobby?.isQuick) {
        const r = await lobbies.start(ctx.lobbyId, ctx.uid);
        if (r.ok) ctx.lobbyId = null;
        cb?.(r.ok ? { ok: true, data: { gameId: r.gameId } } : { ok: false, error: r.error });
        return;
      }
      const r = lobbies.beginCountdown(ctx.lobbyId, ctx.uid, 5);
      cb?.(r.ok ? { ok: true, data: null } : { ok: false, error: r.error });
    }));

    socket.on('lobby:cancel-start', (cb) => {
      if (!ctx?.lobbyId) {
        cb?.({ ok: false, error: 'Вы не в лобби' });
        return;
      }
      const r = lobbies.cancelCountdown(ctx.lobbyId, ctx.uid);
      cb?.(r.ok ? { ok: true, data: null } : { ok: false, error: r.error });
    });

    // ---------- GAME ----------

    socket.on('game:set-paused', safeAsync(async (data, cb) => {
      if (!ctx || !Number.isInteger(data?.gameId) || typeof data?.paused !== 'boolean') {
        cb?.({ ok: false, error: 'Некорректный запрос' });
        return;
      }
      cb?.(await gamesManager.setPaused(data.gameId, ctx.uid, data.paused));
    }));

    socket.on('game:move', safeAsync(async (data, cb) => {
      if (!ctx) {
        cb?.({ ok: false, error: 'Требуется авторизация' });
        return;
      }
      if (typeof data?.gameId !== 'number') {
        cb?.({ ok: false, error: 'Некорректные данные' });
        return;
      }
      const r = await gamesManager.applyMove(data.gameId, ctx.uid, {
        boardIndex: data.boardIndex,
        clashBoard: data.clashBoard,
        from: String(data.from),
        to: String(data.to),
        promotion: data.promotion,
        dropPiece: data.dropPiece,
        premove: Boolean(data.premove),
      }, undefined, geographyCountry);
      if (!r.ok) {
        cb?.({ ok: false, error: r.error });
        return;
      }
      cb?.({ ok: true });
    }));

    socket.on('game:multi-move', safeAsync(async (data, cb) => {
      if (!ctx) {
        cb?.({ ok: false, error: 'Требуется авторизация' });
        return;
      }
      if (typeof data?.gameId !== 'number') {
        cb?.({ ok: false, error: 'Некорректные данные' });
        return;
      }
      const r = await gamesManager.applyMultiMove(data.gameId, ctx.uid, {
        from: String(data.from),
        to: String(data.to),
        promotion: data.promotion,
      }, undefined, geographyCountry);
      if (!r.ok) {
        cb?.({ ok: false, error: r.error });
        return;
      }
      cb?.({ ok: true });
    }));

    let lastAssist = 0;
    socket.on('game:assist', data => {
      if (!ctx || Date.now() - lastAssist < 25 || !Array.isArray(data?.arrows) || data.arrows.length > 32) return;
      const parsed = assistSchema.safeParse(data);
      if (!parsed.success || !socket.rooms.has(gamesManager.gameRoom(parsed.data.gameId))) return;
      lastAssist = Date.now();
      gamesManager.assist(ctx.uid, parsed.data);
    });

    socket.on('game:resign', (gameId, board) => {
      if (ctx) void gamesManager.resign(Number(gameId), ctx.uid, board);
    });

    socket.on('game:chat', (gameId, text) => {
      if (ctx && socket.rooms.has(gamesManager.gameRoom(Number(gameId)))) {
        gamesManager.chat(Number(gameId), ctx.uid, String(text), ctx.username, auth.isAdmin === true);
      }
    });

    // ---------- Комнаты игры / трансляции ----------

    socket.on('game:watch', safeAsync(async (gameId: number) => {
      const id = Number(gameId);
      if (!Number.isSafeInteger(id)) return;
      const g = gamesManager.getActive(id);
      if (g) {
        if (ctx && g.participants.some(p => p.uid === ctx.uid)) {
          ctx.gameId = id;
          gamesManager.onPlayerReconnect(id, ctx.uid);
        }
        socket.join(gamesManager.gameRoom(id));
        socket.emit('game:state', gamesManager.toGameState(g));
        if (ctx && g.participants.some(p => p.uid === ctx.uid)) {
          for (const data of gamesManager.assistState(id, ctx.uid)) socket.emit('game:assist', data);
        }
        if (!auth?.isBot && !g.participants.some(p => p.uid === ctx?.uid) && !watching.has(id)) {
          updateViewers(id, true);
        } else {
          socket.emit('game:viewers', { gameId: id, count: new Set(audiences.get(id)?.values()).size });
        }
        return;
      }
      const archiveViewer = ctx ? await prisma.user.findUnique({ where: { id: ctx.uid } }) : null;
      if (!archiveViewer || archiveViewer.isGuest) {
        socket.emit('game:unavailable', { gameId: id, error: 'Архив доступен зарегистрированным пользователям' });
        return;
      }
      const dbGame = await prisma.game.findUnique({
        where: { id },
        include: { participants: { include: { user: true } }, moves: { orderBy: [{ boardIndex: 'asc' }, { ply: 'asc' }] } },
      });
      if (!dbGame) { socket.emit('game:unavailable', { gameId: id, error: 'Партия не найдена' }); return; }
      if (dbGame) {
        const mode = dbGame.mode as GameMode;
        const shuffledRank = dbGame.startLayout === 'shuffled' && isShuffledRank(dbGame.shuffledRank)
          ? dbGame.shuffledRank : undefined;
        const layout = shuffledRank ? { startLayout: 'shuffled' as const, shuffledRank } : {};
        if (isMultiplayer(mode)) {
          const initialMc = MultiChess.create(mode, shuffledRank);
          const lastFen = dbGame.moves.at(-1)?.fenAfter ?? initialMc.serialize();
          const parsed = MultiChess.deserializeBoard(lastFen);
          const snap = initialMc.snapshot();
          if (parsed) {
            snap.board = parsed.board;
            snap.turn = parsed.turn;
            snap.scores = parsed.scores;
            snap.status = parsed.status;
            snap.lastMove = parsed.lastMove;
          }
          const colors = SEAT_COLORS[mode as MultiMode];
          socket.emit('game:state', {
            gameId: dbGame.id,
            ...layout,
            rulesVersion: dbGame.rulesVersion,
            ratingKind: dbGame.ratingKind as import('shared').RatingKind | null,
            endBoardIndex: dbGame.endBoardIndex,
            mode,
            timeControl: { kind: dbGame.noClock ? 'none' : 'clock', baseMin: dbGame.baseMin, incSec: dbGame.incSec },
            fens: [lastFen],
            turns: ['w'],
            clocks: [[0, 0]],
            clocksActive: [null],
            turnUserIds: [0],
            participants: dbGame.participants.map((p: any, idx: number) => {
              const seat = p.seat ?? idx;
              return {
                userId: p.userId,
                username: p.user.username,
                isGuest: p.wasGuest,
                isBot: p.user.isBot,
                botLevel: p.user.botLevel,
                team: p.team as any,
                color: p.color as any,
                boardIndex: 0,
                moveSlot: 0,
                ratingBefore: p.ratingBefore,
                ratingAfter: p.ratingAfter,
                ...(p.guestRatingBefore != null && p.guestRatingAfter != null
                  ? { guestRatingBefore: p.guestRatingBefore, guestRatingAfter: p.guestRatingAfter } : {}),
                seat,
                multiColor: colors[seat] ?? 'red',
                score: p.score ?? snap.scores[seat] ?? 0,
                place: p.place ?? idx + 1,
                outcome: p.outcome ?? snap.status[seat] ?? 'active',
              };
            }),
            pockets: null,
            status: dbGame.status as any,
            result: dbGame.result as any,
            reason: dbGame.reason as any,
            moveNumber: dbGame.moves.length,
            startedAt: dbGame.startedAt.getTime(),
            multi: {
              snapshot: snap,
              clocksMs: Array.from({ length: colors.length }, () => 0),
              clockActiveSeat: null,
              checkedKingSquares: [],
              legalMoves: {},
            },
          });
          return;
        }
        const clash = mode === 'duo-clash' ? dbGame.clash as unknown as ClashState | null : null;
        const initialFen = mode === 'team' && shuffledRank ? shuffledStartFen(shuffledRank) : undefined;
        const lastFen0 = dbGame.moves.filter((m: { boardIndex: number; fenAfter: string }) => m.boardIndex === 0).at(-1)?.fenAfter || initialFen || 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
        const lastFen1 = dbGame.moves.filter((m: { boardIndex: number; fenAfter: string }) => m.boardIndex === 1).at(-1)?.fenAfter || 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
        let moves: string[] | undefined;
        if (dbGame.mode === 'team') {
          try {
            const c = new Chess(initialFen);
            const b0Moves = dbGame.moves.filter((m: any) => m.boardIndex === 0).sort((a: any, b: any) => a.ply - b.ply);
            for (const m of b0Moves) {
              c.move({ from: m.from, to: m.to, ...(m.promotion ? { promotion: m.promotion as any } : {}) });
            }
            moves = c.history();
          } catch {
            moves = [];
          }
        }
        let pockets: Pocket[] | null = null;
        if (hasPockets(dbGame.mode as GameMode) && (dbGame.rulesVersion ?? 0) >= 2) {
          try {
            const replay = isCrazyhouse(dbGame.mode as GameMode) ? new CrazyhouseGame(dbGame.mode === 'crazyhouse-team') : new BughouseGame();
            for (const move of dbGame.moves.slice().sort((a, b) => a.ply - b.ply)) {
              const board = move.boardIndex as 0 | 1;
              replay.apply(move.dropPiece ? { board, to: move.to, piece: move.dropPiece as DropPieceType } : { board, from: move.from, to: move.to, ...(move.promotion ? { promotion: move.promotion as PieceType } : {}) });
            }
            pockets = dbGame.participants.map(p => replay.pocketOf(p.boardIndex as 0 | 1, p.color as 'w' | 'b'));
          } catch { /* An incomplete old record still opens in the replay player. */ }
        }
        socket.emit('game:state', {
          gameId: dbGame.id,
          ...layout,
          rulesVersion: dbGame.rulesVersion,
          ratingKind: dbGame.ratingKind as import('shared').RatingKind | null,
          endBoardIndex: dbGame.endBoardIndex,
          mode: dbGame.mode as any,
          timeControl: { kind: dbGame.noClock ? 'none' : 'clock', baseMin: dbGame.baseMin, incSec: dbGame.incSec },
          fens: dbGame.mode === 'bughouse' ? [lastFen0, lastFen1] : [lastFen0],
          turns: dbGame.mode === 'bughouse' ? [lastFen0.split(' ')[1] as 'w' | 'b', lastFen1.split(' ')[1] as 'w' | 'b'] : [lastFen0.split(' ')[1] as 'w' | 'b'],
          clocks: dbGame.mode === 'bughouse' ? [[0, 0], [0, 0]] : [[0, 0]],
          clocksActive: dbGame.mode === 'bughouse' ? [null, null] : [null],
          turnUserIds: dbGame.mode === 'bughouse' ? [0, 0] : [0],
          ...(clash ? {
            clash, fens: currentBoards(clash).map(b => b.fen), turns: currentBoards(clash).map(b => b.turn),
            clocks: currentBoards(clash).map(b => b.clocks ?? [0, 0] as [number, number]),
            clocksActive: currentBoards(clash).map(() => null), turnUserIds: currentBoards(clash).map(() => 0),
          } : {}),
          participants: dbGame.participants.map((p: any) => ({
            userId: p.userId,
            username: p.user.username,
            isGuest: p.wasGuest,
            isBot: p.user.isBot,
            botLevel: p.user.botLevel,
            team: p.team as any,
            color: p.color as any,
            boardIndex: p.boardIndex as any,
            moveSlot: p.moveSlot as any,
            ratingBefore: p.ratingBefore,
            ratingAfter: p.ratingAfter,
          })),
          pockets,
          status: dbGame.status as any,
          result: normalizedResult({ status: dbGame.status as import('shared').GameStatus, result: dbGame.result as import('shared').GameResult, reason: dbGame.reason as import('shared').EndReason | null }),
          reason: dbGame.reason as any,
          moveNumber: Math.floor(dbGame.moves.length / 2) + 1,
          moves,
          startedAt: dbGame.startedAt.getTime(),
        });
      }
    }));

    socket.on('game:leave', (gameId: number) => {
      const id = Number(gameId);
      socket.leave(gamesManager.gameRoom(id));
      updateViewers(id, false);
      if (ctx) {
        gamesManager.onPlayerLeave(id, ctx.uid);
      }
    });

    socket.on('live:subscribe', () => {
      socket.join('live');
      socket.emit('live:snapshot', gamesManager.liveSnapshot());
    });

    socket.on('lobby-list:subscribe', () => {
      socket.join('lobby-list');
      socket.emit('lobby:list:update', lobbies.publicList().map((l) => l.summary()));
    });

    // ---------- Отключение ----------
    // Льготный период: моргание сети/переход на другой Wi-Fi не должен
    // выбрасывать игрока из лобби и помечать его «вышел из партии».
    // Реальное отсутствие ABANDON_SECONDS секунд = игрок ушёл.

    socket.on('disconnect', () => {
      for (const id of watching) updateViewers(id, false);
      if (!ctx) return;
      presence.onDisconnect(ctx.uid, socket.id);
      if (presence.isOnline(ctx.uid)) return; // осталась другая вкладка

      if (online.delete(ctx.uid)) io.emit('presence:online', online.size);
      const activeId = gamesManager.activeGameOf(ctx.uid);
      if (activeId !== null) gamesManager.pauseForDisconnect(activeId, ctx.uid);

      cancelGrace(ctx.uid);
      const timer = setTimeout(() => {
        graceTimers.delete(ctx.uid);
        if (presence.isOnline(ctx.uid)) return; // успел вернуться
        if (ctx.lobbyId) {
          lobbies.leave(ctx.lobbyId, ctx.uid);
          ctx.lobbyId = null;
        }
        const activeGameId = gamesManager.activeGameOf(ctx.uid);
        if (activeGameId !== null) gamesManager.onPlayerDisconnect(activeGameId, ctx.uid);
      }, env.abandonSeconds * 1000);
      graceTimers.set(ctx.uid, timer);
    });
  });
}
