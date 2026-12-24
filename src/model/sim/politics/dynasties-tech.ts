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
  const dynastyById = new Map<number, DynastySim>();
  for (let i = 0; i < dynasties.length; i++) dynastyById.set(dynasties[i].id, dynasties[i]);

  const livingById = new Map<number, IndividualSim>();
  const livingByRealm = new Map<number, IndividualSim[]>();

  // 1. Aging, mortality, prestige gain & rank climbing in one pass
  for (let i = 0; i < individuals.length; i++) {
    const person = individuals[i];
    if (person.deathDay !== 0) continue;
    const people = PEOPLE_BY_ID.get(person.peopleId);
    const ageYears = (day - person.birthDay) / 365;
    const lifespan = people?.lifespanYears ?? 75;
    const dieChance = ageYears >= lifespan ? 0.45 : ageYears >= lifespan * 0.75 ? 0.06 : 0.008;
    if (rng.chance("demographics", dieChance)) {
      person.deathDay = day;
      continue;
    }

    if (person.rank !== "ruler") {
      const idx = RANK_LADDER.indexOf(person.rank);
      if (idx >= 0) {
        person.prestige += rng.int("politics", 1, 8);
        if (idx < 3 && person.prestige > (idx + 1) * 40) {
          person.rank = RANK_LADDER[idx + 1];
        }
      }
    }
    const dyn = dynastyById.get(person.dynastyId);
    if (dyn) dyn.prestige += person.rank === "ruler" ? 5 : 1;

    livingById.set(person.id, person);
    let bucket = livingByRealm.get(person.realmId);
    if (!bucket) {
      bucket = [];
      livingByRealm.set(person.realmId, bucket);
    }
    bucket.push(person);
  }

  // 2. Ensure every living realm has a living ruler (O(1) lookup)
  for (let i = 0; i < realms.length; i++) {
    const realm = realms[i];
    if (!realm.alive || livingById.has(realm.rulerId)) continue;

    const candidates = livingByRealm.get(realm.id);
    let heir: IndividualSim | undefined;
    if (candidates?.length) {
      candidates.sort((a, b) => b.prestige - a.prestige);
      heir = candidates.find(c => c.dynastyId === realm.dynastyId) ?? candidates[0];
    }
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
      livingById.set(heir.id, heir);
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
