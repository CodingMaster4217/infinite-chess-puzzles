import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import { OPENINGS } from "./openings";

describe("openings data", () => {
  it("has 10 openings, 5 per colour", () => {
    expect(OPENINGS).toHaveLength(10);
    expect(OPENINGS.filter((o) => o.color === "w")).toHaveLength(5);
    expect(OPENINGS.filter((o) => o.color === "b")).toHaveLength(5);
  });

  it("every line is legal from the start position", () => {
    for (const opening of OPENINGS) {
      expect(opening.lines.length).toBeGreaterThanOrEqual(3);
      for (const line of opening.lines) {
        const chess = new Chess();
        for (const san of line.moves) {
          expect(() => chess.move(san), `${opening.name} / ${line.name}: ${san}`).not.toThrow();
        }
        expect(line.moves.length).toBeGreaterThanOrEqual(14);
        for (const ply of Object.keys(line.notes)) {
          expect(Number(ply)).toBeLessThan(line.moves.length);
        }
      }
    }
  });
});
