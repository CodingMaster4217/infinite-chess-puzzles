import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import {
  buildAnalysis,
  classify,
  formatEval,
  mistakeToPuzzle,
  moveAccuracy,
  parseInfo,
  parsePgn,
  SAMPLE_PGN,
  winPercent,
  type PositionEval,
} from "./analysis";

describe("parsePgn", () => {
  it("parses the sample game with headers and positions", () => {
    const parsed = parsePgn(SAMPLE_PGN);
    expect(parsed.headers.White).toBe("Legal de Kermeur");
    expect(parsed.moves).toHaveLength(13);
    expect(parsed.fens).toHaveLength(14);
    expect(parsed.moves[12].san).toBe("Nd5#");
  });

  it("rejects empty PGN", () => {
    expect(() => parsePgn("")).toThrow();
  });
});

describe("winPercent / classify / accuracy", () => {
  it("matches the Lichess curve landmarks", () => {
    expect(winPercent(0)).toBeCloseTo(50, 5);
    expect(winPercent(100)).toBeGreaterThan(58);
    expect(winPercent(100)).toBeLessThan(60);
    expect(winPercent(-1000)).toBeLessThan(3);
  });

  it("classifies by winning-chances lost", () => {
    expect(classify(0, true)).toBe("best");
    expect(classify(5, false)).toBe("good");
    expect(classify(15, false)).toBe("inaccuracy");
    expect(classify(25, false)).toBe("mistake");
    expect(classify(45, false)).toBe("blunder");
  });

  it("accuracy drops with loss", () => {
    expect(moveAccuracy(0)).toBeGreaterThan(99);
    expect(moveAccuracy(30)).toBeLessThan(30);
    expect(moveAccuracy(100)).toBe(0);
  });
});

describe("parseInfo", () => {
  it("parses cp score and PV from White's perspective", () => {
    const ev = parseInfo("info depth 12 score cp 85 pv e2e4 e7e5 g1f3", "w", "e2e4");
    expect(ev.cpWhite).toBe(85);
    expect(ev.pvUci).toEqual(["e2e4", "e7e5", "g1f3"]);
  });

  it("flips mate score when Black is to move", () => {
    const ev = parseInfo("info depth 12 score mate 3 pv d8h4", "b", "d8h4");
    expect(ev.mateWhite).toBe(-3);
    expect(ev.cpWhite).toBeLessThan(-9000);
    expect(formatEval(ev.cpWhite, ev.mateWhite)).toBe("-#3");
  });
});

describe("buildAnalysis + mistakeToPuzzle", () => {
  it("flags a queen blunder and converts it to a legal puzzle", () => {
    // Black hangs the queen on move 2...Qh4?? after 2.Nf3 (Qxf7# threat aside,
    // use a simple hanging-queen line).
    const pgn = "1. e4 e5 2. Nf3 Qf6 3. Nc3 Qxf3 4. Qxf3";
    const parsed = parsePgn(pgn);
    const evals: PositionEval[] = parsed.fens.map((fen, i) => ({
      cpWhite: i >= 6 ? 900 : 30, // after ...Qxf3?? White is winning
      mateWhite: null,
      bestMoveUci: i === 5 ? "b8c6" : null,
      pvUci: i === 5 ? ["b8c6", "f1c4", "f8c5"] : [],
    }));
    const analysis = buildAnalysis(parsed, evals);
    const blunder = analysis.moves[5]; // 3...Qxf3
    expect(blunder.san).toBe("Qxf3");
    expect(blunder.classification).toBe("blunder");
    expect(blunder.bestMoveSan).toBe("Nc6");
    expect(analysis.counts.b.blunder).toBe(1);

    const puzzle = mistakeToPuzzle(blunder, 1200);
    expect(puzzle).not.toBeNull();
    expect(puzzle!.source).toBe("own-game");
    // Setup = White's 3.Nc3, then best move and reply line, all legal.
    expect(puzzle!.moves[0]).toBe("b1c3");
    expect(puzzle!.moves[1]).toBe("b8c6");
    const chess = new Chess(puzzle!.fen);
    for (const uci of puzzle!.moves) {
      expect(
        chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }),
      ).toBeTruthy();
    }
  });
});
