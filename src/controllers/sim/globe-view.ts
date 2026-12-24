import { DEFAULT_PEOPLES } from "@/data/sim/peoples";
import { bakeGlobeDataTexture, seasonName } from "@/model/sim/globe-physics";
import type { SimMode, SimSpeed } from "@/model/sim/sim-types";
import type { SimHistoryPoint, SimWorldSnapshot, SimWorldSummary } from "@/model/sim/sim-world";
import {
  type GlobeArc,
  type GlobeBeacon,
  type GlobeOverlayMode,
  LivingGlobeRenderer
} from "@/renderers/globe-living-renderer";
import { toast } from "@/ui/toasts";
import { findEl } from "@/utils/node-utils";
import type { SimOverlayArrays, SimWorkerIn, SimWorkerOut } from "@/workers/sim-protocol";
import { buildSimWorldInit } from "./sim-init-helper";

const ROOT_ID = "livingGlobeRoot";
const HUD_THROTTLE_MS = 250;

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
let texW = 512;
let texH = 256;
let isCompact = false;
let cellLookup: Int32Array | null = null;
let overlayRGBA: Uint8Array | null = null;
let drawerOpen = false;
let autoRotate = true;
let clouds = 0.56;
let atmosphere = 1.15;
let relief = 0.052;
let lastArcKey = "";
let lastOverlayVersion = -1;
let lastHudRenderAt = 0;
let hudPendingTimer: ReturnType<typeof setTimeout> | null = null;

function send(msg: SimWorkerIn): void {
  worker?.postMessage(msg);
}

function scheduleHudRender(force = false): void {
  const now = performance.now();
  if (force || now - lastHudRenderAt >= HUD_THROTTLE_MS) {
    if (hudPendingTimer !== null) {
      clearTimeout(hudPendingTimer);
      hudPendingTimer = null;
    }
    lastHudRenderAt = now;
    renderHud();
    return;
  }
  if (hudPendingTimer === null) {
    hudPendingTimer = setTimeout(
      () => {
        hudPendingTimer = null;
        lastHudRenderAt = performance.now();
        renderHud();
      },
      HUD_THROTTLE_MS - (now - lastHudRenderAt)
    );
  }
}

function mapToLatLon(x: number, y: number): { lat: number; lon: number } {
  const mw = Math.max(1, options.map.graph.width);
  const mh = Math.max(1, options.map.graph.height);
  return {
    lon: (x / mw) * 360 - 180,
    lat: 90 - (y / mh) * 180
  };
}

function sphereDistDeg(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLon = ((bLon - aLon) * Math.PI) / 180;
  const rA = (aLat * Math.PI) / 180;
  const rB = (bLat * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rA) * Math.cos(rB) * Math.sin(dLon / 2) ** 2;
  return 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Build a fast pixel -> pack cell lookup raster once per globe session (antimeridian wrap-safe) */
function buildCellLookup(): Int32Array {
  const out = new Int32Array(texW * texH);
  const points = pack.cells.p;
  const mw = Math.max(1, options.map.graph.width);
  const mh = Math.max(1, options.map.graph.height);
  const gxCount = isCompact ? 32 : 64;
  const gyCount = isCompact ? 16 : 32;
  const buckets: number[][] = Array.from({ length: gxCount * gyCount }, () => []);
  for (let i = 0; i < points.length; i++) {
    const gx = Math.max(0, Math.min(gxCount - 1, Math.floor((points[i][0] / mw) * gxCount)));
    const gy = Math.max(0, Math.min(gyCount - 1, Math.floor((points[i][1] / mh) * gyCount)));
    buckets[gy * gxCount + gx].push(i);
  }
  for (let y = 0; y < texH; y++) {
    const my = ((y + 0.5) / texH) * mh;
    const gy0 = Math.max(0, Math.min(gyCount - 1, Math.floor((my / mh) * gyCount)));
    for (let x = 0; x < texW; x++) {
      const mx = ((x + 0.5) / texW) * mw;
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
              const absDx = Math.abs(points[id][0] - mx);
              const ddx = Math.min(absDx, mw - absDx);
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
      out[y * texW + x] = best;
    }
  }
  return out;
}

/** Update live 3D capital beacons and spherical great-circle trade/war arcs only when realm war state changes */
function syncBeaconsAndArcs(s: SimWorldSummary): void {
  if (!globe) return;
  const warKey = s.topRealms.map(r => `${r.id}:${r.atWar ? 1 : 0}`).join(",");
  if (warKey === lastArcKey) return;
  lastArcKey = warKey;

  const warByState = new Map<number, boolean>();
  for (const r of s.topRealms) warByState.set(r.id, r.atWar);

  const capitals = pack.burgs.filter(b => b?.i && !b.removed && b.capital).slice(0, 28);
  const beacons: GlobeBeacon[] = [];
  const capCoords: Array<{ state: number; lat: number; lon: number; war: boolean }> = [];

  for (const b of capitals) {
    const ll = mapToLatLon(b.x, b.y);
    const war = warByState.get(b.state ?? 0) ?? false;
    capCoords.push({ state: b.state ?? 0, lat: ll.lat, lon: ll.lon, war });
    beacons.push({
      lat: ll.lat,
      lon: ll.lon,
      color: war ? 0xff4c3b : 0xffd166,
      scale: war ? 1.35 : 0.95
    });
  }
  globe.setBeacons(beacons);

  const arcs: GlobeArc[] = [];
  for (let i = 0; i < capCoords.length; i++) {
    const a = capCoords[i];
    let bestIdx = -1;
    let bestDist = Infinity;
    for (let j = 0; j < capCoords.length; j++) {
      if (i === j) continue;
      const b = capCoords[j];
      const d = sphereDistDeg(a.lat, a.lon, b.lat, b.lon);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = j;
      }
    }
    if (bestIdx >= 0 && arcs.length < 24) {
      const b = capCoords[bestIdx];
      const isWar = a.war && b.war;
      arcs.push({
        fromLat: a.lat,
        fromLon: a.lon,
        toLat: b.lat,
        toLon: b.lon,
        color: isWar ? 0xff4433 : 0x58c4ff,
        war: isWar
      });
    }
  }
  globe.setArcs(arcs);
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
  lastOverlayVersion = -1;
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
      if (msg.arrays.version !== undefined) lastOverlayVersion = msg.arrays.version;
      paintOverlay(msg.arrays);
      return;
    }
    if ("summary" in msg && msg.summary) {
      summary = msg.summary;
      globe?.setSolarDay(summary.dayOfYear);
      syncBeaconsAndArcs(summary);
      scheduleHudRender(msg.type === "ready");
      if (summary.overlayVersion !== lastOverlayVersion) {
        send({ type: "overlay" });
      }
    }
  };

  send({ type: "initWorld", world: buildSimWorldInit("living-globe") });
  // Start the living world immediately at 1× so history unfolds on open
  send({ type: "setSpeed", speed: 1 });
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
  const h = 48;
  const maxPop = Math.max(1, ...history.map(p => p.totalPop));
  const maxR = Math.max(1, ...history.map(p => p.livingRealms));
  const line = (fn: (p: SimHistoryPoint) => number, max: number) =>
    history
      .map((p, i) => `${((i / (history.length - 1)) * w).toFixed(1)},${(h - (fn(p) / max) * (h - 6) - 3).toFixed(1)}`)
      .join(" ");
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="width:100%;height:${h}px;background:rgba(0,0,0,.05);border:1px solid var(--dark-solid,#5d4651)">
    <polyline fill="none" stroke="#2c7a4b" stroke-width="1.5" points="${line(p => p.totalPop, maxPop)}" />
    <polyline fill="none" stroke="#2b5fa8" stroke-width="1.5" points="${line(p => p.livingRealms, maxR)}" />
  </svg>`;
}

function renderHud(): void {
  const hud = findEl("lgHudLayer");
  if (!hud || !summary) return;
  const active = document.activeElement as HTMLInputElement | null;
  const keepFilterFocus = active?.dataset?.role === "filter";
  const caret = keepFilterFocus ? active.selectionStart : null;
  const prevRealmsScroll = hud.querySelector<HTMLElement>('[data-scroll="realms"]')?.scrollTop ?? 0;
  const prevChronScroll = hud.querySelector<HTMLElement>('[data-scroll="chronicle"]')?.scrollTop ?? 0;

  const s = summary;
  const season = seasonName(s.dayOfYear);
  const events = s.recentEvents.filter(
    e => !filterText || e.text.toLowerCase().includes(filterText) || e.kind.toLowerCase().includes(filterText)
  );
  const latestEvent = s.recentEvents[s.recentEvents.length - 1];
  const peopleList = DEFAULT_PEOPLES.filter(p => p.category !== "rare_individual")
    .slice(0, 6)
    .map(p => p.plural)
    .join(", ");

  const drawerStyle = isCompact
    ? "position:fixed;left:6px;right:6px;bottom:52px;max-height:52vh;z-index:25;display:flex;flex-direction:column;overflow:hidden;font-size:11px"
    : "position:fixed;top:48px;right:8px;bottom:8px;width:290px;z-index:25;display:flex;flex-direction:column;overflow:hidden;font-size:11px";

  hud.innerHTML = /* html */ `
    <div style="position:fixed;top:6px;left:6px;right:6px;display:flex;align-items:stretch;gap:6px;flex-wrap:wrap;pointer-events:none;z-index:20">
      <div class="lg-panel" style="pointer-events:auto;display:flex;align-items:center;gap:8px;padding:3px 8px;max-width:100%;overflow-x:auto">
        <strong style="white-space:nowrap">${isCompact ? `Yr ${s.year}` : `${options.map.lore?.name || "Living World"} — Yr ${s.year}`}</strong>
        <span style="opacity:.78;white-space:nowrap">${season}${isCompact ? "" : ` (d${s.dayOfYear})`}</span>
        <span style="display:flex;gap:2px">
          ${([0, 1, 5, 20] as SimSpeed[])
            .map(
              sp =>
                `<button class="lg-btn ${s.speed === sp ? "lg-active" : ""}" data-speed="${sp}">${sp === 0 ? "Pause" : `${sp}×`}</button>`
            )
            .join("")}
          <button class="lg-btn" data-step="365">+1y</button>
          ${isCompact ? "" : `<button class="lg-btn" data-step="3650">+10y</button>`}
        </span>
      </div>

      <div class="lg-panel" style="pointer-events:auto;display:flex;align-items:center;gap:2px;padding:3px;margin-left:auto">
        <button class="lg-btn ${drawerOpen ? "lg-active" : ""}" data-action="drawer">${drawerOpen ? "Hide" : "Info"}</button>
        <button class="lg-btn" data-action="close">Exit</button>
      </div>
    </div>

    ${latestEvent ? `<div class="lg-ticker"><b>Yr ${latestEvent.year}:</b> ${latestEvent.text}</div>` : ""}

    <div class="lg-panel" style="position:fixed;bottom:6px;left:6px;${isCompact ? "right:6px;" : "max-width:540px;"}z-index:20;display:flex;flex-direction:column;gap:4px;padding:4px 6px">
      <div style="display:flex;gap:2px;overflow-x:auto;align-items:center">
        ${(
          [
            ["none", "Earth"],
            ["race", "Peoples"],
            ["resources", "Soil"],
            ["war", "War"],
            ["plague", "Blight"],
            ["population", "Lights"]
          ] as [GlobeOverlayMode, string][]
        )
          .map(
            ([id, label]) =>
              `<button class="lg-btn ${overlayMode === id ? "lg-active" : ""}" data-overlay="${id}" style="white-space:nowrap">${label}</button>`
          )
          .join("")}
        <button class="lg-btn ${autoRotate ? "lg-active" : ""}" data-action="spin" style="white-space:nowrap">Spin</button>
        <button class="lg-btn" data-action="resetCam" style="white-space:nowrap">Center</button>
      </div>
      ${
        isCompact
          ? ""
          : `<div style="display:flex;gap:10px;align-items:center;font-size:11px;flex-wrap:wrap">
              <label>Clouds <input type="range" data-slider="clouds" min="0" max="1" step="0.02" value="${clouds}" style="width:68px" /></label>
              <label>Atmo <input type="range" data-slider="atmo" min="0" max="2" step="0.05" value="${atmosphere}" style="width:68px" /></label>
              <label>Relief <input type="range" data-slider="relief" min="0" max="0.1" step="0.005" value="${relief}" style="width:68px" /></label>
            </div>`
      }
    </div>

    ${
      drawerOpen
        ? `<div class="lg-panel" style="${drawerStyle}">
          <div class="lg-titlebar">World Inspector</div>
          <div style="padding:8px;display:flex;flex-direction:column;gap:8px;overflow:auto;flex:1">
            <div style="display:flex;gap:2px;align-items:center;flex-wrap:wrap">
              <span style="margin-right:4px">Mode:</span>
              ${(["observer", "sandbox", "ruler"] as SimMode[])
                .map(m => `<button class="lg-btn ${s.mode === m ? "lg-active" : ""}" data-mode="${m}">${m}</button>`)
                .join("")}
            </div>

            <div class="lg-box" style="display:grid;grid-template-columns:repeat(2,1fr);gap:3px 6px">
              <div>Population: <b>${s.totalPop}</b></div>
              <div>Realms: <b>${s.livingRealms}/${s.totalRealms}</b></div>
              <div>Active Wars: <b>${s.atWarCount}</b></div>
              <div>Avg Tech: <b>${s.avgTech}</b></div>
              <div>Blight Cells: <b>${s.activeBlightCells}</b></div>
              <div>Monsters: <b>${s.monsters}</b></div>
              <div>Artifacts: <b>${s.artifacts}</b></div>
              <div>Quests: <b>${s.quests}</b></div>
            </div>

            <div class="lg-box">
              <div style="font-weight:bold;margin-bottom:2px">Selected Region</div>
              <div>Lat ${selectedLatLon.lat.toFixed(1)}°, Lon ${selectedLatLon.lon.toFixed(1)}° · Cell #${selectedCell}</div>
              <div style="opacity:.75">Elev: ${pack.cells.h[selectedCell] ?? 0} · ${peopleList}</div>
            </div>

            <div>
              <div style="font-weight:bold;margin-bottom:3px">God Tools</div>
              <div style="display:flex;gap:2px;flex-wrap:wrap">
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
              <div style="font-weight:bold;margin-bottom:3px">Realms</div>
              <div data-scroll="realms" style="display:flex;flex-direction:column;gap:3px;max-height:130px;overflow:auto">
                ${s.topRealms
                  .map(
                    r => `<div class="lg-box">
                      <div><b>${r.name}</b> · <i>${r.stance}</i> · ${r.cells}c · T${r.techLevel}${r.atWar ? " [War]" : ""}</div>
                      <div style="font-size:10px;opacity:.8">${r.decision}</div>
                    </div>`
                  )
                  .join("")}
              </div>
            </div>

            <div style="display:flex;flex-direction:column;gap:3px;flex:1;min-height:80px">
              <div style="display:flex;gap:4px;align-items:center">
                <b>Chronicle</b>
                <input data-role="filter" placeholder="Filter..." value="${filterText}" style="flex:1;font-size:11px;padding:2px 4px" />
              </div>
              <div data-scroll="chronicle" class="lg-box" style="overflow:auto;max-height:120px">
                ${events.map(e => `<div><b>Yr ${e.year}</b> [${e.kind}] ${e.text}</div>`).join("") || "<i>No events yet</i>"}
              </div>
            </div>

            <div style="display:flex;gap:4px">
              <button class="lg-btn" data-action="export" style="flex:1">Export .sim</button>
              <button class="lg-btn" data-action="import" style="flex:1">Import .sim</button>
            </div>
          </div>
        </div>`
        : ""
    }
  `;

  if (prevRealmsScroll) {
    const rEl = hud.querySelector<HTMLElement>('[data-scroll="realms"]');
    if (rEl) rEl.scrollTop = prevRealmsScroll;
  }
  if (prevChronScroll) {
    const cEl = hud.querySelector<HTMLElement>('[data-scroll="chronicle"]');
    if (cEl) cEl.scrollTop = prevChronScroll;
  }
  if (keepFilterFocus) {
    const input = hud.querySelector<HTMLInputElement>('input[data-role="filter"]');
    if (input) {
      input.focus();
      if (caret !== null) input.setSelectionRange(caret, caret);
    }
  }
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
      scheduleHudRender(true);
    } else if (btn.dataset.action === "drawer") {
      drawerOpen = !drawerOpen;
      scheduleHudRender(true);
    } else if (btn.dataset.action === "spin") {
      autoRotate = !autoRotate;
      globe?.setAutoRotate(autoRotate);
      scheduleHudRender(true);
    } else if (btn.dataset.action === "resetCam") {
      globe?.resetCamera();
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
      scheduleHudRender(true);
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
  if (hudPendingTimer !== null) {
    clearTimeout(hudPendingTimer);
    hudPendingTimer = null;
  }
  globe?.dispose();
  globe = null;
  worker?.terminate();
  worker = null;
  root?.remove();
  root = null;
  cellLookup = null;
  overlayRGBA = null;
  summary = null;
  lastArcKey = "";
  lastOverlayVersion = -1;
}

function open(): void {
  if (root) return;
  if (!pack.cells?.p?.length) {
    toast("Generate a map first before opening the Living Globe", "warn");
    return;
  }

  isCompact = window.innerWidth < 820 || window.matchMedia?.("(pointer: coarse)").matches;
  texW = isCompact ? 256 : 512;
  texH = isCompact ? 128 : 256;
  drawerOpen = !isCompact;
  lastArcKey = "";

  root = document.createElement("div");
  root.id = ROOT_ID;
  root.style.cssText =
    "position:fixed;inset:0;z-index:900;background:#02040a;color:#333333;font-family:var(--sans-serif,Helvetica,Arial,sans-serif)";
  root.innerHTML = /* html */ `
    <style>
      .lg-panel { background-color: var(--bg-dialogs, #ffffff); color: #333333; border: 1px solid var(--dark-solid, #5d4651); font-family: var(--sans-serif, Helvetica, Arial, sans-serif); font-size: 12px; }
      .lg-titlebar { padding: 4px 8px; background: var(--header, #5d4651); color: #ffffff; font-weight: bold; font-size: 12px; border-bottom: 1px solid var(--dark-solid, #5d4651); }
      .lg-box { background-color: var(--bg-main, #f6f6f6); border: 1px solid rgba(0,0,0,0.18); padding: 4px 6px; }
      .lg-btn { background-color: var(--bg-main, #f6f6f6); color: #333333; border: 1px solid var(--dark-solid, #5d4651); border-radius: 0; padding: ${isCompact ? "4px 8px" : "2px 6px"}; font-family: inherit; font-size: ${isCompact ? "12px" : "11px"}; cursor: pointer; touch-action: manipulation; }
      .lg-btn:hover { background-color: var(--header-active, #5d4651); color: #ffffff; }
      .lg-btn.lg-active { background-color: var(--header, #5d4651); color: #ffffff; font-weight: bold; }
      .lg-ticker { position:fixed; top:${isCompact ? "42px" : "40px"}; left:50%; transform:translateX(-50%); max-width:92vw; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; background-color: var(--bg-dialogs, #ffffff); border:1px solid var(--dark-solid, #5d4651); color:#333333; padding:2px 8px; font-size:11px; z-index:19; pointer-events:none; }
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
  overlayRGBA = new Uint8Array(texW * texH * 4);
  const terrainRGBA = bakeGlobeDataTexture(
    texW,
    texH,
    options.map.graph.width,
    options.map.graph.height,
    pack.cells.h,
    pack.cells.p,
    temps,
    precs
  );

  globe = new LivingGlobeRenderer(canvas, {
    dataWidth: texW,
    dataHeight: texH,
    terrainRGBA,
    onClick: hit => {
      selectedLatLon = { lat: hit.lat, lon: hit.lon };
      if (cellLookup) {
        const px = Math.max(0, Math.min(texW - 1, Math.floor(hit.u * texW)));
        const py = Math.max(0, Math.min(texH - 1, Math.floor((1 - hit.v) * texH)));
        selectedCell = cellLookup[py * texW + px];
      }
      renderHud();
    }
  });

  initWorker();
}

export const GlobeView = { open, close };
