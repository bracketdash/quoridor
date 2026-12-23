// Run with: npm test, or node tests/quoridor.test.js   (FUZZ=n for more random games)
"use strict";
const Q = require("../quoridor.js");
const { seeded } = require("playset/utils").random;
const { check, eq, section, done } = require("./check.js").suite();

/** A square by its name: a1 is blue's left corner. */
const sq = (name) => (9 - +name[1]) * 9 + "abcdefghi".indexOf(name[0]);
/** A crossing by its name: the square to its lower left. */
const cross = (name) => (8 - +name[1]) * 8 + "abcdefgh".indexOf(name[0]);
/** Walls from names: "e3-" is across, "e3|" is up and down. */
const wallsOf = (...names) => names.reduce((w, n) => Q.withWall(w, cross(n), n[2] === "-" ? Q.ACROSS : Q.UPDOWN), Q.NONE);
const board = (blue, red, walls = Q.NONE, left = [10, 10]) => ({ p: [sq(blue), sq(red)], walls, left, w: "" });
const steps = (state, player) => Q.stepsOf(state, player).map(Q.squareName).sort();

/* ---------- MinnieMax on its own: the app's search, with no page ---------- */
const MinnieMax = require("minnie-max");
const timer = global.setTimeout;
global.setTimeout = (fn, ms, ...args) => (ms ? timer(fn, ms, ...args) : setImmediate(fn, ...args));
const search = (state, player, movesAhead) =>
  new MinnieMax({
    getMoves: (a) => Q.getMoves(a.state, a.player),
    getNextState: (a) => Q.getNextState(a.state, a.player, a.move),
    getStateScore: (a) => Q.getStateScore(a.state, a.player, a.movesRemaining, a.lastPlayer),
    isGameOver: (a) => Q.isOver(a.state),
    getStateKey: (a) => Q.keyOf(a.state, a.player),
    maxMovesAhead: movesAhead, efforts: { medium: Infinity },
  }).getScoredMoves(state, player);

/** Every legal move, not only the ones MinnieMax looks at. */
function allMoves(state, player) {
  const moves = Q.stepsOf(state, player).map((to) => ({ to }));
  for (let at = 0; at < Q.CROSSINGS; at++) for (const dir of [Q.ACROSS, Q.UPDOWN]) if (!Q.wallProblem(state, player, at, dir)) moves.push({ at, dir });
  return moves;
}

/** Plain search of every legal move: 1 if the player to move can force a win within `depth` moves, -1 if they lose, 0 neither. */
function forced(state, player, depth) {
  if (state.w) return state.w === Q.symbolOf(player) ? 1 : -1;
  if (!depth) return 0;
  let best = -1;
  for (const m of allMoves(state, player)) {
    const next = Q.getNextState(state, player, m);
    best = Math.max(best, -forced(next.state, next.player, depth - 1));
    if (best === 1) break;
  }
  return best;
}

(async () => {
  section("Setup and names", () => {
    const s = Q.initialState();
    eq("the pawns start in the middle of their own sides", s.p.map(Q.squareName), ["e1", "e9"]);
    eq("eight steps each", [Q.stepsLeft(s, 1), Q.stepsLeft(s, 2)], [8, 8]);
    eq("names match the squares", [Q.squareName(0), Q.squareName(80), Q.crossName(0), Q.crossName(63)], ["a9", "i1", "a8", "h1"]);
    eq("a first turn has 3 steps and 128 walls", allMoves(s, 1).length, 131);
  });

  section("Steps and jumps", () => {
    eq("one square any way", steps(board("e5", "a9"), 1), ["d5", "e4", "e6", "f5"]);
    eq("not off the board", steps(board("a1", "e9"), 1), ["a2", "b1"]);
    eq("a wall across stops a step up", steps(board("e5", "a9", wallsOf("e5-")), 1), ["d5", "e4", "f5"]);
    eq("both squares along it are stopped", steps(board("f5", "a9", wallsOf("e5-")), 1), ["e5", "f4", "g5"]);
    eq("a wall up and down stops a step right", steps(board("e5", "a9", wallsOf("e5|")), 1), ["d5", "e4", "e6"]);
    eq("face to face, it jumps over", steps(board("e5", "e6"), 1), ["d5", "e4", "e7", "f5"]);
    eq("with a wall behind, it goes to either side", steps(board("e5", "e6", wallsOf("e6-")), 1), ["d5", "d6", "e4", "f5", "f6"]);
    eq("but not through a wall there", steps(board("e5", "e6", wallsOf("e6-", "d6|")), 1), ["d5", "e4", "f5", "f6"]);
    eq("the edge of the board counts as behind", steps(board("a5", "b5"), 2), ["b4", "b6", "a4", "a6", "c5"].sort());
    eq("no jump with a wall between them", steps(board("e5", "e6", wallsOf("e5-")), 1), ["d5", "e4", "f5"]);
  });

  section("Walls", () => {
    const s = board("e1", "e9", wallsOf("d4-"));
    const why = (name) => Q.wallProblem(s, 1, cross(name), name[2] === "-" ? Q.ACROSS : Q.UPDOWN);
    eq("can't cross", why("d4|"), "room");
    eq("can't overlap in line", [why("c4-"), why("e4-")], ["room", "room"]);
    eq("can follow on, or meet at a T", [why("b4-"), why("f4-"), why("c4|"), why("e4|")], ["", "", "", ""]);
    check("the row's end isn't next to the next row's start", Q.fits(wallsOf("h5-"), cross("a4-"), Q.ACROSS));
    eq("none left, none placed", Q.wallProblem({ ...s, left: [0, 5] }, 1, 0, Q.ACROSS), "left");
    // A wall over a1 and b1, then one beside b1, would leave blue nowhere to go.
    const corner = board("a1", "e9", wallsOf("c2-"));
    check("a wall can't shut a pawn in", Q.wallProblem({ ...corner, walls: wallsOf("a1-") }, 2, cross("b1|"), Q.UPDOWN) === "path");
    check("but it can go where there's still a way", Q.wallProblem(corner, 2, cross("b1|"), Q.UPDOWN) === "");
    const next = Q.getNextState(s, 1, { at: cross("e6-"), dir: Q.UPDOWN });
    eq("placing one uses it up and passes the turn", [next.state.left, next.state.walls[cross("e6-")], next.player], [[9, 10], "2", 2]);
  });

  section("The shortest way", () => {
    eq("goes round a wall", Q.stepsLeft(board("e5", "a9", wallsOf("e5-")), 1), 5);
    const s = board("e5", "e6", wallsOf("e5-", "c5-", "g5-"));
    const path = Q.pathOf(s, 1);
    eq("is as long as the count", path.length - 1, Q.stepsLeft(s, 1));
    check("and never goes through a wall", path.every((i, k) => !k || Q.wallsAcross(path[k - 1], i).every((code) => +s.walls[code >> 2] !== (code & 3))));
  });

  section("Winning, saves and boards", () => {
    const won = Q.getNextState(board("e8", "a5"), 1, { to: sq("e9") });
    eq("reaching the far side wins", [won.state.w, Q.getMoves(won.state, 2)], ["b", []]);
    eq("a winning step is the only one worth a look", Q.getMoves(board("e8", "a5"), 1).map((m) => Q.squareName(m.to))[0], "e9");
    check("good saves", [Q.initialState(), won.state, board("e5", "e6", wallsOf("e5-"))].every((s) => Q.isValid(JSON.parse(JSON.stringify(s)))));
    const s = Q.initialState();
    const bad = [null, 7, {}, { ...s, p: [4, 4] }, { ...s, p: [76, 81] }, { ...s, w: "b" }, { ...s, left: [11, 10] }, { ...s, walls: "0" }, { ...s, walls: wallsOf("d4-", "e4-") }, { ...won.state, w: "" }];
    check("bad ones", bad.every((x) => !Q.isValid(x)), bad.map(Q.isValid));
    eq("what's wrong with a board", [Q.boardProblem([sq("e9"), sq("e5")], Q.NONE), Q.boardProblem([sq("a1"), sq("e5")], wallsOf("a1-", "b1|")), Q.boardProblem([sq("e1"), sq("e9")], Q.NONE)], ["pawn", "path", ""]);
  });

  section("Scoring", () => {
    const s = board("e3", "e7", Q.NONE, [0, 0]);
    check("in a plain race, whoever is to move wins a tie", Q.getStateScore(s, 1, 0, 2) > Q.getStateScore(s, 2, 0, 2) + 500);
    check("a step nearer is worth more than a wall", Q.getStateScore(board("e2", "e9", Q.NONE, [9, 10]), 1, 0, 1) > Q.getStateScore(board("e1", "e9"), 1, 0, 1));
    eq("a sooner win scores higher", Q.getStateScore({ ...s, w: "b" }, 1, 4), Q.WIN + 4);
  });

  await section("MinnieMax against a plain search", async () => {
    const rng = seeded(5), pick = (list) => list[Math.floor(rng() * list.length)];
    let tried = 0, agree = 0, wins = 0;
    for (let g = 0; g < 3000 && tried < 40; g++) {
      // A few random walls, few or none left, and the pawns near home.
      let state = { p: [9 + Math.floor(rng() * 27), 45 + Math.floor(rng() * 27)], walls: Q.NONE, left: [10, 10], w: "" };
      for (let k = 0; k < 12; k++) {
        const m = pick(allMoves(state, 1).filter((x) => x.dir));
        state = { ...state, walls: Q.withWall(state.walls, m.at, m.dir) };
      }
      state.left = g % 2 ? [0, 0] : [1, 0];
      const truth = forced(state, 1, 3);
      if (!truth || (truth === 1 && wins >= 25)) continue;
      tried++;
      if (truth === 1) wins++;
      const best = (await search(state, 1, 3))[0];
      if (Q.outcome(best.score) === (truth === 1 ? "win" : "lose")) agree++;
    }
    check(`it finds the same forced results within 3 moves (${tried} positions, ${wins} of them wins)`, tried >= 30 && agree === tried && wins > 5 && wins < tried, [agree, tried, wins]);
  });

  await section("A good first wall", async () => {
    // Red is two steps from home and blue is five away, so blue has to put a wall in the way.
    const best = (await search(board("e4", "e3", Q.NONE, [5, 0]), 1, 4))[0];
    check("it blocks when it's behind", !!best.move.dir, best);
  });

  section("Random games", () => {
    const fuzz = Number(process.env.FUZZ) || 150;
    const rng = seeded(9), pick = (list) => list[Math.floor(rng() * list.length)];
    let ok = 0, sound = 0, looked = 0;
    for (let g = 0; g < fuzz; g++) {
      let state = Q.initialState(), player = 1, fine = true;
      for (let t = 0; t < 2000 && !state.w; t++) {
        const to = Q.stepsOf(state, player), good = Q.getMoves(state, player);
        looked++;
        if (good.every((m) => Q.isLegal(state, player, m))) sound++;
        if (!to.length || !Q.isValid(state)) { fine = false; break; }
        const walls = state.left[player - 1] && rng() < 0.4 ? allMoves(state, player).filter((m) => m.dir) : [];
        // Mostly toward home, so that games end.
        const move = walls.length ? pick(walls) : rng() < 0.6 ? good[0] : { to: pick(to) };
        ({ state, player } = Q.getNextState(state, player, move));
      }
      if (fine && state.w && Q.isValid(state)) ok++;
    }
    eq(`every game ends with a winner, and a pawn can always step (${fuzz} games)`, ok, fuzz);
    eq("every move MinnieMax looks at is legal", sound, looked);
  });

  done();
})();
