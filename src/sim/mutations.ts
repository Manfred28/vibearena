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
 * Combined cooldown tick multiplier from CENTRIFUGE_OVERCLOCK and Bloom Supercharge!
 */
export function getCooldownSpeedMultiplier(
  creature: Pick<
    CreatureEntity,
    "mutations" | "angularVelocity" | "superchargeTicks" | "hydroDisruptTicks"
  >
): number {
  let mult = 1;
  if (hasMutation(creature, "CENTRIFUGE_OVERCLOCK")) {
    const spinFrac = Math.min(
      1,
      Math.abs(creature.angularVelocity) / SIM_CONFIG.mutationCentrifugeFullSpinRad
    );
    mult *= 1 + spinFrac * (SIM_CONFIG.mutationCentrifugeMaxMult - 1);
  }
  if (creature.superchargeTicks > 0) {
    mult *= SIM_CONFIG.bloomSuperchargeCdMult;
  }
  if (creature.hydroDisruptTicks > 0) {
    mult *= SIM_CONFIG.voltaicHydroDisruptCdMult;
  }
  return mult;
}

/**
 * Smash-style Low-HP Knockback Scaling:
 *   1 + (1 - hp / maxHp) * 1.35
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
 * Combined thrust multiplier from Current Rider (RIM_WALKER), Kinetic Vampirism surge,
 * Bloom Supercharge, and Apex Surge.
 */
export function getCreatureThrustMultiplier(creature: CreatureEntity): number {
  let mult = 1;
  if (hasMutation(creature, "RIM_WALKER")) {
    mult *= creature.inAbyssalCurrent
      ? SIM_CONFIG.mutationRimWalkerCurrentThrustMult
      : SIM_CONFIG.mutationRimWalkerOpenThrustMult;
  }
  if (creature.vampirismSurgeTicks > 0 && hasMutation(creature, "KINETIC_VAMPIRISM")) {
    mult *= SIM_CONFIG.mutationVampirismThrustMult;
  }
  if (creature.superchargeTicks > 0) {
    mult *= SIM_CONFIG.bloomSuperchargeThrustMult;
  }
  if (creature.apexSurgeTicks > 0) {
    mult *= SIM_CONFIG.apexSurgeThrustMult;
  }
  if (creature.slipstreamTicks > 0) {
    mult *= SIM_CONFIG.wakeSlipstreamThrustMult;
  }
  if (creature.hydroDisruptTicks > 0) {
    mult *= SIM_CONFIG.voltaicHydroDisruptThrustMult;
  }
  return mult;
}

/**
 * Outgoing damage multiplier from Apex Bloom Surge (+45%).
 */
export function getCreatureDamageMultiplier(creature?: CreatureEntity): number {
  if (!creature) return 1;
  return creature.apexSurgeTicks > 0 ? SIM_CONFIG.apexSurgeDamageMult : 1;
}
