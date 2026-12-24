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

/** Draw a lightweight, read-only Canvas 2D simulation overlay; returns cell count drawn */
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
        if (soil > 5) color = `rgba(60, ${Math.min(220, 80 + soil)}, 60, ${(soil / 160).toFixed(2)})`;
        break;
      }
      case "war": {
        const dev = data.devastation?.[i] ?? 0;
        if (dev > 5) color = `rgba(220, ${Math.max(20, 110 - dev)}, 30, ${Math.min(0.8, dev / 100).toFixed(2)})`;
        break;
      }
      case "plague": {
        const load = data.plagueLoad?.[i] ?? 0;
        if (load > 0) color = `rgba(145, 45, 190, ${Math.min(0.85, 0.25 + load / 120).toFixed(2)})`;
        break;
      }
      case "population": {
        const pop = data.cellPop?.[i] ?? 0;
        if (pop > 0.2) {
          const alpha = Math.min(0.8, 0.15 + Math.log10(pop + 1) * 0.45);
          color = `rgba(245, 200, 66, ${alpha.toFixed(2)})`;
        }
        break;
      }
    }

    if (!color) continue;
    const [x, y] = data.points[i];
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
    drawn++;
  }

  return drawn;
}

export function clearSimOverlay(canvas: HTMLCanvasElement): void {
  canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
}
