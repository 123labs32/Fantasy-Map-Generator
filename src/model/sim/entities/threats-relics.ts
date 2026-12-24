import type { RealmSim } from "./../politics/empires";
import type { SimRng } from "../sim-rng";
import { DISASTER_BITS, type WorldCellsSim, type WorldGeoInput } from "../world-dynamics";

export type ArtifactPower = "combat" | "wealth" | "lore" | "defense" | "useless";

export interface ArtifactSim {
  id: number;
  name: string;
  power: ArtifactPower;
  magnitude: number; // 0 for useless trinkets
  cellId: number;
  ownerRealmId: number; // 0 = lost/wild
  wonder: boolean;
}

export interface MonsterSim {
  id: number;
  name: string;
  kind: "dragon" | "balrog" | "sea_serpent" | "sloth_wraith" | "siege_worm";
  cellId: number;
  lairCellId: number;
  hp: number;
  alive: boolean;
}

export interface QuestSim {
  id: number;
  realmId: number;
  heroName: string;
  daysLeft: number;
  gift: "artifact" | "lore" | "alliance" | "plague_seed" | "wake_monster";
}

export interface SpyMissionResult {
  kind: "steal_tech" | "incite_riot" | "sabotage" | "failed";
  actorRealmId: number;
  targetRealmId: number;
  success: boolean;
}

/** Self-replicating contagion / Smatter equivalent (Shadow-Spore blight) */
export function tickBlightMonthly(
  cells: WorldCellsSim,
  geo: WorldGeoInput,
  rng: SimRng,
  scratch?: Uint8Array
): number {
  let active = 0;
  const loadArr = cells.plagueLoad;
  const next = scratch && scratch.length === loadArr.length ? scratch : new Uint8Array(loadArr.length);
  next.set(loadArr);

  for (let i = 0; i < cells.count; i++) {
    const load = loadArr[i];
    if (load === 0) continue;
    active++;
    cells.disasterMask[i] |= DISASTER_BITS.plague;

    // Self-replicate & spread to neighboring land cells
    const neighbors = geo.neighbors[i];
    if (load >= 20 && neighbors?.length && rng.chance("disasters", 0.35)) {
      const target = rng.pick("disasters", neighbors);
      if (target >= 0 && target < cells.count && geo.heights[target] >= 20 && next[target] < 80) {
        next[target] = Math.min(100, next[target] + Math.round(load * 0.4));
      }
    }

    // Natural burnout / quarantine decay
    next[i] = load > 85 ? Math.max(0, load - 18) : Math.max(0, load - 4);
    if (next[i] === 0) cells.disasterMask[i] &= ~DISASTER_BITS.plague;
  }

  if (active > 0) loadArr.set(next);
  return active;
}

/** Roaming monster AI (Dragons, Balrogs, Sloth-wraiths that disrupt transcendence) */
export function tickMonsters(
  monsters: MonsterSim[],
  cells: WorldCellsSim,
  geo: WorldGeoInput,
  realms: RealmSim[],
  rng: SimRng
): void {
  for (const m of monsters) {
    if (!m.alive) continue;
    const neighbors = geo.neighbors[m.cellId] ?? [];
    if (neighbors.length > 0 && rng.chance("monsters", 0.55)) {
      m.cellId = rng.pick("monsters", neighbors);
    }
    if (geo.heights[m.cellId] >= 20) {
      cells.devastation[m.cellId] = Math.min(
        100,
        cells.devastation[m.cellId] + (m.kind === "dragon" || m.kind === "balrog" ? 12 : 6)
      );
    }
    // Sloth-wraith disrupts transcending realms (Galimulator Seeper equivalent)
    if (m.kind === "sloth_wraith" && rng.chance("monsters", 0.25)) {
      const target = realms.find(r => r.alive && r.stance === "transcending");
      if (target) {
        target.stance = "degenerating";
      }
    }
  }
}

/** Run espionage mission against a rival realm */
export function runSpyMission(
  actor: RealmSim,
  target: RealmSim,
  kind: "steal_tech" | "incite_riot" | "sabotage",
  rng: SimRng
): SpyMissionResult {
  const success = rng.chance("politics", 0.45);
  if (!success) return { kind: "failed", actorRealmId: actor.id, targetRealmId: target.id, success: false };

  if (kind === "steal_tech" && target.techLevel > actor.techLevel) {
    actor.techProgress += 40;
  } else if (kind === "incite_riot") {
    target.stability = Math.max(0, target.stability - 0.18);
  } else if (kind === "sabotage") {
    target.power = Math.max(1, Math.round(target.power * 0.9));
  }
  return { kind, actorRealmId: actor.id, targetRealmId: target.id, success: true };
}

/** Advance active quests and grant gifts (boons or curses) on completion */
export function tickQuests(
  quests: QuestSim[],
  realms: RealmSim[],
  artifacts: ArtifactSim[],
  cells: WorldCellsSim,
  days: number,
  nextIdRef: { value: number }
): string[] {
  const completed: string[] = [];
  for (let i = quests.length - 1; i >= 0; i--) {
    const q = quests[i];
    q.daysLeft -= days;
    if (q.daysLeft > 0) continue;
    quests.splice(i, 1);
    const realm = realms.find(r => r.id === q.realmId && r.alive);
    if (!realm) continue;

    if (q.gift === "lore") {
      realm.techProgress += 50;
      completed.push(`${q.heroName} returned with ancient lore for ${realm.name}`);
    } else if (q.gift === "artifact") {
      const id = nextIdRef.value++;
      artifacts.push({
        id,
        name: `Relic-${id}`,
        power: id % 4 === 0 ? "useless" : "lore",
        magnitude: id % 4 === 0 ? 0 : 2,
        cellId: 0,
        ownerRealmId: realm.id,
        wonder: false
      });
      completed.push(`${q.heroName} recovered Relic-${id} for ${realm.name}`);
    } else if (q.gift === "plague_seed" && cells.count > 0) {
      cells.plagueLoad[idClamp(q.id, cells.count)] = 55;
      completed.push(`${q.heroName} unwittingly unleashed Shadow-Spore blight`);
    } else {
      completed.push(`${q.heroName} returned from quest for ${realm.name}`);
    }
  }
  return completed;
}

const idClamp = (n: number, count: number) => Math.abs(n) % Math.max(1, count);
