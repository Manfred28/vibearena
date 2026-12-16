import { ORGAN_SPECS, SIM_CONFIG, getSocketAngleRad } from "../config.ts";
import {
  applyForceAtWorldPoint,
  applyImpulseAtWorldPoint,
  recomputeMassProperties,
} from "./physics.ts";
import type {
  ContactEvent,
  ContactPartRef,
  ControlInput,
  CreatureBlueprint,
  CreatureEntity,
  MountedOrganState,
  OrganId,
  SimEventCueKind,
  SocketIndex,
} from "./types.ts";

/**
 * Organ Plugin Context — exposes ONLY safe Force/Impulse/Damage/Spawn primitives.
 * Organs NEVER touch body.x, body.y, body.vx, body.vy, body.angle, or body.angularVelocity.
 */
export interface OrganHookContext {
  creatures: readonly CreatureEntity[];
  applyDamage(
    target: CreatureEntity,
    rawDamage: number,
    hitPart: ContactPartRef,
    sourceX: number,
    sourceY: number
  ): number;
  spawnProjectile(params: {
    ownerCreatureId: number;
    kind: "ACID_GLOB" | "HARPOON";
    sourceSocket?: SocketIndex;
    x: number;
    y: number;
    vx: number;
    vy: number;
    radius: number;
    damage: number;
    knockback: number;
    ticksRemaining: number;
  }): void;
  emitCue(
    kind: SimEventCueKind,
    x: number,
    y: number,
    intensity: number,
    radius?: number,
    color?: string
  ): void;
  requestHitStop(ticks: number): void;
}

export interface OrganPlugin {
  id: OrganId;
  /** Runs at 240Hz inside substep force gathering */
  onSubstepForce?: (
    creature: CreatureEntity,
    organ: MountedOrganState,
    input: ControlInput
  ) => void;
  /** Runs at 60Hz once per tick for cooldown-gated impulses / active triggers */
  onTickActive?: (
    ctx: OrganHookContext,
    creature: CreatureEntity,
    organ: MountedOrganState,
    input: ControlInput
  ) => void;
  /** Runs after physical contact impulse resolution */
  onContact?: (
    ctx: OrganHookContext,
    self: CreatureEntity,
    selfOrgan: MountedOrganState,
    other: CreatureEntity,
    otherPart: ContactPartRef,
    event: ContactEvent,
    normalOutwardFromSelfX: number,
    normalOutwardFromSelfY: number
  ) => void;
  /** Optional damage mitigation multiplier when this specific organ circle is struck */
  modifyIncomingDamage?: (
    self: CreatureEntity,
    selfOrgan: MountedOrganState,
    rawDamage: number
  ) => number;
}

function detonateBlister(
  ctx: OrganHookContext,
  owner: CreatureEntity,
  organ: MountedOrganState
): void {
  const spec = ORGAN_SPECS.VOLATILE_BLISTER;
  const radius = spec.blisterExplosionRadius ?? 175;
  const blastImpulse = spec.blisterExplosionImpulse ?? 6100;
  const selfRecoil = spec.blisterSelfRecoilImpulse ?? 2100;
  const blastDamage = spec.blisterExplosionDamage ?? 26;

  // Disable blister for 6s regrow timer & update mass properties immediately
  organ.disabledTicks = spec.blisterRegrowTicks ?? 360;
  organ.cooldownTicks = spec.cooldownTicks;
  organ.flashTicks = 12;
  recomputeMassProperties(owner);

  // Apply mild self-recoil inward from the blister mount
  const dxSelf = owner.x - organ.worldX;
  const dySelf = owner.y - organ.worldY;
  const dSelf = Math.hypot(dxSelf, dySelf) || 1;
  applyImpulseAtWorldPoint(
    owner,
    (dxSelf / dSelf) * selfRecoil,
    (dySelf / dSelf) * selfRecoil,
    organ.worldX,
    organ.worldY
  );

  // Apply massive radial knockback + AoE damage to nearby enemies
  for (let i = 0; i < ctx.creatures.length; i++) {
    const target = ctx.creatures[i];
    if (!target.alive || target.id === owner.id) continue;

    const dx = target.x - organ.worldX;
    const dy = target.y - organ.worldY;
    const dist = Math.hypot(dx, dy);
    const effectiveDist = Math.max(0, dist - target.coreRadius);
    if (effectiveDist > radius) continue;

    const falloff = Math.max(0.28, 1 - effectiveDist / (radius * 1.12));
    const nx = dist > 1e-5 ? dx / dist : Math.cos(organ.worldAngle);
    const ny = dist > 1e-5 ? dy / dist : Math.sin(organ.worldAngle);

    applyImpulseAtWorldPoint(
      target,
      nx * blastImpulse * falloff,
      ny * blastImpulse * falloff,
      target.x - nx * target.coreRadius * 0.4,
      target.y - ny * target.coreRadius * 0.4
    );

    // Check if target's closest organ facing the blast is a Chitin Plate
    const facingPart = findFacingPart(target, organ.worldX, organ.worldY);
    ctx.applyDamage(target, blastDamage * falloff, facingPart, organ.worldX, organ.worldY);
  }

  ctx.emitCue("BLISTER_EXPLODE", organ.worldX, organ.worldY, 1.0, radius, spec.accentColor);
  ctx.requestHitStop(SIM_CONFIG.blisterHitStopTicks);
}

/**
 * Finds whether a radial blast or projectile hits an organ circle (like Chitin Plate) on the facing arc.
 */
export function findFacingPart(
  target: CreatureEntity,
  sourceX: number,
  sourceY: number
): ContactPartRef {
  let bestIndex: number | null = null;
  let bestDist = Infinity;
  for (let i = 0; i < target.organs.length; i++) {
    const org = target.organs[i];
    if (org.disabledTicks > 0) continue;
    const d = Math.hypot(org.worldX - sourceX, org.worldY - sourceY);
    if (d < bestDist) {
      bestDist = d;
      bestIndex = i;
    }
  }
  const coreDist = Math.hypot(target.x - sourceX, target.y - sourceY);
  if (bestIndex !== null && bestDist < coreDist - 6) {
    return {
      kind: "ORGAN",
      organIndex: bestIndex,
      organId: target.organs[bestIndex].mount.organId,
    };
  }
  return { kind: "CORE", organIndex: null, organId: null };
}

export const ORGAN_PLUGINS: Record<OrganId, OrganPlugin> = {
  JET_FLAGELLA: {
    id: "JET_FLAGELLA",
    onSubstepForce(creature, organ, input) {
      const spec = ORGAN_SPECS.JET_FLAGELLA;
      const thrustMag = spec.continuousThrust ?? 2600;
      // Nozzle points outward along worldAngle; thrust pushes opposite (-cos, -sin)
      const tx = -Math.cos(organ.worldAngle);
      const ty = -Math.sin(organ.worldAngle);
      const fxBody = Math.cos(creature.angle);
      const fyBody = Math.sin(creature.angle);
      const forwardDot = tx * fxBody + ty * fyBody;

      // Forward throttle fires all rear-aligned AND tangential jets (so spin-saw builds spin on W!)
      if (input.throttle > 0.05 && forwardDot >= -0.35) {
        const scale = Math.min(1, input.throttle);
        applyForceAtWorldPoint(
          creature,
          tx * thrustMag * scale,
          ty * thrustMag * scale,
          organ.worldX,
          organ.worldY
        );
      } else if (input.throttle < -0.05 && forwardDot < -0.25) {
        // Reverse throttle fires forward-pointing braking jets
        const scale = Math.min(1, -input.throttle);
        applyForceAtWorldPoint(
          creature,
          tx * thrustMag * scale,
          ty * thrustMag * scale,
          organ.worldX,
          organ.worldY
        );
      }
    },
    onTickActive(ctx, creature, organ, input) {
      if (!input.boost || organ.cooldownTicks > 0) return;
      const spec = ORGAN_SPECS.JET_FLAGELLA;
      const burst = spec.burstImpulse ?? 2750;
      const tx = -Math.cos(organ.worldAngle);
      const ty = -Math.sin(organ.worldAngle);

      applyImpulseAtWorldPoint(
        creature,
        tx * burst,
        ty * burst,
        organ.worldX,
        organ.worldY
      );
      organ.cooldownTicks = spec.burstCooldownTicks ?? 54;
      organ.flashTicks = 12;
      ctx.emitCue("JET_BURST", organ.worldX, organ.worldY, 0.85, 28, spec.accentColor);
    },
  },

  BONE_SPIKE: {
    id: "BONE_SPIKE",
    onContact(ctx, self, selfOrgan, other, otherPart, event, outNx, outNy) {
      if (selfOrgan.cooldownTicks > 0) return;
      if (event.closingSpeed < 30) return;
      const spec = ORGAN_SPECS.BONE_SPIKE;

      const tipX = Math.cos(selfOrgan.worldAngle);
      const tipY = Math.sin(selfOrgan.worldAngle);
      // Alignment between spike tip and contact normal pointing outward from self -> other
      const alignment = Math.max(0.35, tipX * outNx + tipY * outNy);

      const rawDamage =
        ((spec.spikeBaseDamage ?? 7) +
          event.closingSpeed * (spec.spikeSpeedScale ?? 0.072)) *
        alignment;

      const dealt = ctx.applyDamage(other, rawDamage, otherPart, event.worldX, event.worldY);

      // Bonus puncture knockback along the spike tip vector
      const bonusKb =
        (spec.spikeBonusKnockback ?? 1850) *
        Math.min(1.4, event.closingSpeed / 220) *
        alignment;
      applyImpulseAtWorldPoint(
        other,
        outNx * bonusKb,
        outNy * bonusKb,
        event.worldX,
        event.worldY
      );

      selfOrgan.cooldownTicks = spec.cooldownTicks;
      selfOrgan.flashTicks = 9;
      const intensity = Math.min(1.2, event.closingSpeed / 260);
      ctx.emitCue("SPIKE_HIT", event.worldX, event.worldY, intensity, 22, spec.accentColor);

      if (dealt >= 14 && event.closingSpeed >= SIM_CONFIG.heavyImpactHitStopThreshold) {
        ctx.requestHitStop(SIM_CONFIG.spikeHitStopTicks);
      }
    },
  },

  BUMPER_SAC: {
    id: "BUMPER_SAC",
    onTickActive(ctx, creature, organ, input) {
      if (!input.boost || organ.cooldownTicks > 0) return;
      const spec = ORGAN_SPECS.BUMPER_SAC;
      const radius = spec.bumperBlastRadius ?? 155;
      const impulse = spec.bumperBlastImpulse ?? 4400;
      const damage = spec.bumperBlastDamage ?? 8;

      organ.cooldownTicks = spec.cooldownTicks;
      organ.flashTicks = 14;

      for (let i = 0; i < ctx.creatures.length; i++) {
        const target = ctx.creatures[i];
        if (!target.alive || target.id === creature.id) continue;

        const dx = target.x - organ.worldX;
        const dy = target.y - organ.worldY;
        const dist = Math.hypot(dx, dy);
        const effDist = Math.max(0, dist - target.coreRadius);
        if (effDist > radius) continue;

        const falloff = Math.max(0.35, 1 - effDist / (radius * 1.15));
        const nx = dist > 1e-5 ? dx / dist : Math.cos(organ.worldAngle);
        const ny = dist > 1e-5 ? dy / dist : Math.sin(organ.worldAngle);

        applyImpulseAtWorldPoint(
          target,
          nx * impulse * falloff,
          ny * impulse * falloff,
          target.x - nx * target.coreRadius * 0.3,
          target.y - ny * target.coreRadius * 0.3
        );

        const hitPart = findFacingPart(target, organ.worldX, organ.worldY);
        ctx.applyDamage(target, damage * falloff, hitPart, organ.worldX, organ.worldY);
      }

      ctx.emitCue("BUMPER_BLAST", organ.worldX, organ.worldY, 1.0, radius, spec.accentColor);
    },
    onContact(ctx, _self, selfOrgan, _other, _otherPart, event) {
      if (event.closingSpeed < 45) return;
      selfOrgan.flashTicks = 10;
      const intensity = Math.min(1.2, event.closingSpeed / 240);
      ctx.emitCue(
        "BUMPER_BOING",
        event.worldX,
        event.worldY,
        intensity,
        36,
        ORGAN_SPECS.BUMPER_SAC.accentColor
      );
      if (event.closingSpeed >= SIM_CONFIG.heavyImpactHitStopThreshold) {
        ctx.requestHitStop(SIM_CONFIG.heavyImpactHitStopTicks);
      }
    },
  },

  HARPOON_TENDRIL: {
    id: "HARPOON_TENDRIL",
    onTickActive(ctx, creature, organ, input) {
      if (!input.firePrimary || organ.cooldownTicks > 0) return;
      const spec = ORGAN_SPECS.HARPOON_TENDRIL;
      const dirX = Math.cos(organ.worldAngle);
      const dirY = Math.sin(organ.worldAngle);
      const speed = spec.harpoonSpeed ?? 740;

      ctx.spawnProjectile({
        ownerCreatureId: creature.id,
        kind: "HARPOON",
        sourceSocket: organ.mount.socket,
        x: organ.worldX + dirX * (organ.radius + 6),
        y: organ.worldY + dirY * (organ.radius + 6),
        vx: creature.vx * 0.35 + dirX * speed,
        vy: creature.vy * 0.35 + dirY * speed,
        radius: 8,
        damage: 5,
        knockback: 400,
        ticksRemaining: spec.harpoonRangeTicks ?? 42,
      });

      organ.cooldownTicks = spec.cooldownTicks;
      organ.flashTicks = 10;
      ctx.emitCue("HARPOON_FIRE", organ.worldX, organ.worldY, 0.8, 18, spec.accentColor);
    },
  },

  RECOIL_SPITTER: {
    id: "RECOIL_SPITTER",
    onTickActive(ctx, creature, organ, input) {
      if (!input.firePrimary || organ.cooldownTicks > 0) return;
      const spec = ORGAN_SPECS.RECOIL_SPITTER;
      const dirX = Math.cos(organ.worldAngle);
      const dirY = Math.sin(organ.worldAngle);
      const speed = spec.spitterGlobSpeed ?? 560;
      const recoil = spec.spitterRecoilImpulse ?? 2200;

      // Spawn heavy acid glob outward along worldAngle
      ctx.spawnProjectile({
        ownerCreatureId: creature.id,
        kind: "ACID_GLOB",
        x: organ.worldX + dirX * (organ.radius + 8),
        y: organ.worldY + dirY * (organ.radius + 8),
        vx: creature.vx * 0.35 + dirX * speed,
        vy: creature.vy * 0.35 + dirY * speed,
        radius: spec.spitterGlobRadius ?? 9,
        damage: spec.spitterGlobDamage ?? 15,
        knockback: spec.spitterGlobKnockback ?? 1800,
        ticksRemaining: spec.spitterGlobTicks ?? 64,
      });

      // Equal-and-opposite Newton's 3rd Law recoil impulse applied at the spitter's world point!
      applyImpulseAtWorldPoint(
        creature,
        -dirX * recoil,
        -dirY * recoil,
        organ.worldX,
        organ.worldY
      );

      organ.cooldownTicks = spec.cooldownTicks;
      organ.flashTicks = 9;
      ctx.emitCue("SPITTER_FIRE", organ.worldX, organ.worldY, 0.85, 22, spec.accentColor);
    },
  },

  GRINDER_MAW: {
    id: "GRINDER_MAW",
    onContact(ctx, self, selfOrgan, other, otherPart, event, outNx, outNy) {
      if (selfOrgan.cooldownTicks > 0) return;
      const spec = ORGAN_SPECS.GRINDER_MAW;

      ctx.applyDamage(
        other,
        spec.grinderDamagePerHit ?? 4.2,
        otherPart,
        event.worldX,
        event.worldY
      );

      // Brief gripping snare impulse pulls target slightly into the maw & damps relative escape
      const snare = spec.grinderSnareImpulse ?? 880;
      const relVx = other.vx - self.vx;
      const relVy = other.vy - self.vy;
      const relSpeed = Math.hypot(relVx, relVy);
      const dampX = relSpeed > 1e-4 ? -(relVx / relSpeed) * snare * 0.55 : 0;
      const dampY = relSpeed > 1e-4 ? -(relVy / relSpeed) * snare * 0.55 : 0;

      applyImpulseAtWorldPoint(
        other,
        -outNx * snare * 0.45 + dampX,
        -outNy * snare * 0.45 + dampY,
        event.worldX,
        event.worldY
      );

      selfOrgan.cooldownTicks = spec.grinderTickCooldown ?? 7;
      selfOrgan.flashTicks = 6;
      ctx.emitCue("GRINDER_SHRED", event.worldX, event.worldY, 0.75, 18, spec.accentColor);
    },
  },

  VOLATILE_BLISTER: {
    id: "VOLATILE_BLISTER",
    onTickActive(ctx, creature, organ, input) {
      if (!input.firePrimary || organ.disabledTicks > 0 || organ.cooldownTicks > 0) return;
      detonateBlister(ctx, creature, organ);
    },
    onContact(ctx, self, selfOrgan, _other, _otherPart, event) {
      if (selfOrgan.disabledTicks > 0) return;
      const threshold = ORGAN_SPECS.VOLATILE_BLISTER.blisterTriggerSpeed ?? 175;
      if (event.closingSpeed >= threshold) {
        detonateBlister(ctx, self, selfOrgan);
      }
    },
  },

  CHITIN_PLATE: {
    id: "CHITIN_PLATE",
    modifyIncomingDamage(_self, selfOrgan, rawDamage) {
      selfOrgan.flashTicks = 8;
      const reduction = ORGAN_SPECS.CHITIN_PLATE.chitinDamageReduction ?? 0.75;
      return rawDamage * (1 - reduction);
    },
  },
};

export interface BlueprintPhysicsPreview {
  totalMass: number;
  momentOfInertia: number;
  netForwardThrust: number;
  netRightThrust: number;
  netSpinTorque: number; // Positive = clockwise, Negative = counter-clockwise
  recoilForward: number;
  recoilTorque: number;
  organVectors: Array<{
    socket: SocketIndex;
    organId: OrganId;
    localX: number;
    localY: number;
    kind: "THRUST" | "RECOIL" | "NONE";
    vx: number;
    vy: number;
  }>;
}

/**
 * Pure physics preview calculator for the Creature Lab UI.
 * Computes exact mass, parallel-axis inertia, and thrust/recoil/torque vectors from config constants.
 */
export function computeBlueprintPhysicsPreview(
  blueprint: CreatureBlueprint
): BlueprintPhysicsPreview {
  let totalMass = SIM_CONFIG.coreMass;
  let inertia =
    0.5 * SIM_CONFIG.coreMass * SIM_CONFIG.coreRadius * SIM_CONFIG.coreRadius;
  let netForwardThrust = 0;
  let netRightThrust = 0;
  let netSpinTorque = 0;
  let recoilForward = 0;
  let recoilTorque = 0;

  const organVectors: BlueprintPhysicsPreview["organVectors"] = [];

  for (const mount of blueprint.organs) {
    const spec = ORGAN_SPECS[mount.organId];
    const socketAngle = getSocketAngleRad(mount.socket);
    const localX = Math.cos(socketAngle) * spec.socketDistance;
    const localY = Math.sin(socketAngle) * spec.socketDistance;
    const worldAngle = socketAngle + mount.mountAngleOffsetRad;

    totalMass += spec.mass;
    inertia += spec.mass * (0.5 * spec.radius * spec.radius + localX * localX + localY * localY);

    if (mount.organId === "JET_FLAGELLA") {
      const tx = -Math.cos(worldAngle);
      const ty = -Math.sin(worldAngle);
      const fx = tx * (spec.continuousThrust ?? 2600);
      const fy = ty * (spec.continuousThrust ?? 2600);
      const rLen = Math.hypot(localX, localY) || 1;
      const torqueLever = Math.abs((localX * ty - localY * tx) / rLen);
      if (tx >= -0.35 || torqueLever >= 0.45) {
        netForwardThrust += fx;
        netRightThrust += fy;
        netSpinTorque += localX * fy - localY * fx;
      }
      organVectors.push({
        socket: mount.socket,
        organId: mount.organId,
        localX,
        localY,
        kind: "THRUST",
        vx: -Math.cos(worldAngle),
        vy: -Math.sin(worldAngle),
      });
    } else if (mount.organId === "RECOIL_SPITTER") {
      const rx = -Math.cos(worldAngle) * (spec.spitterRecoilImpulse ?? 2200);
      const ry = -Math.sin(worldAngle) * (spec.spitterRecoilImpulse ?? 2200);
      recoilForward += rx;
      recoilTorque += localX * ry - localY * rx;
      organVectors.push({
        socket: mount.socket,
        organId: mount.organId,
        localX,
        localY,
        kind: "RECOIL",
        vx: -Math.cos(worldAngle),
        vy: -Math.sin(worldAngle),
      });
    } else {
      organVectors.push({
        socket: mount.socket,
        organId: mount.organId,
        localX,
        localY,
        kind: "NONE",
        vx: Math.cos(worldAngle),
        vy: Math.sin(worldAngle),
      });
    }
  }

  return {
    totalMass,
    momentOfInertia: inertia,
    netForwardThrust,
    netRightThrust,
    netSpinTorque,
    recoilForward,
    recoilTorque,
    organVectors,
  };
}
