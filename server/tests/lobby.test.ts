import { describe, it, expect, vi, afterEach } from 'vitest';
vi.mock('../src/ratings/service.js', async importOriginal => ({ ...await importOriginal<typeof import('../src/ratings/service.js')>(), loadPlayerRatings: vi.fn(async players => players) }));
import { Lobby, LobbiesManager } from '../src/lobby/lobbies.js';
import { prisma } from '../src/prisma.js';
afterEach(() => { vi.restoreAllMocks(); });

describe('Auto Lobby and Team Modes', () => {
  it('creates auto lobby with correct attributes', () => {
    const lobby = new Lobby(
      {
        id: 'AUTO_TEST',
        code: 'TEST01',
        name: 'Быстрый стол 2х2',
        mode: 'team',
        timeControl: { kind: 'clock', baseMin: 3, incSec: 0 },
        private: false,
        teamMode: 'auto',
      },
      {
        uid: 101,
        username: 'bot_novice',
        rating: 900,
        ready: true,
        host: true,
        joinedAt: Date.now(),
        isBot: true,
        botLevel: 1,
      },
    );
    lobby.isAuto = true;

    expect(lobby.isAuto).toBe(true);
    expect(lobby.teamMode).toBe('auto');
    expect(lobby.summary().isAuto).toBe(true);
    expect(lobby.summary().players[0].isBot).toBe(true);
  });

  it('displaces bot when human joins 4-bot auto lobby', () => {
    const mgr = new LobbiesManager();
    const lobby = new Lobby(
      {
        id: 'AUTO_1',
        code: 'A1B2C3',
        name: 'Быстрый стол 2х2',
        mode: 'team',
        timeControl: { kind: 'clock', baseMin: 3, incSec: 0 },
        private: false,
        teamMode: 'auto',
      },
      { uid: 1, username: 'b1', rating: 900, ready: true, host: true, joinedAt: Date.now(), isBot: true, botLevel: 1 },
    );
    lobby.isAuto = true;

    // Add 3 more bots
    lobby.members.set(2, { uid: 2, username: 'b2', rating: 1200, ready: true, host: false, joinedAt: Date.now(), isBot: true, botLevel: 2 });
    lobby.members.set(3, { uid: 3, username: 'b3', rating: 1450, ready: true, host: false, joinedAt: Date.now(), isBot: true, botLevel: 3 });
    lobby.members.set(4, { uid: 4, username: 'b4', rating: 1700, ready: true, host: false, joinedAt: Date.now(), isBot: true, botLevel: 4 });

    expect(lobby.members.size).toBe(4);

    // Human joins
    (mgr as any).lobbies.set(lobby.id, lobby);
    const res = mgr.join(lobby, { uid: 99, username: 'human1', rating: 1300, isBot: false });
    expect(res.ok).toBe(true);
    expect(lobby.members.size).toBe(4);
    expect(lobby.members.has(99)).toBe(true);
    // One bot was displaced
    const bots = [...lobby.members.values()].filter(m => m.isBot);
    expect(bots.length).toBe(3);
  });

  it('handles pause toggle correctly for 1 human vs 2 humans', () => {
    const mgr = new LobbiesManager();
    const lobby = new Lobby(
      {
        id: 'AUTO_PAUSE',
        code: 'PAUSE1',
        name: 'Быстрый стол 2х2',
        mode: 'team',
        timeControl: { kind: 'clock', baseMin: 3, incSec: 0 },
        private: false,
      },
      { uid: 1, username: 'h1', rating: 1200, ready: true, host: true, joinedAt: Date.now(), isBot: false },
    );
    lobby.isAuto = true;
    lobby.autoCountdown = 10;
    (mgr as any).lobbies.set(lobby.id, lobby);

    // 1 human: pauses immediately
    mgr.pauseToggle(lobby.id, 1);
    expect(lobby.isPaused).toBe(true);
    expect(lobby.pausedBy.has(1)).toBe(true);

    // Unpause
    mgr.pauseToggle(lobby.id, 1);
    expect(lobby.isPaused).toBe(false);

    // Add second human
    lobby.members.set(2, { uid: 2, username: 'h2', rating: 1300, ready: true, host: false, joinedAt: Date.now(), isBot: false });

    // H1 pauses -> not paused yet (needs 2/2)
    mgr.pauseToggle(lobby.id, 1);
    expect(lobby.isPaused).toBe(false);
    expect(lobby.pausedBy.size).toBe(1);

    // H2 pauses -> now 2/2 -> paused!
    mgr.pauseToggle(lobby.id, 2);
    expect(lobby.isPaused).toBe(true);
    expect(lobby.pausedBy.size).toBe(2);
  });

  it('routes multiple players clicking rematch into the exact same lobby', async () => {
    const mgr = new LobbiesManager();
    const players = [
      { uid: 1, username: 'p1', rating: 1200, isBot: false },
      { uid: 2, username: 'p2', rating: 1250, isBot: false },
      { uid: 3, username: 'bot_novice', rating: 900, isBot: true, botLevel: 1 },
      { uid: 4, username: 'bot_amateur', rating: 1200, isBot: true, botLevel: 2 },
    ];
    const opts = {
      gameId: 42,
      mode: 'team' as const,
      timeControl: { kind: 'none' as const, baseMin: 0, incSec: 0 },
    };

    // Player 1 clicks rematch
    const res1 = await mgr.rematch(1, players, opts);
    expect(res1).not.toBeNull();
    const lobby1Id = res1!.lobbyId;

    // Player 2 clicks rematch for the same game
    const res2 = await mgr.rematch(2, players, opts);
    expect(res2).not.toBeNull();
    const lobby2Id = res2!.lobbyId;

    // Must be the EXACT SAME lobby ID!
    expect(lobby2Id).toBe(lobby1Id);

    const lobby = mgr.getById(lobby1Id);
    expect(lobby?.summary()).toMatchObject({ rematchOf: 42, name: '' });
    // Player 1, Player 2, and both bots should be in the lobby
    expect(lobby!.members.has(1)).toBe(true);
    expect(lobby!.members.has(2)).toBe(true);
    expect(lobby!.members.has(3)).toBe(true);
    expect(lobby!.members.has(4)).toBe(true);
    expect(lobby!.members.size).toBe(4);
  });

  it('caps manual team choice to 2 players and allows toggle off', () => {
    const mgr = new LobbiesManager();
    const lobby = new Lobby(
      {
        id: 'L_MANUAL',
        code: 'MANU01',
        name: 'Ручной стол',
        mode: 'team',
        timeControl: { kind: 'none', baseMin: 0, incSec: 0 },
        private: false,
        teamMode: 'manual',
      },
      { uid: 1, username: 'p1', rating: 1200, ready: true, host: true, joinedAt: Date.now() },
    );
    lobby.members.set(2, { uid: 2, username: 'p2', rating: 1200, ready: true, host: false, joinedAt: Date.now() });
    lobby.members.set(3, { uid: 3, username: 'p3', rating: 1200, ready: true, host: false, joinedAt: Date.now() });
    lobby.members.set(4, { uid: 4, username: 'p4', rating: 1200, ready: true, host: false, joinedAt: Date.now() });
    (mgr as any).lobbies.set(lobby.id, lobby);

    // Player 1 chooses Team 1
    mgr.setTeamChoice(lobby.id, 1, 1);
    expect(lobby.members.get(1)?.teamChoice).toBe(1);

    // Player 2 chooses Team 1
    mgr.setTeamChoice(lobby.id, 2, 1);
    expect(lobby.members.get(2)?.teamChoice).toBe(1);

    // Player 3 tries to choose Team 1 -> team is full (2/2), ignored
    mgr.setTeamChoice(lobby.id, 3, 1);
    expect(lobby.members.get(3)?.teamChoice).toBeUndefined();

    // Player 1 toggles off Team 1
    mgr.setTeamChoice(lobby.id, 1, 1);
    expect(lobby.members.get(1)?.teamChoice).toBeNull();

    // Now Player 3 can choose Team 1
    mgr.setTeamChoice(lobby.id, 3, 1);
    expect(lobby.members.get(3)?.teamChoice).toBe(1);
  });

  it('adaptAutoLobbyRatings dynamically scales bot Elo to human player', () => {
    const mgr = new LobbiesManager();
    const lobby = new Lobby(
      {
        id: 'AUTO_ADAPT',
        code: 'ADAPT1',
        name: 'Быстрый стол 2х2',
        mode: 'team',
        timeControl: { kind: 'clock', baseMin: 3, incSec: 0 },
        private: false,
        teamMode: 'auto',
      },
      { uid: 1, username: 'b1', rating: 1200, ready: true, host: true, joinedAt: Date.now(), isBot: true, botLevel: 4 },
    );
    lobby.isAuto = true;
    lobby.members.set(2, { uid: 2, username: 'b2', rating: 1200, ready: true, host: false, joinedAt: Date.now(), isBot: true, botLevel: 4 });
    lobby.members.set(3, { uid: 3, username: 'b3', rating: 1200, ready: true, host: false, joinedAt: Date.now(), isBot: true, botLevel: 4 });
    lobby.members.set(4, { uid: 4, username: 'b4', rating: 1200, ready: true, host: false, joinedAt: Date.now(), isBot: true, botLevel: 4 });

    (mgr as any).lobbies.set(lobby.id, lobby);

    // Human with 800 Elo enters -> displaces b1
    mgr.join(lobby, { uid: 99, username: 'human800', rating: 800, isBot: false });

    const remainingBots = [...lobby.members.values()].filter(m => m.isBot);
    expect(remainingBots.length).toBe(3);

    // Each bot should have adapted to ~800 Elo (within +-150)
    for (const b of remainingBots) {
      expect(b.rating).toBeGreaterThanOrEqual(500);
      expect(b.rating).toBeLessThanOrEqual(1050);
      expect(b.botLevel).toBeDefined();
    }

    // Second human with 1400 Elo enters -> displaces another bot
    mgr.join(lobby, { uid: 100, username: 'human1400', rating: 1400, isBot: false });
    const botsAfterTwo = [...lobby.members.values()].filter(m => m.isBot);
    expect(botsAfterTwo.length).toBe(2);

    // Bot ratings should be adapted to balance 1400 vs 800
    const [botHigh, botLow] = botsAfterTwo.slice().sort((a, b) => b.rating - a.rating);
    expect(botHigh.rating).toBeGreaterThan(botLow.rating);
  });

  it('allows adding a bot in a bughouse lobby', async () => {
    const mgr = new LobbiesManager();
    const lobby = new Lobby(
      {
        id: 'BUG_NO_BOT',
        code: 'BUG001',
        name: 'Багхаус',
        mode: 'bughouse',
        timeControl: { kind: 'none', baseMin: 0, incSec: 0 },
        private: false,
        teamMode: 'auto',
      },
      { uid: 1, username: 'h1', rating: 1200, ready: true, host: true, joinedAt: Date.now(), isBot: false },
    );
    (mgr as any).lobbies.set(lobby.id, lobby);

    vi.spyOn(prisma.user, 'findMany').mockResolvedValue([{ id: 101, username: 'bot_tal', isBot: true }] as any);
    const res = await mgr.addBot(lobby.id, 1);
    expect(res.ok).toBe(true);
    expect(lobby.members.size).toBe(2);
    expect([...lobby.members.values()].some(m => m.isBot)).toBe(true);
  });

  it('starts a bughouse lobby with humans and bots', async () => {
    const mgr = new LobbiesManager();
    const lobby = new Lobby(
      {
        id: 'BUG_START',
        code: 'BUG002',
        name: 'Багхаус',
        mode: 'bughouse',
        timeControl: { kind: 'none', baseMin: 0, incSec: 0 },
        private: false,
        teamMode: 'auto',
      },
      { uid: 1, username: 'h1', rating: 1200, ready: true, host: true, joinedAt: Date.now(), isBot: false },
    );
    lobby.members.set(2, { uid: 2, username: 'h2', rating: 1200, ready: true, host: false, joinedAt: Date.now(), isBot: false });
    lobby.members.set(3, { uid: 3, username: 'h3', rating: 1200, ready: true, host: false, joinedAt: Date.now(), isBot: false });
    lobby.members.set(4, { uid: 4, username: 'bot_x', rating: 1200, ready: true, host: false, joinedAt: Date.now(), isBot: true, botLevel: 4 });
    (mgr as any).lobbies.set(lobby.id, lobby);

    const createGame = vi.fn().mockResolvedValue(123);
    (mgr as any).games = { createGame, gameRoom: () => 'game:123', getActive: () => undefined };
    const res = await mgr.start(lobby.id, 1);
    expect(res).toEqual({ ok: true, gameId: 123 });
    expect(createGame.mock.calls[0][0].mode).toBe('bughouse');
  });

  it('allows human to change time control in auto lobby', () => {
    const mgr = new LobbiesManager();
    const lobby = new Lobby(
      {
        id: 'AUTO_TC',
        code: 'AUTOTC',
        name: 'Быстрый стол 2х2',
        mode: 'team',
        timeControl: { kind: 'clock', baseMin: 3, incSec: 0 },
        private: false,
        teamMode: 'auto',
      },
      { uid: 1, username: 'bot_host', rating: 1200, ready: true, host: true, joinedAt: Date.now(), isBot: true, botLevel: 3 },
    );
    lobby.isAuto = true;
    lobby.members.set(10, { uid: 10, username: 'human_player', rating: 1350, ready: true, host: false, joinedAt: Date.now(), isBot: false });
    (mgr as any).lobbies.set(lobby.id, lobby);

    // Bot cannot change time control
    mgr.setTimeControl(lobby.id, 1, { kind: 'clock', baseMin: 1, incSec: 0 });
    expect(lobby.timeControl).toEqual({ kind: 'clock', baseMin: 3, incSec: 0 });

    // Human player CAN change time control in auto lobby
    mgr.setTimeControl(lobby.id, 10, { kind: 'clock', baseMin: 5, incSec: 0 });
    expect(lobby.timeControl).toEqual({ kind: 'clock', baseMin: 5, incSec: 0 });
  });

  describe('Lobby Timeout and Stale Cleanup (20 min rule)', () => {
    it('drops custom lobby if not started within 20 minutes', () => {
      const mgr = new LobbiesManager();
      const lobby = new Lobby(
        {
          id: 'CUSTOM_STALE',
          code: 'STALE1',
          name: 'Зависший стол',
          mode: 'team',
          timeControl: { kind: 'clock', baseMin: 3, incSec: 0 },
          private: false,
          teamMode: 'auto',
        },
        { uid: 1, username: 'host_player', rating: 1200, ready: true, host: true, joinedAt: Date.now() - 25 * 60 * 1000 },
      );
      // 3 bots added
      lobby.members.set(2, { uid: 2, username: 'b1', rating: 1200, ready: true, host: false, joinedAt: Date.now(), isBot: true });
      lobby.members.set(3, { uid: 3, username: 'b2', rating: 1200, ready: true, host: false, joinedAt: Date.now(), isBot: true });
      lobby.members.set(4, { uid: 4, username: 'b3', rating: 1200, ready: true, host: false, joinedAt: Date.now(), isBot: true });

      // Created 21 minutes ago
      lobby.createdAt = Date.now() - 21 * 60 * 1000;
      (mgr as any).lobbies.set(lobby.id, lobby);

      const dropped = mgr.cleanupStaleLobbies();
      expect(dropped).toContain('CUSTOM_STALE');
      expect((mgr as any).lobbies.has('CUSTOM_STALE')).toBe(false);
    });

    it('does not drop fresh custom lobby created less than 20 minutes ago', () => {
      const mgr = new LobbiesManager();
      const lobby = new Lobby(
        {
          id: 'CUSTOM_FRESH',
          code: 'FRESH1',
          name: 'Свежий стол',
          mode: 'team',
          timeControl: { kind: 'clock', baseMin: 3, incSec: 0 },
          private: false,
          teamMode: 'auto',
        },
        { uid: 1, username: 'host_player', rating: 1200, ready: true, host: true, joinedAt: Date.now() },
      );
      lobby.createdAt = Date.now() - 10 * 60 * 1000; // 10 minutes ago
      (mgr as any).lobbies.set(lobby.id, lobby);

      const dropped = mgr.cleanupStaleLobbies();
      expect(dropped).not.toContain('CUSTOM_FRESH');
      expect((mgr as any).lobbies.has('CUSTOM_FRESH')).toBe(true);
    });

    it('does not drop started lobby even if older than 20 minutes', () => {
      const mgr = new LobbiesManager();
      const lobby = new Lobby(
        {
          id: 'STARTED_LOBBY',
          code: 'START1',
          name: 'Играющий стол',
          mode: 'team',
          timeControl: { kind: 'clock', baseMin: 3, incSec: 0 },
          private: false,
          teamMode: 'auto',
        },
        { uid: 1, username: 'host_player', rating: 1200, ready: true, host: true, joinedAt: Date.now() },
      );
      lobby.createdAt = Date.now() - 30 * 60 * 1000;
      lobby.started = true;
      (mgr as any).lobbies.set(lobby.id, lobby);

      const dropped = mgr.cleanupStaleLobbies();
      expect(dropped).not.toContain('STARTED_LOBBY');
      expect((mgr as any).lobbies.has('STARTED_LOBBY')).toBe(true);
    });

    it('sends warning chat message at 18 minutes (2 min before drop)', () => {
      const mgr = new LobbiesManager();
      const emitted: { event: string; payload: any }[] = [];
      const mockIo = {
        to: vi.fn(() => ({
          emit: vi.fn((event: string, payload: any) => {
            emitted.push({ event, payload });
          }),
        })),
        in: vi.fn(() => ({
          socketsLeave: vi.fn(),
        })),
      };
      (mgr as any).io = mockIo;

      const lobby = new Lobby(
        {
          id: 'WARN_LOBBY',
          code: 'WARN01',
          name: 'Стол перед закрытием',
          mode: 'team',
          timeControl: { kind: 'clock', baseMin: 3, incSec: 0 },
          private: false,
          teamMode: 'auto',
        },
        { uid: 1, username: 'host_player', rating: 1200, ready: true, host: true, joinedAt: Date.now() },
      );
      // 18.5 minutes old
      lobby.createdAt = Date.now() - (18 * 60 + 30) * 1000;
      (mgr as any).lobbies.set(lobby.id, lobby);

      mgr.cleanupStaleLobbies();

      expect(lobby.staleWarned).toBe(true);
      const chatCall = emitted.find((e) => e.event === 'lobby:chat');
      expect(chatCall).toBeDefined();
      expect(chatCall?.payload.system).toBe(true);
      expect(chatCall?.payload.text).toContain('Стол будет автоматически расформирован');

      // Second check should not duplicate the warning
      emitted.length = 0;
      mgr.cleanupStaleLobbies();
      expect(emitted.find((e) => e.event === 'lobby:chat')).toBeUndefined();
    });

    it('preserves idle auto-lobby without humans, but drops auto-lobby stalled by human', () => {
      const mgr = new LobbiesManager();
      // Auto lobby with 4 bots, 0 humans
      const idleAuto = new Lobby(
        {
          id: 'IDLE_AUTO',
          code: 'AUTO01',
          name: 'Быстрый стол 2х2',
          mode: 'team',
          timeControl: { kind: 'clock', baseMin: 3, incSec: 0 },
          private: false,
          teamMode: 'auto',
        },
        { uid: 101, username: 'bot1', rating: 1200, ready: true, host: true, joinedAt: Date.now(), isBot: true },
      );
      idleAuto.isAuto = true;
      idleAuto.members.set(102, { uid: 102, username: 'bot2', rating: 1200, ready: true, host: false, joinedAt: Date.now(), isBot: true });
      idleAuto.members.set(103, { uid: 103, username: 'bot3', rating: 1200, ready: true, host: false, joinedAt: Date.now(), isBot: true });
      idleAuto.members.set(104, { uid: 104, username: 'bot4', rating: 1200, ready: true, host: false, joinedAt: Date.now(), isBot: true });
      idleAuto.createdAt = Date.now() - 35 * 60 * 1000;
      (mgr as any).lobbies.set(idleAuto.id, idleAuto);

      // Auto lobby with human who stalled for 25 minutes
      const stalledAuto = new Lobby(
        {
          id: 'STALLED_AUTO',
          code: 'AUTO02',
          name: 'Быстрый стол 2х2',
          mode: 'team',
          timeControl: { kind: 'clock', baseMin: 3, incSec: 0 },
          private: false,
          teamMode: 'auto',
        },
        { uid: 1, username: 'stalled_human', rating: 1200, ready: true, host: true, joinedAt: Date.now(), isBot: false },
      );
      stalledAuto.isAuto = true;
      stalledAuto.members.set(102, { uid: 102, username: 'bot2', rating: 1200, ready: true, host: false, joinedAt: Date.now(), isBot: true });
      stalledAuto.createdAt = Date.now() - 25 * 60 * 1000;
      (mgr as any).lobbies.set(stalledAuto.id, stalledAuto);

      vi.spyOn(mgr, 'ensureAutoLobby').mockResolvedValue();
      const dropped = mgr.cleanupStaleLobbies();
      expect(dropped).toContain('STALLED_AUTO');
      expect((mgr as any).lobbies.has('STALLED_AUTO')).toBe(false);
      expect((mgr as any).lobbies.has('IDLE_AUTO')).toBe(true);
    });

    it('closeLobby emits lobby:closed, evicts sockets and deletes lobby', () => {
      const mgr = new LobbiesManager();
      const emitted: { event: string; payload: any }[] = [];
      const leftRooms: string[] = [];

      const mockIo = {
        to: vi.fn(() => ({
          emit: vi.fn((event: string, payload: any) => {
            emitted.push({ event, payload });
          }),
        })),
        in: vi.fn((room: string) => ({
          socketsLeave: vi.fn((r: string) => {
            leftRooms.push(r);
          }),
        })),
      };
      (mgr as any).io = mockIo;

      const lobby = new Lobby(
        {
          id: 'CLOSE_TEST',
          code: 'CL001',
          name: 'Тестовый стол',
          mode: 'team',
          timeControl: { kind: 'clock', baseMin: 3, incSec: 0 },
          private: false,
          teamMode: 'auto',
        },
        { uid: 1, username: 'human', rating: 1200, ready: true, host: true, joinedAt: Date.now(), isBot: false },
      );
      (mgr as any).lobbies.set(lobby.id, lobby);

      const closed = mgr.closeLobby(lobby.id, 'Стол закрыт: игра не началась');
      expect(closed).toBe(true);
      expect((mgr as any).lobbies.has(lobby.id)).toBe(false);
      expect(emitted.find((e) => e.event === 'lobby:closed')?.payload).toContain('Стол закрыт');
      expect(leftRooms).toContain('lobby:CLOSE_TEST');
    });

    it('beginCountdown starts 5-second countdown, emits lobby:countdown and triggers start on 0', async () => {
      vi.useFakeTimers();
      const mgr = new LobbiesManager();
      const emitted: { event: string; payload: any }[] = [];
      const mockIo = {
        to: vi.fn(() => ({
          emit: vi.fn((event: string, payload: any) => {
            emitted.push({ event, payload });
          }),
        })),
        in: vi.fn(() => ({ socketsJoin: vi.fn() })),
      };
      (mgr as any).io = mockIo;

      const lobby = new Lobby(
        {
          id: 'COUNTDOWN_TEST',
          code: 'CD001',
          name: 'Стол с отсчётом',
          mode: 'crazyhouse',
          timeControl: { kind: 'clock', baseMin: 3, incSec: 0 },
          private: false,
          teamMode: 'auto',
        },
        { uid: 1, username: 'host_player', rating: 1200, ready: true, host: true, joinedAt: Date.now() },
      );
      lobby.members.set(2, { uid: 2, username: 'player_2', rating: 1200, ready: true, host: false, joinedAt: Date.now() });
      (mgr as any).lobbies.set(lobby.id, lobby);

      const startSpy = vi.spyOn(mgr, 'start').mockResolvedValue({ ok: true, gameId: 999 });

      const res = mgr.beginCountdown(lobby.id, 1, 5);
      expect(res.ok).toBe(true);
      expect(lobby.autoCountdown).toBe(5);

      const firstEmit = emitted.find((e) => e.event === 'lobby:countdown');
      expect(firstEmit?.payload.seconds).toBe(5);

      // Advance by 5 seconds
      await vi.advanceTimersByTimeAsync(5000);

      expect(startSpy).toHaveBeenCalledWith(lobby.id, 1);
      vi.useRealTimers();
    });

    it('cancelCountdown stops countdown and unready cancels it too', () => {
      const mgr = new LobbiesManager();
      const emitted: { event: string; payload: any }[] = [];
      (mgr as any).io = {
        to: vi.fn(() => ({
          emit: vi.fn((event: string, payload: any) => {
            emitted.push({ event, payload });
          }),
        })),
      };

      const lobby = new Lobby(
        {
          id: 'CANCEL_TEST',
          code: 'CN001',
          name: 'Стол для отмены',
          mode: 'crazyhouse',
          timeControl: { kind: 'clock', baseMin: 3, incSec: 0 },
          private: false,
          teamMode: 'auto',
        },
        { uid: 1, username: 'host_player', rating: 1200, ready: true, host: true, joinedAt: Date.now() },
      );
      lobby.members.set(2, { uid: 2, username: 'p2', rating: 1200, ready: true, host: false, joinedAt: Date.now() });
      (mgr as any).lobbies.set(lobby.id, lobby);

      mgr.beginCountdown(lobby.id, 1, 5);
      expect(lobby.autoCountdown).toBe(5);

      // Host cancels
      const cancelRes = mgr.cancelCountdown(lobby.id, 1);
      expect(cancelRes.ok).toBe(true);
      expect(lobby.autoCountdown).toBeNull();
      expect(lobby.countdownTimer).toBeNull();

      // Restart countdown and then player 2 unreadies
      mgr.beginCountdown(lobby.id, 1, 5);
      expect(lobby.autoCountdown).toBe(5);
      mgr.setReady(lobby.id, 2, false);
      expect(lobby.autoCountdown).toBeNull();
      expect(lobby.countdownTimer).toBeNull();
    });
  });
});
