// Cube model for the Rubik's Cube solver entry.
//
// A cube is kept in cubie form (corner permutation + orientation, edge
// permutation + orientation), the representation Herbert Kociemba's two-phase
// algorithm works on. The facelet string is Kociemba's order (faces U, R, F,
// D, L, B, nine facelets each, read row by row as seen from outside).
// Move numbers are face * 3 + power (0 = quarter turn, 1 = half, 2 = counter
// quarter); the half-turn metric counts every move as one.
//
// The six face turns below are the standard cubie permutations for this
// model (the same values every Kociemba implementation uses); the facelet
// layout tables come from the competition's own definition of the string.

export const FACES = 'URFDLB';

// Corners URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB; edges UR, UF, UL, UB, DR,
// DF, DL, DB, FR, FL, BL, BR, numbered so.
const URF = 0; const UFL = 1; const ULB = 2; const UBR = 3;
const DFR = 4; const DLF = 5; const DBL = 6; const DRB = 7;
const UR = 0; const UF = 1; const UL = 2; const UB = 3;
const DR = 4; const DF = 5; const DL = 6; const DB = 7;
const FR = 8; const FL = 9; const BL = 10; const BR = 11;

const f = (face: string, n: number): number => 9 * FACES.indexOf(face) + n - 1;

const CORNER_FACELET: number[][] = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EDGE_FACELET: number[][] = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

/** A face turn: where each cubie goes (cp/ep) and how it twists (co/eo). */
export type FaceTurn = { cp: number[]; co: number[]; ep: number[]; eo: number[] };

export const BASIC: FaceTurn[] = [
  { cp: [UBR, URF, UFL, ULB, DFR, DLF, DBL, DRB], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UB, UR, UF, UL, DR, DF, DL, DB, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [DFR, UFL, ULB, URF, DRB, DLF, DBL, UBR], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [FR, UF, UL, UB, BR, DF, DL, DB, DR, FL, BL, UR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [UFL, DLF, ULB, UBR, URF, DFR, DBL, DRB], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [UR, FL, UL, UB, DR, FR, DL, DB, UF, DF, BL, BR], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [URF, UFL, ULB, UBR, DLF, DBL, DRB, DFR], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UR, UF, UL, UB, DF, DL, DB, DR, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, ULB, DBL, UBR, DFR, UFL, DLF, DRB], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [UR, UF, BL, UB, DR, DF, FL, DB, FR, UL, DL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, UFL, UBR, DRB, DFR, DLF, ULB, DBL], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [UR, UF, UL, BR, DR, DF, DL, BL, FR, FL, UB, DB], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

export class Cube {
  cp: number[];
  co: number[];
  ep: number[];
  eo: number[];

  constructor(o?: { cp: number[]; co: number[]; ep: number[]; eo: number[] }) {
    this.cp = o ? o.cp.slice() : [0, 1, 2, 3, 4, 5, 6, 7];
    this.co = o ? o.co.slice() : [0, 0, 0, 0, 0, 0, 0, 0];
    this.ep = o ? o.ep.slice() : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    this.eo = o ? o.eo.slice() : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  }

  clone(): Cube {
    return new Cube(this);
  }

  /** this = this * m, corners only. -1 entries (unknown cubies) stay -1. */
  cornerMultiply(m: FaceTurn): Cube {
    const cp = new Array(8);
    const co = new Array(8);
    for (let to = 0; to < 8; to++) {
      const from = m.cp[to];
      const c = this.cp[from];
      cp[to] = c;
      co[to] = c < 0 ? 0 : (this.co[from] + m.co[to]) % 3;
    }
    this.cp = cp;
    this.co = co;
    return this;
  }

  /** this = this * m, edges only. -1 entries (unknown cubies) stay -1. */
  edgeMultiply(m: FaceTurn): Cube {
    const ep = new Array(12);
    const eo = new Array(12);
    for (let to = 0; to < 12; to++) {
      const from = m.ep[to];
      const e = this.ep[from];
      ep[to] = e;
      eo[to] = e < 0 ? 0 : (this.eo[from] + m.eo[to]) % 2;
    }
    this.ep = ep;
    this.eo = eo;
    return this;
  }

  /** Applies move number m (face * 3 + power). */
  turn(m: number): Cube {
    const face = BASIC[(m / 3) | 0];
    for (let k = 0; k <= m % 3; k++) this.cornerMultiply(face).edgeMultiply(face);
    return this;
  }

  apply(moves: number[]): Cube {
    for (const m of moves) this.turn(m);
    return this;
  }

  isSolved(): boolean {
    for (let i = 0; i < 8; i++) if (this.cp[i] !== i || this.co[i] !== 0) return false;
    for (let i = 0; i < 12; i++) if (this.ep[i] !== i || this.eo[i] !== 0) return false;
    return true;
  }

  toFacelets(): string {
    const out = new Array(54);
    for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
    for (let i = 0; i < 8; i++) {
      for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + this.co[i]) % 3]] = CORNER_COLOR[this.cp[i]][n];
    }
    for (let i = 0; i < 12; i++) {
      for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + this.eo[i]) % 2]] = EDGE_COLOR[this.ep[i]][n];
    }
    return out.join('');
  }

  /** The cube a facelet string names, or null when it names none. */
  static fromFacelets(s: string): Cube | null {
    if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
    for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
    const c = new Cube();
    const seenC = new Set<number>();
    for (let i = 0; i < 8; i++) {
      let ori = 0;
      while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
      if (ori === 3) return null;
      const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
      const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
      const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
      if (j < 0 || seenC.has(j)) return null;
      seenC.add(j);
      c.cp[i] = j;
      c.co[i] = ori;
    }
    const seenE = new Set<number>();
    for (let i = 0; i < 12; i++) {
      const a = s[EDGE_FACELET[i][0]];
      const b = s[EDGE_FACELET[i][1]];
      let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
      let o = 0;
      if (j < 0) {
        j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
        o = 1;
      }
      if (j < 0 || seenE.has(j)) return null;
      seenE.add(j);
      c.ep[i] = j;
      c.eo[i] = o;
    }
    if (c.toFacelets() !== s) return null;
    return c;
  }
}

/** The name of move number m: U, U2, U', R, ... */
export const moveName = (m: number): string => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

/** The inverse of a move sequence (reversed, each move inverted). */
export function invertMoves(moves: number[]): number[] {
  return moves.map((m) => ((m / 3) | 0) * 3 + (m % 3 === 0 ? 2 : m % 3 === 1 ? 1 : 0)).reverse();
}

/** The cube whose solution, inverted, solves c (c's group inverse). */
export function invertCube(c: Cube): Cube {
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    cp[c.cp[i]] = i;
    co[c.cp[i]] = (3 - c.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    ep[c.ep[i]] = i;
    eo[c.ep[i]] = c.eo[i];
  }
  return new Cube({ cp, co, ep, eo });
}

// ---------------------------------------------------------------------------
// Whole-cube rotations, as facelet-string transforms.
//
// A rotation is a rigid motion of the cube: every facelet moves to a new
// position and its face label follows the face it lands on. Written as a
// position permutation plus a face-label map, it sends every valid facelet
// string to another valid one (the same physical cube, described from a
// rotated viewpoint). Solving the rotated cube and mapping the moves back
// through the inverse label map solves the original cube with the same
// length -- but the two-phase search sees a different subgroup (its U/D
// axis is the rotated cube's), so it explores a different tree.
//
// The two rotations used here are quarter turns about the R-L axis (X: the
// F/B faces become the search's U/D axis) and about the F-B axis (Z: the
// R/L faces become it). Their position maps were derived from the net
// geometry and checked: the transform keeps every practice cube valid and
// every mapped-back solution solves the original cube.

export type Rotation = {
  /** perm[p] = the position the facelet at p moves to. */
  perm: number[];
  /** sigma[face] = the face that face's facelets land on. */
  sigma: Record<string, string>;
};

const posOf = (face: string, r: number, c: number): number => FACES.indexOf(face) * 9 + r * 3 + c;

function makeRotation(
  map: (face: string, r: number, c: number) => [string, number, number],
  sigma: Record<string, string>,
): Rotation {
  const perm = new Array(54);
  for (const face of FACES) {
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const [f2, r2, c2] = map(face, r, c);
        perm[posOf(face, r, c)] = posOf(f2, r2, c2);
      }
    }
  }
  return { perm, sigma };
}

/** X: U -> F, F -> D, D -> B, B -> U; R and L spin in place. */
export const ROT_X: Rotation = makeRotation((face, r, c) => {
  if (face === 'U') return ['F', r, c];
  if (face === 'F') return ['D', r, c];
  if (face === 'D') return ['B', 2 - r, 2 - c];
  if (face === 'B') return ['U', 2 - r, 2 - c];
  if (face === 'R') return ['R', 2 - c, r];
  return ['L', c, 2 - r];
}, { U: 'F', F: 'D', D: 'B', B: 'U', R: 'R', L: 'L' });

/** Z: U -> R, R -> D, D -> L, L -> U; F and B spin in place. */
export const ROT_Z: Rotation = makeRotation((face, r, c) => {
  if (face === 'U') return ['R', c, 2 - r];
  if (face === 'R') return ['D', c, 2 - r];
  if (face === 'D') return ['L', c, 2 - r];
  if (face === 'L') return ['U', c, 2 - r];
  if (face === 'F') return ['F', c, 2 - r];
  return ['B', 2 - c, r];
}, { U: 'R', R: 'D', D: 'L', L: 'U', F: 'F', B: 'B' });

/** The facelet string of the cube seen from the rotated viewpoint. */
export function rotateFacelets(s: string, rot: Rotation): string {
  const pinv = new Array(54);
  for (let p = 0; p < 54; p++) pinv[rot.perm[p]] = p;
  const out = new Array(54);
  for (let p = 0; p < 54; p++) out[p] = rot.sigma[s[pinv[p]]];
  return out.join('');
}

/** Map moves solved on the rotated cube back to the original cube. */
export function unrotateMoves(moves: number[], rot: Rotation): number[] {
  const inv: Record<string, string> = {};
  for (const k of Object.keys(rot.sigma)) inv[rot.sigma[k]] = k;
  return moves.map((m) => FACES.indexOf(inv[FACES[(m / 3) | 0]]) * 3 + (m % 3));
}
