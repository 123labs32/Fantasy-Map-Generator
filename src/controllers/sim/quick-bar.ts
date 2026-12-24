import { findEl } from "@/utils/node-utils";

const BAR_ID = "livingWorldQuickBar";
const STYLE_ID = "livingWorldQuickStyle";
const FAST_CLASS = "lw-fast-mode";

let fastMode = false;

function isMobileDevice(): boolean {
  return Boolean(window.matchMedia?.("(pointer: coarse)").matches || window.innerWidth < 820);
}

function injectStyles(): void {
  if (findEl(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = /* css */ `
    #${BAR_ID} {
      position: fixed;
      bottom: max(12px, env(safe-area-inset-bottom));
      left: 50%;
      transform: translateX(-50%);
      z-index: 45;
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 6px 8px;
      background: rgba(12, 18, 30, 0.9);
      border: 1px solid rgba(130, 185, 255, 0.35);
      border-radius: 999px;
      box-shadow: 0 6px 22px rgba(0, 0, 0, 0.45);
      font-family: system-ui, sans-serif;
      max-width: 96vw;
    }
    #${BAR_ID} button {
      border: 1px solid rgba(255, 255, 255, 0.18);
      background: rgba(255, 255, 255, 0.08);
      color: #eef4ff;
      border-radius: 999px;
      padding: 7px 12px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
      touch-action: manipulation;
    }
    #${BAR_ID} button.lw-primary {
      background: linear-gradient(135deg, #2563eb, #0ea5e9);
      border-color: rgba(180, 225, 255, 0.65);
    }
    #${BAR_ID} button.lw-fast-on {
      background: rgba(245, 158, 11, 0.32);
      border-color: rgba(251, 191, 36, 0.7);
      color: #fde68a;
    }
    /* Fast Mode: strip expensive SVG filters that stall mobile WebViews */
    html.${FAST_CLASS} #map g,
    html.${FAST_CLASS} #map path,
    html.${FAST_CLASS} #map text,
    html.${FAST_CLASS} #map image {
      filter: none !important;
    }
    html.${FAST_CLASS} #map {
      will-change: transform;
      shape-rendering: optimizeSpeed;
    }
  `;
  document.head.appendChild(style);
}

function setFastMode(enabled: boolean): void {
  fastMode = enabled;
  document.documentElement.classList.toggle(FAST_CLASS, enabled);
  const btn = findEl("lwQuickFast");
  if (btn) {
    btn.classList.toggle("lw-fast-on", enabled);
    btn.textContent = enabled ? "⚡ Fast: ON" : "⚡ Fast";
  }
}

/** Mount the floating Living World / 3D Globe quick-launch pill on app startup */
function mount(): void {
  if (findEl(BAR_ID)) return;
  injectStyles();

  const bar = document.createElement("div");
  bar.id = BAR_ID;
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", "Living Fantasy World Simulator");
  bar.innerHTML = /* html */ `
    <button id="lwQuickGlobe" class="lw-primary" type="button">🌍 3D Globe</button>
    <button id="lwQuickSim" type="button">👑 Living World</button>
    <button id="lwQuickFast" type="button">⚡ Fast</button>
  `;
  document.body.appendChild(bar);

  bar.addEventListener("click", ev => {
    const btn = (ev.target as HTMLElement).closest("button");
    if (!btn) return;
    if (btn.id === "lwQuickGlobe") void import("@/controllers/sim/globe-view").then(m => m.GlobeView.open());
    else if (btn.id === "lwQuickSim") void import("@/controllers/sim/sim-hud").then(m => m.SimHud.open());
    else if (btn.id === "lwQuickFast") setFastMode(!fastMode);
  });

  // Auto-enable Fast Mode on phones/tablets for smooth pan & zoom
  setFastMode(isMobileDevice());
}

export const QuickBar = { mount, setFastMode };
