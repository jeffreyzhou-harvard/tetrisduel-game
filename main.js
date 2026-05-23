// Game controller: wires the engine, renderer, input, and bot AI together.
// Two independent Game instances run side-by-side — one driven by keyboard
// input, one driven by the bot's planner.

import {
  COLS,
  ROWS,
  COLORS,
  BagRandomizer,
  createEmptyBoard,
  spawnPiece,
  getShape,
  collides,
  tryRotate,
  lockPiece,
  clearLines,
  scoreForClear,
  gravityForLevel,
  hardDropPosition,
  PIECES,
} from "./tetris.js";

import { planBestMove, DIFFICULTIES } from "./bot.js";

const CELL = 30;          // px per cell on the main boards
const NEXT_CELL = 24;     // px per cell on the "next" preview canvas

// ---------------------------------------------------------------- rendering

function drawCell(ctx, x, y, colorId, size = CELL, opts = {}) {
  if (!colorId) return;
  const color = COLORS[colorId] || "#888";
  const px = x * size;
  const py = y * size;

  if (opts.ghost) {
    // Ghost piece: just an outlined rectangle in the piece's color.
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(px + 2, py + 2, size - 4, size - 4);
    return;
  }

  // Flat solid block with a subtle dark border for separation.
  ctx.fillStyle = color;
  ctx.fillRect(px + 1, py + 1, size - 2, size - 2);
}

function drawGrid(ctx, w, h) {
  ctx.strokeStyle = "rgba(255,255,255,0.04)";
  ctx.lineWidth = 1;
  for (let x = 0; x <= COLS; x++) {
    ctx.beginPath();
    ctx.moveTo(x * CELL + 0.5, 0);
    ctx.lineTo(x * CELL + 0.5, h);
    ctx.stroke();
  }
  for (let y = 0; y <= ROWS; y++) {
    ctx.beginPath();
    ctx.moveTo(0, y * CELL + 0.5);
    ctx.lineTo(w, y * CELL + 0.5);
    ctx.stroke();
  }
}

function renderBoard(canvas, board, piece) {
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawGrid(ctx, canvas.width, canvas.height);

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (board[r][c]) drawCell(ctx, c, r, board[r][c]);
    }
  }

  if (piece) {
    // Ghost piece — shows where it will land.
    const ghost = hardDropPosition(board, piece);
    const gShape = getShape(ghost);
    for (let r = 0; r < gShape.length; r++) {
      for (let c = 0; c < gShape[r].length; c++) {
        if (gShape[r][c]) drawCell(ctx, ghost.x + c, ghost.y + r, gShape[r][c], CELL, { ghost: true });
      }
    }
    const shape = getShape(piece);
    for (let r = 0; r < shape.length; r++) {
      for (let c = 0; c < shape[r].length; c++) {
        if (shape[r][c] && piece.y + r >= 0) {
          drawCell(ctx, piece.x + c, piece.y + r, shape[r][c]);
        }
      }
    }
  }
}

function renderNext(canvas, type) {
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!type) return;
  const shape = PIECES[type].rotations[0];
  // Tightly bound the shape so we can center it nicely.
  let minR = shape.length,
    maxR = -1,
    minC = shape[0].length,
    maxC = -1;
  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r].length; c++) {
      if (shape[r][c]) {
        if (r < minR) minR = r;
        if (r > maxR) maxR = r;
        if (c < minC) minC = c;
        if (c > maxC) maxC = c;
      }
    }
  }
  const w = (maxC - minC + 1) * NEXT_CELL;
  const h = (maxR - minR + 1) * NEXT_CELL;
  const offX = (canvas.width - w) / 2;
  const offY = (canvas.height - h) / 2;
  for (let r = minR; r <= maxR; r++) {
    for (let c = minC; c <= maxC; c++) {
      if (shape[r][c]) {
        const cx = (c - minC) * NEXT_CELL + offX;
        const cy = (r - minR) * NEXT_CELL + offY;
        ctx.fillStyle = COLORS[shape[r][c]];
        ctx.fillRect(cx + 1, cy + 1, NEXT_CELL - 2, NEXT_CELL - 2);
      }
    }
  }
}

// ---------------------------------------------------------------- Game core

class Game {
  constructor(opts) {
    this.opts = opts;
    this.boardCanvas = opts.boardCanvas;
    this.nextCanvas = opts.nextCanvas;
    this.scoreEl = opts.scoreEl;
    this.linesEl = opts.linesEl;
    this.levelEl = opts.levelEl;
    this.statusEl = opts.statusEl;
    this.onGameOver = opts.onGameOver || (() => {});
    this.gravityScale = opts.gravityScale ?? 1.0;
    this.reset(opts.seedRandomizer);
  }

  reset(rng) {
    this.bag = rng || new BagRandomizer();
    this.board = createEmptyBoard();
    this.score = 0;
    this.lines = 0;
    this.level = 0;
    this.gameOver = false;
    this.paused = false;
    this.dropAccum = 0;
    this.lastTime = performance.now();
    this.spawnNextPiece(true);
    this.render();
    this.updateHUD();
    this.setStatus("Ready");
  }

  setStatus(text, cls = "") {
    if (!this.statusEl) return;
    this.statusEl.textContent = text;
    this.statusEl.className = "status " + cls;
  }

  spawnNextPiece(initial = false) {
    if (initial) {
      this.current = spawnPiece(this.bag.next());
    } else {
      this.current = spawnPiece(this.nextType);
    }
    this.nextType = this.bag.next();

    // If the freshly-spawned piece collides immediately, the stack reached the
    // top — game over.
    if (collides(this.board, this.current)) {
      this.gameOver = true;
      this.setStatus("Game Over", "gameover");
      this.onGameOver(this);
    }
    if (this.opts.onSpawn) this.opts.onSpawn(this);
  }

  // Returns true if the move succeeded.
  tryMove(dx, dy) {
    if (this.gameOver || this.paused) return false;
    if (!collides(this.board, this.current, dx, dy)) {
      this.current = { ...this.current, x: this.current.x + dx, y: this.current.y + dy };
      return true;
    }
    return false;
  }

  rotate(dir = 1) {
    if (this.gameOver || this.paused) return false;
    const r = tryRotate(this.board, this.current, dir);
    if (r) {
      this.current = r;
      return true;
    }
    return false;
  }

  softDrop() {
    if (!this.tryMove(0, 1)) {
      this.lockAndAdvance();
    } else {
      // Soft-drop awards 1 point per cell in classic scoring.
      this.score += 1;
      this.updateHUD();
    }
  }

  hardDrop() {
    if (this.gameOver || this.paused) return;
    let cells = 0;
    while (this.tryMove(0, 1)) cells++;
    this.score += cells * 2; // 2pt per cell hard-dropped
    this.lockAndAdvance();
  }

  lockAndAdvance() {
    this.board = lockPiece(this.board, this.current);
    const { board, cleared } = clearLines(this.board);
    this.board = board;
    if (cleared > 0) {
      this.score += scoreForClear(cleared, this.level);
      this.lines += cleared;
      this.level = Math.floor(this.lines / 10);
    }
    this.updateHUD();
    this.spawnNextPiece(false);
  }

  // Called every animation frame; advances gravity by elapsed time.
  step(now) {
    if (this.gameOver || this.paused) {
      this.lastTime = now;
      return;
    }
    const dt = now - this.lastTime;
    this.lastTime = now;
    this.dropAccum += dt;
    const interval = gravityForLevel(this.level) * this.gravityScale;
    while (this.dropAccum >= interval) {
      this.dropAccum -= interval;
      if (!this.tryMove(0, 1)) {
        this.lockAndAdvance();
        if (this.gameOver) break;
      }
    }
  }

  updateHUD() {
    if (this.scoreEl) this.scoreEl.textContent = this.score.toLocaleString();
    if (this.linesEl) this.linesEl.textContent = this.lines;
    if (this.levelEl) this.levelEl.textContent = this.level;
  }

  render() {
    renderBoard(this.boardCanvas, this.board, this.gameOver ? null : this.current);
    renderNext(this.nextCanvas, this.nextType);
  }
}

// ---------------------------------------------------------------- Bot driver

// Wraps a Game with a planner that decides on a target {rotation, x} at every
// new spawn, then nudges the piece toward that target one move per tick.
class BotDriver {
  constructor(game, difficulty) {
    this.game = game;
    this.setDifficulty(difficulty);
    this.plan = null;
    this.lastMoveAt = 0;

    // Re-plan on every spawn (and whenever the difficulty changes).
    this.game.opts.onSpawn = () => this.replan();
    this.replan();
  }

  setDifficulty(name) {
    this.difficultyName = name;
    this.cfg = DIFFICULTIES[name];
    this.game.gravityScale = this.cfg.gravityScale;
  }

  replan() {
    if (this.game.gameOver) return;
    this.plan = planBestMove(this.game.board, this.game.current.type, this.game.nextType, this.cfg);
  }

  tick(now) {
    if (this.game.gameOver || this.game.paused || !this.plan) return;
    if (now - this.lastMoveAt < this.cfg.moveDelay) return;
    this.lastMoveAt = now;

    const piece = this.game.current;

    // Step 1: rotate to target rotation (one rotation per tick to look natural).
    if (piece.rotation !== this.plan.rotation) {
      const ok = this.game.rotate(1);
      if (!ok) {
        // Rotation blocked — accept the current rotation and replan with it
        // pinned in place so we don't loop forever.
        this.plan = { rotation: piece.rotation, x: this.plan.x };
      }
      return;
    }

    // Step 2: slide toward target column. If blocked horizontally, just drop.
    if (piece.x < this.plan.x) {
      if (!this.game.tryMove(1, 0)) this.game.hardDrop();
      return;
    }
    if (piece.x > this.plan.x) {
      if (!this.game.tryMove(-1, 0)) this.game.hardDrop();
      return;
    }

    // Step 3: aligned — hard drop.
    this.game.hardDrop();
  }
}

// ---------------------------------------------------------------- App wiring

const playerEls = {
  boardCanvas: document.getElementById("player-board"),
  nextCanvas: document.getElementById("player-next"),
  scoreEl: document.getElementById("player-score"),
  linesEl: document.getElementById("player-lines"),
  levelEl: document.getElementById("player-level"),
  statusEl: document.getElementById("player-status"),
};

const botEls = {
  boardCanvas: document.getElementById("bot-board"),
  nextCanvas: document.getElementById("bot-next"),
  scoreEl: document.getElementById("bot-score"),
  linesEl: document.getElementById("bot-lines"),
  levelEl: document.getElementById("bot-level"),
  statusEl: document.getElementById("bot-status"),
};

const difficultySelect = document.getElementById("difficulty");
const startBtn = document.getElementById("start-btn");
const pauseBtn = document.getElementById("pause-btn");
const botTag = document.getElementById("bot-difficulty-tag");
const overlay = document.getElementById("overlay");
const overlayTitle = document.getElementById("overlay-title");
const overlaySubtitle = document.getElementById("overlay-subtitle");
const overlayBtn = document.getElementById("overlay-btn");

let player = null;
let bot = null;
let botDriver = null;
let running = false;
let endedSides = new Set();

function buildGames() {
  const handleEnd = (which) => () => {
    endedSides.add(which);
    maybeFinish();
  };

  player = new Game({
    ...playerEls,
    gravityScale: 1.0,
    onGameOver: handleEnd("player"),
  });

  bot = new Game({
    ...botEls,
    gravityScale: DIFFICULTIES[difficultySelect.value].gravityScale,
    onGameOver: handleEnd("bot"),
  });

  botDriver = new BotDriver(bot, difficultySelect.value);
  botTag.textContent = DIFFICULTIES[difficultySelect.value].label;
}

function startGame() {
  endedSides = new Set();
  hideOverlay();
  buildGames();
  player.setStatus("Playing", "live");
  bot.setStatus("Playing", "live");
  pauseBtn.textContent = "Pause";
  running = true;
}

function maybeFinish() {
  if (endedSides.size === 0) return;
  const playerOut = player.gameOver;
  const botOut = bot.gameOver;

  // First side to top out loses if the other survived; otherwise compare scores.
  if (playerOut && !botOut) {
    return finish("Bot Wins", `The ${DIFFICULTIES[botDriver.difficultyName].label} bot stacked you out.`);
  }
  if (botOut && !playerOut) {
    return finish("You Win!", "You out-survived the bot. Try a harder difficulty?");
  }
  if (playerOut && botOut) {
    if (player.score > bot.score) return finish("You Win!", `Final score: ${player.score} vs ${bot.score}`);
    if (bot.score > player.score) return finish("Bot Wins", `Final score: ${player.score} vs ${bot.score}`);
    return finish("Tie", `Both topped out at ${player.score}`);
  }
}

function finish(title, subtitle) {
  running = false;
  showOverlay(title, subtitle);
}

function showOverlay(title, subtitle) {
  overlayTitle.textContent = title;
  overlaySubtitle.textContent = subtitle || "";
  overlay.classList.remove("hidden");
}

function hideOverlay() {
  overlay.classList.add("hidden");
}

function togglePause() {
  if (!player || !bot) return;
  const newState = !player.paused;
  player.paused = newState;
  bot.paused = newState;
  pauseBtn.textContent = newState ? "Resume" : "Pause";
  if (newState) {
    player.setStatus("Paused");
    bot.setStatus("Paused");
  } else {
    player.setStatus("Playing", "live");
    bot.setStatus("Playing", "live");
  }
}

// --- Input ---------------------------------------------------------------

const heldKeys = new Set();
const repeatTimers = new Map();
const REPEAT_DELAY = 140; // initial delay before key repeat starts (ms)
const REPEAT_RATE = 50;   // interval between repeats (ms)

function handleKeyAction(code) {
  if (!player || player.gameOver) return;
  switch (code) {
    case "ArrowLeft":
      player.tryMove(-1, 0);
      break;
    case "ArrowRight":
      player.tryMove(1, 0);
      break;
    case "ArrowDown":
      player.softDrop();
      break;
    case "ArrowUp":
    case "KeyX":
      player.rotate(1);
      break;
    case "KeyZ":
      player.rotate(-1);
      break;
    case "Space":
      player.hardDrop();
      break;
  }
}

window.addEventListener("keydown", (e) => {
  if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"].includes(e.code)) {
    e.preventDefault();
  }
  if (e.code === "KeyP") {
    togglePause();
    return;
  }
  if (heldKeys.has(e.code)) return;
  heldKeys.add(e.code);
  handleKeyAction(e.code);

  // Auto-repeat for movement keys (left/right/down) — feels much better than
  // having to mash the arrow keys.
  if (["ArrowLeft", "ArrowRight", "ArrowDown"].includes(e.code)) {
    const t = setTimeout(() => {
      const interval = setInterval(() => handleKeyAction(e.code), REPEAT_RATE);
      repeatTimers.set(e.code, { type: "interval", id: interval });
    }, REPEAT_DELAY);
    repeatTimers.set(e.code, { type: "timeout", id: t });
  }
});

window.addEventListener("keyup", (e) => {
  heldKeys.delete(e.code);
  const t = repeatTimers.get(e.code);
  if (t) {
    if (t.type === "timeout") clearTimeout(t.id);
    else clearInterval(t.id);
    repeatTimers.delete(e.code);
  }
});

// --- UI events -----------------------------------------------------------

startBtn.addEventListener("click", startGame);
overlayBtn.addEventListener("click", startGame);
pauseBtn.addEventListener("click", togglePause);

difficultySelect.addEventListener("change", () => {
  if (botDriver) {
    botDriver.setDifficulty(difficultySelect.value);
    botTag.textContent = DIFFICULTIES[difficultySelect.value].label;
    botDriver.replan();
  } else {
    botTag.textContent = DIFFICULTIES[difficultySelect.value].label;
  }
});

// --- Main loop -----------------------------------------------------------

function loop(now) {
  if (player) {
    player.step(now);
    player.render();
  }
  if (bot) {
    bot.step(now);
    if (botDriver) botDriver.tick(now);
    bot.render();
  }
  requestAnimationFrame(loop);
}

// Build initial idle games so canvases aren't empty on load.
buildGames();
player.paused = true;
bot.paused = true;
player.setStatus("Press Start");
bot.setStatus("Idle");
showOverlay("Tetris Duel", "Choose a difficulty and press Start. Survive longer than the bot — or out-score it.");
overlayBtn.textContent = "Start";

requestAnimationFrame(loop);
