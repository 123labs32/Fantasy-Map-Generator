import { DEFAULT_PEOPLES, PEOPLE_BY_ID, type PeopleDef } from "@/data/sim/peoples";
import type { SimRng } from "./sim-rng";
import type { WorldCellsSim, WorldGeoInput } from "./world-dynamics";

export interface DemographicsState {
  cellPop: Float32Array; // population points per cell (1 = 1000 people)
  totalByPeople: Record<number, number>;
}

const LAND_HEIGHT = 20;
const MAX_CELL_POP = 120; // hard carrying-capacity ceiling to prevent explosions

/** Score how habitable a cell is for a given people (0.05..1.5) */
export function habitatSuitability(
  people: PeopleDef,
  h: number,
  temp: number,
  prec: number,
  soil: number,
  water: number
): number {
  if (h < LAND_HEIGHT) return 0;
  const [minH, maxH] = people.elevationRange;
  const [minT, maxT] = people.preferredTemp;
  const [minM, maxM] = people.preferredMoisture;

  const hPenalty = h < minH ? (minH - h) / 40 : h > maxH ? (h - maxH) / 40 : 0;
  const tPenalty = temp < minT ? (minT - temp) / 25 : temp > maxT ? (temp - maxT) / 25 : 0;
  const mPenalty = prec < minM ? (minM - prec) / 15 : prec > maxM ? (prec - maxM) / 15 : 0;

  const resourceScore = people.diet === "miner_trade" ? 0.6 : (soil / 100) * 0.55 + (water / 100) * 0.45;
  const raw = Math.max(0.05, 1.15 - hPenalty - tPenalty - mPenalty) * (0.45 + resourceScore);
  return Math.min(1.5, raw);
}

/** Seed initial demographics on land cells using only nation/kin peoples (never rare individuals) */
export function createDemographicsState(
  cells: WorldCellsSim,
  geo: WorldGeoInput,
  initialPop: ArrayLike<number>,
  rng: SimRng,
  peoples: readonly PeopleDef[] = DEFAULT_PEOPLES
): DemographicsState {
  const candidates = peoples.filter(p => p.category !== "rare_individual");
  const cellPop = new Float32Array(cells.count);
  const totalByPeople: Record<number, number> = {};

  for (let i = 0; i < cells.count; i++) {
    if (geo.heights[i] < LAND_HEIGHT) continue;
    let bestId = candidates[0]?.id ?? 1;
    let bestScore = -1;

    for (const p of candidates) {
      const s =
        habitatSuitability(
          p,
          geo.heights[i],
          geo.temps[i] ?? 10,
          geo.precs[i] ?? 8,
          cells.soilFertility[i],
          cells.freshWater[i]
        ) *
        (0.75 + rng.next("demographics") * 0.5);
      if (s > bestScore) {
        bestScore = s;
        bestId = p.id;
      }
    }

    cells.dominantPeople[i] = bestId;
    const base = Math.max(0, Math.min(MAX_CELL_POP, initialPop[i] ?? 0));
    cellPop[i] = base;
    totalByPeople[bestId] = (totalByPeople[bestId] ?? 0) + base;
  }

  return { cellPop, totalByPeople };
}

/** Yearly demographic update: logistic births/deaths bounded by carrying capacity + migration toward better neighbors */
export function tickDemographics(
  demo: DemographicsState,
  cells: WorldCellsSim,
  geo: WorldGeoInput,
  rng: SimRng,
  scratch?: Float32Array
): void {
  const nextPop = scratch && scratch.length === demo.cellPop.length ? scratch : new Float32Array(demo.cellPop.length);
  nextPop.set(demo.cellPop);
  const totals: Record<number, number> = {};

  for (let i = 0; i < cells.count; i++) {
    if (geo.heights[i] < LAND_HEIGHT) continue;
    const pop = demo.cellPop[i];
    if (pop <= 0.001) continue;

    const pId = cells.dominantPeople[i] || 1;
    const people = PEOPLE_BY_ID.get(pId) ?? DEFAULT_PEOPLES[0];
    const hab = habitatSuitability(
      people,
      geo.heights[i],
      geo.temps[i] ?? 10,
      geo.precs[i] ?? 8,
      cells.soilFertility[i],
      cells.freshWater[i]
    );
    const devastationPenalty = 1 - (cells.devastation[i] / 100) * 0.7;
    const plaguePenalty = (cells.plagueLoad[i] / 100) * 0.12;
    const carryingCap = Math.max(0.5, Math.min(MAX_CELL_POP, hab * 38 * devastationPenalty));

    // Logistic growth with famine/plague pressure
    const netRate = people.fertilityRate * (1 - pop / carryingCap) - people.baseMortality * 0.45 - plaguePenalty;
    const jitter = (rng.next("demographics") - 0.5) * 0.006;
    let updated = Math.max(0, Math.min(MAX_CELL_POP, pop * (1 + netRate + jitter)));

    // Small migration push when overcrowded or devastated
    if ((pop > carryingCap * 0.9 || cells.devastation[i] > 50) && geo.neighbors[i]?.length) {
      const target = rng.pick("demographics", geo.neighbors[i]);
      if (
        target >= 0 &&
        target < cells.count &&
        geo.heights[target] >= LAND_HEIGHT &&
        cells.devastation[target] < cells.devastation[i] + 10
      ) {
        const move = Math.min(updated * 0.06, 0.8);
        updated -= move;
        nextPop[target] += move;
        if (nextPop[target] > demo.cellPop[target] * 2.5) {
          cells.dominantPeople[target] = pId;
        }
      }
    }

    nextPop[i] = updated;
  }

  for (let i = 0; i < cells.count; i++) {
    demo.cellPop[i] = Math.min(MAX_CELL_POP, Math.max(0, nextPop[i]));
    const pId = cells.dominantPeople[i];
    if (pId) totals[pId] = (totals[pId] ?? 0) + demo.cellPop[i];
  }
  demo.totalByPeople = totals;
}

export function checkDemographicInvariants(demo: DemographicsState): string[] {
  const errors: string[] = [];
  for (let i = 0; i < demo.cellPop.length; i++) {
    const v = demo.cellPop[i];
    if (!Number.isFinite(v) || v < 0) errors.push(`cellPop[${i}]=${v} invalid`);
    if (v > MAX_CELL_POP + 0.001) errors.push(`cellPop[${i}]=${v} exceeds cap`);
  }
  return errors;
}
