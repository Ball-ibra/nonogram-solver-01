# Nonogram Solver

[![make.fun](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/Ball-ibra/nonogram-solver-01/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/Ball-ibra/nonogram-solver-01/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)

A fast, deterministic nonogram solver built for make.fun's [“Build the best nonogram solver, 2 December 2026” bounty](https://make.fun/bounty/nonogram-solver-01-run-20261202) ($150 in USDC).

## How it works

`main.ts` (Node 22, erasable TypeScript) reads the puzzles from `/input/<id>/puzzle.txt` and writes one `/output/<id>/solution.txt` per instance (`#` filled, `.` empty).

The solver combines three techniques:

1. **Exact line solving** — forward/backward dynamic programming over each row and column computes every cell that is identical across all valid completions of that line, propagated to a fixed point.
2. **Cell probing** — every unknown cell is tried both ways; a value that contradicts is ruled out, and cells both trials agree on are forced. Probing repeats until a full pass moves nothing.
3. **Depth-first search** — when probing stalls, it branches on the first unknown cell of the most constrained line, filled first.

All budgets are counted in work (line solves), never by the wall clock, so two executions write byte-identical output. Unsolved puzzles are answered with their partial grid (unknowns as empty), which is valid format and earns 0 for that instance.

Practice set: solves 6 of 10 instances (all four small ones plus the two 40–50 ones).

## Run

```sh
node main.ts
```

`MAKEFUN_INPUT_DIR` / `MAKEFUN_OUTPUT_DIR` override the default `/input` and `/output` (useful for local testing).
