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

  <main class="layout">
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

  <footer class="site-footer">
    <p>
      Puzzles from the <a href="https://database.lichess.org/#puzzles" rel="noopener">Lichess puzzle database</a>
      (CC0), plus fresh puzzles fetched from the Lichess API when online mode is on.
      Piece set: Cburnett. Built with TypeScript, Vite and chess.js.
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

renderStats();
renderOnlineStatus();
void (async () => {
  cachedApiPuzzles = await loadCachedPuzzles();
  renderOnlineStatus();
  await startNextPuzzle();
})();
