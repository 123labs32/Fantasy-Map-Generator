import { checkDemographicInvariants, type DemographicsState } from "./demographics";
import { checkSettlementInvariants, type SettlementSim } from "./economy-sim";
import { checkNoDeadRulersInvariant, type IndividualSim } from "./politics/dynasties-tech";
import type { RealmSim } from "./politics/empires";
import { checkWorldResourceInvariants, type WorldCellsSim } from "./world-dynamics";

export interface SimInvariantReport {
  ok: boolean;
  errors: string[];
}

/** Single entry point validating all simulation invariants */
export function checkAllSimInvariants(world: {
  cells: WorldCellsSim;
  demographics: DemographicsState;
  settlements: readonly SettlementSim[];
  realms: readonly RealmSim[];
  individuals: readonly IndividualSim[];
}): SimInvariantReport {
  const errors = [
    ...checkWorldResourceInvariants(world.cells),
    ...checkDemographicInvariants(world.demographics),
    ...checkSettlementInvariants(world.settlements),
    ...checkNoDeadRulersInvariant(world.realms, world.individuals)
  ];
  return { ok: errors.length === 0, errors };
}
