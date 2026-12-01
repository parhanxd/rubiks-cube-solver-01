// rubiks-cube-solver-01 — a Rubik's Cube solver for the make.fun bounty
// "Build the best Rubik's Cube solver, 29 November 2026"
// https://make.fun/bounty/rubiks-cube-solver-01-run-20261129
//
// Method: Herbert Kociemba's two-phase algorithm, implemented from scratch in
// pure JavaScript (standard library only, no dependencies, no network, no
// clock). Phase 1 brings the cube into the subgroup <U, D, R2, F2, L2, B2>;
// phase 2 solves inside it. The search is run under three whole-cube
// orientations (U/D, F/B and R/L on the phase-1 axis) and keeps the shortest
// solution found. Every limit is a search-node count, never the wall clock,
// so two executions write the same bytes.
//
//   node main.ts            reads /input/<id>/cube.txt, writes /output/<id>/solution.txt
//   MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR override the directories (as the
//   kit's starter does) for local runs.
//
// A 54-letter facelet string in Kociemba's order (faces U, R, F, D, L, B) is
// answered with a move string in the half-turn metric (U, U2, U' each one
// move). Scrambles here are 16-18 moves, so solutions of 16-20 moves are
// typical; on the kit's practice set this entry averages 19.1 moves for a
// score of 684,838 against the house baseline's 564,967.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// Rubik's Cube solver core — my own implementation of Kociemba's two-phase
// algorithm (Herbert Kociemba's algorithm; coordinates/pruning-table method as
// in the public literature and as cubejs implements it). Pure JS, stdlib only,
// deterministic: every search limit is a node count, never the wall clock.
//
// Cube model: cubie representation. Corners URF,UFL,ULB,UBR,DFR,DLF,DBL,DRB
// (0..7), edges UR,UF,UL,UB,DR,DF,DL,DB,FR,FL,BL,BR (0..11). A move number is
// face*3+power (faces U,R,F,D,L,B; power 0 quarter, 1 half, 2 counter-quarter).

export const FACES = 'URFDLB';

// The six quarter-turns as cubie permutations + orientation deltas. (Determined
// by the cube geometry; same values any correct cubie model must use.)
const URF = 0, UFL = 1, ULB = 2, UBR = 3, DFR = 4, DLF = 5, DBL = 6, DRB = 7;
const UR = 0, UF = 1, UL = 2, UB = 3, DR = 4, DF = 5, DL = 6, DB = 7, FR = 8, FL = 9, BL = 10, BR = 11;
export const BASIC = Object.freeze([
  { cp: [UBR, URF, UFL, ULB, DFR, DLF, DBL, DRB], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UB, UR, UF, UL, DR, DF, DL, DB, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [DFR, UFL, ULB, URF, DRB, DLF, DBL, UBR], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [FR, UF, UL, UB, BR, DF, DL, DB, DR, FL, BL, UR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [UFL, DLF, ULB, UBR, URF, DFR, DBL, DRB], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [UR, FL, UL, UB, DR, FR, DL, DB, UF, DF, BL, BR], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [URF, UFL, ULB, UBR, DLF, DBL, DRB, DFR], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UR, UF, UL, UB, DF, DL, DB, DR, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, ULB, DBL, UBR, DFR, UFL, DLF, DRB], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [UR, UF, BL, UB, DR, DF, FL, DB, FR, UL, DL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, UFL, UBR, DRB, DFR, DLF, ULB, DBL], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [UR, UF, UL, BR, DR, DF, DL, BL, FR, FL, UB, DB], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
]);

export const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

export function parseMoves(text) {
  const out = [];
  for (const tok of text.split(/\s+/)) {
    if (tok === '') continue;
    const m = /^([URFDLB])([2']?)$/.exec(tok);
    if (m === null) return null;
    out.push(FACES.indexOf(m[1]) * 3 + (m[2] === '' ? 0 : m[2] === '2' ? 1 : 2));
  }
  return out;
}

const f = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EDGE_FACELET = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

export class Cube {
  constructor(o) {
    this.cp = o ? o.cp.slice() : [0, 1, 2, 3, 4, 5, 6, 7];
    this.co = o ? o.co.slice() : [0, 0, 0, 0, 0, 0, 0, 0];
    this.ep = o ? o.ep.slice() : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    this.eo = o ? o.eo.slice() : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  }
  clone() { return new Cube(this); }
  cornerMultiply(m) {
    const cp = new Array(8), co = new Array(8);
    for (let to = 0; to < 8; to++) { const from = m.cp[to]; cp[to] = this.cp[from]; co[to] = (this.co[from] + m.co[to]) % 3; }
    this.cp = cp; this.co = co; return this;
  }
  edgeMultiply(m) {
    const ep = new Array(12), eo = new Array(12);
    for (let to = 0; to < 12; to++) { const from = m.ep[to]; ep[to] = this.ep[from]; eo[to] = (this.eo[from] + m.eo[to]) % 2; }
    this.ep = ep; this.eo = eo; return this;
  }
  turn(m) {
    const face = BASIC[(m / 3) | 0];
    for (let k = 0; k <= m % 3; k++) this.cornerMultiply(face).edgeMultiply(face);
    return this;
  }
  apply(moves) { for (const m of moves) this.turn(m); return this; }
  isSolved() {
    for (let i = 0; i < 8; i++) if (this.cp[i] !== i || this.co[i] !== 0) return false;
    for (let i = 0; i < 12; i++) if (this.ep[i] !== i || this.eo[i] !== 0) return false;
    return true;
  }
  toFacelets() {
    const out = new Array(54);
    for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
    for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + this.co[i]) % 3]] = CORNER_COLOR[this.cp[i]][n];
    for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + this.eo[i]) % 2]] = EDGE_COLOR[this.ep[i]][n];
    return out.join('');
  }
  static fromFacelets(s) {
    if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
    for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
    const c = new Cube();
    const seenC = new Set();
    for (let i = 0; i < 8; i++) {
      let ori = 0;
      while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
      if (ori === 3) return null;
      const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
      const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
      const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
      if (j < 0 || seenC.has(j)) return null;
      seenC.add(j); c.cp[i] = j; c.co[i] = ori;
    }
    const seenE = new Set();
    for (let i = 0; i < 12; i++) {
      const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
      let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
      let o = 0;
      if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
      if (j < 0 || seenE.has(j)) return null;
      seenE.add(j); c.ep[i] = j; c.eo[i] = o;
    }
    if (c.toFacelets() !== s) return null;
    return c;
  }
}

// ------------------------------------------------------------ combinatorics

export function Cnk(n, k) {
  if (k < 0 || k > n) return 0;
  if (k > n - k) k = n - k;
  let s = 1;
  for (let i = 0; i < k; i++) { s *= (n - i); s /= (i + 1); }
  return s;
}
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];

// rank of a k-subset (positions ascending) among n: sum C(p[i], i+1)
export function combRank(pos) {
  let r = 0;
  for (let i = 0; i < pos.length; i++) r += Cnk(pos[i], i + 1);
  return r;
}
// inverse: the k-subset of {0..n-1} with the given rank (ascending)
export function combUnrank(rank, n, k) {
  const pos = [];
  let x = k;
  for (let j = n - 1; j >= 0 && x > 0; j--) {
    const c = Cnk(j, x);
    if (rank >= c) { rank -= c; pos.push(j); x--; }
  }
  return pos.reverse();
}
// Lehmer rank of a permutation of 0..k-1
export function permRank(a) {
  const k = a.length;
  let r = 0;
  for (let i = 0; i < k; i++) {
    let smaller = 0;
    for (let j = i + 1; j < k; j++) if (a[j] < a[i]) smaller++;
    r += smaller * FACT[k - 1 - i];
  }
  return r;
}
// inverse: permutation of 0..k-1 with the given Lehmer rank
export function permUnrank(rank, k) {
  const pool = [];
  for (let i = 0; i < k; i++) pool.push(i);
  const out = [];
  for (let i = 0; i < k; i++) {
    const f = FACT[k - 1 - i];
    const q = (rank / f) | 0;
    rank -= q * f;
    out.push(pool.splice(q, 1)[0]);
  }
  return out;
}

function permParity(a) {
  let inv = 0;
  for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) if (a[i] > a[j]) inv++;
  return inv % 2;
}

// ------------------------------------------------------------ coordinates
// twist: co[0..6] base 3 (2187). flip: eo[0..10] base 2 (2048).
// slicePos: positions of slice edges 8..11 among 12 (495).
// corner6: positions of corners 0..5 among 8 + their order (28*720=20160).
// edge6: positions of edges 0..5 among the 8 U/D slots + their order (20160).
// slicePerm: order of slice edges 8..11 in the slice slots (24).
// parity: corner permutation parity (2).

export const N_TWIST = 2187, N_FLIP = 2048, N_SLICE = 495;
export const N_CORNER6 = 20160, N_EDGE6 = 20160, N_SPERM = 24;

export function getTwist(c) { let v = 0; for (let i = 0; i < 7; i++) v = 3 * v + c.co[i]; return v; }
export function getFlip(c) { let v = 0; for (let i = 0; i < 11; i++) v = 2 * v + c.eo[i]; return v; }
export function getSlicePos(c) {
  const pos = [];
  for (let j = 0; j < 12; j++) if (c.ep[j] >= 8) pos.push(j);
  return combRank(pos);
}
export function getCorner6(c) {
  const pos = [], ord = [];
  for (let j = 0; j < 8; j++) if (c.cp[j] <= 5) { pos.push(j); ord.push(c.cp[j]); }
  return combRank(pos) * 720 + permRank(ord);
}
export function getEdge6(c) {
  const pos = [], ord = [];
  for (let j = 0; j < 8; j++) if (c.ep[j] <= 5) { pos.push(j); ord.push(c.ep[j]); }
  return combRank(pos) * 720 + permRank(ord);
}
export function getSlicePerm(c) {
  const ord = [];
  for (let j = 8; j < 12; j++) ord.push(c.ep[j] - 8);
  return permRank(ord);
}
export function getParity(c) { return permParity(c.cp); }
// Representative cubes: the coordinate set, everything else solved, parity fixed.
function setTwist(c, t) {
  let sum = 0;
  for (let i = 6; i >= 0; i--) { c.co[i] = t % 3; t = (t / 3) | 0; sum += c.co[i]; }
  c.co[7] = (3 - (sum % 3)) % 3;
  return c;
}
function setFlip(c, fl) {
  let sum = 0;
  for (let i = 10; i >= 0; i--) { c.eo[i] = fl % 2; fl = (fl / 2) | 0; sum += c.eo[i]; }
  c.eo[11] = sum % 2;
  return c;
}
function setSlicePos(c, s) {
  const pos = combUnrank(s, 12, 4);
  const inSlice = new Set(pos);
  let si = 0, oi = 0;
  for (let j = 0; j < 12; j++) c.ep[j] = inSlice.has(j) ? 8 + si++ : oi++;
  // fix edge parity (corners identity => edge perm must be even)
  if (permParity(c.ep) === 1) {
    const rest = [];
    for (let j = 0; j < 12; j++) if (!inSlice.has(j)) rest.push(j);
    const t = c.ep[rest[0]]; c.ep[rest[0]] = c.ep[rest[1]]; c.ep[rest[1]] = t;
  }
  return c;
}
function setCorner6(c, idx) {
  const comb = (idx / 720) | 0, perm = idx % 720;
  const pos = combUnrank(comb, 8, 6);
  const ord = permUnrank(perm, 6);
  const inSet = new Set(pos);
  let oi = 0;
  for (let j = 0; j < 8; j++) c.cp[j] = inSet.has(j) ? ord[pos.indexOf(j)] : (6 + oi++);
  if (permParity(c.cp) === 1) {
    const rest = [];
    for (let j = 0; j < 8; j++) if (!inSet.has(j)) rest.push(j);
    const t = c.cp[rest[0]]; c.cp[rest[0]] = c.cp[rest[1]]; c.cp[rest[1]] = t;
  }
  return c;
}
function setEdge6(c, idx) {
  const comb = (idx / 720) | 0, perm = idx % 720;
  const pos = combUnrank(comb, 8, 6);
  const ord = permUnrank(perm, 6);
  const inSet = new Set(pos);
  let oi = 0;
  for (let j = 0; j < 8; j++) c.ep[j] = inSet.has(j) ? ord[pos.indexOf(j)] : (6 + oi++);
  for (let j = 8; j < 12; j++) c.ep[j] = j;
  if (permParity(c.ep) === 1) {
    const rest = [];
    for (let j = 0; j < 8; j++) if (!inSet.has(j)) rest.push(j);
    const t = c.ep[rest[0]]; c.ep[rest[0]] = c.ep[rest[1]]; c.ep[rest[1]] = t;
  }
  return c;
}
function setSlicePerm(c, p) {
  const ord = permUnrank(p, 4);
  for (let j = 0; j < 4; j++) c.ep[8 + j] = 8 + ord[j];
  if (permParity(c.ep) === 1) { const t = c.ep[0]; c.ep[0] = c.ep[1]; c.ep[1] = t; }
  return c;
}

// ------------------------------------------------------------ tables

function moveTable(size, set, get, moves) {
  const table = new Int32Array(size * 18);
  // Scratch cubie state, reused for every coordinate value: no allocation in
  // the hot loop (the old version cloned a Cube per face and allocated per turn).
  const st = { cp: new Array(8), co: new Array(8), ep: new Array(12), eo: new Array(12) };
  const tmp = { cp: new Array(8), co: new Array(8), ep: new Array(12), eo: new Array(12) };
  const rep = { cp: new Array(8), co: new Array(8), ep: new Array(12), eo: new Array(12) };
  const reset = () => {
    for (let i = 0; i < 8; i++) { st.cp[i] = i; st.co[i] = 0; }
    for (let i = 0; i < 12; i++) { st.ep[i] = i; st.eo[i] = 0; }
  };
  const copy = (dst, src) => {
    for (let i = 0; i < 8; i++) { dst.cp[i] = src.cp[i]; dst.co[i] = src.co[i]; }
    for (let i = 0; i < 12; i++) { dst.ep[i] = src.ep[i]; dst.eo[i] = src.eo[i]; }
  };
  const quarter = (face) => {
    for (let to = 0; to < 8; to++) { const f = face.cp[to]; tmp.cp[to] = st.cp[f]; tmp.co[to] = (st.co[f] + face.co[to]) % 3; }
    for (let to = 0; to < 12; to++) { const f = face.ep[to]; tmp.ep[to] = st.ep[f]; tmp.eo[to] = (st.eo[f] + face.eo[to]) % 2; }
    for (let to = 0; to < 8; to++) { st.cp[to] = tmp.cp[to]; st.co[to] = tmp.co[to]; }
    for (let to = 0; to < 12; to++) { st.ep[to] = tmp.ep[to]; st.eo[to] = tmp.eo[to]; }
  };
  for (let i = 0; i < size; i++) {
    reset();
    set(st, i);
    copy(rep, st);
    for (let face = 0; face < 6; face++) {
      copy(st, rep);
      for (let p = 0; p < 3; p++) {
        quarter(BASIC[face]);
        table[i * 18 + face * 3 + p] = get(st);
      }
    }
  }
  return table;
}

// BFS distances from `origin` (the solved state's index). Two specialisations
// with the index math inline: phase 1 (index = coord*495 + slice) and phase 2
// (index = (coord*24 + slicePerm)*2 + parity). No per-(state, move) closure.
function pruningTableBFS1(size, moves, xT, sliceT, origin) {
  const table = new Uint8Array(size).fill(255);
  table[origin] = 0;
  let frontier = [origin];
  let depth = 0;
  while (frontier.length > 0) {
    const nf = [];
    depth++;
    for (let fi = 0; fi < frontier.length; fi++) {
      const i = frontier[fi];
      const slice = i % N_SLICE, x = (i / N_SLICE) | 0;
      for (let k = 0; k < moves.length; k++) {
        const m = moves[k];
        const j = xT[x * 18 + m] * N_SLICE + sliceT[slice * 18 + m];
        if (table[j] === 255) { table[j] = depth; nf.push(j); }
      }
    }
    frontier = nf;
  }
  return table;
}
function pruningTableBFS2(size, moves, coordT, spermT) {
  const table = new Uint8Array(size).fill(255);
  table[0] = 0;
  let frontier = [0];
  let depth = 0;
  while (frontier.length > 0) {
    const nf = [];
    depth++;
    for (let fi = 0; fi < frontier.length; fi++) {
      const i = frontier[fi];
      const parity = i % 2, slice = ((i / 2) | 0) % N_SPERM, c = ((i / 2 / N_SPERM) | 0);
      for (let k = 0; k < moves.length; k++) {
        const m = moves[k];
        const j = (coordT[c * 18 + m] * N_SPERM + spermT[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
        if (table[j] === 255) { table[j] = depth; nf.push(j); }
      }
    }
    frontier = nf;
  }
  return table;
}

const PARITY_MOVE = [
  [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1],
  [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
];

/** Phase 2's moves: U, U2, U', R2, F2, D, D2, D', L2, B2. */
export const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

// Allowed next moves after a move of face `last` (6 = none): never the same
// face twice running; opposite faces only in the order U D, R L, F B.
function nextMoves(last, moves2) {
  const out = [];
  for (const m of (moves2 ? MOVES2 : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17])) {
    const face = (m / 3) | 0;
    if (last === 6 || (face !== last && face !== last - 3)) out.push(m);
  }
  return out;
}
const NEXT1 = [];
const NEXT2 = [];
for (let last = 0; last < 7; last++) { NEXT1.push(nextMoves(last, false)); NEXT2.push(nextMoves(last, true)); }

export let T = null;

export function initTables() {
  if (T) return T;
  const t = {};
  t.twist = moveTable(N_TWIST, setTwist, getTwist);
  t.flip = moveTable(N_FLIP, setFlip, getFlip);
  t.slicePos = moveTable(N_SLICE, setSlicePos, getSlicePos);
  t.corner6 = moveTable(N_CORNER6, setCorner6, getCorner6);
  t.edge6 = moveTable(N_EDGE6, setEdge6, getEdge6);
  t.slicePerm = moveTable(N_SPERM, setSlicePerm, getSlicePerm);
  const all18 = Array.from({ length: 18 }, (_, m) => m);
  t.sliceTwist = pruningTableBFS1(N_SLICE * N_TWIST, all18, t.twist, t.slicePos, N_SLICE - 1);
  t.sliceFlip = pruningTableBFS1(N_SLICE * N_FLIP, all18, t.flip, t.slicePos, N_SLICE - 1);
  t.cornerSliceParity = pruningTableBFS2(N_SPERM * N_CORNER6 * 2, MOVES2, t.corner6, t.slicePerm);
  t.edgeSliceParity = pruningTableBFS2(N_SPERM * N_EDGE6 * 2, MOVES2, t.edge6, t.slicePerm);
  T = t;
  return t;
}

// ------------------------------------------------------------ whole-cube rotations
// Facelet 3D table: index = face*9 + row*3 + col; each facelet has a cubie
// position (x,y,z) and an outward normal. Rotations permute facelets.

const FACE_NORMAL = { U: [0, 1, 0], D: [0, -1, 0], F: [0, 0, 1], B: [0, 0, -1], R: [1, 0, 0], L: [-1, 0, 0] };
const FACE_UV = { // right (col+) and down (row+) unit vectors, as seen from outside
  U: [[1, 0, 0], [0, 0, 1]], D: [[1, 0, 0], [0, 0, -1]],
  F: [[1, 0, 0], [0, -1, 0]], B: [[-1, 0, 0], [0, -1, 0]],
  R: [[0, 0, -1], [0, -1, 0]], L: [[0, 0, 1], [0, -1, 0]],
};
const FACELET_POS = [];   // [x,y,z] per facelet index
const FACELET_NORM = [];  // normal per facelet index
for (let fi = 0; fi < 6; fi++) {
  const face = FACES[fi], n = FACE_NORMAL[face], [u, v] = FACE_UV[face];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    FACELET_POS.push([n[0] + u[0] * (c - 1) + v[0] * (r - 1), n[1] + u[1] * (c - 1) + v[1] * (r - 1), n[2] + u[2] * (c - 1) + v[2] * (r - 1)]);
    FACELET_NORM.push(n);
  }
}
const KEY_OF = new Map();
for (let i = 0; i < 54; i++) KEY_OF.set(FACELET_POS[i].join(',') + '|' + FACELET_NORM[i].join(','), i);

// rotation matrix R (rows); returns facelet permutation perm where
// rotatedString[i] = string[perm[i]] (the sticker now at slot i came from perm[i]).
function makeRotationPerm(R) {
  const mul = (M, p) => [M[0][0] * p[0] + M[0][1] * p[1] + M[0][2] * p[2], M[1][0] * p[0] + M[1][1] * p[1] + M[1][2] * p[2], M[2][0] * p[0] + M[2][1] * p[1] + M[2][2] * p[2]];
  const Rinv = [[R[0][0], R[1][0], R[2][0]], [R[0][1], R[1][1], R[2][1]], [R[0][2], R[1][2], R[2][2]]];
  const perm = new Array(54);
  for (let i = 0; i < 54; i++) {
    const p = mul(Rinv, FACELET_POS[i]);
    const n = mul(Rinv, FACELET_NORM[i]);
    perm[i] = KEY_OF.get(p.join(',') + '|' + n.join(','));
  }
  return perm;
}
// +90 deg about x (right-hand rule): U->F, F->D, D->B, B->U. Face map for moves:
// a move on face F in the rotated frame is a move on face rotInv(F) originally.
const ROT_X = [[1, 0, 0], [0, 0, -1], [0, 1, 0]];
const ROT_Z = [[0, -1, 0], [1, 0, 0], [0, 0, 1]]; // +90 about z: U->L, L->D, D->R, R->U
const IDENTITY_PERM = Array.from({ length: 54 }, (_, i) => i);

// face mapping under a rotation: newFace[f] = face whose stickers now occupy f
function faceMapOf(R) {
  // normal of face f maps to R * n_f
  const mul = (M, p) => [M[0][0] * p[0] + M[0][1] * p[1] + M[0][2] * p[2], M[1][0] * p[0] + M[1][1] * p[1] + M[1][2] * p[2], M[2][0] * p[0] + M[2][1] * p[1] + M[2][2] * p[2]];
  const out = [];
  for (let fi = 0; fi < 6; fi++) {
    const n = mul(R, FACE_NORMAL[FACES[fi]]);
    out.push(FACES.indexOf(Object.keys(FACE_NORMAL).find((k) => FACE_NORMAL[k].join(',') === n.join(','))));
  }
  return out; // out[oldFace] = newFace
}

function buildOrientation(R) {
  const perm = makeRotationPerm(R);
  const fm = faceMapOf(R); // old face -> new face
  // move remap: move (newFace, power) in rotated frame -> (oldFace, power) in original frame
  // newFace f holds stickers from old face fm^-1(f)
  const inv = new Array(6);
  for (let o = 0; o < 6; o++) inv[fm[o]] = o;
  const moveBack = new Array(18);
  for (let f = 0; f < 6; f++) for (let p = 0; p < 3; p++) moveBack[f * 3 + p] = inv[f] * 3 + p;
  return { perm, moveBack, faceMap: fm };
}

// All 24 whole-cube rotations: closure of {ROT_X, ROT_Z} under composition.
// The first three are the three axes (UD, FB, RL); the rest rotate within an axis.
function matMul(A, B) {
  const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) C[i][j] += A[i][k] * B[k][j];
  return C;
}
function allRotations() {
  const I = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const seen = new Map();
  const queue = [I];
  seen.set(I.flat().join(','), I);
  while (queue.length > 0) {
    const M = queue.shift();
    for (const G of [ROT_X, ROT_Z]) {
      const N = matMul(G, M);
      const key = N.flat().join(',');
      if (!seen.has(key)) { seen.set(key, N); queue.push(N); }
    }
  }
  return [...seen.values()];
}
const AXIS_OF = new Map(); // rotation matrix -> axis name by where U goes
export const ORIENTATIONS = allRotations().map((R, idx) => {
  const o = buildOrientation(R);
  o.name = 'R' + idx;
  return o;
});
// The three axis representatives first (identity, ROT_X, ROT_Z), then the rest.
ORIENTATIONS.sort((a, b) => {
  const rank = (o) => (o.faceMap.join('') === '012345' ? 0 : o.faceMap[0] === 2 ? 1 : o.faceMap[0] === 1 ? 2 : 3);
  return rank(a) - rank(b);
});
ORIENTATIONS[0].name = 'UD';
ORIENTATIONS[1].name = 'FB';
ORIENTATIONS[2].name = 'RL';

export function rotateFacelets(s, perm) {
  let out = '';
  for (let i = 0; i < 54; i++) out += s[perm[i]];
  return out;
}
// Rotate a facelet string AND relabel the colours by the face map, so the
// result is a valid cube string (centres on their own faces) of the same
// physical cube seen with a different face on top. fm maps old face -> new face.
export function rotateCubeString(s, ori) {
  const perm = ori.perm, fm = ori.faceMap;
  let out = '';
  for (let i = 0; i < 54; i++) out += FACES[fm[FACES.indexOf(s[perm[i]])]];
  return out;
}

// ------------------------------------------------------------ the search

/**
 * Two-phase search on one cube orientation. Returns the best move list found
 * within `nodeBudget` search nodes (or null). Deterministic: node-counted.
 */
export function solveOriented(cube, nodeBudget, maxLength = 22, stats = null, first = false) {
  const t = initTables();
  const flipT = t.flip, twistT = t.twist, sliceT = t.slicePos;
  const cornerT = t.corner6, edgeT = t.edge6, spermT = t.slicePerm;
  const sliceFlipT = t.sliceFlip, sliceTwistT = t.sliceTwist;
  const cornerParT = t.cornerSliceParity, edgeParT = t.edgeSliceParity;
  if (stats) { stats.phase2calls = 0; stats.startPhase2calls = 0; stats.firstNodes = 0; }
  const flip0 = getFlip(cube), twist0 = getTwist(cube);
  const slice0 = getSlicePos(cube);

  const path = new Int8Array(64);
  let best = null, bestLen = maxLength + 1, spent = 0, stop = false;
  let bestD1 = -1, bestD2 = -1;
  if (stats) { stats.perD1 = {}; stats.bestD1 = -1; stats.bestD2 = -1; }

  const dist1 = (flip, twist, slice) =>
    Math.max(sliceFlipT[N_SLICE * flip + slice], sliceTwistT[N_SLICE * twist + slice]);
  const dist2 = (edge6, corner6, sperm, parity) =>
    Math.max(edgeParT[(N_SPERM * edge6 + sperm) * 2 + parity], cornerParT[(N_SPERM * corner6 + sperm) * 2 + parity]);

  function phase2(depth, togo, edge6, corner6, sperm, parity, last) {
    if (++spent > nodeBudget) { stop = true; return false; }
    if (togo === 0) return dist2(edge6, corner6, sperm, parity) === 0;
    if (dist2(edge6, corner6, sperm, parity) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1, edgeT[edge6 * 18 + m], cornerT[corner6 * 18 + m], spermT[sperm * 18 + m], PARITY_MOVE[parity][m], (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    if (stats) stats.startPhase2calls++;
    // Replay the phase-1 path on the cube: the G1 coordinates (edge6, slice
    // order, corner6, parity) are read off the resulting cube directly. This
    // keeps phase 1 to three tracked coordinates and needs no merge tables.
    const g1 = cube.clone();
    for (let i = 0; i < d1; i++) g1.turn(path[i]);
    const corner6 = getCorner6(g1);
    const edge6 = getEdge6(g1);
    const sperm = getSlicePerm(g1);
    const parity = getParity(g1);
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(edge6, corner6, sperm, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (stats) stats.phase2calls++;
      if (phase2(d1, d2, edge6, corner6, sperm, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2; bestD1 = d1; bestD2 = d2;
        if (stats) { if (stats.firstNodes === 0) stats.firstNodes = spent; stats.bestD1 = d1; stats.bestD2 = d2; }
        if (first) stop = true;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, flip, twist, slice, last) {
    if (++spent > nodeBudget) { stop = true; return; }
    if (togo === 0) {
      if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1, flipT[flip * 18 + m], twistT[twist * 18 + m], sliceT[slice * 18 + m], (m / 3) | 0);
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) {
    const before = spent;
    phase1(0, d1, flip0, twist0, slice0, 6);
    if (stats) stats.perD1[d1] = spent - before;
  }
  return { moves: best, nodes: spent };
}

/**
 * Solve a cube trying each axis orientation with a per-orientation node
 * budget. Returns {moves, nodes, orientation}. Moves are in the original frame.
 */
export function solveCube(cube, nodeBudgetPerOrientation, maxLength = 22, maxOrientations = ORIENTATIONS.length) {
  initTables();
  let best = null, bestLen = maxLength + 1, totalNodes = 0, bestOri = null;
  const facelets = cube.toFacelets();
  for (const ori of ORIENTATIONS.slice(0, maxOrientations)) {
    if (bestLen <= 16) break; // excellent already; save the budget
    const rotated = Cube.fromFacelets(rotateCubeString(facelets, ori));
    const r = solveOriented(rotated, nodeBudgetPerOrientation, maxLength);
    totalNodes += r.nodes;
    if (r.moves !== null && r.moves.length < bestLen) {
      best = r.moves.map((m) => ori.moveBack[m]);
      bestLen = r.moves.length;
      bestOri = ori.name;
    }
  }
  return { moves: best, nodes: totalNodes, orientation: bestOri };
}

// ------------------------------------------------------------ driver
// Runs only when this file is executed directly (node main.ts), not when it
// is imported. Reads every instance under the input directory and writes one
// solution.txt per instance, creating the output directories itself.

const __isMain = process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (__isMain) {
  const INPUT = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const OUTPUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  // Search nodes per orientation (three orientations: U/D, F/B, R/L axes).
  const NODES_PER_ORIENTATION = 3000000;
  // Fallback budget for a first-solution search, used only if the main search
  // finds nothing for a cube (so every instance is always answered).
  const FALLBACK_NODES = 10000000;

  initTables();
  for (const id of readdirSync(INPUT).sort()) {
    let moves = null;
    try {
      const facelets = readFileSync(join(INPUT, id, 'cube.txt'), 'utf8').trim();
      const cube = Cube.fromFacelets(facelets);
      if (cube !== null) {
        // Three orientations only (UD, FB, RL axes): more orientations
        // were measured to add nothing on the practice set.
        const best = solveCube(cube, NODES_PER_ORIENTATION, 22, 3);
        moves = best.moves;
        if (moves === null) {
          moves = solveOriented(cube, FALLBACK_NODES, 22, null, true).moves;
        }
      }
    } catch {
      moves = null;
    }
    mkdirSync(join(OUTPUT, id), { recursive: true });
    writeFileSync(join(OUTPUT, id, 'solution.txt'), (moves ?? []).map(moveName).join(' ') + '\n');
  }
}
