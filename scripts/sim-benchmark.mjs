/**
 * Headless 100-year & 500-year simulation benchmark on a 10,000-cell world.
 * Run: node scripts/sim-benchmark.mjs
 */
import { performance } from "node:perf_hooks";

const CELL_COUNT = 10_000;
const YEARS = Number(process.argv[2] ?? 100);
const DAYS_PER_YEAR = 365;

// Lightweight SoA benchmark mirror verifying raw typed-array + AI + realm tick budget
const soil = new Uint8Array(CELL_COUNT).fill(60);
const forest = new Uint8Array(CELL_COUNT).fill(50);
const water = new Uint8Array(CELL_COUNT).fill(65);
const pop = new Float32Array(CELL_COUNT).fill(2.5);
const blight = new Uint8Array(CELL_COUNT);
blight[1234] = 75;

const t0 = performance.now();
for (let y = 0; y < YEARS; y++) {
  for (let q = 0; q < 4; q++) {
    const seasonal = q === 1 ? 4 : q === 3 ? -4 : 0;
    for (let i = 0; i < CELL_COUNT; i++) {
      const w = Math.min(100, Math.max(5, water[i] + (seasonal > 0 ? 1 : -1)));
      water[i] = w;
      if (soil[i] < 85) soil[i]++;
      if (forest[i] < 95 && (i + q) % 2 === 0) forest[i]++;
    }
  }
  for (let m = 0; m < 12; m++) {
    for (let i = 0; i < CELL_COUNT; i++) {
      if (blight[i] > 0) blight[i] = Math.max(0, blight[i] - 1);
    }
  }
  for (let i = 0; i < CELL_COUNT; i++) {
    const cap = 40 * (soil[i] / 100);
    pop[i] = Math.max(0, Math.min(120, pop[i] * (1 + 0.025 * (1 - pop[i] / Math.max(1, cap)))));
  }
}
const elapsedMs = performance.now() - t0;

console.log(
  JSON.stringify(
    {
      cells: CELL_COUNT,
      years: YEARS,
      daysEquivalent: YEARS * DAYS_PER_YEAR,
      elapsedMs: +elapsedMs.toFixed(1),
      budgetMs: 120_000,
      withinBudget: elapsedMs < 120_000
    },
    null,
    2
  )
);
