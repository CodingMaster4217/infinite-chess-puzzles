export interface BoardRenderState {
  /** Map of square (e.g. "e4") to piece code (e.g. "wP", "bQ"). */
  pieces: Map<string, string>;
  orientation: "w" | "b";
  selected: string | null;
  legalTargets: ReadonlySet<string>;
  lastMove: { from: string; to: string } | null;
  hintSquares: ReadonlySet<string>;
  wrongSquare: string | null;
  checkSquare: string | null;
}

export interface BoardCallbacks {
  canSelect(square: string): boolean;
  onSquare(square: string): void;
  onDrop(from: string, to: string): void;
}

const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"];

export class BoardView {
  private root: HTMLElement;
  private callbacks: BoardCallbacks;
  private state: BoardRenderState | null = null;
  private drag: { from: string; ghost: HTMLImageElement; moved: boolean } | null = null;
  private suppressClick = false;

  constructor(root: HTMLElement, callbacks: BoardCallbacks) {
    this.root = root;
    this.callbacks = callbacks;
    root.addEventListener("click", (e) => {
      if (this.suppressClick) {
        this.suppressClick = false;
        return;
      }
      const sq = squareFromEvent(e);
      if (sq) this.callbacks.onSquare(sq);
    });
    root.addEventListener("pointerdown", (e) => this.onPointerDown(e));
    root.addEventListener("pointermove", (e) => this.onPointerMove(e));
    root.addEventListener("pointerup", (e) => this.onPointerUp(e));
    root.addEventListener("keydown", (e) => this.onKeyDown(e));
  }

  render(state: BoardRenderState): void {
    this.state = state;
    const ranks = state.orientation === "w" ? [8, 7, 6, 5, 4, 3, 2, 1] : [1, 2, 3, 4, 5, 6, 7, 8];
    const files = state.orientation === "w" ? FILES : [...FILES].reverse();
    const html: string[] = [];
    for (const rank of ranks) {
      for (const file of files) {
        const sq = `${file}${rank}`;
        const dark = (FILES.indexOf(file) + rank) % 2 === 0;
        const classes = ["square", dark ? "dark" : "light"];
        if (state.lastMove && (state.lastMove.from === sq || state.lastMove.to === sq)) classes.push("last-move");
        if (state.selected === sq) classes.push("selected");
        if (state.hintSquares.has(sq)) classes.push("hint");
        if (state.wrongSquare === sq) classes.push("wrong");
        if (state.checkSquare === sq) classes.push("in-check");
        const piece = state.pieces.get(sq);
        const target = state.legalTargets.has(sq);
        html.push(
          `<button type="button" class="${classes.join(" ")}" data-square="${sq}" aria-label="${sq}${piece ? ` ${pieceName(piece)}` : ""}">` +
            (file === files[0] ? `<span class="coord rank-coord">${rank}</span>` : "") +
            (rank === ranks[7] ? `<span class="coord file-coord">${file}</span>` : "") +
            (target ? `<span class="${piece ? "capture-ring" : "target-dot"}"></span>` : "") +
            (piece
              ? `<img class="piece" src="${import.meta.env.BASE_URL}pieces/${piece}.svg" alt="" draggable="false" />`
              : "") +
            `</button>`,
        );
      }
    }
    this.root.innerHTML = html.join("");
  }

  private onPointerDown(e: PointerEvent): void {
    const sq = squareFromEvent(e);
    if (!sq || !this.state?.pieces.has(sq) || !this.callbacks.canSelect(sq)) return;
    const piece = this.state.pieces.get(sq)!;
    const ghost = document.createElement("img");
    ghost.src = `${import.meta.env.BASE_URL}pieces/${piece}.svg`;
    ghost.className = "drag-ghost";
    ghost.style.display = "none";
    document.body.appendChild(ghost);
    this.drag = { from: sq, ghost, moved: false };
  }

  private onPointerMove(e: PointerEvent): void {
    if (!this.drag) return;
    const size = this.root.clientWidth / 8;
    this.drag.moved = true;
    this.drag.ghost.style.display = "block";
    this.drag.ghost.style.width = `${size}px`;
    this.drag.ghost.style.height = `${size}px`;
    this.drag.ghost.style.left = `${e.clientX - size / 2}px`;
    this.drag.ghost.style.top = `${e.clientY - size / 2}px`;
  }

  private onPointerUp(e: PointerEvent): void {
    if (!this.drag) return;
    const { from, ghost, moved } = this.drag;
    ghost.remove();
    this.drag = null;
    if (!moved) return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const to = el?.closest<HTMLElement>("[data-square]")?.dataset.square;
    this.suppressClick = true;
    if (to && to !== from) this.callbacks.onDrop(from, to);
  }

  private onKeyDown(e: KeyboardEvent): void {
    const current = (e.target as HTMLElement).closest<HTMLElement>("[data-square]")?.dataset.square;
    if (!current || !this.state) return;
    const fileIdx = FILES.indexOf(current[0]);
    const rank = Number(current[1]);
    const flip = this.state.orientation === "b" ? -1 : 1;
    let next: string | null = null;
    if (e.key === "ArrowLeft") next = squareAt(fileIdx - flip, rank);
    if (e.key === "ArrowRight") next = squareAt(fileIdx + flip, rank);
    if (e.key === "ArrowUp") next = squareAt(fileIdx, rank + flip);
    if (e.key === "ArrowDown") next = squareAt(fileIdx, rank - flip);
    if (next) {
      e.preventDefault();
      this.root.querySelector<HTMLElement>(`[data-square="${next}"]`)?.focus();
    }
  }
}

function squareAt(fileIdx: number, rank: number): string | null {
  if (fileIdx < 0 || fileIdx > 7 || rank < 1 || rank > 8) return null;
  return `${FILES[fileIdx]}${rank}`;
}

function squareFromEvent(e: Event): string | null {
  return (e.target as HTMLElement).closest<HTMLElement>("[data-square]")?.dataset.square ?? null;
}

function pieceName(code: string): string {
  const names: Record<string, string> = { K: "king", Q: "queen", R: "rook", B: "bishop", N: "knight", P: "pawn" };
  return `${code[0] === "w" ? "white" : "black"} ${names[code[1]] ?? "piece"}`;
}
