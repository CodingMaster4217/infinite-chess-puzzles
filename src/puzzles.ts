import { BANDS, bandForRating, type BandId, type Puzzle } from "./types";

export const THEMES: { id: string; label: string }[] = [
  { id: "mix", label: "Mixed" },
  { id: "mateIn1", label: "Mate in 1" },
  { id: "mateIn2", label: "Mate in 2" },
  { id: "mateIn3", label: "Mate in 3" },
  { id: "fork", label: "Forks" },
  { id: "pin", label: "Pins" },
  { id: "skewer", label: "Skewers" },
  { id: "discoveredAttack", label: "Discovered attacks" },
  { id: "hangingPiece", label: "Hanging pieces" },
  { id: "sacrifice", label: "Sacrifices" },
  { id: "endgame", label: "Endgames" },
  { id: "opening", label: "Opening traps" },
];

const shardCache = new Map<BandId, Promise<Puzzle[]>>();

export function loadShard(band: BandId): Promise<Puzzle[]> {
  let cached = shardCache.get(band);
  if (!cached) {
    cached = fetch(`${import.meta.env.BASE_URL}data/${band}.json`).then(async (res) => {
      if (!res.ok) throw new Error(`Could not load puzzle pack (${band}): ${res.status}`);
      return (await res.json()) as Puzzle[];
    });
    shardCache.set(band, cached);
  }
  return cached;
}

export interface PickOptions {
  /** "adaptive" targets puzzles near the player's rating; otherwise a fixed band. */
  mode: "adaptive" | BandId;
  theme: string;
  playerRating: number;
  seen: ReadonlySet<string>;
  /** Fresh puzzles fetched from the Lichess API (hybrid mode). */
  extraPool?: Puzzle[];
  random?: () => number;
}

/**
 * Pick a puzzle from the relevant shard(s). Adaptive mode loads the band the
 * player sits in (plus a neighbour near band edges) and prefers puzzles
 * within ~250 points of the player's rating.
 */
export async function pickPuzzle(opts: PickOptions): Promise<Puzzle> {
  const random = opts.random ?? Math.random;
  const bands: BandId[] =
    opts.mode === "adaptive" ? adaptiveBands(opts.playerRating) : [opts.mode];
  const shards = await Promise.all(bands.map(loadShard));
  const bundled = filterPool(shards.flat(), opts);
  const fresh = filterPool(opts.extraPool ?? [], opts);

  // Hybrid mix: when fresh API puzzles are available, serve them about
  // half the time so the pool keeps renewing without abandoning the packs.
  const pool =
    fresh.length > 0 && (bundled.length === 0 || random() < 0.5) ? fresh : bundled;
  return pool[Math.floor(random() * pool.length)];
}

function filterPool(pool: Puzzle[], opts: PickOptions): Puzzle[] {
  let result = pool;
  if (opts.theme !== "mix") {
    const themed = result.filter((p) => p.themes.includes(opts.theme));
    if (themed.length > 0) result = themed;
    else if (result.length > 0 && result[0].source === "lichess-api") return [];
  }
  const unseen = result.filter((p) => !opts.seen.has(p.id));
  if (unseen.length > 0) result = unseen;
  else if (result.length > 0 && result[0].source === "lichess-api") return [];
  if (opts.mode === "adaptive") {
    const near = result.filter((p) => Math.abs(p.rating - opts.playerRating) <= 250);
    if (near.length > 0) result = near;
  } else {
    const band = BANDS.find((b) => b.id === opts.mode);
    if (band && result.length > 0 && result[0].source === "lichess-api") {
      const inBand = result.filter((p) => p.rating >= band.min && p.rating < band.max);
      if (inBand.length > 0) result = inBand;
      else return [];
    }
  }
  return result;
}

function adaptiveBands(playerRating: number): BandId[] {
  const band = bandForRating(playerRating);
  const idx = BANDS.findIndex((b) => b.id === band.id);
  const bands = [band.id];
  // Near a band edge, also draw from the neighbouring band so the
  // difficulty ramp stays smooth.
  if (playerRating - band.min < 150 && idx > 0) bands.push(BANDS[idx - 1].id);
  if (band.max - playerRating < 150 && idx < BANDS.length - 1) bands.push(BANDS[idx + 1].id);
  return bands;
}

export async function findPuzzle(band: BandId, puzzleId: string): Promise<Puzzle | undefined> {
  const shard = await loadShard(band);
  return shard.find((p) => p.id === puzzleId);
}
