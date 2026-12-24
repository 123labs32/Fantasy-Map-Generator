import { describe, expect, it } from "vitest";
import {
  canStartConstruction,
  checkSettlementInvariants,
  emptyStock,
  reoccupySettlement,
  type SettlementSim,
  startConstruction,
  tickSettlementMonthly
} from "./economy-sim";
import { SimRng } from "./sim-rng";
import { createWorldCellsSim, type WorldGeoInput } from "./world-dynamics";

function makeGeo(): WorldGeoInput {
  return {
    heights: Uint8Array.from([35, 35, 70]),
    rivers: Uint16Array.from([1, 0, 0]),
    flux: Uint16Array.from([100, 0, 0]),
    temps: Int8Array.from([12, 12, 6]),
    precs: Uint8Array.from([14, 14, 12]),
    neighbors: [[1], [0, 2], [1]]
  };
}

describe("Economy & Construction (M3)", () => {
  it("refuses construction when resources, tech, or terrain are missing (no free resources)", () => {
    const geo = makeGeo();
    const cells = createWorldCellsSim(geo, new SimRng("econ-1"));
    const s: SettlementSim = {
      id: 1,
      cellId: 0,
      stateId: 1,
      peopleId: 3, // Dwarves
      population: 3,
      stockpile: emptyStock(),
      buildings: [],
      queue: [],
      ruined: false,
      hasPort: false,
      hasRiver: true,
      techLevel: 0
    };

    expect(canStartConstruction(s, "walls", cells, geo).ok).toBe(false);
    expect(canStartConstruction(s, "ports", cells, geo).ok).toBe(false);
    expect(startConstruction(s, "homes", cells, geo)).toBe(false);

    s.stockpile = { food: 50, wood: 50, stone: 50, ore: 20, tools: 20, coin: 100 };
    expect(startConstruction(s, "homes", cells, geo)).toBe(true);
    expect(s.stockpile.wood).toBe(35); // consumed upfront
  });

  it("completes construction, decays to ruins under devastation, and supports reoccupation", () => {
    const geo = makeGeo();
    const cells = createWorldCellsSim(geo, new SimRng("econ-2"));
    const s: SettlementSim = {
      id: 2,
      cellId: 0,
      stateId: 1,
      peopleId: 1,
      population: 4,
      stockpile: { food: 200, wood: 80, stone: 80, ore: 40, tools: 20, coin: 100 },
      buildings: [],
      queue: [],
      ruined: false,
      hasPort: false,
      hasRiver: true,
      techLevel: 2
    };

    expect(startConstruction(s, "homes", cells, geo)).toBe(true);
    const res = tickSettlementMonthly(s, cells, geo, 30);
    expect(res.completed).toContain("homes");
    expect(s.buildings[0].stylePeopleId).toBe(1);

    cells.devastation[0] = 95;
    for (let m = 0; m < 15; m++) tickSettlementMonthly(s, cells, geo, 60 + m * 30);
    expect(s.ruined).toBe(true);

    reoccupySettlement(s, 3, 2, 1.5);
    expect(s.ruined).toBe(false);
    expect(s.peopleId).toBe(3);
    expect(checkSettlementInvariants([s])).toEqual([]);
  });
});
