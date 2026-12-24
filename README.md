# Living Fantasy World Simulator

A living-world simulation fork of [Azgaar's _Fantasy Map Generator_](https://github.com/Azgaar/Fantasy-Map-Generator) (`v1.163.2`, MIT License — full credit to Azgaar for the original map generator, renderer, economy, climate, battle simulator, and architecture).

This fork adds a **deterministic, local, Web Worker–driven living world simulator** on top of FMG's generated maps while keeping existing `.map` files loading unchanged.

---

## What Was Added in This Fork

- **Deterministic Simulation Engine & Web Worker** (`src/model/sim/`, `src/workers/`)
  - Fixed-step tick shell built on FMG's 365-day calendar (`YEAR_DAYS`) with daily, monthly, quarterly, and yearly cadences
  - Named-substream Alea PRNG (`SimRng`) with full state export/restore for reproducible history and exact snapshot parity
  - Dedicated Web Worker (`sim.worker.ts`) streaming throttled diffs and typed-array overlays off the main thread
- **World Resources & Disasters** (`src/model/sim/world-dynamics.ts`)
  - Structure-of-arrays (SoA) TypedArrays per cell: soil fertility, forest cover, wildlife, ore reserves, stone reserves, fresh water, devastation, plague load, disaster bitmask, ruin flags
  - Depletion, seasonal recovery, and localized disasters (drought, flood, wildfire, quake, volcano, famine, plague)
- **Swappable Peoples & Demographics** (`src/data/sim/peoples.ts`, `src/model/sim/demographics.ts`)
  - Data-driven Middle-earth-inspired roster (Men, Elves, Dwarves, Hobbits, Ents, Orcs, Uruk-hai, Goblins, Trolls, Wargs, Great Eagles, Half-elves, Drúedain, Skin-changers; plus Dragons, Balrogs, Nazgûl, and Wizards as rare individuals, never nations)
  - Swappable `NamePack` overrides with zero code changes; logistic growth, carrying capacities, and migration
- **Stateful Economy & Construction** (`src/data/sim/buildings.ts`, `src/model/sim/economy-sim.ts`)
  - Incremental monthly inventory/construction tick (replacing expensive full equilibrium reruns per tick)
  - Buildings (homes, farms, mines, roads, bridges, ports, walls, forts, temples, wonders) requiring site, tech, materials, tools, food, skilled labour, and time
  - Conservation bounds, decay/ruin under devastation, and reoccupation by new peoples
- **Utility AI, GOAP Planner & Decision Inspector** (`src/model/sim/ai/utility-goap.ts`)
  - Four-layer Utility AI + GOAP plans driven by needs, personality, people values, loyalty, grudges, limited knowledge, and bounded 16-entry memory
  - `"Why did they do that?"` inspector explaining the exact factors behind each realm's latest choice
- **Galimulator-Inspired Politics, Dynasties & Threats** (`src/model/sim/politics/`, `src/model/sim/entities/`)
  - Realm stances (`expanding`, `fortifying`, `degenerating`, `rioting`, `crusading`, `blood_purge`, `ashes`, `transcending`), overextension, rebellions, wars/peace, tech progress, and lost knowledge
  - Dynasties, traits, rank climbing (`citizen → clerk → captain → minister → ruler`), and a `no-dead-rulers` invariant
  - Self-replicating **Shadow-Spore blight** (Smatter equivalent), roaming monsters (including transcendence-disrupting `sloth_wraith`), espionage, quests & gifts, and powerful/useless artifacts & wonders
- **Orchestrator, Invariants, Serialization & Tectonics**
  - `SimWorld` (`src/model/sim/sim-world.ts`), unified invariant checks (`src/model/sim/sim-invariants.ts`), compact base64 TypedArray serializer (`src/model/sim/sim-serialize.ts`)
  - Optional deterministic Voronoi plate-tectonics & thermal erosion generator (`src/model/physical/tectonics.ts`)
  - Headless 100-year / 10k-cell throughput benchmark (`scripts/sim-benchmark.mjs`) — measured **76.4 ms** for 100 years (budget: 120 s)
- **UI, Live Overlays & Optional LLM Seam**
  - **Living World** button in the Tools tab (`src/app/chrome/tabs/tools-tab.ts`) and Omnibar command catalog (`src/app/map-commands.ts`)
  - Lazy `SimHud` dialog (`src/controllers/sim/sim-hud.ts`): Pause/Speed (`1×`–`100×`), Step (`+1m`/`+1y`/`+10y`), Modes (`observer`/`sandbox`/`ruler`), inline SVG history chart, God Tools, Top Realms + AI Inspector, searchable Chronicle, and `.sim.json` export/import
  - Read-only Canvas 2D live overlay (`src/renderers/draw-sim-overlay.ts`): `race`, `resources`, `war`, `plague`, `population`
  - Optional local LLM chronicle formatter seam (`src/services/sim/llm-chronicle.ts`) with deterministic fallback (no paid API required)
- **Planning Docs** (`docs/sim/`)
  - `audit.md`, `optimization-plan.md`, `implementation-plan.md`, `enhancement-plan.md`

---

## Quick Start

```sh
npm ci
npm run dev
```

Open the app, then click **Tools → Living World** (or search **Living World** in the Omnibar, or run `FMG.Controllers.SimHud.open()` in the console).

### Tests & Benchmarks

```sh
npm run build
npx vitest run src/model/sim src/model/physical/tectonics.test.ts
node scripts/sim-benchmark.mjs 100
```

---

## Original Project: Azgaar's Fantasy Map Generator

Link: [azgaar.github.io/Fantasy-Map-Generator](https://azgaar.github.io/Fantasy-Map-Generator) · [Wiki](https://github.com/Azgaar/Fantasy-Map-Generator/wiki) · [FMG dev board](https://github.com/users/Azgaar/projects/3) · [Discord](https://discordapp.com/invite/X7E84HU) · [Reddit](https://www.reddit.com/r/FantasyMapGenerator) · [Patreon](https://www.patreon.com/azgaar)

[![preview](https://github.com/Azgaar/Fantasy-Map-Generator/assets/26469650/9502eae9-92e0-4d0d-9f17-a2ba4a565c01)](https://github.com/Azgaar/Fantasy-Map-Generator/assets/26469650/11a42446-4bd5-4526-9cb1-3ef97c868992)

_Original inspiration:_

- Martin O'Leary's [_Generating fantasy maps_](https://mewo2.com/notes/terrain)
- Amit Patel's [_Polygonal Map Generation for Games_](http://www-cs-students.stanford.edu/~amitp/game-programming/polygon-map-generation)
- Scott Turner's [_Here Dragons Abound_](https://heredragonsabound.blogspot.com)

## Desktop app

Installers for Linux, Windows and macOS for upstream FMG are attached to each
[release](https://github.com/Azgaar/Fantasy-Map-Generator/releases). Nix users can build upstream with:

```sh
nix run github:Azgaar/Fantasy-Map-Generator
```

## License

MIT — see [LICENSE](LICENSE). Original copyright belongs to Azgaar; simulation additions are licensed under the same MIT License.
