import { DEFAULT_PEOPLES } from "@/data/sim/peoples";
import { pickDynastyName, pickFounderName, pickHeroName, pickMonsterName } from "@/data/sim/sim-names";
import { chooseGoal, DecisionInspector } from "./ai/utility-goap";
import { createDemographicsState, type DemographicsState, tickDemographics } from "./demographics";
import { emptyStock, type SettlementSim, tickSettlementMonthly } from "./economy-sim";
import {
  type ArtifactSim,
  type MonsterSim,
  type QuestSim,
  tickBlightMonthly,
  tickMonsters,
  tickQuests
} from "./entities/threats-relics";
import { type DynastySim, type IndividualSim, tickDynastiesYearly } from "./politics/dynasties-tech";
import { type RealmSim, type RealmStance, tickRealmsYearly } from "./politics/empires";
import { SimEngine } from "./sim-engine";
import { checkAllSimInvariants, type SimInvariantReport } from "./sim-invariants";
import { SimRng } from "./sim-rng";
import { type CompactWorldCells, deserializeWorldCells, serializeWorldCells } from "./sim-serialize";
import type { SimCommand, SimDiff, SimMode, SimSnapshot, SimSpeed } from "./sim-types";
import {
  applyDisaster,
  createWorldCellsSim,
  type DisasterKind,
  rollDisasters,
  tickWorldResources,
  type WorldCellsSim,
  type WorldGeoInput
} from "./world-dynamics";

export type SimOverlayMode = "none" | "race" | "resources" | "war" | "plague" | "population";

export interface SimChronicleEntry {
  day: number;
  year: number;
  kind: string;
  text: string;
}

export interface SimHistoryPoint {
  year: number;
  totalPop: number;
  livingRealms: number;
  atWarCount: number;
  activeBlightCells: number;
  avgTech: number;
}

export interface SimWorldSummary {
  day: number;
  year: number;
  dayOfYear: number;
  mode: SimMode;
  speed: SimSpeed;
  totalPop: number;
  livingRealms: number;
  totalRealms: number;
  atWarCount: number;
  activeBlightCells: number;
  avgTech: number;
  settlements: number;
  ruinedSettlements: number;
  artifacts: number;
  monsters: number;
  quests: number;
  recentEvents: SimChronicleEntry[];
  topRealms: {
    id: number;
    name: string;
    stance: RealmStance;
    cells: number;
    techLevel: number;
    stability: number;
    atWar: boolean;
    decision: string;
  }[];
  history: SimHistoryPoint[];
  overlayVersion: number;
}

export interface SimWorldSnapshot {
  version: 1;
  engine: SimSnapshot;
  cells: CompactWorldCells;
  cellPop: number[];
  totalByPeople: Record<number, number>;
  settlements: SettlementSim[];
  realms: RealmSim[];
  individuals: IndividualSim[];
  dynasties: DynastySim[];
  artifacts: ArtifactSim[];
  monsters: MonsterSim[];
  quests: QuestSim[];
  chronicle: SimChronicleEntry[];
  history: SimHistoryPoint[];
  nextId: number;
  quarter: number;
}

const MAX_CHRONICLE = 250;
const MAX_HISTORY = 300;

/** Complete pure simulation world (zero DOM/SVG) uniting M0–M7 */
export class SimWorld {
  readonly engine: SimEngine;
  readonly inspector = new DecisionInspector(16);
  cells: WorldCellsSim;
  demographics: DemographicsState;
  settlements: SettlementSim[] = [];
  realms: RealmSim[] = [];
  individuals: IndividualSim[] = [];
  dynasties: DynastySim[] = [];
  artifacts: ArtifactSim[] = [];
  monsters: MonsterSim[] = [];
  quests: QuestSim[] = [];
  chronicle: SimChronicleEntry[] = [];
  history: SimHistoryPoint[] = [];
  private nextIdRef = { value: 100 };
  private quarter = 0;
  private activeBlightCells = 0;
  private overlayVersion = 1;
  private blightScratch: Uint8Array;
  private demoScratch: Float32Array;

  constructor(
    readonly seed: string,
    readonly geo: WorldGeoInput,
    initialPop: ArrayLike<number>,
    initialRealms?: { id: number; name: string; cells: number; power?: number; peopleId?: number }[],
    initialSettlements?: {
      id: number;
      cellId: number;
      stateId: number;
      pop: number;
      hasPort?: boolean;
      hasRiver?: boolean;
    }[],
    startYear = 1000
  ) {
    this.blightScratch = new Uint8Array(geo.heights.length);
    this.demoScratch = new Float32Array(geo.heights.length);
    this.engine = new SimEngine(seed, startYear, {
      onDaily: (state, _rng, commands) => {
        if (commands.length) {
          for (let i = 0; i < commands.length; i++) this.applyCommand(commands[i]);
          this.overlayVersion++;
        }
        if (this.quests.length) {
          const questLogs = tickQuests(this.quests, this.realms, this.artifacts, this.cells, 1, this.nextIdRef);
          for (let i = 0; i < questLogs.length; i++) this.logEvent(state.day, "quest", questLogs[i]);
        }
      },
      onMonthly: (state, rng) => {
        for (let i = 0; i < this.settlements.length; i++) {
          const s = this.settlements[i];
          const res = tickSettlementMonthly(s, this.cells, this.geo, state.day);
          for (let j = 0; j < res.completed.length; j++) {
            this.logEvent(state.day, "build", `Settlement #${s.id} completed ${res.completed[j]}`);
          }
        }
        const prevBlight = this.activeBlightCells;
        this.activeBlightCells = tickBlightMonthly(this.cells, this.geo, rng, this.blightScratch);
        if (this.activeBlightCells !== prevBlight || this.activeBlightCells > 0) this.overlayVersion++;
      },
      onQuarterly: (state, rng) => {
        this.quarter = (this.quarter + 1) % 4;
        tickWorldResources(this.cells, this.geo, this.quarter);
        const disasters = rollDisasters(this.cells, this.geo, rng, 2);
        for (let i = 0; i < disasters.length; i++) {
          const d = disasters[i];
          this.logEvent(state.day, "disaster", `${d.kind} struck cell #${d.cell} (${d.affectedCells} cells)`);
        }
        if (this.monsters.length) tickMonsters(this.monsters, this.cells, this.geo, this.realms, rng);
        this.runRealmDecisions(state.day);
        this.overlayVersion++;
      },
      onYearly: (state, rng) => {
        tickDemographics(this.demographics, this.cells, this.geo, rng, this.demoScratch);
        const realmNotes = tickRealmsYearly(this.realms, state.day, rng);
        for (let i = 0; i < realmNotes.length; i++) this.logEvent(state.day, realmNotes[i].kind, realmNotes[i].detail);
        tickDynastiesYearly(this.individuals, this.dynasties, this.realms, state.day, rng, this.nextIdRef);
        this.recordHistoryPoint();
        this.overlayVersion++;
      }
    });

    this.cells = createWorldCellsSim(geo, this.makeTempRng("cells"));
    this.demographics = createDemographicsState(this.cells, geo, initialPop, this.makeTempRng("demo"));

    // Seed realms & rulers
    const realmList: { id: number; name: string; cells: number; power?: number; peopleId?: number }[] =
      initialRealms?.length
        ? initialRealms
        : Array.from({ length: 6 }, (_, i) => ({
            id: i + 1,
            name: `Realm ${i + 1}`,
            cells: Math.max(10, Math.floor(geo.heights.length / 10)),
            power: 45 + i * 5
          }));

    for (const r of realmList) {
      const peopleId = r.peopleId ?? ((r.id - 1) % 4) + 1;
      const indId = r.id;
      this.individuals.push({
        id: indId,
        name: pickFounderName(peopleId, r.id),
        peopleId,
        dynastyId: r.id,
        parentId: null,
        realmId: r.id,
        birthDay: -365 * 24,
        deathDay: 0,
        rank: "ruler",
        prestige: 50,
        traits: ["brave"]
      });
      this.dynasties.push({
        id: r.id,
        name: pickDynastyName(peopleId, r.id),
        founderId: indId,
        peopleId,
        prestige: 10
      });
      this.realms.push({
        id: r.id,
        name: r.name,
        peopleId,
        religionId: ((r.id - 1) % 3) + 1,
        stance: "expanding",
        stanceSinceDay: 0,
        cells: r.cells,
        power: r.power ?? 50,
        stability: 0.72,
        overextension: 0,
        warExhaustion: 0,
        techLevel: 1,
        techProgress: 0,
        lostKnowledge: [],
        rulerId: indId,
        dynastyId: r.id,
        wonderBuilt: false,
        alive: true,
        transcended: false,
        atWarWith: [],
        allies: [],
        grudges: {}
      });
    }

    // Seed settlements
    const sList = initialSettlements?.length
      ? initialSettlements
      : realmList.map((r, i) => ({
          id: i + 1,
          cellId: Math.min(
            geo.heights.length - 1,
            Math.max(0, Math.floor((i * geo.heights.length) / Math.max(1, realmList.length)))
          ),
          stateId: r.id,
          pop: 3,
          hasPort: false,
          hasRiver: (geo.rivers[0] ?? 0) > 0
        }));

    for (const s of sList) {
      this.settlements.push({
        id: s.id,
        cellId: s.cellId,
        stateId: s.stateId,
        peopleId: this.cells.dominantPeople[s.cellId] || 1,
        population: Math.max(0.5, s.pop),
        stockpile: { ...emptyStock(), food: 80, wood: 40, stone: 30, tools: 10, coin: 60 },
        buildings: [
          { type: "homes", level: 1, hp: 100, builtDay: 0, stylePeopleId: this.cells.dominantPeople[s.cellId] || 1 }
        ],
        queue: [],
        ruined: false,
        hasPort: Boolean(s.hasPort),
        hasRiver: Boolean(s.hasRiver),
        techLevel: 1
      });
    }

    this.nextIdRef.value = Math.max(100, this.individuals.length + this.settlements.length + 10);
    this.recordHistoryPoint();
  }

  step(days = 1): SimDiff {
    return this.engine.step(days);
  }

  enqueueCommand(type: string, payload?: Record<string, unknown>, targetDay?: number): SimCommand {
    return this.engine.enqueueCommand(type, payload, targetDay);
  }

  checkInvariants(): SimInvariantReport {
    return checkAllSimInvariants({
      cells: this.cells,
      demographics: this.demographics,
      settlements: this.settlements,
      realms: this.realms,
      individuals: this.individuals
    });
  }

  getSummary(): SimWorldSummary {
    const { year, dayOfYear } = this.engine.getDate();
    const state = this.engine.getState();
    const living = this.realms.filter(r => r.alive);
    const totalPop = Object.values(this.demographics.totalByPeople).reduce((a, b) => a + b, 0);
    const activeBlightCells = this.activeBlightCells;
    const avgTech = living.length ? living.reduce((s, r) => s + r.techLevel, 0) / living.length : 0;

    return {
      day: state.day,
      year,
      dayOfYear,
      mode: state.mode,
      speed: state.speed,
      totalPop: +totalPop.toFixed(1),
      livingRealms: living.length,
      totalRealms: this.realms.length,
      atWarCount: living.filter(r => r.atWarWith.length > 0).length,
      activeBlightCells,
      avgTech: +avgTech.toFixed(2),
      settlements: this.settlements.length,
      ruinedSettlements: this.settlements.filter(s => s.ruined).length,
      artifacts: this.artifacts.length,
      monsters: this.monsters.filter(m => m.alive).length,
      quests: this.quests.length,
      recentEvents: this.chronicle.slice(-20).reverse(),
      topRealms: [...living]
        .sort((a, b) => b.cells - a.cells)
        .slice(0, 8)
        .map(r => ({
          id: r.id,
          name: r.name,
          stance: r.stance,
          cells: r.cells,
          techLevel: r.techLevel,
          stability: +r.stability.toFixed(2),
          atWar: r.atWarWith.length > 0,
          decision: this.inspector.explainLatest(r.id)
        })),
      history: this.history,
      overlayVersion: this.overlayVersion
    };
  }

  snapshot(): SimWorldSnapshot {
    return {
      version: 1,
      engine: this.engine.snapshot(),
      cells: serializeWorldCells(this.cells),
      cellPop: Array.from(this.demographics.cellPop),
      totalByPeople: structuredClone(this.demographics.totalByPeople),
      settlements: structuredClone(this.settlements),
      realms: structuredClone(this.realms),
      individuals: structuredClone(this.individuals),
      dynasties: structuredClone(this.dynasties),
      artifacts: structuredClone(this.artifacts),
      monsters: structuredClone(this.monsters),
      quests: structuredClone(this.quests),
      chronicle: structuredClone(this.chronicle),
      history: structuredClone(this.history),
      nextId: this.nextIdRef.value,
      quarter: this.quarter
    };
  }

  restore(snap: SimWorldSnapshot): void {
    this.engine.restore(snap.engine);
    this.cells = deserializeWorldCells(snap.cells);
    this.demographics = {
      cellPop: Float32Array.from(snap.cellPop),
      totalByPeople: structuredClone(snap.totalByPeople)
    };
    this.settlements = structuredClone(snap.settlements);
    this.realms = structuredClone(snap.realms);
    this.individuals = structuredClone(snap.individuals);
    this.dynasties = structuredClone(snap.dynasties);
    this.artifacts = structuredClone(snap.artifacts);
    this.monsters = structuredClone(snap.monsters);
    this.quests = structuredClone(snap.quests);
    this.chronicle = structuredClone(snap.chronicle);
    this.history = structuredClone(snap.history);
    this.nextIdRef.value = snap.nextId;
    this.quarter = snap.quarter;
    this.overlayVersion++;
  }

  private applyCommand(cmd: SimCommand): void {
    const p = cmd.payload ?? {};
    const day = this.engine.getState().day;
    switch (cmd.type) {
      case "disaster": {
        const kind = (p.kind as DisasterKind) ?? "wildfire";
        const cell = typeof p.cell === "number" ? p.cell : Math.floor(this.cells.count / 2);
        const affected = applyDisaster(this.cells, this.geo, cell, kind, Number(p.severity ?? 0.8));
        this.logEvent(day, "god", `God tool: ${kind} at cell #${cell} (${affected} cells)`);
        break;
      }
      case "blight": {
        const cell = typeof p.cell === "number" ? p.cell : Math.floor(this.cells.count / 2);
        if (cell >= 0 && cell < this.cells.count) this.cells.plagueLoad[cell] = 85;
        this.logEvent(day, "god", `God tool: Shadow-Spore blight seeded at cell #${cell}`);
        break;
      }
      case "spawn_monster": {
        const id = this.nextIdRef.value++;
        const cell = typeof p.cell === "number" ? p.cell : Math.floor(this.cells.count / 2);
        const kind = (p.kind as MonsterSim["kind"]) ?? "dragon";
        const name = pickMonsterName(kind, id);
        this.monsters.push({ id, name, kind, cellId: cell, lairCellId: cell, hp: 100, alive: true });
        this.logEvent(day, "god", `${name} (${kind}) awakened at cell #${cell}`);
        break;
      }
      case "set_stance": {
        const realm = this.realms.find(r => r.id === Number(p.realmId));
        if (realm && typeof p.stance === "string") {
          realm.stance = p.stance as RealmStance;
          realm.stanceSinceDay = day;
          this.logEvent(day, "god", `${realm.name} forced into ${realm.stance}`);
        }
        break;
      }
      case "spawn_quest": {
        const id = this.nextIdRef.value++;
        const realmId = Number(p.realmId ?? this.realms.find(r => r.alive)?.id ?? 1);
        const gift = (p.gift as QuestSim["gift"]) ?? "artifact";
        const heroName = pickHeroName(id);
        this.quests.push({ id, realmId, heroName, daysLeft: 180, gift });
        this.logEvent(day, "quest", `${heroName} departed on a quest for realm #${realmId}`);
        break;
      }
    }
  }

  private runRealmDecisions(day: number): void {
    for (const r of this.realms) {
      if (!r.alive) continue;
      const people = DEFAULT_PEOPLES.find(p => p.id === r.peopleId) ?? DEFAULT_PEOPLES[0];
      const decision = chooseGoal({
        actorId: r.id,
        layer: "realm",
        day,
        needs: {
          food: Math.max(0.1, Math.min(1, r.stability + 0.1)),
          safety: Math.max(0.1, 1 - r.warExhaustion * 0.7 - (r.atWarWith.length > 0 ? 0.25 : 0)),
          wealth: Math.max(0.1, Math.min(1, 0.3 + r.techLevel * 0.08)),
          prestige: Math.max(0.1, Math.min(1, r.cells / 60)),
          lore: Math.max(0.1, r.techLevel / 10),
          kin: r.stability
        },
        personality: {
          ambition: r.overextension < 0.3 ? 0.5 : -0.1,
          empathy: 0.2,
          boldness: r.stance === "expanding" ? 0.6 : 0.1,
          greed: 0.3,
          piety: 0.2
        },
        values: people.values,
        loyalty: r.stability,
        grudgeAgainstRival: Math.min(1, Math.max(0, ...Object.values(r.grudges)) / 100),
        knownEnemyWeakness: 0.5,
        threatLevel: r.atWarWith.length > 0 ? 0.75 : 0.2,
        unrest: 1 - r.stability,
        atWar: r.atWarWith.length > 0,
        memories: []
      });
      this.inspector.record(decision);
    }
  }

  private logEvent(day: number, kind: string, text: string): void {
    const year = this.engine.getState().startYear + Math.floor(day / 365);
    this.chronicle.push({ day, year, kind, text });
    if (this.chronicle.length > MAX_CHRONICLE) this.chronicle.shift();
  }

  private recordHistoryPoint(): void {
    const { year } = this.engine.getDate();
    const living = this.realms.filter(r => r.alive);
    const totalPop = Object.values(this.demographics.totalByPeople).reduce((a, b) => a + b, 0);
    const activeBlightCells = this.activeBlightCells;
    const avgTech = living.length ? living.reduce((s, r) => s + r.techLevel, 0) / living.length : 0;
    this.history.push({
      year,
      totalPop: +totalPop.toFixed(1),
      livingRealms: living.length,
      atWarCount: living.filter(r => r.atWarWith.length > 0).length,
      activeBlightCells,
      avgTech: +avgTech.toFixed(2)
    });
    if (this.history.length > MAX_HISTORY) this.history.shift();
  }

  private makeTempRng(tag: string): SimRng {
    return new SimRng(`${this.seed}:${tag}`);
  }
}
