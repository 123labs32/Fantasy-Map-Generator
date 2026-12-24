import { describe, expect, it } from "vitest";
import { SimRng } from "./sim-rng";
import {
  applyDisaster,
  checkWorldResourceInvariants,
  createWorldCellsSim,
  harvestCellResources,
  rollDisasters,
  tickWorldResources,
  type WorldGeoInput
} from "./world-dynamics";

function makeGeo(count = 64): WorldGeoInput {
  const heights = new Uint8Array(count);
  const rivers = new Uint16Array(count);
  const flux = new Uint16Array(count);
  const temps = new Int8Array(count);
  const precs = new Uint8Array(count);
  const neighbors: number[][] = [];
  for (let i = 0; i < count; i++) {
    heights[i] = i < 10 ? 10 : i > 55 ? 80 : 35;
    rivers[i] = i % 7 === 0 ? 1 : 0;
    flux[i] = rivers[i] ? 120 : 0;
    temps[i] = 14;
    precs[i] = 12;
    neighbors.push([i > 0 ? i - 1 : i, i < count - 1 ? i + 1 : i]);
  }
  return { heights, rivers, flux, temps, precs, neighbors };
}

describe("WorldDynamics (M1)", () => {
  it("initializes land resources deterministically and leaves ocean cells at zero", () => {
    const geo = makeGeo();
    const a = createWorldCellsSim(geo, new SimRng("world-1"));
    const b = createWorldCellsSim(geo, new SimRng("world-1"));

    expect(a.forestCover).toEqual(b.forestCover);
    expect(a.oreReserve).toEqual(b.oreReserve);
    expect(a.soilFertility[0]).toBe(0);
    expect(a.freshWater[14]).toBeGreaterThan(50); // river cell
    expect(checkWorldResourceInvariants(a)).toEqual([]);
  });

  it("clamps harvesting so resources never go negative and recovers over 100 years", () => {
    const geo = makeGeo();
    const rng = new SimRng("harvest-test");
    const cells = createWorldCellsSim(geo, rng);

    const beforeForest = cells.forestCover[20];
    const taken = harvestCellResources(cells, 20, { forest: 999, ore: 99999, soil: 50 });
    expect(taken.forest).toBe(beforeForest);
    expect(cells.forestCover[20]).toBe(0);
    expect(cells.oreReserve[20]).toBe(0);

    for (let y = 0; y < 100; y++) {
      for (let q = 0; q < 4; q++) {
        tickWorldResources(cells, geo, q);
        rollDisasters(cells, geo, rng, 1);
      }
    }

    expect(cells.forestCover[20]).toBeGreaterThan(0);
    expect(checkWorldResourceInvariants(cells)).toEqual([]);
  });

  it("applies localized disasters accurately", () => {
    const geo = makeGeo();
    const cells = createWorldCellsSim(geo, new SimRng("disaster-test"));
    cells.forestCover[25] = 80;
    const affected = applyDisaster(cells, geo, 25, "wildfire", 1.0);
    expect(affected).toBeGreaterThan(0);
    expect(cells.forestCover[25]).toBe(30);
    expect(cells.devastation[25]).toBeGreaterThan(0);
  });
});
