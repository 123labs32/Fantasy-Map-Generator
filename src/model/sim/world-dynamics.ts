import type { SimRng } from "./sim-rng";

/** Disaster bitflags stored per cell in `disasterMask` */
export const DISASTER_BITS = {
  drought: 1 << 0,
  flood: 1 << 1,
  wildfire: 1 << 2,
  quake: 1 << 3,
  volcano: 1 << 4,
  famine: 1 << 5,
  plague: 1 << 6
} as const;

export type DisasterKind = keyof typeof DISASTER_BITS;

/** Ruin / ancient site bitflags stored per cell in `ruinFlag` */
export const RUIN_BITS = {
  ruin: 1 << 0,
  ancientSite: 1 << 1,
  besieged: 1 << 2,
  volcanicVent: 1 << 3
} as const;

/** SoA per-cell world resources & hazard state (length = pack.cells count) */
export interface WorldCellsSim {
  count: number;
  soilFertility: Uint8Array; // 0-100
  forestCover: Uint8Array; // 0-100
  wildlife: Uint8Array; // 0-100
  oreReserve: Uint16Array; // extractable ore/mithril/gems
  stoneReserve: Uint16Array; // extractable quarry stone
  freshWater: Uint8Array; // 0-100
  disasterMask: Uint16Array; // DISASTER_BITS
  plagueLoad: Uint8Array; // 0-100 contagion intensity
  dominantPeople: Uint16Array; // people id
  devastation: Uint8Array; // 0-100 war/disaster scarring
  ruinFlag: Uint8Array; // RUIN_BITS
}

/** Static geography snapshot passed from pack/grid so sim stays global-free */
export interface WorldGeoInput {
  heights: Uint8Array | Int8Array | Float32Array;
  rivers: Uint16Array | Uint32Array;
  flux: Uint16Array | Uint32Array;
  neighbors: number[][];
  temps: Int8Array | Float32Array; // per pack cell
  precs: Uint8Array | Float32Array; // per pack cell (100mm units)
}

export interface WorldDisasterEvent {
  kind: DisasterKind;
  cell: number;
  severity: number; // 0-1
  affectedCells: number;
}

const LAND_HEIGHT = 20;
const MOUNTAIN_HEIGHT = 65;

/** Allocate and seed per-cell resource arrays deterministically from world geography */
export function createWorldCellsSim(geo: WorldGeoInput, rng: SimRng): WorldCellsSim {
  const count = geo.heights.length;
  const cells: WorldCellsSim = {
    count,
    soilFertility: new Uint8Array(count),
    forestCover: new Uint8Array(count),
    wildlife: new Uint8Array(count),
    oreReserve: new Uint16Array(count),
    stoneReserve: new Uint16Array(count),
    freshWater: new Uint8Array(count),
    disasterMask: new Uint16Array(count),
    plagueLoad: new Uint8Array(count),
    dominantPeople: new Uint16Array(count),
    devastation: new Uint8Array(count),
    ruinFlag: new Uint8Array(count)
  };

  for (let i = 0; i < count; i++) {
    const h = geo.heights[i];
    if (h < LAND_HEIGHT) continue;

    const temp = geo.temps[i] ?? 10;
    const prec = geo.precs[i] ?? 8;
    const flux = geo.flux[i] ?? 0;
    const hasRiver = (geo.rivers[i] ?? 0) > 0;

    const moisture = Math.min(1, prec / 20);
    const warmth = Math.max(0, Math.min(1, (temp + 10) / 40));
    const highland = Math.max(0, Math.min(1, (h - LAND_HEIGHT) / 80));

    cells.freshWater[i] = Math.min(100, Math.round(moisture * 60 + (hasRiver ? 35 : 0) + Math.min(20, flux / 50)));
    cells.soilFertility[i] = Math.min(
      100,
      Math.max(5, Math.round((1 - highland * 0.7) * (moisture * 55 + warmth * 30 + (hasRiver ? 20 : 0))))
    );
    cells.forestCover[i] =
      temp < -4 || prec < 3
        ? 0
        : Math.min(100, Math.round(moisture * 80 * (1 - highland * 0.6) * (0.7 + rng.next("weather") * 0.5)));
    cells.wildlife[i] = Math.min(100, Math.round(cells.forestCover[i] * 0.6 + cells.freshWater[i] * 0.25 + 10));

    // Ore and stone concentrate in hills and mountains
    const rockFactor = h >= MOUNTAIN_HEIGHT ? 2.4 : h >= 40 ? 1.3 : 0.4;
    cells.stoneReserve[i] = Math.round(200 + rng.next("weather") * 800 * rockFactor);
    cells.oreReserve[i] = Math.round(
      rng.chance("weather", h >= 45 ? 0.55 : 0.12) ? (100 + rng.next("weather") * 500) * rockFactor : 0
    );

    // Rare volcanic vents in high mountains
    if (h >= 78 && rng.chance("disasters", 0.04)) {
      cells.ruinFlag[i] |= RUIN_BITS.volcanicVent;
    }
  }

  return cells;
}

/** Quarterly resource recovery, seasonal water shift, and devastation decay */
export function tickWorldResources(
  cells: WorldCellsSim,
  geo: WorldGeoInput,
  quarter: number // 0..3
): void {
  const seasonalWater = quarter === 1 ? 8 : quarter === 3 ? -8 : 0; // wetter spring, drier late autumn/winter

  for (let i = 0; i < cells.count; i++) {
    if (geo.heights[i] < LAND_HEIGHT) continue;

    // Fresh water drifts back toward seasonal baseline unless in drought
    const inDrought = (cells.disasterMask[i] & DISASTER_BITS.drought) !== 0;
    const baseWater = Math.min(
      100,
      Math.max(5, Math.round((geo.precs[i] ?? 8) * 3 + (geo.rivers[i] ? 35 : 0) + seasonalWater))
    );
    const targetWater = inDrought ? Math.max(2, Math.round(baseWater * 0.35)) : baseWater;
    if (cells.freshWater[i] < targetWater) cells.freshWater[i] = Math.min(targetWater, cells.freshWater[i] + 5);
    else if (cells.freshWater[i] > targetWater) cells.freshWater[i] = Math.max(targetWater, cells.freshWater[i] - 5);

    // Soil slowly regenerates when moist and not devastated
    const soilCap = Math.min(100, Math.round(cells.freshWater[i] * 0.85 + 15));
    if (cells.soilFertility[i] < soilCap && cells.devastation[i] < 40) {
      cells.soilFertility[i] = Math.min(soilCap, cells.soilFertility[i] + 1);
    }

    // Forest regrowth bounded by precipitation and temperature
    const temp = geo.temps[i] ?? 10;
    if (temp >= -2 && (geo.precs[i] ?? 8) >= 4 && cells.forestCover[i] < 95 && cells.devastation[i] < 50) {
      if ((cells.disasterMask[i] & DISASTER_BITS.wildfire) === 0 && (i + quarter) % 2 === 0) {
        cells.forestCover[i] = Math.min(100, cells.forestCover[i] + 1);
      }
    }

    // Wildlife tracks forest + water carrying capacity
    const wildCap = Math.min(100, Math.round(cells.forestCover[i] * 0.65 + cells.freshWater[i] * 0.3 + 5));
    if (cells.wildlife[i] < wildCap) cells.wildlife[i] = Math.min(wildCap, cells.wildlife[i] + 2);
    else if (cells.wildlife[i] > wildCap) cells.wildlife[i] = Math.max(wildCap, cells.wildlife[i] - 2);

    // Clear short-lived disaster flags & decay devastation
    cells.disasterMask[i] &= ~(
      DISASTER_BITS.flood |
      DISASTER_BITS.wildfire |
      DISASTER_BITS.quake |
      DISASTER_BITS.volcano
    );
    if (inDrought && quarter === 0) cells.disasterMask[i] &= ~DISASTER_BITS.drought;
    if (cells.devastation[i] > 0) cells.devastation[i] = Math.max(0, cells.devastation[i] - 2);
  }
}

/** Deplete renewable/non-renewable cell resources with strict non-negative clamping */
export function harvestCellResources(
  cells: WorldCellsSim,
  cellId: number,
  amounts: { soil?: number; forest?: number; wildlife?: number; ore?: number; stone?: number; water?: number }
): { soil: number; forest: number; wildlife: number; ore: number; stone: number; water: number } {
  const takeU8 = (arr: Uint8Array, want = 0) => {
    const got = Math.min(arr[cellId], Math.max(0, Math.round(want)));
    arr[cellId] -= got;
    return got;
  };
  const takeU16 = (arr: Uint16Array, want = 0) => {
    const got = Math.min(arr[cellId], Math.max(0, Math.round(want)));
    arr[cellId] -= got;
    return got;
  };
  return {
    soil: takeU8(cells.soilFertility, amounts.soil),
    forest: takeU8(cells.forestCover, amounts.forest),
    wildlife: takeU8(cells.wildlife, amounts.wildlife),
    ore: takeU16(cells.oreReserve, amounts.ore),
    stone: takeU16(cells.stoneReserve, amounts.stone),
    water: takeU8(cells.freshWater, amounts.water)
  };
}

/** Roll quarterly localized disasters (drought, flood, wildfire, quake, volcano) */
export function rollDisasters(
  cells: WorldCellsSim,
  geo: WorldGeoInput,
  rng: SimRng,
  maxEvents = 2
): WorldDisasterEvent[] {
  const events: WorldDisasterEvent[] = [];
  if (cells.count === 0) return events;

  const kinds: DisasterKind[] = ["drought", "flood", "wildfire", "quake", "volcano"];
  for (let attempt = 0; attempt < maxEvents; attempt++) {
    if (!rng.chance("disasters", 0.35)) continue;
    const cell = rng.int("disasters", 0, cells.count - 1);
    if (geo.heights[cell] < LAND_HEIGHT) continue;

    let kind = rng.pick("disasters", kinds);
    if (kind === "volcano" && (cells.ruinFlag[cell] & RUIN_BITS.volcanicVent) === 0) {
      kind = geo.rivers[cell] > 0 ? "flood" : cells.forestCover[cell] > 35 ? "wildfire" : "drought";
    }
    if (kind === "flood" && geo.rivers[cell] === 0) kind = "drought";
    if (kind === "wildfire" && cells.forestCover[cell] < 15) kind = "drought";

    const severity = 0.25 + rng.next("disasters") * 0.75;
    const affected = applyDisaster(cells, geo, cell, kind, severity);
    if (affected > 0) events.push({ kind, cell, severity, affectedCells: affected });
  }

  return events;
}

/** Apply a disaster at `originCell` and its immediate neighbors (usable by God Tools too) */
export function applyDisaster(
  cells: WorldCellsSim,
  geo: WorldGeoInput,
  originCell: number,
  kind: DisasterKind,
  severity = 0.6
): number {
  const bit = DISASTER_BITS[kind];
  const targets = [originCell, ...(geo.neighbors[originCell] ?? [])];
  let affected = 0;

  for (let idx = 0; idx < targets.length; idx++) {
    const c = targets[idx];
    if (c < 0 || c >= cells.count || geo.heights[c] < LAND_HEIGHT) continue;
    const falloff = idx === 0 ? 1 : 0.45;
    const impact = severity * falloff;

    cells.disasterMask[c] |= bit;
    affected++;

    switch (kind) {
      case "drought":
        cells.freshWater[c] = Math.max(2, cells.freshWater[c] - Math.round(35 * impact));
        cells.soilFertility[c] = Math.max(2, cells.soilFertility[c] - Math.round(18 * impact));
        break;
      case "flood":
        cells.devastation[c] = Math.min(100, cells.devastation[c] + Math.round(25 * impact));
        cells.soilFertility[c] = Math.min(100, cells.soilFertility[c] + Math.round(10 * impact)); // alluvial silt
        break;
      case "wildfire":
        cells.forestCover[c] = Math.max(0, cells.forestCover[c] - Math.round(50 * impact));
        cells.wildlife[c] = Math.max(0, cells.wildlife[c] - Math.round(40 * impact));
        cells.devastation[c] = Math.min(100, cells.devastation[c] + Math.round(30 * impact));
        break;
      case "quake":
        cells.devastation[c] = Math.min(100, cells.devastation[c] + Math.round(45 * impact));
        break;
      case "volcano":
        cells.forestCover[c] = Math.max(0, cells.forestCover[c] - Math.round(70 * impact));
        cells.wildlife[c] = Math.max(0, cells.wildlife[c] - Math.round(60 * impact));
        cells.devastation[c] = Math.min(100, cells.devastation[c] + Math.round(65 * impact));
        cells.soilFertility[c] = Math.min(100, cells.soilFertility[c] + Math.round(12 * impact)); // volcanic ash bonus later
        break;
      case "famine":
      case "plague":
        cells.devastation[c] = Math.min(100, cells.devastation[c] + Math.round(20 * impact));
        break;
    }
  }

  return affected;
}

/** Verify per-cell resource invariants (bounds & no NaN) */
export function checkWorldResourceInvariants(cells: WorldCellsSim): string[] {
  const errors: string[] = [];
  for (let i = 0; i < cells.count; i++) {
    if (cells.soilFertility[i] > 100) errors.push(`soilFertility[${i}]=${cells.soilFertility[i]} > 100`);
    if (cells.forestCover[i] > 100) errors.push(`forestCover[${i}]=${cells.forestCover[i]} > 100`);
    if (cells.wildlife[i] > 100) errors.push(`wildlife[${i}]=${cells.wildlife[i]} > 100`);
    if (cells.freshWater[i] > 100) errors.push(`freshWater[${i}]=${cells.freshWater[i]} > 100`);
    if (cells.devastation[i] > 100) errors.push(`devastation[${i}]=${cells.devastation[i]} > 100`);
    if (cells.plagueLoad[i] > 100) errors.push(`plagueLoad[${i}]=${cells.plagueLoad[i]} > 100`);
  }
  return errors;
}
