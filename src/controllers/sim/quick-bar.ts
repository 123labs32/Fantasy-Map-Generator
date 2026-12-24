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
      bottom: max(6px, env(safe-area-inset-bottom));
      left: 50%;
      transform: translateX(-50%);
      z-index: 45;
      display: inline-flex;
      align-items: stretch;
      background-color: var(--bg-dialogs, #ffffff);
      border: 1px solid var(--dark-solid, #5d4651);
      font-family: var(--sans-serif, Helvetica, Arial, sans-serif);
      font-size: 12px;
      user-select: none;
    }
    #${BAR_ID} button {
      border: none;
      border-right: 1px solid var(--dark-solid, #5d4651);
      border-radius: 0;
      background-color: var(--bg-main, #f6f6f6);
      color: #333333;
      padding: 5px 12px;
      font-family: inherit;
      font-size: 1em;
      font-weight: bold;
      white-space: nowrap;
      cursor: pointer;
      touch-action: manipulation;
    }
    #${BAR_ID} button:last-child {
      border-right: none;
    }
    #${BAR_ID} button:hover {
      background-color: var(--header-active, #5d4651);
      color: #ffffff;
    }
    #${BAR_ID} button.lw-active {
      background-color: var(--header, #5d4651);
      color: #ffffff;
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
    btn.classList.toggle("lw-active", enabled);
    btn.textContent = enabled ? "Fast: On" : "Fast";
  }
}

/** Mount a native-themed toolbar for Globe, Living World Sim, and Fast Mode */
function mount(): void {
  if (findEl(BAR_ID)) return;
  injectStyles();

  const bar = document.createElement("div");
  bar.id = BAR_ID;
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", "Living Fantasy World Simulator");
  bar.innerHTML = /* html */ `
    <button id="lwQuickGlobe" type="button">Globe</button>
    <button id="lwQuickSim" type="button">Living World</button>
    <button id="lwQuickFast" type="button">Fast</button>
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
