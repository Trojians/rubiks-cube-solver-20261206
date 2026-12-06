// Kociemba two-phase solver, implemented from the algorithm's published
// description (phase 1: reach the subgroup <U, D, R2, F2, L2, B2>; phase 2:
// solve inside it). Coordinates, move tables and pruning tables are all
// built here at startup from the cubie model in cube.ts; the search is an
// iterative-deepening depth-first search bounded by a node count, never by
// the clock, so a run is byte-for-byte reproducible.
//
// Coordinates:
//   twist    corner orientation, base 3 over co[0..6]            (2,187)
//   flip     edge orientation, base 2 over eo[0..10]             (2,048)
//   slice    positions of the four middle-slice edges FR..BR      (495)
//   slicePerm their order by position (Lehmer code)               (24)
//   corner6  corners URF..DLF: positions among 8 x order         (20,160)
//   edge6    edges UR..DF: positions among the 8 U/D slots x order(20,160)
//   parity   corner permutation parity                             (2)
// Phase 1 prunes on max(flip+slice depth, twist+slice depth); phase 2 on
// max(edge6+slicePerm+parity depth, corner6+slicePerm+parity depth).
// The combined tables are built by breadth-first search from the solved
// state; a queue BFS visits every state once.

import { BASIC, Cube } from './cube.ts';

// ---------------------------------------------------------------------------
// small combinatorics

function cnk(n: number, k: number): number {
  if (n < k || k < 0) return 0;
  if (k > n / 2) k = n - k;
  let s = 1;
  for (let i = n, j = 1; i !== n - k; i--, j++) {
    s *= i;
    s /= j;
  }
  return s;
}

function factorial(n: number): number {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}

/** Rank of k sorted positions chosen from n (combinadic). */
function combRank(positions: number[]): number {
  let rank = 0;
  for (let i = 0; i < positions.length; i++) rank += cnk(positions[i], i + 1);
  return rank;
}

/** The sorted positions of combinadic rank `rank` (k of n). */
function combUnrank(rank: number, n: number, k: number): number[] {
  const positions = new Array(k);
  for (let i = k - 1; i >= 0; i--) {
    let p = i;
    while (cnk(p + 1, i + 1) <= rank) p++;
    positions[i] = p;
    rank -= cnk(p, i + 1);
  }
  return positions;
}

/** Lehmer rank of `order`, a permutation of sorted `items`. */
function lehmerRank(order: number[], items: number[]): number {
  const rest = items.slice();
  let rank = 0;
  for (let i = 0; i < order.length; i++) {
    const j = rest.indexOf(order[i]);
    rank = rank * (order.length - i) + j;
    rest.splice(j, 1);
  }
  return rank;
}

/** The permutation of sorted `items` with Lehmer rank `rank`. */
function lehmerUnrank(rank: number, items: number[]): number[] {
  const rest = items.slice();
  const order = new Array(items.length);
  for (let i = 0; i < items.length; i++) {
    const f = factorial(items.length - 1 - i);
    const j = (rank / f) | 0;
    rank -= j * f;
    order[i] = rest[j];
    rest.splice(j, 1);
  }
  return order;
}

// ---------------------------------------------------------------------------
// coordinates: get/set on cubie arrays (partials allowed, -1 = unknown)

const N_TWIST = 2187;
const N_FLIP = 2048;
const N_SLICE = 495;
const N_SLICE_PERM = 24;
const N_CORNER6 = 20160;
const N_EDGE6 = 20160;
const SLICE_EDGES = [8, 9, 10, 11];
const CORNER6 = [0, 1, 2, 3, 4, 5];
const EDGE6 = [0, 1, 2, 3, 4, 5];

function getTwist(co: number[]): number {
  let v = 0;
  for (let i = 0; i <= 6; i++) v = 3 * v + co[i];
  return v;
}

function setTwist(co: number[], v: number): void {
  let parity = 0;
  for (let i = 6; i >= 0; i--) {
    co[i] = v % 3;
    parity += co[i];
    v = (v / 3) | 0;
  }
  co[7] = (3 - (parity % 3)) % 3;
}

function getFlip(eo: number[]): number {
  let v = 0;
  for (let i = 0; i <= 10; i++) v = 2 * v + eo[i];
  return v;
}

function setFlip(eo: number[], v: number): void {
  let parity = 0;
  for (let i = 10; i >= 0; i--) {
    eo[i] = v % 2;
    parity += eo[i];
    v = (v / 2) | 0;
  }
  eo[11] = (2 - (parity % 2)) % 2;
}

/** Positions of the four slice edges (FR, FL, BL, BR) as a 0..494 rank. */
function getSlicePos(ep: number[]): number {
  const positions: number[] = [];
  for (let p = 0; p < 12; p++) if (ep[p] >= 8) positions.push(p);
  return combRank(positions);
}

function setSlicePos(ep: number[], rank: number): void {
  for (let p = 0; p < 12; p++) ep[p] = -1;
  const positions = combUnrank(rank, 12, 4);
  for (let i = 0; i < 4; i++) ep[positions[i]] = SLICE_EDGES[i];
}

/** Order of the four slice edges by position, Lehmer rank 0..23. */
function getSlicePerm(ep: number[]): number {
  const order: number[] = [];
  for (let p = 0; p < 12; p++) if (ep[p] >= 8) order.push(ep[p]);
  return lehmerRank(order, SLICE_EDGES);
}

/** Full slice coordinate: slice position * 24 + slice permutation. */
function getFRtoBR(ep: number[]): number {
  return getSlicePos(ep) * N_SLICE_PERM + getSlicePerm(ep);
}

function setFRtoBR(ep: number[], v: number): void {
  const slice = (v / N_SLICE_PERM) | 0;
  const perm = v % N_SLICE_PERM;
  for (let p = 0; p < 12; p++) ep[p] = -1;
  const positions = combUnrank(slice, 12, 4);
  const order = lehmerUnrank(perm, SLICE_EDGES);
  for (let i = 0; i < 4; i++) ep[positions[i]] = order[i];
}

/** Corners URF..DLF: combination of their positions x their order. */
function getCorner6(cp: number[]): number {
  const positions: number[] = [];
  const order: number[] = [];
  for (let p = 0; p < 8; p++) {
    if (cp[p] >= 0 && cp[p] <= 5) {
      positions.push(p);
      order.push(cp[p]);
    }
  }
  return combRank(positions) * 720 + lehmerRank(order, CORNER6);
}

function setCorner6(cp: number[], v: number): void {
  const combo = (v / 720) | 0;
  const perm = v % 720;
  for (let p = 0; p < 8; p++) cp[p] = -1;
  const positions = combUnrank(combo, 8, 6);
  const order = lehmerUnrank(perm, CORNER6);
  for (let i = 0; i < 6; i++) cp[positions[i]] = order[i];
}

/** Edges UR..DF among the eight U/D slots: combination x order. */
function getEdge6(ep: number[]): number {
  const positions: number[] = [];
  const order: number[] = [];
  for (let p = 0; p < 8; p++) {
    if (ep[p] >= 0 && ep[p] <= 5) {
      positions.push(p);
      order.push(ep[p]);
    }
  }
  if (positions.length !== 6) return -1;
  return combRank(positions) * 720 + lehmerRank(order, EDGE6);
}

function setEdge6(ep: number[], v: number): void {
  const combo = (v / 720) | 0;
  const perm = v % 720;
  for (let p = 0; p < 12; p++) ep[p] = -1;
  const positions = combUnrank(combo, 8, 6);
  const order = lehmerUnrank(perm, EDGE6);
  for (let i = 0; i < 6; i++) ep[positions[i]] = order[i];
}

function cornerParity(cp: number[]): number {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (cp[j] > cp[i]) s++;
  return s % 2;
}

// ---------------------------------------------------------------------------
// tables

/** Phase 2's moves: U, U2, U', R2, F2, D, D2, D', L2, B2. */
export const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const MI = new Int8Array(18).fill(-1);
for (let i = 0; i < MOVES2.length; i++) MI[MOVES2[i]] = i;
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;
/** A quarter turn flips corner parity; a half turn does not. */
const parityFlip = (m: number): number => (m % 3 === 1 ? 0 : 1);

function nextMoves(lastFace: number, moves: number[]): number[] {
  const out: number[] = [];
  for (const m of moves) {
    const face = (m / 3) | 0;
    if (lastFace === 6 || (face !== lastFace && face !== lastFace - 3)) out.push(m);
  }
  return out;
}
const ALL_MOVES = Array.from({ length: 18 }, (_, m) => m);
const NEXT1: number[][] = [];
const NEXT2: number[][] = [];
for (let last = 0; last <= 6; last++) {
  NEXT1.push(nextMoves(last, ALL_MOVES));
  NEXT2.push(nextMoves(last, MOVES2));
}

type Tables = {
  twistMove: Int32Array;
  flipMove: Int32Array;
  sliceMove: Int32Array;
  frToBrMove: Int32Array;
  corner6Move2: Int32Array;
  edge6Move2: Int32Array;
  slicePermMove2: Int32Array;
  prunFlipSlice: Uint8Array;
  prunTwistSlice: Uint8Array;
  prunEdge: Uint8Array;
  prunCorner: Uint8Array;
};

let T: Tables | null = null;

/** Move table over all 18 moves from a coordinate's set/get. */
function moveTable18(
  size: number,
  set: (c: Cube, v: number) => void,
  get: (c: Cube) => number,
): Int32Array {
  const table = new Int32Array(size * 18);
  const cube = new Cube();
  for (let v = 0; v < size; v++) {
    set(cube, v);
    for (let face = 0; face < 6; face++) {
      for (let k = 0; k < 3; k++) {
        cube.turn(face * 3);
        table[v * 18 + face * 3 + k] = get(cube);
      }
      cube.turn(face * 3);
    }
  }
  return table;
}

/** Move table over the 10 phase-2 moves from a coordinate's set/get. */
function moveTable2(
  size: number,
  set: (c: Cube, v: number) => void,
  get: (c: Cube) => number,
): Int32Array {
  const table = new Int32Array(size * 10);
  const cube = new Cube();
  for (let v = 0; v < size; v++) {
    set(cube, v);
    for (let i = 0; i < MOVES2.length; i++) {
      cube.turn(MOVES2[i]);
      table[v * 10 + i] = get(cube);
      // undo: apply the inverse move to restore the set state
      const m = MOVES2[i];
      const inv = ((m / 3) | 0) * 3 + (m % 3 === 0 ? 2 : m % 3 === 1 ? 1 : 0);
      cube.turn(inv);
    }
  }
  return table;
}

/** Breadth-first pruning table; `next(s, m)` must stay inside the table. */
function pruningTable(
  size: number,
  moves: number[],
  next: (s: number, m: number) => number,
  start: number,
): Uint8Array {
  const table = new Uint8Array(size).fill(255);
  const queue = new Int32Array(size);
  table[start] = 0;
  queue[0] = start;
  let head = 0;
  let tail = 1;
  while (head < tail) {
    const s = queue[head++];
    const d = table[s];
    for (let i = 0; i < moves.length; i++) {
      const t = next(s, moves[i]);
      if (table[t] === 255) {
        table[t] = d + 1;
        queue[tail++] = t;
      }
    }
  }
  return table;
}

export function initTables(): Tables {
  if (T !== null) return T;
  const twistMove = moveTable18(N_TWIST, (c, v) => setTwist(c.co, v), (c) => getTwist(c.co));
  const flipMove = moveTable18(N_FLIP, (c, v) => setFlip(c.eo, v), (c) => getFlip(c.eo));
  const sliceMove = moveTable18(N_SLICE, (c, v) => setSlicePos(c.ep, v), (c) => getSlicePos(c.ep));
  const frToBrMove = moveTable18(
    N_SLICE * N_SLICE_PERM,
    (c, v) => setFRtoBR(c.ep, v),
    (c) => getFRtoBR(c.ep),
  );
  const corner6Move2 = moveTable2(
    N_CORNER6,
    (c, v) => setCorner6(c.cp, v),
    (c) => getCorner6(c.cp),
  );
  const edge6Move2 = moveTable2(
    N_EDGE6,
    (c, v) => setEdge6(c.ep, v),
    (c) => getEdge6(c.ep),
  );
  // Slice permutation inside phase 2 (slice edges stay in the slice, so the
  // position part is always 494; only the permutation moves).
  const slicePermMove2 = new Int32Array(N_SLICE_PERM * 10);
  {
    const cube = new Cube();
    for (let perm = 0; perm < N_SLICE_PERM; perm++) {
      for (let i = 0; i < MOVES2.length; i++) {
        setFRtoBR(cube.ep, 494 * N_SLICE_PERM + perm);
        cube.turn(MOVES2[i]);
        slicePermMove2[perm * 10 + i] = getFRtoBR(cube.ep) % N_SLICE_PERM;
      }
    }
  }
  // Pruning tables. Solved slice position is 494 (edges FR..BR in place).
  const prunFlipSlice = pruningTable(N_FLIP * N_SLICE, ALL_MOVES, (s, m) => {
    const slice = s % N_SLICE;
    const flip = (s / N_SLICE) | 0;
    return flipMove[flip * 18 + m] * N_SLICE + sliceMove[slice * 18 + m];
  }, 494);
  const prunTwistSlice = pruningTable(N_TWIST * N_SLICE, ALL_MOVES, (s, m) => {
    const slice = s % N_SLICE;
    const twist = (s / N_SLICE) | 0;
    return twistMove[twist * 18 + m] * N_SLICE + sliceMove[slice * 18 + m];
  }, 494);
  const prunEdge = pruningTable(N_EDGE6 * N_SLICE_PERM * 2, MOVES2, (s, m) => {
    const parity = s % 2;
    const sperm = ((s / 2) | 0) % N_SLICE_PERM;
    const edge6 = ((s / 2 / N_SLICE_PERM) | 0);
    const mi = MI[m];
    return (edge6Move2[edge6 * 10 + mi] * N_SLICE_PERM + slicePermMove2[sperm * 10 + mi]) * 2 + (parity ^ parityFlip(m));
  }, 0);
  const prunCorner = pruningTable(N_CORNER6 * N_SLICE_PERM * 2, MOVES2, (s, m) => {
    const parity = s % 2;
    const sperm = ((s / 2) | 0) % N_SLICE_PERM;
    const corner6 = ((s / 2 / N_SLICE_PERM) | 0);
    const mi = MI[m];
    return (corner6Move2[corner6 * 10 + mi] * N_SLICE_PERM + slicePermMove2[sperm * 10 + mi]) * 2 + (parity ^ parityFlip(m));
  }, 0);
  T = {
    twistMove, flipMove, sliceMove, frToBrMove, corner6Move2, edge6Move2,
    slicePermMove2, prunFlipSlice, prunTwistSlice, prunEdge, prunCorner,
  };
  return T;
}

export type SolveResult = { moves: number[] | null; nodes: number };

/**
 * The shortest solution of `cube` found within `maxLength` moves and a
 * budget of `nodes` search nodes. The search is deterministic: the same
 * budget always finds the same solution. With `floor` set, it stops as soon
 * as a solution of that length or shorter is found.
 */
export function solve(
  cube: Cube,
  opts: { maxLength?: number; nodes?: number; floor?: number } = {},
): SolveResult {
  const t = initTables();
  const maxLength = opts.maxLength ?? 22;
  const nodeBudget = opts.nodes ?? Infinity;
  const floor = opts.floor ?? 0;

  const flip0 = getFlip(cube.eo);
  const twist0 = getTwist(cube.co);
  const slice0 = getSlicePos(cube.ep);

  const path = new Int8Array(64);
  let best: number[] | null = null;
  let bestLen = maxLength + 1;
  let spent = 0;
  let stop = false;

  const dist1 = (flip: number, twist: number, slice: number): number => {
    const a = t.prunFlipSlice[flip * N_SLICE + slice];
    const b = t.prunTwistSlice[twist * N_SLICE + slice];
    return a > b ? a : b;
  };
  const dist2 = (edge6: number, corner6: number, sperm: number, parity: number): number => {
    const a = t.prunEdge[(edge6 * N_SLICE_PERM + sperm) * 2 + parity];
    const b = t.prunCorner[(corner6 * N_SLICE_PERM + sperm) * 2 + parity];
    return a > b ? a : b;
  };

  function phase2(
    depth: number, togo: number,
    edge6: number, corner6: number, sperm: number, parity: number,
    lastFace: number,
  ): boolean {
    if (++spent > nodeBudget) {
      stop = true;
      return false;
    }
    if (togo === 0) return dist2(edge6, corner6, sperm, parity) === 0;
    if (dist2(edge6, corner6, sperm, parity) > togo) return false;
    const next = NEXT2[lastFace];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      const mi = MI[m];
      path[depth] = m;
      if (
        phase2(
          depth + 1, togo - 1,
          t.edge6Move2[edge6 * 10 + mi],
          t.corner6Move2[corner6 * 10 + mi],
          t.slicePermMove2[sperm * 10 + mi],
          parity ^ parityFlip(m),
          (m / 3) | 0,
        )
      ) return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1: number): void {
    // Replay the phase-1 path on a fresh copy to read the phase-2 coords.
    const c = cube.clone();
    for (let i = 0; i < d1; i++) c.turn(path[i]);
    const edge6 = getEdge6(c.ep);
    const corner6 = getCorner6(c.cp);
    const sperm = getFRtoBR(c.ep) % N_SLICE_PERM;
    const parity = cornerParity(c.cp);
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(edge6, corner6, sperm, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, edge6, corner6, sperm, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        if (bestLen <= floor) stop = true;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(
    depth: number, togo: number,
    flip: number, twist: number, slice: number,
    lastFace: number,
  ): void {
    if (++spent > nodeBudget) {
      stop = true;
      return;
    }
    if (togo === 0) {
      // A phase-1 solution ending in a phase-2 move is a duplicate: the cube
      // was already in the subgroup one move earlier (phase-2 moves preserve
      // it), so the shorter phase 1 covers it.
      if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) {
        startPhase2(depth);
      }
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    const next = NEXT1[lastFace];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(
        depth + 1, togo - 1,
        t.flipMove[flip * 18 + m],
        t.twistMove[twist * 18 + m],
        t.sliceMove[slice * 18 + m],
        (m / 3) | 0,
      );
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) {
    phase1(0, d1, flip0, twist0, slice0, 6);
  }
  return { moves: best, nodes: Math.min(spent, nodeBudget) };
}

// Re-exported for unit tests.
export const _coords = {
  getTwist, setTwist, getFlip, setFlip, getSlicePos, setSlicePos,
  getSlicePerm, getFRtoBR, setFRtoBR, getCorner6, setCorner6,
  getEdge6, setEdge6, cornerParity, combRank, combUnrank, lehmerRank, lehmerUnrank,
};
export const _tables = (): Tables => initTables();
export const _moves2 = MOVES2;
