import { BUILDING_DEFS, type BuildingType, type ResourceStock } from "@/data/sim/buildings";
import { PEOPLE_BY_ID } from "@/data/sim/peoples";
import { harvestCellResources, type WorldCellsSim, type WorldGeoInput } from "./world-dynamics";

export interface BuildingInstance {
  type: BuildingType;
  level: number;
  hp: number; // 0..100
  builtDay: number;
  stylePeopleId: number;
}

export interface ConstructionProject {
  type: BuildingType;
  progressDays: number;
  requiredDays: number;
  materialsCommitted: boolean;
}

export interface SettlementSim {
  id: number;
  cellId: number;
  stateId: number;
  peopleId: number;
  population: number;
  stockpile: ResourceStock;
  buildings: BuildingInstance[];
  queue: ConstructionProject[];
  ruined: boolean;
  hasPort: boolean;
  hasRiver: boolean;
  techLevel: number;
}

export function emptyStock(): ResourceStock {
  return { food: 0, wood: 0, stone: 0, ore: 0, tools: 0, coin: 0 };
}

/** Check whether a settlement meets terrain, tech, and material requirements (no resources from nothing) */
export function canStartConstruction(
  settlement: SettlementSim,
  type: BuildingType,
  cells: WorldCellsSim,
  geo: WorldGeoInput
): { ok: boolean; reason?: string } {
  const def = BUILDING_DEFS[type];
  if (settlement.techLevel < def.minTechLevel) return { ok: false, reason: "insufficient tech" };
  if (def.requiresCoast && !settlement.hasPort) return { ok: false, reason: "no coast or port access" };
  if (def.requiresRiver && !settlement.hasRiver) return { ok: false, reason: "no river at site" };
  if (def.requiresOre && cells.oreReserve[settlement.cellId] <= 0 && settlement.stockpile.ore <= 0) {
    return { ok: false, reason: "no ore deposit" };
  }
  if (geo.heights[settlement.cellId] < 20) return { ok: false, reason: "water cell" };
  if (def.skilledRequired && settlement.population < 0.8) return { ok: false, reason: "lacks skilled labour" };

  for (const [k, need] of Object.entries(def.cost) as [keyof ResourceStock, number][]) {
    if ((settlement.stockpile[k] ?? 0) < need) return { ok: false, reason: `needs ${need} ${k}` };
  }
  return { ok: true };
}

/** Consume materials upfront and enqueue a construction project */
export function startConstruction(
  settlement: SettlementSim,
  type: BuildingType,
  cells: WorldCellsSim,
  geo: WorldGeoInput
): boolean {
  const check = canStartConstruction(settlement, type, cells, geo);
  if (!check.ok) return false;
  const def = BUILDING_DEFS[type];
  for (const [k, need] of Object.entries(def.cost) as [keyof ResourceStock, number][]) {
    settlement.stockpile[k] = Math.max(0, settlement.stockpile[k] - need);
  }
  settlement.queue.push({
    type,
    progressDays: 0,
    requiredDays: def.labourDays,
    materialsCommitted: true
  });
  return true;
}

/** Incremental monthly economy + construction tick (replaces expensive 618ms full equilibrium rerun) */
export function tickSettlementMonthly(
  settlement: SettlementSim,
  cells: WorldCellsSim,
  geo: WorldGeoInput,
  currentDay: number
): { famine: boolean; completed: BuildingType[] } {
  const completed: BuildingType[] = [];
  if (settlement.ruined) return { famine: false, completed };

  const c = settlement.cellId;
  const people = PEOPLE_BY_ID.get(settlement.peopleId);
  const pop = settlement.population;

  // 1. Harvest strictly bounded by real cell reserves (conservation invariant)
  const farmLevel = settlement.buildings.find(b => b.type === "farms")?.level ?? 0;
  const mineLevel = settlement.buildings.find(b => b.type === "mines")?.level ?? 0;
  const farmOutput =
    Math.min(cells.soilFertility[c], 4 + farmLevel * 5) * (people?.skills.farming ?? 1) * Math.max(0.4, pop * 0.4);
  const harvested = harvestCellResources(cells, c, {
    forest: Math.min(4, Math.ceil(pop * 0.5)),
    stone: 2 + mineLevel * 2,
    ore: mineLevel > 0 ? 1 + mineLevel : 0
  });

  settlement.stockpile.food += Math.round(farmOutput * (0.5 + cells.freshWater[c] / 120));
  settlement.stockpile.wood += harvested.forest * (people?.skills.forestry ?? 1);
  settlement.stockpile.stone += harvested.stone;
  settlement.stockpile.ore += harvested.ore * (people?.skills.mining ?? 1);

  // Craft tools from ore + wood (strictly consumes inputs)
  if (settlement.stockpile.ore >= 2 && settlement.stockpile.wood >= 1) {
    const batches = Math.min(5, Math.floor(settlement.stockpile.ore / 2), Math.floor(settlement.stockpile.wood));
    settlement.stockpile.ore -= batches * 2;
    settlement.stockpile.wood -= batches;
    settlement.stockpile.tools += Math.round(batches * (people?.skills.craft ?? 1));
  }

  // 2. Consume food (spoilage capped)
  const foodNeed = Math.round(pop * (people?.foodNeed ?? 1) * 4);
  let famine = false;
  if (settlement.stockpile.food >= foodNeed) {
    settlement.stockpile.food -= foodNeed;
  } else {
    settlement.stockpile.food = 0;
    famine = true;
  }

  // 3. Advance construction queue when workers can be fed
  if (!famine && settlement.queue.length > 0) {
    const project = settlement.queue[0];
    const workDays = Math.max(10, Math.round(30 * Math.min(2.5, Math.max(0.5, pop / 2))));
    project.progressDays += workDays;
    if (project.progressDays >= project.requiredDays) {
      settlement.queue.shift();
      const existing = settlement.buildings.find(b => b.type === project.type);
      if (existing) {
        existing.level++;
        existing.hp = 100;
      } else {
        settlement.buildings.push({
          type: project.type,
          level: 1,
          hp: 100,
          builtDay: currentDay,
          stylePeopleId: settlement.peopleId
        });
      }
      completed.push(project.type);
    }
  }

  // 4. Decay & devastation damage -> ruin when all buildings collapse
  const dev = cells.devastation[c];
  for (let i = settlement.buildings.length - 1; i >= 0; i--) {
    const b = settlement.buildings[i];
    if (dev > 25) b.hp = Math.max(0, b.hp - Math.round(dev / 12));
    else if (b.hp < 100 && !famine && settlement.stockpile.wood >= 1) {
      settlement.stockpile.wood -= 1;
      b.hp = Math.min(100, b.hp + 5);
    }
    if (b.hp === 0) settlement.buildings.splice(i, 1);
  }
  if (dev > 85 && settlement.buildings.length === 0) settlement.ruined = true;

  // Clamp stockpiles to avoid runaway overflow
  const cap = 50000;
  for (const k of Object.keys(settlement.stockpile) as (keyof ResourceStock)[]) {
    settlement.stockpile[k] = Math.max(0, Math.min(cap, Math.round(settlement.stockpile[k])));
  }
  void geo;

  return { famine, completed };
}

/** Reoccupy a ruined settlement by a new people */
export function reoccupySettlement(
  settlement: SettlementSim,
  newPeopleId: number,
  newStateId: number,
  pop: number
): void {
  settlement.ruined = false;
  settlement.peopleId = newPeopleId;
  settlement.stateId = newStateId;
  settlement.population = Math.max(0.5, pop);
  settlement.buildings.push({
    type: "homes",
    level: 1,
    hp: 60,
    builtDay: 0,
    stylePeopleId: newPeopleId
  });
}

export function checkSettlementInvariants(settlements: readonly SettlementSim[]): string[] {
  const errors: string[] = [];
  for (const s of settlements) {
    for (const [k, v] of Object.entries(s.stockpile)) {
      if (!Number.isFinite(v) || v < 0) errors.push(`settlement[${s.id}].stockpile.${k}=${v}`);
    }
    for (const b of s.buildings) {
      if (b.hp < 0 || b.hp > 100) errors.push(`settlement[${s.id}].building.${b.type}.hp=${b.hp}`);
    }
  }
  return errors;
}
