import type { SimOverlayMode } from "@/model/sim/sim-world";

export interface SimOverlayData {
  mode: SimOverlayMode;
  points: readonly [number, number][];
  heights: ArrayLike<number>;
  dominantPeople?: ArrayLike<number>;
  soilFertility?: ArrayLike<number>;
  plagueLoad?: ArrayLike<number>;
  devastation?: ArrayLike<number>;
  cellPop?: ArrayLike<number>;
}

const PEOPLE_COLORS: Record<number, string> = {
  1: "rgba(92, 138, 214, 0.52)", // Men
  2: "rgba(62, 180, 137, 0.52)", // Elves
  3: "rgba(214, 158, 62, 0.52)", // Dwarves
  4: "rgba(130, 194, 72, 0.52)", // Hobbits
  5: "rgba(38, 128, 70, 0.55)", // Ents
  6: "rgba(170, 72, 72, 0.55)", // Orcs
  7: "rgba(120, 48, 48, 0.58)", // Uruk-hai
  8: "rgba(150, 130, 60, 0.52)", // Goblins
  9: "rgba(100, 100, 110, 0.55)", // Trolls
  10: "rgba(140, 100, 70, 0.52)", // Wargs
  11: "rgba(220, 220, 240, 0.55)", // Great Eagles
  12: "rgba(100, 170, 200, 0.52)", // Half-elves
  13: "rgba(70, 150, 90, 0.52)", // Drúedain
  14: "rgba(150, 115, 70, 0.52)" // Skin-changers
};

// Precomputed 8-bucket palettes eliminate thousands of per-cell string allocations & fillStyle switches
const SOIL_BUCKETS = Array.from(
  { length: 8 },
  (_, i) => `rgba(56, ${100 + i * 17}, 58, ${(0.16 + i * 0.09).toFixed(2)})`
);
const WAR_BUCKETS = Array.from(
  { length: 8 },
  (_, i) => `rgba(220, ${Math.max(20, 110 - i * 13)}, 30, ${(0.18 + i * 0.09).toFixed(2)})`
);
const PLAGUE_BUCKETS = Array.from({ length: 8 }, (_, i) => `rgba(145, 45, 190, ${(0.22 + i * 0.09).toFixed(2)})`);
const POP_BUCKETS = Array.from({ length: 8 }, (_, i) => `rgba(245, 200, 66, ${(0.16 + i * 0.09).toFixed(2)})`);

/**
 * Draw a fast, batched Canvas 2D simulation overlay using color-bucketed paths.
 * Executes ~8–14 GPU fills instead of 10,000 individual beginPath()/fill() calls.
 */
export function drawSimOverlay(
  canvas: HTMLCanvasElement,
  data: SimOverlayData,
  mapWidth: number,
  mapHeight: number,
  radius = 8
): number {
  const ctx = canvas.getContext("2d");
  if (!ctx) return 0;

  if (canvas.width !== mapWidth || canvas.height !== mapHeight) {
    canvas.width = mapWidth;
    canvas.height = mapHeight;
  }
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (data.mode === "none") return 0;

  const buckets = new Map<string, number[]>();
  const push = (color: string, idx: number) => {
    let list = buckets.get(color);
    if (!list) {
      list = [];
      buckets.set(color, list);
    }
    list.push(idx);
  };

  let drawn = 0;
  for (let i = 0; i < data.points.length; i++) {
    if ((data.heights[i] ?? 0) < 20) continue;
    let color: string | null = null;

    switch (data.mode) {
      case "race": {
        const pId = data.dominantPeople?.[i] ?? 0;
        color = PEOPLE_COLORS[pId] ?? null;
        break;
      }
      case "resources": {
        const soil = data.soilFertility?.[i] ?? 0;
        if (soil > 5) color = SOIL_BUCKETS[Math.min(7, soil >> 4)];
        break;
      }
      case "war": {
        const dev = data.devastation?.[i] ?? 0;
        if (dev > 5) color = WAR_BUCKETS[Math.min(7, dev >> 4)];
        break;
      }
      case "plague": {
        const load = data.plagueLoad?.[i] ?? 0;
        if (load > 0) color = PLAGUE_BUCKETS[Math.min(7, load >> 4)];
        break;
      }
      case "population": {
        const pop = data.cellPop?.[i] ?? 0;
        if (pop > 0.2) color = POP_BUCKETS[Math.min(7, Math.floor(Math.log10(pop + 1) * 4))];
        break;
      }
    }

    if (!color) continue;
    push(color, i);
    drawn++;
  }

  const tau = Math.PI * 2;
  for (const [color, indices] of buckets) {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let k = 0; k < indices.length; k++) {
      const [x, y] = data.points[indices[k]];
      ctx.moveTo(x + radius, y);
      ctx.arc(x, y, radius, 0, tau);
    }
    ctx.fill();
  }

  return drawn;
}

export function clearSimOverlay(canvas: HTMLCanvasElement): void {
  canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
}
