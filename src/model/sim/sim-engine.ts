import { YEAR_DAYS } from "@/model/story/dates";
import { SimRng } from "./sim-rng";
import type { SimCommand, SimDiff, SimMode, SimSnapshot, SimSpeed, SimState } from "./sim-types";

const DAYS_PER_MONTH = 30;
const DAYS_PER_QUARTER = 91;
const EMPTY_COMMANDS: readonly SimCommand[] = Object.freeze([]);

export interface SimTickHooks {
  onDaily?: (state: SimState, rng: SimRng, commands: readonly SimCommand[]) => void;
  onMonthly?: (state: SimState, rng: SimRng) => void;
  onQuarterly?: (state: SimState, rng: SimRng) => void;
  onYearly?: (state: SimState, rng: SimRng) => void;
}

/** Pure, deterministic fixed-step simulation engine (zero DOM/SVG) */
export class SimEngine {
  private state: SimState;
  private rng: SimRng;
  private pendingCommands: SimCommand[] = [];
  private commandLog: SimCommand[] = [];
  private nextCommandId = 1;

  constructor(
    seed: string,
    startYear = 1000,
    private readonly hooks: SimTickHooks = {}
  ) {
    this.rng = new SimRng(seed);
    this.state = {
      seed,
      startYear,
      day: 0,
      mode: "observer",
      speed: 0,
      counters: {
        dailyTicks: 0,
        monthlyTicks: 0,
        quarterlyTicks: 0,
        yearlyTicks: 0,
        commandsApplied: 0
      },
      rngChecksum: 0
    };
  }

  getState(): Readonly<SimState> {
    return this.state;
  }

  getDate(): { year: number; dayOfYear: number } {
    return {
      year: this.state.startYear + Math.floor(this.state.day / YEAR_DAYS),
      dayOfYear: this.state.day % YEAR_DAYS
    };
  }

  setMode(mode: SimMode): void {
    this.state.mode = mode;
  }

  setSpeed(speed: SimSpeed): void {
    this.state.speed = speed;
  }

  enqueueCommand(type: string, payload?: Record<string, unknown>, targetDay = this.state.day + 1): SimCommand {
    const cmd: SimCommand = {
      id: this.nextCommandId++,
      day: Math.max(this.state.day + 1, Math.trunc(targetDay)),
      type,
      payload
    };
    this.pendingCommands.push(cmd);
    if (this.pendingCommands.length > 1) {
      this.pendingCommands.sort((a, b) => a.day - b.day || a.id - b.id);
    }
    return cmd;
  }

  /** Advance simulation by `days` fixed daily ticks and return a compact diff */
  step(days = 1): SimDiff {
    const count = Math.max(0, Math.trunc(days));
    const { counters } = this.state;
    const { onDaily, onMonthly, onQuarterly, onYearly } = this.hooks;
    let appliedCommands = 0;
    let pendingHead = 0;

    for (let i = 0; i < count; i++) {
      const day = ++this.state.day;

      let due: readonly SimCommand[] = EMPTY_COMMANDS;
      if (pendingHead < this.pendingCommands.length && this.pendingCommands[pendingHead].day <= day) {
        const list: SimCommand[] = [];
        while (pendingHead < this.pendingCommands.length && this.pendingCommands[pendingHead].day <= day) {
          const cmd = this.pendingCommands[pendingHead++];
          list.push(cmd);
          this.commandLog.push(cmd);
          counters.commandsApplied++;
          appliedCommands++;
        }
        due = list;
      }

      counters.dailyTicks++;
      if (onDaily) onDaily(this.state, this.rng, due);

      if (counters.monthlyTicks < this.expectedMonths(day)) {
        counters.monthlyTicks++;
        if (onMonthly) onMonthly(this.state, this.rng);
      }

      if (counters.quarterlyTicks < this.expectedQuarters(day)) {
        counters.quarterlyTicks++;
        if (onQuarterly) onQuarterly(this.state, this.rng);
      }

      if (day % YEAR_DAYS === 0) {
        counters.yearlyTicks++;
        this.mixChecksum();
        if (onYearly) onYearly(this.state, this.rng);
      }
    }

    if (pendingHead > 0) {
      this.pendingCommands = pendingHead >= this.pendingCommands.length ? [] : this.pendingCommands.slice(pendingHead);
    }

    return this.buildDiff(appliedCommands);
  }

  snapshot(): SimSnapshot {
    return {
      version: 1,
      state: structuredClone(this.state),
      rng: this.rng.snapshot(),
      commandLog: structuredClone(this.commandLog)
    };
  }

  restore(snapshot: SimSnapshot): void {
    this.state = structuredClone(snapshot.state);
    this.rng = new SimRng(snapshot.state.seed, snapshot.rng);
    this.commandLog = structuredClone(snapshot.commandLog);
    this.pendingCommands = [];
    this.nextCommandId = this.commandLog.reduce((max, c) => Math.max(max, c.id), 0) + 1;
  }

  buildDiff(appliedCommands = 0): SimDiff {
    const { year, dayOfYear } = this.getDate();
    return {
      day: this.state.day,
      year,
      dayOfYear,
      mode: this.state.mode,
      speed: this.state.speed,
      counters: { ...this.state.counters },
      rngChecksum: this.state.rngChecksum,
      appliedCommands
    };
  }

  private expectedMonths(day: number): number {
    const years = Math.floor(day / YEAR_DAYS);
    const rem = day % YEAR_DAYS;
    return years * 12 + Math.min(12, Math.floor(rem / DAYS_PER_MONTH));
  }

  private expectedQuarters(day: number): number {
    const years = Math.floor(day / YEAR_DAYS);
    const rem = day % YEAR_DAYS;
    return years * 4 + Math.min(4, Math.floor(rem / DAYS_PER_QUARTER));
  }

  private mixChecksum(): void {
    const roll = this.rng.int("politics", 0, 0x7fffffff);
    this.state.rngChecksum = Math.imul(this.state.rngChecksum ^ roll, 16777619) >>> 0;
  }
}
