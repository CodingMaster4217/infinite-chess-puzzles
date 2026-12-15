import { Chess, type Move } from "chess.js";
import type { Puzzle } from "./types";

/**
 * Own-game analysis (V1.1): parse a PGN, evaluate every position with
 * Stockfish running in a Web Worker (nothing leaves the browser),
 * classify each move by winning-chances lost (Lichess thresholds), and
 * turn mistakes into review-queue puzzles.
 */

export const SAMPLE_PGN = `[Event "Opera Game"]
[Site "Paris"]
[Date "1858.??.??"]
[White "Paul Morphy"]
[Black "Duke Karl / Count Isouard"]
[Result "1-0"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6
7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7
12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7
16. Qb8+ Nxb8 17. Rd8# 1-0`;

export type Classification = "best" | "good" | "inaccuracy" | "mistake" | "blunder";

export interface PositionEval {
  /** Centipawns from White's perspective (mate scores mapped near ±10000). */
  cpWhite: number;
  /** Mate in N for White (positive) or Black (negative), if forced. */
  mateWhite: number | null;
  bestMoveUci: string | null;
  pvUci: string[];
}

export interface MoveAnalysis {
  ply: number;
  moveNumber: number;
  color: "w" | "b";
  san: string;
  uci: string;
  fenBefore: string;
  fenAfter: string;
  /** Winning chances (0–100) for the mover before/after the move. */
  winBefore: number;
  winAfter: number;
  loss: number;
  classification: Classification;
  bestMoveUci: string | null;
  bestMoveSan: string | null;
  pvUci: string[];
  evalAfterCpWhite: number;
  mateAfterWhite: number | null;
  accuracy: number;
  /** Previous opponent move (setup for puzzle conversion), if any. */
  prevMoveUci: string | null;
  fenBeforePrev: string | null;
}

export interface GameAnalysis {
  headers: Record<string, string>;
  moves: MoveAnalysis[];
  accuracy: { w: number; b: number };
  counts: Record<"w" | "b", Record<Classification, number>>;
}

/** Lichess winning-chances curve from centipawns (mover's perspective). */
export function winPercent(cpMover: number): number {
  const cp = Math.max(-1000, Math.min(1000, cpMover));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

export function classify(loss: number, playedBest: boolean): Classification {
  if (playedBest) return "best";
  if (loss >= 30) return "blunder";
  if (loss >= 20) return "mistake";
  if (loss >= 10) return "inaccuracy";
  return "good";
}

/** Lichess per-move accuracy from winning-chances lost. */
export function moveAccuracy(loss: number): number {
  const acc = 103.1668 * Math.exp(-0.04354 * Math.max(0, loss)) - 3.1669;
  return Math.max(0, Math.min(100, acc));
}

export function formatEval(cpWhite: number, mateWhite: number | null): string {
  if (mateWhite !== null) return mateWhite > 0 ? `#${mateWhite}` : `-#${-mateWhite}`;
  const pawns = cpWhite / 100;
  return `${pawns >= 0 ? "+" : ""}${pawns.toFixed(1)}`;
}

export interface ParsedGame {
  headers: Record<string, string>;
  moves: Move[];
  fens: string[]; // fens[i] = position before move i; last = final position
}

export function parsePgn(pgn: string): ParsedGame {
  const chess = new Chess();
  chess.loadPgn(pgn.trim());
  const moves = chess.history({ verbose: true });
  if (moves.length === 0) throw new Error("No moves found in that PGN.");
  const replay = new Chess();
  // Respect a custom start position if the PGN carries one.
  const fenHeader = chess.header().FEN;
  if (fenHeader) replay.load(fenHeader);
  const fens = [replay.fen()];
  for (const move of moves) {
    replay.move({ from: move.from, to: move.to, promotion: move.promotion });
    fens.push(replay.fen());
  }
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(chess.header())) if (v) headers[k] = v;
  return { headers, moves, fens };
}

function uciOf(move: Move): string {
  return `${move.from}${move.to}${move.promotion ?? ""}`;
}

function sanOf(fen: string, uci: string | null): string | null {
  if (!uci) return null;
  try {
    const chess = new Chess(fen);
    return chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;
  } catch {
    return null;
  }
}

/** Build move analyses from per-position evaluations (pure, testable). */
export function buildAnalysis(parsed: ParsedGame, evals: PositionEval[]): GameAnalysis {
  const moves: MoveAnalysis[] = parsed.moves.map((move, i) => {
    const before = evals[i];
    const after = evals[i + 1];
    const sign = move.color === "w" ? 1 : -1;
    const winBefore = winPercent(sign * before.cpWhite);
    const winAfter = winPercent(sign * after.cpWhite);
    const loss = Math.max(0, winBefore - winAfter);
    const uci = uciOf(move);
    return {
      ply: i,
      moveNumber: Math.floor(i / 2) + 1,
      color: move.color,
      san: move.san,
      uci,
      fenBefore: parsed.fens[i],
      fenAfter: parsed.fens[i + 1],
      winBefore,
      winAfter,
      loss,
      classification: classify(loss, before.bestMoveUci === uci),
      bestMoveUci: before.bestMoveUci,
      bestMoveSan: sanOf(parsed.fens[i], before.bestMoveUci),
      pvUci: before.pvUci,
      evalAfterCpWhite: after.cpWhite,
      mateAfterWhite: after.mateWhite,
      accuracy: moveAccuracy(loss),
      prevMoveUci: i > 0 ? uciOf(parsed.moves[i - 1]) : null,
      fenBeforePrev: i > 0 ? parsed.fens[i - 1] : null,
    };
  });

  const counts: GameAnalysis["counts"] = {
    w: { best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 },
    b: { best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 },
  };
  for (const m of moves) counts[m.color][m.classification]++;
  const avg = (color: "w" | "b") => {
    const own = moves.filter((m) => m.color === color);
    return own.length ? own.reduce((s, m) => s + m.accuracy, 0) / own.length : 0;
  };
  return {
    headers: parsed.headers,
    moves,
    accuracy: { w: avg("w"), b: avg("b") },
    counts,
  };
}

/**
 * Convert a mistake into a review puzzle in the bundled format:
 * fen before the opponent's previous move, moves = [opponent move,
 * best move, engine reply, ...]. Returns null when there is no
 * previous move or the engine line is unusable.
 */
export function mistakeToPuzzle(move: MoveAnalysis, rating: number): Puzzle | null {
  if (!move.prevMoveUci || !move.fenBeforePrev || move.pvUci.length === 0) return null;
  const line = [move.prevMoveUci, ...move.pvUci.slice(0, 5)];
  // Solution must end on a player move.
  if (line.length % 2 === 1) line.pop();
  if (line.length < 2) return null;
  try {
    const chess = new Chess(move.fenBeforePrev);
    for (const uci of line) {
      chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    }
  } catch {
    return null;
  }
  let hash = 0;
  const key = `${move.fenBefore}|${move.bestMoveUci}`;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) | 0;
  return {
    id: `own-${(hash >>> 0).toString(36)}`,
    fen: move.fenBeforePrev,
    moves: line,
    rating: Math.round(rating),
    themes: ["ownGame", move.classification],
    source: "own-game",
  };
}

/** Minimal UCI client for the Stockfish worker. */
export class Engine {
  private worker: Worker | null = null;
  private ready: Promise<void> | null = null;
  private listeners = new Set<(line: string) => void>();

  private ensureWorker(): Worker {
    if (!this.worker) {
      const url = `${import.meta.env.BASE_URL}engine/stockfish-19-lite-single.js`;
      this.worker = new Worker(url);
      this.worker.onmessage = (e: MessageEvent) => {
        const line = String(e.data);
        for (const fn of [...this.listeners]) fn(line);
      };
    }
    return this.worker;
  }

  private send(cmd: string): void {
    this.ensureWorker().postMessage(cmd);
  }

  private waitFor(predicate: (line: string) => boolean, timeoutMs = 30000): Promise<string> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.listeners.delete(handler);
        reject(new Error("Engine timed out — try again."));
      }, timeoutMs);
      const handler = (line: string) => {
        if (predicate(line)) {
          clearTimeout(timer);
          this.listeners.delete(handler);
          resolve(line);
        }
      };
      this.listeners.add(handler);
    });
  }

  async init(): Promise<void> {
    if (!this.ready) {
      this.ready = (async () => {
        this.send("uci");
        await this.waitFor((l) => l === "uciok", 60000);
        this.send("isready");
        await this.waitFor((l) => l === "readyok", 60000);
      })();
    }
    return this.ready;
  }

  async evaluate(fen: string, depth = 12): Promise<PositionEval> {
    await this.init();
    const turn = fen.split(" ")[1] === "b" ? "b" : "w";
    const chess = new Chess(fen);
    if (chess.isCheckmate()) {
      // Side to move is mated.
      const mateWhite = turn === "w" ? -0 : 0;
      return {
        cpWhite: turn === "w" ? -10000 : 10000,
        mateWhite: mateWhite === 0 ? (turn === "w" ? -1 : 1) : mateWhite,
        bestMoveUci: null,
        pvUci: [],
      };
    }
    if (chess.isDraw() || chess.isStalemate()) {
      return { cpWhite: 0, mateWhite: null, bestMoveUci: null, pvUci: [] };
    }
    let lastInfo = "";
    const infoHandler = (line: string) => {
      if (line.startsWith("info depth") && line.includes(" pv ")) lastInfo = line;
    };
    this.listeners.add(infoHandler);
    try {
      this.send(`position fen ${fen}`);
      this.send(`go depth ${depth}`);
      const bestLine = await this.waitFor((l) => l.startsWith("bestmove"), 60000);
      const bestMoveUci = bestLine.split(" ")[1] ?? null;
      return parseInfo(lastInfo, turn, bestMoveUci);
    } finally {
      this.listeners.delete(infoHandler);
    }
  }

  terminate(): void {
    this.worker?.terminate();
    this.worker = null;
    this.ready = null;
  }
}

export function parseInfo(info: string, turn: "w" | "b", bestMoveUci: string | null): PositionEval {
  const sign = turn === "w" ? 1 : -1;
  const cpMatch = info.match(/score cp (-?\d+)/);
  const mateMatch = info.match(/score mate (-?\d+)/);
  const pvMatch = info.match(/ pv (.+)$/);
  const pvUci = pvMatch ? pvMatch[1].trim().split(/\s+/) : bestMoveUci ? [bestMoveUci] : [];
  if (mateMatch) {
    const mate = Number(mateMatch[1]); // for side to move
    return {
      cpWhite: sign * (mate > 0 ? 10000 - mate * 10 : -10000 - mate * 10),
      mateWhite: sign * mate,
      bestMoveUci,
      pvUci,
    };
  }
  return {
    cpWhite: sign * (cpMatch ? Number(cpMatch[1]) : 0),
    mateWhite: null,
    bestMoveUci,
    pvUci,
  };
}

export async function analyzeGame(
  pgn: string,
  opts: {
    depth?: number;
    engine?: Engine;
    onProgress?: (done: number, total: number) => void;
  } = {},
): Promise<GameAnalysis> {
  const parsed = parsePgn(pgn);
  const engine = opts.engine ?? new Engine();
  const evals: PositionEval[] = [];
  for (let i = 0; i < parsed.fens.length; i++) {
    evals.push(await engine.evaluate(parsed.fens[i], opts.depth ?? 12));
    opts.onProgress?.(i + 1, parsed.fens.length);
  }
  return buildAnalysis(parsed, evals);
}
