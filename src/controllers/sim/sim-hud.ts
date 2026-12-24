import type { SimMode, SimSpeed } from "@/model/sim/sim-types";
import type { SimHistoryPoint, SimOverlayMode, SimWorldSnapshot, SimWorldSummary } from "@/model/sim/sim-world";
import { clearSimOverlay, drawSimOverlay } from "@/renderers/draw-sim-overlay";
import { Dialog } from "@/ui/dialog/dialog";
import { toast } from "@/ui/toasts";
import { findEl } from "@/utils/node-utils";
import type { SimOverlayArrays, SimWorkerIn, SimWorkerOut } from "@/workers/sim-protocol";

const DIALOG_ID = "livingWorldSimHud";
const OVERLAY_ID = "simOverlayCanvas";

let worker: Worker | null = null;
let lastSummary: SimWorldSummary | null = null;
let rootEl: HTMLElement | null = null;
let filterText = "";
let overlayMode: SimOverlayMode = "none";

function send(msg: SimWorkerIn): void {
  worker?.postMessage(msg);
}

function getOrCreateOverlayCanvas(): HTMLCanvasElement {
  let canvas = findEl(OVERLAY_ID) as HTMLCanvasElement | null;
  if (!canvas) {
    canvas = document.createElement("canvas");
    canvas.id = OVERLAY_ID;
    canvas.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:2;";
    document.body.appendChild(canvas);
  }
  return canvas;
}

function removeOverlayCanvas(): void {
  const canvas = findEl(OVERLAY_ID) as HTMLCanvasElement | null;
  if (canvas) {
    clearSimOverlay(canvas);
    canvas.remove();
  }
}

function paintOverlay(arrays: SimOverlayArrays): void {
  if (overlayMode === "none") {
    removeOverlayCanvas();
    return;
  }
  const canvas = getOrCreateOverlayCanvas();
  drawSimOverlay(
    canvas,
    {
      mode: overlayMode,
      points: pack.cells.p,
      heights: pack.cells.h,
      dominantPeople: arrays.dominantPeople,
      soilFertility: arrays.soilFertility,
      plagueLoad: arrays.plagueLoad,
      devastation: arrays.devastation,
      cellPop: arrays.cellPop
    },
    options.map.graph.width,
    options.map.graph.height
  );
}

function ensureWorker(): Worker {
  if (worker) return worker;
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
      lastSummary = msg.summary;
      render();
      if (overlayMode !== "none") send({ type: "overlay" });
    }
  };
  initFromCurrentMap();
  return worker;
}

function initFromCurrentMap(): void {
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
      seed: options.map.seed || "living-world",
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
  a.download = `${options.map.seed || "world"}-year-${snap.engine.state.startYear + Math.floor(snap.engine.state.day / 365)}.sim.json`;
  a.click();
  URL.revokeObjectURL(url);
  toast("Simulation snapshot exported", "success");
}

function renderChart(history: readonly SimHistoryPoint[]): string {
  if (history.length < 2)
    return `<div style="opacity:.6;font-size:11px">Run a few years to populate history chart.</div>`;
  const w = 320;
  const h = 64;
  const maxPop = Math.max(1, ...history.map(p => p.totalPop));
  const maxR = Math.max(1, ...history.map(p => p.livingRealms));
  const pts = (fn: (p: SimHistoryPoint) => number, max: number) =>
    history
      .map((p, i) => `${((i / (history.length - 1)) * w).toFixed(1)},${(h - (fn(p) / max) * (h - 6) - 3).toFixed(1)}`)
      .join(" ");

  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="width:100%;height:${h}px;background:#1116;border-radius:4px">
    <polyline fill="none" stroke="#5ec289" stroke-width="1.5" points="${pts(p => p.totalPop, maxPop)}" />
    <polyline fill="none" stroke="#6aa5f8" stroke-width="1.5" points="${pts(p => p.livingRealms, maxR)}" />
  </svg>
  <div style="display:flex;justify-content:space-between;font-size:10px;opacity:.7">
    <span>Yr ${history[0].year}</span>
    <span style="color:#5ec289">Pop (max ${maxPop.toFixed(0)})</span>
    <span style="color:#6aa5f8">Realms (max ${maxR})</span>
    <span>Yr ${history[history.length - 1].year}</span>
  </div>`;
}

function render(): void {
  if (!rootEl) return;
  const s = lastSummary;
  if (!s) {
    rootEl.innerHTML = `<div style="padding:8px">Initializing living world worker…</div>`;
    return;
  }

  const events = s.recentEvents.filter(
    e => !filterText || e.text.toLowerCase().includes(filterText) || e.kind.toLowerCase().includes(filterText)
  );

  rootEl.innerHTML = /* html */ `
    <div style="display:flex;flex-direction:column;gap:8px;font-size:12px">
      <div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center">
        <strong>Year ${s.year}</strong> (d${s.dayOfYear})
        <span style="margin-left:auto;display:flex;gap:3px">
          ${([0, 1, 5, 20, 100] as SimSpeed[])
            .map(
              sp =>
                `<button data-speed="${sp}" style="font-weight:${s.speed === sp ? 700 : 400}">${sp === 0 ? "Pause" : `${sp}×`}</button>`
            )
            .join("")}
          <button data-step="30">+1m</button>
          <button data-step="365">+1y</button>
          <button data-step="3650">+10y</button>
        </span>
      </div>

      <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
        <span>Mode:</span>
        ${(["observer", "sandbox", "ruler"] as SimMode[])
          .map(m => `<button data-mode="${m}" style="font-weight:${s.mode === m ? 700 : 400}">${m}</button>`)
          .join("")}
        <button data-action="export" style="margin-left:auto">Export .sim</button>
        <button data-action="import">Import .sim</button>
        <button data-action="reset">Reset</button>
      </div>

      <div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap">
        <span style="opacity:.75">Overlay:</span>
        ${(["none", "race", "resources", "war", "plague", "population"] as SimOverlayMode[])
          .map(
            om => `<button data-overlay="${om}" style="font-weight:${overlayMode === om ? 700 : 400}">${om}</button>`
          )
          .join("")}
      </div>

      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:4px;background:#0002;padding:6px;border-radius:4px">
        <div>Pop: <b>${s.totalPop}</b></div>
        <div>Realms: <b>${s.livingRealms}/${s.totalRealms}</b></div>
        <div>Wars: <b>${s.atWarCount}</b></div>
        <div>Avg Tech: <b>${s.avgTech}</b></div>
        <div>Blight: <b>${s.activeBlightCells}</b></div>
        <div>Monsters: <b>${s.monsters}</b></div>
        <div>Artifacts: <b>${s.artifacts}</b></div>
        <div>Quests: <b>${s.quests}</b></div>
      </div>

      ${renderChart(s.history)}

      <div style="display:flex;gap:4px;flex-wrap:wrap">
        <span style="opacity:.75;align-self:center">God Tools:</span>
        <button data-god="wildfire">Wildfire</button>
        <button data-god="drought">Drought</button>
        <button data-god="flood">Flood</button>
        <button data-god="quake">Quake</button>
        <button data-god="volcano">Volcano</button>
        <button data-god="blight">Blight</button>
        <button data-god="dragon">Dragon</button>
        <button data-god="sloth_wraith">Sloth-Wraith</button>
        <button data-god="quest">Quest</button>
      </div>

      <div>
        <div style="font-weight:600;margin-bottom:2px">Top Realms & AI Inspector ("Why did they do that?")</div>
        <div style="max-height:140px;overflow:auto;display:flex;flex-direction:column;gap:4px">
          ${s.topRealms
            .map(
              r => `<div style="border:1px solid #8883;padding:4px 6px;border-radius:3px">
                <div><b>${r.name}</b> · <i>${r.stance}</i> · ${r.cells} cells · Tech ${r.techLevel} · Stab ${r.stability}${r.atWar ? " · ⚔" : ""}</div>
                <div style="font-size:10px;opacity:.8">${r.decision}</div>
              </div>`
            )
            .join("")}
        </div>
      </div>

      <div>
        <div style="display:flex;gap:6px;align-items:center;margin-bottom:2px">
          <span style="font-weight:600">Chronicle</span>
          <input data-role="filter" placeholder="Search events…" value="${filterText}" style="flex:1;font-size:11px;padding:2px 4px" />
        </div>
        <div style="max-height:110px;overflow:auto;font-size:11px;background:#0002;padding:4px 6px;border-radius:3px">
          ${events.map(e => `<div><b>Yr ${e.year}</b> [${e.kind}] ${e.text}</div>`).join("") || "<i>No matching events</i>"}
        </div>
      </div>
    </div>
  `;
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
      if (parsed.version !== 1) return toast("Unsupported .sim snapshot version", "error");
      send({ type: "restoreWorld", snapshot: parsed });
      toast("Simulation snapshot restored", "success");
    } catch {
      toast("Failed to read .sim snapshot", "error");
    }
  };
  input.click();
}

function wireEvents(el: HTMLElement): void {
  el.onclick = ev => {
    const btn = (ev.target as HTMLElement).closest("button");
    if (!btn) return;
    if (btn.dataset.speed !== undefined) send({ type: "setSpeed", speed: Number(btn.dataset.speed) as SimSpeed });
    else if (btn.dataset.step !== undefined) send({ type: "step", days: Number(btn.dataset.step) });
    else if (btn.dataset.mode !== undefined) send({ type: "setMode", mode: btn.dataset.mode as SimMode });
    else if (btn.dataset.overlay !== undefined) {
      overlayMode = btn.dataset.overlay as SimOverlayMode;
      render();
      if (overlayMode === "none") removeOverlayCanvas();
      else send({ type: "overlay" });
    } else if (btn.dataset.action === "export") send({ type: "worldSnapshot" });
    else if (btn.dataset.action === "import") importSnapshot();
    else if (btn.dataset.action === "reset") initFromCurrentMap();
    else if (btn.dataset.god) {
      const g = btn.dataset.god;
      if (g === "blight") send({ type: "command", commandType: "blight" });
      else if (g === "dragon" || g === "sloth_wraith")
        send({ type: "command", commandType: "spawn_monster", payload: { kind: g } });
      else if (g === "quest") send({ type: "command", commandType: "spawn_quest" });
      else send({ type: "command", commandType: "disaster", payload: { kind: g } });
      send({ type: "step", days: 1 });
    }
  };
  el.oninput = ev => {
    const input = ev.target as HTMLInputElement;
    if (input.dataset.role === "filter") {
      filterText = input.value.toLowerCase();
      render();
    }
  };
}

function open(): void {
  ensureWorker();
  let container = findEl(DIALOG_ID);
  if (!container) {
    container = document.createElement("div");
    container.id = DIALOG_ID;
    document.body.appendChild(container);
  }
  rootEl = container;
  wireEvents(container);
  render();

  Dialog.open(DIALOG_ID, {
    title: "Living World Simulator",
    width: "34em",
    onClose: () => {
      send({ type: "setSpeed", speed: 0 });
      removeOverlayCanvas();
      overlayMode = "none";
      rootEl = null;
    }
  });
}

export const SimHud = { open };
