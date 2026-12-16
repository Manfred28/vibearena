import { SIM_CONFIG } from "../config.ts";
import type { CreatureEntity, MutationId } from "./types.ts";

export function hasMutation(
  creature: Pick<CreatureEntity, "mutations">,
  mutationId: MutationId
): boolean {
  for (let i = 0; i < creature.mutations.length; i++) {
    if (creature.mutations[i] === mutationId) return true;
  }
  return false;
}

/**
 * CENTRIFUGE_OVERCLOCK:
 * Returns cooldown tick decrement multiplier (1..3) scaled smoothly by |angularVelocity|.
 */
export function getCentrifugeCooldownMultiplier(
  creature: Pick<CreatureEntity, "mutations" | "angularVelocity">
): number {
  if (!hasMutation(creature, "CENTRIFUGE_OVERCLOCK")) return 1;
  const spinFrac = Math.min(
    1,
    Math.abs(creature.angularVelocity) / SIM_CONFIG.mutationCentrifugeFullSpinRad
  );
  return 1 + spinFrac * (SIM_CONFIG.mutationCentrifugeMaxMult - 1);
}

/**
 * Smash-style Low-HP Knockback Scaling:
 *   1 + (1 - hp / maxHp) * 1.35
 * At full HP -> 1.0x; at 10% HP -> 2.215x launch!
 */
export function getLowHpKnockbackMultiplier(
  target: Pick<CreatureEntity, "hp" | "maxHp">,
  enabled = true
): number {
  if (!enabled || target.maxHp <= 0) return 1;
  const missingFrac = Math.max(0, Math.min(1, 1 - target.hp / target.maxHp));
  return 1 + missingFrac * SIM_CONFIG.lowHpKnockbackScale;
}

/**
 * Combined thrust multiplier from RIM_WALKER and KINETIC_VAMPIRISM surge.
 */
export function getCreatureThrustMultiplier(creature: CreatureEntity): number {
  let mult = 1;
  if (creature.inCorrosiveRim && hasMutation(creature, "RIM_WALKER")) {
    mult *= SIM_CONFIG.mutationRimWalkerThrustMult;
  }
  if (creature.vampirismSurgeTicks > 0 && hasMutation(creature, "KINETIC_VAMPIRISM")) {
    mult *= SIM_CONFIG.mutationVampirismThrustMult;
  }
  return mult;
}
