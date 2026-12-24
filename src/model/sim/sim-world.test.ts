import { describe, expect, it } from "vitest";
import { YEAR_DAYS } from "@/model/story/dates";
import { SimWorld } from "./sim-world";
import type { WorldGeoInput } from "./world-dynamics";

function makeGeo(count = 120): WorldGeoInput {
  return {
    heights: Uint8Array.from({ length: count }, (_, i) => (i < 12 ? 10 : i > 100 ? 78 : 35)),
    rivers: Uint16Array.from({ length: count }, (_, i) => (i % 9 === 0 ? 1 : 0)),
    flux: Uint16Array.from({ length: count }, (_, i) => (i % 9 === 0 ? 120 : 0)),
    temps: Int8Array.from({ length: count }, () => 13),
    precs: Uint8Array.from({ length: count }, () => 12),
    neighbors: Array.from({ length: count }, (_, i) => [i > 0 ? i - 1 : i, i < count - 1 ? i + 1 : i])
  };
}

describe("SimWorld end-to-end", () => {
  it("runs 100 years deterministically with all invariants holding", () => {
    const geo = makeGeo();
    const pop = Float32Array.from({ length: geo.heights.length }, () => 2.2);
    const a = new SimWorld("e2e-seed", geo, pop);
    const b = new SimWorld("e2e-seed", geo, pop);

    a.step(YEAR_DAYS * 100);
    b.step(YEAR_DAYS * 100);

    expect(a.getSummary().year).toBe(1100);
    expect(a.getSummary().totalPop).toBe(b.getSummary().totalPop);
    expect(a.getSummary().livingRealms).toBe(b.getSummary().livingRealms);
    expect(a.checkInvariants()).toEqual({ ok: true, errors: [] });
    expect(a.history.length).toBe(101);
  });

  it("supports god-tool commands and exact snapshot/restore round-trip", () => {
    const geo = makeGeo();
    const pop = Float32Array.from({ length: geo.heights.length }, () => 2.0);
    const world = new SimWorld("god-seed", geo, pop);

    world.enqueueCommand("disaster", { kind: "wildfire", cell: 30, severity: 0.9 });
    world.enqueueCommand("blight", { cell: 40 });
    world.enqueueCommand("spawn_monster", { kind: "dragon", cell: 50 });
    world.enqueueCommand("spawn_quest", { realmId: 1, gift: "artifact" });
    world.step(200);

    const snap = world.snapshot();
    const restored = new SimWorld("other", geo, pop);
    restored.restore(snap);

    world.step(YEAR_DAYS * 10);
    restored.step(YEAR_DAYS * 10);

    expect(restored.getSummary().totalPop).toBe(world.getSummary().totalPop);
    expect(restored.getSummary().artifacts).toBe(world.getSummary().artifacts);
    expect(restored.checkInvariants()).toEqual({ ok: true, errors: [] });
  });
});
