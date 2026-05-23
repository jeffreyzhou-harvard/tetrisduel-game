# Tetris Duel

A modern Tetris simulator built with vanilla HTML/CSS/JS that lets you play head-to-head against a heuristic AI bot with four difficulty levels.

![side-by-side player vs bot Tetris boards with score and next-piece panels](docs/preview.png)

## Features

- **Standard Tetris gameplay** — 7-bag randomizer, soft/hard drops, ghost piece, SRS-style wall kicks, line-clear scoring, and gravity that ramps up with level.
- **Side-by-side player vs bot mode** — your board on the left, the bot's on the right.
- **Score & next-block visualizers** — both sides display live score, lines cleared, current level, and a preview of the upcoming piece.
- **Four bot difficulties** — *Easy*, *Medium*, *Hard*, *Expert* — each with different heuristic weights, lookahead depth, blunder rate, and gravity speed.
- **Win condition** — first to top out loses. If both top out, highest score wins.

## Quick start

The game has no build step and no dependencies. Just serve the folder over HTTP (ES modules require it) and open `index.html`.

```bash
# from the project root
python3 -m http.server 8000
# then open http://localhost:8000/
```

Any static file server works (`npx serve`, `php -S`, etc.).

## Controls

| Key | Action |
| --- | --- |
| `←` / `→` | Move left / right |
| `↓` | Soft drop |
| `↑` or `X` | Rotate clockwise |
| `Z` | Rotate counter-clockwise |
| `Space` | Hard drop |
| `P` | Pause |

## How the bot works

The bot in `bot.js` uses a Dellacherie-style heuristic. For every legal `(rotation, column)` placement it can reach by rotating + sliding + hard-dropping, it simulates the resulting board and scores it with:

```
score = wH · aggregateHeight
      + wL · linesCleared
      + wO · holes
      + wB · bumpiness
```

The four difficulty presets vary:

| Difficulty | Lookahead | Blunder rate | Move delay | Gravity scale | Heuristic weights |
| ---------- | --------- | ------------ | ---------- | ------------- | --- |
| **Easy**   | 0         | 35%          | 320 ms     | 1.6× (slow)   | mild |
| **Medium** | 0         | 10%          | 200 ms     | 1.0×          | balanced |
| **Hard**   | 1 piece   | 0%           | 110 ms     | 0.7×          | tuned |
| **Expert** | 1 piece   | 0%           | 60 ms      | 0.45× (fast)  | Dellacherie-ish |

- **Lookahead** = whether the bot considers the next piece when scoring placements.
- **Blunder rate** = chance of picking a random legal placement instead of the best one (gives weaker bots a more human, beatable feel).
- **Move delay** = ms between bot inputs (rotate / shift / drop).
- **Gravity scale** = multiplier on the bot's drop interval; the bot's own pieces fall slower at low difficulty so it has more time to play.

## Project layout

| File          | Purpose |
| ------------- | --- |
| `index.html`  | Markup, layout, and asset references |
| `styles.css`  | Modern dark UI styling |
| `tetris.js`   | Pure game engine (pieces, board, rotation, line-clear, scoring) |
| `bot.js`      | Bot AI: placement enumeration + heuristic scoring + difficulty presets |
| `main.js`     | Renderer, input handling, two `Game` instances + bot driver, win/loss flow |

`tetris.js` exports only pure functions, so the bot reuses the same collision / drop / clear logic the player uses.

## License

MIT — do whatever you'd like with it.
