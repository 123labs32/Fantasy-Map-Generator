import { describe, expect, it } from "vitest";
import { SimRng } from "@/model/sim/sim-rng";
import { generateTectonicHeightmap } from "./tectonics";

describe("Tectonics generator (M9)", () => {
  it("generates deterministic mountain belts and oceans from plate boundaries", () => {
    const size = 10;
    const points: [number, number][] = [];
    const neighbors: number[][] = [];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        points.push([x * 100, y * 100]);
        const nb: number[] = [];
        if (x > 0) nb.push(y * size + (x - 1));
        if (x < size - 1) nb.push(y * size + (x + 1));
        if (y > 0) nb.push((y - 1) * size + x);
        if (y < size - 1) nb.push((y + 1) * size + x);
        neighbors.push(nb);
      }
    }

    const a = generateTectonicHeightmap(points, neighbors, 1000, 1000, new SimRng("tect-1"), 8);
    const b = generateTectonicHeightmap(points, neighbors, 1000, 1000, new SimRng("tect-1"), 8);

    expect(a.heights).toEqual(b.heights);
    expect(a.plateIds).toEqual(b.plateIds);
    expect(Math.max(...a.heights)).toBeGreaterThan(28);
    expect(Math.min(...a.heights)).toBeLessThan(20);
  });
});
