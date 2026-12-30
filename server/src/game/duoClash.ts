import { randomInt } from 'node:crypto';
import { ARMAGEDDON_MS, boardColor, currentBoards } from 'shared';
import type { ClashBoard, ClashBoardId, ClashState, EndReason, PieceType, TimeControl } from 'shared';
import { TeamGame } from './teamGame.js';
import { clockOnMove, clockSnapshot, initClock, startClockFor, type ClockState } from './clock.js';

type Team = 1 | 2;
type Player = { uid: number; team: number; boardIndex: number };
type Move = { from: string; to: string; promotion?: PieceType };
type Result = { result: '1-0' | '0-1'; reason: EndReason; board: number };
type Persist = (fen: string, clocks: [number, number] | null) => Promise<void>;
type Table = { engine: TeamGame; clock: ClockState | null; info: ClashBoard };

function outcome(engine: TeamGame): EndReason | null {
  if (engine.isCheckmate()) return 'checkmate';
  if (engine.isStalemate()) return 'stalemate';
  if (engine.isInsufficientMaterial()) return 'material';
  if (engine.isThreefoldRepetition()) return 'repetition';
  if (engine.isFiftyMoves()) return 'fifty';
  return null;
}

function time(clock: ClockState | null, now: number): [number, number] | null {
  if (!clock) return null;
  const { whiteMs, blackMs } = clockSnapshot(clock, now);
  return [whiteMs, blackMs];
}

function winner(board: ClashBoard): Team | null {
  if (!board.outcome || board.outcome === 'draw') return null;
  return board.outcome === 'w' ? board.whiteTeam : board.whiteTeam === 1 ? 2 : 1;
}

// Board IDs never repeat, including when Armageddon skips the singles final.
// Participants keep their original team and seat throughout the match.
export class DuoClash {
  private tables: Table[] = [];
  private score: [number, number] = [0, 0];
  private stage: ClashState['stage'] = 'duels';
  result: Result | null = null;

  constructor(
    private players: Player[],
    private tc: TimeControl,
    now: number,
    private drawWhite: () => Team = () => randomInt(1, 3) as Team,
  ) {
    this.start(0, players.filter(p => p.boardIndex === 0), 1, now);
    this.start(1, players.filter(p => p.boardIndex === 1), 2, now);
  }

  private start(id: ClashBoardId, players: Player[], whiteTeam: Team, now: number) {
    const engine = new TeamGame();
    const white = players.filter(p => p.team === whiteTeam).map(p => p.uid);
    const black = players.filter(p => p.team !== whiteTeam).map(p => p.uid);
    const base = id === 3 ? { ...initClock(ARMAGEDDON_MS.w, 0), blackMs: ARMAGEDDON_MS.b }
      : this.tc.kind === 'clock' ? initClock(this.tc.baseMin * 60_000, this.tc.incSec * 1000) : null;
    const clock = base && startClockFor(base, 'w', now);
    this.tables.push({ engine, clock, info: {
      id, white, black, whiteTeam, fen: engine.fen(), turn: 'w', mover: white[0],
      active: clock?.active ?? null, clocks: time(clock, now), outcome: null, reason: null, last: null, moves: [],
    } });
  }

  snapshot(now = Date.now()): ClashState {
    return { stage: this.stage, score: [...this.score], boards: this.tables.map(({ info, clock }) =>
      ({ ...info, moves: [...info.moves], clocks: time(clock, now), active: clock?.active ?? null })) };
  }

  hasResultOnBoard() { return this.tables.some(t => !!t.info.outcome); }
  current() { return currentBoards(this.snapshot()); }
  fen(index = 0) { return this.current()[index]?.fen ?? ''; }
  turn() { return this.current()[0].turn; }

  private end(table: Table, side: 'w' | 'b' | 'draw', reason: EndReason, now: number) {
    const b = table.info;
    if (b.outcome || this.result) return;
    if (table.clock) table.clock = { ...table.clock, ...clockSnapshot(table.clock, now), active: null };
    b.mover = null;
    b.reason = reason;
    b.outcome = side;
    const team = winner(b);
    const finish = (t: Team) => {
      this.result = { result: t === 1 ? '1-0' : '0-1', reason, board: b.id };
    };
    if (b.id === 3) {
      // Keep the drawn board result in history, but award the match to Black.
      finish(team ?? (b.whiteTeam === 1 ? 2 : 1));
      return;
    }
    if (b.id === 2) {
      if (team) { finish(team); return; }
    } else {
      if (team) this.score[team - 1]++;
      else { this.score[0] += 0.5; this.score[1] += 0.5; }
      if (!this.tables[0].info.outcome || !this.tables[1].info.outcome) return;
      if (this.score[0] !== this.score[1]) { finish(this.score[0] > this.score[1] ? 1 : 2); return; }
      if (team) {
        const finalists = this.players.filter(p => winner(this.tables[p.boardIndex].info) === p.team);
        this.stage = 'final';
        this.start(2, finalists, this.drawWhite(), now);
        return;
      }
    }
    this.stage = 'armageddon';
    this.start(3, this.players, this.drawWhite(), now);
  }

  checkFlags(now: number): boolean {
    let changed = false;
    for (const t of [...this.tables]) {
      const color = t.clock?.active;
      if (!color || !t.clock) continue;
      const snap = clockSnapshot(t.clock, now);
      if ((color === 'w' ? snap.whiteMs : snap.blackMs) > 0) continue;
      this.end(t, color === 'w' ? 'b' : 'w', 'timeout', now);
      changed = true;
    }
    return changed;
  }

  resign(uid: number, boardId: number | undefined, now: number): boolean {
    const t = this.tables.find(t => t.info.id === boardId && !t.info.outcome);
    if (!t || this.result) return false;
    const side = boardColor(t.info, uid);
    if (!side) return false;
    this.end(t, side === 'w' ? 'b' : 'w', 'resign', now);
    return true;
  }

  // The match manager serializes moves and checks flags before entry. Only publish
  // a position after its move is durable. An unsuccessful write leaves no timer gain.
  async move(uid: number, id: number, data: Move, now: number, persist: Persist): Promise<void> {
    const t = this.tables.find(t => t.info.id === id);
    if (!t || this.result || t.info.mover !== uid) throw new Error('Сейчас не ваш ход');
    const { info: b, engine } = t;
    const side = b.turn;
    const clock = t.clock && clockOnMove(t.clock, side, now).clock;
    const { fen, san } = engine.applyMove(side, engine.currentSlot(), data.from, data.to, data.promotion);
    try {
      await persist(fen, time(clock, now));
    } catch (error) {
      engine.undoLastMove();
      console.error('[Duo Clash] Failed to save move', error);
      throw new Error('Не удалось сохранить ход');
    }
    t.clock = clock;
    b.fen = fen;
    b.last = [data.from, data.to];
    b.turn = engine.turn();
    b.moves.push(san);
    const next = b.turn === 'w' ? b.white : b.black;
    b.mover = next[engine.currentSlot() % next.length];
    const reason = outcome(engine);
    if (reason) this.end(t, reason === 'checkmate' ? side : 'draw', reason, now);
  }
}
