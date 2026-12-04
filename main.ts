// Nonogram solver — v4.
// Exact line solving (forward/backward DP) to a fixed point, then cell
// probing (try each unknown cell both ways; a contradicting value is ruled
// out, cells both trials agree on are forced), then depth-first search over
// single cells. Deterministic: budgets are counted in work (line solves),
// never by the clock, so two runs write identical bytes.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const U = 0;
const F = 1;
const E = 2;

let work = 0; // line solves spent (deterministic work unit)
let workBudget = 0;
let nodes = 0;

const env = process.env;
const INPUT_DIR = env.MAKEFUN_INPUT_DIR || "/input";
const OUTPUT_DIR = env.MAKEFUN_OUTPUT_DIR || "/output";

interface Puzzle {
  w: number;
  h: number;
  rows: number[][];
  cols: number[][];
}

function parseClue(s: string): number[] {
  const t = s.trim();
  if (t === "0" || t === "") return [];
  return t.split(/\s+/).map(Number);
}

function parsePuzzle(text: string): Puzzle {
  const lines = text.replace(/\r/g, "").split("\n");
  while (lines.length && lines[lines.length - 1]!.trim() === "") lines.pop();
  const [w, h] = lines[0]!.trim().split(/\s+/).map(Number);
  const rows: number[][] = [];
  const cols: number[][] = [];
  for (let y = 0; y < h; y++) rows.push(parseClue(lines[1 + y]!));
  for (let x = 0; x < w; x++) cols.push(parseClue(lines[1 + h + x]!));
  return { w, h, rows, cols };
}

// ---- exact line solving ----
// fT[k*(L+1)+i]: first k blocks fit in [0,i). rT[k*(L+2)+i]: blocks k..n-1 fit in [i,L).
let fT = new Uint8Array(0);
let rT = new Uint8Array(0);
let tCap = 0;
function ensureTables(L: number, n: number): void {
  const need = Math.max((n + 1) * (L + 1), (n + 1) * (L + 2));
  if (need > tCap) {
    tCap = need * 2 + 64;
    fT = new Uint8Array(tCap);
    rT = new Uint8Array(tCap);
  }
}

// Solves one line exactly. `line` is read, `out` receives the forced cells
// (unknowns stay U). Returns -1 contradiction, 0 no change, 1 changed.
function lineSolve(line: Int8Array, clue: number[], out: Int8Array): number {
  work++;
  const L = line.length;
  const n = clue.length;
  const W1 = L + 1;
  const W2 = L + 2;
  ensureTables(L, n);
  // The tables are reused across calls: zero the ranges this call uses,
  // because several cells are read but never written (e.g. fT[j*W1+0] and
  // rT[j*W2+L+1]) and must read as 0, not as a stale value from a previous
  // line of a different length.
  fT.fill(0, 0, (n + 1) * W1);
  rT.fill(0, 0, (n + 1) * W2);
  const preE = new Int32Array(L + 1);
  const preF = new Int32Array(L + 1);
  for (let i = 0; i < L; i++) {
    preE[i + 1] = preE[i] + (line[i] === E ? 1 : 0);
    preF[i + 1] = preF[i] + (line[i] === F ? 1 : 0);
  }
  const noE = (a: number, b: number) => preE[b]! - preE[a]! === 0;
  const noF = (a: number, b: number) => preF[b]! - preF[a]! === 0;
  for (let i = 0; i <= L; i++) fT[i] = noF(0, i) ? 1 : 0;
  for (let j = 1; j <= n; j++) {
    const len = clue[j - 1]!;
    const base = j * W1;
    const prev = (j - 1) * W1;
    for (let i = 1; i <= L; i++) {
      let ok = fT[base + i - 1] === 1 && line[i - 1] !== F;
      if (!ok) {
        const s = i - len;
        if (s >= 0 && noE(s, i)) {
          ok = j === 1 ? fT[s] === 1 : s >= 1 && line[s - 1] !== F && fT[prev + s - 1] === 1;
        }
      }
      fT[base + i] = ok ? 1 : 0;
    }
  }
  if (fT[n * W1 + L] !== 1) return -1;
  for (let i = 0; i <= L; i++) rT[n * W2 + i] = noF(i, L) ? 1 : 0;
  for (let j = n - 1; j >= 0; j--) {
    const len = clue[j]!;
    const base = j * W2;
    const next = (j + 1) * W2;
    for (let i = L - 1; i >= 0; i--) {
      let ok = line[i] !== F && rT[base + i + 1] === 1;
      if (!ok) {
        const e = i + len;
        if (e <= L && noE(i, e)) {
          ok = j === n - 1 ? rT[n * W2 + e] === 1 : e < L && line[e] !== F && rT[next + e + 1] === 1;
        }
      }
      rT[base + i] = ok ? 1 : 0;
    }
  }
  const canE = new Uint8Array(L);
  for (let c = 0; c < L; c++) {
    if (line[c] === F) continue;
    for (let j = 0; j <= n; j++) {
      if (fT[j * W1 + c] === 1 && rT[j * W2 + c + 1] === 1) {
        canE[c] = 1;
        break;
      }
    }
  }
  const diff = new Int32Array(L + 1);
  for (let j = 0; j < n; j++) {
    const len = clue[j]!;
    const prev = j * W1;
    const next = (j + 1) * W2;
    for (let s = 0; s + len <= L; s++) {
      if (!noE(s, s + len)) continue;
      const left = j === 0 ? fT[s] === 1 : s >= 1 && line[s - 1] !== F && fT[prev + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right = j === n - 1 ? rT[n * W2 + e] === 1 : e < L && line[e] !== F && rT[next + e + 1] === 1;
      if (!right) continue;
      diff[s]++;
      diff[e]--;
    }
  }
  let changed = 0;
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += diff[c]!;
    const canF = run > 0;
    const canEmpty = canE[c] === 1;
    if (!canF && !canEmpty) return -1;
    const v = canF && canEmpty ? U : canF ? F : E;
    out[c] = v;
    if (line[c] === U && v !== U) changed = 1;
  }
  return changed;
}

// ---- state ----
interface State {
  grid: Int8Array;
}

function cloneState(st: State): State {
  return { grid: st.grid.slice() };
}

function countUnknown(st: State): number {
  let n = 0;
  for (let i = 0; i < st.grid.length; i++) if (st.grid[i] === U) n++;
  return n;
}

function verify(p: Puzzle, st: State): boolean {
  const line = new Int8Array(Math.max(p.w, p.h));
  const out = new Int8Array(Math.max(p.w, p.h));
  for (let y = 0; y < p.h; y++) {
    for (let x = 0; x < p.w; x++) line[x] = st.grid[y * p.w + x]!;
    if (lineSolve(line.subarray(0, p.w), p.rows[y]!, out) === -1) return false;
    for (let x = 0; x < p.w; x++) if (out[x] !== line[x]) return false;
  }
  for (let x = 0; x < p.w; x++) {
    for (let y = 0; y < p.h; y++) line[y] = st.grid[y * p.w + x]!;
    if (lineSolve(line.subarray(0, p.h), p.cols[x]!, out) === -1) return false;
    for (let y = 0; y < p.h; y++) if (out[y] !== line[y]) return false;
  }
  return true;
}

// Queue propagation. rs/cs seed the dirty lines. Returns false on contradiction.
function propagate(p: Puzzle, st: State, rs: number[], cs: number[]): boolean {
  const { w, h } = p;
  const line = new Int8Array(Math.max(w, h));
  const out = new Int8Array(Math.max(w, h));
  const rowDirty = new Uint8Array(h);
  const colDirty = new Uint8Array(w);
  const rowStack: number[] = [];
  const colStack: number[] = [];
  for (const y of rs) if (!rowDirty[y]) { rowDirty[y] = 1; rowStack.push(y); }
  for (const x of cs) if (!colDirty[x]) { colDirty[x] = 1; colStack.push(x); }
  while (rowStack.length > 0 || colStack.length > 0) {
    while (rowStack.length > 0) {
      const y = rowStack.pop()!;
      rowDirty[y] = 0;
      let unk = 0;
      for (let x = 0; x < w; x++) {
        line[x] = st.grid[y * w + x]!;
        if (line[x] === U) unk++;
      }
      if (unk === 0) continue;
      const r = lineSolve(line.subarray(0, w), p.rows[y]!, out);
      if (r === -1) return false;
      if (r === 1) {
        for (let x = 0; x < w; x++) {
          if (line[x] === U && out[x] !== U) {
            st.grid[y * w + x] = out[x]!;
            if (!colDirty[x]) { colDirty[x] = 1; colStack.push(x); }
          }
        }
      }
    }
    while (colStack.length > 0) {
      const x = colStack.pop()!;
      colDirty[x] = 0;
      let unk = 0;
      for (let y = 0; y < h; y++) {
        line[y] = st.grid[y * w + x]!;
        if (line[y] === U) unk++;
      }
      if (unk === 0) continue;
      const r = lineSolve(line.subarray(0, h), p.cols[x]!, out);
      if (r === -1) return false;
      if (r === 1) {
        for (let y = 0; y < h; y++) {
          if (line[y] === U && out[y] !== U) {
            st.grid[y * w + x] = out[y]!;
            if (!rowDirty[y]) { rowDirty[y] = 1; rowStack.push(y); }
          }
        }
      }
    }
  }
  return true;
}

function allRows(p: Puzzle): number[] {
  const a: number[] = [];
  for (let y = 0; y < p.h; y++) a.push(y);
  return a;
}
function allCols(p: Puzzle): number[] {
  const a: number[] = [];
  for (let x = 0; x < p.w; x++) a.push(x);
  return a;
}

// Status codes for a trial/settle: 1 solved, -1 contradiction, 0 stuck.
function gridStatus(p: Puzzle, st: State): number {
  if (countUnknown(st) === 0) return verify(p, st) ? 1 : -1;
  return 0;
}

// Trial: set one cell to a value on a copy and propagate from that cell's
// row and column only. Returns the resulting grid, or null on contradiction.
function trialCell(p: Puzzle, st: State, cell: number, value: number): Int8Array | null {
  const g = cloneState(st);
  g.grid[cell] = value;
  const y = Math.floor(cell / p.w);
  const x = cell % p.w;
  if (!propagate(p, g, [y], [x])) return null;
  return g.grid;
}

// Cell probing: line solving, then every unknown cell tried both ways.
// A value that contradicts is ruled out; cells both trials agree on are
// forced. Repeats until a full pass moves nothing.
// Returns 1 solved, -1 contradiction, 0 stuck.
function probe(p: Puzzle, st: State): number {
  if (!propagate(p, st, allRows(p), allCols(p))) return -1;
  let s = gridStatus(p, st);
  if (s !== 0) return s;
  for (let moved = true; moved; ) {
    moved = false;
    for (let cell = 0; cell < st.grid.length; cell++) {
      if (work > workBudget) return 0;
      if (st.grid[cell] !== U) continue;
      const a = trialCell(p, st, cell, F);
      if (a !== null) {
        const sa = countUnknown({ grid: a }) === 0 ? (verify(p, { grid: a }) ? 1 : -1) : 0;
        if (sa === 1) {
          st.grid.set(a);
          return 1;
        }
        if (sa === -1) {
          // filled leads to a full but invalid grid: treat as contradiction
          const b = trialCell(p, st, cell, E);
          if (b === null) return -1;
          st.grid.set(b);
          moved = true;
          continue;
        }
      }
      const b = trialCell(p, st, cell, E);
      if (work > workBudget) return 0;
      if (b !== null) {
        const sb = countUnknown({ grid: b }) === 0 ? (verify(p, { grid: b }) ? 1 : -1) : 0;
        if (sb === 1 && a === null) {
          st.grid.set(b);
          return 1;
        }
        if (sb === -1 && a !== null) {
          st.grid.set(a);
          moved = true;
          continue;
        }
        if (sb === -1 && a === null) return -1;
      }
      if (a === null && b === null) return -1;
      let changed = false;
      if (a === null) {
        st.grid.set(b!);
        changed = true;
      } else if (b === null) {
        st.grid.set(a);
        changed = true;
      } else {
        for (let i = 0; i < st.grid.length; i++) {
          if (st.grid[i] === U && a[i] !== U && a[i] === b[i]) {
            st.grid[i] = a[i]!;
            changed = true;
          }
        }
        if (changed) {
          if (!propagate(p, st, allRows(p), allCols(p))) return -1;
          const s2 = gridStatus(p, st);
          if (s2 !== 0) return s2;
        }
      }
      if (changed) moved = true;
    }
  }
  return 0;
}

// The unknown cell to branch on: the first unknown cell of the line with
// the fewest unknown cells.
function branchCell(p: Puzzle, st: State): number {
  const { w, h } = p;
  let best = -1;
  let bestCount = Infinity;
  for (let y = 0; y < h; y++) {
    let n = 0;
    let first = -1;
    for (let x = 0; x < w; x++) {
      if (st.grid[y * w + x] === U) {
        n++;
        if (first < 0) first = y * w + x;
      }
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  for (let x = 0; x < w; x++) {
    let n = 0;
    let first = -1;
    for (let y = 0; y < h; y++) {
      if (st.grid[y * w + x] === U) {
        n++;
        if (first < 0) first = y * w + x;
      }
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  return best;
}

// Depth-first search: settle by probing, then branch on one cell.
function dfs(p: Puzzle, st: State): boolean {
  if (work > workBudget) return false;
  nodes++;
  const s = probe(p, st);
  if (s === 1) return true;
  if (s === -1) return false;
  const cell = branchCell(p, st);
  if (cell < 0) return false;
  for (const v of [F, E]) {
    if (work > workBudget) return false;
    const g = cloneState(st);
    g.grid[cell] = v;
    if (dfs(p, g)) {
      st.grid.set(g.grid);
      return true;
    }
  }
  return false;
}

function solvePuzzle(p: Puzzle, budget: number): Int8Array {
  work = 0;
  nodes = 0;
  workBudget = budget;
  const st: State = { grid: new Int8Array(p.w * p.h) };
  const ok = dfs(p, st);
  if (!ok) {
    for (let i = 0; i < st.grid.length; i++) if (st.grid[i] === U) st.grid[i] = E;
  }
  return st.grid;
}

function main(): void {
  const ids = readdirSync(INPUT_DIR).filter((d) => existsSync(join(INPUT_DIR, d, "puzzle.txt"))).sort();
  const totalBudget = 500_000;
  let remaining = totalBudget;
  for (let ii = 0; ii < ids.length; ii++) {
    const id = ids[ii]!;
    const text = readFileSync(join(INPUT_DIR, id, "puzzle.txt"), "utf8");
    const puzzle = parsePuzzle(text);
    const share = Math.max(1, Math.floor(remaining / (ids.length - ii)));
    // Large (60-70) puzzles do not solve even on a 100k+ share — probing
    // there forces almost nothing and the budget is burned for no gain.
    // Cap their share so they fail fast and the run stays well inside the
    // 60 s wall budget on a slower sandbox. The 40-50 puzzles keep their
    // full share (one of them needs ~76k).
    const cells = puzzle.w * puzzle.h;
    const budget = cells > 3000 ? Math.min(share, 60_000) : share;
    const grid = solvePuzzle(puzzle, budget);
    // solvePuzzle resets work to 0 at its start, so work now IS this
    // puzzle's total work.
    const used = work;
    remaining -= used;
    const lines: string[] = [];
    for (let y = 0; y < puzzle.h; y++) {
      let row = "";
      for (let x = 0; x < puzzle.w; x++) row += grid[y * puzzle.w + x] === F ? "#" : ".";
      lines.push(row);
    }
    const outDir = join(OUTPUT_DIR, id);
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, "solution.txt"), lines.join("\n") + "\n");
    const solved = countUnknown({ grid }) === 0 && verify(puzzle, { grid });
    console.error(id, puzzle.w + "x" + puzzle.h, solved ? "SOLVED" : "partial", "work", used, "nodes", nodes, "remaining", remaining);
  }
}

main();
