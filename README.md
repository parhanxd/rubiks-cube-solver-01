[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/parhanxd/rubiks-cube-solver-01/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/parhanxd/rubiks-cube-solver-01/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)

# rubiks-cube-solver-01

A Rubik's Cube solver for the [make.fun bounty "Build the best Rubik's Cube
solver, 29 November 2026"](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
($175, closes 2 Dec 2026). One program answers 10 scrambled 3×3×3 cubes in a
single run, with the shortest move string it can find in the half-turn metric.

## Method

Herbert Kociemba's two-phase algorithm, implemented from scratch in pure
JavaScript (standard library only — no dependencies, no network, no clock):

- **Cube model** — cubie representation (corner/edge permutation +
  orientation) with the 18 face turns.
- **Coordinates & pruning tables** — corner twist (2,187), edge flip (2,048),
  slice positions (495), corner/edge 6-permutations (20,160 each) and slice
  order (24), with BFS pruning tables built once at startup. Phase 1 brings
  the cube into the subgroup `<U, D, R2, F2, L2, B2>`; phase 2 solves inside
  it with iterative deepening, keeping the shortest solution found within a
  fixed search-node budget.
- **Three orientations** — the search runs with the U/D, F/B and R/L axes on
  the phase-1 axis (whole-cube rotations) and keeps the best of the three.
- **Deterministic** — every limit is a search-node count (3,000,000 nodes per
  orientation), never the wall clock, so two executions write the same bytes.
  A first-solution fallback guarantees every instance is always answered.

## Results

| set | this entry | house baseline (two-phase 1.0.0) |
| --- | --- | --- |
| practice set (kit) | **684,838** (avg 19.1 moves) | 564,967 (avg 21.8 moves) |
| random set 1 (10 fresh scrambles) | **707,385** (avg 18.8 moves) | 574,554 |
| random set 2 | **700,626** (avg 18.7 moves) | 565,331 |
| random set 3 | **694,957** (avg 18.6 moves) | 562,683 |

Scores are the kit scorer's `score` (0–1,000,000) on 10 instances; the
baseline is make.fun's own two-phase solver from the kit, run the same way.
All 10 instances solved on every set (`passed = 1`).

## Run it

```sh
node main.ts            # reads /input/<id>/cube.txt, writes /output/<id>/solution.txt
```

For a local run on the kit's practice set (from the kit directory):

```sh
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Runtime is about 7 seconds of CPU for a set of 10 (plus table build), well
inside the 60-second wall budget. The whole repository is a single
`main.ts` (~30 KB), far under the 1 MiB entry cap.

## Layout

- `main.ts` — the whole solver + driver (single file, plain JavaScript).
- `LICENSE` — MIT.

Kociemba's two-phase algorithm is Herbert Kociemba's; this implementation is
original code written for this bounty.
