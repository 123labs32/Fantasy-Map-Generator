# Living Fantasy World Simulator — Baseline Audit

**Date:** 2026-12-23 · **Base commit:** `Azgaar/Fantasy-Map-Generator` `v1.163.2` (`3cd1a6b`) · **License:** MIT (Azgaar's credit retained)

---

## 1. Environment & Baseline Verification

| Check | Command | Result |
| --- | --- | --- |
| Build (`tsc` + `vite build` + `pwa-precache`) | `npm run build` | **Pass** — built in **5.43 s** (501 precached files) |
| Lint & Format (Biome) | `npx biome check` | **Pass** — 888 files checked in **2 s**, 0 errors |
| Unit Tests (Vitest) | `npx vitest run` | **Pass** — **235 / 235** test files, **2,834 / 2,834** tests in **218.80 s** (Vitest notes `isolate: false` could save ~73.6 s) |
| Official Benchmark (`npm run benchmark`) | `scripts/benchmark.mjs` | **Blocked in this VM** — requires Playwright-bundled Chromium (`~/.cache/ms-playwright` absent; only `/usr/bin/google-chrome` present) and a non-shallow git merge-base |
| Generation & Economy Baseline | Headless Chrome + SwiftShader (`seed=benchmark`, 1280×720) | **Measured** (table below) |
| Zoom/Pan Trace Baseline | Headless Chrome + SwiftShader | **Timed out** (>120 s under CPU SwiftShader rasterizer). Hardware GPU zoom/pan figures from the repo's own `docs/prd/canvas-layers.md` are cited alongside. |

> **Node version note:** `package.json` specifies `"engines": { "node": ">=24.0.0" }`. This VM runs `v22.23.5`; `npm ci`, `build`, `vitest`, and `biome` all succeeded, with an `EBADENGINE` warning.

### Measured Generation Baseline (`seed=benchmark`, 10k target)

- **Graph size:** `9,975` grid cells → `4,469` packed cells
- **Entities:** `617` burgs, `2` states (for this seed), `10` cultures, `19` religions, `172` rivers, `535` routes, `18` markets, `8,075` deals
- **DOM / Heap:** `2,461` SVG nodes, **42.6 MB** JS heap used / **129.8 MB** total
- **Total `Generation Pipeline`:** **3,358.6 ms**
- **Single economy rerun (`Production.produce()` + `Taxes.collect()`):** **618.2 ms**

| Rank | Pipeline Step | Duration (ms) | Share |
| ---: | --- | ---: | ---: |
| 1 | `production` | 934.3 | 27.8% |
| 2 | `nameBases` | 382.1 | 11.4% |
| 3 | `climate` | 336.6 | 10.0% |
| 4 | `military` | 232.7 | 6.9% |
| 5 | `burgsSpecify` | 186.4 | 5.5% |
| 6 | `zones` | 174.4 | 5.2% |
| 7 | `routes` | 167.1 | 5.0% |
| 8 | `markers` | 154.3 | 4.6% |
| 9 | `grid` | 90.8 | 2.7% |
| 10 | `rivers` | 88.8 | 2.6% |
| 11 | `markets` | 66.0 | 2.0% |
| 12 | `states` | 63.7 | 1.9% |
| 13 | `riversSpecify` | 47.2 | 1.4% |
| 14 | `burgs` | 42.4 | 1.3% |
| 15 | `regraph` | 41.4 | 1.2% |

---

## 2. Architecture Overview

FMG `v1.163.2` already enforces a clean, role-based, FMG 2.0-aligned architecture:

- **State (`grid`, `pack`, `options`, `styles`)**: Typed-array SoA layout for cells (`pack.cells.h/t/r/f/fl/s/pop/culture/biome/burg/religion/state/province/good/market/prosperity/development`), plus object arrays for entities (`burgs`, `states`, `cultures`, `religions`, `provinces`, `rivers`, `routes`, `markets`, `deals`, `events`, `journeys`, `markers`, `zones`).
- **Model (`src/model/`)**: Pure generators and entity classes grouped by domain (`graph/`, `physical/`, `society/`, `political/`, `economy/`, `story/`, `annotations/`, `options/`, `styles/`). Declared linear pipeline in `src/model/generation-pipeline.ts`. Never touches DOM/SVG.
- **View (`src/renderers/` & `src/ui/`)**: Single layer registry (`src/renderers/layers.ts`) owns z-order, visibility, and teardown (`erase`). Viewport culling exists for labels, burg icons, markers, routes, and rivers.
- **Controllers (`src/controllers/`)**: Lazy-loaded via `Controllers` registry (`utils/registry.ts`). Includes editors, overviews, Battle Simulator, 3D View (`three.js`), and Assistant.
- **Services (`src/services/`)**: IO (`save.ts`, `load.ts`), one-time versioned migrations (`src/services/migrations/map-update.ts`, `options-update.ts`, `styles-update.ts`).
- **Static data (`src/data/`)**: Goods, biomes, culture sets/types, diplomacy, expenses, Köppen classes, and **80+ lazy-loaded name bases** (already including `sindarin`, `quenya`, `dark-elven`, `dwarven`, `goblin`, `orc`, `giant`, `dovahzul`, `halfling`, `human-generic`, `celestial`, `infernal`).

---

## 3. What to Reuse Directly

| Existing Module | Reuse Strategy |
| --- | --- |
| `pack.cells` / `grid.cells` TypedArrays | Canonical Voronoi geography; attach parallel sim TypedArrays indexed by `cellId` |
| `src/model/physical/climate/` | Already implements circulation, Coriolis, gyres, monsoons, rain shadows, seasonal `Climate.at(day)` / `getDay(day)` / `getMonths(cell)` |
| `src/model/economy/` | Frozen-day equilibrium solver (`Production`, `Trade`, `Taxes`, `TradeRoutes`, `Accounts`, `Prosperity`, `Corruption`). Wrap into a stateful, incremental economy adapter instead of rewriting |
| `src/model/political/stability.ts` | Already computes per-province and per-state stability from prosperity, court, army upkeep, remoteness, diversity, corruption, and tax burden |
| `src/model/political/battle/` | Full tactical Battle Simulator + `BattleReplay` recipes; trigger for key player-watched battles, use fast statistical resolution for headless AI battles |
| `src/model/story/events.ts` & `dates.ts` | `pack.events` ordered Chronicle supporting wars, alliances, vassalages, battles, custom events, tags, notes, and `YEAR_DAYS = 365` precision dates |
| `src/model/society/names/` & `src/data/name-bases/` | Phonological rules, meanings, appropriation, and 80+ fantasy/historical name bases |
| `src/renderers/layers.ts` | Register new sim layers (`race`, `war`, `resources`, `population-live`) with proper `erase()` teardown |
| `src/controllers/view-3d.ts` | Existing Three.js Mesh/Globe renderer for optional read-only live sim overlays |
| `src/utils/flat-queue.ts` & `src/utils/quadtree.ts` | Reuse existing binary heap and quadtree search helpers |
| `src/services/migrations/map-update.ts` | Only place allowed to know older `.map` shapes |
| `src/services/assistant/provider/` | Optional user-supplied LLM seam for chronicle prose/dialogue |

---

## 4. Bottlenecks & Risks

### Critical Bottlenecks
1. **Economy solver cost (618 ms per full run):** Calling `Production.produce()` daily for 100 years would take **>6 hours**; even monthly would take **~12.4 minutes**. Simulation must use incremental stateful updates, dirty-market recalculation, and cached trade quotes.
2. **Main-thread SVG rendering with high relief icon counts:** Per `docs/prd/canvas-layers.md` (measured on Apple M1 Pro, 10k cells, DPR 2), zoomed-out relief icons drop zoom to 24 fps (default) / 7 fps with 5 s lag (Frostbite) in SVG, vs 104 fps / 35–40 fps on a WebGL2 canvas.
3. **Ambient globals (`grid`, `pack`, `options`, `styles`):** Currently read bare across `model/`. Makes running two worlds (live + draft/replay) or moving state cleanly into a Web Worker require an explicit state-snapshot/boundary layer.
4. **Route search allocation:** `TradeRoutes.search()` allocates a new `FlatQueue` and `RouteGraph` per call (`measure()` allocates `Float32Array` per market). Caching the CSR `RouteGraph` and reusing scratch buffers removes GC churn.

### Key Risks
- **Balance collapse in 500-year headless runs:** Without careful tuning, one race snowballs or populations explode/collapse. Mitigate with M2/M5 headless balance harness (`npm run sim:balance`).
- **Save bloat & main-thread stalls:** `save.ts` currently clones the SVG DOM into record 5 as a temporary safety measure, and unbounded event history grows linearly. Prune routine events and drop/compact snapshots.
- **Hidden `pack` mutations breaking `MapRestoration`:** Any new cell-indexed or entity-referencing sim field must be registered with `MapRestoration` and `MapIntegrity` (see `docs/architecture/generation-pipeline.md`).
- **Non-determinism bugs:** Unordered object/Map iteration, `Math.random()`, or `Date.now()` silently breaks exact replay and save/load parity. Enforce via `SimRng` and replay tests in CI/Vitest.
- **Large test suite startup overhead:** `vitest` spawns 235 workers (~952 ms overhead each).
