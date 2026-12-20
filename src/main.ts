import { Chess, type Move, type Square } from "chess.js";
import { cachePuzzles, loadCachedPuzzles } from "./cache";
import { fetchPuzzleBatch } from "./lichess";
import { BoardView } from "./board";
import { findPuzzle, pickPuzzle, THEMES } from "./puzzles";
import { nextReviewInterval, updateRating } from "./rating";
import {
  exportProgress,
  importProgress,
  LocalStorageProgressStore,
  type ProgressStore,
} from "./storage";
import { BANDS, bandForRating, type BandId, type Progress, type Puzzle } from "./types";
import {
  analyzeGame,
  Engine,
  formatEval,
  mistakeToPuzzle,
  SAMPLE_PGN,
  type GameAnalysis,
  type MoveAnalysis,
} from "./analysis";
import { BOT_LEVELS, gameResult, pickBotMove, PlayEngine, type BotLevel } from "./play";
import { OPENINGS, type Opening, type OpeningLine } from "./openings";
import "./style.css";

const store: ProgressStore = new LocalStorageProgressStore();
let progress: Progress = store.load();

type Mode = "adaptive" | BandId;
let mode: Mode = "adaptive";
let theme = "mix";
let reviewing = false;

interface Session {
  puzzle: Puzzle;
  chess: Chess;
  /** Index into puzzle.moves of the next expected player move. */
  nextMoveIdx: number;
  playerColor: "w" | "b";
  failed: boolean;
  hintLevel: number;
  finished: boolean;
  selected: string | null;
  lastMove: { from: string; to: string } | null;
  wrongSquare: string | null;
  hintSquares: Set<string>;
  message: string;
  messageKind: "info" | "good" | "bad";
}

let session: Session | null = null;
let busy = false;

// Hybrid mode state: fresh puzzles fetched from Lichess, cached locally.
let cachedApiPuzzles: Puzzle[] = [];
let fetchingFresh = false;
let nextFetchAllowedAt = 0;

function targetRating(): number {
  if (mode === "adaptive") return progress.rating;
  const band = BANDS.find((b) => b.id === mode);
  if (!band) return progress.rating;
  if (band.id === "beginner") return 800;
  if (band.id === "expert") return 2400;
  return Math.round((band.min + band.max) / 2);
}

function freshUnseenCount(): number {
  const seen = new Set(progress.seen);
  return cachedApiPuzzles.filter(
    (p) => !seen.has(p.id) && (theme === "mix" || p.themes.includes(theme)),
  ).length;
}

function renderOnlineStatus(note?: string): void {
  const el = document.querySelector<HTMLParagraphElement>("#online-status");
  if (!el) return;
  el.textContent = !progress.settings.onlinePuzzles
    ? "Online puzzles off — playing from the bundled 6,000."
    : (note ??
      `Hybrid mode on: ${freshUnseenCount()} fresh Lichess puzzles cached, mixed with the bundled packs.`);
}

/** Top up the fresh-puzzle cache in the background; never blocks play. */
async function ensureFreshPuzzles(): Promise<void> {
  if (!progress.settings.onlinePuzzles || fetchingFresh) return;
  if (Date.now() < nextFetchAllowedAt) return;
  if (freshUnseenCount() >= 20) return;
  fetchingFresh = true;
  try {
    const { puzzles, rateLimited } = await fetchPuzzleBatch(theme, targetRating(), 30);
    if (puzzles.length > 0) {
      await cachePuzzles(puzzles);
      const known = new Set(cachedApiPuzzles.map((p) => p.id));
      cachedApiPuzzles = [...cachedApiPuzzles, ...puzzles.filter((p) => !known.has(p.id))];
      nextFetchAllowedAt = Date.now() + 60_000;
      renderOnlineStatus();
    } else {
      // Offline or rate-limited: keep playing from the packs, retry later.
      nextFetchAllowedAt = Date.now() + (rateLimited ? 5 * 60_000 : 2 * 60_000);
      renderOnlineStatus(
        rateLimited
          ? "Lichess rate-limited fresh puzzles for now — playing from the bundled packs."
          : "Couldn't reach Lichess — playing from the bundled packs.",
      );
    }
  } finally {
    fetchingFresh = false;
  }
}

const app = document.querySelector<HTMLDivElement>("#app")!;
app.innerHTML = `
  <header class="site-header">
    <div>
      <h1>Infinite Chess Puzzles</h1>
      <p class="tagline">Endless tactics at your level. No account — progress stays in your browser.</p>
    </div>
    <div class="rating-card" aria-label="Your puzzle rating">
      <span class="rating-label">Your rating</span>
      <span class="rating-value" id="rating-value">1200</span>
      <span class="rating-delta" id="rating-delta"></span>
    </div>
  </header>

  <nav class="view-nav" aria-label="Main">
    <button type="button" data-view="dashboard" class="active">Dashboard</button>
    <button type="button" data-view="puzzles">Puzzles</button>
    <button type="button" data-view="analyze">Analyze my games</button>
    <button type="button" data-view="play">Play vs bot</button>
    <button type="button" data-view="openings">Openings</button>
  </nav>

  <main class="dashboard" id="view-dashboard">
    <section class="dash-hero">
      <h2>Train tactics. Learn from your own games.</h2>
      <p>
        Infinite Chess Puzzles is a free chess trainer that runs entirely in your
        browser — no account, no server. Solve endless tactics matched to your
        rating, then analyze your own games with Stockfish and turn your mistakes
        into puzzles that come back until you stop making them.
      </p>
      <div class="dash-actions">
        <button type="button" class="primary" id="dash-start-puzzles">Start puzzles →</button>
        <button type="button" id="dash-start-analyze">Analyze my game →</button>
        <button type="button" id="dash-start-play">Play vs bot →</button>
        <button type="button" id="dash-start-openings">Practice openings →</button>
      </div>
    </section>

    <section class="dash-snapshot" aria-label="Your training snapshot">
      <h2>Your training</h2>
      <div class="stats" id="dash-snapshot-stats"></div>
      <p class="dash-stats" id="dash-next-step"></p>
      <div class="dash-actions">
        <button type="button" id="dash-review" hidden>Review due puzzles</button>
        <button type="button" id="dash-sample">Try the sample game</button>
      </div>
    </section>

    <section class="dash-card">
      <h2>♞ Puzzles page</h2>
      <p>6,000 bundled Lichess puzzles plus fresh ones fetched online, served near
      your adaptive rating or in a fixed band. Filter by theme — mates, forks,
      pins, sacrifices, endgames and more. Miss one and it joins your
      spaced-repetition review queue.</p>
      <p class="dash-stats" id="dash-puzzle-stats"></p>
    </section>

    <section class="dash-card">
      <h2>🔍 Analyze page</h2>
      <p>Paste or upload a PGN and Stockfish 19 analyzes it locally — your games
      never leave this browser. See accuracy for both players, every move
      classified from best to blunder, and add your mistakes to the review
      queue as personal puzzles.</p>
      <p class="dash-stats" id="dash-analyze-stats"></p>
    </section>

    <section class="dash-card">
      <h2>🤖 Play vs bot page</h2>
      <p>Play a full game against Stockfish at five strengths — Beginner (800),
      Intermediate (1350), Advanced (1950), Master (2500), and Magnus Carlsen
      (maximum Stockfish). Afterwards, send the game to the Analyze page and
      turn your mistakes into review puzzles.</p>
      <p class="dash-stats" id="dash-play-stats"></p>
    </section>

    <section class="dash-card">
      <h2>📖 Openings page</h2>
      <p>Practice 10 openings as White or Black — Italian, London, Sicilian,
      French and more — each with variations, move-by-move explanations, and
      what to do when your opponent deviates. Learn mode tells you the book
      move; Quiz mode tests your recall.</p>
      <p class="dash-stats" id="dash-openings-stats"></p>
    </section>

    <section class="dash-card">
      <h2>How it works</h2>
      <ol class="dash-steps">
        <li><strong>Solve</strong> puzzles at your level; your rating adapts as you go.</li>
        <li><strong>Review</strong> the ones you miss on a spaced schedule (1–75 days).</li>
        <li><strong>Analyze</strong> your games and queue your own mistakes the same way.</li>
        <li><strong>Play</strong> the bot at your level, then analyze that game too.</li>
      </ol>
    </section>

    <section class="dash-card">
      <h2>Good to know</h2>
      <ul class="dash-list">
        <li>No account — rating, stats and review queue are saved in this browser only.</li>
        <li>Export your progress from Puzzles → Settings before clearing site data or switching devices.</li>
        <li>Click or drag pieces, or play by keyboard (arrow keys + Enter).</li>
        <li>Fresh online puzzles can be turned off in Settings; the bundled packs work offline after load.</li>
      </ul>
    </section>
  </main>

  <main class="layout" id="view-analyze" hidden>
    <section class="board-wrap">
      <div class="board-status" id="analysis-status" role="status" aria-live="polite">
        Paste a PGN, upload one, or load the sample game.
      </div>
      <div id="analysis-board" class="board theme-green" aria-label="Analysis board"></div>
      <div class="board-meta" id="analysis-meta"></div>
    </section>

    <aside class="panel">
      <section class="analyze-box">
        <h2>Your game (PGN)</h2>
        <textarea id="pgn-input" rows="7" placeholder="Paste PGN here, e.g. 1. e4 e5 2. Nf3 Nc6 …" aria-label="PGN input"></textarea>
        <div class="progress-actions">
          <button type="button" id="pgn-upload-btn">Upload .pgn</button>
          <input type="file" id="pgn-file" accept=".pgn,text/plain" hidden />
          <button type="button" id="pgn-sample-btn">Sample game</button>
          <label class="inline">
            Depth
            <select id="depth-select">
              <option value="10">Fast (10)</option>
              <option value="12" selected>Normal (12)</option>
              <option value="14">Deep (14)</option>
            </select>
          </label>
        </div>
        <button type="button" class="primary" id="analyze-btn">Analyze with Stockfish</button>
        <progress id="analysis-progress" max="100" value="0" hidden></progress>
        <p class="fine-print">Analysis runs locally with Stockfish 19 (lite). A typical
        game takes under a minute; your games never leave this browser.</p>
      </section>

      <section class="analyze-results" id="analysis-results" hidden>
        <h2 id="analysis-title">Results</h2>
        <div id="analysis-summary"></div>
        <label class="inline">
          Create puzzles from
          <select id="mistake-color">
            <option value="both">Both players' mistakes</option>
            <option value="w">White's mistakes</option>
            <option value="b">Black's mistakes</option>
          </select>
        </label>
        <button type="button" class="primary" id="add-mistakes-btn">Add mistakes to review queue</button>
        <p class="fine-print" id="add-mistakes-status"></p>
        <div class="move-nav" aria-label="Step through moves">
          <button type="button" id="analysis-first-btn" title="First move">⏮</button>
          <button type="button" id="analysis-prev-btn">◀ Previous</button>
          <span id="analysis-move-counter">No analysis yet</span>
          <button type="button" id="analysis-next-btn">Next ▶</button>
          <button type="button" id="analysis-last-btn" title="Last move">⏭</button>
        </div>
        <div class="move-nav" aria-label="Board perspective">
          <span>Perspective:</span>
          <button type="button" id="analysis-perspective-w" class="active-toggle">White</button>
          <button type="button" id="analysis-perspective-b">Black</button>
        </div>
        <p class="fine-print">Step with Previous/Next, or click any move below to jump to it. The board shows the position before that move, with the engine's best move highlighted.</p>
        <div class="move-list" id="move-list"></div>
      </section>
    </aside>
  </main>

  <main class="layout" id="view-puzzles" hidden>
    <section class="board-wrap">
      <div class="board-status" id="board-status" role="status" aria-live="polite">Loading puzzles…</div>
      <div id="board" class="board theme-green" aria-label="Chess board"></div>
      <div class="board-meta" id="board-meta"></div>
    </section>

    <aside class="panel">
      <div class="controls">
        <label>
          Difficulty
          <select id="mode-select">
            <option value="adaptive">Adaptive (near my rating)</option>
            ${BANDS.map((b) => `<option value="${b.id}">${b.label}</option>`).join("")}
          </select>
        </label>
        <label>
          Theme
          <select id="theme-select">
            ${THEMES.map((t) => `<option value="${t.id}">${t.label}</option>`).join("")}
          </select>
        </label>
      </div>

      <div class="actions">
        <button id="hint-btn" type="button">Hint</button>
        <button id="reveal-btn" type="button">Reveal solution</button>
        <button id="skip-btn" type="button">Skip</button>
        <button id="next-btn" type="button" class="primary" hidden>Next puzzle →</button>
      </div>

      <div class="stats" id="stats"></div>

      <section class="review-box">
        <h2>Review queue</h2>
        <p id="review-summary"></p>
        <button id="review-btn" type="button">Review due puzzles</button>
        <button id="endless-btn" type="button" hidden>Back to endless mode</button>
      </section>

      <section class="settings-box">
        <h2>Settings &amp; progress</h2>
        <label class="inline">
          Board
          <select id="board-theme">
            <option value="green">Green</option>
            <option value="brown">Brown</option>
            <option value="blue">Blue</option>
            <option value="dark">Dark</option>
          </select>
        </label>
        <label class="inline">
          <input type="checkbox" id="sound-toggle" /> Sound
        </label>
        <label class="inline">
          <input type="checkbox" id="online-toggle" /> Fresh puzzles from Lichess (online)
        </label>
        <p class="fine-print" id="online-status"></p>
        <div class="progress-actions">
          <button id="export-btn" type="button">Export progress</button>
          <button id="import-btn" type="button">Import progress</button>
          <input type="file" id="import-file" accept="application/json" hidden />
          <button id="reset-btn" type="button" class="danger">Reset progress</button>
        </div>
        <p class="fine-print">
          Progress is saved in this browser only. Export a backup before clearing site data
          or switching devices.
        </p>
      </section>
    </aside>
  </main>

  <main class="layout" id="view-play" hidden>
    <section class="board-wrap">
      <div class="board-status" id="play-status" role="status" aria-live="polite">Pick a level and start a game.</div>
      <div class="board-frame">
        <div id="play-board" class="board theme-green" aria-label="Play board"></div>
        <div class="game-over" id="play-game-over" hidden role="dialog" aria-label="Game over">
          <div class="game-over-card">
            <h2 id="play-result-title">Game over</h2>
            <p id="play-result-reason"></p>
            <div class="dash-actions">
              <button type="button" class="primary" id="play-over-rematch-btn">Rematch</button>
              <button type="button" id="play-over-analyze-btn">Analyze this game →</button>
              <button type="button" id="play-over-close-btn">View board</button>
            </div>
          </div>
        </div>
      </div>
      <div class="board-meta" id="play-meta"></div>
    </section>
    <aside class="panel">
      <section class="analyze-box">
        <h2>Play vs bot</h2>
        <label>
          Bot level
          <select id="bot-level">
            ${BOT_LEVELS.map((l) => `<option value="${l.id}">${l.label}${l.rating ? ` (${l.rating})` : " (max Stockfish)"}</option>`).join("")}
          </select>
        </label>
        <p class="fine-print" id="bot-blurb"></p>
        <label>
          Play as
          <select id="play-color">
            <option value="w">White</option>
            <option value="b">Black</option>
            <option value="random">Random</option>
          </select>
        </label>
        <div class="actions">
          <button type="button" class="primary" id="play-new-btn">New game</button>
          <button type="button" id="play-takeback-btn">Take back</button>
          <button type="button" id="play-resign-btn">Resign</button>
        </div>
        <div class="actions" id="play-after" hidden>
          <button type="button" class="primary" id="play-analyze-btn">Analyze this game →</button>
          <button type="button" id="play-rematch-btn">Rematch</button>
        </div>
        <p class="fine-print">The bot is Stockfish 19 running in your browser.
        Weaker levels use lower skill, shallower search, and occasional
        suboptimal moves, so ratings are approximate.</p>
      </section>
      <section class="analyze-results">
        <h2>Moves</h2>
        <div class="move-nav" aria-label="Step through moves">
          <button type="button" id="play-first-btn" title="Start position">⏮</button>
          <button type="button" id="play-prev-btn">◀ Previous</button>
          <span id="play-move-counter">Live</span>
          <button type="button" id="play-next-btn">Next ▶</button>
          <button type="button" id="play-live-btn" title="Back to live position">⏭ Live</button>
        </div>
        <p class="fine-print">Step back to review earlier positions, or click a move. Viewing history doesn't affect the game — press Live to return.</p>
        <div class="play-moves" id="play-moves">No moves yet.</div>
      </section>
    </aside>
  </main>

  <main class="layout" id="view-openings" hidden>
    <section class="board-wrap">
      <div class="board-status" id="opening-status" role="status" aria-live="polite">Pick an opening to start.</div>
      <div id="opening-board" class="board theme-green" aria-label="Opening board"></div>
      <div class="board-meta" id="opening-meta"></div>
    </section>
    <aside class="panel">
      <section class="analyze-box">
        <h2>Practice openings</h2>
        <label>
          Play as
          <select id="opening-color">
            <option value="w">White</option>
            <option value="b">Black</option>
          </select>
        </label>
        <label>
          Opening
          <select id="opening-select"></select>
        </label>
        <label>
          Variation
          <select id="opening-line"></select>
        </label>
        <label>
          Mode
          <select id="opening-mode">
            <option value="learn">Learn — tell me the book move</option>
            <option value="quiz">Quiz — test my recall</option>
          </select>
        </label>
        <p class="fine-print" id="opening-plan"></p>
        <div class="actions">
          <button type="button" class="primary" id="opening-restart-btn">Restart line</button>
          <button type="button" id="opening-hint-btn">Hint</button>
          <button type="button" id="opening-playout-btn">Play it out vs bot</button>
        </div>
        <p class="fine-print" id="opening-progress"></p>
      </section>
      <section class="analyze-results">
        <h2>If they deviate…</h2>
        <ul class="dash-list" id="opening-sidelines"></ul>
        <h2>Moves</h2>
        <div class="play-moves" id="opening-moves">No moves yet.</div>
      </section>
    </aside>
  </main>

  <footer class="site-footer">
    <p>
      Puzzles from the <a href="https://database.lichess.org/#puzzles" rel="noopener">Lichess puzzle database</a>
      (CC0), plus fresh puzzles fetched from the Lichess API when online mode is on.
      Piece set: Cburnett. Game analysis and bot play by
      <a href="engine/NOTICE.md" rel="noopener">Stockfish 19</a> (GPLv3), running locally.
      Built with TypeScript, Vite and chess.js.
    </p>
    <p>How it works: find the best move sequence. A wrong move, hint, reveal or skip counts as a
    failed attempt for rating, and the puzzle joins your review queue to come back later.</p>
  </footer>

  <div id="promotion" class="promotion" hidden role="dialog" aria-label="Choose promotion piece"></div>
`;

const boardEl = document.querySelector<HTMLDivElement>("#board")!;
const statusEl = document.querySelector<HTMLDivElement>("#board-status")!;
const metaEl = document.querySelector<HTMLDivElement>("#board-meta")!;
const statsEl = document.querySelector<HTMLDivElement>("#stats")!;
const nextBtn = document.querySelector<HTMLButtonElement>("#next-btn")!;
const reviewSummary = document.querySelector<HTMLParagraphElement>("#review-summary")!;
const reviewBtn = document.querySelector<HTMLButtonElement>("#review-btn")!;
const endlessBtn = document.querySelector<HTMLButtonElement>("#endless-btn")!;

const board = new BoardView(boardEl, {
  canSelect: (sq) => !!session && !session.finished && !busy && pieceColorAt(sq) === session.playerColor,
  onSquare: (sq) => handleSquare(sq),
  onDrop: (from, to) => attemptMove(from, to),
});

function pieceColorAt(sq: string): "w" | "b" | null {
  const piece = session?.chess.get(sq as Square);
  return piece ? piece.color : null;
}

function piecesMap(chess: Chess): Map<string, string> {
  const map = new Map<string, string>();
  for (const row of chess.board()) {
    for (const cell of row) {
      if (cell) map.set(cell.square, `${cell.color}${cell.type.toUpperCase()}`);
    }
  }
  return map;
}

function checkSquare(chess: Chess): string | null {
  if (!chess.inCheck()) return null;
  for (const row of chess.board()) {
    for (const cell of row) {
      if (cell && cell.type === "k" && cell.color === chess.turn()) return cell.square;
    }
  }
  return null;
}

function render(): void {
  if (!session) return;
  const legalTargets = new Set<string>();
  if (session.selected && !session.finished) {
    for (const m of session.chess.moves({ square: session.selected as Square, verbose: true })) {
      legalTargets.add(m.to);
    }
  }
  board.render({
    pieces: piecesMap(session.chess),
    orientation: session.playerColor,
    selected: session.selected,
    legalTargets,
    lastMove: session.lastMove,
    hintSquares: session.hintSquares,
    wrongSquare: session.wrongSquare,
    checkSquare: checkSquare(session.chess),
  });
  statusEl.textContent = session.message;
  statusEl.dataset.kind = session.messageKind;
  const themes = session.puzzle.themes.filter((t) => !["short", "long", "veryLong", "oneMove"].includes(t));
  metaEl.innerHTML =
    `Puzzle <strong>${session.puzzle.id}</strong> · rated <strong>${session.puzzle.rating}</strong>` +
    (reviewing ? ` · <strong>review</strong> (rating unchanged)` : "") +
    (session.puzzle.source === "lichess-api" ? ` · fresh from Lichess` : "") +
    (session.puzzle.source === "own-game" ? ` · from your game` : "") +
    (themes.length ? `<br />Themes: ${themes.map(prettyTheme).join(", ")}` : "");
  nextBtn.hidden = !session.finished;
  renderStats();
}

function prettyTheme(themeId: string): string {
  return THEMES.find((t) => t.id === themeId)?.label ?? themeId.replace(/([A-Z])/g, " $1").toLowerCase();
}

function renderStats(): void {
  const attempts = progress.solved + progress.failed;
  const accuracy = attempts ? Math.round((progress.solved / attempts) * 100) : 0;
  document.querySelector("#rating-value")!.textContent = String(progress.rating);
  statsEl.innerHTML = `
    <div><span>${progress.solved}</span><label>solved</label></div>
    <div><span>${progress.failed}</span><label>failed</label></div>
    <div><span>${accuracy}%</span><label>accuracy</label></div>
    <div><span>${progress.streak}</span><label>streak</label></div>
    <div><span>${progress.bestStreak}</span><label>best streak</label></div>
    <div><span>${progress.seen.length}</span><label>seen</label></div>
  `;
  const now = Date.now();
  const due = progress.review.filter((r) => r.dueAt <= now).length;
  reviewSummary.textContent =
    progress.review.length === 0
      ? "Puzzles you miss or use a hint on land here and come back on a spaced schedule."
      : `${progress.review.length} puzzle${progress.review.length === 1 ? "" : "s"} queued · ${due} due now.`;
  reviewBtn.disabled = progress.review.length === 0;
  endlessBtn.hidden = !reviewing;
  reviewBtn.hidden = reviewing;
}

function save(): void {
  store.save(progress);
}

async function startNextPuzzle(): Promise<void> {
  busy = true;
  statusEl.textContent = "Loading puzzle…";
  try {
    let puzzle: Puzzle | undefined;
    if (reviewing) {
      const item = [...progress.review].sort((a, b) => a.dueAt - b.dueAt)[0];
      if (!item) {
        reviewing = false;
      } else {
        puzzle = item.puzzle ?? (await findPuzzle(item.band, item.puzzleId));
        if (!puzzle) {
          // Puzzle pack changed since it was queued; drop the stale entry.
          progress.review = progress.review.filter((r) => r.puzzleId !== item.puzzleId);
          save();
          return startNextPuzzle();
        }
      }
    }
    if (!puzzle) {
      puzzle = await pickPuzzle({
        mode,
        theme,
        playerRating: progress.rating,
        seen: new Set(progress.seen),
        extraPool: progress.settings.onlinePuzzles ? cachedApiPuzzles : [],
      });
    }
    beginPuzzle(puzzle);
    void ensureFreshPuzzles();
  } catch (err) {
    statusEl.textContent = err instanceof Error ? err.message : "Could not load puzzles.";
    statusEl.dataset.kind = "bad";
  } finally {
    busy = false;
  }
}

function beginPuzzle(puzzle: Puzzle): void {
  const chess = new Chess(puzzle.fen);
  const playerColor = chess.turn() === "w" ? "b" : "w"; // moves[0] is the opponent's
  session = {
    puzzle,
    chess,
    nextMoveIdx: 1,
    playerColor,
    failed: false,
    hintLevel: 0,
    finished: false,
    selected: null,
    lastMove: null,
    wrongSquare: null,
    hintSquares: new Set(),
    message: `${playerColor === "w" ? "White" : "Black"} to move — find the best move.`,
    messageKind: "info",
  };
  render();
  // Play the opponent's setup move after a short pause so the player sees it happen.
  busy = true;
  window.setTimeout(() => {
    if (!session || session.puzzle.id !== puzzle.id) return;
    const setup = applyUci(session.chess, puzzle.moves[0]);
    if (setup) session.lastMove = { from: setup.from, to: setup.to };
    busy = false;
    render();
  }, 500);
}

function applyUci(chess: Chess, uci: string): Move | null {
  try {
    return chess.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci[4] as Move["promotion"],
    });
  } catch {
    return null;
  }
}

function handleSquare(sq: string): void {
  if (!session || session.finished || busy) return;
  if (session.selected && sq !== session.selected) {
    attemptMove(session.selected, sq);
    return;
  }
  session.selected = pieceColorAt(sq) === session.playerColor ? sq : null;
  session.wrongSquare = null;
  render();
}

function attemptMove(from: string, to: string): void {
  if (!session || session.finished || busy) return;
  const legal = session.chess
    .moves({ square: from as Square, verbose: true })
    .filter((m) => m.to === to);
  if (legal.length === 0) {
    if (pieceColorAt(to) === session.playerColor) {
      session.selected = to;
      render();
    }
    return;
  }
  const needsPromotion = legal.some((m) => m.promotion);
  if (needsPromotion) {
    showPromotionPicker(session.playerColor, (piece) => doAttempt(from, to, piece));
    return;
  }
  doAttempt(from, to, undefined);
}

function doAttempt(from: string, to: string, promotion: string | undefined): void {
  if (!session) return;
  const expected = session.puzzle.moves[session.nextMoveIdx];
  const played = `${from}${to}${promotion ?? ""}`;
  const isExpected = played === expected;

  // Accept any alternative move that delivers checkmate.
  const probe = new Chess(session.chess.fen());
  const probeMove = applyUci(probe, played);
  const mates = !!probeMove && probe.isCheckmate();

  if (!isExpected && !mates) {
    session.failed = true;
    session.selected = null;
    session.wrongSquare = to;
    session.message = "Not the best move — try again. (Attempt counts as failed.)";
    session.messageKind = "bad";
    playSound("wrong");
    render();
    return;
  }

  const move = applyUci(session.chess, played);
  if (!move) return;
  session.selected = null;
  session.wrongSquare = null;
  session.hintSquares.clear();
  session.lastMove = { from: move.from, to: move.to };
  playSound(session.chess.inCheck() ? "check" : move.captured ? "capture" : "move");

  const isLast = mates || session.nextMoveIdx >= session.puzzle.moves.length - 1;
  if (isLast) {
    finishPuzzle(true);
    return;
  }

  session.message = "Correct — keep going.";
  session.messageKind = "good";
  session.nextMoveIdx += 2;
  render();

  busy = true;
  window.setTimeout(() => {
    if (!session) return;
    const reply = applyUci(session.chess, session.puzzle.moves[session.nextMoveIdx - 1]);
    if (reply) {
      session.lastMove = { from: reply.from, to: reply.to };
      playSound(session.chess.inCheck() ? "check" : reply.captured ? "capture" : "move");
    }
    busy = false;
    render();
  }, 450);
}

function finishPuzzle(solved: boolean): void {
  if (!session) return;
  session.finished = true;
  const clean = solved && !session.failed && session.hintLevel === 0;
  const puzzle = session.puzzle;

  if (reviewing) {
    const item = progress.review.find((r) => r.puzzleId === puzzle.id);
    if (item) {
      item.reps += 1;
      if (!clean) item.lapses += 1;
      item.intervalDays = nextReviewInterval(item.intervalDays, clean);
      item.dueAt = Date.now() + item.intervalDays * 24 * 60 * 60 * 1000;
    }
    session.message = clean
      ? `Review solved cleanly — next review in ${item?.intervalDays ?? 1} day(s).`
      : "Review finished — it will come back sooner.";
    session.messageKind = clean ? "good" : "info";
  } else {
    const before = progress.rating;
    progress.rating = updateRating(progress.rating, puzzle.rating, clean);
    const delta = progress.rating - before;
    const deltaEl = document.querySelector("#rating-delta")!;
    deltaEl.textContent = `${delta >= 0 ? "+" : ""}${delta}`;
    deltaEl.className = `rating-delta ${delta >= 0 ? "up" : "down"}`;

    if (clean) {
      progress.solved += 1;
      progress.streak += 1;
      progress.bestStreak = Math.max(progress.bestStreak, progress.streak);
    } else {
      progress.failed += 1;
      progress.streak = 0;
      queueForReview(puzzle);
    }
    if (!progress.seen.includes(puzzle.id)) progress.seen.push(puzzle.id);
    for (const t of puzzle.themes) {
      const stat = (progress.themeStats[t] ??= { attempts: 0, solved: 0 });
      stat.attempts += 1;
      if (clean) stat.solved += 1;
    }
    progress.ratingHistory.push({ t: Date.now(), rating: progress.rating });
    session.message = clean
      ? `Solved! Rating ${before} → ${progress.rating}.`
      : solved
        ? `Solved, but the attempt counted as failed. Rating ${before} → ${progress.rating}. Added to review queue.`
        : `Puzzle failed. Rating ${before} → ${progress.rating}. Added to review queue.`;
    session.messageKind = clean ? "good" : "info";
  }
  save();
  render();
}

function queueForReview(puzzle: Puzzle): void {
  if (progress.review.some((r) => r.puzzleId === puzzle.id)) return;
  progress.review.push({
    puzzleId: puzzle.id,
    band: bandForRating(puzzle.rating).id,
    puzzle,
    dueAt: Date.now() + 24 * 60 * 60 * 1000,
    intervalDays: 1,
    reps: 0,
    lapses: 1,
  });
}

function showPromotionPicker(color: "w" | "b", onPick: (piece: string) => void): void {
  const el = document.querySelector<HTMLDivElement>("#promotion")!;
  el.innerHTML = ["q", "r", "b", "n"]
    .map(
      (p) =>
        `<button type="button" data-piece="${p}" aria-label="Promote to ${p}">
           <img src="${import.meta.env.BASE_URL}pieces/${color}${p.toUpperCase()}.svg" alt="" />
         </button>`,
    )
    .join("");
  el.hidden = false;
  el.querySelectorAll<HTMLButtonElement>("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      el.hidden = true;
      onPick(btn.dataset.piece!);
    });
  });
}

let audioCtx: AudioContext | null = null;
function playSound(kind: "move" | "capture" | "check" | "wrong"): void {
  if (!progress.settings.sound) return;
  try {
    audioCtx ??= new AudioContext();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    const freq = { move: 320, capture: 220, check: 520, wrong: 140 }[kind];
    osc.frequency.value = freq;
    osc.type = kind === "wrong" ? "sawtooth" : "sine";
    gain.gain.setValueAtTime(0.08, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.15);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.16);
  } catch {
    /* audio unavailable */
  }
}

// --- Controls ---

document.querySelector<HTMLSelectElement>("#mode-select")!.addEventListener("change", (e) => {
  mode = (e.target as HTMLSelectElement).value as Mode;
  reviewing = false;
  void startNextPuzzle();
});
document.querySelector<HTMLSelectElement>("#theme-select")!.addEventListener("change", (e) => {
  theme = (e.target as HTMLSelectElement).value;
  reviewing = false;
  void startNextPuzzle();
});

document.querySelector("#hint-btn")!.addEventListener("click", () => {
  if (!session || session.finished || busy) return;
  const expected = session.puzzle.moves[session.nextMoveIdx];
  session.hintLevel = Math.min(2, session.hintLevel + 1);
  session.hintSquares = new Set(
    session.hintLevel === 1 ? [expected.slice(0, 2)] : [expected.slice(0, 2), expected.slice(2, 4)],
  );
  session.message =
    session.hintLevel === 1
      ? "Hint: move the highlighted piece. (Attempt counts as failed.)"
      : "Hint: move to the highlighted square. (Attempt counts as failed.)";
  session.messageKind = "info";
  render();
});

document.querySelector("#reveal-btn")!.addEventListener("click", () => {
  if (!session || session.finished || busy) return;
  session.failed = true;
  busy = true;
  const playRest = (): void => {
    if (!session) return;
    if (session.nextMoveIdx >= session.puzzle.moves.length) {
      busy = false;
      finishPuzzle(false);
      return;
    }
    const move = applyUci(session.chess, session.puzzle.moves[session.nextMoveIdx]);
    if (move) session.lastMove = { from: move.from, to: move.to };
    session.nextMoveIdx += 1;
    render();
    window.setTimeout(playRest, 600);
  };
  // nextMoveIdx points at the player's move; reveal plays it and the replies.
  playRest();
});

document.querySelector("#skip-btn")!.addEventListener("click", () => {
  if (!session || session.finished || busy) return;
  session.failed = true;
  finishPuzzle(false);
});

nextBtn.addEventListener("click", () => void startNextPuzzle());

reviewBtn.addEventListener("click", () => {
  reviewing = true;
  void startNextPuzzle();
});
endlessBtn.addEventListener("click", () => {
  reviewing = false;
  void startNextPuzzle();
});

const boardThemeSelect = document.querySelector<HTMLSelectElement>("#board-theme")!;
boardThemeSelect.value = progress.settings.boardTheme;
boardEl.className = `board theme-${progress.settings.boardTheme}`;
boardThemeSelect.addEventListener("change", () => {
  progress.settings.boardTheme = boardThemeSelect.value;
  boardEl.className = `board theme-${boardThemeSelect.value}`;
  analysisBoardEl.className = `board theme-${boardThemeSelect.value}`;
  playBoardEl.className = `board theme-${boardThemeSelect.value}`;
  openingBoardEl.className = `board theme-${boardThemeSelect.value}`;
  save();
});

const soundToggle = document.querySelector<HTMLInputElement>("#sound-toggle")!;
soundToggle.checked = progress.settings.sound;
soundToggle.addEventListener("change", () => {
  progress.settings.sound = soundToggle.checked;
  save();
});

const onlineToggle = document.querySelector<HTMLInputElement>("#online-toggle")!;
onlineToggle.checked = progress.settings.onlinePuzzles;
onlineToggle.addEventListener("change", () => {
  progress.settings.onlinePuzzles = onlineToggle.checked;
  save();
  renderOnlineStatus();
  if (onlineToggle.checked) void ensureFreshPuzzles();
});

document.querySelector("#export-btn")!.addEventListener("click", () => {
  const blob = new Blob([exportProgress(progress)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "infinite-chess-puzzles-progress.json";
  a.click();
  URL.revokeObjectURL(url);
});

const importFile = document.querySelector<HTMLInputElement>("#import-file")!;
document.querySelector("#import-btn")!.addEventListener("click", () => importFile.click());
importFile.addEventListener("change", async () => {
  const file = importFile.files?.[0];
  if (!file) return;
  try {
    progress = importProgress(await file.text());
    save();
    reviewing = false;
    await startNextPuzzle();
    statusEl.textContent = "Progress imported.";
    statusEl.dataset.kind = "good";
  } catch (err) {
    statusEl.textContent = err instanceof Error ? err.message : "Import failed.";
    statusEl.dataset.kind = "bad";
  } finally {
    importFile.value = "";
  }
});

document.querySelector("#reset-btn")!.addEventListener("click", () => {
  if (!window.confirm("Reset rating, stats and review queue? This cannot be undone.")) return;
  store.clear();
  progress = store.load();
  reviewing = false;
  void startNextPuzzle();
});


// --- Views: dashboard / puzzles / analyze ---

type View = "dashboard" | "puzzles" | "analyze" | "play" | "openings";
let puzzleStarted = false;

const analysisBoardEl = document.querySelector<HTMLDivElement>("#analysis-board")!;
analysisBoardEl.className = `board theme-${progress.settings.boardTheme}`;
const analysisBoard = new BoardView(analysisBoardEl, {
  canSelect: () => false,
  onSquare: () => undefined,
  onDrop: () => undefined,
});

function showView(view: View, updateHash = true): void {
  if (updateHash && window.location.hash !== `#/${view}`) {
    history.replaceState(null, "", `#/${view}`);
  }
  window.scrollTo({ top: 0 });
  for (const name of ["dashboard", "puzzles", "analyze", "play", "openings"] as View[]) {
    document.querySelector<HTMLElement>(`#view-${name}`)!.hidden = name !== view;
  }
  document.querySelectorAll<HTMLButtonElement>(".view-nav button").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === view);
  });
  if (view === "dashboard") renderDashboard();
  if (view === "puzzles" && !puzzleStarted) {
    puzzleStarted = true;
    void startNextPuzzle();
  }
  if (view === "analyze" && !lastAnalysis) renderAnalysisPreview(null);
  if (view === "play" && !playStarted) {
    playStarted = true;
    startPlayGame();
  }
  if (view === "openings" && !openingStarted) {
    openingStarted = true;
    startOpeningLine();
  }
}

function renderDashboard(): void {
  const now = Date.now();
  const due = progress.review.filter((r) => r.dueAt <= now).length;
  const attempts = progress.solved + progress.failed;
  const accuracy = attempts ? Math.round((progress.solved / attempts) * 100) : 0;
  document.querySelector("#dash-snapshot-stats")!.innerHTML = `
    <div><span>${progress.rating}</span><label>rating</label></div>
    <div><span>${progress.solved}</span><label>solved</label></div>
    <div><span>${accuracy}%</span><label>accuracy</label></div>
    <div><span>${progress.streak}</span><label>streak</label></div>
    <div><span>${due}</span><label>reviews due</label></div>
    <div><span>${progress.gamesAnalyzed}</span><label>games analyzed</label></div>
  `;
  document.querySelector("#dash-next-step")!.textContent =
    due > 0
      ? `Next step: ${due} review puzzle${due === 1 ? " is" : "s are"} due — clear ${due === 1 ? "it" : "them"} first.`
      : progress.review.length > 0
        ? `Next step: ${progress.review.length} review puzzle${progress.review.length === 1 ? "" : "s"} queued for spaced review — solve a few fresh puzzles meanwhile.`
        : attempts === 0
        ? "Next step: solve your first puzzle, or analyze the sample game to see how it works."
        : progress.gamesAnalyzed === 0
          ? "Next step: analyze one of your games and queue your mistakes as puzzles."
          : "Next step: keep the streak going with a few puzzles at your rating.";
  document.querySelector("#dash-openings-stats")!.textContent = openingProgressSummary();
  document.querySelector("#dash-play-stats")!.textContent =
    "No clock, take-backs allowed — finish a game and analyze it in one click.";
  document.querySelector("#dash-puzzle-stats")!.textContent =
    `${progress.seen.length} puzzles seen · ${progress.review.length} in review queue (${due} due)`;
  const reviewDashBtn = document.querySelector<HTMLButtonElement>("#dash-review")!;
  reviewDashBtn.hidden = progress.review.length === 0;
  reviewDashBtn.textContent = `Review due puzzles (${due} due)`;
  const ownCount = progress.review.filter((r) => r.puzzle?.source === "own-game").length;
  document.querySelector("#dash-analyze-stats")!.textContent =
    progress.gamesAnalyzed > 0
      ? `${progress.gamesAnalyzed} game${progress.gamesAnalyzed === 1 ? "" : "s"} analyzed · ` +
        `${ownCount} puzzle${ownCount === 1 ? "" : "s"} from your games in the review queue.`
      : "No games analyzed yet — try the sample game (Legal's Mate trap).";
}

document.querySelectorAll<HTMLButtonElement>(".view-nav button").forEach((btn) => {
  btn.addEventListener("click", () => showView(btn.dataset.view as View));
});
document.querySelector("#dash-start-puzzles")!.addEventListener("click", () => showView("puzzles"));
document.querySelector("#dash-review")!.addEventListener("click", () => {
  reviewing = true;
  puzzleStarted = false;
  session = null;
  showView("puzzles");
});
document.querySelector("#dash-start-analyze")!.addEventListener("click", () => showView("analyze"));
document.querySelector("#dash-start-play")!.addEventListener("click", () => showView("play"));
document.querySelector("#dash-start-openings")!.addEventListener("click", () => showView("openings"));
document.querySelector("#dash-sample")!.addEventListener("click", () => {
  showView("analyze");
  loadSamplePgn();
});


// --- Play vs bot ---

const playEngine = new PlayEngine();
let playStarted = false;
let playChess = new Chess();
let playPlayerColor: "w" | "b" = "w";
let playLevel: BotLevel = BOT_LEVELS[1];
let playSelected: string | null = null;
let playThinking = false;
let playOver = false;
let playGeneration = 0;
let playViewPly: number | null = null; // null = live position
let playStartFen = new Chess().fen();

const playBoardEl = document.querySelector<HTMLDivElement>("#play-board")!;
playBoardEl.className = `board theme-${progress.settings.boardTheme}`;
const playStatusEl = document.querySelector<HTMLDivElement>("#play-status")!;
const playMetaEl = document.querySelector<HTMLDivElement>("#play-meta")!;
const playMovesEl = document.querySelector<HTMLDivElement>("#play-moves")!;
const botLevelSelect = document.querySelector<HTMLSelectElement>("#bot-level")!;
const playColorSelect = document.querySelector<HTMLSelectElement>("#play-color")!;
botLevelSelect.value = playLevel.id;

const playBoard = new BoardView(playBoardEl, {
  canSelect: (sq) =>
    playViewPly === null && !playOver && !playThinking && playChess.turn() === playPlayerColor &&
    playChess.get(sq as Square)?.color === playPlayerColor &&
    playChess.moves({ square: sq as Square, verbose: true }).length > 0,
  onSquare: (sq) => handlePlaySquare(sq),
  onDrop: (from, to) => attemptPlayMove(from, to),
});

function playResultText(): string | null {
  return gameResult(playChess, playPlayerColor, playLevel.label)?.reason ?? null;
}

function showGameOver(title: string, reason: string): void {
  document.querySelector("#play-result-title")!.textContent = title;
  document.querySelector("#play-result-reason")!.textContent =
    `${reason} Game length: ${Math.ceil(playChess.history().length / 2)} move${playChess.history().length > 2 ? "s" : ""}.`;
  document.querySelector<HTMLElement>("#play-game-over")!.hidden = false;
}
function hideGameOver(): void {
  document.querySelector<HTMLElement>("#play-game-over")!.hidden = true;
}

function playViewChess(): { chess: Chess; lastMove: { from: string; to: string } | null } {
  const history = playChess.history({ verbose: true });
  const ply = playViewPly === null ? history.length : Math.min(playViewPly, history.length);
  const chess = new Chess(playStartFen);
  let lastMove: { from: string; to: string } | null = null;
  for (let i = 0; i < ply; i++) {
    const m = chess.move(history[i].san);
    lastMove = { from: m.from, to: m.to };
  }
  return { chess, lastMove };
}

function renderPlay(): void {
  const history = playChess.history();
  if (playViewPly !== null && playViewPly >= history.length) playViewPly = null;
  const viewing = playViewPly !== null;
  const { chess: viewChess, lastMove: viewLastMove } = playViewChess();
  const legalTargets = new Set<string>();
  if (!viewing && playSelected && !playOver && !playThinking) {
    for (const m of playChess.moves({ square: playSelected as Square, verbose: true })) {
      legalTargets.add(m.to);
    }
  }
  playBoard.render({
    pieces: piecesMap(viewChess),
    orientation: playPlayerColor,
    selected: viewing ? null : playSelected,
    legalTargets,
    lastMove: viewLastMove,
    hintSquares: new Set(),
    wrongSquare: null,
    checkSquare: checkSquare(viewChess),
  });
  const result = playResultText();
  playStatusEl.textContent = viewing
    ? `Viewing ${playViewPly === 0 ? "the start position" : `after ${Math.ceil(playViewPly! / 2)}${playViewPly! % 2 ? "." : "…"} ${history[playViewPly! - 1]}`} — press ⏭ Live to return to the game.`
    : playOver
      ? (result ?? playStatusEl.textContent)
      : playThinking
        ? `${playLevel.label} is thinking…`
        : playChess.turn() === playPlayerColor
          ? `Your move (${playPlayerColor === "w" ? "White" : "Black"})${playChess.inCheck() ? " — you're in check!" : ""}`
          : `${playLevel.label} to move…`;
  playMetaEl.innerHTML =
    `You (${playPlayerColor === "w" ? "White" : "Black"}) vs <strong>${playLevel.label}</strong>` +
    (playLevel.rating ? ` · ~${playLevel.rating}` : " · max Stockfish");
  if (history.length === 0) {
    playMovesEl.textContent = "No moves yet.";
  } else {
    playMovesEl.innerHTML = history.map((san, i) =>
      `${i % 2 === 0 ? `<span class="move-num">${i / 2 + 1}.</span>` : ""}` +
      `<button type="button" class="play-move${(viewing ? playViewPly : history.length) === i + 1 ? " active" : ""}" data-ply="${i + 1}">${san}</button>`,
    ).join(" ");
    playMovesEl.querySelectorAll<HTMLButtonElement>(".play-move").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ply = Number(btn.dataset.ply);
        playViewPly = ply >= history.length ? null : ply;
        playSelected = null;
        renderPlay();
      });
    });
  }
  document.querySelector("#play-move-counter")!.textContent = viewing
    ? `Move ${playViewPly} of ${history.length}`
    : history.length ? `Live · move ${history.length} of ${history.length}` : "Live";
  document.querySelector<HTMLButtonElement>("#play-prev-btn")!.disabled = history.length === 0 || playViewPly === 0;
  document.querySelector<HTMLButtonElement>("#play-first-btn")!.disabled = history.length === 0 || playViewPly === 0;
  document.querySelector<HTMLButtonElement>("#play-next-btn")!.disabled = !viewing;
  document.querySelector<HTMLButtonElement>("#play-live-btn")!.disabled = !viewing;
  document.querySelector<HTMLElement>("#play-after")!.hidden = !playOver;
  document.querySelector<HTMLButtonElement>("#play-resign-btn")!.disabled = playOver;
  document.querySelector<HTMLButtonElement>("#play-takeback-btn")!.disabled =
    viewing || playOver || playThinking || history.length === 0;
}

function finishPlayIfOver(): boolean {
  const result = gameResult(playChess, playPlayerColor, playLevel.label);
  if (!result) return false;
  playOver = true;
  playThinking = false;
  renderPlay();
  showGameOver(result.title, result.reason);
  return true;
}

async function botMove(): Promise<void> {
  const generation = playGeneration;
  playThinking = true;
  renderPlay();
  try {
    const candidates = await playEngine.candidatesFor(playChess.fen(), playLevel);
    if (generation !== playGeneration || playOver) return;
    const legal = playChess.moves({ verbose: true }).map(
      (m) => `${m.from}${m.to}${m.promotion ?? ""}`,
    );
    const uci = pickBotMove(candidates, playLevel, legal);
    const move = playChess.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci[4] as Move["promotion"],
    });
    playSelected = null;
    playSound(move.captured ? "capture" : playChess.inCheck() ? "check" : "move");
  } catch {
    if (generation === playGeneration) {
      playStatusEl.textContent = "The bot engine failed to start — try New game.";
    }
  } finally {
    if (generation === playGeneration) {
      playThinking = false;
      if (!finishPlayIfOver()) renderPlay();
    }
  }
}

function startPlayGame(): void {
  playGeneration++;
  playEngine.stop();
  playLevel = BOT_LEVELS.find((l) => l.id === botLevelSelect.value) ?? BOT_LEVELS[1];
  const colorChoice = playColorSelect.value;
  playPlayerColor =
    colorChoice === "random" ? (Math.random() < 0.5 ? "w" : "b") : (colorChoice as "w" | "b");
  playChess = new Chess();
  playStartFen = playChess.fen();
  playViewPly = null;
  playSelected = null;
  playThinking = false;
  playOver = false;
  hideGameOver();
  document.querySelector("#bot-blurb")!.textContent = playLevel.blurb;
  renderPlay();
  if (playPlayerColor === "b") void botMove();
}

function handlePlaySquare(sq: string): void {
  if (playViewPly !== null || playOver || playThinking || playChess.turn() !== playPlayerColor) return;
  if (playSelected && sq !== playSelected) {
    attemptPlayMove(playSelected, sq);
    return;
  }
  playSelected =
    playChess.get(sq as Square)?.color === playPlayerColor
      ? (playSelected === sq ? null : sq)
      : null;
  renderPlay();
}

function attemptPlayMove(from: string, to: string): void {
  if (playViewPly !== null || playOver || playThinking || playChess.turn() !== playPlayerColor) return;
  const legal = playChess.moves({ square: from as Square, verbose: true })
    .filter((m) => m.to === to);
  if (legal.length === 0) {
    if (playChess.get(to as Square)?.color === playPlayerColor) {
      playSelected = to;
      renderPlay();
    } else {
      playSelected = null;
      renderPlay();
      playSound("wrong");
      const piece = playChess.get(from as Square);
      playStatusEl.textContent = playChess.inCheck()
        ? "Illegal move — you're in check, so your move must get your king out of check."
        : piece?.type === "k"
          ? "Illegal move — your king can't move into check."
          : "Illegal move — that would leave your king in check (the piece may be pinned), or it isn't a legal move for that piece.";
    }
    return;
  }
  const doMove = (promotion?: string) => {
    const move = playChess.move({ from, to, promotion: promotion as Move["promotion"] });
    playSelected = null;
    playSound(move.captured ? "capture" : playChess.inCheck() ? "check" : "move");
    if (!finishPlayIfOver()) {
      renderPlay();
      void botMove();
    }
  };
  if (legal.some((m) => m.promotion)) {
    showPromotionPicker(playPlayerColor, (piece) => doMove(piece));
  } else {
    doMove();
  }
}

botLevelSelect.addEventListener("change", () => {
  const lvl = BOT_LEVELS.find((l) => l.id === botLevelSelect.value);
  if (lvl) document.querySelector("#bot-blurb")!.textContent = lvl.blurb;
});
document.querySelector("#bot-blurb")!.textContent = playLevel.blurb;
document.querySelector("#play-new-btn")!.addEventListener("click", startPlayGame);
document.querySelector("#play-rematch-btn")!.addEventListener("click", startPlayGame);
document.querySelector("#play-over-rematch-btn")!.addEventListener("click", startPlayGame);
document.querySelector("#play-prev-btn")!.addEventListener("click", () => {
  const len = playChess.history().length;
  playViewPly = Math.max(0, (playViewPly ?? len) - 1);
  playSelected = null;
  renderPlay();
});
document.querySelector("#play-next-btn")!.addEventListener("click", () => {
  if (playViewPly === null) return;
  const len = playChess.history().length;
  playViewPly = playViewPly + 1 >= len ? null : playViewPly + 1;
  renderPlay();
});
document.querySelector("#play-first-btn")!.addEventListener("click", () => {
  playViewPly = 0;
  playSelected = null;
  renderPlay();
});
document.querySelector("#play-live-btn")!.addEventListener("click", () => {
  playViewPly = null;
  renderPlay();
});
document.querySelector("#play-over-close-btn")!.addEventListener("click", hideGameOver);
document.querySelector("#play-over-analyze-btn")!.addEventListener("click", () => {
  hideGameOver();
  document.querySelector<HTMLButtonElement>("#play-analyze-btn")!.click();
});
document.querySelector("#play-resign-btn")!.addEventListener("click", () => {
  if (playOver) return;
  playGeneration++;
  playEngine.stop();
  playOver = true;
  playThinking = false;
  renderPlay();
  playStatusEl.textContent = `You resigned — ${playLevel.label} wins. Analyze the game to find where it turned.`;
  showGameOver("You lose", `You resigned — ${playLevel.label} wins.`);
});
document.querySelector("#play-takeback-btn")!.addEventListener("click", () => {
  if (playOver || playThinking) return;
  // Undo bot + player move so it's the player's turn again.
  playChess.undo();
  if (playChess.turn() !== playPlayerColor) playChess.undo();
  playSelected = null;
  renderPlay();
});
document.querySelector("#play-analyze-btn")!.addEventListener("click", () => {
  playChess.setHeader("White", playPlayerColor === "w" ? "You" : playLevel.label);
  playChess.setHeader("Black", playPlayerColor === "b" ? "You" : playLevel.label);
  showView("analyze");
  pgnInput.value = playChess.pgn();
  analysisStatus.textContent = "Your bot game is loaded — press Analyze with Stockfish.";
});


// --- Openings trainer ---

interface OpeningProgressEntry { learnDone: boolean; quizMistakes: number | null }
type OpeningProgress = Record<string, OpeningProgressEntry>;

function loadOpeningProgress(): OpeningProgress {
  try {
    return JSON.parse(localStorage.getItem("icp-openings-progress") ?? "{}") as OpeningProgress;
  } catch { return {}; }
}
function openingProgressSummary(): string {
  const prog = loadOpeningProgress();
  const total = OPENINGS.reduce((n, o) => n + o.lines.length, 0);
  const done = Object.values(prog).filter((e) => e.learnDone).length;
  const quizzed = Object.values(prog).filter((e) => e.quizMistakes !== null).length;
  return done === 0
    ? `${total} lines across 10 openings — start with Learn mode.`
    : `${done}/${total} lines learned · ${quizzed} quizzed.`;
}

let openingStarted = false;
let openingChess = new Chess();
let openingCurrent: Opening = OPENINGS[0];
let openingLine: OpeningLine = OPENINGS[0].lines[0];
let openingPly = 0;
let openingSelected: string | null = null;
let openingLastMove: { from: string; to: string } | null = null;
let openingMistakes = 0;
let openingHints = 0;
let openingDone = false;
let openingBusy = false;
let openingHintSquares = new Set<string>();

const openingBoardEl = document.querySelector<HTMLDivElement>("#opening-board")!;
openingBoardEl.className = `board theme-${progress.settings.boardTheme}`;
const openingStatusEl = document.querySelector<HTMLDivElement>("#opening-status")!;
const openingMetaEl = document.querySelector<HTMLDivElement>("#opening-meta")!;
const openingMovesEl = document.querySelector<HTMLDivElement>("#opening-moves")!;
const openingColorSelect = document.querySelector<HTMLSelectElement>("#opening-color")!;
const openingSelect = document.querySelector<HTMLSelectElement>("#opening-select")!;
const openingLineSelect = document.querySelector<HTMLSelectElement>("#opening-line")!;
const openingModeSelect = document.querySelector<HTMLSelectElement>("#opening-mode")!;

const openingBoard = new BoardView(openingBoardEl, {
  canSelect: (sq) =>
    !openingDone && !openingBusy && openingChess.turn() === openingCurrent.color &&
    openingChess.get(sq as Square)?.color === openingCurrent.color,
  onSquare: (sq) => handleOpeningSquare(sq),
  onDrop: (from, to) => attemptOpeningMove(from, to),
});

function fillOpeningSelects(): void {
  const color = openingColorSelect.value as "w" | "b";
  openingSelect.innerHTML = OPENINGS.filter((o) => o.color === color)
    .map((o) => `<option value="${o.id}">${o.name} (${o.eco})</option>`).join("");
  fillLineSelect();
}
function fillLineSelect(): void {
  const opening = OPENINGS.find((o) => o.id === openingSelect.value) ?? OPENINGS[0];
  const prog = loadOpeningProgress();
  openingLineSelect.innerHTML = opening.lines.map((line, i) => {
    const entry = prog[`${opening.id}:${i}`];
    const mark = entry?.quizMistakes === 0 ? " ★" : entry?.learnDone ? " ✓" : "";
    return `<option value="${i}">${line.name}${mark}</option>`;
  }).join("");
}

function openingBookMove(): { san: string; from: string; to: string } | null {
  const san = openingLine.moves[openingPly];
  if (!san) return null;
  const probe = new Chess(openingChess.fen());
  const move = probe.move(san);
  return { san, from: move.from, to: move.to };
}

function renderOpening(message?: string): void {
  const legalTargets = new Set<string>();
  if (openingSelected && !openingDone && !openingBusy) {
    for (const m of openingChess.moves({ square: openingSelected as Square, verbose: true })) {
      legalTargets.add(m.to);
    }
  }
  openingBoard.render({
    pieces: piecesMap(openingChess),
    orientation: openingCurrent.color,
    selected: openingSelected,
    legalTargets,
    lastMove: openingLastMove,
    hintSquares: openingHintSquares,
    wrongSquare: null,
    checkSquare: checkSquare(openingChess),
  });
  if (message) openingStatusEl.textContent = message;
  openingMetaEl.innerHTML =
    `<strong>${openingCurrent.name}</strong> · ${openingLine.name} · ` +
    `move ${Math.min(openingPly + 1, openingLine.moves.length)}/${openingLine.moves.length}` +
    (openingModeSelect.value === "quiz" ? ` · mistakes ${openingMistakes}` : "");
  const history = openingChess.history();
  openingMovesEl.textContent = history.length
    ? history.map((san, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${san}` : san)).join(" ")
    : "No moves yet.";
  document.querySelector("#opening-plan")!.textContent = openingCurrent.plan;
  document.querySelector("#opening-sidelines")!.innerHTML =
    openingCurrent.sidelines.map((t) => `<li>${t}</li>`).join("");
  document.querySelector("#opening-progress")!.textContent = openingProgressSummary();
}

function promptOpeningMove(prefix = ""): void {
  const book = openingBookMove();
  if (!book) return;
  const note = openingLine.notes[openingPly];
  if (openingModeSelect.value === "learn") {
    openingHintSquares = new Set([book.from, book.to]);
    renderOpening(`${prefix}Play ${book.san}.${note ? ` ${note}` : ""}`);
  } else {
    openingHintSquares = new Set();
    renderOpening(`${prefix}Your move — what's the book move?`);
  }
}

function finishOpeningLine(): void {
  openingDone = true;
  openingHintSquares = new Set();
  const prog = loadOpeningProgress();
  const key = `${openingCurrent.id}:${openingLineSelect.value}`;
  const entry = prog[key] ?? { learnDone: false, quizMistakes: null };
  if (openingModeSelect.value === "learn") entry.learnDone = true;
  else entry.quizMistakes = entry.quizMistakes === null
    ? openingMistakes : Math.min(entry.quizMistakes, openingMistakes);
  prog[key] = entry;
  localStorage.setItem("icp-openings-progress", JSON.stringify(prog));
  fillLineSelect();
  openingLineSelect.value = key.split(":")[1];
  renderOpening(
    openingModeSelect.value === "learn"
      ? `Line complete ✓ Now try it in Quiz mode, or play it out vs the bot.`
      : openingMistakes === 0
        ? `Perfect recall ★ Line complete with no mistakes.`
        : `Line complete with ${openingMistakes} mistake${openingMistakes === 1 ? "" : "s"} — restart to clean it up.`,
  );
}

function advanceOpening(): void {
  if (openingPly >= openingLine.moves.length) { finishOpeningLine(); return; }
  if (openingChess.turn() === openingCurrent.color) { promptOpeningMove(); return; }
  // Opponent's book reply, announced then played.
  const book = openingBookMove()!;
  const note = openingLine.notes[openingPly];
  openingBusy = true;
  openingHintSquares = new Set([book.from, book.to]);
  renderOpening(`Opponent plays ${book.san}.${note ? ` ${note}` : ""}`);
  setTimeout(() => {
    const move = openingChess.move(book.san);
    openingPly++;
    openingLastMove = { from: move.from, to: move.to };
    openingBusy = false;
    playSound(move.captured ? "capture" : "move");
    if (openingPly >= openingLine.moves.length) { finishOpeningLine(); return; }
    promptOpeningMove();
  }, 700);
}

function startOpeningLine(): void {
  openingCurrent = OPENINGS.find((o) => o.id === openingSelect.value) ?? OPENINGS[0];
  openingLine = openingCurrent.lines[Number(openingLineSelect.value) || 0];
  openingChess = new Chess();
  openingPly = 0;
  openingSelected = null;
  openingLastMove = null;
  openingMistakes = 0;
  openingHints = 0;
  openingDone = false;
  openingBusy = false;
  openingHintSquares = new Set();
  renderOpening();
  advanceOpening();
}

function handleOpeningSquare(sq: string): void {
  if (openingDone || openingBusy || openingChess.turn() !== openingCurrent.color) return;
  if (openingSelected && sq !== openingSelected) { attemptOpeningMove(openingSelected, sq); return; }
  openingSelected = openingChess.get(sq as Square)?.color === openingCurrent.color
    ? (openingSelected === sq ? null : sq) : null;
  renderOpening();
}

function attemptOpeningMove(from: string, to: string): void {
  if (openingDone || openingBusy || openingChess.turn() !== openingCurrent.color) return;
  const legal = openingChess.moves({ square: from as Square, verbose: true }).filter((m) => m.to === to);
  if (legal.length === 0) {
    openingSelected = openingChess.get(to as Square)?.color === openingCurrent.color ? to : null;
    renderOpening();
    return;
  }
  const book = openingBookMove()!;
  const played = legal[0];
  if (played.san !== book.san) {
    openingMistakes++;
    openingSelected = null;
    playSound("wrong");
    const note = openingLine.notes[openingPly];
    renderOpening(
      openingModeSelect.value === "learn"
        ? `That's ${played.san} — the book move is ${book.san}.${note ? ` ${note}` : ""} Try again.`
        : `Not the book move (${played.san}). ${openingMistakes >= 2 ? `It's ${book.san}.${note ? ` ${note}` : ""}` : "Think about the plan and try again."}`,
    );
    if (openingModeSelect.value === "learn" || openingMistakes >= 2) {
      openingHintSquares = new Set([book.from, book.to]);
      renderOpening(openingStatusEl.textContent ?? undefined);
    }
    return;
  }
  const move = openingChess.move(book.san);
  openingPly++;
  openingLastMove = { from: move.from, to: move.to };
  openingSelected = null;
  openingHintSquares = new Set();
  playSound(move.captured ? "capture" : "move");
  advanceOpening();
}

openingColorSelect.addEventListener("change", () => { fillOpeningSelects(); startOpeningLine(); });
openingSelect.addEventListener("change", () => { fillLineSelect(); startOpeningLine(); });
openingLineSelect.addEventListener("change", startOpeningLine);
openingModeSelect.addEventListener("change", startOpeningLine);
document.querySelector("#opening-restart-btn")!.addEventListener("click", startOpeningLine);
document.querySelector("#opening-hint-btn")!.addEventListener("click", () => {
  if (openingDone || openingBusy || openingChess.turn() !== openingCurrent.color) return;
  const book = openingBookMove()!;
  openingHints++;
  if (openingModeSelect.value === "quiz") openingMistakes++;
  openingHintSquares = new Set([book.from, book.to]);
  const note = openingLine.notes[openingPly];
  renderOpening(`Hint: play ${book.san}.${note ? ` ${note}` : ""}`);
});
document.querySelector("#opening-playout-btn")!.addEventListener("click", () => {
  playGeneration++;
  playEngine.stop();
  playStarted = true;
  playLevel = BOT_LEVELS[1];
  botLevelSelect.value = playLevel.id;
  playPlayerColor = openingCurrent.color;
  playColorSelect.value = playPlayerColor;
  playChess = new Chess(openingChess.fen());
  playStartFen = playChess.fen();
  playViewPly = null;
  playSelected = null;
  playThinking = false;
  playOver = false;
  hideGameOver();
  showView("play");
  renderPlay();
  playStatusEl.textContent =
    `Playing out the ${openingCurrent.name} (${openingLine.name}) vs Intermediate. ` +
    (playChess.turn() === playPlayerColor ? "Your move." : "Bot to move…");
  if (playChess.turn() !== playPlayerColor) void botMove();
});
fillOpeningSelects();

// --- Own-game analysis ---

const engine = new Engine();
let lastAnalysis: GameAnalysis | null = null;
let analysisSelectedPly: number | null = null;
let analysisPerspective: "w" | "b" =
  localStorage.getItem("icp-analysis-perspective") === "b" ? "b" : "w";
let analyzing = false;

const pgnInput = document.querySelector<HTMLTextAreaElement>("#pgn-input")!;
const analyzeBtn = document.querySelector<HTMLButtonElement>("#analyze-btn")!;
const analysisStatus = document.querySelector<HTMLDivElement>("#analysis-status")!;
const analysisMeta = document.querySelector<HTMLDivElement>("#analysis-meta")!;
const analysisProgress = document.querySelector<HTMLProgressElement>("#analysis-progress")!;

function loadSamplePgn(): void {
  pgnInput.value = SAMPLE_PGN;
  analysisStatus.textContent = "Sample loaded: Legal's Mate trap — spot the blunder. Hit Analyze.";
  analysisStatus.dataset.kind = "info";
}

document.querySelector("#pgn-sample-btn")!.addEventListener("click", loadSamplePgn);
const pgnFile = document.querySelector<HTMLInputElement>("#pgn-file")!;
document.querySelector("#pgn-upload-btn")!.addEventListener("click", () => pgnFile.click());
pgnFile.addEventListener("change", async () => {
  const file = pgnFile.files?.[0];
  if (!file) return;
  pgnInput.value = await file.text();
  analysisStatus.textContent = `Loaded ${file.name}. Hit Analyze.`;
  analysisStatus.dataset.kind = "info";
  pgnFile.value = "";
});

function renderAnalysisPreview(move: MoveAnalysis | null): void {
  if (!move) {
    const chess = new Chess();
    analysisBoard.render({
      pieces: piecesMap(chess),
      orientation: analysisPerspective,
      selected: null,
      legalTargets: new Set(),
      lastMove: null,
      hintSquares: new Set(),
      wrongSquare: null,
      checkSquare: null,
    });
    analysisMeta.textContent = "";
    return;
  }
  const chess = new Chess(move.fenBefore);
  const hintSquares = new Set<string>();
  if (move.bestMoveUci) {
    hintSquares.add(move.bestMoveUci.slice(0, 2));
    hintSquares.add(move.bestMoveUci.slice(2, 4));
  }
  analysisBoard.render({
    pieces: piecesMap(chess),
    orientation: analysisPerspective,
    selected: null,
    legalTargets: new Set(),
    lastMove: null,
    hintSquares,
    wrongSquare: move.uci.slice(2, 4),
    checkSquare: checkSquare(chess),
  });
  const label = `${move.moveNumber}${move.color === "w" ? "." : "…"} ${move.san}`;
  analysisStatus.textContent =
    move.classification === "best"
      ? `${label} — best move.`
      : `${label} — ${move.classification}` +
        (move.bestMoveSan ? `. Best was ${move.bestMoveSan} (highlighted).` : ".");
  analysisStatus.dataset.kind =
    move.classification === "blunder" || move.classification === "mistake"
      ? "bad"
      : move.classification === "best"
        ? "good"
        : "info";
  analysisMeta.innerHTML =
    `Eval after move: <strong>${formatEval(move.evalAfterCpWhite, move.mateAfterWhite)}</strong> · ` +
    `winning chances ${Math.round(move.winBefore)}% → ${Math.round(move.winAfter)}%`;
}

function selectAnalysisMove(ply: number): void {
  if (!lastAnalysis || lastAnalysis.moves.length === 0) return;
  analysisSelectedPly = Math.max(0, Math.min(ply, lastAnalysis.moves.length - 1));
  const list = document.querySelector<HTMLDivElement>("#move-list")!;
  list.querySelectorAll(".move-row").forEach((r) =>
    r.classList.toggle("active", Number((r as HTMLElement).dataset.ply) === analysisSelectedPly));
  const row = list.querySelector<HTMLElement>(`[data-ply="${analysisSelectedPly}"]`);
  if (row) {
    // Keep the selected move visible inside the list only — never scroll the page.
    const top = row.offsetTop - list.offsetTop;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (top + row.offsetHeight > list.scrollTop + list.clientHeight)
      list.scrollTop = top + row.offsetHeight - list.clientHeight;
  }
  renderAnalysisPreview(lastAnalysis.moves[analysisSelectedPly]);
  updateAnalysisNav();
}

function updateAnalysisNav(): void {
  const total = lastAnalysis?.moves.length ?? 0;
  const current = analysisSelectedPly;
  document.querySelector("#analysis-move-counter")!.textContent =
    total === 0 ? "No analysis yet" : `Move ${(current ?? 0) + 1} of ${total}`;
  document.querySelector<HTMLButtonElement>("#analysis-prev-btn")!.disabled = total === 0 || (current ?? 0) <= 0;
  document.querySelector<HTMLButtonElement>("#analysis-first-btn")!.disabled = total === 0 || (current ?? 0) <= 0;
  document.querySelector<HTMLButtonElement>("#analysis-next-btn")!.disabled = total === 0 || (current ?? 0) >= total - 1;
  document.querySelector<HTMLButtonElement>("#analysis-last-btn")!.disabled = total === 0 || (current ?? 0) >= total - 1;
}

function classificationBadge(move: MoveAnalysis): string {
  const symbols: Record<string, string> = {
    best: "★ best",
    good: "good",
    inaccuracy: "?! inaccuracy",
    mistake: "? mistake",
    blunder: "?? blunder",
  };
  return `<span class="badge badge-${move.classification}">${symbols[move.classification]}</span>`;
}

function renderAnalysisResults(analysis: GameAnalysis): void {
  const results = document.querySelector<HTMLElement>("#analysis-results")!;
  results.hidden = false;
  const white = analysis.headers.White ?? "White";
  const black = analysis.headers.Black ?? "Black";
  const result = analysis.headers.Result ?? "";
  document.querySelector("#analysis-title")!.textContent =
    `${white} vs ${black}${result ? ` · ${result}` : ""}`;
  const c = analysis.counts;
  document.querySelector("#analysis-summary")!.innerHTML = `
    <div class="analysis-summary-grid">
      <div><span>${Math.round(analysis.accuracy.w)}%</span><label>${white} accuracy</label>
        <small>${c.w.blunder} blunders · ${c.w.mistake} mistakes · ${c.w.inaccuracy} inaccuracies</small></div>
      <div><span>${Math.round(analysis.accuracy.b)}%</span><label>${black} accuracy</label>
        <small>${c.b.blunder} blunders · ${c.b.mistake} mistakes · ${c.b.inaccuracy} inaccuracies</small></div>
    </div>`;
  const list = document.querySelector<HTMLDivElement>("#move-list")!;
  list.innerHTML = analysis.moves
    .map(
      (m) => `
      <button type="button" class="move-row" data-ply="${m.ply}">
        <span class="move-label">${m.moveNumber}${m.color === "w" ? "." : "…"} ${m.san}</span>
        ${classificationBadge(m)}
        <span class="move-eval">${formatEval(m.evalAfterCpWhite, m.mateAfterWhite)}</span>
        ${m.bestMoveSan && m.classification !== "best" ? `<span class="move-best">best: ${m.bestMoveSan}</span>` : ""}
      </button>`,
    )
    .join("");
  list.querySelectorAll<HTMLButtonElement>(".move-row").forEach((row) => {
    row.addEventListener("click", () => selectAnalysisMove(Number(row.dataset.ply)));
  });
  const firstMistake =
    analysis.moves.find((m) => m.classification === "blunder") ??
    analysis.moves.find((m) => m.classification === "mistake");
  selectAnalysisMove(firstMistake ? firstMistake.ply : 0);
  document.querySelector("#add-mistakes-status")!.textContent = "";
}

function setAnalysisPerspective(color: "w" | "b"): void {
  analysisPerspective = color;
  localStorage.setItem("icp-analysis-perspective", color);
  document.querySelector("#analysis-perspective-w")!.classList.toggle("active-toggle", color === "w");
  document.querySelector("#analysis-perspective-b")!.classList.toggle("active-toggle", color === "b");
  if (lastAnalysis && analysisSelectedPly !== null)
    renderAnalysisPreview(lastAnalysis.moves[analysisSelectedPly]);
  else renderAnalysisPreview(null);
}
document.querySelector("#analysis-perspective-w")!.addEventListener("click", () => setAnalysisPerspective("w"));
document.querySelector("#analysis-perspective-b")!.addEventListener("click", () => setAnalysisPerspective("b"));
setAnalysisPerspective(analysisPerspective);
document.querySelector("#analysis-prev-btn")!.addEventListener("click", () =>
  selectAnalysisMove((analysisSelectedPly ?? 0) - 1));
document.querySelector("#analysis-next-btn")!.addEventListener("click", () =>
  selectAnalysisMove((analysisSelectedPly ?? 0) + 1));
document.querySelector("#analysis-first-btn")!.addEventListener("click", () => selectAnalysisMove(0));
document.querySelector("#analysis-last-btn")!.addEventListener("click", () =>
  selectAnalysisMove((lastAnalysis?.moves.length ?? 1) - 1));

analyzeBtn.addEventListener("click", async () => {
  if (analyzing) return;
  const pgn = pgnInput.value.trim();
  if (!pgn) {
    analysisStatus.textContent = "Paste a PGN first — or load the sample game.";
    analysisStatus.dataset.kind = "bad";
    return;
  }
  analyzing = true;
  analyzeBtn.disabled = true;
  analysisProgress.hidden = false;
  analysisProgress.value = 0;
  analysisStatus.textContent = "Loading Stockfish…";
  analysisStatus.dataset.kind = "info";
  try {
    const depth = Number(document.querySelector<HTMLSelectElement>("#depth-select")!.value);
    lastAnalysis = await analyzeGame(pgn, {
      depth,
      engine,
      onProgress: (done, total) => {
        analysisProgress.value = Math.round((done / total) * 100);
        analysisStatus.textContent = `Analyzing… position ${done} of ${total}`;
      },
    });
    progress.gamesAnalyzed += 1;
    save();
    renderAnalysisResults(lastAnalysis);
    analysisStatus.textContent = "Analysis complete — click any move to inspect it.";
    analysisStatus.dataset.kind = "good";
  } catch (err) {
    analysisStatus.textContent =
      err instanceof Error ? `Could not analyze: ${err.message}` : "Could not analyze that PGN.";
    analysisStatus.dataset.kind = "bad";
  } finally {
    analyzing = false;
    analyzeBtn.disabled = false;
    analysisProgress.hidden = true;
  }
});

document.querySelector("#add-mistakes-btn")!.addEventListener("click", () => {
  if (!lastAnalysis) return;
  const colorFilter = document.querySelector<HTMLSelectElement>("#mistake-color")!.value;
  const candidates = lastAnalysis.moves.filter(
    (m) =>
      (m.classification === "mistake" || m.classification === "blunder") &&
      (colorFilter === "both" || m.color === colorFilter),
  );
  let added = 0;
  let skipped = 0;
  for (const move of candidates) {
    const puzzle = mistakeToPuzzle(move, progress.rating);
    if (!puzzle || progress.review.some((r) => r.puzzleId === puzzle.id)) {
      skipped++;
      continue;
    }
    queueForReview(puzzle);
    added++;
  }
  save();
  renderStats();
  document.querySelector("#add-mistakes-status")!.textContent =
    candidates.length === 0
      ? "No mistakes or blunders in this game for that side — nothing to queue. " +
        "Inaccuracies don't become puzzles."
      : added > 0
        ? `Added ${added} personal puzzle${added === 1 ? "" : "s"} to your review queue` +
          (skipped ? ` (${skipped} already queued or unusable)` : "") +
          `. Find them under Puzzles → Review queue.`
        : "Nothing added — those mistakes are already in your review queue.";
});

renderStats();
renderOnlineStatus();
const initialView = (["puzzles", "analyze", "play", "openings"] as View[]).find(
  (v) => window.location.hash === `#/${v}`,
);
showView(initialView ?? "dashboard", false);
window.addEventListener("hashchange", () => {
  const view = (["dashboard", "puzzles", "analyze", "play", "openings"] as View[]).find(
    (v) => window.location.hash === `#/${v}`,
  );
  if (view) showView(view, false);
});
void (async () => {
  cachedApiPuzzles = await loadCachedPuzzles();
  renderOnlineStatus();
  void ensureFreshPuzzles();
})();
