import { Chess } from "chess.js";
import type { Puzzle } from "./types";

/**
 * Hybrid mode: fetch fresh puzzles from the Lichess puzzle batch API.
 * The bundled packs remain the instant/offline base; API puzzles are
 * cached locally and mixed in. Any failure (offline, rate limit, bad
 * payload) resolves to an empty list so play continues from the packs.
 *
 * API: GET https://lichess.org/api/puzzle/batch/{angle}?nb=1..50&difficulty=...
 * Difficulty is relative to a Lichess account rating; anonymous requests
 * cluster around 1500, so we map the player's site rating onto the five
 * difficulty steps and filter by actual puzzle rating when selecting.
 */

export type LichessDifficulty = "easiest" | "easier" | "normal" | "harder" | "hardest";

export function difficultyForRating(targetRating: number): LichessDifficulty {
  if (targetRating <= 900) return "easiest";
  if (targetRating <= 1200) return "easier";
  if (targetRating <= 1700) return "normal";
  if (targetRating <= 2000) return "harder";
  return "hardest";
}

interface ApiPuzzleEntry {
  game?: { pgn?: string };
  puzzle?: {
    id?: string;
    rating?: number;
    themes?: string[];
    solution?: string[];
    initialPly?: number;
  };
}

/**
 * Convert a Lichess API puzzle to our format. The API gives the full game
 * PGN plus `initialPly`: the position after that many half-moves, followed
 * by the opponent's setup move (the game's next move) and the solution.
 * That matches the bundled format: fen before the setup move, then
 * moves[0] = setup, moves[1..] = solution.
 */
export function convertApiPuzzle(entry: ApiPuzzleEntry): Puzzle | null {
  const p = entry.puzzle;
  const pgn = entry.game?.pgn;
  if (!p?.id || typeof p.rating !== "number" || !Array.isArray(p.solution) || !pgn) return null;
  if (typeof p.initialPly !== "number" || p.solution.length === 0) return null;
  try {
    const game = new Chess();
    game.loadPgn(pgn);
    const history = game.history({ verbose: true });
    const setup = history[p.initialPly];
    if (!setup) return null;
    const chess = new Chess();
    for (let i = 0; i < p.initialPly; i++) {
      const m = history[i];
      chess.move({ from: m.from, to: m.to, promotion: m.promotion });
    }
    const fen = chess.fen();
    const setupUci = `${setup.from}${setup.to}${setup.promotion ?? ""}`;
    const moves = [setupUci, ...p.solution];
    // Validate the whole line is legal before trusting it.
    const probe = new Chess(fen);
    for (const uci of moves) {
      probe.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    }
    return {
      id: p.id,
      fen,
      moves,
      rating: p.rating,
      themes: Array.isArray(p.themes) ? p.themes : [],
      source: "lichess-api",
    };
  } catch {
    return null;
  }
}

export interface FetchBatchResult {
  puzzles: Puzzle[];
  /** True when Lichess rate-limited us (HTTP 429): back off longer. */
  rateLimited: boolean;
}

export async function fetchPuzzleBatch(
  theme: string,
  targetRating: number,
  nb = 30,
  fetchFn: typeof fetch = fetch,
): Promise<FetchBatchResult> {
  const angle = theme === "mix" ? "mix" : theme;
  const url =
    `https://lichess.org/api/puzzle/batch/${encodeURIComponent(angle)}` +
    `?nb=${nb}&difficulty=${difficultyForRating(targetRating)}`;
  try {
    const res = await fetchFn(url, { headers: { Accept: "application/json" } });
    if (res.status === 429) return { puzzles: [], rateLimited: true };
    if (!res.ok) return { puzzles: [], rateLimited: false };
    const data = (await res.json()) as { puzzles?: ApiPuzzleEntry[] };
    const puzzles = (data.puzzles ?? [])
      .map(convertApiPuzzle)
      .filter((p): p is Puzzle => p !== null);
    return { puzzles, rateLimited: false };
  } catch {
    return { puzzles: [], rateLimited: false };
  }
}
