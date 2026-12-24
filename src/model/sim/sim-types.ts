import type { SimRngSnapshot } from "./sim-rng";

export type SimMode = "observer" | "sandbox" | "ruler";

export type SimSpeed = 0 | 1 | 5 | 20 | 100;

export interface SimCommand {
  id: number;
  day: number; // absolute simulation day when command applies
  type: string;
  payload?: Record<string, unknown>;
}

export interface SimCounters {
  dailyTicks: number;
  monthlyTicks: number;
  quarterlyTicks: number;
  yearlyTicks: number;
  commandsApplied: number;
}

export interface SimState {
  seed: string;
  startYear: number;
  day: number; // total days elapsed since simulation start
  mode: SimMode;
  speed: SimSpeed;
  counters: SimCounters;
  rngChecksum: number; // cheap deterministic fingerprint updated per yearly tick
}

export interface SimSnapshot {
  version: 1;
  state: SimState;
  rng: SimRngSnapshot;
  commandLog: SimCommand[];
}

export interface SimDiff {
  day: number;
  year: number;
  dayOfYear: number;
  mode: SimMode;
  speed: SimSpeed;
  counters: SimCounters;
  rngChecksum: number;
  appliedCommands: number;
}
