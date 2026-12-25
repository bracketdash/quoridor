const Q = window.Quoridor;
const STORAGE_KEY = "quoridor", WAYS_KEY = "quoridor-ways", FLIP_KEY = "quoridor-flipped";
const COLOR_CLASS = { b: "ps-dot--blue", r: "ps-dot--red" };
const DIR_CLASS = { [Q.ACROSS]: "across", [Q.UPDOWN]: "updown" };

const $ = (id) => document.getElementById(id);
const boardEl = $("board"), statusEl = $("status"), sidesEl = $("sides"), hintEl = $("hint");
const flipEl = document.getElementById("flip");
const undoEl = document.getElementById("undo");
const turnEl = $("switch-turn"), editEl = $("edit"), setupEl = $("setup"), brushesEl = $("brushes");
const wallToolsEl = $("wall-tools"), placeEl = $("place"), turnWallEl = $("turn-wall"), cancelEl = $("cancel"), waysEl = $("ways");

let scores = null;   // MinnieMax's moves with their scores, best first, for the position shown
let brush = "wall";  // what a tap puts down while the board is being edited: "wall", "b" or "r"
let trying = null;   // the wall being tried out, { at, dir }, before it's placed
let squares = [], crossings = [], pathsEl = null;

/* ---------- the position ---------- */

const current = (minnie) => {
  const { state, player } = minnie.getState();
  return { state, player: player === 2 ? 2 : 1 };
};

/** What the board shows: the game, or the board being edited. */
const shown = (minnie) => (minnie.editing ? { state: { ...minnie.editing.state, w: "" }, player: minnie.editing.player } : current(minnie));

/** Is it a person's turn, with the game still going? */
const canPlay = (minnie) => !minnie.editing && !minnie.isAiTurn() && !Q.isOver(current(minnie).state) && !minnie.isDrawByRepetition();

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

/* ---------- which way up ---------- */

let flipped = false; // is the board turned around, for someone sitting on the other side?

/** These squares, or these crossings, in the order they're on the screen. */
const inOrder = (list) => (flipped ? list.slice().reverse() : list);

/** Show the board from Blue's side (false) or Red's (true). It's turned with CSS; Tab and the arrow keys follow the screen. */
function turnAround(way) {
  flipped = way;
  boardEl.classList.toggle("flipped", flipped);
  boardEl.prepend(...inOrder(squares), ...inOrder(crossings));
}

/* ---------- the keyboard ---------- */

// Tab goes to the squares that can be stepped to. Arrow keys move over the whole board, square by
// square, while a pawn is being put down, and between the crossings, where walls go, at any other time.
const pawnKeys = Playset.grid.keys(boardEl, {
  cells: () => inOrder(squares),
  cols: Q.SIDE,
  to: () => (minnie.editing && brush !== "wall" ? undefined : -1),
});
Playset.grid.keys(boardEl, { cells: () => inOrder(crossings), cols: Q.CROSS, skip: () => false });

// One crossing takes Tab: the one the keyboard was on last.
boardEl.addEventListener("focusin", (e) => {
  if (crossings.includes(e.target)) crossings.forEach((el) => { el.tabIndex = el === e.target ? 0 : -1; });
});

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
  // One that's there already is left alone, as it may be moving.
  const key = `${at} ${dir}`, same = cls !== "hover" && [...boardEl.querySelectorAll(".wall.old")].find((w) => w.dataset.wall === key);
  if (same) {
    same.className = `wall ${DIR_CLASS[dir]} ${cls}`;
    return;
  }
  const el = document.createElement("i");
  const r = 2 * Math.floor(at / Q.CROSS) + 1, c = 2 * (at % Q.CROSS) + 1;
  el.className = `wall ${DIR_CLASS[dir]} ${cls}`;
  el.dataset.wall = key;
  el.style.gridArea = dir === Q.ACROSS ? `${r + 1} / ${c} / span 1 / span 3` : `${r} / ${c + 1} / span 3 / span 1`;
  boardEl.appendChild(el);
}

/** A side's shortest way as a dotted line, a little to one side so the two don't cover each other. */
function drawPath(state, player) {
  const shift = player === 1 ? -4 : 4;
  const at = (i) => `${(i % Q.SIDE) * 38 + 15 + shift} ${Q.rowOf(i) * 38 + 15 + shift}`;
  return `<path class="${Q.symbolOf(player)}" d="M${Q.pathOf(state, player).map(at).join("L")}" />`;
}

function render(minnie) {
  const { state, player } = shown(minnie);
  const s = Q.symbolOf(player);
  const drawn = !minnie.editing && minnie.isDrawByRepetition();
  const over = !minnie.editing && (Q.isOver(state) || drawn);
  const mine = canPlay(minnie);
  const targets = new Set(mine ? Q.stepsOf(state, player) : []);
  const best = mine && scores ? scores[0].move : null;
  const last = minnie.editing ? {} : lastChange(minnie);

  squares.forEach((el, i) => {
    const who = i === state.p[0] ? "b" : i === state.p[1] ? "r" : "";
    const ghost = best && best.to === i;
    const color = minnie.editing && brush !== "wall";
    el.firstChild.className = `ps-dot${who ? ` ${COLOR_CLASS[who]}` : ghost ? ` ps-dot--ghost is-suggested ${COLOR_CLASS[s]}` : " none"}`;
    el.classList.toggle("target", targets.has(i));
    el.classList.toggle("best", !!ghost);
    el.classList.toggle("was", last.from === i);
    el.disabled = !(targets.has(i) || color);
    let label = Q.squareName(i);
    if (who) label += `, ${Q.NAMES[who].toLowerCase()} pawn`;
    if (last.from === i) label += ", last move: from here";
    if (color) label += `, put the ${Q.NAMES[brush].toLowerCase()} pawn here`;
    else if (targets.has(i)) label += ghost ? ", best move: step here" : ", step here";
    el.setAttribute("aria-label", label);
  });

  boardEl.querySelectorAll(".wall:not(.hover)").forEach((el) => el.classList.add("old")); // until it's drawn again
  const wallsOn = minnie.editing ? brush === "wall" : mine && state.left[player - 1] > 0;
  crossings.forEach((el, at) => {
    const dir = +state.walls[at];
    if (dir) drawWall({ at, dir }, last.wall === at ? "newest" : "");
    el.disabled = !wallsOn;
    let label = `Walls ${Q.crossName(at)}: ${dir === Q.ACROSS ? "a wall across" : dir ? "a wall up and down" : "none"}`;
    if (last.wall === at) label += ", last move";
    if (trying && trying.at === at) label += `, trying one ${trying.dir === Q.ACROSS ? "across" : "up and down"}`;
    else if (best && best.at === at) label += `, best move: a wall ${best.dir === Q.ACROSS ? "across" : "up and down"} here`;
    el.setAttribute("aria-label", label);
  });
  if (best && best.dir && !sameWall(best, trying)) drawWall(best, "best");
  const problem = trying ? Q.wallProblem(state, player, trying.at, trying.dir) : "";
  if (trying) drawWall(trying, problem ? "mine bad" : "mine");
  boardEl.querySelectorAll(".wall.old").forEach((el) => el.remove());
  if (!wallsOn) hover(null);

  const reach = Q.boardProblem(state.p, state.walls) !== "path"; // an edited board may shut a pawn in
  pathsEl.innerHTML = waysEl.checked && !over && reach ? drawPath(state, 1) + drawPath(state, 2) : "";

  boardEl.classList.toggle("over", over);
  boardEl.classList.toggle("waiting", minnie.isAiTurn());
  boardEl.classList.toggle("editing", !!minnie.editing);

  statusEl.classList.toggle("is-over", over);
  if (drawn) statusEl.textContent = "It's a draw";
  else if (over) statusEl.textContent = `${Q.NAMES[state.w]} wins!`;
  else statusEl.innerHTML = `<span class="ps-dot ${COLOR_CLASS[s]}"></span>${Q.NAMES[s]} to move`;

  drawSides(minnie, state);
  setupEl.hidden = !minnie.editing;
  if (minnie.editing) brushesEl.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.brush === brush)));
  wallToolsEl.hidden = !!minnie.editing;
  placeEl.disabled = !trying || !!problem;
  turnWallEl.disabled = cancelEl.disabled = !trying;

  hintEl.textContent = hintText(minnie, state, player, { over, drawn, problem });
  undoEl.disabled = !minnie.canUndo();
  turnEl.textContent = `${Q.NAMES[Q.enemy(s)]}'s turn instead`;
  turnEl.disabled = !minnie.editing && (over || minnie.isAiTurn());
  editEl.textContent = minnie.editing ? "Done" : "Edit board";
  editEl.disabled = minnie.editing ? !!Q.boardProblem(minnie.editing.state.p, minnie.editing.state.walls) : minnie.isAiTurn();
  editEl.classList.toggle("ps-btn--primary", !!minnie.editing);

  pawnKeys.keep(); // a square that was stepped to is off now, so the keyboard goes to the nearest one that isn't
}

/** Each side's steps to go and walls left. While editing, the walls can be changed. */
function drawSides(minnie, state) {
  const key = minnie.editing ? "edit" : "play";
  if (sidesEl.dataset.key !== key) {
    sidesEl.dataset.key = key;
    sidesEl.innerHTML = ["b", "r"].map((s, k) => `<div class="side"><span class="ps-dot ${COLOR_CLASS[s]}" aria-hidden="true"></span>${minnie.editing
      ? `<div class="ps-stepper" role="group" aria-label="${Q.NAMES[s]}'s walls left"><button type="button" data-left="${k}" data-by="-1" aria-label="One less">−</button><output></output><button type="button" data-left="${k}" data-by="1" aria-label="One more">+</button></div>`
      : `<span><span class="ps-sr-only">${Q.NAMES[s]}: </span><b class="far"></b> to go, <span class="walls"></span></span>`}</div>`).join("");
  }
  sidesEl.querySelectorAll(".side").forEach((el, k) => {
    if (minnie.editing) {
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
  if (minnie.editing) {
    const wrong = Q.boardProblem(minnie.editing.state.p, minnie.editing.state.walls);
    if (wrong === "pawn") return "A pawn can't be on the far side already, as the game would be over.";
    if (wrong === "path") return "These walls shut a pawn in, which isn't allowed. Tap one to take it off.";
    return brush === "wall" ? "Tap a gap to put a wall there, or tap a wall to take it off. Set how many walls each side has left above the board, then tap Done."
      : `Tap where the ${brush === "b" ? "blue" : "red"} pawn is. Tap Done when it all matches yours.`;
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
  const { outcome, moves } = MinnieMax.readScore(scores[0], Q.WIN);
  const { move, depth } = scores[0];
  const what = move.dir ? "put a wall on the striped line" : "step to the faint pawn";
  // MinnieMax only looks at the walls that seem worth it, so a win is sure only when the loser has none to surprise us with.
  if (outcome === "win") {
    const turns = Math.ceil(moves / 2);
    if (turns <= 1) return `${me} wins now: ${what}.`;
    return `Best move: ${what}. ${me} ${state.left[2 - player] ? "should" : "can force a"} win in ${turns} moves.`;
  }
  if (outcome === "lose") return `${them} ${state.left[player - 1] ? "should win" : "can force a win"} from here. Best try: ${what}.`;
  return `Best move, looking ${plural(depth, "move")} ahead: ${what}.`;
}

/* ---------- showing a move happen ---------- */

/** How many times normal speed to play: the switch in the header (speed.js, shared by all the apps). */
const rate = () => window.AnimationSpeed?.rate() ?? 1;
const isCalm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
let played = null; // the move just tapped in, for animate()
let seen = null;   // the last step drawn, so only a new move is animated
let moving = [];   // the animations running now

function run(el, frames, options) {
  const a = el.animate(frames, { fill: "backwards", ...options });
  a.playbackRate = rate();
  moving.push(a);
  return a;
}

/** Stop what's playing: the board is up to date already, so it's just drawn as it is. */
function stopMoving() {
  moving.forEach((a) => a.cancel());
  moving = [];
}

/**
 * Show the last move happening: the pawn slides over, or the wall slides along its gap into place. The
 * board underneath is already up to date. Only for a new move, not for Undo, editing or a reload.
 */
function animate(minnie) {
  const { history } = minnie;
  const now = history[history.length - 1], before = history[history.length - 2];
  if (now === seen) return; // only a setting changed
  const isNew = !!before && before === seen, mine = played;
  seen = now;
  played = null;
  stopMoving();
  if (!isNew || isCalm()) return;
  const { wall, from } = lastChange(minnie), k = before.player - 1;
  const move = wall !== undefined ? { at: wall, dir: +now.state.walls[wall] } : { to: now.state.p[k] };
  if (now.player === before.player || !Q.isLegal(before.state, before.player, move)) return; // the board was edited, or the turn handed over
  const SLIDE = 340;
  // These set `translate`, not `transform`, which turns the pawns the right way up on a turned board.
  if (move.dir) {
    // Your own wall is there already, from trying it out: it only drops in. MinnieMax's comes from its own side.
    const el = [...boardEl.querySelectorAll(".wall")].find((w) => w.dataset.wall === `${move.at} ${move.dir}`);
    const u = boardEl.clientWidth / 334, way = (k ? -57 : 57) * u;
    run(el, mine ? [{ scale: "1.12" }, { scale: "1" }] : [{ translate: move.dir === Q.ACROSS ? `${way}px 0px` : `0px ${way}px`, opacity: 0 }, { translate: "0px 0px" }],
      { duration: mine ? 180 : SLIDE, easing: "ease-out" });
  } else {
    const a = squares[from], z = squares[move.to];
    run(z.firstChild, [{ translate: `${a.offsetLeft - z.offsetLeft}px ${a.offsetTop - z.offsetTop}px`, zIndex: 5 }, { translate: "0px 0px", zIndex: 5 }], { duration: SLIDE, easing: "ease-in-out" });
  }
  minnie.minMoveTime = (SLIDE + 300) / rate(); // MinnieMax's next move waits for this one to play out
}

/* ---------- thinking ---------- */

function think(minnie) {
  scores = null;
  trying = null;
  render(minnie);
  minnie.getSuggestions().then((moves) => {
    if (!moves) return; // nothing to show, or the board has changed since
    scores = moves;
    render(minnie);
  });
}

/* ---------- moves and tools ---------- */

function play(minnie, move) {
  if (!canPlay(minnie)) return false;
  const { state, player } = current(minnie);
  if (!Q.isLegal(state, player, move)) return false;
  const next = Q.getNextState(state, player, move);
  played = move;
  minnie.pushState(next.state, next.player); // onChange thinks about the new board
  return true;
}

/** Where on the board a tap or the mouse is, in units: squares of 30, gaps of 8, 334 in all. */
function placeOf(e) {
  const box = boardEl.getBoundingClientRect(), u = box.width / 334;
  const x = (e.clientX - box.left) / u, y = (e.clientY - box.top) / u;
  return flipped ? { x: 334 - x, y: 334 - y } : { x, y };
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
  const best = !minnie.editing && scores ? scores[0].move : null;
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
  if (brush !== "wall") {
    const me = brush === "b" ? 0 : 1;
    if (square >= 0 && minnie.editing.state.p[1 - me] !== square) minnie.editing.state.p = minnie.editing.state.p.map((i, k) => (k === me ? square : i));
    return render(minnie);
  }
  if (e.detail === 0 && crossing >= 0) {
    // From the keyboard: none, across, up and down, and none again, skipping what doesn't fit.
    const was = +minnie.editing.state.walls[crossing], bare = Q.withWall(minnie.editing.state.walls, crossing, 0);
    const dir = [Q.ACROSS, Q.UPDOWN].find((d) => d > was && Q.fits(bare, crossing, d)) || 0;
    setWalls(minnie, Q.withWall(minnie.editing.state.walls, crossing, dir), Math.sign(dir) - Math.sign(was));
    return render(minnie);
  }
  const point = placeOf(e);
  const { dir } = gapAt(point).walls[0];
  const on = [...minnie.editing.state.walls].findIndex((c, at) => +c === dir && isOn(point, { at, dir }));
  if (on >= 0) setWalls(minnie, Q.withWall(minnie.editing.state.walls, on, 0), -1);
  else {
    const wall = wallAt(minnie, point);
    if (Q.fits(minnie.editing.state.walls, wall.at, wall.dir)) setWalls(minnie, Q.withWall(minnie.editing.state.walls, wall.at, wall.dir), 1);
  }
  render(minnie);
}

/** Keep the edited walls. One more on the board is one fewer in hand, from the side with more of them; it can be put right after. */
function setWalls(minnie, walls, added) {
  minnie.editing.state.walls = walls;
  const [b, r] = minnie.editing.state.left;
  const who = added > 0 ? (r > b ? 1 : 0) : (r < b ? 1 : 0);
  minnie.editing.state.left = minnie.editing.state.left.map((n, k) => (k === who ? Math.max(0, Math.min(Q.WALLS, n - added)) : n));
}

function startEditing(minnie) {
  brush = "wall";
  minnie.startEditing(); // a finished game has a pawn home, so there's something to put right before Done
}

/** Keep the edited board as a new step, so Undo brings back the old one. */
function stopEditing(minnie) {
  const { p, walls, left } = minnie.editing.state;
  if (!Q.boardProblem(p, walls)) minnie.stopEditing({ p, walls, left, w: "" });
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
  const walls = minnie.editing ? brush === "wall" : canPlay(minnie) && state.left[player - 1];
  const i = walls && !minnie.editing ? squareAt(point) : -1;
  if (!walls || (i >= 0 && Q.stepsOf(state, player).includes(i))) return hover(null);
  const wall = wallAt(minnie, point);
  hover(Q.fits(state.walls, wall.at, wall.dir) ? wall : null);
}

buildBoard();
turnAround(Playset.store.read(FLIP_KEY, false) === true);
waysEl.checked = Playset.store.read(WAYS_KEY, true) !== false;

const minnie = new MinnieMax({
  el: document.querySelector(".minniemax"),
  localStorageKey: STORAGE_KEY,
  forceHighlight: "This trainer is for finding good moves. It isn't a replacement for Quoridor, so the best move always shows. To play without it, get the real game.",
  initialState: Q.initialState(),
  getMoves: ({ state, player }) => Q.getMoves(state, player),
  getNextState: ({ state, player, move }) => Q.getNextState(state, player, move),
  getStateScore: ({ state, player, movesRemaining, lastPlayer }) => Q.getStateScore(state, player, movesRemaining, lastPlayer),
  isGameOver: ({ state }) => Q.isOver(state),
  getStateKey: ({ state, player }) => Q.keyOf(state, player),
  isValidState: ({ state }) => Q.isValid(state),
  onChange: ({ minnie }) => {
    think(minnie);
    animate(minnie);
  },
  onReady: ({ minnie }) => {
    boardEl.addEventListener("click", (e) => (minnie.editing ? paint : tap)(minnie, e));
    boardEl.addEventListener("pointermove", (e) => pointAt(minnie, e));
    boardEl.addEventListener("pointerleave", () => hover(null));
    // From the keyboard, go back to the board: the button that was pressed is about to turn off.
    const toBoard = (e, at) => { if (e.detail === 0) (crossings[at].disabled ? squares.find((el) => !el.disabled) : crossings[at])?.focus(); };
    placeEl.addEventListener("click", (e) => {
      if (!trying) return;
      const { at } = trying;
      if (play(minnie, trying)) toBoard(e, at);
    });
    turnWallEl.addEventListener("click", () => trying && tryWall(minnie, turned(trying)));
    cancelEl.addEventListener("click", (e) => {
      const { at } = trying;
      trying = null;
      render(minnie);
      toBoard(e, at);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || !trying || document.querySelector("dialog[open]")) return;
      trying = null;
      render(minnie);
    });
    brushesEl.addEventListener("click", (e) => {
      const b = e.target.closest("[data-brush]");
      if (!b || !minnie.editing) return;
      brush = b.dataset.brush;
      render(minnie);
    });
    sidesEl.addEventListener("click", (e) => {
      const b = e.target.closest("[data-left]");
      if (!b || !minnie.editing) return;
      minnie.editing.state.left = minnie.editing.state.left.map((n, k) => (k === +b.dataset.left ? Math.max(0, Math.min(Q.WALLS, n + +b.dataset.by)) : n));
      render(minnie);
    });
    waysEl.addEventListener("change", () => {
      Playset.store.write(WAYS_KEY, waysEl.checked);
      render(minnie);
    });
    flipEl.addEventListener("click", () => {
      stopMoving();
      turnAround(!flipped);
      Playset.store.write(FLIP_KEY, flipped);
      render(minnie);
    });
    undoEl.addEventListener("click", () => minnie.undo());
    turnEl.addEventListener("click", () => minnie.switchTurn());
    editEl.addEventListener("click", stopMoving);
    editEl.addEventListener("click", () => (minnie.editing ? stopEditing(minnie) : startEditing(minnie)));
    window.QuoridorApp = {
      minnie, play,
      get scores() { return scores; },
      get editing() { return minnie.editing; },
      get trying() { return trying; },
    };
  },
});
