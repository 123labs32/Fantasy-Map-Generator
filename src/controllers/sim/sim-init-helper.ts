import type { SimWorkerInitWorld } from "@/workers/sim-protocol";

/** Assign a fitting fantasy peopleId (1..14) from a realm's capital terrain & climate */
function inferRealmPeopleId(stateId: number, elev: number, tempC: number, prec: number): number {
  if (elev >= 72) return stateId % 3 === 0 ? 11 : stateId % 2 === 0 ? 9 : 3; // Great Eagles, Trolls, Dwarves
  if (elev >= 52) return stateId % 2 === 0 ? 8 : 3; // Goblins or Dwarves
  if (prec >= 18 && tempC >= 4) return stateId % 4 === 0 ? 5 : stateId % 3 === 0 ? 13 : 2; // Ents, Drúedain, Elves
  if (prec <= 6 && tempC >= 12) return stateId % 2 === 0 ? 6 : 7; // Orcs or Uruk-hai
  if (tempC <= 2) return stateId % 2 === 0 ? 10 : 14; // Wargs or Skin-changers
  if (prec >= 10 && prec <= 16 && tempC >= 8 && tempC <= 18 && stateId % 4 === 0) return 4; // Hobbits
  if (stateId % 7 === 0) return 12; // Half-elves
  return 1; // Men
}

/** Build a compact, TypedArray-backed SimWorkerInitWorld payload from the current FMG map */
export function buildSimWorldInit(fallbackSeed: string): SimWorkerInitWorld {
  const cells = pack.cells;
  const gCells = grid.cells;
  const count = cells.h.length;

  const temps = new Int8Array(count);
  const precs = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const g = cells.g[i] ?? 0;
    temps[i] = gCells.temp?.[g] ?? 10;
    precs[i] = gCells.prec?.[g] ?? 10;
  }

  const realms = pack.states
    .filter(s => s?.i && !s.removed)
    .map(s => {
      const cap = s.center ?? 0;
      const elev = cells.h[cap] ?? 30;
      const tempC = temps[cap] ?? 10;
      const prec = precs[cap] ?? 10;
      return {
        id: s.i,
        name: s.name || `State ${s.i}`,
        cells: s.cells ?? 10,
        power: Math.max(20, Math.round((s.rural ?? 10) + (s.urban ?? 5) * 2)),
        peopleId: inferRealmPeopleId(s.i, elev, tempC, prec)
      };
    });

  const settlements = pack.burgs
    .filter(b => b?.i && !b.removed)
    .slice(0, 80)
    .map(b => ({
      id: b.i,
      cellId: b.cell,
      stateId: b.state ?? 1,
      pop: Math.max(0.5, b.population ?? 1),
      hasPort: Boolean(b.port),
      hasRiver: (cells.r[b.cell] ?? 0) > 0
    }));

  return {
    seed: options.map.seed || fallbackSeed,
    startYear: options.map.lore?.calendar?.year ?? 1000,
    heights: Uint8Array.from(cells.h),
    rivers: Uint16Array.from(cells.r),
    flux: Uint16Array.from(cells.fl),
    temps,
    precs,
    neighbors: cells.c.map(n => [...n]),
    initialPop: Float32Array.from(cells.pop),
    realms,
    settlements
  };
}
