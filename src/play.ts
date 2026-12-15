// Play-vs-bot levels and move selection.
//
// Stockfish at full strength is far above any human, so weaker levels are
// simulated the way chess sites do it: lower Skill Level, shallower search,
// and — for the weakest levels — sometimes picking a suboptimal move from
// the engine's MultiPV candidate list (weighted by how much worse it is).
// Ratings are approximate targets, not measured Elo.

export interface BotLevel {
  id: string;
  label: string;
  rating: number | null; // null = maximum strength
  skill: number; // Stockfish "Skill Level" 0-20
  depth: number;
  movetimeMs: number;
  multiPv: number;
  /** Softmax temperature in centipawns for picking among candidates; 0 = always best. */
  temperatureCp: number;
  /** Chance of a purely random legal move (beginner blunders). */
  randomMoveChance: number;
  blurb: string;
}

export const BOT_LEVELS: BotLevel[] = [
  {
    id: "beginner",
    label: "Beginner",
    rating: 800,
    skill: 0,
    depth: 6,
    movetimeMs: 300,
    multiPv: 8,
    temperatureCp: 200,
    randomMoveChance: 0.1,
    blurb: "Hangs pieces sometimes. Good for your first wins.",
  },
  {
    id: "intermediate",
    label: "Intermediate",
    rating: 1350,
    skill: 5,
    depth: 9,
    movetimeMs: 500,
    multiPv: 5,
    temperatureCp: 90,
    randomMoveChance: 0.02,
    blurb: "Solid club-player tactics, still makes mistakes.",
  },
  {
    id: "advanced",
    label: "Advanced",
    rating: 1950,
    skill: 12,
    depth: 12,
    movetimeMs: 900,
    multiPv: 3,
    temperatureCp: 40,
    randomMoveChance: 0,
    blurb: "Strong and consistent. Punishes loose moves.",
  },
  {
    id: "master",
    label: "Master",
    rating: 2500,
    skill: 18,
    depth: 15,
    movetimeMs: 1500,
    multiPv: 1,
    temperatureCp: 0,
    randomMoveChance: 0,
    blurb: "Nearly flawless. Bring your best preparation.",
  },
  {
    id: "magnus",
    label: "Magnus Carlsen",
    rating: null,
    skill: 20,
    depth: 22,
    movetimeMs: 3000,
    multiPv: 1,
    temperatureCp: 0,
    randomMoveChance: 0,
    blurb: "Maximum Stockfish. Stronger than any human who has lived.",
  },
];

export interface CandidateMove {
  uci: string;
  /** Centipawns from the mover's perspective; mate scores mapped near ±10000. */
  cp: number;
}

/** Parse one UCI `info ... multipv N ... score cp X ... pv move ...` line. */
export function parseMultiPvLine(
  line: string,
): { multiPv: number; candidate: CandidateMove } | null {
  if (!line.startsWith("info ")) return null;
  const pvMatch = line.match(/\bpv ([a-h][1-8][a-h][1-8][qrbn]?)/);
  if (!pvMatch) return null;
  const multiPv = Number(line.match(/\bmultipv (\d+)/)?.[1] ?? 1);
  const cpMatch = line.match(/\bscore cp (-?\d+)/);
  const mateMatch = line.match(/\bscore mate (-?\d+)/);
  let cp: number;
  if (mateMatch) {
    const mate = Number(mateMatch[1]);
    cp = mate > 0 ? 10000 - mate * 10 : -10000 - mate * 10;
  } else if (cpMatch) {
    cp = Number(cpMatch[1]);
  } else {
    return null;
  }
  return { multiPv, candidate: { uci: pvMatch[1], cp } };
}

/**
 * Pick a move from engine candidates for a level. Candidates need not be
 * sorted. With temperature 0 (or a single candidate) the best move wins;
 * otherwise softmax over centipawn loss, so worse moves are possible but
 * rarer the worse they are. `rng` is injectable for tests.
 */
export function pickBotMove(
  candidates: CandidateMove[],
  level: BotLevel,
  legalUci: string[],
  rng: () => number = Math.random,
): string {
  if (legalUci.length === 0) throw new Error("No legal moves");
  if (rng() < level.randomMoveChance) {
    return legalUci[Math.floor(rng() * legalUci.length)];
  }
  const usable = candidates.filter((c) => legalUci.includes(c.uci));
  if (usable.length === 0) return legalUci[0];
  const best = Math.max(...usable.map((c) => c.cp));
  if (level.temperatureCp <= 0 || usable.length === 1) {
    return usable.find((c) => c.cp === best)!.uci;
  }
  const weights = usable.map((c) =>
    Math.exp(-(best - c.cp) / level.temperatureCp),
  );
  const total = weights.reduce((a, b) => a + b, 0);
  let roll = rng() * total;
  for (let i = 0; i < usable.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return usable[i].uci;
  }
  return usable[usable.length - 1].uci;
}

/** Minimal UCI client for bot play, separate from the analysis engine. */
export class PlayEngine {
  private worker: Worker | null = null;
  private ready: Promise<void> | null = null;
  private searchResolve: ((candidates: CandidateMove[]) => void) | null = null;
  private candidates = new Map<number, CandidateMove>();

  private ensureWorker(): Promise<void> {
    if (this.ready) return this.ready;
    this.worker = new Worker(
      `${import.meta.env.BASE_URL}engine/stockfish-19-lite-single.js`,
    );
    this.worker.onmessage = (e: MessageEvent) => this.onLine(String(e.data));
    this.ready = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error("Stockfish did not start in time")),
        60_000,
      );
      this.initResolve = () => {
        clearTimeout(timer);
        resolve();
      };
      this.send("uci");
    });
    return this.ready;
  }

  private initResolve: (() => void) | null = null;
  private uciOk = false;

  private send(cmd: string): void {
    this.worker?.postMessage(cmd);
  }

  private onLine(line: string): void {
    if (line === "uciok" && !this.uciOk) {
      this.uciOk = true;
      this.send("isready");
      return;
    }
    if (line === "readyok" && this.initResolve) {
      const resolve = this.initResolve;
      this.initResolve = null;
      resolve();
      return;
    }
    const parsed = parseMultiPvLine(line);
    if (parsed && this.searchResolve) {
      this.candidates.set(parsed.multiPv, parsed.candidate);
      return;
    }
    if (line.startsWith("bestmove") && this.searchResolve) {
      const best = line.split(/\s+/)[1];
      const resolve = this.searchResolve;
      this.searchResolve = null;
      const list = [...this.candidates.values()];
      if (best && best !== "(none)" && !list.some((c) => c.uci === best)) {
        list.push({ uci: best, cp: 0 });
      }
      resolve(list);
    }
  }

  /** Ask the engine for candidate moves in `fen` at the given level. */
  async candidatesFor(fen: string, level: BotLevel): Promise<CandidateMove[]> {
    await this.ensureWorker();
    if (this.searchResolve) this.send("stop");
    this.candidates.clear();
    this.send(`setoption name Skill Level value ${level.skill}`);
    this.send(`setoption name MultiPV value ${level.multiPv}`);
    this.send(`position fen ${fen}`);
    const result = new Promise<CandidateMove[]>((resolve) => {
      this.searchResolve = resolve;
    });
    this.send(`go depth ${level.depth} movetime ${level.movetimeMs}`);
    return result;
  }

  stop(): void {
    if (this.searchResolve) this.send("stop");
  }
}

export interface GameResult {
  outcome: "win" | "loss" | "draw";
  title: string;
  reason: string;
}

/** Result of a finished game from the human player's perspective, or null. */
export function gameResult(
  chess: { isCheckmate(): boolean; isStalemate(): boolean; isDraw(): boolean;
           isThreefoldRepetition(): boolean; isInsufficientMaterial(): boolean;
           turn(): "w" | "b" },
  playerColor: "w" | "b",
  botLabel: string,
): GameResult | null {
  if (chess.isCheckmate()) {
    return chess.turn() === playerColor
      ? { outcome: "loss", title: "You lose", reason: `Checkmate — ${botLabel} wins.` }
      : { outcome: "win", title: "You win! 🎉", reason: `Checkmate — you beat ${botLabel}.` };
  }
  if (chess.isStalemate()) return { outcome: "draw", title: "Draw", reason: "Stalemate — no legal moves, but not in check." };
  if (chess.isThreefoldRepetition()) return { outcome: "draw", title: "Draw", reason: "Threefold repetition." };
  if (chess.isInsufficientMaterial()) return { outcome: "draw", title: "Draw", reason: "Insufficient material to checkmate." };
  if (chess.isDraw()) return { outcome: "draw", title: "Draw", reason: "Draw by the fifty-move rule." };
  return null;
}
