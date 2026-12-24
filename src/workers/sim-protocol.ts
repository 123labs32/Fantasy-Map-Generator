import type { SimDiff, SimMode, SimSnapshot, SimSpeed } from "@/model/sim/sim-types";
import type { SimWorldSnapshot, SimWorldSummary } from "@/model/sim/sim-world";

export interface SimWorkerInitWorld {
  seed: string;
  startYear?: number;
  heights: number[];
  rivers: number[];
  flux: number[];
  temps: number[];
  precs: number[];
  neighbors: number[][];
  initialPop: number[];
  realms?: { id: number; name: string; cells: number; power?: number }[];
  settlements?: { id: number; cellId: number; stateId: number; pop: number; hasPort?: boolean; hasRiver?: boolean }[];
}

export interface SimOverlayArrays {
  dominantPeople: Uint16Array;
  soilFertility: Uint8Array;
  plagueLoad: Uint8Array;
  devastation: Uint8Array;
  cellPop: Float32Array;
}

export type SimWorkerIn =
  | { type: "init"; seed: string; startYear?: number }
  | { type: "initWorld"; world: SimWorkerInitWorld }
  | { type: "setSpeed"; speed: SimSpeed }
  | { type: "setMode"; mode: SimMode }
  | { type: "step"; days?: number }
  | { type: "command"; commandType: string; payload?: Record<string, unknown>; targetDay?: number }
  | { type: "summary" }
  | { type: "overlay" }
  | { type: "snapshot" }
  | { type: "restore"; snapshot: SimSnapshot }
  | { type: "worldSnapshot" }
  | { type: "restoreWorld"; snapshot: SimWorldSnapshot };

export type SimWorkerOut =
  | { type: "ready"; diff: SimDiff; summary?: SimWorldSummary }
  | { type: "diff"; diff: SimDiff; summary?: SimWorldSummary }
  | { type: "summary"; summary: SimWorldSummary }
  | { type: "overlay"; arrays: SimOverlayArrays }
  | { type: "snapshot"; snapshot: SimSnapshot }
  | { type: "worldSnapshot"; snapshot: SimWorldSnapshot }
  | { type: "error"; message: string };
