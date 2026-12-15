/** Elo-style update of the player's puzzle rating against a puzzle's rating. */
export function updateRating(playerRating: number, puzzleRating: number, solved: boolean): number {
  const k = 32;
  const expected = 1 / (1 + Math.pow(10, (puzzleRating - playerRating) / 400));
  const score = solved ? 1 : 0;
  const next = playerRating + k * (score - expected);
  return Math.round(Math.min(3500, Math.max(100, next)));
}

/** Spaced-repetition intervals (days) for the review queue. */
export const REVIEW_INTERVALS = [1, 3, 7, 16, 35, 75];

export function nextReviewInterval(currentIntervalDays: number, solvedClean: boolean): number {
  if (!solvedClean) return REVIEW_INTERVALS[0];
  const idx = REVIEW_INTERVALS.findIndex((d) => d > currentIntervalDays);
  return idx === -1 ? REVIEW_INTERVALS[REVIEW_INTERVALS.length - 1] : REVIEW_INTERVALS[idx];
}
