// Heuristic Tetris bot.
//
// For each (rotation, column) the current piece can be placed in, simulate the
// hard-drop, score the resulting board with a weighted heuristic, and pick the
// best plan. Optionally we look one piece ahead (the visible "next" piece) and
// take max over its placements — much stronger play, used for harder difficulties.
//
// Heuristic is the well-known El-Tetris / Dellacherie style:
//   score = a*aggregateHeight + b*linesCleared + c*holes + d*bumpiness
// (a, c, d are negative; b is positive). Tuning the weights + lookahead +
// random "blunder" rate gives us four distinct difficulty levels.

import {
  PIECES,
  COLS,
  ROWS,
  cloneBoard,
  collides,
  hardDropPosition,
  lockPiece,
  clearLines,
} from "./tetris.js";

export const DIFFICULTIES = {
  easy: {
    label: "Easy",
    weights: { height: -0.3, lines: 0.4, holes: -0.4, bumpiness: -0.1 },
    lookahead: 0,
    blunderRate: 0.35, // 35% of moves: pick a random legal placement instead of the best
    moveDelay: 320,    // ms per bot move (slower = easier)
    gravityScale: 1.6, // bot's pieces fall slower than player's
  },
  medium: {
    label: "Medium",
    weights: { height: -0.5, lines: 0.7, holes: -0.7, bumpiness: -0.2 },
    lookahead: 0,
    blunderRate: 0.10,
    moveDelay: 200,
    gravityScale: 1.0,
  },
  hard: {
    label: "Hard",
    weights: { height: -0.51, lines: 0.76, holes: -0.36, bumpiness: -0.18 },
    lookahead: 1,
    blunderRate: 0.0,
    moveDelay: 110,
    gravityScale: 0.7,
  },
  expert: {
    // Roughly Dellacherie's published weights — strong play.
    label: "Expert",
    weights: { height: -0.66, lines: 0.99, holes: -1.46, bumpiness: -0.24 },
    lookahead: 1,
    blunderRate: 0.0,
    moveDelay: 60,
    gravityScale: 0.45,
  },
};

// --- Board metrics --------------------------------------------------------

function columnHeights(board) {
  const heights = new Array(COLS).fill(0);
  for (let c = 0; c < COLS; c++) {
    for (let r = 0; r < ROWS; r++) {
      if (board[r][c]) {
        heights[c] = ROWS - r;
        break;
      }
    }
  }
  return heights;
}

function countHoles(board, heights) {
  let holes = 0;
  for (let c = 0; c < COLS; c++) {
    const top = ROWS - heights[c];
    for (let r = top + 1; r < ROWS; r++) {
      if (!board[r][c]) holes++;
    }
  }
  return holes;
}

function bumpiness(heights) {
  let total = 0;
  for (let c = 0; c < heights.length - 1; c++) {
    total += Math.abs(heights[c] - heights[c + 1]);
  }
  return total;
}

function evaluate(board, weights, linesCleared) {
  const heights = columnHeights(board);
  const aggregateHeight = heights.reduce((a, b) => a + b, 0);
  const holes = countHoles(board, heights);
  const bumps = bumpiness(heights);
  return (
    weights.height * aggregateHeight +
    weights.lines * linesCleared +
    weights.holes * holes +
    weights.bumpiness * bumps
  );
}

// --- Placement enumeration ------------------------------------------------

// Yields every distinct landing position the piece can reach by horizontal
// translation + rotation followed by a hard drop. Good enough for SRS-free
// placement (we don't model tucks / spin-ins, which is fine for a heuristic).
function* enumeratePlacements(board, type) {
  const def = PIECES[type];
  for (let rot = 0; rot < def.rotations.length; rot++) {
    const shape = def.rotations[rot];
    for (let x = -2; x <= COLS; x++) {
      const piece = { type, rotation: rot, x, y: 0 };
      // Skip placements that don't fit at the spawn row.
      if (collides(board, piece)) continue;
      const dropped = hardDropPosition(board, piece);
      yield dropped;
    }
  }
}

function applyPlacement(board, piece) {
  const after = lockPiece(board, piece);
  const { board: cleared, cleared: lines } = clearLines(after);
  return { board: cleared, lines };
}

// --- Public API -----------------------------------------------------------

// Returns the best plan for a piece given the current board and (optionally)
// the next piece for one-ply lookahead. A "plan" is a target {rotation, x}.
export function planBestMove(board, currentType, nextType, difficulty) {
  const cfg = typeof difficulty === "string" ? DIFFICULTIES[difficulty] : difficulty;
  const { weights, lookahead, blunderRate } = cfg;

  const placements = [];
  for (const p of enumeratePlacements(board, currentType)) placements.push(p);
  if (placements.length === 0) return null;

  // Easy bot occasionally picks any legal placement to feel beatable.
  if (blunderRate > 0 && Math.random() < blunderRate) {
    const p = placements[Math.floor(Math.random() * placements.length)];
    return { rotation: p.rotation, x: p.x };
  }

  let best = null;
  let bestScore = -Infinity;

  for (const placement of placements) {
    const { board: b1, lines: l1 } = applyPlacement(board, placement);

    let score;
    if (lookahead > 0 && nextType) {
      // For lookahead, pick the *best* response with the next piece — assumes
      // we can play perfectly with future pieces (optimistic but fast).
      let bestNext = -Infinity;
      let any = false;
      for (const nextPlacement of enumeratePlacements(b1, nextType)) {
        any = true;
        const { board: b2, lines: l2 } = applyPlacement(b1, nextPlacement);
        const s = evaluate(b2, weights, l1 + l2);
        if (s > bestNext) bestNext = s;
      }
      score = any ? bestNext : evaluate(b1, weights, l1);
    } else {
      score = evaluate(b1, weights, l1);
    }

    if (score > bestScore) {
      bestScore = score;
      best = placement;
    }
  }

  return best ? { rotation: best.rotation, x: best.x } : null;
}
