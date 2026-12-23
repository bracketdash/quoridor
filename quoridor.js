/* Quoridor rules and scoring for MinnieMax, shared by the page and the tests.
 *
 * A state is { p, walls, left, w }:
 *   p      where the pawns are, [blue, red], as squares numbered 0 to 80, row by row from the top
 *   walls  a character for each of the 64 crossings between four squares, row by row from the
 *          top: "0" for none, "1" for a wall across (it stops steps up and down), "2" for a
 *          wall up and down (it stops steps left and right). A wall is two squares long, so
 *          it's named by the crossing at its middle.
 *   left   how many walls each side still has, [blue, red]
 *   w      the winner, "b" or "r", or "" while nobody has won
 * Player 1 plays blue, who starts at the bottom, heads for the top and goes first. Player 2
 * plays red, who starts at the top and heads for the bottom.
 *
 * A move is { to } for a step, or { at, dir } for a wall at a crossing.
 *
 * There can be over 130 legal moves in a turn, nearly all of them walls that do nothing yet, so
 * getMoves gives MinnieMax only the promising ones: every step, and the walls that make the
 * other side's way longer. That lets it look much further ahead. isLegal knows them all.
 */
(function (root) {
  "use strict";

  const SIDE = 9, SIZE = 81, CROSS = 8, CROSSINGS = 64, WALLS = 10;
  const ACROSS = 1, UPDOWN = 2;
  const WIN = 100000;
  const NAMES = { b: "Blue", r: "Red" };
  const SYMBOLS = { 1: "b", 2: "r" };
  const NONE = "0".repeat(CROSSINGS);
  const FAR = 255; // no way there

  const symbolOf = (player) => SYMBOLS[player];
  const other = (player) => (player === 1 ? 2 : 1);
  const enemy = (s) => (s === "b" ? "r" : "b");
  const isOver = (state) => !!state.w;
  const rowOf = (i) => Math.floor(i / SIDE);
  const goalRow = (player) => (player === 1 ? 0 : SIDE - 1);

  const initialState = () => ({ p: [76, 4], walls: NONE, left: [WALLS, WALLS], w: "" });

  /** A square's name, as in a1 at blue's left corner. */
  const squareName = (i) => "abcdefghi"[i % SIDE] + (SIDE - rowOf(i));
  /** A crossing's name: the square to its lower left. */
  const crossName = (at) => "abcdefgh"[at % CROSS] + (CROSS - Math.floor(at / CROSS));

  /* ---------- the ways through ---------- */

  // The four directions: up, right, down, left. Each has a bit in a square's `open` number.
  const STEP = [-SIDE, 1, SIDE, -1];

  /** Which ways each square is open, as bits: 1 up, 2 right, 4 down, 8 left. */
  const BARE = Uint8Array.from({ length: SIZE }, (_, i) =>
    (i >= SIDE ? 1 : 0) | (i % SIDE < SIDE - 1 ? 2 : 0) | (i < SIZE - SIDE ? 4 : 0) | (i % SIDE ? 8 : 0));

  function openWays(walls) {
    const open = BARE.slice();
    for (let at = 0; at < CROSSINGS; at++) {
      const dir = walls.charCodeAt(at) - 48;
      if (!dir) continue;
      const i = at + Math.floor(at / CROSS); // the square to its upper left
      if (dir === ACROSS) {
        open[i] &= ~4; open[i + 1] &= ~4; open[i + SIDE] &= ~1; open[i + SIDE + 1] &= ~1;
      } else {
        open[i] &= ~2; open[i + SIDE] &= ~2; open[i + 1] &= ~8; open[i + SIDE + 1] &= ~8;
      }
    }
    return open;
  }

  const queue = new Uint8Array(SIZE);

  /** How many steps each square is from a row, going round the walls but not minding the pawns. */
  function stepsFrom(open, row) {
    const dist = new Uint8Array(SIZE).fill(FAR);
    let head = 0, tail = 0;
    for (let c = 0; c < SIDE; c++) {
      dist[row * SIDE + c] = 0;
      queue[tail++] = row * SIDE + c;
    }
    while (head < tail) {
      const i = queue[head++], ways = open[i], d = dist[i] + 1;
      for (let k = 0; k < 4; k++) {
        if (!(ways & (1 << k))) continue;
        const j = i + STEP[k];
        if (dist[j] === FAR) {
          dist[j] = d;
          queue[tail++] = j;
        }
      }
    }
    return dist;
  }

  // The search meets the same walls again and again, as most moves in a line are steps.
  const mazes = new Map();

  /** For some walls: which ways are open, and how far every square is from each side's goal. */
  function mazeOf(walls) {
    let maze = mazes.get(walls);
    if (maze) return maze;
    const open = openWays(walls);
    maze = { open, dist: [stepsFrom(open, goalRow(1)), stepsFrom(open, goalRow(2))] };
    if (mazes.size > 40000) mazes.clear();
    mazes.set(walls, maze);
    return maze;
  }

  /** How many steps a player's pawn is from its goal. */
  const stepsLeft = (state, player) => mazeOf(state.walls).dist[player - 1][state.p[player - 1]];

  /** One of a player's shortest ways to their goal: the squares, from their pawn's on. */
  function pathOf(state, player) {
    const { open, dist } = mazeOf(state.walls);
    const d = dist[player - 1], path = [state.p[player - 1]];
    const order = player === 1 ? [0, 1, 3, 2] : [2, 1, 3, 0]; // straight on where it can
    while (d[path[path.length - 1]] > 0 && d[path[path.length - 1]] < FAR) {
      const i = path[path.length - 1];
      path.push(i + STEP[order.find((k) => open[i] & (1 << k) && d[i + STEP[k]] < d[i])]);
    }
    return path;
  }

  /* ---------- moves ---------- */

  /**
   * Where a player's pawn can go. Next to the other pawn, it jumps over; if it can't land there,
   * it goes to either side. There's always somewhere: a pawn that couldn't step at all would have
   * shut the other one in, and no wall may do that.
   */
  function stepsOf(state, player) {
    const { open } = mazeOf(state.walls);
    const from = state.p[player - 1], them = state.p[2 - player];
    const out = [];
    for (let k = 0; k < 4; k++) {
      if (!(open[from] & (1 << k))) continue;
      const to = from + STEP[k];
      if (to !== them) out.push(to);
      else if (open[to] & (1 << k)) out.push(to + STEP[k]);
      else for (const side of [(k + 1) % 4, (k + 3) % 4]) if (open[to] & (1 << side)) out.push(to + STEP[side]);
    }
    return out;
  }

  /** Is there room for a wall: nothing at its crossing, and no wall in line that overlaps half of it? */
  function fits(walls, at, dir) {
    if (walls[at] !== "0") return false;
    const c = at % CROSS, d = String(dir);
    if (dir === ACROSS) return !(c > 0 && walls[at - 1] === d) && !(c < CROSS - 1 && walls[at + 1] === d);
    return walls[at - CROSS] !== d && walls[at + CROSS] !== d;
  }

  const withWall = (walls, at, dir) => walls.slice(0, at) + dir + walls.slice(at + 1);

  /** Can both pawns still reach their goals? */
  function bothThrough(p, walls) {
    const { dist } = mazeOf(walls);
    return dist[0][p[0]] < FAR && dist[1][p[1]] < FAR;
  }

  /** Why a wall can't go somewhere: "left" (none left), "room" or "path" (it would shut a pawn in), or "" if it can. */
  function wallProblem(state, player, at, dir) {
    if (!state.left[player - 1]) return "left";
    if (!fits(state.walls, at, dir)) return "room";
    return bothThrough(state.p, withWall(state.walls, at, dir)) ? "" : "path";
  }

  // Each step between two squares can be stopped by two walls: the crossings at either end of the gap.
  function wallsAcross(from, to) {
    const dir = Math.abs(to - from) === 1 ? UPDOWN : ACROSS;
    const i = Math.min(from, to), r = rowOf(i), c = i % SIDE;
    const out = [];
    if (dir === ACROSS) {
      if (c < CROSS) out.push(r * CROSS + c);
      if (c > 0) out.push(r * CROSS + c - 1);
    } else {
      if (r < CROSS) out.push(r * CROSS + c);
      if (r > 0) out.push((r - 1) * CROSS + c);
    }
    return out.map((at) => at * 4 + dir);
  }

  /** The walls that make the other side's way longer, the ones that cost them most (and us least) first. */
  function wallsWorthIt(state, player) {
    if (!state.left[player - 1]) return [];
    const me = player - 1, them = 1 - me, { p, walls } = state;
    const seen = new Set(), found = [];
    const now = mazeOf(walls).dist, mine = now[me][p[me]], theirs = now[them][p[them]];
    const look = (code) => {
      if (seen.has(code)) return;
      seen.add(code);
      const at = code >> 2, dir = code & 3;
      if (!fits(walls, at, dir)) return;
      const { dist } = mazeOf(withWall(walls, at, dir));
      const d0 = dist[me][p[me]], d1 = dist[them][p[them]];
      if (d0 === FAR || d1 === FAR) return;
      if (d1 > theirs) found.push({ at, dir, gain: d1 - theirs - (d0 - mine) });
    };
    // Only a wall across the way they'd go can make it longer.
    const path = pathOf(state, other(player));
    for (let k = 1; k < path.length; k++) for (const code of wallsAcross(path[k - 1], path[k])) look(code);
    found.sort((a, b) => b.gain - a.gain);
    return found.map(({ at, dir }) => ({ at, dir }));
  }

  /** The moves MinnieMax thinks about, the most promising first. */
  function getMoves(state, player) {
    if (isOver(state)) return [];
    const d = mazeOf(state.walls).dist[player - 1];
    const steps = stepsOf(state, player).sort((a, b) => d[a] - d[b]).map((to) => ({ to }));
    if (d[steps[0].to] === 0) return steps; // a step from home: nothing beats it
    return steps.concat(wallsWorthIt(state, player));
  }

  /** Is this one of the player's legal moves? Any wall that fits counts, not only the ones worth a look. */
  function isLegal(state, player, move) {
    if (!move || isOver(state)) return false;
    if (move.to !== undefined) return stepsOf(state, player).includes(move.to);
    return Number.isInteger(move.at) && move.at >= 0 && move.at < CROSSINGS && (move.dir === ACROSS || move.dir === UPDOWN)
      && !wallProblem(state, player, move.at, move.dir);
  }

  function getNextState(state, player, move) {
    if (isOver(state) || !move) return { state, player };
    const me = player - 1;
    if (move.to !== undefined) {
      const p = state.p.slice();
      p[me] = move.to;
      return { state: { p, walls: state.walls, left: state.left, w: rowOf(move.to) === goalRow(player) ? symbolOf(player) : "" }, player: other(player) };
    }
    const left = state.left.slice();
    left[me]--;
    return { state: { p: state.p, walls: withWall(state.walls, move.at, move.dir), left, w: "" }, player: other(player) };
  }

  /* ---------- boards and saves ---------- */

  /** Do these walls all fit together? */
  function wallsFit(walls) {
    for (let at = 0; at < CROSSINGS; at++) {
      const dir = +walls[at];
      if (dir && !fits(withWall(walls, at, 0), at, dir)) return false;
    }
    return true;
  }

  /** What's wrong with a board as a game in progress: "pawn" (one is home already), "path" (one is shut in), or "" for nothing. */
  function boardProblem(p, walls) {
    if (rowOf(p[0]) === goalRow(1) || rowOf(p[1]) === goalRow(2)) return "pawn";
    return bothThrough(p, walls) ? "" : "path";
  }

  /** Does a saved state make sense? */
  function isValid(state) {
    if (!state || typeof state !== "object") return false;
    const { p, walls, left, w } = state;
    const whole = (list, top) => Array.isArray(list) && list.length === 2 && list.every((n) => Number.isInteger(n) && n >= 0 && n <= top);
    if (!whole(p, SIZE - 1) || p[0] === p[1] || !whole(left, WALLS)) return false;
    if (typeof walls !== "string" || !/^[012]{64}$/.test(walls) || !wallsFit(walls) || !bothThrough(p, walls)) return false;
    const home = rowOf(p[0]) === goalRow(1) ? "b" : rowOf(p[1]) === goalRow(2) ? "r" : "";
    return w === home;
  }

  /* ---------- scoring ---------- */

  const STEP_WORTH = 20, WALL_WORTH = 15, RACE = 1000;

  /**
   * MinnieMax's scorer: what the position is worth to `player`. A win scores WIN plus the moves
   * left to look ahead, so a sooner one scores higher. Otherwise it's how near they are to their
   * goal, and the walls they have left. MinnieMax takes the other side's score away from it.
   */
  function getStateScore(state, player, movesRemaining, lastPlayer) {
    if (state.w) return state.w === symbolOf(player) ? WIN + movesRemaining : 0;
    const mine = stepsLeft(state, player);
    let score = state.left[player - 1] * WALL_WORTH - mine * STEP_WORTH;
    // With no walls left on either side it's a plain race, so whoever is ahead is all but home.
    if (!state.left[0] && !state.left[1] && lastPlayer) {
      const theirs = stepsLeft(state, other(player));
      if (lastPlayer === player ? mine < theirs : mine <= theirs) score += RACE;
    }
    return score;
  }

  /** What a score from MinnieMax means for the player it was asked for. */
  const outcome = (score) => (score >= WIN / 2 ? "win" : score <= -WIN / 2 ? "lose" : "even");

  const keyOf = (state, player) => `${state.walls}${state.p[0]},${state.p[1]},${state.left[0]},${state.left[1]},${player}`;

  const api = {
    SIDE, SIZE, CROSS, CROSSINGS, WALLS, ACROSS, UPDOWN, WIN, NAMES, NONE, symbolOf, other, enemy, isOver, rowOf, goalRow, initialState,
    squareName, crossName, mazeOf, stepsLeft, pathOf, stepsOf, fits, withWall, wallProblem, wallsAcross, getMoves, isLegal, getNextState,
    wallsFit, boardProblem, isValid, getStateScore, outcome, keyOf,
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Quoridor = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
