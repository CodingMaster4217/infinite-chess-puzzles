import { describe, expect, it } from "vitest";
import { nextReviewInterval, updateRating } from "./rating";

describe("updateRating", () => {
  it("gains more for solving a harder puzzle", () => {
    const easyGain = updateRating(1200, 800, true) - 1200;
    const hardGain = updateRating(1200, 1600, true) - 1200;
    expect(hardGain).toBeGreaterThan(easyGain);
    expect(easyGain).toBeGreaterThan(0);
  });

  it("loses more for failing an easier puzzle", () => {
    const easyLoss = 1200 - updateRating(1200, 800, false);
    const hardLoss = 1200 - updateRating(1200, 1600, false);
    expect(easyLoss).toBeGreaterThan(hardLoss);
    expect(hardLoss).toBeGreaterThan(0);
  });

  it("moves about 16 points against an equal puzzle", () => {
    expect(updateRating(1200, 1200, true)).toBe(1216);
    expect(updateRating(1200, 1200, false)).toBe(1184);
  });
});

describe("nextReviewInterval", () => {
  it("grows on clean solves and resets on failure", () => {
    expect(nextReviewInterval(1, true)).toBe(3);
    expect(nextReviewInterval(7, true)).toBe(16);
    expect(nextReviewInterval(75, true)).toBe(75);
    expect(nextReviewInterval(35, false)).toBe(1);
  });
});
