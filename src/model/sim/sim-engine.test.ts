import { describe, expect, it } from "vitest";
import { YEAR_DAYS } from "@/model/story/dates";
import { SimEngine } from "./sim-engine";

describe("SimEngine (M0)", () => {
  it("runs 100 years deterministically with identical seeds", () => {
    const a = new SimEngine("middle-earth-42", 1000);
    const b = new SimEngine("middle-earth-42", 1000);

    const diffA = a.step(YEAR_DAYS * 100);
    const diffB = b.step(YEAR_DAYS * 100);

    expect(diffA).toEqual(diffB);
    expect(diffA.year).toBe(1100);
    expect(diffA.dayOfYear).toBe(0);
    expect(diffA.counters.dailyTicks).toBe(YEAR_DAYS * 100);
    expect(diffA.counters.monthlyTicks).toBe(1200);
    expect(diffA.counters.quarterlyTicks).toBe(400);
    expect(diffA.counters.yearlyTicks).toBe(100);
  });

  it("diverges for different seeds", () => {
    const a = new SimEngine("seed-alpha", 1000);
    const b = new SimEngine("seed-beta", 1000);

    const diffA = a.step(YEAR_DAYS * 10);
    const diffB = b.step(YEAR_DAYS * 10);

    expect(diffA.rngChecksum).not.toBe(diffB.rngChecksum);
  });

  it("preserves exact simulation history across snapshot and restore", () => {
    const uninterrupted = new SimEngine("snap-test", 500);
    uninterrupted.step(YEAR_DAYS * 25);
    const snap = uninterrupted.snapshot();

    const restored = new SimEngine("other", 0);
    restored.restore(snap);

    const finalA = uninterrupted.step(YEAR_DAYS * 75);
    const finalB = restored.step(YEAR_DAYS * 75);

    expect(finalB).toEqual(finalA);
  });

  it("applies scheduled commands in deterministic day and id order", () => {
    const seen: string[] = [];
    const engine = new SimEngine("cmd-test", 1000, {
      onDaily: (_state, _rng, cmds) => {
        for (const cmd of cmds) seen.push(`${cmd.day}:${cmd.type}`);
      }
    });

    engine.enqueueCommand("later", undefined, 10);
    engine.enqueueCommand("first", undefined, 3);
    engine.enqueueCommand("second", undefined, 3);

    const diff = engine.step(12);
    expect(diff.appliedCommands).toBe(3);
    expect(seen).toEqual(["3:first", "3:second", "10:later"]);
  });

  it("tracks mode and speed changes cleanly", () => {
    const engine = new SimEngine("mode-test", 1200);
    engine.setMode("ruler");
    engine.setSpeed(20);
    const diff = engine.buildDiff();
    expect(diff.mode).toBe("ruler");
    expect(diff.speed).toBe(20);
  });
});
