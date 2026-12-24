import { describe, expect, it } from "vitest";
import { applyNamePack, DEFAULT_PEOPLES, RARE_PEOPLES } from "@/data/sim/peoples";
import { checkDemographicInvariants, createDemographicsState, tickDemographics } from "./demographics";
import { SimRng } from "./sim-rng";
import { createWorldCellsSim, tickWorldResources, type WorldGeoInput } from "./world-dynamics";

function makeGeo(count = 60): WorldGeoInput {
  return {
    heights: Uint8Array.from({ length: count }, (_, i) => (i < 5 ? 10 : i > 45 ? 75 : 32)),
    rivers: Uint16Array.from({ length: count }, (_, i) => (i % 6 === 0 ? 1 : 0)),
    flux: Uint16Array.from({ length: count }, (_, i) => (i % 6 === 0 ? 80 : 0)),
    temps: Int8Array.from({ length: count }, (_, i) => (i > 45 ? 2 : 14)),
    precs: Uint8Array.from({ length: count }, () => 13),
    neighbors: Array.from({ length: count }, (_, i) => [i > 0 ? i - 1 : i, i < count - 1 ? i + 1 : i])
  };
}

describe("Peoples & Demographics (M2)", () => {
  it("never assigns rare individuals as nation populations", () => {
    const geo = makeGeo();
    const rng = new SimRng("demo-rare");
    const cells = createWorldCellsSim(geo, rng);
    const initPop = Float32Array.from({ length: geo.heights.length }, () => 2.5);
    const demo = createDemographicsState(cells, geo, initPop, rng);

    const rareIds = new Set(RARE_PEOPLES.map(p => p.id));
    for (let i = 0; i < cells.count; i++) {
      expect(rareIds.has(cells.dominantPeople[i])).toBe(false);
    }
    expect(checkDemographicInvariants(demo)).toEqual([]);
  });

  it("supports swappable name packs with zero code changes", () => {
    const swapped = applyNamePack(DEFAULT_PEOPLES, {
      id: "generic",
      label: "Generic Fantasy",
      peoples: {
        hobbits: { name: "Halfling", plural: "Halflings" },
        nazgul: { name: "Dread Knight", plural: "Dread Knights" }
      }
    });
    expect(swapped.find(p => p.key === "hobbits")?.plural).toBe("Halflings");
    expect(swapped.find(p => p.key === "nazgul")?.name).toBe("Dread Knight");
    expect(DEFAULT_PEOPLES.find(p => p.key === "hobbits")?.plural).toBe("Hobbits");
  });

  it("remains bounded without explosion or total extinction over 200 years", () => {
    const geo = makeGeo();
    const rng = new SimRng("demo-200y");
    const cells = createWorldCellsSim(geo, rng);
    const initPop = Float32Array.from({ length: geo.heights.length }, () => 3.0);
    const demo = createDemographicsState(cells, geo, initPop, rng);

    for (let y = 0; y < 200; y++) {
      tickWorldResources(cells, geo, y % 4);
      tickDemographics(demo, cells, geo, rng);
    }

    const totalPop = Object.values(demo.totalByPeople).reduce((a, b) => a + b, 0);
    expect(totalPop).toBeGreaterThan(5);
    expect(checkDemographicInvariants(demo)).toEqual([]);
  });
});
