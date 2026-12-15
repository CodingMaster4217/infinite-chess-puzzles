import { describe, expect, it } from "vitest";
import { BOT_LEVELS, parseMultiPvLine, pickBotMove } from "./play";

const level = (id: string) => BOT_LEVELS.find((l) => l.id === id)!;

describe("bot levels", () => {
  it("has the five requested levels in order", () => {
    expect(BOT_LEVELS.map((l) => [l.label, l.rating])).toEqual([
      ["Beginner", 800],
      ["Intermediate", 1350],
      ["Advanced", 1950],
      ["Master", 2500],
      ["Magnus Carlsen", null],
    ]);
  });

  it("strength settings increase with level", () => {
    for (let i = 1; i < BOT_LEVELS.length; i++) {
      expect(BOT_LEVELS[i].skill).toBeGreaterThan(BOT_LEVELS[i - 1].skill);
      expect(BOT_LEVELS[i].depth).toBeGreaterThan(BOT_LEVELS[i - 1].depth);
      expect(BOT_LEVELS[i].temperatureCp).toBeLessThanOrEqual(
        BOT_LEVELS[i - 1].temperatureCp,
      );
    }
    expect(level("magnus").skill).toBe(20);
    expect(level("magnus").temperatureCp).toBe(0);
  });
});

describe("parseMultiPvLine", () => {
  it("parses cp lines", () => {
    expect(
      parseMultiPvLine(
        "info depth 12 seldepth 18 multipv 2 score cp 35 nodes 123 pv d2d4 d7d5",
      ),
    ).toEqual({ multiPv: 2, candidate: { uci: "d2d4", cp: 35 } });
  });

  it("maps mate scores near ±10000", () => {
    expect(
      parseMultiPvLine("info depth 9 multipv 1 score mate 3 pv a1a8")?.candidate.cp,
    ).toBe(9970);
    expect(
      parseMultiPvLine("info depth 9 multipv 1 score mate -2 pv a1a8")?.candidate.cp,
    ).toBe(-9980);
  });

  it("ignores non-info and pv-less lines", () => {
    expect(parseMultiPvLine("bestmove e2e4")).toBeNull();
    expect(parseMultiPvLine("info depth 5 score cp 10")).toBeNull();
  });
});

describe("pickBotMove", () => {
  const candidates = [
    { uci: "e2e4", cp: 30 },
    { uci: "d2d4", cp: 10 },
    { uci: "a2a3", cp: -400 },
  ];
  const legal = ["e2e4", "d2d4", "a2a3", "g1f3"];

  it("master and magnus always play the best move", () => {
    for (const id of ["master", "magnus"]) {
      expect(pickBotMove(candidates, level(id), legal, () => 0.99)).toBe("e2e4");
    }
  });

  it("beginner sometimes picks worse moves but stays legal", () => {
    const picks = new Set<string>();
    let seed = 42;
    const rng = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (let i = 0; i < 200; i++) {
      picks.add(pickBotMove(candidates, level("beginner"), legal, rng));
    }
    expect(picks.size).toBeGreaterThan(1);
    for (const p of picks) expect(legal).toContain(p);
  });

  it("falls back to a legal move with no candidates", () => {
    expect(pickBotMove([], level("advanced"), legal, () => 0.5)).toBe("e2e4");
  });
});
