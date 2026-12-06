// Driver: solve every cube of a set within one deterministic node budget.
//
// Strategy (measured on the practice set): the two-phase search is run from
// several viewpoints of the same cube -- the cube itself, its group inverse,
// and the cube seen from two rotated frames (the F/B axis and the R/L axis
// as the search's U/D axis), each also inverted. Different viewpoints make
// the search explore different trees, and the shortest solution over all of
// them wins. Every search is cut off by a node count, never by the clock,
// and the whole set shares one node pool, so two runs write byte-identical
// outputs. A cube that already has a solution of 17 moves or fewer skips
// its remaining viewpoints, banking nodes for the harder cubes. A second
// stage spends six further orientations (180- and 270-degree spins about
// the F/B and R/L axes, and two of their inverses) on any cube still at
// 20 moves or unsolved after the first stage, at a smaller node budget:
// measured to win a move where the first six views plateau, and to cost
// only a few seconds. Stage 2 draws on its own capped pool, so a harder
// draw cannot push the run near the 60s wall.
//
// Usage: MAKEFUN_INPUT_DIR=<dir> MAKEFUN_OUTPUT_DIR=<dir> node main.ts
// (defaults /input and /output). No network, no clock, no randomness.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, ROT_X, ROT_Z, invertCube, invertMoves, moveName, rotateFacelets, unrotateMoves } from './cube.ts';
import type { Rotation } from './cube.ts';
const rot2 = (s: string, r: Rotation): string => rotateFacelets(rotateFacelets(s, r), r);
const rot3 = (s: string, r: Rotation): string => rotateFacelets(rot2(s, r), r);
const unrot2 = (m: number[], r: Rotation): number[] => unrotateMoves(unrotateMoves(m, r), r);
const unrot3 = (m: number[], r: Rotation): number[] => unrotateMoves(unrot2(m, r), r);
import { initTables, solve } from './solver.ts';

/** Nodes allowed per viewpoint of one cube. */
const NODES_PER_VIEW = 12_000_000;
/** Nodes per extra-orientation view in stage 2 (worst cubes only). */
const STAGE2_NODES = 6_000_000;
/** Stage 2 runs only for cubes still this long or unsolved after stage 1. */
const STAGE2_MIN_LENGTH = 20;
/** Stage-2 node pool for the whole set: five cubes' worth of extra views.
 *  Caps the worst-case wall -- stage 1 (720M) + stage 2 (180M) + reserve
 *  (50M) is ~950M nodes, ~50s at the measured ~20M nodes/s -- so a harder
 *  final draw cannot push the run near the 60s wall. The practice set
 *  spends only ~108M of this pool, so the cap costs it nothing. */
const STAGE2_POOL = 180_000_000;
/** Extra nodes held back for a retry if a cube ever finds no solution. */
const RESERVE_NODES = 50_000_000;
/** A cube solved this short skips its remaining viewpoints. */
const FLOOR_LENGTH = 17;

type View = {
  name: string;
  cube: (c: Cube, facelets: string) => Cube | null;
  back: (moves: number[]) => number[];
};

const VIEWS: View[] = [
  { name: 'direct', cube: (c) => c, back: (m) => m },
  { name: 'inverse', cube: (c) => invertCube(c), back: invertMoves },
  {
    name: 'axisFB',
    cube: (_c, s) => Cube.fromFacelets(rotateFacelets(s, ROT_X)),
    back: (m) => unrotateMoves(m, ROT_X),
  },
  {
    name: 'axisRL',
    cube: (_c, s) => Cube.fromFacelets(rotateFacelets(s, ROT_Z)),
    back: (m) => unrotateMoves(m, ROT_Z),
  },
  {
    name: 'invAxisFB',
    cube: (c, s) => {
      const r = Cube.fromFacelets(rotateFacelets(s, ROT_X));
      return r === null ? null : invertCube(r);
    },
    back: (m) => invertMoves(unrotateMoves(m, ROT_X)),
  },
  {
    name: 'invAxisRL',
    cube: (c, s) => {
      const r = Cube.fromFacelets(rotateFacelets(s, ROT_Z));
      return r === null ? null : invertCube(r);
    },
    back: (m) => invertMoves(unrotateMoves(m, ROT_Z)),
  },
];

/** Second-stage orientations: the 180-degree and 270-degree spins about the
 *  F/B and R/L axes (and two of their inverses). The 48-orientation probe
 *  showed these occasionally find a shorter solution where the first six
 *  views plateau (e.g. ROT_Z twice found 19 where the first six found 20). */
const VIEWS2: View[] = [
  {
    name: 'axisFB2',
    cube: (_c, s) => Cube.fromFacelets(rot2(s, ROT_X)),
    back: (m) => unrot2(m, ROT_X),
  },
  {
    name: 'axisRL2',
    cube: (_c, s) => Cube.fromFacelets(rot2(s, ROT_Z)),
    back: (m) => unrot2(m, ROT_Z),
  },
  {
    name: 'axisFB3',
    cube: (_c, s) => Cube.fromFacelets(rot3(s, ROT_X)),
    back: (m) => unrot3(m, ROT_X),
  },
  {
    name: 'axisRL3',
    cube: (_c, s) => Cube.fromFacelets(rot3(s, ROT_Z)),
    back: (m) => unrot3(m, ROT_Z),
  },
  {
    name: 'invAxisFB2',
    cube: (c, s) => {
      const r = Cube.fromFacelets(rot2(s, ROT_X));
      return r === null ? null : invertCube(r);
    },
    back: (m) => invertMoves(unrot2(m, ROT_X)),
  },
  {
    name: 'invAxisRL2',
    cube: (c, s) => {
      const r = Cube.fromFacelets(rot2(s, ROT_Z));
      return r === null ? null : invertCube(r);
    },
    back: (m) => invertMoves(unrot2(m, ROT_Z)),
  },
];

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

initTables();

const ids = readdirSync(I, { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => e.name)
  .sort();

// One pool for the whole set: every planned call is capped by what is left.
let pool = ids.length * VIEWS.length * NODES_PER_VIEW + RESERVE_NODES;
// Stage 2 draws on its own pool, so it can never eat into stage 1's budget.
let pool2 = STAGE2_POOL;

for (const id of ids) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const cube = Cube.fromFacelets(facelets);
  let best: number[] | null = null;
  if (cube !== null) {
    for (const view of VIEWS) {
      if (best !== null && best.length <= FLOOR_LENGTH) break;
      if (pool <= 0) break;
      const vcube = view.cube(cube, facelets);
      if (vcube === null) continue;
      const budget = Math.min(NODES_PER_VIEW, pool);
      const r = solve(vcube, { maxLength: 22, nodes: budget });
      pool -= r.nodes;
      if (r.moves === null) continue;
      const moves = view.back(r.moves);
      // Safety net: never trust a mapped-back solution without replaying it.
      const check = cube.clone().apply(moves);
      if (!check.isSolved()) continue;
      if (best === null || moves.length < best.length) best = moves;
    }
    // Stage 2: the cube is still long (or unsolved) -- spend the extra
    // orientations on it before giving up on the instance.
    if ((best === null || best.length >= STAGE2_MIN_LENGTH) && pool2 > 0) {
      for (const view of VIEWS2) {
        if (best !== null && best.length <= FLOOR_LENGTH) break;
        if (pool2 <= 0) break;
        const vcube = view.cube(cube, facelets);
        if (vcube === null) continue;
        const budget = Math.min(STAGE2_NODES, pool2);
        const r = solve(vcube, { maxLength: 22, nodes: budget });
        pool2 -= r.nodes;
        if (r.moves === null) continue;
        const moves = view.back(r.moves);
        const check = cube.clone().apply(moves);
        if (!check.isSolved()) continue;
        if (best === null || moves.length < best.length) best = moves;
      }
    }
    // Last resort: no viewpoint found anything (never seen in practice).
    // Spend the reserve on the plain cube before giving up on the instance.
    if (best === null && pool > 0) {
      const r = solve(cube, { maxLength: 22, nodes: pool });
      pool -= r.nodes;
      if (r.moves !== null) best = r.moves;
    }
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), (best ?? []).map(moveName).join(' ') + '\n', { mode: 0o644 });
}
