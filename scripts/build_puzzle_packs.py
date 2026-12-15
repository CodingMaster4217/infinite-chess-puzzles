#!/usr/bin/env python3
"""Build the bundled puzzle packs from the Lichess puzzle database (CC0).

Downloads lichess_db_puzzle.csv.zst (or uses a local copy), filters for
well-tested puzzles, and reservoir-samples a fixed number per rating band
into public/data/<band>.json shards that the site lazy-loads.

Usage:
    pip install zstandard
    python3 scripts/build_puzzle_packs.py [--db path/to/lichess_db_puzzle.csv.zst]

The database is released under CC0: https://database.lichess.org/#puzzles
"""

import argparse
import csv
import io
import json
import random
import sys
import urllib.request
from pathlib import Path

DB_URL = "https://database.lichess.org/lichess_db_puzzle.csv.zst"
BANDS = [
    ("beginner", 0, 1000),
    ("easy", 1000, 1400),
    ("medium", 1400, 1800),
    ("hard", 1800, 2200),
    ("expert", 2200, 10_000),
]
PER_BAND = 1200
MIN_PLAYS = 100
MIN_POPULARITY = 80
MAX_RATING_DEVIATION = 120
SEED = 20261214


def band_for(rating: int) -> str:
    for name, lo, hi in BANDS:
        if lo <= rating < hi:
            return name
    return BANDS[-1][0]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", help="Path to a local lichess_db_puzzle.csv.zst")
    parser.add_argument("--out", default="public/data", help="Output directory")
    args = parser.parse_args()

    try:
        import zstandard
    except ImportError:
        print("Missing dependency: pip install zstandard", file=sys.stderr)
        return 1

    if args.db:
        raw = open(args.db, "rb")
    else:
        print(f"Downloading {DB_URL} (~300 MB)…")
        raw = urllib.request.urlopen(DB_URL)  # noqa: S310 - fixed official URL

    rng = random.Random(SEED)
    reservoirs: dict[str, list[dict]] = {name: [] for name, _, _ in BANDS}
    counts: dict[str, int] = {name: 0 for name, _, _ in BANDS}

    stream = zstandard.ZstdDecompressor().stream_reader(raw)
    text = io.TextIOWrapper(stream, encoding="utf-8", newline="")
    reader = csv.DictReader(text)
    for row in reader:
        try:
            rating = int(row["Rating"])
            plays = int(row["NbPlays"])
            popularity = int(row["Popularity"])
            deviation = int(row["RatingDeviation"])
        except (KeyError, ValueError):
            continue
        if plays < MIN_PLAYS or popularity < MIN_POPULARITY or deviation > MAX_RATING_DEVIATION:
            continue
        band = band_for(rating)
        counts[band] += 1
        puzzle = {
            "id": row["PuzzleId"],
            "fen": row["FEN"],
            "moves": row["Moves"].split(),
            "rating": rating,
            "themes": row["Themes"].split(),
        }
        reservoir = reservoirs[band]
        if len(reservoir) < PER_BAND:
            reservoir.append(puzzle)
        else:
            j = rng.randint(0, counts[band] - 1)
            if j < PER_BAND:
                reservoir[j] = puzzle

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    for name, _, _ in BANDS:
        puzzles = sorted(reservoirs[name], key=lambda p: p["rating"])
        path = out_dir / f"{name}.json"
        path.write_text(json.dumps(puzzles, separators=(",", ":")), encoding="utf-8")
        print(f"{name}: {len(puzzles)} puzzles sampled from {counts[name]} eligible "
              f"({path.stat().st_size / 1024:.0f} KiB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
