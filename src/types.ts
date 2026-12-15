export interface Puzzle {
  id: string;
  fen: string;
  /** UCI moves. moves[0] is the opponent's setup move; the player plays moves[1], moves[3], ... */
  moves: string[];
  rating: number;
  themes: string[];
  source?: "bundled" | "lichess-api" | "own-game";
}

export type BandId = "beginner" | "easy" | "medium" | "hard" | "expert";

export interface Band {
  id: BandId;
  label: string;
  min: number;
  max: number; // exclusive
}

export const BANDS: Band[] = [
  { id: "beginner", label: "Beginner (<1000)", min: 0, max: 1000 },
  { id: "easy", label: "Easy (1000–1400)", min: 1000, max: 1400 },
  { id: "medium", label: "Medium (1400–1800)", min: 1400, max: 1800 },
  { id: "hard", label: "Hard (1800–2200)", min: 1800, max: 2200 },
  { id: "expert", label: "Expert (2200+)", min: 2200, max: Number.POSITIVE_INFINITY },
];

export function bandForRating(rating: number): Band {
  return BANDS.find((b) => rating >= b.min && rating < b.max) ?? BANDS[BANDS.length - 1];
}

export interface ReviewItem {
  puzzleId: string;
  band: BandId;
  /** Full puzzle copy, so API-fetched puzzles review offline. Older saves may lack it. */
  puzzle?: Puzzle;
  dueAt: number; // epoch ms
  intervalDays: number;
  reps: number;
  lapses: number;
}

export interface ThemeStat {
  attempts: number;
  solved: number;
}

export interface Progress {
  version: 1;
  rating: number;
  solved: number;
  failed: number;
  streak: number;
  bestStreak: number;
  seen: string[];
  review: ReviewItem[];
  themeStats: Record<string, ThemeStat>;
  ratingHistory: { t: number; rating: number }[];
  gamesAnalyzed: number;
  settings: {
    sound: boolean;
    boardTheme: string;
    onlinePuzzles: boolean;
  };
}

export function defaultProgress(): Progress {
  return {
    version: 1,
    rating: 1200,
    solved: 0,
    failed: 0,
    streak: 0,
    bestStreak: 0,
    seen: [],
    review: [],
    themeStats: {},
    ratingHistory: [],
    gamesAnalyzed: 0,
    settings: { sound: true, boardTheme: "green", onlinePuzzles: true },
  };
}
