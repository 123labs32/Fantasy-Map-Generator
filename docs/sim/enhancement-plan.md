# Living Fantasy World Simulator — Enhancement Plan

Improvements to Azgaar's Fantasy Map Generator and ideas beyond the initial brief, ranked by **Value / Effort** ratio.

---

## Ranking Matrix (Highest Value/Effort First)

| Rank | Enhancement | Value | Effort | Notes |
| --- | --- | --- | --- | --- |
| 1 | **Swappable World-Pack System (Data-driven Lore)** | High | Low | Bundle peoples, name bases, architecture palettes, goods, biomes, scenarios, and events as loadable JSON packs (Middle-earth, Generic High Fantasy, Dark Fantasy, Low-Magic Historical). Zero code changes to reskin the entire world. |
| 2 | **Causal Chain "Story Explorer" UI** | High | Low | Upgrade the Chronicle + Entity Inspector so every war, ruin, famine, migration, or betrayal links backward to its root cause (*"Famine in Westmarch → 2-year drought + forest fire → refugees migrated → border riot"*). |
| 3 | **Deterministic Replay & Forkable Timelines** | High | Low | Because simulation is seeded + command-logged, let users rewind to any snapshot year, fork history with a single god-tool tweak (*"What if the dragon woke 100 years earlier?"*), and compare outcomes side-by-side. |
| 4 | **Headless Balance Runner (`npm run sim:balance`)** | High | Low | Run 50–100 headless 500-year simulations in Node/Vitest workers and print race win-rates, empire count variance, population curves, extinction events, and invariant failures. Prevents degenerate balance before UI polish. |
| 5 | **Shared `World` Instance (Eliminating Remaining Globals)** | High | Medium | Gradually reduce ambient `pack`/`grid` global coupling in `model/` (aligning with FMG 2.0 `docs/architecture/architecture.md`) so multiple worlds or draft timelines can run simultaneously in workers and tests. |
| 6 | **Relief Layer WebGL2 Canvas (per `docs/prd/canvas-layers.md`)** | High | Medium | Relief is the single measured SVG bottleneck on 10k+ maps (24 → 104 fps on default style, 7 → 35–40 fps on Frostbite in FMG's own prototype). Implementing the PRD's instanced WebGL2 relief layer unlocks smooth panning/zooming during live simulation. |
| 7 | **Seasonal Visual Atmosphere on 2D & 3D Views** | Medium | Low | Existing `Climate.at(day)` already derives seasonal wind/current/temp/rain fields. Drive subtle biome tinting, winter snowline advance, monsoon rain bands, and dried summer rivers on both 2D layers and the existing Three.js 3D view. |
| 8 | **Dynamic Place-Name Drift (Linguistic Evolution)** | Medium | Low | Reuse `src/model/society/names/` (`sound-rules.ts`, `appropriation.ts`) so when Elves lose a stronghold to Dwarves or Men, its name gradually shifts phonologically while keeping historical etymology in its card. |
| 9 | **Plate Tectonics & Offline Hydraulic Erosion Generator** | High | High | Optional heightmap template mode simulating tectonic plates, convergent mountain belts, subduction trenches, rift valleys, and hydraulic/thermal erosion before `Climate.generate()`. Improves geological realism far beyond blob templates. |
| 10 | **Ruins & Archaeology Layer** | Medium | Medium | When settlements fall, keep stratified ruins on cells. Later cultures can excavate them for lost tech, artifacts, or waking sleeping threats (Balrog/plague/relic). |
| 11 | **3D View Live Simulation Overlay** | Medium | Medium | Project active realm borders, marching armies, fires/volcanoes, and smoke plumes onto the existing Three.js Mesh/Globe view without mutating world state. |
| 12 | **Trade Network Bottlenecks & Dynamic Roads/Bridges** | Medium | Medium | Let caravans wear dirt trails into roads, settlements build bridges across rivers and expand ports along navigable rivers (`docs/prd/navigable-river-routes.md`), and raiders/monsters dynamically reroute traffic. |
| 13 | **Optional Local LLM Chronicle & Dialogue Plugin** | Medium | Low | Reuse `src/services/assistant/provider/` (Ollama / user API key) as an opt-in storyteller that turns structured `pack.events` spans into annals, poems, or in-character ruler responses—never required for simulation. |
| 14 | **Multiplayer / Shared Chronicle Export** | Low | Medium | Export a self-contained HTML chronicle replay (map snapshots + events + family trees + charts) so users can share an entire simulated history with friends without hosting a backend. |
| 15 | **Parallel Chunked Worker Pool for 100k-Cell Maps** | Low | High | Only pursue if single-worker profiling shows 100k-cell maps miss interactive budgets after SoA + LOD + time-slicing. |

---

## Original Generator Improvements to Prioritize

1. **Test suite speed (`vitest.config.ts`)**: Baseline run printed `235 workers spawned · ~952ms startup each — at least ~73.64s faster with isolate: false`. Enabling `isolate: false` (or pooling cleanly where tests don't leak globals) makes iteration dramatically faster.
2. **Climate–Hydrology coupling**: Today `Rivers.generate()` runs once from static annual precipitation. Adding seasonal discharge variation (snowmelt floods in spring, dry-season low water) feeds directly into flood/drought disasters and navigable river logistics.
3. **Economy continuity**: FMG's economy is a brilliant frozen-day equilibrium solver (`Production`/`Trade`/`Taxes`). Exposing a stateful inventory adapter (carry-over stockpiles, price inertia, spoilage) lets us reuse the entire recipe/tariff/market math instead of rewriting it.
4. **Save format streamlining**: `save.ts` still writes record 5 (cloned SVG DOM) as a temporary safety measure (`docs/prd/canvas-layers.md` recommends dropping it once verified). Dropping record 5 cuts save size and eliminates main-thread DOM cloning on autosave.
5. **Memory-safe layer teardown**: Enforce `Layers.erase()` cleanup for every new simulation overlay so long sessions and map reloads never leak typed arrays or cached paths.

---

## Beyond the Brief: Ideas Worth Considering

- **Mythology & Prophecy Engine**: Rare high-lore events generate vague prophecies referencing real places/artifacts/monsters; the sim never scripts them, but the Chronicle tracks whether they come true by chance.
- **Demographic Cultural Hybridization**: Border regions and long-standing mixed burgs naturally produce blended cultures and dialects (extending `culture.origins`), e.g., Half-elves or frontier hillfolk.
- **Climate-Driven Migration Waves**: Extended cooling/drought pushes steppe, goblin, or human clans south across passes, creating authentic Bronze Age Collapse–style cascades.
- **Living Maps / Cartographer's Fog**: In Ruler or chronicle mode, let the map itself render in an antique "known world" style where unexplored coasts and distant realms show sketchy borders until scouts/caravans return.
- **Accessibility & Keyboard Speed Controls**: Space to pause/resume, `1–4` for speed, `.` to single-step, `[`/`]` to scrub timelapse, and clean high-contrast layers for colorblind users.
