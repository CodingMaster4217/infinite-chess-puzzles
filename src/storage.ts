import { defaultProgress, type Progress } from "./types";

/**
 * Storage sits behind a small interface so a future desktop build
 * (e.g. Tauri + SQLite) can swap the backend without touching game logic.
 */
export interface ProgressStore {
  load(): Progress;
  save(progress: Progress): void;
  clear(): void;
}

const KEY = "infinite-chess-puzzles:progress:v1";

export class LocalStorageProgressStore implements ProgressStore {
  load(): Progress {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return defaultProgress();
      return sanitizeProgress(JSON.parse(raw));
    } catch {
      return defaultProgress();
    }
  }

  save(progress: Progress): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(progress));
    } catch {
      // Storage full or unavailable (private mode): progress simply won't persist.
    }
  }

  clear(): void {
    try {
      localStorage.removeItem(KEY);
    } catch {
      /* ignore */
    }
  }
}

export function sanitizeProgress(value: unknown): Progress {
  const base = defaultProgress();
  if (!value || typeof value !== "object") return base;
  const v = value as Partial<Progress>;
  if (v.version !== 1) return base;
  return {
    version: 1,
    rating: finiteOr(v.rating, base.rating),
    solved: finiteOr(v.solved, 0),
    failed: finiteOr(v.failed, 0),
    streak: finiteOr(v.streak, 0),
    bestStreak: finiteOr(v.bestStreak, 0),
    seen: Array.isArray(v.seen) ? v.seen.filter((s): s is string => typeof s === "string") : [],
    review: Array.isArray(v.review)
      ? v.review.filter(
          (r): r is Progress["review"][number] =>
            !!r && typeof r === "object" && typeof r.puzzleId === "string" && typeof r.dueAt === "number",
        )
      : [],
    themeStats:
      v.themeStats && typeof v.themeStats === "object" ? (v.themeStats as Progress["themeStats"]) : {},
    ratingHistory: Array.isArray(v.ratingHistory)
      ? v.ratingHistory.filter(
          (h): h is { t: number; rating: number } =>
            !!h && typeof h === "object" && typeof h.t === "number" && typeof h.rating === "number",
        )
      : [],
    gamesAnalyzed: finiteOr(v.gamesAnalyzed, 0),
    settings: {
      sound: v.settings?.sound !== false,
      boardTheme: typeof v.settings?.boardTheme === "string" ? v.settings.boardTheme : "green",
      onlinePuzzles: v.settings?.onlinePuzzles !== false,
    },
  };
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function exportProgress(progress: Progress): string {
  return JSON.stringify(progress, null, 2);
}

export function importProgress(json: string): Progress {
  const parsed: unknown = JSON.parse(json);
  const progress = sanitizeProgress(parsed);
  if (!parsed || typeof parsed !== "object" || (parsed as Partial<Progress>).version !== 1) {
    throw new Error("That file doesn't look like an Infinite Chess Puzzles progress export.");
  }
  return progress;
}
