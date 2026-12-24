import type { SimDiff, SimMode, SimSnapshot, SimSpeed } from "@/model/sim/sim-types";

export type SimWorkerIn =
  | { type: "init"; seed: string; startYear?: number }
  | { type: "setSpeed"; speed: SimSpeed }
  | { type: "setMode"; mode: SimMode }
  | { type: "step"; days?: number }
  | { type: "command"; commandType: string; payload?: Record<string, unknown>; targetDay?: number }
  | { type: "snapshot" }
  | { type: "restore"; snapshot: SimSnapshot };

export type SimWorkerOut =
  | { type: "ready"; diff: SimDiff }
  | { type: "diff"; diff: SimDiff }
  | { type: "snapshot"; snapshot: SimSnapshot }
  | { type: "error"; message: string };
