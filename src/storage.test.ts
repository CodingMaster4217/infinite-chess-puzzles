import { describe, expect, it } from "vitest";
import { exportProgress, importProgress, sanitizeProgress } from "./storage";
import { defaultProgress } from "./types";

describe("progress storage", () => {
  it("round-trips export/import", () => {
    const progress = defaultProgress();
    progress.rating = 1450;
    progress.seen = ["abc"];
    const restored = importProgress(exportProgress(progress));
    expect(restored.rating).toBe(1450);
    expect(restored.seen).toEqual(["abc"]);
  });

  it("rejects foreign JSON", () => {
    expect(() => importProgress('{"hello": 1}')).toThrow();
    expect(() => importProgress("not json")).toThrow();
  });

  it("sanitizes malformed saved data to defaults", () => {
    const restored = sanitizeProgress({ version: 1, rating: "high", seen: [1, "ok"] });
    expect(restored.rating).toBe(1200);
    expect(restored.seen).toEqual(["ok"]);
  });
});
