import { describe, expect, it } from "vitest";
import { SimRng } from "./sim-rng";
import { deserializeWorldCells, serializeWorldCells } from "./sim-serialize";
import { createWorldCellsSim, type WorldGeoInput } from "./world-dynamics";

describe("SimSerialize (M8)", () => {
  it("round-trips SoA WorldCellsSim TypedArrays identically via base64", () => {
    const geo: WorldGeoInput = {
      heights: Uint8Array.from([10, 25, 45, 78, 30]),
      rivers: Uint16Array.from([0, 1, 0, 0, 1]),
      flux: Uint16Array.from([0, 100, 0, 0, 40]),
      temps: Int8Array.from([10, 14, 12, 2, 16]),
      precs: Uint8Array.from([10, 14, 10, 8, 12]),
      neighbors: [[1], [0, 2], [1, 3], [2, 4], [3]]
    };
    const original = createWorldCellsSim(geo, new SimRng("ser-test"));
    original.plagueLoad[2] = 42;
    original.devastation[3] = 77;

    const encoded = serializeWorldCells(original);
    const restored = deserializeWorldCells(encoded);

    expect(restored.count).toBe(original.count);
    expect(restored.soilFertility).toEqual(original.soilFertility);
    expect(restored.forestCover).toEqual(original.forestCover);
    expect(restored.oreReserve).toEqual(original.oreReserve);
    expect(restored.stoneReserve).toEqual(original.stoneReserve);
    expect(restored.plagueLoad).toEqual(original.plagueLoad);
    expect(restored.devastation).toEqual(original.devastation);
  });
});
