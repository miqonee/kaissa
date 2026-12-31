import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../src/ratings/service.js', async importOriginal => ({
  ...await importOriginal<typeof import('../src/ratings/service.js')>(),
  loadPlayerRatings: vi.fn(async players => players),
}));
import { LobbiesManager, TableAdmissionError } from '../src/lobby/lobbies.js';
import { loadPlayerRatings } from '../src/ratings/service.js';
import { prisma } from '../src/prisma.js';
import type { CreateLobbyPayload } from 'shared';

const data: CreateLobbyPayload = { name: 'Private fixture', mode: 'crazyhouse', private: true, timeControl: { kind: 'none', baseMin: 0, incSec: 0 } };
const player = (uid: number) => ({ uid, username: 'Synthetic' + uid, rating: 1200, isGuest: true });
const revision = (m: LobbiesManager, uid: number) => {
  const state = m.myTable(uid, false).state;
  return 'revision' in state ? state.revision : '';
};
beforeEach(() => { vi.useFakeTimers(); vi.spyOn(prisma.game, 'findUnique').mockResolvedValue({ analyticsPublic: false } as never); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe('single authoritative waiting seat', () => {
  it('leaves the old seat intact after a failed switch and rejects stale credentials', () => {
    const m = new LobbiesManager();
    const own = m.create(player(1), data).lobby;
    const full = m.create(player(2), { ...data, private: false }).lobby;
    expect(m.join(full, player(3)).ok).toBe(true);
    const rev = revision(m, 1);
    expect(() => m.create(player(1), data)).toThrow(TableAdmissionError);
    expect(m.join(full, player(1), rev).ok).toBe(false);
    expect(revision(m, 1)).toBe(rev);
    expect(full.members.has(1)).toBe(false);
    m.leave(full.id, 3);
    expect(m.join(full, player(1), rev)).toEqual({ ok: true });
    expect(own.members.has(1)).toBe(false);
    expect(revision(m, 1)).not.toBe(rev);
    expect(m.leaveMyTable(1, rev)).toBe(false);
  });

  it('requires a private invitation for nonmembers and exposes only action flags', () => {
    const m = new LobbiesManager();
    const { lobby, code } = m.create(player(1), data);
    expect(m.join(lobby, player(2))).toMatchObject({ ok: false, code: 'forbidden' });
    expect(m.join(lobby, player(2), undefined, code).ok).toBe(true);
    expect(m.join(lobby, player(2)).ok).toBe(true);
    const snap = m.myTable(2, false);
    expect(snap).toEqual({ state: { phase: 'waiting', revision: expect.any(String) }, canReady: true, ownReady: false });
    expect(m.readyMyTable(2, revision(m, 2), true)).toBe(true);
    expect(m.myTable(2, false).ownReady).toBe(true);
  });

  it('never starts a player who leaves while loading the final roster', async () => {
    const m = new LobbiesManager(), createGame = vi.fn();
    (m as any).games = { createGame, activeGameOf: () => null };
    const { lobby, code } = m.create(player(1), data);
    m.join(lobby, player(2), undefined, code);
    m.setReady(lobby.id, 2, true);
    let resolve!: () => void;
    vi.mocked(loadPlayerRatings).mockImplementationOnce(players => new Promise(finish => { resolve = () => finish(players); }));
    const starting = m.start(lobby.id, 1);
    expect(m.myTable(2, false).state.phase).toBe('starting');
    expect(m.leaveMyTable(2, revision(m, 2))).toBe(true);
    resolve();
    expect((await starting).ok).toBe(false);
    expect(createGame).not.toHaveBeenCalled();
    expect(m.myTable(2, false)).toEqual({ state: { phase: 'none' } });
  });

  it('does not restore a stale member or squeeze a changed roster during a mode switch', async () => {
    const m = new LobbiesManager();
    const { lobby, code } = m.create(player(1), { ...data, mode: 'team' });
    m.join(lobby, player(2), undefined, code);
    const old = revision(m, 2);
    let resolve!: () => void;
    vi.mocked(loadPlayerRatings).mockImplementationOnce(players => new Promise(finish => { resolve = () => finish(players); }));
    const changing = m.setMode(lobby.id, 1, 'crazyhouse');
    m.leave(lobby.id, 2);
    m.join(lobby, player(2), undefined, code);
    const joinedAgain = revision(m, 2);
    m.join(lobby, player(3), undefined, code);
    resolve();
    expect((await changing).ok).toBe(false);
    expect(lobby.mode).toBe('team');
    expect(lobby.members.size).toBe(3);
    expect(revision(m, 2)).toBe(joinedAgain);
    expect(m.leaveMyTable(2, old)).toBe(false);
  });

  it('does not mutate the team setup on unrecognized values', () => {
    const m = new LobbiesManager();
    const { lobby } = m.create(player(1), { ...data, mode: 'team', teamMode: 'manual' });
    m.setTeamMode(lobby.id, 1, 'unknown' as never);
    m.setTeamChoice(lobby.id, 1, 5 as never);
    expect(lobby.teamMode).toBe('manual');
    expect(lobby.members.get(1)?.teamChoice).toBeUndefined();
    m.setTeamChoice(lobby.id, 1, 1);
    expect(lobby.members.get(1)?.teamChoice).toBe(1);
  });

  it('keeps one canonical invitation-only rematch with a human counter', async () => {
    const m = new LobbiesManager();
    const players = [player(1), player(2), { ...player(90), isBot: true }, { ...player(91), isBot: true }];
    const opts = { gameId: 42, mode: 'team' as const, timeControl: data.timeControl };
    const original = m.create(player(1), data).lobby;
    const prev = revision(m, 1);
    await expect(m.rematch(1, players, opts)).rejects.toMatchObject({ admission: { code: 'waiting' } });
    const results = await Promise.all([m.rematch(1, players, {...opts, replace: prev}), m.rematch(2, players, opts)]);
    const next = m.getById(results[0]!.lobbyId)!;
    expect(results[1]?.lobbyId).toBe(next.id);
    expect(original.members.has(1)).toBe(false);
    expect(next.private).toBe(true);
    expect(m.publicList()).not.toContain(next);
    expect(m.join(next, player(3), undefined, next.code)).toMatchObject({ ok: false, code: 'forbidden' });
    expect(m.rematchProgress(42, 2, 2, 2)).toEqual({ phase: 'waiting', joined: 2, total: 2, bots: 2, selfJoined: true });
    m.kick(next.id, 1, 90);
    expect(next.members.has(90)).toBe(true);
    expect((await m.addBot(next.id, 1)).ok).toBe(false);
    expect(m.leaveMyTable(2, revision(m, 2))).toBe(true);
    expect(m.rematchProgress(42, 2, 2, 2)).toMatchObject({ joined: 1, selfJoined: false });
  });
});
