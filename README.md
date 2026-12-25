# Quoridor Trainer

1. Go here: https://bracketdash.github.io/quoridor/
2. Play the game as normal. Blue goes first, from the bottom to the top. Tap a dot to step there, or tap a gap between squares to try a wall. The wall shows in place, with how many steps it costs each side: tap it again to turn it, or tap another gap to move it, then tap Place wall. Pawns slide to their new square, and MinnieMax's walls slide into place. The last wall put down is edged in yellow, and the square a pawn has just left is outlined. The arrow at the top right switches between normal and fast animations. (If your device is set to reduce motion, the board just changes.) Sitting on Red's side? Tap the arrows above the board to turn it around.
3. See the best next move: a step to the faint pawn, or a wall on the striped line. Above the board is how far each side has to go and how many walls they have left, and the dotted lines show each side's shortest way.
4. To match a game already in progress, tap Edit board. Tap gaps to put down walls or take them off, choose a pawn and tap where it is, and set how many walls each side has left. Then tap Done. Switch whose turn it is at any time and undo moves (on a phone, with the arrow beside whose turn it is).
5. Or play against MinnieMax: the control bar has a row for each player: P1 for Blue (who moves first) and P2 for Red. Choose Low, Mid or High in one row and MinnieMax plays that side by itself, thinking that hard; Manual, the default, is you. The best move always shows on your turns (*Highlight best move*, under the rows, stays on): this is for finding good moves, not a replacement for the real game. Choose an effort in both rows to watch MinnieMax play itself.

## How it works

The rules are the two-player game's: ten walls each, a pawn that jumps over the other when they're face to face (or goes to either side, if a wall or the edge is behind it), and no wall that shuts a pawn in.

The suggestions come from [MinnieMax](https://github.com/bracketdash/minnie-max), which assumes both players play their best. It gets about 1 second to think over a suggestion; when it plays a side, Low, Mid or High gives it about half a second, 1 second or 4.6 seconds.

A turn can have over 130 legal moves, nearly all of them walls that do nothing yet. So MinnieMax only looks at the steps, and at the walls that make the other side's way longer. That lets it see about six moves ahead at the start and more once walls run out, but it means a clever wall that only pays off later can surprise it. So the page says a side *should* win while the other still has walls, and *can force a win* only when they have none. Beyond the moves it can see, it judges a board by how many steps each side has to go and how many walls they have left.

## Built with

[MinnieMax](https://bracketdash.github.io/minnie-max/) does the thinking and draws the control bar, and [Playset](https://bracketdash.github.io/playset/) draws the page: its stylesheet, the pawns, the help window and the light / dark / system switch. Playset's utils plugin moves between the gaps with the arrow keys. All of it loads from jsDelivr, so the folder is just the page, `app.js` (the page's code), `quoridor.js` (the rules and scoring) and `styles.css`. Open `index.html` straight from disk, or see it live.

Tests: `npm install`, then `npm test`. `tests/quoridor.test.js` checks steps and jumps, walls, shortest ways, winning and old saves, checks MinnieMax against a plain search on positions with a forced result, and plays random games. `tests/page.test.js` checks that `index.html` asks for the newest copy of each file. Run `npm run stamp` after changing one, so nobody's browser mixes the new page with an old file it had saved.
