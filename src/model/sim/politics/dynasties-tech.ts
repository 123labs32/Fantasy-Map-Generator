import { PEOPLE_BY_ID } from "@/data/sim/peoples";
import type { SimRng } from "../sim-rng";
import type { RealmSim } from "./empires";

export type IndividualRank = "citizen" | "clerk" | "captain" | "minister" | "ruler" | "hero" | "spy" | "wizard";

export type IndividualTrait =
  | "frugal"
  | "architect"
  | "mutineer"
  | "chosen"
  | "scholar"
  | "brave"
  | "cunning"
  | "cruel";

export interface IndividualSim {
  id: number;
  name: string;
  peopleId: number;
  dynastyId: number;
  parentId: number | null; // valid DAG for family trees
  realmId: number;
  birthDay: number;
  deathDay: number; // 0 = alive
  rank: IndividualRank;
  prestige: number;
  traits: IndividualTrait[];
}

export interface DynastySim {
  id: number;
  name: string;
  founderId: number;
  peopleId: number;
  prestige: number;
}

const RANK_LADDER: IndividualRank[] = ["citizen", "clerk", "captain", "minister", "ruler"];
const ALL_TRAITS: IndividualTrait[] = [
  "frugal",
  "architect",
  "mutineer",
  "chosen",
  "scholar",
  "brave",
  "cunning",
  "cruel"
];

/** Promote individuals along the rank ladder & enforce the no-dead-rulers invariant */
export function tickDynastiesYearly(
  individuals: IndividualSim[],
  dynasties: DynastySim[],
  realms: RealmSim[],
  day: number,
  rng: SimRng,
  nextIdRef: { value: number }
): void {
  // 1. Aging & mortality
  for (const person of individuals) {
    if (person.deathDay !== 0) continue;
    const people = PEOPLE_BY_ID.get(person.peopleId);
    const ageYears = (day - person.birthDay) / 365;
    const lifespan = people?.lifespanYears ?? 75;
    const dieChance = ageYears >= lifespan ? 0.45 : ageYears >= lifespan * 0.75 ? 0.06 : 0.008;
    if (rng.chance("demographics", dieChance)) {
      person.deathDay = day;
    }
  }

  // 2. Prestige gain & rank climbing (clerk → captain → minister)
  for (const person of individuals) {
    if (person.deathDay !== 0) continue;
    if (RANK_LADDER.includes(person.rank) && person.rank !== "ruler") {
      person.prestige += rng.int("politics", 1, 8);
      const idx = RANK_LADDER.indexOf(person.rank);
      if (idx < 3 && person.prestige > (idx + 1) * 40) {
        person.rank = RANK_LADDER[idx + 1];
      }
    }
    const dyn = dynasties.find(d => d.id === person.dynastyId);
    if (dyn) dyn.prestige += person.rank === "ruler" ? 5 : 1;
  }

  // 3. Ensure every living realm has a living ruler (spawn heir if lineage ran empty)
  for (const realm of realms) {
    if (!realm.alive) continue;
    const current = individuals.find(p => p.id === realm.rulerId && p.deathDay === 0);
    if (current) continue;

    const candidates = individuals
      .filter(p => p.deathDay === 0 && p.realmId === realm.id)
      .sort((a, b) => b.prestige - a.prestige);

    let heir = candidates.find(c => c.dynastyId === realm.dynastyId) ?? candidates[0];
    if (!heir) {
      const id = nextIdRef.value++;
      heir = {
        id,
        name: `Ruler-${id}`,
        peopleId: realm.peopleId,
        dynastyId: realm.dynastyId || id,
        parentId: realm.rulerId || null,
        realmId: realm.id,
        birthDay: day - 365 * 22,
        deathDay: 0,
        rank: "ruler",
        prestige: 25,
        traits: [rng.pick("names", ALL_TRAITS)]
      };
      individuals.push(heir);
    }
    heir.rank = "ruler";
    realm.rulerId = heir.id;
    realm.dynastyId = heir.dynastyId;
  }
}

/** Invariant check: no living realm may have a dead ruler */
export function checkNoDeadRulersInvariant(
  realms: readonly RealmSim[],
  individuals: readonly IndividualSim[]
): string[] {
  const byId = new Map(individuals.map(p => [p.id, p]));
  const errors: string[] = [];
  for (const realm of realms) {
    if (!realm.alive) continue;
    const ruler = byId.get(realm.rulerId);
    if (!ruler) errors.push(`realm[${realm.id}] missing ruler ${realm.rulerId}`);
    else if (ruler.deathDay !== 0) errors.push(`realm[${realm.id}] has dead ruler ${realm.rulerId}`);
  }
  return errors;
}
