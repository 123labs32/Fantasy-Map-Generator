import { describe, expect, it } from "vitest";
import { DEFAULT_PEOPLES } from "@/data/sim/peoples";
import { type AiContext, type AiMemoryEntry, chooseGoal, DecisionInspector, recordMemory } from "./utility-goap";

function baseCtx(overrides: Partial<AiContext> = {}): AiContext {
  return {
    actorId: 10,
    layer: "realm",
    day: 120,
    needs: { food: 0.9, safety: 0.85, wealth: 0.8, prestige: 0.7, lore: 0.7, kin: 0.8 },
    personality: { ambition: 0.1, empathy: 0.2, boldness: 0.1, greed: 0.0, piety: 0.2 },
    values: DEFAULT_PEOPLES[0].values,
    loyalty: 0.9,
    grudgeAgainstRival: 0,
    knownEnemyWeakness: 0.3,
    threatLevel: 0.1,
    unrest: 0.05,
    atWar: false,
    memories: [],
    ...overrides
  };
}

describe("Utility AI, GOAP & Inspector (M4)", () => {
  it("prioritizes survival when starving regardless of people archetype", () => {
    const orcValues = DEFAULT_PEOPLES.find(p => p.key === "orcs")!.values;
    const d = chooseGoal(
      baseCtx({
        values: orcValues,
        needs: { food: 0.05, safety: 0.8, wealth: 0.8, prestige: 0.8, lore: 0.5, kin: 0.5 }
      })
    );
    expect(d.goal).toBe("farm_and_feed");
    expect(d.plan.length).toBeGreaterThan(0);
  });

  it("explains decisions clearly via DecisionInspector ring buffer", () => {
    const inspector = new DecisionInspector(2);
    const d1 = chooseGoal(baseCtx({ unrest: 0.95, loyalty: 0.1 }));
    inspector.record(d1);
    expect(d1.goal).toBe("rebel");
    expect(inspector.explainLatest(10)).toContain('chose "rebel"');
    expect(inspector.explainLatest(10)).toContain("unrest");
  });

  it("caps actor memory at 16 entries by evicting lowest salience", () => {
    const memories: AiMemoryEntry[] = [];
    for (let i = 0; i < 20; i++) {
      recordMemory(memories, { day: i, kind: "gift", targetId: i, salience: i / 20 });
    }
    expect(memories.length).toBe(16);
    expect(memories.every(m => m.salience >= 0.2)).toBe(true);
  });
});
