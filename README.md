# Infinite Chess Puzzles

Endless chess puzzles at your level — a static site with no account and no
server. Your rating, stats and review queue live in your browser.

**Play:** https://codingmaster4217.github.io/infinite-chess-puzzles/

## Features

- **6,000 bundled puzzles** sampled from the [Lichess puzzle database](https://database.lichess.org/#puzzles)
  (CC0), split into lazy-loaded packs by rating band: Beginner (<1000),
  Easy (1000–1400), Medium (1400–1800), Hard (1800–2200), Expert (2200+).
- **Hybrid fresh puzzles** — when online, the site also fetches batches of
  new puzzles from the Lichess puzzle API, caches them in IndexedDB, and
  mixes them with the bundled packs (toggleable in settings; falls back to
  the packs when offline or rate-limited).
- **Adaptive rating** — an Elo-style puzzle rating that serves puzzles near
  your level, or pick a fixed difficulty band.
- **Theme filter** — mate in 1/2/3, forks, pins, skewers, discovered attacks,
  hanging pieces, sacrifices, endgames, opening traps.
- **Honest attempts** — a wrong move, hint, reveal or skip counts as a failed
  attempt for rating, but you can keep trying until you find the line.
  Alternative checkmating moves are accepted.
- **Spaced-repetition review queue** — missed puzzles come back after
  1, 3, 7, 16, 35 and 75 days.
- **Click or drag** to move, keyboard navigation with arrow keys + Enter,
  promotion picker, board themes, optional sound.
- **Export/import progress** as JSON for backup or moving between devices.

## Roadmap

- **V1.1 — own-game analysis:** paste/upload a PGN, analyse it locally with an
  in-browser engine, and turn your blunders into personal puzzles.
- **V2 — training hub:** daily plan, weakness dashboard, concept cards,
  coordinates/notation drills, endgame trainer.
- **V3 — opening repertoire trainer.**
- **V4 — strategy/judgement drills and play-outs.**

## Develop

```bash
npm install
npm run dev     # local dev server
npm test        # unit + puzzle-pack validation tests
npm run build   # static build into dist/
```

Regenerate the puzzle packs from the Lichess database (~300 MB download):

```bash
pip install zstandard
python3 scripts/build_puzzle_packs.py
```

## Tech

TypeScript + Vite + [chess.js](https://github.com/jhlywa/chess.js), custom
board UI, `localStorage` persistence behind a small storage interface (so a
future desktop build can swap in SQLite). Deployed to GitHub Pages by GitHub
Actions on every push to `main`.

## Credits & licence

- Puzzle data: Lichess puzzle database, released under **CC0**.
- Piece set: Cburnett by Colin M. L. Burnett.
- Code licence: to be decided.
