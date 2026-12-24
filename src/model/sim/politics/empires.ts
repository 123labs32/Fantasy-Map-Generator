import type { SimRng } from "../sim-rng";

/** Galimulator empire states translated to fantasy realms */
export type RealmStance =
  | "expanding"
  | "fortifying"
  | "degenerating"
  | "rioting"
  | "crusading"
  | "blood_purge"
  | "ashes"
  | "transcending";

export interface RealmSim {
  id: number;
  name: string;
  peopleId: number;
  religionId: number;
  stance: RealmStance;
  stanceSinceDay: number;
  cells: number;
  power: number;
  stability: number; // 0..1
  overextension: number; // 0..1
  warExhaustion: number; // 0..1
  techLevel: number; // 0..10
  techProgress: number; // 0..100
  lostKnowledge: string[];
  rulerId: number; // always points to a living individual when realm is alive
  dynastyId: number;
  wonderBuilt: boolean;
  alive: boolean;
  transcended: boolean;
  atWarWith: number[];
  allies: number[];
  grudges: Record<number, number>; // rival realmId -> 0..100
}

export interface RealmEventNote {
  kind: "stance" | "rebellion" | "war" | "peace" | "collapse" | "transcend" | "tech";
  realmId: number;
  targetId?: number;
  detail: string;
}

export const STANCE_MODIFIERS: Record<
  RealmStance,
  { attack: number; defense: number; research: number; riotChance: number }
> = {
  expanding: { attack: 1.25, defense: 0.95, research: 1.0, riotChance: 0.02 },
  fortifying: { attack: 0.75, defense: 1.35, research: 3.0, riotChance: 0.01 },
  degenerating: { attack: 0.5, defense: 0.55, research: -0.5, riotChance: 0.06 },
  rioting: { attack: 0.65, defense: 0.65, research: 0.2, riotChance: 0.28 },
  crusading: { attack: 1.45, defense: 1.1, research: 0.0, riotChance: 0.03 },
  blood_purge: { attack: 1.5, defense: 1.25, research: 0.3, riotChance: 0.01 },
  ashes: { attack: 1.6, defense: 1.2, research: 0.0, riotChance: 0.0 },
  transcending: { attack: 0.5, defense: 1.5, research: 0.0, riotChance: 0.0 }
};

/** Yearly Galimulator-style realm lifecycle update: overextension, stances, riots, wars, tech loss, transcendence */
export function tickRealmsYearly(
  realms: RealmSim[],
  day: number,
  rng: SimRng,
  transcendTechLevel = 9
): RealmEventNote[] {
  const notes: RealmEventNote[] = [];
  const living = realms.filter(r => r.alive);

  for (const r of living) {
    // 1. Overextension grows with size relative to tech capacity
    const capacity = 25 + r.techLevel * 18;
    r.overextension = Math.max(0, Math.min(1, r.cells / Math.max(10, capacity) - 0.35));

    // 2. Stability drifts down with overextension and war exhaustion
    const stabilityDelta = (0.5 - r.overextension * 0.55 - r.warExhaustion * 0.35 - r.stability) * 0.25;
    r.stability = Math.max(0, Math.min(1, r.stability + stabilityDelta + (rng.next("politics") - 0.5) * 0.06));
    r.warExhaustion = Math.max(
      0,
      r.atWarWith.length > 0 ? Math.min(1, r.warExhaustion + 0.06) : r.warExhaustion - 0.08
    );

    // 3. Stance transitions (Galimulator rules; "ashes" is terminal)
    if (r.stance !== "ashes" && r.stance !== "transcending") {
      if (r.techLevel >= transcendTechLevel && r.wonderBuilt) {
        r.stance = "transcending";
        r.stanceSinceDay = day;
        notes.push({ kind: "transcend", realmId: r.id, detail: `${r.name} begins transcending this world` });
      } else if (r.stability < 0.22 && rng.chance("politics", 0.35)) {
        r.stance = "rioting";
        r.stanceSinceDay = day;
        notes.push({ kind: "stance", realmId: r.id, detail: `${r.name} enters rioting` });
      } else if (r.overextension > 0.65 && rng.chance("politics", 0.14)) {
        r.stance = "degenerating";
        r.stanceSinceDay = day;
        notes.push({ kind: "stance", realmId: r.id, detail: `${r.name} begins degenerating` });
      } else if (day - r.stanceSinceDay > 365 * 8 && rng.chance("politics", 0.22)) {
        const roll = rng.next("politics");
        const next: RealmStance =
          roll < 0.42
            ? "expanding"
            : roll < 0.84
              ? "fortifying"
              : roll < 0.94
                ? "crusading"
                : roll < 0.99
                  ? "blood_purge"
                  : "ashes";
        if (next !== r.stance) {
          r.stance = next;
          r.stanceSinceDay = day;
          notes.push({ kind: "stance", realmId: r.id, detail: `${r.name} shifts stance to ${next}` });
        }
      }
    }

    // 4. Tech research or knowledge loss while degenerating
    const mod = STANCE_MODIFIERS[r.stance];
    if (mod.research > 0) {
      r.techProgress += mod.research * (3.5 + rng.next("politics") * 3);
      if (r.techProgress >= 100 && r.techLevel < 10) {
        r.techProgress -= 100;
        r.techLevel++;
        notes.push({ kind: "tech", realmId: r.id, detail: `${r.name} reached tech level ${r.techLevel}` });
      }
    } else if (mod.research < 0 && r.techLevel > 0 && rng.chance("politics", 0.15)) {
      const lost = `lore_tier_${r.techLevel}`;
      r.techLevel--;
      if (!r.lostKnowledge.includes(lost)) r.lostKnowledge.push(lost);
      notes.push({ kind: "tech", realmId: r.id, detail: `${r.name} lost ${lost}` });
    }

    // 5. Scorched-earth ashes self-burn
    if (r.stance === "ashes" && r.cells > 2) {
      r.cells = Math.max(0, r.cells - 2);
      if (r.cells === 0) {
        r.alive = false;
        notes.push({ kind: "collapse", realmId: r.id, detail: `${r.name} burned itself to ash` });
      }
    }

    // 6. Rebellion / fracture when rioting and large enough
    if (r.alive && r.cells >= 12 && rng.chance("politics", mod.riotChance)) {
      const splinterCells = Math.max(3, Math.floor(r.cells * 0.25));
      r.cells -= splinterCells;
      const newId = realms.length + 1;
      realms.push({
        id: newId,
        name: `${r.name} Freeholders ${newId}`,
        peopleId: r.peopleId,
        religionId: r.religionId,
        stance: "expanding",
        stanceSinceDay: day,
        cells: splinterCells,
        power: Math.max(10, Math.round(r.power * 0.25)),
        stability: 0.65,
        overextension: 0,
        warExhaustion: 0.2,
        techLevel: r.techLevel,
        techProgress: 0,
        lostKnowledge: [],
        rulerId: 0, // assigned by dynasty succession immediately after tick
        dynastyId: newId,
        wonderBuilt: false,
        alive: true,
        transcended: false,
        atWarWith: [r.id],
        allies: [],
        grudges: { [r.id]: 60 }
      });
      if (!r.atWarWith.includes(newId)) r.atWarWith.push(newId);
      notes.push({ kind: "rebellion", realmId: r.id, targetId: newId, detail: `Rebels broke away from ${r.name}` });
    }

    // 7. Complete transcendence after 5 years uninterrupted
    if (r.alive && r.stance === "transcending" && day - r.stanceSinceDay >= 365 * 5) {
      r.alive = false;
      r.transcended = true;
      notes.push({ kind: "transcend", realmId: r.id, detail: `${r.name} transcended from the world` });
    }

    // 8. Simple diplomacy: declare war or make peace
    if (r.alive && r.atWarWith.length > 0 && (r.warExhaustion > 0.65 || rng.chance("politics", 0.2))) {
      const foeId = r.atWarWith.shift()!;
      const foe = realms.find(x => x.id === foeId);
      if (foe) foe.atWarWith = foe.atWarWith.filter(x => x !== r.id);
      notes.push({ kind: "peace", realmId: r.id, targetId: foeId, detail: `${r.name} signed peace with #${foeId}` });
    } else if (
      r.alive &&
      r.stance === "expanding" &&
      living.length > 1 &&
      r.atWarWith.length === 0 &&
      rng.chance("politics", 0.12)
    ) {
      const foe = rng.pick("politics", living);
      if (foe.id !== r.id && foe.alive && !r.allies.includes(foe.id)) {
        r.atWarWith.push(foe.id);
        if (!foe.atWarWith.includes(r.id)) foe.atWarWith.push(r.id);
        notes.push({ kind: "war", realmId: r.id, targetId: foe.id, detail: `${r.name} declared war on ${foe.name}` });
      }
    }

    // 9. Resolve active skirmishes statistically
    for (const foeId of [...r.atWarWith]) {
      const foe = realms.find(x => x.id === foeId);
      if (!foe?.alive) {
        r.atWarWith = r.atWarWith.filter(x => x !== foeId);
        continue;
      }
      const atkScore = r.power * STANCE_MODIFIERS[r.stance].attack * (0.7 + rng.next("politics") * 0.6);
      const defScore = foe.power * STANCE_MODIFIERS[foe.stance].defense * (0.7 + rng.next("politics") * 0.6);
      if (atkScore > defScore && foe.cells > 0) {
        const gain = Math.min(foe.cells, Math.max(1, Math.floor(foe.cells * 0.12)));
        foe.cells -= gain;
        r.cells += gain;
        if (foe.cells === 0) {
          foe.alive = false;
          r.atWarWith = r.atWarWith.filter(x => x !== foeId);
          notes.push({
            kind: "collapse",
            realmId: foe.id,
            targetId: r.id,
            detail: `${foe.name} was conquered by ${r.name}`
          });
        }
      }
    }
  }

  return notes;
}
