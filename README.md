# Infinite Chess Puzzles

Endless chess puzzles at your level, analysis of your own games, and games against a bot — a
static site with no account and no server. A simple dashboard lets you jump
into puzzles or upload a game to analyze. Your rating, stats and review
queue live in your browser.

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
- **Own-game analysis (V1.1)** — paste or upload a PGN (or try the built-in
  sample, Legal's Mate trap) and Stockfish 19 analyzes it entirely in your
  browser: per-player accuracy, best/good/inaccuracy/mistake/blunder
  classification by winning-chances lost, click any move to see the position
  and the engine's best move, and add your mistakes to the review queue as
  personal puzzles. Your games never leave your device.

- **Play vs bot** — full games against Stockfish at five strengths:
  Beginner (~800), Intermediate (~1350), Advanced (~1950), Master (~2500),
  and Magnus Carlsen (maximum Stockfish). Play White, Black, or random;
  take-backs and resign included, and a finished game can be sent straight
  to the Analyze page. Weaker levels use lower engine skill, shallower
  search, and occasional suboptimal moves, so ratings are approximate.

- **Openings trainer** — practice 10 openings as White or Black (Italian,
  Ruy Lopez, London, Queen's Gambit, Vienna; Sicilian, French, Caro-Kann,
  King's Indian, Scandinavian), 3 variations each with move-by-move
  explanations and deviation guidance. Learn mode tells you the book move;
  Quiz mode tests recall; progress is saved, and any line can be played out
  against the bot.

## Roadmap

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
future desktop build can swap in SQLite). Game analysis uses the
[Stockfish.js](https://github.com/nmrugg/stockfish.js) 19 lite single-threaded
WebAssembly build in a Web Worker — see `public/engine/NOTICE.md`. The engine
`.wasm` is fetched at build time by `scripts/fetch-engine.mjs` (pinned
version, SHA-256 verified) because snapshot pushes cannot carry binaries.
Deployed to GitHub Pages by GitHub Actions on every push to `main`.

## Credits & licence

- Puzzle data: Lichess puzzle database, released under **CC0**.
- Piece set: Cburnett by Colin M. L. Burnett.
- Engine: Stockfish © its contributors, WebAssembly port Stockfish.js
  © Chess.com, LLC — **GPLv3**, used unmodified; full licence in
  `public/engine/Copying.txt`, source links in `public/engine/NOTICE.md`.
- Site code licence: to be decided.
