const Q = window.Quoridor;
const STORAGE_KEY = "quoridor", WAYS_KEY = "quoridor-ways";
const COLOR_CLASS = { b: "ps-dot--blue", r: "ps-dot--red" };
const DIR_CLASS = { [Q.ACROSS]: "across", [Q.UPDOWN]: "updown" };

const $ = (id) => document.getElementById(id);
const boardEl = $("board"), statusEl = $("status"), sidesEl = $("sides"), hintEl = $("hint");
const turnEl = $("switch-turn"), editEl = $("edit"), setupEl = $("setup"), brushesEl = $("brushes");
const wallToolsEl = $("wall-tools"), placeEl = $("place"), turnWallEl = $("turn-wall"), cancelEl = $("cancel"), waysEl = $("ways");

let scores = null;   // MinnieMax's moves with their scores, best first, for the position shown
let editing = null;  // { p, walls, left, player, brush, top, length } while the board is being edited
let trying = null;   // the wall being tried out, { at, dir }, before it's placed
let squares = [], crossings = [], pathsEl = null;

/* ---------- the position ---------- */

const current = (minnie) => {
  const { state, player } = minnie.getState();
  return { state, player: player === 2 ? 2 : 1 };
};

/** What the board shows: the game, or the board being edited. */
const shown = (minnie) => (editing ? { state: { p: editing.p, walls: editing.walls, left: editing.left, w: "" }, player: editing.player } : current(minnie));

/** Is it a person's turn, with the game still going? */
const canPlay = (minnie) => !editing && !minnie.isAiTurn() && !Q.isOver(current(minnie).state) && !minnie.isDrawByRepetition();

const sameWall = (a, b) => !!a && !!b && a.at === b.at && a.dir === b.dir;
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** What changed on the last move: { wall } or { from }. */
function lastChange(minnie) {
  const before = minnie.history[minnie.history.length - 2], { state } = current(minnie);
  if (!before || !before.state) return {};
  const walls = [...state.walls].flatMap((c, at) => (c !== before.state.walls[at] ? [at] : []));
  if (walls.length === 1 && state.walls[walls[0]] !== "0") return { wall: walls[0] };
  const moved = [0, 1].filter((k) => state.p[k] !== before.state.p[k]);
  return !walls.length && moved.length === 1 ? { from: before.state.p[moved[0]] } : {};
}

/* ---------- drawing ---------- */

function buildBoard() {
  const make = (cls, row, col, html = "") => {
    const el = document.createElement("button");
    el.type = "button";
    el.className = `ps-plain ${cls}`;
    el.style.gridArea = `${row} / ${col}`;
    el.innerHTML = html;
    boardEl.appendChild(el);
    return el;
  };
  squares = Array.from({ length: Q.SIZE }, (_, i) => {
    const r = Q.rowOf(i);
    return make(`square${r === 0 ? " home-b" : r === Q.SIDE - 1 ? " home-r" : ""}`, 2 * r + 1, 2 * (i % Q.SIDE) + 1, '<span class="ps-dot none"></span>');
  });
  crossings = Array.from({ length: Q.CROSSINGS }, (_, at) => {
    const el = make("crossing", 2 * Math.floor(at / Q.CROSS) + 2, 2 * (at % Q.CROSS) + 2);
    el.tabIndex = at === 27 ? 0 : -1; // the arrow keys go to the rest
    return el;
  });
  pathsEl = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  pathsEl.setAttribute("class", "paths");
  pathsEl.setAttribute("viewBox", "0 0 334 334");
  pathsEl.setAttribute("aria-hidden", "true");
  boardEl.appendChild(pathsEl);
}

function drawWall({ at, dir }, cls) {
  const el = document.createElement("i");
  const r = 2 * Math.floor(at / Q.CROSS) + 1, c = 2 * (at % Q.CROSS) + 1;
  el.className = `wall ${DIR_CLASS[dir]} ${cls}`;
  el.style.gridArea = dir === Q.ACROSS ? `${r + 1} / ${c} / span 1 / span 3` : `${r} / ${c + 1} / span 3 / span 1`;
  boardEl.appendChild(el);
}

/** A side's shortest way as a dotted line, a little to one side so the two don't cover each other. */
function drawPath(state, player) {
  const shift = player === 1 ? -4 : 4;
  const at = (i) => `${(i % Q.SIDE) * 38 + 15 + shift} ${Q.rowOf(i) * 38 + 15 + shift}`;
  return `<path class="${Q.symbolOf(player)}" d="M${Q.pathOf(state, player).map(at).join("L")}" />`;
}

/** What the best move's score means for the player making it, and how soon. */
function verdict(entry) {
  const kind = Q.outcome(entry.score);
  return { kind, plies: kind === "even" ? 0 : entry.depth - (Math.abs(entry.score) - Q.WIN) };
}

function render(minnie) {
  const { state, player } = shown(minnie);
  const s = Q.symbolOf(player);
  const drawn = !editing && minnie.isDrawByRepetition();
  const over = !editing && (Q.isOver(state) || drawn);
  const mine = canPlay(minnie);
  const targets = new Set(mine ? Q.stepsOf(state, player) : []);
  const best = mine && scores && scores.length ? scores[0].move : null;
  const last = editing ? {} : lastChange(minnie);
  const hadFocus = document.activeElement && document.activeElement.closest(".square");

  squares.forEach((el, i) => {
    const who = i === state.p[0] ? "b" : i === state.p[1] ? "r" : "";
    const ghost = best && best.to === i;
    const color = editing && editing.brush !== "wall";
    el.firstChild.className = `ps-dot${who ? ` ${COLOR_CLASS[who]}` : ghost ? ` ps-dot--ghost is-suggested ${COLOR_CLASS[s]}` : " none"}`;
    el.classList.toggle("target", targets.has(i));
    el.classList.toggle("best", !!ghost);
    el.classList.toggle("was", last.from === i);
    el.disabled = !(targets.has(i) || color);
    let label = Q.squareName(i);
    if (who) label += `, ${Q.NAMES[who].toLowerCase()} pawn`;
    if (color) label += `, put the ${Q.NAMES[editing.brush].toLowerCase()} pawn here`;
    else if (targets.has(i)) label += ghost ? ", best move: step here" : ", step here";
    el.setAttribute("aria-label", label);
  });

  boardEl.querySelectorAll(".wall:not(.hover)").forEach((el) => el.remove());
  const wallsOn = editing ? editing.brush === "wall" : mine && state.left[player - 1] > 0;
  crossings.forEach((el, at) => {
    const dir = +state.walls[at];
    if (dir) drawWall({ at, dir }, last.wall === at ? "newest" : "");
    el.disabled = !wallsOn;
    let label = `Walls ${Q.crossName(at)}: ${dir === Q.ACROSS ? "a wall across" : dir ? "a wall up and down" : "none"}`;
    if (trying && trying.at === at) label += `, trying one ${trying.dir === Q.ACROSS ? "across" : "up and down"}`;
    else if (best && best.at === at) label += `, best move: a wall ${best.dir === Q.ACROSS ? "across" : "up and down"} here`;
    el.setAttribute("aria-label", label);
  });
  if (best && best.dir && !sameWall(best, trying)) drawWall(best, "best");
  const problem = trying ? Q.wallProblem(state, player, trying.at, trying.dir) : "";
  if (trying) drawWall(trying, problem ? "mine bad" : "mine");
  if (!wallsOn) hover(null);

  const reach = Q.boardProblem(state.p, state.walls) !== "path"; // an edited board may shut a pawn in
  pathsEl.innerHTML = waysEl.checked && !over && reach ? drawPath(state, 1) + drawPath(state, 2) : "";

  boardEl.classList.toggle("over", over);
  boardEl.classList.toggle("waiting", !editing && minnie.isAiTurn());
  boardEl.classList.toggle("editing", !!editing);

  statusEl.classList.toggle("is-over", over);
  if (drawn) statusEl.textContent = "It's a draw";
  else if (over) statusEl.textContent = `${Q.NAMES[state.w]} wins!`;
  else statusEl.innerHTML = `<span class="ps-dot ${COLOR_CLASS[s]}"></span>${Q.NAMES[s]} to move`;

  drawSides(state);
  setupEl.hidden = !editing;
  if (editing) brushesEl.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.brush === editing.brush)));
  wallToolsEl.hidden = !!editing;
  placeEl.disabled = !trying || !!problem;
  turnWallEl.disabled = cancelEl.disabled = !trying;

  hintEl.textContent = hintText(minnie, state, player, { over, drawn, problem });
  turnEl.textContent = `${Q.NAMES[Q.enemy(s)]}'s turn instead`;
  turnEl.disabled = !editing && (over || minnie.isAiTurn());
  editEl.textContent = editing ? "Done" : "Edit board";
  editEl.disabled = editing ? !!Q.boardProblem(editing.p, editing.walls) : minnie.isAiTurn();
  editEl.classList.toggle("ps-btn--primary", !!editing);

  // A square that's been used can't hold the keyboard's focus any more, so it goes to one that can.
  if (hadFocus && hadFocus.disabled) {
    const next = squares.find((el) => !el.disabled);
    if (next) next.focus({ preventScroll: true });
  }
}

/** Each side's steps to go and walls left. While editing, the walls can be changed. */
function drawSides(state) {
  const key = editing ? "edit" : "play";
  if (sidesEl.dataset.key !== key) {
    sidesEl.dataset.key = key;
    sidesEl.innerHTML = ["b", "r"].map((s, k) => `<div class="side"><span class="ps-dot ${COLOR_CLASS[s]}" aria-hidden="true"></span>${editing
      ? `<div class="ps-stepper" role="group" aria-label="${Q.NAMES[s]}'s walls left"><button type="button" data-left="${k}" data-by="-1" aria-label="One less">−</button><output></output><button type="button" data-left="${k}" data-by="1" aria-label="One more">+</button></div>`
      : `<span><span class="ps-sr-only">${Q.NAMES[s]}: </span><b class="far"></b> to go, <span class="walls"></span></span>`}</div>`).join("");
  }
  sidesEl.querySelectorAll(".side").forEach((el, k) => {
    if (editing) {
      el.querySelector("output").textContent = state.left[k];
      el.querySelectorAll("button").forEach((b) => { b.disabled = +b.dataset.by < 0 ? state.left[k] === 0 : state.left[k] === Q.WALLS; });
    } else {
      el.querySelector(".far").textContent = plural(Q.stepsLeft(state, k + 1), "step");
      el.querySelector(".walls").textContent = plural(state.left[k], "wall");
    }
  });
}

function hintText(minnie, state, player, { over, drawn, problem }) {
  const me = Q.NAMES[Q.symbolOf(player)], them = Q.NAMES[Q.symbolOf(Q.other(player))];
  if (editing) {
    const wrong = Q.boardProblem(editing.p, editing.walls);
    if (wrong === "pawn") return "A pawn can't be on the far side already, as the game would be over.";
    if (wrong === "path") return "These walls shut a pawn in, which isn't allowed. Tap one to take it off.";
    return editing.brush === "wall" ? "Tap a gap to put a wall there, or tap a wall to take it off. Set how many walls each side has left above the board, then tap Done."
      : `Tap where the ${editing.brush === "b" ? "blue" : "red"} pawn is. Tap Done when it all matches yours.`;
  }
  if (drawn) return "The same position has come up three times. Undo a move or start a new game.";
  if (over) return `${Q.NAMES[state.w]} reached the far side. Undo a move, edit the board or start a new game.`;
  if (minnie.isAiTurn()) return `MinnieMax is choosing ${me}'s move…`;
  if (trying) {
    if (problem === "room") return "It can't cross or overlap another wall. Tap a gap to move it, or turn it.";
    if (problem === "path") return "That would shut a pawn in, which isn't allowed. Tap a gap to move it, or turn it.";
    const next = Q.getNextState(state, player, trying).state;
    const more = [player, Q.other(player)].map((who) => Q.stepsLeft(next, who) - Q.stepsLeft(state, who));
    const cost = (n) => (n ? plural(n, "more step") : "no more steps");
    if (!more[0] && !more[1]) return "This costs neither side any steps yet. Tap it again to turn it.";
    return `This costs ${them} ${cost(more[1])}, and ${me} ${cost(more[0])}. Tap it again to turn it.`;
  }
  const none = state.left[player - 1] ? "" : ` ${me} has no walls left.`;
  if (!minnie.shouldShowBestMove()) return `Your move: tap a dot to step there${none ? `.${none}` : ", or tap a gap between squares to try a wall."}`;
  if (!scores) return "Thinking…";
  if (!scores.length) return "";
  const { kind, plies } = verdict(scores[0]);
  const { move, depth } = scores[0];
  const what = move.dir ? "put a wall on the striped line" : "step to the faint pawn";
  // MinnieMax only looks at the walls that seem worth it, so a win is sure only when the loser has none to surprise us with.
  if (kind === "win") {
    const turns = Math.ceil(plies / 2);
    if (turns <= 1) return `${me} wins now: ${what}.`;
    return `Best move: ${what}. ${me} ${state.left[2 - player] ? "should" : "can force a"} win in ${turns} moves.`;
  }
  if (kind === "lose") return `${them} ${state.left[player - 1] ? "should win" : "can force a win"} from here. Best try: ${what}.`;
  return `Best move, looking ${plural(depth, "move")} ahead: ${what}.`;
}

/* ---------- thinking ---------- */

function think(minnie) {
  scores = null;
  trying = null;
  render(minnie);
  if (!canPlay(minnie) || !minnie.shouldShowBestMove()) return;
  const { state, player } = current(minnie);
  minnie.getScoredMoves(state, player).then((scored) => {
    if (!scored || editing || !minnie.shouldShowBestMove()) return; // the board changed while it was waiting to think
    scores = scored;
    render(minnie);
  });
}

/* ---------- moves and tools ---------- */

function play(minnie, move) {
  if (!canPlay(minnie)) return false;
  const { state, player } = current(minnie);
  if (!Q.isLegal(state, player, move)) return false;
  const next = Q.getNextState(state, player, move);
  minnie.pushState(next.state, next.player); // onChange thinks about the new board
  return true;
}

/** Where on the board a tap or the mouse is, in units: squares of 30, gaps of 8, 334 in all. */
function placeOf(e) {
  const box = boardEl.getBoundingClientRect(), u = box.width / 334;
  return { x: (e.clientX - box.left) / u, y: (e.clientY - box.top) / u };
}

/** The gap nearest a point: how far off it is, and the walls that could go there, the closest first. */
function gapAt({ x, y }) {
  const index = (v) => Math.max(0, Math.min(Q.CROSS - 1, Math.round((v - 34) / 38)));
  const col = index(x), row = index(y);
  const dx = Math.abs(x - (34 + 38 * col)), dy = Math.abs(y - (34 + 38 * row));
  const dir = dx < dy ? Q.UPDOWN : Q.ACROSS;
  const at = row * Q.CROSS + col;
  // The next crossing along, on the side of the point.
  const along = dir === Q.UPDOWN ? row : col;
  const v = dir === Q.UPDOWN ? y : x;
  const next = along + (v < 34 + 38 * along ? -1 : 1), step = dir === Q.UPDOWN ? Q.CROSS : 1;
  const walls = [{ at, dir }];
  if (next >= 0 && next < Q.CROSS) walls.push({ at: at + (next - along) * step, dir });
  return { far: Math.min(dx, dy), walls };
}

/** Is a point on this wall, give or take a few units? */
function isOn({ x, y }, { at, dir }) {
  const cx = 34 + 38 * (at % Q.CROSS), cy = 34 + 38 * Math.floor(at / Q.CROSS);
  const [along, off] = dir === Q.ACROSS ? [x - cx, y - cy] : [y - cy, x - cx];
  return Math.abs(along) <= 34 && Math.abs(off) <= 9;
}

/** The wall a point means: one that's lit already if it's on it, or the nearest that fits. */
function wallAt(minnie, point) {
  const { state } = shown(minnie);
  const best = !editing && scores && scores.length ? scores[0].move : null;
  if (best && best.dir && !trying && isOn(point, best)) return { at: best.at, dir: best.dir };
  const { walls } = gapAt(point);
  return walls.find(({ at, dir }) => Q.fits(state.walls, at, dir)) || walls[0];
}

/** Which square a point is well inside, or -1 if it's nearer a gap. */
function squareAt(point) {
  if (gapAt(point).far <= 8) return -1;
  return Math.min(8, Math.floor(point.y / 38)) * Q.SIDE + Math.min(8, Math.floor(point.x / 38));
}

const turned = (wall) => ({ at: wall.at, dir: wall.dir === Q.ACROSS ? Q.UPDOWN : Q.ACROSS });

function tryWall(minnie, wall) {
  const { state, player } = current(minnie);
  if (!canPlay(minnie) || !state.left[player - 1]) return;
  trying = wall;
  render(minnie);
}

/** A tap (or Enter) on the board while playing: step, or try a wall there. */
function tap(minnie, e) {
  if (!canPlay(minnie)) return;
  const square = squares.indexOf(e.target.closest(".square")), crossing = crossings.indexOf(e.target);
  if (e.detail === 0 && square >= 0) return play(minnie, { to: square });
  if (e.detail === 0 && crossing >= 0) return tryWall(minnie, trying && trying.at === crossing ? turned(trying) : { at: crossing, dir: Q.ACROSS });
  const point = placeOf(e);
  if (trying && isOn(point, trying)) return tryWall(minnie, turned(trying));
  const { state, player } = current(minnie), i = squareAt(point);
  if (i >= 0 && Q.stepsOf(state, player).includes(i)) return play(minnie, { to: i });
  // With no walls left, a tap anywhere in a square is about that square.
  if (!state.left[player - 1]) return square >= 0 && play(minnie, { to: square });
  tryWall(minnie, wallAt(minnie, point));
}

/** A tap on the board while editing: put down or take off a wall, or move a pawn. */
function paint(minnie, e) {
  const square = squares.indexOf(e.target.closest(".square")), crossing = crossings.indexOf(e.target);
  if (editing.brush !== "wall") {
    const me = editing.brush === "b" ? 0 : 1;
    if (square >= 0 && editing.p[1 - me] !== square) editing.p = editing.p.map((i, k) => (k === me ? square : i));
    return render(minnie);
  }
  if (e.detail === 0 && crossing >= 0) {
    // From the keyboard: none, across, up and down, and none again, skipping what doesn't fit.
    const was = +editing.walls[crossing], bare = Q.withWall(editing.walls, crossing, 0);
    const dir = [Q.ACROSS, Q.UPDOWN].find((d) => d > was && Q.fits(bare, crossing, d)) || 0;
    setWalls(Q.withWall(editing.walls, crossing, dir), Math.sign(dir) - Math.sign(was));
    return render(minnie);
  }
  const point = placeOf(e);
  const { dir } = gapAt(point).walls[0];
  const on = [...editing.walls].findIndex((c, at) => +c === dir && isOn(point, { at, dir }));
  if (on >= 0) setWalls(Q.withWall(editing.walls, on, 0), -1);
  else {
    const wall = wallAt(minnie, point);
    if (Q.fits(editing.walls, wall.at, wall.dir)) setWalls(Q.withWall(editing.walls, wall.at, wall.dir), 1);
  }
  render(minnie);
}

/** Keep the edited walls. One more on the board is one fewer in hand, from the side with more of them; it can be put right after. */
function setWalls(walls, added) {
  editing.walls = walls;
  const [b, r] = editing.left;
  const who = added > 0 ? (r > b ? 1 : 0) : (r < b ? 1 : 0);
  editing.left = editing.left.map((n, k) => (k === who ? Math.max(0, Math.min(Q.WALLS, n - added)) : n));
}

/** Hand the turn to the other player without moving anything. */
function switchTurn(minnie) {
  if (editing) {
    editing.player = Q.other(editing.player);
    return render(minnie);
  }
  const { state, player } = current(minnie);
  minnie.replaceState(state, Q.other(player));
}

function startEditing(minnie) {
  const { state, player } = current(minnie);
  editing = { p: state.p.slice(), walls: state.walls, left: state.left.slice(), player, brush: "wall", top: minnie.getState(), length: minnie.history.length };
  // A finished game has a pawn home, so there's something to put right before Done.
  think(minnie);
}

/** Keep the edited board as a new step, so Undo brings back the old one. */
function stopEditing(minnie) {
  const { p, walls, left, player } = editing;
  if (Q.boardProblem(p, walls)) return;
  const { state, player: was } = current(minnie);
  editing = null;
  if (JSON.stringify([p, walls, left]) !== JSON.stringify([state.p, state.walls, state.left])) minnie.pushState({ p, walls, left, w: "" }, player);
  else if (player !== was || minnie.isAiTurn()) minnie.replaceState(state, player); // the turn changed, or MinnieMax was given this side meanwhile
  else think(minnie); // nothing changed: just show the advice again
}

/** With a mouse, a faint wall shows where a click would try one. */
let hovering = null, hoverEl = null;
function hover(wall) {
  if (sameWall(wall, hovering) || (!wall && !hovering)) return;
  if (hoverEl) hoverEl.remove();
  hovering = wall;
  hoverEl = null;
  if (!wall) return;
  drawWall(wall, "hover");
  hoverEl = boardEl.lastElementChild;
}

function pointAt(minnie, e) {
  if (e.pointerType !== "mouse") return hover(null);
  const { state, player } = shown(minnie), point = placeOf(e);
  const walls = editing ? editing.brush === "wall" : canPlay(minnie) && state.left[player - 1];
  const i = walls && !editing ? squareAt(point) : -1;
  if (!walls || (i >= 0 && Q.stepsOf(state, player).includes(i))) return hover(null);
  const wall = wallAt(minnie, point);
  hover(Q.fits(state.walls, wall.at, wall.dir) ? wall : null);
}

/** Arrow keys move between the crossings, where walls go. Tab goes to the squares that can be stepped to. */
function moveFocus(e) {
  const pick = editing && editing.brush !== "wall", list = pick ? squares : crossings, side = pick ? Q.SIDE : Q.CROSS;
  const i = list.indexOf(e.target);
  if (i < 0) return;
  const to = Playset.grid.arrow(i, e.key, side, side);
  if (to < 0) return;
  e.preventDefault();
  if (!pick) crossings.forEach((el, k) => { el.tabIndex = k === to ? 0 : -1; });
  list[to].focus();
}

buildBoard();
waysEl.checked = Playset.store.read(WAYS_KEY, true) !== false;

new MinnieMax({
  el: document.querySelector(".minniemax"),
  localStorageKey: STORAGE_KEY,
  initialState: Q.initialState(),
  getMoves: ({ state, player }) => Q.getMoves(state, player),
  getNextState: ({ state, player, move }) => Q.getNextState(state, player, move),
  getStateScore: ({ state, player, movesRemaining, lastPlayer }) => Q.getStateScore(state, player, movesRemaining, lastPlayer),
  // While the board is being edited the game waits, so MinnieMax doesn't move and drop the edit.
  isGameOver: ({ state }) => !!editing || Q.isOver(state),
  getStateKey: ({ state, player }) => Q.keyOf(state, player),
  isValidState: ({ state }) => Q.isValid(state),
  onChange: ({ minnie }) => {
    // Undo and New Game drop an unfinished edit; changing how far to think keeps it.
    if (editing && (minnie.history.length !== editing.length || minnie.getState() !== editing.top)) editing = null;
    think(minnie);
  },
  onReady: ({ minnie }) => {
    boardEl.addEventListener("click", (e) => (editing ? paint : tap)(minnie, e));
    boardEl.addEventListener("keydown", moveFocus);
    boardEl.addEventListener("pointermove", (e) => pointAt(minnie, e));
    boardEl.addEventListener("pointerleave", () => hover(null));
    placeEl.addEventListener("click", () => trying && play(minnie, trying));
    turnWallEl.addEventListener("click", () => trying && tryWall(minnie, turned(trying)));
    cancelEl.addEventListener("click", () => {
      trying = null;
      render(minnie);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || !trying || document.querySelector("dialog[open]")) return;
      trying = null;
      render(minnie);
    });
    brushesEl.addEventListener("click", (e) => {
      const b = e.target.closest("[data-brush]");
      if (!b || !editing) return;
      editing.brush = b.dataset.brush;
      render(minnie);
    });
    sidesEl.addEventListener("click", (e) => {
      const b = e.target.closest("[data-left]");
      if (!b || !editing) return;
      editing.left = editing.left.map((n, k) => (k === +b.dataset.left ? Math.max(0, Math.min(Q.WALLS, n + +b.dataset.by)) : n));
      render(minnie);
    });
    waysEl.addEventListener("change", () => {
      Playset.store.write(WAYS_KEY, waysEl.checked);
      render(minnie);
    });
    turnEl.addEventListener("click", () => switchTurn(minnie));
    editEl.addEventListener("click", () => (editing ? stopEditing(minnie) : startEditing(minnie)));
    window.QuoridorApp = {
      minnie, play,
      get scores() { return scores; },
      get editing() { return editing; },
      get trying() { return trying; },
    };
  },
});
