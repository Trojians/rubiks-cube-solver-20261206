# Rubik's Cube solver

[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/Trojians/rubiks-cube-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/Trojians/rubiks-cube-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

Entry for make.fun's "Build the best Rubik's Cube solver, 6 December 2026"
bounty. A Kociemba two-phase solver in TypeScript (Node 22, no dependencies),
written from scratch for this entry.

## How it works

`main.ts` reads every cube of the set from `MAKEFUN_INPUT_DIR` (default
`/input`) and writes `solution.txt` for each into `MAKEFUN_OUTPUT_DIR`
(default `/output`).

The search (`solver.ts`) is Herbert Kociemba's two-phase algorithm:

- Phase 1 reaches the subgroup `<U, D, R2, F2, L2, B2>`, guided by two
  combined pruning tables (edge orientation + slice position, corner
  orientation + slice position).
- Phase 2 solves inside the subgroup, guided by two combined tables
  (edge/corner permutation of the U/D pieces + middle-slice permutation +
  parity).

All tables are built at startup by breadth-first search from the solved
state. The search is iterative deepening, bounded by a **node count**,
never by the wall clock, so two runs write byte-identical outputs.

One viewpoint is not enough: the same cube is searched from six
viewpoints, and the shortest solution wins:

1. the cube itself,
2. its group inverse (the inverted solution solves the original),
3. the cube seen from a frame rotated about the R-L axis (the F/B faces
   become the search's U/D axis),
4. the cube seen from a frame rotated about the F-B axis (the R/L faces
   become the search's U/D axis),
5. and 6. the inverses of 3 and 4.

Each viewpoint gets the same node budget; the whole set shares one node
pool, and a cube solved in 17 moves or fewer skips its remaining
viewpoints, banking nodes for the harder cubes. Every mapped-back solution
is replayed on the original cube before it is accepted.

## Results on the practice set

| cube | moves | par | points |
|------|-------|-----|--------|

Score: TBD (new practice set, to be measured)
about 22 seconds wall for the set on one CPU. Two runs produce
byte-identical outputs.

## Files

- `main.ts` — driver: viewpoints, node pool, output.
- `solver.ts` — coordinates, move/pruning tables, two-phase search.
- `cube.ts` — cubie model, facelet parsing, cube inverse, whole-cube
  rotations.
- `package.json` — `{"type": "module"}` so Node parses the sources as ES
  modules.

## License

MIT. See `LICENSE`. The algorithm follows Kociemba's published two-phase
method; see `NOTICE` for the lineage of the cubie conventions.
