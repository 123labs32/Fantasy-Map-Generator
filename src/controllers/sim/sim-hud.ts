import type { SimMode, SimSpeed } from "@/model/sim/sim-types";
import type { SimHistoryPoint, SimOverlayMode, SimWorldSnapshot, SimWorldSummary } from "@/model/sim/sim-world";
import { clearSimOverlay, drawSimOverlay } from "@/renderers/draw-sim-overlay";
import { Dialog } from "@/ui/dialog/dialog";
import { toast } from "@/ui/toasts";
import { findEl } from "@/utils/node-utils";
import type { SimOverlayArrays, SimWorkerIn, SimWorkerOut } from "@/workers/sim-protocol";
import { buildSimWorldInit } from "./sim-init-helper";

const DIALOG_ID = "livingWorldSimHud";
const OVERLAY_FO_ID = "simOverlayFO";
const OVERLAY_ID = "simOverlayCanvas";
const HUD_THROTTLE_MS = 250;

let worker: Worker | null = null;
let lastSummary: SimWorldSummary | null = null;
let rootEl: HTMLElement | null = null;
let filterText = "";
let overlayMode: SimOverlayMode = "none";
let lastOverlayVersion = -1;
let lastRenderAt = 0;
let pendingTimer: ReturnType<typeof setTimeout> | null = null;

function send(msg: SimWorkerIn): void {
  worker?.postMessage(msg);
}

function scheduleRender(force = false): void {
  if (!rootEl) return;
  const now = performance.now();
  if (force || now - lastRenderAt >= HUD_THROTTLE_MS) {
    if (pendingTimer !== null) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
    lastRenderAt = now;
    render();
    return;
  }
  if (pendingTimer === null) {
    pendingTimer = setTimeout(
      () => {
        pendingTimer = null;
        lastRenderAt = performance.now();
        render();
      },
      HUD_THROTTLE_MS - (now - lastRenderAt)
    );
  }
}

/** Mount the overlay canvas inside #viewbox via foreignObject so pan/zoom stay 100% locked */
function getOrCreateOverlayCanvas(): HTMLCanvasElement {
  let canvas = findEl(OVERLAY_ID) as HTMLCanvasElement | null;
  if (canvas) return canvas;

  const w = options.map.graph.width;
  const h = options.map.graph.height;
  const viewbox = findEl("viewbox");
  canvas = document.createElement("canvas");
  canvas.id = OVERLAY_ID;
  canvas.style.cssText = "width:100%;height:100%;display:block;pointer-events:none;";

  if (viewbox) {
    const fo = document.createElementNS("http://www.w3.org/2000/svg", "foreignObject");
    fo.id = OVERLAY_FO_ID;
    fo.setAttribute("x", "0");
    fo.setAttribute("y", "0");
    fo.setAttribute("width", String(w));
    fo.setAttribute("height", String(h));
    fo.style.pointerEvents = "none";
    fo.appendChild(canvas);
    viewbox.appendChild(fo);
  } else {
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
  findEl(OVERLAY_FO_ID)?.remove();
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
      lastSummary = msg.summary;
      scheduleRender(msg.type === "ready");
      if (overlayMode !== "none" && msg.summary.overlayVersion !== lastOverlayVersion) {
        send({ type: "overlay" });
      }
    }
  };
  initFromCurrentMap();
  return worker;
}

function initFromCurrentMap(): void {
  lastOverlayVersion = -1;
  send({ type: "initWorld", world: buildSimWorldInit("living-world") });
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
  if (history.length < 2) {
    return `<div style="opacity:.65;font-size:11px">Advance a few years to populate history chart.</div>`;
  }
  const w = 320;
  const h = 64;
  const maxPop = Math.max(1, ...history.map(p => p.totalPop));
  const maxR = Math.max(1, ...history.map(p => p.livingRealms));
  const pts = (fn: (p: SimHistoryPoint) => number, max: number) =>
    history
      .map((p, i) => `${((i / (history.length - 1)) * w).toFixed(1)},${(h - (fn(p) / max) * (h - 6) - 3).toFixed(1)}`)
      .join(" ");

  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="width:100%;height:${h}px;background:rgba(0,0,0,.04);border:1px solid var(--dark-solid,#5d4651)">
    <polyline fill="none" stroke="#2c7a4b" stroke-width="1.5" points="${pts(p => p.totalPop, maxPop)}" />
    <polyline fill="none" stroke="#2b5fa8" stroke-width="1.5" points="${pts(p => p.livingRealms, maxR)}" />
  </svg>
  <div style="display:flex;justify-content:space-between;font-size:10px;opacity:.8">
    <span>Yr ${history[0].year}</span>
    <span style="color:#2c7a4b">Pop (max ${maxPop.toFixed(0)})</span>
    <span style="color:#2b5fa8">Realms (max ${maxR})</span>
    <span>Yr ${history[history.length - 1].year}</span>
  </div>`;
}

function render(): void {
  if (!rootEl) return;
  const s = lastSummary;
  if (!s) {
    rootEl.innerHTML = `<div style="padding:8px">Initializing living world worker...</div>`;
    return;
  }

  const active = document.activeElement as HTMLInputElement | null;
  const keepFilterFocus = active?.dataset?.role === "filter";
  const caret = keepFilterFocus ? active.selectionStart : null;
  const prevRealmsScroll = rootEl.querySelector<HTMLElement>('[data-scroll="realms"]')?.scrollTop ?? 0;
  const prevChronScroll = rootEl.querySelector<HTMLElement>('[data-scroll="chronicle"]')?.scrollTop ?? 0;

  const events = s.recentEvents.filter(
    e => !filterText || e.text.toLowerCase().includes(filterText) || e.kind.toLowerCase().includes(filterText)
  );
  const btnStyle = (activeBtn: boolean) =>
    activeBtn
      ? "background-color:var(--header,#5d4651);color:#fff;border:1px solid var(--dark-solid,#5d4651);font-weight:bold;padding:2px 6px"
      : "background-color:var(--bg-main,#f6f6f6);color:#333;border:1px solid var(--dark-solid,#5d4651);padding:2px 6px";

  rootEl.innerHTML = /* html */ `
    <div style="display:flex;flex-direction:column;gap:8px;font-size:12px;color:#333">
      <div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center">
        <strong>Year ${s.year}</strong> (d${s.dayOfYear})
        <span style="margin-left:auto;display:flex;gap:2px;flex-wrap:wrap">
          ${([0, 1, 5, 20, 100] as SimSpeed[])
            .map(
              sp =>
                `<button data-speed="${sp}" style="${btnStyle(s.speed === sp)}">${sp === 0 ? "Pause" : `${sp}×`}</button>`
            )
            .join("")}
          <button data-step="30" style="${btnStyle(false)}">+1m</button>
          <button data-step="365" style="${btnStyle(false)}">+1y</button>
          <button data-step="3650" style="${btnStyle(false)}">+10y</button>
        </span>
      </div>

      <div style="display:flex;gap:3px;align-items:center;flex-wrap:wrap">
        <span>Mode:</span>
        ${(["observer", "sandbox", "ruler"] as SimMode[])
          .map(m => `<button data-mode="${m}" style="${btnStyle(s.mode === m)}">${m}</button>`)
          .join("")}
        <button data-action="export" style="margin-left:auto;${btnStyle(false)}">Export</button>
        <button data-action="import" style="${btnStyle(false)}">Import</button>
        <button data-action="reset" style="${btnStyle(false)}">Reset</button>
      </div>

      <div style="display:flex;gap:2px;align-items:center;flex-wrap:wrap">
        <span>Overlay:</span>
        ${(["none", "race", "resources", "war", "plague", "population"] as SimOverlayMode[])
          .map(om => `<button data-overlay="${om}" style="${btnStyle(overlayMode === om)}">${om}</button>`)
          .join("")}
      </div>

      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:4px;background:var(--bg-main,#f6f6f6);border:1px solid rgba(0,0,0,.18);padding:5px">
        <div>Pop: <b>${s.totalPop}</b></div>
        <div>Realms: <b>${s.livingRealms}/${s.totalRealms}</b></div>
        <div>Wars: <b>${s.atWarCount}</b></div>
        <div>Tech: <b>${s.avgTech}</b></div>
        <div>Blight: <b>${s.activeBlightCells}</b></div>
        <div>Monsters: <b>${s.monsters}</b></div>
        <div>Artifacts: <b>${s.artifacts}</b></div>
        <div>Quests: <b>${s.quests}</b></div>
      </div>

      ${renderChart(s.history)}

      <div style="display:flex;gap:2px;flex-wrap:wrap;align-items:center">
        <span>God Tools:</span>
        <button data-god="wildfire" style="${btnStyle(false)}">Wildfire</button>
        <button data-god="drought" style="${btnStyle(false)}">Drought</button>
        <button data-god="flood" style="${btnStyle(false)}">Flood</button>
        <button data-god="quake" style="${btnStyle(false)}">Quake</button>
        <button data-god="volcano" style="${btnStyle(false)}">Volcano</button>
        <button data-god="blight" style="${btnStyle(false)}">Blight</button>
        <button data-god="dragon" style="${btnStyle(false)}">Dragon</button>
        <button data-god="sloth_wraith" style="${btnStyle(false)}">Wraith</button>
        <button data-god="quest" style="${btnStyle(false)}">Quest</button>
      </div>

      <div>
        <div style="font-weight:bold;margin-bottom:2px">Top Realms</div>
        <div data-scroll="realms" style="max-height:140px;overflow:auto;display:flex;flex-direction:column;gap:3px">
          ${s.topRealms
            .map(
              r => `<div style="background:var(--bg-main,#f6f6f6);border:1px solid rgba(0,0,0,.18);padding:4px 6px">
                <div><b>${r.name}</b> · <i>${r.stance}</i> · ${r.cells} cells · Tech ${r.techLevel} · Stab ${r.stability}${r.atWar ? " [War]" : ""}</div>
                <div style="font-size:10px;opacity:.8">${r.decision}</div>
              </div>`
            )
            .join("")}
        </div>
      </div>

      <div>
        <div style="display:flex;gap:6px;align-items:center;margin-bottom:2px">
          <span style="font-weight:bold">Chronicle</span>
          <input data-role="filter" placeholder="Search events..." value="${filterText}" style="flex:1;font-size:11px;padding:2px 4px" />
        </div>
        <div data-scroll="chronicle" style="max-height:110px;overflow:auto;font-size:11px;background:var(--bg-main,#f6f6f6);border:1px solid rgba(0,0,0,.18);padding:4px 6px">
          ${events.map(e => `<div><b>Yr ${e.year}</b> [${e.kind}] ${e.text}</div>`).join("") || "<i>No matching events</i>"}
        </div>
      </div>
    </div>
  `;

  if (prevRealmsScroll) {
    const rEl = rootEl.querySelector<HTMLElement>('[data-scroll="realms"]');
    if (rEl) rEl.scrollTop = prevRealmsScroll;
  }
  if (prevChronScroll) {
    const cEl = rootEl.querySelector<HTMLElement>('[data-scroll="chronicle"]');
    if (cEl) cEl.scrollTop = prevChronScroll;
  }
  if (keepFilterFocus) {
    const input = rootEl.querySelector<HTMLInputElement>('input[data-role="filter"]');
    if (input) {
      input.focus();
      if (caret !== null) input.setSelectionRange(caret, caret);
    }
  }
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
      scheduleRender(true);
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
      scheduleRender(true);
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
  scheduleRender(true);

  Dialog.open(DIALOG_ID, {
    title: "Living World Simulator",
    width: "34em",
    onClose: () => {
      if (pendingTimer !== null) {
        clearTimeout(pendingTimer);
        pendingTimer = null;
      }
      send({ type: "setSpeed", speed: 0 });
      removeOverlayCanvas();
      overlayMode = "none";
      rootEl = null;
    }
  });
}

export const SimHud = { open };
