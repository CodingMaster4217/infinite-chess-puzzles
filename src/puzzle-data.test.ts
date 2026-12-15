import { readFileSync } from "node:fs";
import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import { BANDS, type Puzzle } from "./types";

describe("bundled puzzle packs", () => {
  for (const band of BANDS) {
    it(`${band.id} pack is valid and every solution line is legal`, () => {
      const puzzles = JSON.parse(
        readFileSync(new URL(`../public/data/${band.id}.json`, import.meta.url), "utf-8"),
      ) as Puzzle[];
      expect(puzzles.length).toBeGreaterThan(500);
      const ids = new Set<string>();
      for (const puzzle of puzzles) {
        expect(ids.has(puzzle.id)).toBe(false);
        ids.add(puzzle.id);
        expect(puzzle.rating).toBeGreaterThanOrEqual(band.min);
        expect(puzzle.rating).toBeLessThan(band.max);
        expect(puzzle.moves.length).toBeGreaterThanOrEqual(2);
        const chess = new Chess(puzzle.fen);
        for (const uci of puzzle.moves) {
          const move = chess.move({
            from: uci.slice(0, 2),
            to: uci.slice(2, 4),
            promotion: uci[4],
          });
          expect(move, `${puzzle.id} move ${uci}`).toBeTruthy();
        }
      }
    });
  }
});
