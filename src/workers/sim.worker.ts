import { SimEngine } from "@/model/sim/sim-engine";
import type { SimSpeed } from "@/model/sim/sim-types";
import { SimWorld } from "@/model/sim/sim-world";
import type { SimWorkerIn, SimWorkerOut } from "./sim-protocol";

const TICK_INTERVAL_MS = 50; // 20 Hz max UI diff rate while running

let engine: SimEngine | null = null;
let world: SimWorld | null = null;
let timer: ReturnType<typeof setInterval> | null = null;

function post(msg: SimWorkerOut): void {
  self.postMessage(msg);
}

function stopLoop(): void {
  if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }
}

function activeEngine(): SimEngine | null {
  return world?.engine ?? engine;
}

function startLoop(speed: SimSpeed): void {
  stopLoop();
  const eng = activeEngine();
  if (!eng || speed === 0) return;
  const daysPerTick = speed;
  timer = setInterval(() => {
    const cur = activeEngine();
    if (!cur) return;
    const diff = world ? world.step(daysPerTick) : cur.step(daysPerTick);
    post({ type: "diff", diff, summary: world?.getSummary() });
  }, TICK_INTERVAL_MS);
}

self.onmessage = (event: MessageEvent<SimWorkerIn>) => {
  const msg = event.data;
  try {
    switch (msg.type) {
      case "init":
        stopLoop();
        world = null;
        engine = new SimEngine(msg.seed, msg.startYear);
        post({ type: "ready", diff: engine.buildDiff() });
        break;
      case "initWorld": {
        stopLoop();
        const w = msg.world;
        world = new SimWorld(
          w.seed,
          {
            heights: Uint8Array.from(w.heights),
            rivers: Uint16Array.from(w.rivers),
            flux: Uint16Array.from(w.flux),
            temps: Int8Array.from(w.temps),
            precs: Uint8Array.from(w.precs),
            neighbors: w.neighbors
          },
          Float32Array.from(w.initialPop),
          w.realms,
          w.settlements,
          w.startYear
        );
        engine = null;
        post({ type: "ready", diff: world.engine.buildDiff(), summary: world.getSummary() });
        break;
      }
      case "setSpeed": {
        const eng = activeEngine();
        if (!eng) return post({ type: "error", message: "Simulation not initialized" });
        eng.setSpeed(msg.speed);
        startLoop(msg.speed);
        post({ type: "diff", diff: eng.buildDiff(), summary: world?.getSummary() });
        break;
      }
      case "setMode": {
        const eng = activeEngine();
        if (!eng) return post({ type: "error", message: "Simulation not initialized" });
        eng.setMode(msg.mode);
        post({ type: "diff", diff: eng.buildDiff(), summary: world?.getSummary() });
        break;
      }
      case "step": {
        const eng = activeEngine();
        if (!eng) return post({ type: "error", message: "Simulation not initialized" });
        const diff = world ? world.step(msg.days ?? 1) : eng.step(msg.days ?? 1);
        post({ type: "diff", diff, summary: world?.getSummary() });
        break;
      }
      case "command": {
        const eng = activeEngine();
        if (!eng) return post({ type: "error", message: "Simulation not initialized" });
        eng.enqueueCommand(msg.commandType, msg.payload, msg.targetDay);
        break;
      }
      case "summary":
        if (!world) return post({ type: "error", message: "SimWorld not initialized" });
        post({ type: "summary", summary: world.getSummary() });
        break;
      case "overlay":
        if (!world) return post({ type: "error", message: "SimWorld not initialized" });
        post({
          type: "overlay",
          arrays: {
            dominantPeople: new Uint16Array(world.cells.dominantPeople),
            soilFertility: new Uint8Array(world.cells.soilFertility),
            plagueLoad: new Uint8Array(world.cells.plagueLoad),
            devastation: new Uint8Array(world.cells.devastation),
            cellPop: new Float32Array(world.demographics.cellPop)
          }
        });
        break;
      case "snapshot": {
        const eng = activeEngine();
        if (!eng) return post({ type: "error", message: "Simulation not initialized" });
        post({ type: "snapshot", snapshot: eng.snapshot() });
        break;
      }
      case "restore": {
        const eng = activeEngine();
        if (!eng) return post({ type: "error", message: "Simulation not initialized" });
        stopLoop();
        eng.restore(msg.snapshot);
        startLoop(eng.getState().speed);
        post({ type: "diff", diff: eng.buildDiff(), summary: world?.getSummary() });
        break;
      }
      case "worldSnapshot":
        if (!world) return post({ type: "error", message: "SimWorld not initialized" });
        post({ type: "worldSnapshot", snapshot: world.snapshot() });
        break;
      case "restoreWorld":
        if (!world) return post({ type: "error", message: "SimWorld not initialized" });
        stopLoop();
        world.restore(msg.snapshot);
        startLoop(world.engine.getState().speed);
        post({ type: "diff", diff: world.engine.buildDiff(), summary: world.getSummary() });
        break;
    }
  } catch (error) {
    post({ type: "error", message: error instanceof Error ? error.message : String(error) });
  }
};
