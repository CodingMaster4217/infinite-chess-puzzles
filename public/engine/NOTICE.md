# Stockfish engine notice

Game analysis on this site runs **Stockfish 19 (lite, single-threaded
WebAssembly build)** entirely in your browser. No game data leaves your
device.

- Engine: Stockfish, © T. Romstad, M. Costalba, J. Kiiski, G. Linscott and
  other contributors — https://github.com/official-stockfish/Stockfish
- WebAssembly port: Stockfish.js 19.0.2, © Chess.com, LLC —
  https://github.com/nmrugg/stockfish.js
- Licence: GNU General Public License v3.0. The full licence text is in
  `Copying.txt` next to this file. The engine is used unmodified; its
  complete corresponding source is available from the repositories above
  (Stockfish.js release v19.0.2, built from the Stockfish source at the
  matching tag).
- Files: `stockfish-19-lite-single.js` (vendored) and
  `stockfish-19-lite-single.wasm` (fetched at build time from the pinned
  `stockfish@19.0.2` npm package and SHA-256 verified — see
  `scripts/fetch-engine.mjs` in the site repository).
