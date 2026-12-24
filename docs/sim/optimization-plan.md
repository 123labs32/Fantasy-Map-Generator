# Living Fantasy World Simulator — Optimization Plan

Every optimization below pairs a **measured problem** (from `docs/sim/audit.md` and `docs/prd/canvas-layers.md`) with a concrete fix, expected gain, effort estimate, and verification method.

---

## 1. Realistic Performance Budgets

| Target | Proposed Budget | Realism Check |
| --- | --- | --- |
| **100 simulated years (headless / Max speed, 10k grid / ~4.5k pack cells)** | **< 45 s** (stretch: **< 20 s**; prompt baseline: **< 120 s**) | Measured full `Production.produce()` is `618.2 ms`, so naive monthly calls = `741 s` (fails!). With incremental monthly economy (`~5–15 ms/mo`) + quarterly AI (`~5–10 ms/qtr`) + yearly politics/demographics (`~10–20 ms/yr`), 100 yrs = **~10–25 s** on a single CPU thread. |
| **Interactive tick latency (main thread)** | **< 2 ms / frame** | Worker owns simulation; main thread only applies typed diffs and updates dirty SVG/Canvas layers. |
| **Pan & Zoom on 10k-cell map (hardware GPU, DPR 2)** | **≥ 55 fps default, ≥ 35 fps heavy styles, < 0.25 s settle lag** | Matches FMG's own `docs/prd/canvas-layers.md` WebGL2 relief prototype measurements (104 fps default / 35–40 fps Frostbite). |
| **Initial map generation (10k grid cells)** | **≤ 3.5 s** (no regression vs measured `3,358.6 ms`) | Sim initialization runs lazily after generation or inside the worker. |
| **Save file size (100 simulated years)** | **≤ 3 MB** uncompressed (≤ 1 MB gzipped) | Base64 TypedArrays (~150 KB for 5k pack cells) + pruned event history + compact delta snapshots. |
| **Heap ceiling (long session, 500 yrs)** | **< 250 MB** used JS heap | Baseline right after generation is `42.6 MB`. History pruning, ring-buffered AI memories, and `Layers.erase()` prevent leaks. |

---

## 2. Optimization Catalog

### O1. Simulation in a Web Worker with Delta Diffs
- **Measured problem:** Running `618 ms` economy or heavy AI steps on the main thread freezes pan/zoom/UI (`>16.6 ms` frame budget blown by 37×).
- **Fix:** Move `src/model/sim/` into `src/workers/sim.worker.ts`. Worker owns canonical mutable `SimState` and posts compact delta packets (`cellDelta` dirty ranges, changed burg/state rows, new events, chart point) at ≤ 30 Hz during fast-forward.
- **Expected gain:** Main-thread sim stall drops from hundreds of ms to **< 1 ms / frame**; UI remains responsive at 60 fps during 100-year runs.
- **Effort:** Medium (M0).
- **How measured:** Long-task count (`>50 ms` on `CrRendererMain`) during max-speed simulation + Chrome DevTools frame time.

### O2. Typed Arrays / Structure-of-Arrays (SoA) for Cells & Active Agents
- **Measured problem:** Per-entity JS object graphs for 5k–100k cells and thousands of agents trigger GC spikes and cache misses (already seen in FMG's `pack.cells` design rule).
- **Fix:** Store all per-cell sim layers (`soilFertility`, `forestCover`, `wildlife`, `oreReserve`, `stoneReserve`, `freshWater`, `disasterMask`, `plagueLoad`, `dominantPeople`, `devastation`, `ruinFlag`) as parallel TypedArrays (`Uint8Array` / `Uint16Array`). Store hot individual fields (`needs`, `personality`, `cellId`, `alive`, `loyalty`, `health`, `rank`) in fixed-capacity SoA buffers; keep rare text (names, notes, memories) in cold sparse maps.
- **Expected gain:** 4–8× lower memory footprint (~12–20 bytes/cell vs ~100+ bytes as objects), near-zero GC churn per tick, instant `Transferable` / base64 serialization.
- **Effort:** Low–Medium (M1–M2).
- **How measured:** `performance.memory.usedJSHeapSize` before/after 500-year headless run + GC pause time in Node `--prof` / Chrome trace.

### O3. Incremental Economy Adapter (Replacing Full Reruns)
- **Measured problem:** `Production.produce()` + `Taxes.collect()` measured **618.2 ms** per call (`934.3 ms` during initial generation — 27.8% of total map gen). Calling it every day = **6.27 hours** for 100 yrs; every month = **12.4 minutes**.
- **Fix:** Run FMG's full equilibrium solver **once** at simulation start (or on major shock/reset). On each monthly tick, run a lightweight stateful inventory/price delta update (carry-over stockpiles, rural harvest/depletion, spoilage, demand fill, tax transfer) that only re-solves markets flagged **dirty** (war blockade, destroyed burg, new mine/road, severe famine).
- **Expected gain:** **40–100× faster** economy ticks (~6–15 ms/month → ~7–18 s for 100 years vs 741 s).
- **Effort:** Medium (M3).
- **How measured:** Per-tick timing histogram in `npm run sim:balance` (100-year headless run).

### O4. Spatial Indexing, Cached CSR Route Graph & Hierarchical Pathfinding
- **Measured problem:** `TradeRoutes.search()` rebuilds its CSR `RouteGraph` and allocates a new `FlatQueue` + search buffers per call; `routes` generation takes `167.1 ms`. At runtime, armies/caravans/refugees/monsters running per-cell Dijkstra repeatedly would blow the tick budget.
- **Fix:**
  - Cache CSR `RouteGraph` + reusable `FlatQueue` and `Float64Array`/`Int32Array` scratch buffers; invalidate only when a road/bridge/port/blockade changes.
  - Reuse `Pack`'s cached quadtree (`src/utils/quadtree.ts`) for radius/nearest-entity queries.
  - Add a **2-level hierarchical graph**: macro-graph of **Markets / Major Burgs** for realm/caravan routing, micro-cell A* only within the local region.
  - LRU cache `(fromBurg, toBurg, mode)` route costs keyed by `routeGraphRevision`.
- **Expected gain:** **10–30× faster** repeated path queries; zero per-search typed-array allocation.
- **Effort:** Medium (M3–M4).
- **How measured:** Micro-benchmark of 1,000 route queries + allocation count via Chrome heap profiler.

### O5. Level of Detail (LOD) & Staggered Time-Slicing
- **Measured problem:** Giving full Utility AI + GOAP + memory + individual tracking to every peasant and minor hamlet wastes CPU on actors the player never sees.
- **Fix:**
  - **Tier 0 (Full AI):** Rulers, council ministers, heroes, wizards, rare beings (Dragons/Balrogs/Nazgûl), active armies/quest parties, capitals, and player-inspected entities.
  - **Tier 1 (Aggregate AI):** Non-capital burgs and minor realms run Utility AI quarterly with simplified GOAP (cached plans reused until invalidated).
  - **Tier 2 (Statistical):** Rural cell populations, commoners, wildlife, and forest regrowth update via vectorized SoA equations.
  - **Staggering:** Spread Tier 1/2 AI updates across ticks by `entityId % N` bucket so no single tick spikes.
- **Expected gain:** **5–15× lower** AI CPU cost with indistinguishable emergent macro-history.
- **Effort:** Low–Medium (M4).
- **How measured:** P95/P99 tick duration during 500-year headless run (target: P99 ≤ 2.5× median).

### O6. Rendering: Culling, Dirty Redraws & WebGL2 Relief (Respecting `docs/prd/canvas-layers.md`)
- **Measured problem:** Per `docs/prd/canvas-layers.md`, SVG relief icons (12k–20k nodes) stall zoom to **24 fps** (default) / **7 fps + 5 s lag** (Frostbite) on M1 Pro DPR 2; full-layer SVG rebuilds during simulation would tank framerate.
- **Fix:**
  - Follow `docs/prd/canvas-layers.md`: move **relief only** to a raw WebGL2 instanced canvas between SVG roots (no `foreignObject`, main-thread camera frame, clicks from data).
  - Keep labels, burgs, markers, routes, and rivers in culled SVG (already fast per PRD).
  - Add **dirty-cell Canvas 2D overlay** for live simulation heatmaps (plague, forest fire, war devastation, population shift, resources) — redraw only changed bounding rects or on-demand settle.
  - Throttle visual redraws separately from sim ticks (≤ 15–30 Hz at max speed; immediate on pause/step).
  - Enforce `Layers.erase()` teardown on map reload/close.
- **Expected gain:** Zoom/pan stays at **35–104 fps** (matching PRD measurements); live sim overlays add **< 2 ms / frame**.
- **Effort:** Medium (M8 / Enhancement #6).
- **How measured:** `npm run benchmark` (hardware GPU) reporting frame count, page work, and paint time against `v1.163.2`.

### O7. Memory Limits, Compact Saves & History Pruning
- **Measured problem:** Unbounded Chronicle events, full dead-individual records, and `save.ts` record 5 (cloned SVG DOM) inflate memory and save size over 500+ simulated years.
- **Fix:**
  - Ring-buffer AI decision inspector logs (last 16 decisions per notable actor).
  - Cap individual memories (last 16 significant events, lowest-salience evicted).
  - Archive/prune minor events older than configurable horizon (keep wars, battles, wonders, dynasty transitions, disasters, transcendences forever; summarize routine trade/skirmishes yearly).
  - Serialize sim TypedArrays as compact base64 (or `CompressionStream("gzip")` for `.map`/`.sim` exports).
  - Evaluate dropping `save.ts` record 5 (per `docs/prd/canvas-layers.md` recommendation) while keeping old `.map` loading intact.
- **Expected gain:** Bounded heap (**< 250 MB** at 500 yrs), saves **≤ 3 MB** uncompressed.
- **Effort:** Low (M0 / M8).
- **How measured:** Automated 500-year soak test asserting heap growth plateau and serialized byte size.

### O8. WASM & SharedArrayBuffer — Deferred Unless Profiling Justifies
- **Measured problem:** None yet for JS math — the measured bottleneck is *algorithmic* (618 ms full economy solver) and *DOM/SVG* (relief icons), not V8 integer/float throughput.
- **Fix:** **Do not adopt WASM or `SharedArrayBuffer` in M0–M7.** `SharedArrayBuffer` also requires COOP/COEP HTTP headers that break static hosting (GitHub Pages / Dropbox embeds) and adds cross-browser complexity. Re-evaluate only if a pure CPU hotspot (e.g., 100k-cell hydraulic erosion or massive contagion diffusion) exceeds budget *after* O1–O5.
- **Expected gain:** Avoids unnecessary build complexity and hosting constraints; preserves a clean migration seam since `SimState` is already SoA TypedArrays.
- **Effort:** None now (revisit post-M8 if profiling demands).
- **How measured:** CPU flamegraph after M5/M8 at 10k and 50k cells.

---

## 3. Benchmarking Workflow

- Keep `scripts/benchmark.mjs` as the regression gate for map generation, layer draws, zoom, and pan on hardware GPUs.
- Add **`scripts/sim-benchmark.mjs`** (pure Node, no browser needed) to measure headless 100-year and 500-year runs across 10k / 25k / 50k cells, logging: total ms, ms per subsystem (world, demographics, economy, AI, politics, disasters), P95/P99 tick ms, heap delta, and save size.
- Enable **`isolate: false`** evaluation in `vitest.config.ts` (Vitest reported ~73.6 s recoverable startup overhead across 235 workers) to keep milestone verification loops fast.
