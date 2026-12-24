import type { SimRng } from "@/model/sim/sim-rng";

export interface TectonicPlate {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  continental: boolean;
}

export interface TectonicResult {
  heights: Uint8Array;
  plateIds: Uint8Array;
  plates: TectonicPlate[];
}

/** Deterministic Voronoi plate tectonics + convergent mountain belt generator (zero DOM/SVG) */
export function generateTectonicHeightmap(
  points: readonly [number, number][],
  neighbors: number[][],
  width: number,
  height: number,
  rng: SimRng,
  plateCount = 12
): TectonicResult {
  const count = points.length;
  const plates: TectonicPlate[] = Array.from({ length: plateCount }, (_, id) => ({
    id,
    x: rng.next("weather") * width,
    y: rng.next("weather") * height,
    vx: (rng.next("weather") - 0.5) * 2,
    vy: (rng.next("weather") - 0.5) * 2,
    continental: rng.chance("weather", 0.42)
  }));

  const plateIds = new Uint8Array(count);
  const heights = new Uint8Array(count);

  for (let i = 0; i < count; i++) {
    const [px, py] = points[i];
    let best = 0;
    let bestDist = Infinity;
    for (const plate of plates) {
      const dx = px - plate.x;
      const dy = py - plate.y;
      const d = dx * dx + dy * dy;
      if (d < bestDist) {
        bestDist = d;
        best = plate.id;
      }
    }
    plateIds[i] = best;
    heights[i] = plates[best].continental ? 28 : 10;
  }

  // Raise convergent mountain belts and carve divergent rifts along plate boundaries
  for (let i = 0; i < count; i++) {
    const pA = plates[plateIds[i]];
    const [ax, ay] = points[i];
    for (const nb of neighbors[i] ?? []) {
      if (nb < 0 || nb >= count) continue;
      const pB = plates[plateIds[nb]];
      if (pA.id === pB.id) continue;
      const [bx, by] = points[nb];
      const dx = bx - ax;
      const dy = by - ay;
      const len = Math.hypot(dx, dy) || 1;
      // Positive dot product means plates converge across this boundary
      const convergence = ((pA.vx - pB.vx) * dx + (pA.vy - pB.vy) * dy) / len;
      if (convergence > 0.2) {
        const lift = pA.continental && pB.continental ? 42 : 28;
        heights[i] = Math.min(98, heights[i] + Math.round(lift * Math.min(1, convergence)));
      } else if (convergence < -0.2) {
        heights[i] = Math.max(4, heights[i] - Math.round(10 * Math.min(1, -convergence)));
      }
    }
  }

  // Simple thermal erosion smoothing passes (2 iterations)
  const next = new Uint8Array(heights);
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < count; i++) {
      const nbs = neighbors[i];
      if (!nbs?.length) continue;
      let sum = heights[i] * 2;
      for (const nb of nbs) sum += heights[nb];
      next[i] = Math.round(sum / (nbs.length + 2));
    }
    heights.set(next);
  }

  return { heights, plateIds, plates };
}
