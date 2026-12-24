import type { PeopleValues } from "@/data/sim/peoples";

export type AiLayer = "individual" | "group" | "settlement" | "realm";

export type AiGoalId =
  | "farm_and_feed"
  | "trade"
  | "build_defense"
  | "expand_border"
  | "ally"
  | "betray"
  | "rebel"
  | "research"
  | "migrate"
  | "raid"
  | "make_peace"
  | "quest"
  | "rest";

export interface AiNeeds {
  food: number; // 0 = starving, 1 = full
  safety: number; // 0 = imperiled, 1 = safe
  wealth: number; // 0 = broke, 1 = rich
  prestige: number;
  lore: number;
  kin: number;
}

export interface AiPersonality {
  ambition: number; // -1..1
  empathy: number;
  boldness: number;
  greed: number;
  piety: number;
}

export interface AiMemoryEntry {
  day: number;
  kind: "betrayal" | "gift" | "war_loss" | "war_win" | "famine" | "alliance" | "plague";
  targetId: number;
  salience: number; // 0..1 decays over time
}

/** Limited knowledge snapshot: actors decide on what they know, not omniscient truth */
export interface AiContext {
  actorId: number;
  layer: AiLayer;
  day: number;
  needs: AiNeeds;
  personality: AiPersonality;
  values: PeopleValues;
  loyalty: number; // 0..1
  grudgeAgainstRival: number; // 0..1 derived from memory
  knownEnemyWeakness: number; // 0..1 (0.5 = unknown)
  threatLevel: number; // 0..1 perceived nearby threat
  unrest: number; // 0..1
  atWar: boolean;
  memories: readonly AiMemoryEntry[];
}

export interface DecisionFactor {
  label: string;
  weight: number;
}

export interface DecisionRecord {
  actorId: number;
  layer: AiLayer;
  day: number;
  goal: AiGoalId;
  score: number;
  factors: DecisionFactor[];
  plan: string[];
}

/** Lightweight GOAP action templates turning a chosen goal into concrete steps */
const GOAL_PLANS: Record<AiGoalId, (ctx: AiContext) => string[]> = {
  farm_and_feed: () => ["survey_soil", "allocate_labour", "harvest_or_import_food"],
  trade: () => ["find_market_surplus", "dispatch_caravan", "settle_exchange"],
  build_defense: () => ["check_stone_and_tools", "queue_walls_or_fort", "garrison_border"],
  expand_border: ctx =>
    ctx.knownEnemyWeakness > 0.6
      ? ["muster_army", "march_on_weak_border", "claim_cell"]
      : ["scout_border", "muster_army", "claim_frontier"],
  ally: () => ["send_envoy", "offer_gift", "sign_pact"],
  betray: () => ["break_pact", "strike_unprepared_border"],
  rebel: () => ["rally_discontent", "seize_local_keep", "declare_independence"],
  research: () => ["fund_scholars", "collect_tomes", "advance_tech"],
  migrate: () => ["scout_habitable_cell", "pack_provisions", "relocate_group"],
  raid: () => ["gather_raiders", "strike_route", "return_with_loot"],
  make_peace: () => ["assess_war_exhaustion", "propose_truce"],
  quest: () => ["form_party", "depart_on_quest", "return_with_gift"],
  rest: () => ["recover_morale", "maintain_settlement"]
};

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** Evaluate candidate goals with Utility AI (race values bias, never lock morality) */
export function chooseGoal(ctx: AiContext): DecisionRecord {
  const candidates: { goal: AiGoalId; score: number; factors: DecisionFactor[] }[] = [];
  const push = (goal: AiGoalId, factors: DecisionFactor[]) => {
    const score = Math.max(
      0,
      factors.reduce((s, f) => s + f.weight, 0)
    );
    candidates.push({
      goal,
      score,
      factors: factors.filter(f => Math.abs(f.weight) > 0.01).sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight))
    });
  };

  push("farm_and_feed", [
    { label: "hunger", weight: (1 - ctx.needs.food) * 1.6 },
    { label: "survival value", weight: ctx.values.survival * 0.25 }
  ]);
  push("build_defense", [
    { label: "perceived threat", weight: ctx.threatLevel * 1.1 },
    { label: "low safety", weight: (1 - ctx.needs.safety) * 0.6 },
    { label: "craft value", weight: ctx.values.craft * 0.2 }
  ]);
  push("trade", [
    { label: "wealth need", weight: (1 - ctx.needs.wealth) * 0.7 },
    { label: "wealth value", weight: ctx.values.wealth * 0.4 },
    { label: "greed", weight: Math.max(0, ctx.personality.greed) * 0.3 }
  ]);
  push("expand_border", [
    { label: "dominion value", weight: ctx.values.dominion * 0.55 },
    { label: "ambition", weight: Math.max(0, ctx.personality.ambition) * 0.5 },
    { label: "perceived enemy weakness", weight: ctx.knownEnemyWeakness * 0.5 },
    { label: "grudge", weight: ctx.grudgeAgainstRival * 0.35 }
  ]);
  push("ally", [
    { label: "shared threat", weight: ctx.threatLevel * 0.65 },
    { label: "empathy", weight: Math.max(0, ctx.personality.empathy) * 0.45 },
    { label: "honor value", weight: ctx.values.honor * 0.3 }
  ]);
  push("betray", [
    { label: "grudge", weight: ctx.grudgeAgainstRival * 0.8 },
    { label: "low loyalty", weight: (1 - ctx.loyalty) * 0.55 },
    { label: "greed", weight: Math.max(0, ctx.personality.greed) * 0.35 },
    { label: "honor restraint", weight: -ctx.values.honor * 0.6 }
  ]);
  push("rebel", [
    { label: "unrest", weight: ctx.unrest * 1.3 },
    { label: "low loyalty", weight: (1 - ctx.loyalty) * 0.6 },
    { label: "ambition", weight: Math.max(0, ctx.personality.ambition) * 0.3 }
  ]);
  push("research", [
    { label: "lore need", weight: (1 - ctx.needs.lore) * 0.45 },
    { label: "lore value", weight: ctx.values.lore * 0.55 }
  ]);
  push("migrate", [
    { label: "extreme famine", weight: ctx.needs.food < 0.2 ? 1.1 : 0 },
    { label: "extreme threat", weight: ctx.threatLevel > 0.85 ? 0.8 : 0 }
  ]);
  push("raid", [
    { label: "boldness", weight: Math.max(0, ctx.personality.boldness) * 0.45 },
    { label: "desperation", weight: (1 - ctx.needs.food) * 0.4 },
    { label: "dominion value", weight: ctx.values.dominion * 0.3 }
  ]);
  if (ctx.atWar) {
    push("make_peace", [
      { label: "low safety", weight: (1 - ctx.needs.safety) * 0.8 },
      { label: "empathy", weight: Math.max(0, ctx.personality.empathy) * 0.3 },
      { label: "grudge resistance", weight: -ctx.grudgeAgainstRival * 0.5 }
    ]);
  }
  push("quest", [
    { label: "boldness", weight: Math.max(0, ctx.personality.boldness) * 0.35 },
    { label: "lore value", weight: ctx.values.lore * 0.35 }
  ]);
  push("rest", [{ label: "baseline calm", weight: 0.2 }]);

  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];
  return {
    actorId: ctx.actorId,
    layer: ctx.layer,
    day: ctx.day,
    goal: best.goal,
    score: +best.score.toFixed(3),
    factors: best.factors.slice(0, 4),
    plan: GOAL_PLANS[best.goal](ctx)
  };
}

/** Add a memory to a bounded ring buffer (max 16 entries, lowest salience evicted) */
export function recordMemory(memories: AiMemoryEntry[], entry: AiMemoryEntry, limit = 16): void {
  memories.push({ ...entry, salience: clamp01(entry.salience) });
  if (memories.length > limit) {
    let minIdx = 0;
    for (let i = 1; i < memories.length; i++) {
      if (memories[i].salience < memories[minIdx].salience) minIdx = i;
    }
    memories.splice(minIdx, 1);
  }
}

/** Human-readable explanation for the "Why did they do that?" inspector */
export function explainDecision(record: DecisionRecord): string {
  const reasons = record.factors.map(f => `${f.label} (${f.weight >= 0 ? "+" : ""}${f.weight.toFixed(2)})`).join(", ");
  return `[Day ${record.day}] ${record.layer} #${record.actorId} chose "${record.goal}" (score ${record.score}) because: ${reasons}. Plan: ${record.plan.join(" → ")}.`;
}

/** Bounded inspector history keyed by actor id */
export class DecisionInspector {
  private readonly log = new Map<number, DecisionRecord[]>();

  constructor(private readonly maxPerActor = 16) {}

  record(decision: DecisionRecord): void {
    const list = this.log.get(decision.actorId) ?? [];
    list.push(decision);
    if (list.length > this.maxPerActor) list.shift();
    this.log.set(decision.actorId, list);
  }

  getHistory(actorId: number): readonly DecisionRecord[] {
    return this.log.get(actorId) ?? [];
  }

  explainLatest(actorId: number): string {
    const list = this.log.get(actorId);
    if (!list?.length) return `No recorded decisions for actor #${actorId}.`;
    return explainDecision(list[list.length - 1]);
  }
}
