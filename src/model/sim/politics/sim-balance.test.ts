import { describe, expect, it } from "vitest";
import {
  type ArtifactSim,
  type MonsterSim,
  type QuestSim,
  runSpyMission,
  tickBlightMonthly,
  tickMonsters,
  tickQuests
} from "../entities/threats-relics";
import { SimRng } from "../sim-rng";
import { createWorldCellsSim, type WorldGeoInput } from "../world-dynamics";
import { checkNoDeadRulersInvariant, type DynastySim, type IndividualSim, tickDynastiesYearly } from "./dynasties-tech";
import { type RealmSim, tickRealmsYearly } from "./empires";

function makeRealms(): RealmSim[] {
  return Array.from({ length: 6 }, (_, i) => ({
    id: i + 1,
    name: `Realm ${i + 1}`,
    peopleId: (i % 4) + 1,
    religionId: (i % 3) + 1,
    stance: "expanding",
    stanceSinceDay: 0,
    cells: 24,
    power: 45 + i * 5,
    stability: 0.75,
    overextension: 0,
    warExhaustion: 0,
    techLevel: 1,
    techProgress: 0,
    lostKnowledge: [],
    rulerId: i + 1,
    dynastyId: i + 1,
    wonderBuilt: i === 0,
    alive: true,
    transcended: false,
    atWarWith: [],
    allies: [],
    grudges: {}
  }));
}

describe("Empires, Dynasties, Threats & Relics (M5-M7)", () => {
  it("keeps living realms with living rulers across 500 simulated years", () => {
    const rng = new SimRng("balance-500y");
    const realms = makeRealms();
    const individuals: IndividualSim[] = realms.map(r => ({
      id: r.id,
      name: `Founder-${r.id}`,
      peopleId: r.peopleId,
      dynastyId: r.id,
      parentId: null,
      realmId: r.id,
      birthDay: -365 * 25,
      deathDay: 0,
      rank: "ruler",
      prestige: 50,
      traits: ["brave"]
    }));
    const dynasties: DynastySim[] = realms.map(r => ({
      id: r.id,
      name: `House-${r.id}`,
      founderId: r.id,
      peopleId: r.peopleId,
      prestige: 10
    }));
    const nextId = { value: 100 };

    let totalNotes = 0;
    for (let y = 0; y < 500; y++) {
      const day = y * 365;
      totalNotes += tickRealmsYearly(realms, day, rng).length;
      tickDynastiesYearly(individuals, dynasties, realms, day, rng, nextId);
      expect(checkNoDeadRulersInvariant(realms, individuals)).toEqual([]);
    }

    expect(totalNotes).toBeGreaterThan(20); // world is alive, not frozen
    expect(realms.length).toBeGreaterThan(6); // rebellions/fractures occurred
  });

  it("handles Shadow-Spore blight replication, monsters disrupting transcendence, spies, and quests", () => {
    const geo: WorldGeoInput = {
      heights: Uint8Array.from([35, 35, 35, 35, 35]),
      rivers: Uint16Array.from([0, 1, 0, 0, 0]),
      flux: Uint16Array.from([0, 50, 0, 0, 0]),
      temps: Int8Array.from([12, 12, 12, 12, 12]),
      precs: Uint8Array.from([12, 12, 12, 12, 12]),
      neighbors: [[1], [0, 2], [1, 3], [2, 4], [3]]
    };
    const rng = new SimRng("m7-threats");
    const cells = createWorldCellsSim(geo, rng);
    cells.plagueLoad[0] = 75;

    let spreadSeen = false;
    for (let m = 0; m < 24; m++) {
      const active = tickBlightMonthly(cells, geo, rng);
      if (active > 1) spreadSeen = true;
    }
    expect(spreadSeen).toBe(true);

    const realms = makeRealms();
    realms[0].stance = "transcending";
    const monsters: MonsterSim[] = [
      { id: 1, name: "Sloth-Wraith", kind: "sloth_wraith", cellId: 2, lairCellId: 2, hp: 100, alive: true }
    ];
    for (let i = 0; i < 40; i++) tickMonsters(monsters, cells, geo, realms, rng);
    expect(realms[0].stance).toBe("degenerating");

    const spy = runSpyMission(realms[1], realms[2], "sabotage", rng);
    expect(["sabotage", "failed"]).toContain(spy.kind);

    const artifacts: ArtifactSim[] = [];
    const quests: QuestSim[] = [{ id: 4, realmId: realms[1].id, heroName: "Alden", daysLeft: 10, gift: "artifact" }];
    const logs = tickQuests(quests, realms, artifacts, cells, 15, { value: 1 });
    expect(logs.length).toBe(1);
    expect(artifacts.length).toBe(1);
  });
});
