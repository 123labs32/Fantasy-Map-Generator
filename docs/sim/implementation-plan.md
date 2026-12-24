# Living Fantasy World Simulator — Implementation Plan

> **Ground rules honored:** Extend Azgaar's Fantasy Map Generator (`v1.163.2`, MIT license, Azgaar's credit retained). Never rewrite existing systems. Simulation and generators never touch DOM or SVG. Old `.map` files continue to load via `src/services/migrations/map-update.ts`. All race, place, and character names live in swappable data files. Galimulator mechanics are recreated solely from public descriptions and play behavior—no code, art, or text copied.

---

## 1. Module Layout (FMG Layering)

Follow FMG's role-based folder layout (no `core/` folder, downhill imports only):

| Folder | Role | Contents |
| --- | --- | --- |
| `src/data/sim/` | Static swappable data | `peoples/*.json\|ts` (traits, lifespans, needs, habitats, diet, skills, values, architecture styles, name-base refs), `names/` (swappable packs; Middle-earth & generic fantasy), `artifacts.ts`, `buildings.ts`, `disasters.ts`, `scenarios.ts`, `tech-tree.ts`, `stances.ts`, `quests.ts`, `plagues.ts`, `ai-goals.ts` |
| `src/model/sim/` | Pure simulation engine (zero DOM/SVG) | `sim-state.ts`, `sim-rng.ts`, `sim-engine.ts` (tick loop + diff emitter), `sim-invariants.ts`, `world-dynamics.ts` (resources, depletion, recovery, disasters, erosion hooks), `demographics.ts` (peoples, births/deaths/migration), `economy-sim.ts` (wraps & evolves FMG's `Production`/`Trade`/`Taxes` into stateful inventories), `construction.ts`, `ai/` (`utility.ts`, `goap.ts`, `knowledge.ts`, `memory.ts`, `inspector.ts`), `politics/` (`stances.ts`, `diplomacy-sim.ts`, `rebellion.ts`, `dynasties.ts`, `ranks.ts`, `spies.ts`, `religion-sim.ts`, `research.ts`, `transcendence.ts`), `military-sim.ts`, `entities/` (`individuals.ts`, `groups.ts`, `monsters.ts`, `artifacts.ts`, `plagues.ts`, `quests.ts`) |
| `src/workers/` | Web Worker boundary | `sim.worker.ts` (owns mutable sim state & fixed-timestep loop, streams compact binary/typed diffs to main thread), `sim-protocol.ts` (typed command/diff messages) |
| `src/services/io/` | Serialization | Compact delta/snapshot helpers for `.sim` / extended `.map` record (preserving exact sim state) |
| `src/services/migrations/` | Backward compatibility | One-time migration step in `map-update.ts` adding optional empty `sim` metadata when an older `.map` is loaded |
| `src/renderers/` | Read-only map layers | `draw-sim-overlay.ts`, `draw-peoples.ts`, `draw-war.ts`, `draw-resources.ts`, `draw-population-live.ts` (registered in `src/renderers/layers.ts`; Canvas/WebGL2 only where profiling justifies per `docs/prd/canvas-layers.md`) |
| `src/controllers/sim/` | Lazy UI dialogs & HUD | `sim-hud.ts` (speed, pause/step, date, mode: Observer / Sandbox / Ruler), `entity-inspector.ts` ("Why did they do that?" + story), `dynasty-tree.ts`, `chronicle-panel.ts` (extends existing `Chronicle`), `charts-panel.ts`, `god-tools.ts`, `rankings-panel.ts`, `scenarios-dialog.ts`, `timelapse.ts` |

**Optional LLM plugin seam:** `src/services/assistant/provider/` already supports user-supplied LLM keys. Chronicles and dialogue can register an optional formatter that reads compact structured events; simulation itself runs 100% locally with zero paid API dependency.

---

## 2. Data Model (Extending `pack`, Not Replacing It)

Existing `grid` and `pack` typed arrays remain the canonical spatial graph. Simulation attaches a serializable `SimState` (`pack.sim` or companion worker-mirrored store serialized in a new `.map` record slot):

### 2.1 Per-Cell Typed Arrays (SoA, length = `pack.cells.i.length`)
| Field | Type | Meaning |
| --- | --- | --- |
| `soilFertility` | `Uint8Array` | 0–100; depleted by intensive farming, recovers with fallow/floods |
| `forestCover` | `Uint8Array` | 0–100; depleted by logging/fire, regrows by biome/climate |
| `wildlife` | `Uint8Array` | 0–100; depleted by hunting/monsters, recovers |
| `oreReserve` | `Uint16Array` | remaining extractable ore/mithril/gems |
| `stoneReserve` | `Uint16Array` | remaining quarry stone |
| `freshWater` | `Uint8Array` | 0–100; linked to `pack.cells.fl` and seasonal rainfall/drought |
| `disasterMask` | `Uint16Array` | bitfield: drought, flood, wildfire, quake, volcano, famine, plague |
| `plagueLoad` | `Uint8Array` | 0–100 intensity of active contagion / Smatter-equivalent |
| `dominantPeople` | `Uint16Array` | id into `sim.peoples` |
| `devastation` | `Uint8Array` | 0–100 war/monster/disaster scarring; decays over time |
| `ruinFlag` | `Uint8Array` | bitfield for ruins, ancient sites, active siege |

### 2.2 Peoples (`src/data/sim/peoples/`, Swappable)
Each people definition is pure data (no code, no hardcoded alignment):

- **Core fields:** `id`, `nameKey`, `nameBaseId` (reuses `src/data/name-bases/`: `sindarin`, `quenya`, `dwarven`, `halfling`, `orc`, `goblin`, `giant`, `dovahzul`, `human-generic`, etc.), `category` (`nation` | `kin` | `rare_individual`), `lifespanYears`, `maturityYears`, `fertilityRate`, `mortalityCurve`, `foodNeed`, `waterNeed`, `diet` (`omnivore` | `herbivore` | `carnivore` | `miner_trade` | `magical`), `preferredBiomes`, `elevationRange`, `climateTolerance`, `skills`, `values` (weights for Utility AI: honor, wealth, kin, lore, dominion, craft, nature, survival), `architectureStyle` (delved, living-wood, stone-keep, hill-hole, camp, eyrie, cavern), `techAffinity`, `diplomacyBias`.
- **Roster:**
  - **Nation-forming:** Men, Elves (multiple kindreds via culture presets), Dwarves, Hobbits, Orcs, Uruk-hai, Goblins, Drúedain, Half-elves (mixed communities/individuals).
  - **Kin / roaming / small-polity:** Ents, Trolls, Wargs, Skin-changers, Great Eagles.
  - **Rare individuals (never nations):** Dragons, Balrogs, Nazgûl, Wizards.
  - **Data-swappable extras:** Dunlendings/Hillmen, Barrow-wights, Mûmakil/Fell-beasts (as special units/creatures).
- **No scripted morality:** Race and culture only bias starting utility weights and habitat preferences; famine, betrayal, prosperity, or leadership can push any people toward peace, conquest, alliance, or seclusion.

### 2.3 Hierarchical Entity & AI Layers (SoA + Cold Records)
1. **Individuals (hot SoA for active/notable agents; cold JSON for history):**
   - `id`, `name`, `peopleId`, `dynastyId`, `cultureId`, `stateId`, `burgId`, `cellId`, `birthDay`, `deathDay` (0 = alive), `rank` (`citizen` → `clerk` → `captain` → `minister` → `ruler` | `hero` | `wizard` | `spy` | `monster`), `traits` (bitfield), `needs` (`Float32Array`: food, safety, wealth, prestige, lore, kin, rest), `personality` (5-axis `Int8Array`: ambition, empathy, boldness, greed, piety), `loyalty`, `health`, `alive`.
   - **Cold/sparse maps:** `memories` (capped ring buffer per notable individual, e.g., 16 significant events with decay), `relationships` (grudge/trust/kinship/marriage edges, sparse bounded map), `knowledge` (per-realm / per-individual fog-of-war cell & entity belief stamps — they act on what they *know*, not omniscient state).
2. **Households & Groups:** Warbands, caravans, fellowships/quest parties, spy rings, refugee bands, monster packs. Each has `leaderId`, `members` count, `cellId`, `targetCellId`, `inventory`, `goal`, `plan`.
3. **Settlements (extends `pack.burgs`):**
   - Adds `buildings` (`Map<BuildingType, { level, hp, builtDay }>` or compact typed array per burg: homes, farms, mines, roads, bridges, ports, walls, forts, temples, wonders), `stockpile` (food, wood, stone, ore, tools, goods), `constructionQueue` (requires site, materials, transport, skilled labour, food for workers, tools, time), `garrison`, `unrest`, `peopleMix` (sparse shares).
   - Organic growth, decay, fire, siege damage, ruin state, and reoccupation by different peoples (switching architectural style gradually).
4. **Realms (extends `pack.states`):**
   - Adds `stance` (`expanding`, `fortifying`, `degenerating`, `rioting`, `crusading`, `blood_purge`, `ashes`, `transcending`), `stanceSince`, `rulerId`, `dynastyId`, `councilIds`, `overextension`, `legitimacy`, `techLevel` + `techProgress` + `lostKnowledge[]`, `ideologyId`, `treasury` (reuses `state.economy.treasury`), `warExhaustion`, `spyNetwork`, `artifacts[]`, `knowledgeMap`.

### 2.4 Determinism & RNG
- Single `SimRng` (`src/model/sim/sim-rng.ts`) backed by Alea (already a dependency in `package.json`), partitioned into named substreams (`"weather"`, `"demographics"`, `"ai"`, `"politics"`, `"disasters"`, `"monsters"`, `"names"`) derived from `(mapSeed, substreamId, tick)`.
- Player actions enter as timestamped, sorted `SimCommand` entries in an action log. Replaying `(mapSeed, initialSnapshot, commandLog)` produces bit-identical history.
- Wall-clock time (`Date.now()`, `performance.now()`) and unordered `Set`/`Map` iteration are forbidden in sim logic.

---

## 3. Galimulator Mechanic-by-Mechanic Mapping

Recreated strictly from public descriptions and observed play behavior (wiki/store descriptions):

| Galimulator Mechanic | Fantasy Living-World Equivalent | Module |
| --- | --- | --- |
| **Stars & lanes** | `pack.cells` / `pack.burgs` connected by `pack.routes` (roads, rivers, sea lanes) | Reuses FMG graph & `TradeRoutes` |
| **Empire rise, overextension, degeneration, riots, fracture** | Realms accumulate `overextension` from cell count, remoteness (`Corruption.getTendency`), diversity, and debt; low `Stability` triggers `degenerating` → `rioting` → province secession / civil war | `politics/stances.ts`, `politics/rebellion.ts` |
| **Empire States / Stances** | `Expanding` (conquest focus), `Fortifying` (3× research & defense), `Degenerating` (loses tech, decays wonders, ignores losses), `Rioting` (frequent breakaway factions), `Crusading` (holy war on rival faiths, pauses research), `Blood Purge` (kin-based fanaticism, immune to degeneration while rivals exist), `All Will Be Ashes` (scorched-earth doom faction), `Transcending` (ascension) | `politics/stances.ts` |
| **Diplomacy & alliances** | Extends `state.diplomacy` & `pack.events` with trust/grudge scores, shared dynasty bonuses, alliances, vassalage, truces, trade embargoes, coalitions against runaway powers | `politics/diplomacy-sim.ts` |
| **Religions & ideologies** | Extends `pack.religions` with dynamic conversion waves, heresies, holy sites, crusades, and secular ideologies | `politics/religion-sim.ts` |
| **Research & lost knowledge** | Tech levels (0–10) unlock buildings, units, and sailing; `Degenerating` realms, burned libraries, and fallen capitals lose knowledge that can be rediscovered via ruins or quests | `politics/research.ts` |
| **Dynasties & rank climbing** | Notable lineages; individuals gain prestige/traits (`Frugal`, `Architect`, `Mutineer`, `Chosen`, `Scholar`, etc.) and climb `clerk → captain → minister → ruler` | `politics/dynasties.ts`, `politics/ranks.ts` |
| **Spies** | Espionage networks: steal tech, lower legitimacy, assassinate rivals, incite province riots, sabotage forts, counter-espionage | `politics/spies.ts` |
| **Quests & Gifts** | Heroes/parties/ships depart on procedural quests and return with Gifts (boon, artifact, lost lore, alliance, OR curse/dragon wake/plague seed) | `entities/quests.ts` |
| **Artifacts (powerful & useless)** | Wonders/sites built at settlements (one flagship wonder per realm lifetime, capturable, destructible when degenerating): Citadel Keep, Great Library, Vault of Coin, Holy Sanctuary, Beacon Tower, Royal Tomb, Forge of Masters — plus portable relics (Rings, Swords, Palantíri, and comedic useless trinkets) | `entities/artifacts.ts` |
| **Monsters / Space Oddities** | Roaming Dragons, Balrogs, Barrow-lords, Sea-serpents, Siege-worms, Sloth-wraiths (disrupt transcendence); rare individuals with lairs and territory | `entities/monsters.ts` |
| **Smatter (self-replicating plague/threat)** | **Blight / Shadow-Spore**: self-replicating contagion/corruption that spreads along trade routes & borders, spawns spawned-thrall swarms, mutates, and can be contained by quarantine, purges, or healing lore | `entities/plagues.ts` |
| **Fleets & special units** | Extends `pack.states[].military` (`Regiment`): navies, siege trains, eagle riders, wargs, trolls, royal guard, flagship/hero retinue, merchant convoys | `military-sim.ts` |
| **Transcendence** | At high tech/lore + wonder, a realm may enter `Transcending` (e.g., sailing West / ascending to a higher realm) leaving ruins & legend behind unless interrupted | `politics/transcendence.ts` |
| **Observer / Sandbox / Ruler modes** | **Observer** (hands-off aquarium), **Sandbox** (god tools: spawn disasters/monsters/artifacts, force stance, split/merge realms, edit climate/resources), **Ruler** (play one realm: rally armies, set stance, dispatch spies, guide construction, decree diplomacy) | `controllers/sim/sim-hud.ts`, `god-tools.ts` |
| **Speed, step, timelapse, rankings, scenarios** | Pause / Step / 1× / 5× / 20× / Max speed, timeline scrubber snapshots, searchable Chronicle (`pack.events`), dynasty tree, realm rankings & history charts, preset scenarios | `controllers/sim/` |

---

## 4. AI Architecture (Local, Deterministic, Inspectable)

Four-layer hierarchy: **Individuals → Households/Groups → Settlements → Realms**.

- **Utility AI** scores candidate goals using normalized response curves over:
  - Current **needs** (hunger, safety, wealth, prestige, lore, kin)
  - **Personality & people values** (biases, never hard locks)
  - **Limited knowledge** (stale/missing intel produces surprise attacks, bad expeditions, missed famines)
  - **Memory & grudges** (recent betrayal or war loss raises retaliation score; shared defense raises alliance score)
- **GOAP planner** (lightweight, fixed-depth ≤ 4, preallocated action pool) turns the winning goal into an ordered action chain. Example: *Goal: Defend Pass* → check supplies → recruit/move regiment → build/repair fort → march to chokepoint.
- **"Why did they do that?" Inspector:** Every decision records a compact `{ actorId, tick, chosenGoal, score, topFactors: [label, weight][], planSteps[], knowledgeSnapshot }` into a bounded ring buffer (last N decisions per notable actor). Clicking any individual, burg, or realm displays the exact factors in plain English.
- **Zero paid AI:** All decision-making, naming, and event phrasing run locally via templates + swappable corpora.

---

## 5. Fixed-Step Tick Order

Calendar builds on `src/model/story/dates.ts` (`YEAR_DAYS = 365`). One simulated **year** advances through tiered cadences to hit the performance budget:

| Cadence | Calls per Year | Responsibilities |
| --- | --- | --- |
| **Daily (or fast-mode chunked)** | 365 (batched) | Active armies & battle resolution, moving parties/quests, monster movement, plague spread on hot cells, player commands |
| **Monthly** | 12 | Construction progress (materials, labour, food, tools), trade & stateful market updates (wrapping `Production`/`Trade`/`Taxes`), seasonal weather delta (calling `Climate.getDay`), food consumption & famine checks |
| **Quarterly (Seasonal)** | 4 | Resource depletion/recovery (soils, forests, wildlife, fresh water), disasters (drought, flood, wildfire, quake, volcano), AI Utility/GOAP replanning for settlements & realms (staggered round-robin) |
| **Yearly** | 1 | Demographics (births, aging, deaths, migration), dynasty succession & rank promotion, realm stances & overextension, diplomacy & wars, religion/ideology diffusion, tech research & lost knowledge, Chronicle compaction & history chart snapshot |

Every step is strictly ordered so outputs are deterministic and invariants hold at tick boundaries.

---

## 6. Save & Migration Strategy

1. **Old `.map` files:** Loaded unchanged through `src/services/migrations/map-update.ts` (`v1_164_0` step initializes optional `sim` record as `undefined` / dormant). No guard code scattered outside `migrations/`.
2. **Sim-enabled saves:** Store a new append-only record slot in the `.map` file format (compact base64-encoded typed arrays + sparse JSON for entities/dynasties/events/RNG state/command log). Same seed + save/load preserves the exact simulation state bit-for-bit.
3. **History pruning:** Keep full event records for recent years and wars/battles/wonders/dynasties; collapse routine minor trades/skirmishes into periodic summaries. Bound memory with configurable caps.

---

## 7. Small Playable Milestones

Each milestone ends playable in the app, with unit tests, invariant checks, lint clean (`biome check`), and benchmark check.

| # | Milestone | Playable Deliverable | Tests & "Done When" Check |
| --- | --- | --- | --- |
| **M0** | **Worker & Tick Shell** | Sim Web Worker, `SimRng`, pause/step/speed HUD, date advances, zero-diff protocol | Deterministic replay test (same seed = same state after 100 yrs); UI stays responsive at 60 fps while ticking |
| **M1** | **World Resources & Disasters** | Typed-array soils, forests, wildlife, ore, stone, water; seasonal climate hook; droughts/floods/fires/quakes/volcanoes; Resource map layer | Invariants: no negative resources, recovery bounds hold; 100-yr headless run shows realistic cycles without wiping all life |
| **M2** | **Peoples & Swappable Data** | `src/data/sim/peoples/` for all Middle-earth peoples (incl. rare individuals), swappable name packs, demographics & migration, Race map layer | Data schema validation; swap test (rename pack swaps all display names with zero code change); no population explosion/extinction |
| **M3** | **Stateful Economy & Construction** | Inventory-backed settlements extending FMG's `Production`/`Trade`/`Taxes`; construction requiring site/materials/transport/labour/food/tools/time; buildings decay/burn/ruin/reoccupy | Invariant: no resources from nothing (conservation check); towns grow organically with distinct people styles |
| **M4** | **Utility AI, GOAP & Inspector** | Individuals/groups/settlements/realms choose goals via Utility AI + GOAP with limited knowledge, memory & grudges; click-to-inspect "Why did they do that?" | Unit tests per utility curve & GOAP plan; inspector explains last decision with exact factor breakdown |
| **M5** | **Empires, Stances & Diplomacy** | Full Galimulator empire lifecycle (`Expanding`, `Fortifying`, `Degenerating`, `Rioting`, `Crusading`, `Blood Purge`, `Ashes`), overextension, rebellions, civil wars, diplomacy | 500-yr headless balance run: empires rise and fall, no single race wins >70% of seeds, no frozen worlds |
| **M6** | **Dynasties, Ranks, Religion & Tech** | Family trees, rank climbing (`clerk → ruler`), traits, religion/ideology spread, tech tree & lost knowledge | Invariant: no dead rulers, valid parent-child DAG; Dynasty tree dialog renders cleanly |
| **M7** | **Spies, Quests, Artifacts, Monsters & Blight** | Espionage, quests & gifts, powerful/useless artifacts & wonders, roaming Dragons/Balrogs/etc., self-replicating Shadow-Spore plague, fleets & transcendence | Deterministic tests for plague spread/containment, wonder capture/loss, quest resolution, transcendence interruption |
| **M8** | **UI Polish, Modes & Timelapse** | Observer / Sandbox / Ruler modes, God Tools, searchable Chronicle, rankings, time-series charts, timelapse playback, preset scenarios, optional LLM chronicle hook | Save/load exact round-trip test; full invariant suite; `npm run build` + `vitest` + `biome` + benchmark green |
| **M9** | **Tectonics & Hydraulic Erosion Enhancement** | Optional plate-tectonic mountain chains & offline hydraulic erosion generator mode (see `enhancement-plan.md`) | Generates realistic mountain chains, drainage basins, and rain shadows deterministically |
