import { DEFAULT_PEOPLES } from "@/data/sim/peoples";
import { bakeGlobeDataTexture, seasonName } from "@/model/sim/globe-physics";
import type { SimMode, SimSpeed } from "@/model/sim/sim-types";
import type { SimHistoryPoint, SimWorldSnapshot, SimWorldSummary } from "@/model/sim/sim-world";
import { type GlobeOverlayMode, LivingGlobeRenderer } from "@/renderers/globe-living-renderer";
import { toast } from "@/ui/toasts";
import { findEl } from "@/utils/node-utils";
import type { SimOverlayArrays, SimWorkerIn, SimWorkerOut } from "@/workers/sim-protocol";

const ROOT_ID = "livingGlobeRoot";
const TEX_W = 512;
const TEX_H = 256;

const PEOPLE_RGB: Record<number, [number, number, number]> = {
  1: [92, 138, 214], // Men
  2: [62, 190, 142], // Elves
  3: [222, 165, 64], // Dwarves
  4: [130, 196, 72], // Hobbits
  5: [38, 128, 70], // Ents
  6: [190, 68, 68], // Orcs
  7: [138, 42, 42], // Uruk-hai
  8: [165, 142, 58], // Goblins
  9: [120, 120, 132], // Trolls
  10: [152, 108, 70], // Wargs
  11: [226, 232, 248], // Great Eagles
  12: [100, 180, 210], // Half-elves
  13: [70, 155, 92], // Drúedain
  14: [158, 122, 74] // Skin-changers
};

let root: HTMLElement | null = null;
let globe: LivingGlobeRenderer | null = null;
let worker: Worker | null = null;
let summary: SimWorldSummary | null = null;
let overlayMode: GlobeOverlayMode = "none";
let filterText = "";
let selectedCell = 0;
let selectedLatLon = { lat: 0, lon: 0 };
let cellLookup: Int32Array | null = null;
let overlayRGBA: Uint8Array | null = null;
let drawerOpen = true;
let autoRotate = true;
let clouds = 0.62;
let atmosphere = 1.15;
let relief = 0.048;

function send(msg: SimWorkerIn): void {
  worker?.postMessage(msg);
}

/** Build a fast pixel -> pack cell lookup raster once per globe session (wraps longitude cleanly) */
function buildCellLookup(): Int32Array {
  const out = new Int32Array(TEX_W * TEX_H);
  const points = pack.cells.p;
  const mw = Math.max(1, options.map.graph.width);
  const mh = Math.max(1, options.map.graph.height);
  const gxCount = 64;
  const gyCount = 32;
  const buckets: number[][] = Array.from({ length: gxCount * gyCount }, () => []);
  for (let i = 0; i < points.length; i++) {
    const gx = Math.max(0, Math.min(gxCount - 1, Math.floor((points[i][0] / mw) * gxCount)));
    const gy = Math.max(0, Math.min(gyCount - 1, Math.floor((points[i][1] / mh) * gyCount)));
    buckets[gy * gxCount + gx].push(i);
  }
  for (let y = 0; y < TEX_H; y++) {
    const my = ((y + 0.5) / TEX_H) * mh;
    const gy0 = Math.max(0, Math.min(gyCount - 1, Math.floor((my / mh) * gyCount)));
    for (let x = 0; x < TEX_W; x++) {
      const mx = ((x + 0.5) / TEX_W) * mw;
      const gx0 = Math.max(0, Math.min(gxCount - 1, Math.floor((mx / mw) * gxCount)));
      let best = 0;
      let bestD2 = Infinity;
      for (let r = 0; r <= 3; r++) {
        for (let dy = -r; dy <= r; dy++) {
          const gy = gy0 + dy;
          if (gy < 0 || gy >= gyCount) continue;
          for (let dx = -r; dx <= r; dx++) {
            const gx = (gx0 + dx + gxCount) % gxCount;
            const list = buckets[gy * gxCount + gx];
            for (let k = 0; k < list.length; k++) {
              const id = list[k];
              const ddx = points[id][0] - mx;
              const ddy = points[id][1] - my;
              const d2 = ddx * ddx + ddy * ddy;
              if (d2 < bestD2) {
                bestD2 = d2;
                best = id;
              }
            }
          }
        }
        if (bestD2 < Infinity && r >= 1) break;
      }
      out[y * TEX_W + x] = best;
    }
  }
  return out;
}

function paintOverlay(arrays: SimOverlayArrays): void {
  if (!globe || !cellLookup || !overlayRGBA) return;
  const heights = pack.cells.h;
  for (let i = 0; i < cellLookup.length; i++) {
    const cell = cellLookup[i];
    const p = i * 4;
    if ((heights[cell] ?? 0) < 20) {
      overlayRGBA[p] = 0;
      overlayRGBA[p + 1] = 0;
      overlayRGBA[p + 2] = 0;
      overlayRGBA[p + 3] = 0;
      continue;
    }
    let r = 0;
    let g = 0;
    let b = 0;
    let a = 0;
    switch (overlayMode) {
      case "race": {
        const rgb = PEOPLE_RGB[arrays.dominantPeople[cell]];
        if (rgb) [r, g, b, a] = [rgb[0], rgb[1], rgb[2], 220];
        break;
      }
      case "resources": {
        const soil = arrays.soilFertility[cell];
        if (soil > 0) [r, g, b, a] = [48, Math.min(255, 70 + soil * 2), 64, Math.min(235, soil * 2 + 40)];
        break;
      }
      case "war": {
        const dev = arrays.devastation[cell];
        if (dev > 2) [r, g, b, a] = [255, Math.max(20, 120 - dev), 24, Math.min(255, dev * 2 + 40)];
        break;
      }
      case "plague": {
        const load = arrays.plagueLoad[cell];
        if (load > 0) [r, g, b, a] = [175, 45, 240, Math.min(255, 65 + load * 2)];
        break;
      }
      case "population":
      case "none": {
        const pop = arrays.cellPop[cell];
        if (pop > 0.25) {
          const glow = Math.min(255, Math.round(Math.log10(pop + 1) * 185));
          [r, g, b, a] = [255, 200, 95, glow];
        }
        break;
      }
    }
    overlayRGBA[p] = r;
    overlayRGBA[p + 1] = g;
    overlayRGBA[p + 2] = b;
    overlayRGBA[p + 3] = a;
  }
  globe.updateOverlayRGBA(overlayRGBA);
}

function initWorker(): void {
  worker?.terminate();
  worker = new Worker(new URL("../../workers/sim.worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (event: MessageEvent<SimWorkerOut>) => {
    const msg = event.data;
    if (msg.type === "error") {
      toast(msg.message, "error");
      return;
    }
    if (msg.type === "worldSnapshot") {
      downloadSnapshot(msg.snapshot);
      return;
    }
    if (msg.type === "overlay") {
      paintOverlay(msg.arrays);
      return;
    }
    if ("summary" in msg && msg.summary) {
      summary = msg.summary;
      globe?.setSolarTime(summary.dayOfYear, (summary.dayOfYear * 0.7) % 24);
      renderHud();
      send({ type: "overlay" });
    }
  };

  const cells = pack.cells;
  const gCells = grid.cells;
  const count = cells.h.length;
  const temps = new Array<number>(count);
  const precs = new Array<number>(count);
  for (let i = 0; i < count; i++) {
    const g = cells.g[i] ?? 0;
    temps[i] = gCells.temp?.[g] ?? 10;
    precs[i] = gCells.prec?.[g] ?? 10;
  }
  const realms = pack.states
    .filter(s => s?.i && !s.removed)
    .map(s => ({
      id: s.i,
      name: s.name || `State ${s.i}`,
      cells: s.cells ?? 10,
      power: Math.max(20, Math.round((s.rural ?? 10) + (s.urban ?? 5) * 2))
    }));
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

  send({
    type: "initWorld",
    world: {
      seed: options.map.seed || "living-globe",
      startYear: options.map.lore?.calendar?.year ?? 1000,
      heights: Array.from(cells.h),
      rivers: Array.from(cells.r),
      flux: Array.from(cells.fl),
      temps,
      precs,
      neighbors: cells.c.map(n => [...n]),
      initialPop: Array.from(cells.pop),
      realms,
      settlements
    }
  });
}

function downloadSnapshot(snap: SimWorldSnapshot): void {
  const blob = new Blob([JSON.stringify(snap)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${options.map.seed || "planet"}-yr-${snap.engine.state.startYear + Math.floor(snap.engine.state.day / 365)}.sim.json`;
  a.click();
  URL.revokeObjectURL(url);
  toast("Planet simulation exported", "success");
}

function importSnapshot(): void {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json,.sim.json";
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as SimWorldSnapshot;
      if (parsed.version !== 1) {
        toast("Unsupported .sim snapshot version", "error");
        return;
      }
      send({ type: "restoreWorld", snapshot: parsed });
      toast("Planet snapshot restored", "success");
    } catch {
      toast("Failed to load .sim snapshot", "error");
    }
  };
  input.click();
}

function renderChart(history: readonly SimHistoryPoint[]): string {
  if (history.length < 2) return `<div style="opacity:.6;font-size:10px">Advance a few years for trends…</div>`;
  const w = 260;
  const h = 52;
  const maxPop = Math.max(1, ...history.map(p => p.totalPop));
  const maxR = Math.max(1, ...history.map(p => p.livingRealms));
  const line = (fn: (p: SimHistoryPoint) => number, max: number) =>
    history
      .map((p, i) => `${((i / (history.length - 1)) * w).toFixed(1)},${(h - (fn(p) / max) * (h - 6) - 3).toFixed(1)}`)
      .join(" ");
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="width:100%;height:${h}px;background:rgba(0,0,0,.35);border-radius:6px">
    <polyline fill="none" stroke="#5ed493" stroke-width="1.5" points="${line(p => p.totalPop, maxPop)}" />
    <polyline fill="none" stroke="#6db3ff" stroke-width="1.5" points="${line(p => p.livingRealms, maxR)}" />
  </svg>`;
}

function renderHud(): void {
  const hud = findEl("lgHudLayer");
  if (!hud || !summary) return;
  const s = summary;
  const season = seasonName(s.dayOfYear);
  const events = s.recentEvents.filter(
    e => !filterText || e.text.toLowerCase().includes(filterText) || e.kind.toLowerCase().includes(filterText)
  );
  const peopleList = DEFAULT_PEOPLES.filter(p => p.category !== "rare_individual")
    .slice(0, 6)
    .map(p => p.plural)
    .join(", ");

  hud.innerHTML = /* html */ `
    <div style="position:fixed;top:12px;left:12px;right:12px;display:flex;align-items:center;gap:8px;flex-wrap:wrap;pointer-events:none;z-index:20">
      <div class="lg-glass" style="pointer-events:auto;display:flex;align-items:center;gap:10px;padding:8px 14px">
        <strong style="font-size:14px;letter-spacing:.3px">🌍 ${options.map.lore?.name || "Living World"}</strong>
        <span style="opacity:.85">Yr <b>${s.year}</b> · ${season} (d${s.dayOfYear})</span>
        <span style="display:flex;gap:3px">
          ${([0, 1, 5, 20, 100] as SimSpeed[])
            .map(
              sp =>
                `<button class="lg-btn ${s.speed === sp ? "lg-active" : ""}" data-speed="${sp}">${sp === 0 ? "❚❚" : `${sp}×`}</button>`
            )
            .join("")}
          <button class="lg-btn" data-step="30">+1m</button>
          <button class="lg-btn" data-step="365">+1y</button>
          <button class="lg-btn" data-step="3650">+10y</button>
        </span>
      </div>

      <div class="lg-glass" style="pointer-events:auto;display:flex;align-items:center;gap:4px;padding:6px 10px;margin-left:auto">
        ${(["observer", "sandbox", "ruler"] as SimMode[])
          .map(m => `<button class="lg-btn ${s.mode === m ? "lg-active" : ""}" data-mode="${m}">${m}</button>`)
          .join("")}
        <button class="lg-btn" data-action="drawer">${drawerOpen ? "Hide Panel" : "Inspector"}</button>
        <button class="lg-btn" data-action="close" style="background:rgba(200,60,60,.45)">Exit Globe</button>
      </div>
    </div>

    <div class="lg-glass" style="position:fixed;bottom:14px;left:14px;z-index:20;display:flex;flex-direction:column;gap:6px;padding:10px 12px;max-width:440px">
      <div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center">
        <span style="font-size:11px;opacity:.7;margin-right:2px">Layer:</span>
        ${(
          [
            ["none", "Realistic"],
            ["race", "Peoples"],
            ["resources", "Resources"],
            ["war", "War"],
            ["plague", "Blight"],
            ["population", "Night Lights"]
          ] as [GlobeOverlayMode, string][]
        )
          .map(
            ([id, label]) =>
              `<button class="lg-btn ${overlayMode === id ? "lg-active" : ""}" data-overlay="${id}">${label}</button>`
          )
          .join("")}
      </div>
      <div style="display:flex;gap:10px;align-items:center;font-size:11px;flex-wrap:wrap">
        <label>Clouds <input type="range" data-slider="clouds" min="0" max="1" step="0.02" value="${clouds}" style="width:68px" /></label>
        <label>Atmo <input type="range" data-slider="atmo" min="0" max="2" step="0.05" value="${atmosphere}" style="width:68px" /></label>
        <label>Relief <input type="range" data-slider="relief" min="0" max="0.1" step="0.005" value="${relief}" style="width:68px" /></label>
        <button class="lg-btn ${autoRotate ? "lg-active" : ""}" data-action="spin">Spin</button>
      </div>
    </div>

    ${
      drawerOpen
        ? `<div class="lg-glass" style="position:fixed;top:64px;right:14px;bottom:14px;width:300px;z-index:20;padding:12px;display:flex;flex-direction:column;gap:8px;overflow:auto;font-size:11px">
          <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:4px;background:rgba(255,255,255,.06);padding:6px;border-radius:6px">
            <div>Population: <b>${s.totalPop}</b></div>
            <div>Realms: <b>${s.livingRealms}/${s.totalRealms}</b></div>
            <div>Active Wars: <b>${s.atWarCount}</b></div>
            <div>Avg Tech: <b>${s.avgTech}</b></div>
            <div>Blight Cells: <b>${s.activeBlightCells}</b></div>
            <div>Monsters: <b>${s.monsters}</b></div>
            <div>Artifacts: <b>${s.artifacts}</b></div>
            <div>Quests: <b>${s.quests}</b></div>
          </div>

          <div style="background:rgba(255,255,255,.05);padding:6px;border-radius:6px">
            <div style="font-weight:600">Selected Region</div>
            <div>Lat ${selectedLatLon.lat.toFixed(1)}°, Lon ${selectedLatLon.lon.toFixed(1)}° · Cell #${selectedCell}</div>
            <div style="opacity:.7">Elev: ${pack.cells.h[selectedCell] ?? 0} · Peoples: ${peopleList}…</div>
          </div>

          <div>
            <div style="font-weight:600;margin-bottom:3px">God Tools (targets selected cell)</div>
            <div style="display:flex;gap:3px;flex-wrap:wrap">
              <button class="lg-btn" data-god="wildfire">Fire</button>
              <button class="lg-btn" data-god="drought">Drought</button>
              <button class="lg-btn" data-god="flood">Flood</button>
              <button class="lg-btn" data-god="quake">Quake</button>
              <button class="lg-btn" data-god="volcano">Volcano</button>
              <button class="lg-btn" data-god="blight">Blight</button>
              <button class="lg-btn" data-god="dragon">Dragon</button>
              <button class="lg-btn" data-god="sloth_wraith">Wraith</button>
              <button class="lg-btn" data-god="quest">Quest</button>
            </div>
          </div>

          ${renderChart(s.history)}

          <div>
            <div style="font-weight:600;margin-bottom:3px">Realms & "Why did they do that?"</div>
            <div style="display:flex;flex-direction:column;gap:4px;max-height:160px;overflow:auto">
              ${s.topRealms
                .map(
                  r => `<div style="background:rgba(255,255,255,.06);padding:5px;border-radius:4px">
                    <div><b>${r.name}</b> · <i>${r.stance}</i> · ${r.cells}c · T${r.techLevel}${r.atWar ? " ⚔" : ""}</div>
                    <div style="font-size:10px;opacity:.78">${r.decision}</div>
                  </div>`
                )
                .join("")}
            </div>
          </div>

          <div style="display:flex;flex-direction:column;gap:3px;flex:1;min-height:90px">
            <div style="display:flex;gap:4px;align-items:center">
              <b>Chronicle</b>
              <input data-role="filter" placeholder="Filter…" value="${filterText}" style="flex:1;font-size:10px;padding:2px 5px;background:rgba(0,0,0,.4);color:#fff;border:1px solid #fff3;border-radius:4px" />
            </div>
            <div style="overflow:auto;background:rgba(0,0,0,.35);padding:5px;border-radius:5px;max-height:140px">
              ${events.map(e => `<div><b>Yr ${e.year}</b> [${e.kind}] ${e.text}</div>`).join("") || "<i>No events yet</i>"}
            </div>
          </div>

          <div style="display:flex;gap:4px">
            <button class="lg-btn" data-action="export" style="flex:1">Export .sim</button>
            <button class="lg-btn" data-action="import" style="flex:1">Import .sim</button>
          </div>
        </div>`
        : ""
    }
  `;
}

function wireHud(hud: HTMLElement): void {
  hud.onclick = ev => {
    const btn = (ev.target as HTMLElement).closest("button");
    if (!btn) return;
    if (btn.dataset.speed !== undefined) send({ type: "setSpeed", speed: Number(btn.dataset.speed) as SimSpeed });
    else if (btn.dataset.step !== undefined) send({ type: "step", days: Number(btn.dataset.step) });
    else if (btn.dataset.mode !== undefined) send({ type: "setMode", mode: btn.dataset.mode as SimMode });
    else if (btn.dataset.overlay !== undefined) {
      overlayMode = btn.dataset.overlay as GlobeOverlayMode;
      globe?.setOverlayMode(overlayMode);
      send({ type: "overlay" });
      renderHud();
    } else if (btn.dataset.action === "drawer") {
      drawerOpen = !drawerOpen;
      renderHud();
    } else if (btn.dataset.action === "spin") {
      autoRotate = !autoRotate;
      globe?.setAutoRotate(autoRotate);
      renderHud();
    } else if (btn.dataset.action === "export") send({ type: "worldSnapshot" });
    else if (btn.dataset.action === "import") importSnapshot();
    else if (btn.dataset.action === "close") close();
    else if (btn.dataset.god) {
      const g = btn.dataset.god;
      if (g === "blight") send({ type: "command", commandType: "blight", payload: { cell: selectedCell } });
      else if (g === "dragon" || g === "sloth_wraith")
        send({ type: "command", commandType: "spawn_monster", payload: { kind: g, cell: selectedCell } });
      else if (g === "quest") send({ type: "command", commandType: "spawn_quest" });
      else send({ type: "command", commandType: "disaster", payload: { kind: g, cell: selectedCell } });
      send({ type: "step", days: 1 });
    }
  };
  hud.oninput = ev => {
    const el = ev.target as HTMLInputElement;
    if (el.dataset.role === "filter") {
      filterText = el.value.toLowerCase();
      renderHud();
    } else if (el.dataset.slider === "clouds") {
      clouds = Number(el.value);
      globe?.setCloudsOpacity(clouds);
    } else if (el.dataset.slider === "atmo") {
      atmosphere = Number(el.value);
      globe?.setAtmosphereIntensity(atmosphere);
    } else if (el.dataset.slider === "relief") {
      relief = Number(el.value);
      globe?.setReliefScale(relief);
    }
  };
}

function close(): void {
  globe?.dispose();
  globe = null;
  worker?.terminate();
  worker = null;
  root?.remove();
  root = null;
  cellLookup = null;
  overlayRGBA = null;
  summary = null;
}

function open(): void {
  if (root) return;
  if (!pack.cells?.p?.length) {
    toast("Generate a map first before opening the Living Globe", "warn");
    return;
  }

  root = document.createElement("div");
  root.id = ROOT_ID;
  root.style.cssText =
    "position:fixed;inset:0;z-index:900;background:#02040a;color:#eef3ff;font-family:system-ui,sans-serif";
  root.innerHTML = /* html */ `
    <style>
      .lg-glass { background: rgba(10, 16, 28, 0.72); backdrop-filter: blur(12px); border: 1px solid rgba(160, 200, 255, 0.22); border-radius: 10px; box-shadow: 0 8px 30px rgba(0,0,0,0.45); }
      .lg-btn { background: rgba(255,255,255,0.08); color: #eef3ff; border: 1px solid rgba(255,255,255,0.18); border-radius: 5px; padding: 3px 7px; font-size: 11px; cursor: pointer; }
      .lg-btn:hover { background: rgba(110,175,255,0.28); }
      .lg-btn.lg-active { background: rgba(74, 144, 255, 0.55); border-color: rgba(140, 200, 255, 0.7); font-weight: 600; }
    </style>
    <canvas id="lgCanvas" style="position:fixed;inset:0;width:100%;height:100%;display:block"></canvas>
    <div id="lgHudLayer"></div>
  `;
  document.body.appendChild(root);

  const canvas = findEl("lgCanvas") as HTMLCanvasElement;
  const hud = findEl("lgHudLayer")!;
  wireHud(hud);

  const temps = new Int8Array(pack.cells.h.length);
  const precs = new Uint8Array(pack.cells.h.length);
  for (let i = 0; i < pack.cells.h.length; i++) {
    const g = pack.cells.g[i] ?? 0;
    temps[i] = grid.cells.temp?.[g] ?? 10;
    precs[i] = grid.cells.prec?.[g] ?? 10;
  }

  cellLookup = buildCellLookup();
  overlayRGBA = new Uint8Array(TEX_W * TEX_H * 4);
  const terrainRGBA = bakeGlobeDataTexture(
    TEX_W,
    TEX_H,
    options.map.graph.width,
    options.map.graph.height,
    pack.cells.h,
    pack.cells.p,
    temps,
    precs
  );

  globe = new LivingGlobeRenderer(canvas, {
    dataWidth: TEX_W,
    dataHeight: TEX_H,
    terrainRGBA,
    onClick: hit => {
      selectedLatLon = { lat: hit.lat, lon: hit.lon };
      if (cellLookup) {
        const px = Math.max(0, Math.min(TEX_W - 1, Math.floor(hit.u * TEX_W)));
        const py = Math.max(0, Math.min(TEX_H - 1, Math.floor((1 - hit.v) * TEX_H)));
        selectedCell = cellLookup[py * TEX_W + px];
      }
      renderHud();
    }
  });

  initWorker();
}

export const GlobeView = { open, close };
