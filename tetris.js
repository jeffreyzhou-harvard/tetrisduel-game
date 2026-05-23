// Core Tetris engine: board state, pieces, movement, rotation, scoring.
// Pure logic — no DOM access — so it can be reused by the bot's lookahead search.

export const COLS = 10;
export const ROWS = 20;

// Standard Tetromino definitions using SRS-style 4x4 rotation matrices for I and O,
// 3x3 for the rest. Each piece has 4 rotation states.
// 0 = empty cell, non-zero = filled (the value is the color id).
export const PIECES = {
  I: {
    color: 1,
    rotations: [
      [
        [0, 0, 0, 0],
        [1, 1, 1, 1],
        [0, 0, 0, 0],
        [0, 0, 0, 0],
      ],
      [
        [0, 0, 1, 0],
        [0, 0, 1, 0],
        [0, 0, 1, 0],
        [0, 0, 1, 0],
      ],
      [
        [0, 0, 0, 0],
        [0, 0, 0, 0],
        [1, 1, 1, 1],
        [0, 0, 0, 0],
      ],
      [
        [0, 1, 0, 0],
        [0, 1, 0, 0],
        [0, 1, 0, 0],
        [0, 1, 0, 0],
      ],
    ],
  },
  O: {
    color: 2,
    rotations: [
      [
        [2, 2],
        [2, 2],
      ],
      [
        [2, 2],
        [2, 2],
      ],
      [
        [2, 2],
        [2, 2],
      ],
      [
        [2, 2],
        [2, 2],
      ],
    ],
  },
  T: {
    color: 3,
    rotations: [
      [
        [0, 3, 0],
        [3, 3, 3],
        [0, 0, 0],
      ],
      [
        [0, 3, 0],
        [0, 3, 3],
        [0, 3, 0],
      ],
      [
        [0, 0, 0],
        [3, 3, 3],
        [0, 3, 0],
      ],
      [
        [0, 3, 0],
        [3, 3, 0],
        [0, 3, 0],
      ],
    ],
  },
  S: {
    color: 4,
    rotations: [
      [
        [0, 4, 4],
        [4, 4, 0],
        [0, 0, 0],
      ],
      [
        [0, 4, 0],
        [0, 4, 4],
        [0, 0, 4],
      ],
      [
        [0, 0, 0],
        [0, 4, 4],
        [4, 4, 0],
      ],
      [
        [4, 0, 0],
        [4, 4, 0],
        [0, 4, 0],
      ],
    ],
  },
  Z: {
    color: 5,
    rotations: [
      [
        [5, 5, 0],
        [0, 5, 5],
        [0, 0, 0],
      ],
      [
        [0, 0, 5],
        [0, 5, 5],
        [0, 5, 0],
      ],
      [
        [0, 0, 0],
        [5, 5, 0],
        [0, 5, 5],
      ],
      [
        [0, 5, 0],
        [5, 5, 0],
        [5, 0, 0],
      ],
    ],
  },
  J: {
    color: 6,
    rotations: [
      [
        [6, 0, 0],
        [6, 6, 6],
        [0, 0, 0],
      ],
      [
        [0, 6, 6],
        [0, 6, 0],
        [0, 6, 0],
      ],
      [
        [0, 0, 0],
        [6, 6, 6],
        [0, 0, 6],
      ],
      [
        [0, 6, 0],
        [0, 6, 0],
        [6, 6, 0],
      ],
    ],
  },
  L: {
    color: 7,
    rotations: [
      [
        [0, 0, 7],
        [7, 7, 7],
        [0, 0, 0],
      ],
      [
        [0, 7, 0],
        [0, 7, 0],
        [0, 7, 7],
      ],
      [
        [0, 0, 0],
        [7, 7, 7],
        [7, 0, 0],
      ],
      [
        [7, 7, 0],
        [0, 7, 0],
        [0, 7, 0],
      ],
    ],
  },
};

export const PIECE_TYPES = ["I", "O", "T", "S", "Z", "J", "L"];

// Hex colors for each color id; index 0 reserved for empty.
export const COLORS = [
  "#10131a", // empty (board background tile)
  "#22d3ee", // I — cyan
  "#facc15", // O — yellow
  "#a855f7", // T — purple
  "#22c55e", // S — green
  "#ef4444", // Z — red
  "#3b82f6", // J — blue
  "#f97316", // L — orange
];

export function createEmptyBoard() {
  const board = new Array(ROWS);
  for (let r = 0; r < ROWS; r++) board[r] = new Array(COLS).fill(0);
  return board;
}

export function cloneBoard(board) {
  const out = new Array(board.length);
  for (let r = 0; r < board.length; r++) out[r] = board[r].slice();
  return out;
}

// 7-bag randomizer: every 7-piece "bag" contains each tetromino exactly once,
// shuffled — this is the standard modern Tetris RNG and prevents drought streaks.
export class BagRandomizer {
  constructor(seed = null) {
    this.bag = [];
    this.seed = seed;
    this._refill();
  }
  _refill() {
    const next = PIECE_TYPES.slice();
    for (let i = next.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [next[i], next[j]] = [next[j], next[i]];
    }
    this.bag.push(...next);
  }
  next() {
    if (this.bag.length === 0) this._refill();
    return this.bag.shift();
  }
  peek(n = 1) {
    while (this.bag.length < n) this._refill();
    return this.bag.slice(0, n);
  }
}

export function spawnPiece(type) {
  const def = PIECES[type];
  const shape = def.rotations[0];
  // Center horizontally; spawn just inside the top of the playfield.
  const x = Math.floor((COLS - shape[0].length) / 2);
  const y = type === "I" ? -1 : 0;
  return { type, rotation: 0, x, y };
}

export function getShape(piece) {
  return PIECES[piece.type].rotations[piece.rotation];
}

export function collides(board, piece, dx = 0, dy = 0, rotation = piece.rotation) {
  const shape = PIECES[piece.type].rotations[rotation];
  const px = piece.x + dx;
  const py = piece.y + dy;
  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r].length; c++) {
      if (!shape[r][c]) continue;
      const x = px + c;
      const y = py + r;
      if (x < 0 || x >= COLS || y >= ROWS) return true;
      if (y >= 0 && board[y][x]) return true;
    }
  }
  return false;
}

// SRS-lite wall kick offsets — gives rotations a chance to nudge into place
// against walls or other pieces. Not full SRS but good enough for casual play.
const KICKS = [
  [0, 0],
  [-1, 0],
  [1, 0],
  [0, -1],
  [-2, 0],
  [2, 0],
];

export function tryRotate(board, piece, dir) {
  const newRot = (piece.rotation + (dir > 0 ? 1 : 3)) % 4;
  for (const [kx, ky] of KICKS) {
    if (!collides(board, piece, kx, ky, newRot)) {
      return { ...piece, rotation: newRot, x: piece.x + kx, y: piece.y + ky };
    }
  }
  return null;
}

export function lockPiece(board, piece) {
  const shape = getShape(piece);
  const out = cloneBoard(board);
  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r].length; c++) {
      if (!shape[r][c]) continue;
      const x = piece.x + c;
      const y = piece.y + r;
      if (y >= 0 && y < ROWS && x >= 0 && x < COLS) out[y][x] = shape[r][c];
    }
  }
  return out;
}

export function clearLines(board) {
  const kept = [];
  let cleared = 0;
  for (let r = 0; r < ROWS; r++) {
    if (board[r].every((v) => v !== 0)) cleared++;
    else kept.push(board[r]);
  }
  while (kept.length < ROWS) kept.unshift(new Array(COLS).fill(0));
  return { board: kept, cleared };
}

// Standard NES-ish line-clear scoring scaled by level.
export const LINE_SCORES = [0, 100, 300, 500, 800];

export function scoreForClear(cleared, level) {
  return LINE_SCORES[cleared] * (level + 1);
}

// Drop interval (ms per gravity step) by level — gets faster as level rises.
export function gravityForLevel(level) {
  const table = [800, 720, 630, 550, 470, 380, 300, 220, 160, 110, 80, 80, 80, 70, 70, 70, 50, 50, 50, 30, 20];
  return table[Math.min(level, table.length - 1)];
}

// Drop the piece as far as it can go without colliding. Used for hard-drop
// and for the bot's placement search (it only ever locks pieces from the
// resting position of any (rotation, column) combination).
export function hardDropPosition(board, piece) {
  let p = { ...piece };
  while (!collides(board, p, 0, 1)) p = { ...p, y: p.y + 1 };
  return p;
}
