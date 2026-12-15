import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import { convertApiPuzzle, difficultyForRating, fetchPuzzleBatch } from "./lichess";

// Real response shape captured from the Lichess puzzle batch API.
const fixture = {
  game: {
    pgn: "e4 e6 Bc4 d5 exd5 exd5 Bb3 Nf6 Ne2 Bd6 O-O O-O Re1 c6 d4 Bf5 Bf4 Re8 Bxd6 Qxd6 Nd2 Nbd7 c3 Re7 Ng3 Bg6 Bc2",
  },
  puzzle: {
    id: "dzsxg",
    rating: 1348,
    solution: ["e7e1", "d1e1", "g6c2"],
    themes: ["middlegame", "crushing", "short"],
    initialPly: 26,
  },
};

describe("convertApiPuzzle", () => {
  it("converts an API puzzle to bundled format with a legal line", () => {
    const puzzle = convertApiPuzzle(fixture);
    expect(puzzle).not.toBeNull();
    expect(puzzle!.id).toBe("dzsxg");
    expect(puzzle!.source).toBe("lichess-api");
    // Setup move (Black's ...Bc2 is White's; the opponent move is Bg6-c2 line start)
    expect(puzzle!.moves).toEqual(["b3c2", "e7e1", "d1e1", "g6c2"]);
    const chess = new Chess(puzzle!.fen);
    for (const uci of puzzle!.moves) {
      expect(
        chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }),
      ).toBeTruthy();
    }
  });

  it("rejects malformed entries", () => {
    expect(convertApiPuzzle({})).toBeNull();
    expect(convertApiPuzzle({ game: { pgn: "e4" }, puzzle: { id: "x" } })).toBeNull();
    expect(
      convertApiPuzzle({
        game: { pgn: "e4 e5" },
        puzzle: { id: "x", rating: 1000, solution: ["a1a8"], themes: [], initialPly: 1 },
      }),
    ).toBeNull();
  });
});

describe("difficultyForRating", () => {
  it("maps site ratings onto Lichess difficulty steps", () => {
    expect(difficultyForRating(700)).toBe("easiest");
    expect(difficultyForRating(1100)).toBe("easier");
    expect(difficultyForRating(1500)).toBe("normal");
    expect(difficultyForRating(1900)).toBe("harder");
    expect(difficultyForRating(2400)).toBe("hardest");
  });
});

describe("fetchPuzzleBatch", () => {
  it("returns converted puzzles and handles 429/offline gracefully", async () => {
    const okFetch = async () =>
      new Response(JSON.stringify({ puzzles: [fixture] }), { status: 200 });
    const ok = await fetchPuzzleBatch("mix", 1400, 30, okFetch as typeof fetch);
    expect(ok.puzzles).toHaveLength(1);
    expect(ok.rateLimited).toBe(false);

    const limitedFetch = async () => new Response("", { status: 429 });
    const limited = await fetchPuzzleBatch("mix", 1400, 30, limitedFetch as typeof fetch);
    expect(limited).toEqual({ puzzles: [], rateLimited: true });

    const offlineFetch = async () => {
      throw new Error("offline");
    };
    const offline = await fetchPuzzleBatch("mix", 1400, 30, offlineFetch as typeof fetch);
    expect(offline).toEqual({ puzzles: [], rateLimited: false });
  });
});
