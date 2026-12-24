import { SimEngine } from "@/model/sim/sim-engine";
import type { SimSpeed } from "@/model/sim/sim-types";
import type { SimWorkerIn, SimWorkerOut } from "./sim-protocol";

const TICK_INTERVAL_MS = 50; // 20 Hz max UI diff rate while running

let engine: SimEngine | null = null;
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

function startLoop(speed: SimSpeed): void {
  stopLoop();
  if (!engine || speed === 0) return;
  const daysPerTick = speed;
  timer = setInterval(() => {
    if (!engine) return;
    post({ type: "diff", diff: engine.step(daysPerTick) });
  }, TICK_INTERVAL_MS);
}

self.onmessage = (event: MessageEvent<SimWorkerIn>) => {
  const msg = event.data;
  try {
    switch (msg.type) {
      case "init":
        stopLoop();
        engine = new SimEngine(msg.seed, msg.startYear);
        post({ type: "ready", diff: engine.buildDiff() });
        break;
      case "setSpeed":
        if (!engine) return post({ type: "error", message: "Simulation not initialized" });
        engine.setSpeed(msg.speed);
        startLoop(msg.speed);
        post({ type: "diff", diff: engine.buildDiff() });
        break;
      case "setMode":
        if (!engine) return post({ type: "error", message: "Simulation not initialized" });
        engine.setMode(msg.mode);
        post({ type: "diff", diff: engine.buildDiff() });
        break;
      case "step":
        if (!engine) return post({ type: "error", message: "Simulation not initialized" });
        post({ type: "diff", diff: engine.step(msg.days ?? 1) });
        break;
      case "command":
        if (!engine) return post({ type: "error", message: "Simulation not initialized" });
        engine.enqueueCommand(msg.commandType, msg.payload, msg.targetDay);
        break;
      case "snapshot":
        if (!engine) return post({ type: "error", message: "Simulation not initialized" });
        post({ type: "snapshot", snapshot: engine.snapshot() });
        break;
      case "restore":
        if (!engine) return post({ type: "error", message: "Simulation not initialized" });
        stopLoop();
        engine.restore(msg.snapshot);
        startLoop(engine.getState().speed);
        post({ type: "diff", diff: engine.buildDiff() });
        break;
    }
  } catch (error) {
    post({ type: "error", message: error instanceof Error ? error.message : String(error) });
  }
};
