import { ORGAN_SPECS, SIM_CONFIG, getSocketAngleRad } from "../config.ts";
import {
  getCreatureThrustMultiplier,
  getLowHpKnockbackMultiplier,
  hasMutation,
} from "./mutations.ts";
import {
  applyForceAtWorldPoint,
  applyImpulseAtWorldPoint,
  applyImpulseToToy,
  recomputeMassProperties,
} from "./physics.ts";
import {
  getAdjacentSockets,
  getSynergyPartnerSocket,
  socketHasSynergy,
} from "./synergies.ts";
import type {
  ArenaToyEntity,
  ContactEvent,
  ContactPartRef,
  ControlInput,
  CreatureBlueprint,
  CreatureEntity,
  MountedOrganState,
  OrganId,
  ProjectileKind,
  SimEventCueKind,
  SocketIndex,
  TetherConstraint,
} from "./types.ts";

/**
 * Organ Plugin Context — exposes ONLY safe Force/Impulse/Damage/Spawn primitives.
 * Organs NEVER touch body.x, body.y, body.vx, body.vy, body.angle, or body.angularVelocity.
 */
export interface OrganHookContext {
  creatures: readonly CreatureEntity[];
  arenaToys: readonly ArenaToyEntity[];
  tethers: readonly TetherConstraint[];
  knockbackScalingEnabled: boolean;
  applyDamage(
    target: CreatureEntity,
    rawDamage: number,
    hitPart: ContactPartRef,
    sourceX: number,
    sourceY: number,
    attacker?: CreatureEntity,
    isAoEBlast?: boolean
  ): number;
  applyScaledKnockback(
    target: CreatureEntity,
    ix: number,
    iy: number,
    wx: number,
    wy: number
  ): void;
  healCreature(target: CreatureEntity, amount: number): void;
  spawnProjectile(params: {
    ownerCreatureId: number;
    kind: ProjectileKind;
    sourceSocket?: SocketIndex;
    x: number;
    y: number;
    vx: number;
    vy: number;
    radius: number;
    damage: number;
    knockback: number;
    ticksRemaining: number;
    explosionRadius?: number;
    pierceRemaining?: number;
  }): void;
  scheduleDelayedFire(creatureId: number, organIndex: number, delayTicks: number): void;
  triggerChainReaction(creature: CreatureEntity, originSocket: SocketIndex): void;
  emitCue(
    kind: SimEventCueKind,
    x: number,
    y: number,
    intensity: number,
    radius?: number,
    color?: string,
    label?: string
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
    organIndex: number,
    input: ControlInput,
    forceFreeFire?: boolean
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
    ctx: OrganHookContext,
    self: CreatureEntity,
    selfOrgan: MountedOrganState,
    rawDamage: number,
    sourceX: number,
    sourceY: number
  ) => number;
}

/**
 * Fires a Bumper Sac radial shockwave blast (used by Spacebar, Slingshot Whip synergy, and Chain Reaction).
 */
export function fireBumperBlast(
  ctx: OrganHookContext,
  creature: CreatureEntity,
  organ: MountedOrganState,
  opts: {
    overcharged?: boolean;
    freeTrigger?: boolean;
    fromChain?: boolean;
  } = {}
): void {
  const spec = ORGAN_SPECS.BUMPER_SAC;
  const radius =
    (spec.bumperBlastRadius ?? 175) * (opts.overcharged ? 1.15 : 1);
  const impulse =
    (spec.bumperBlastImpulse ?? 9200) *
    (opts.overcharged ? SIM_CONFIG.synergySlingshotImpulseMult : 1);
  const damage = (spec.bumperBlastDamage ?? 10) * (opts.overcharged ? 1.35 : 1);

  if (!opts.freeTrigger) {
    organ.cooldownTicks = spec.cooldownTicks;
  }
  organ.flashTicks = 16;

  // Blast nearby enemy creatures with Smash-style low-HP scaling
  for (let i = 0; i < ctx.creatures.length; i++) {
    const target = ctx.creatures[i];
    if (!target.alive || target.id === creature.id) continue;
    if (target.isClone && target.ownerCreatureId === creature.id) continue;

    const dx = target.x - organ.worldX;
    const dy = target.y - organ.worldY;
    const dist = Math.hypot(dx, dy);
    const effDist = Math.max(0, dist - target.coreRadius);
    if (effDist > radius) continue;

    const falloff = Math.max(0.38, 1 - effDist / (radius * 1.12));
    const nx = dist > 1e-5 ? dx / dist : Math.cos(organ.worldAngle);
    const ny = dist > 1e-5 ? dy / dist : Math.sin(organ.worldAngle);

    ctx.applyScaledKnockback(
      target,
      nx * impulse * falloff,
      ny * impulse * falloff,
      target.x - nx * target.coreRadius * 0.3,
      target.y - ny * target.coreRadius * 0.3
    );

    const hitPart = findFacingPart(target, organ.worldX, organ.worldY);
    ctx.applyDamage(
      target,
      damage * falloff,
      hitPart,
      organ.worldX,
      organ.worldY,
      creature,
      true
    );
  }

  // Blast nearby Spore Mines across the dish!
  for (let i = 0; i < ctx.arenaToys.length; i++) {
    const toy = ctx.arenaToys[i];
    if (toy.isStatic || toy.disabledTicks > 0) continue;
    const dx = toy.x - organ.worldX;
    const dy = toy.y - organ.worldY;
    const dist = Math.hypot(dx, dy);
    if (dist - toy.radius > radius) continue;
    const falloff = Math.max(0.45, 1 - dist / (radius * 1.15));
    const nx = dist > 1e-5 ? dx / dist : Math.cos(organ.worldAngle);
    const ny = dist > 1e-5 ? dy / dist : Math.sin(organ.worldAngle);
    applyImpulseToToy(toy, nx * impulse * 0.55 * falloff, ny * impulse * 0.55 * falloff);
  }

  ctx.emitCue(
    opts.overcharged ? "SLINGSHOT_BLAST" : "BUMPER_BLAST",
    organ.worldX,
    organ.worldY,
    opts.overcharged ? 1.25 : 1.05,
    radius,
    spec.accentColor,
    opts.overcharged ? "WHIP BLAST!" : undefined
  );

  if (!opts.fromChain) {
    ctx.triggerChainReaction(creature, organ.mount.socket);
  }
}

export function detonateBlister(
  ctx: OrganHookContext,
  owner: CreatureEntity,
  organ: MountedOrganState,
  opts: {
    reactiveDirectional?: boolean;
    dirX?: number;
    dirY?: number;
    fromChain?: boolean;
  } = {}
): void {
  const spec = ORGAN_SPECS.VOLATILE_BLISTER;
  const isReactive = opts.reactiveDirectional ?? false;
  const radius = spec.blisterExplosionRadius ?? 195;
  const blastImpulse = isReactive
    ? SIM_CONFIG.synergyReactiveCarapaceImpulse
    : spec.blisterExplosionImpulse ?? 13200;
  const selfRecoil = isReactive ? 0 : spec.blisterSelfRecoilImpulse ?? 3400;
  const blastDamage = isReactive
    ? SIM_CONFIG.synergyReactiveCarapaceDamage
    : spec.blisterExplosionDamage ?? 27;

  if (isReactive) {
    // REACTIVE_CARAPACE does NOT put Blister on 6s regrow; uses 3s reactive cooldown!
    organ.synergyCooldownTicks = SIM_CONFIG.synergyReactiveCarapaceCooldownTicks;
    organ.flashTicks = 14;
  } else {
    organ.disabledTicks = spec.blisterRegrowTicks ?? 360;
    organ.cooldownTicks = spec.cooldownTicks;
    organ.flashTicks = 14;
    recomputeMassProperties(owner);
  }

  // Self-recoil (zero for REACTIVE_CARAPACE)
  if (selfRecoil > 0) {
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
  }

  // Apply massive radial/directional knockback + AoE damage to nearby enemies
  for (let i = 0; i < ctx.creatures.length; i++) {
    const target = ctx.creatures[i];
    if (!target.alive || target.id === owner.id) continue;
    if (target.isClone && target.ownerCreatureId === owner.id) continue;

    const dx = target.x - organ.worldX;
    const dy = target.y - organ.worldY;
    const dist = Math.hypot(dx, dy);
    const effectiveDist = Math.max(0, dist - target.coreRadius);
    if (effectiveDist > radius) continue;

    const falloff = Math.max(0.35, 1 - effectiveDist / (radius * 1.12));
    const nx =
      isReactive && opts.dirX !== undefined
        ? opts.dirX
        : dist > 1e-5
        ? dx / dist
        : Math.cos(organ.worldAngle);
    const ny =
      isReactive && opts.dirY !== undefined
        ? opts.dirY
        : dist > 1e-5
        ? dy / dist
        : Math.sin(organ.worldAngle);

    ctx.applyScaledKnockback(
      target,
      nx * blastImpulse * falloff,
      ny * blastImpulse * falloff,
      target.x - nx * target.coreRadius * 0.4,
      target.y - ny * target.coreRadius * 0.4
    );

    const facingPart = findFacingPart(target, organ.worldX, organ.worldY);
    ctx.applyDamage(
      target,
      blastDamage * falloff,
      facingPart,
      organ.worldX,
      organ.worldY,
      owner,
      true
    );
  }

  // Also launch Spore Mines in blast radius!
  for (let i = 0; i < ctx.arenaToys.length; i++) {
    const toy = ctx.arenaToys[i];
    if (toy.isStatic || toy.disabledTicks > 0) continue;
    const dx = toy.x - organ.worldX;
    const dy = toy.y - organ.worldY;
    const dist = Math.hypot(dx, dy);
    if (dist - toy.radius > radius) continue;
    const falloff = Math.max(0.4, 1 - dist / (radius * 1.15));
    const nx = dist > 1e-5 ? dx / dist : Math.cos(organ.worldAngle);
    const ny = dist > 1e-5 ? dy / dist : Math.sin(organ.worldAngle);
    applyImpulseToToy(toy, nx * blastImpulse * 0.45 * falloff, ny * blastImpulse * 0.45 * falloff);
  }

  ctx.emitCue(
    isReactive ? "REACTIVE_BLAST" : "BLISTER_EXPLODE",
    organ.worldX,
    organ.worldY,
    isReactive ? 1.15 : 1.3,
    radius,
    spec.accentColor,
    isReactive ? "REACTIVE!" : undefined
  );
  ctx.requestHitStop(isReactive ? 2 : SIM_CONFIG.blisterHitStopTicks);

  if (!isReactive && !opts.fromChain) {
    ctx.triggerChainReaction(owner, organ.mount.socket);
  }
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
      const thrustMag = (spec.continuousThrust ?? 3350) * getCreatureThrustMultiplier(creature);
      const tx = -Math.cos(organ.worldAngle);
      const ty = -Math.sin(organ.worldAngle);
      const rx = organ.worldX - creature.x;
      const ry = organ.worldY - creature.y;
      const rLen = Math.hypot(rx, ry) || 1;
      const torqueLever = Math.abs((rx * ty - ry * tx) / rLen);

      const scheme = input.scheme ?? "DIRECTIONAL";
      if (scheme === "DIRECTIONAL") {
        const moveLen = Math.hypot(input.moveX, input.moveY);
        if (moveLen > 0.05) {
          const ux = input.moveX / moveLen;
          const uy = input.moveY / moveLen;
          const scale = Math.min(1, moveLen);
          const isSpinJet =
            Math.abs(organ.mount.mountAngleOffsetRad) >= SIM_CONFIG.spinJetAngleThresholdRad;

          if (!isSpinJet) {
            // Gimbaled Swim Jet (-30°, 0°, +30°): clean directional thrust at center of mass (zero accidental spin!)
            applyForceAtWorldPoint(
              creature,
              ux * thrustMag * 0.85 * scale,
              uy * thrustMag * 0.85 * scale,
              creature.x,
              creature.y
            );
          } else {
            // Explicit Spin Jet (±60°): full tangential off-center Beyblade torque!
            applyForceAtWorldPoint(
              creature,
              tx * thrustMag * scale,
              ty * thrustMag * scale,
              organ.worldX,
              organ.worldY
            );
          }
        }
        return;
      }

      const fxBody = Math.cos(creature.angle);
      const fyBody = Math.sin(creature.angle);
      const forwardDot = tx * fxBody + ty * fyBody;

      if (input.throttle > 0.05 && (forwardDot >= -0.35 || torqueLever >= 0.45)) {
        const scale = Math.min(1, input.throttle);
        applyForceAtWorldPoint(
          creature,
          tx * thrustMag * scale,
          ty * thrustMag * scale,
          organ.worldX,
          organ.worldY
        );
      } else if (input.throttle < -0.05 && forwardDot < -0.25) {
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
    onTickActive(ctx, creature, organ, _organIndex, input, forceFreeFire) {
      if (!forceFreeFire && (!input.boost || organ.cooldownTicks > 0)) return;
      const spec = ORGAN_SPECS.JET_FLAGELLA;
      const burst = (spec.burstImpulse ?? 4400) * getCreatureThrustMultiplier(creature);
      const scheme = input.scheme ?? "DIRECTIONAL";
      const isSpinJet =
        Math.abs(organ.mount.mountAngleOffsetRad) >= SIM_CONFIG.spinJetAngleThresholdRad;

      if (scheme === "DIRECTIONAL" && !isSpinJet) {
        // Gimbaled Dash Burst: dashes crisply along WASD intent (or facing angle if stationary)
        const moveLen = Math.hypot(input.moveX, input.moveY);
        const dx = moveLen > 0.05 ? input.moveX / moveLen : Math.cos(creature.angle);
        const dy = moveLen > 0.05 ? input.moveY / moveLen : Math.sin(creature.angle);
        applyImpulseAtWorldPoint(
          creature,
          dx * burst,
          dy * burst,
          creature.x,
          creature.y
        );
      } else {
        const tx = -Math.cos(organ.worldAngle);
        const ty = -Math.sin(organ.worldAngle);
        applyImpulseAtWorldPoint(
          creature,
          tx * burst,
          ty * burst,
          organ.worldX,
          organ.worldY
        );
      }
      if (!forceFreeFire) {
        organ.cooldownTicks = spec.burstCooldownTicks ?? 50;
      }
      organ.flashTicks = 12;
      ctx.emitCue("JET_BURST", organ.worldX, organ.worldY, 0.9, 34, spec.accentColor);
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
      const alignment = Math.max(0.35, tipX * outNx + tipY * outNy);

      const isSuperheated = selfOrgan.superheated;
      const hasRipper = socketHasSynergy(
        self.activeSynergies,
        selfOrgan.mount.socket,
        "SERRATED_RIPPER"
      );

      const spinBonus =
        Math.abs(self.angularVelocity) >= 4.0
          ? 1 + Math.min(0.28, (Math.abs(self.angularVelocity) - 4.0) * 0.04)
          : 1;

      let rawDamage =
        ((spec.spikeBaseDamage ?? 8.5) +
          event.closingSpeed * (spec.spikeSpeedScale ?? 0.078)) *
        alignment *
        spinBonus;

      if (isSuperheated) {
        rawDamage += SIM_CONFIG.synergySuperheatedBonusDamage;
      }
      if (hasRipper && event.closingSpeed > 135) {
        rawDamage += SIM_CONFIG.synergyRipperBonusDamage;
      }

      const dealt = ctx.applyDamage(
        other,
        rawDamage,
        otherPart,
        event.worldX,
        event.worldY,
        self
      );

      // Puncture knockback along spike tip vector (boosted +55% if Superheated Lance!)
      const kbMult = isSuperheated ? SIM_CONFIG.synergySuperheatedKnockbackMult : 1;
      const bonusKb =
        (spec.spikeBonusKnockback ?? 3100) *
        Math.min(1.5, Math.max(0.65, event.closingSpeed / 210)) *
        alignment *
        kbMult;

      ctx.applyScaledKnockback(
        other,
        outNx * bonusKb,
        outNy * bonusKb,
        event.worldX,
        event.worldY
      );

      // SERRATED_RIPPER: violent tangential spin impulse on victim to whip them off-aim
      if (hasRipper && event.closingSpeed > 120) {
        const tangX = -outNy;
        const tangY = outNx;
        const spinImp = SIM_CONFIG.synergyRipperSpinImpulse;
        applyImpulseAtWorldPoint(
          other,
          tangX * spinImp * 0.45,
          tangY * spinImp * 0.45,
          other.x + outNx * other.coreRadius,
          other.y + outNy * other.coreRadius
        );
        ctx.emitCue(
          "GRINDER_SHRED",
          event.worldX,
          event.worldY,
          0.95,
          26,
          "#e879f9",
          "RIPPED!"
        );
      }

      selfOrgan.cooldownTicks = spec.cooldownTicks;
      selfOrgan.flashTicks = 10;
      const intensity = Math.min(1.3, event.closingSpeed / 240);
      ctx.emitCue(
        isSuperheated ? "SUPERHEATED_HIT" : "SPIKE_HIT",
        event.worldX,
        event.worldY,
        isSuperheated ? Math.max(1.1, intensity) : intensity,
        isSuperheated ? 40 : 26,
        isSuperheated ? "#38bdf8" : spec.accentColor,
        isSuperheated ? "SUPERHEATED!" : undefined
      );

      if (dealt >= 14 && event.closingSpeed >= SIM_CONFIG.heavyImpactHitStopThreshold) {
        ctx.requestHitStop(SIM_CONFIG.spikeHitStopTicks);
      }
    },
  },

  BUMPER_SAC: {
    id: "BUMPER_SAC",
    onTickActive(ctx, creature, organ, _organIndex, input, forceFreeFire) {
      if (!forceFreeFire && (!input.boost || organ.cooldownTicks > 0)) return;
      fireBumperBlast(ctx, creature, organ, {
        overcharged: false,
        freeTrigger: Boolean(forceFreeFire),
        fromChain: Boolean(forceFreeFire),
      });
    },
    onContact(ctx, self, selfOrgan, _other, _otherPart, event) {
      if (event.closingSpeed < 45) return;
      selfOrgan.flashTicks = 12;
      const intensity = Math.min(1.25, event.closingSpeed / 230);
      ctx.emitCue(
        "BUMPER_BOING",
        event.worldX,
        event.worldY,
        intensity,
        42,
        ORGAN_SPECS.BUMPER_SAC.accentColor
      );

      // PINBALL_THRUSTER: bounce > 120 refreshes adjacent Jet Boost cooldown & adds spin impulse!
      if (event.closingSpeed > SIM_CONFIG.synergyPinballTriggerSpeed) {
        const jetSocket = getSynergyPartnerSocket(
          self.activeSynergies,
          selfOrgan.mount.socket,
          "PINBALL_THRUSTER"
        );
        if (jetSocket !== null) {
          const jetOrgan = self.organs.find((o) => o.mount.socket === jetSocket);
          if (jetOrgan) {
            jetOrgan.cooldownTicks = 0;
            jetOrgan.flashTicks = 12;
            const tx = -Math.cos(jetOrgan.worldAngle);
            const ty = -Math.sin(jetOrgan.worldAngle);
            applyImpulseAtWorldPoint(
              self,
              tx * SIM_CONFIG.synergyPinballSpinImpulse,
              ty * SIM_CONFIG.synergyPinballSpinImpulse,
              jetOrgan.worldX,
              jetOrgan.worldY
            );
            ctx.emitCue(
              "JET_BURST",
              jetOrgan.worldX,
              jetOrgan.worldY,
              0.9,
              32,
              "#fde047",
              "PINBALL!"
            );
          }
        }
      }

      if (event.closingSpeed >= SIM_CONFIG.heavyImpactHitStopThreshold) {
        ctx.requestHitStop(SIM_CONFIG.heavyImpactHitStopTicks);
      }
    },
  },

  HARPOON_TENDRIL: {
    id: "HARPOON_TENDRIL",
    onTickActive(ctx, creature, organ, organIndex, input, forceFreeFire) {
      if (!forceFreeFire && (!input.firePrimary || organ.cooldownTicks > 0)) return;
      const spec = ORGAN_SPECS.HARPOON_TENDRIL;
      const dirX = Math.cos(organ.worldAngle);
      const dirY = Math.sin(organ.worldAngle);
      const speed = spec.harpoonSpeed ?? 820;

      ctx.spawnProjectile({
        ownerCreatureId: creature.id,
        kind: "HARPOON",
        sourceSocket: organ.mount.socket,
        x: organ.worldX + dirX * (organ.radius + 6),
        y: organ.worldY + dirY * (organ.radius + 6),
        vx: creature.vx * 0.35 + dirX * speed,
        vy: creature.vy * 0.35 + dirY * speed,
        radius: 9,
        damage: 6,
        knockback: 550,
        ticksRemaining: spec.harpoonRangeTicks ?? 42,
      });

      if (!forceFreeFire) {
        organ.cooldownTicks = spec.cooldownTicks;
        if (hasMutation(creature, "DOUBLE_TAP_REFLEX")) {
          ctx.scheduleDelayedFire(
            creature.id,
            organIndex,
            SIM_CONFIG.mutationDoubleTapDelayTicks
          );
        }
      }
      organ.flashTicks = 10;
      ctx.emitCue("HARPOON_FIRE", organ.worldX, organ.worldY, 0.85, 22, spec.accentColor);
    },
  },

  RECOIL_SPITTER: {
    id: "RECOIL_SPITTER",
    onTickActive(ctx, creature, organ, organIndex, input, forceFreeFire) {
      if (!forceFreeFire && (!input.firePrimary || organ.cooldownTicks > 0)) return;
      const spec = ORGAN_SPECS.RECOIL_SPITTER;
      const dirX = Math.cos(organ.worldAngle);
      const dirY = Math.sin(organ.worldAngle);

      const hasBombLobber = socketHasSynergy(
        creature.activeSynergies,
        organ.mount.socket,
        "BOMB_LOBBER"
      );
      const hasSiegeMortar = socketHasSynergy(
        creature.activeSynergies,
        organ.mount.socket,
        "SIEGE_MORTAR"
      );

      let kind: ProjectileKind = "ACID_GLOB";
      let speed = spec.spitterGlobSpeed ?? 640;
      let radius = spec.spitterGlobRadius ?? 9.5;
      let damage = spec.spitterGlobDamage ?? 18;
      let knockback = spec.spitterGlobKnockback ?? 3400;
      let recoil = spec.spitterRecoilImpulse ?? 4600;
      let explosionRadius: number | undefined;
      let pierceRemaining: number | undefined;

      if (hasBombLobber) {
        kind = "BOMB_GLOB";
        radius = 12;
        recoil *= SIM_CONFIG.synergyBombRecoilMult;
        explosionRadius = SIM_CONFIG.synergyBombExplosionRadius;
      }
      if (hasSiegeMortar) {
        kind = hasBombLobber ? "BOMB_GLOB" : "SIEGE_SLUG";
        speed *= SIM_CONFIG.synergySiegeSpeedMult;
        damage += SIM_CONFIG.synergySiegeBonusDamage;
        knockback *= SIM_CONFIG.synergySiegeKnockbackMult;
        recoil *= SIM_CONFIG.synergySiegeRecoilMult; // Chitin braces 55% recoil
        pierceRemaining = 2;
      }

      ctx.spawnProjectile({
        ownerCreatureId: creature.id,
        kind,
        x: organ.worldX + dirX * (organ.radius + 9),
        y: organ.worldY + dirY * (organ.radius + 9),
        vx: creature.vx * 0.35 + dirX * speed,
        vy: creature.vy * 0.35 + dirY * speed,
        radius,
        damage,
        knockback,
        ticksRemaining: spec.spitterGlobTicks ?? 66,
        explosionRadius,
        pierceRemaining,
      });

      // Equal-and-opposite Newton's 3rd Law recoil impulse applied at the spitter's world point!
      applyImpulseAtWorldPoint(
        creature,
        -dirX * recoil,
        -dirY * recoil,
        organ.worldX,
        organ.worldY
      );

      if (!forceFreeFire) {
        organ.cooldownTicks = spec.cooldownTicks;
        if (hasMutation(creature, "DOUBLE_TAP_REFLEX")) {
          ctx.scheduleDelayedFire(
            creature.id,
            organIndex,
            SIM_CONFIG.mutationDoubleTapDelayTicks
          );
        }
      }
      organ.flashTicks = 10;
      ctx.emitCue(
        "SPITTER_FIRE",
        organ.worldX,
        organ.worldY,
        hasBombLobber ? 1.05 : 0.9,
        hasBombLobber ? 30 : 24,
        hasBombLobber ? "#f97316" : spec.accentColor,
        hasBombLobber ? "BOMB LOB!" : hasSiegeMortar ? "SIEGE!" : undefined
      );
    },
  },

  GRINDER_MAW: {
    id: "GRINDER_MAW",
    onContact(ctx, self, selfOrgan, other, otherPart, event, outNx, outNy) {
      if (selfOrgan.cooldownTicks > 0) return;
      const spec = ORGAN_SPECS.GRINDER_MAW;

      const isMeatHookActive =
        socketHasSynergy(self.activeSynergies, selfOrgan.mount.socket, "MEAT_HOOK") &&
        ctx.tethers.some(
          (t) =>
            (t.sourceCreatureId === self.id && t.targetCreatureId === other.id) ||
            (t.targetCreatureId === self.id && t.sourceCreatureId === other.id)
        );

      const rawDamage =
        (spec.grinderDamagePerHit ?? 4.8) +
        (isMeatHookActive ? SIM_CONFIG.synergyMeatHookBonusShred : 0);

      ctx.applyDamage(other, rawDamage, otherPart, event.worldX, event.worldY, self);

      if (isMeatHookActive) {
        // 10 HP/s leech across grinder ticks (7 ticks = 7/60 s)
        const heal =
          SIM_CONFIG.synergyMeatHookHealPerSec *
          ((spec.grinderTickCooldown ?? 7) / SIM_CONFIG.tickRate);
        ctx.healCreature(self, heal);
        ctx.emitCue(
          "VAMPIRISM_HEAL",
          self.x,
          self.y,
          0.6,
          20,
          "#fb7185",
          "MEAT HOOK!"
        );
      }

      const snare = spec.grinderSnareImpulse ?? 1250;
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
      selfOrgan.flashTicks = 7;
      ctx.emitCue("GRINDER_SHRED", event.worldX, event.worldY, 0.85, 22, spec.accentColor);
    },
  },

  VOLATILE_BLISTER: {
    id: "VOLATILE_BLISTER",
    onTickActive(ctx, creature, organ, _organIndex, input, forceFreeFire) {
      if (organ.disabledTicks > 0) return;
      if (!forceFreeFire) {
        if (!input.firePrimary || organ.cooldownTicks > 0) return;
        // When fueling a Bomb Lobber Spitter, don't waste the Blister on empty air on Fire—
        // it still detonates violently on hard contact, Reactive Carapace, or Chain Reaction!
        if (socketHasSynergy(creature.activeSynergies, organ.mount.socket, "BOMB_LOBBER")) {
          return;
        }
      }
      detonateBlister(ctx, creature, organ, { fromChain: Boolean(forceFreeFire) });
    },
    onContact(ctx, self, selfOrgan, _other, _otherPart, event) {
      if (selfOrgan.disabledTicks > 0) return;
      const threshold = ORGAN_SPECS.VOLATILE_BLISTER.blisterTriggerSpeed ?? 180;
      if (event.closingSpeed >= threshold) {
        detonateBlister(ctx, self, selfOrgan);
      }
    },
  },

  CHITIN_PLATE: {
    id: "CHITIN_PLATE",
    modifyIncomingDamage(ctx, self, selfOrgan, rawDamage, sourceX, sourceY) {
      selfOrgan.flashTicks = 10;
      const reduction = ORGAN_SPECS.CHITIN_PLATE.chitinDamageReduction ?? 0.75;

      // REACTIVE_CARAPACE: blocking on Chitin triggers zero-recoil directional blast from adjacent Blister!
      const blisterSocket = getSynergyPartnerSocket(
        self.activeSynergies,
        selfOrgan.mount.socket,
        "REACTIVE_CARAPACE"
      );
      if (blisterSocket !== null && rawDamage >= 4) {
        const blister = self.organs.find((o) => o.mount.socket === blisterSocket);
        if (blister && blister.disabledTicks === 0 && blister.synergyCooldownTicks === 0) {
          const dx = sourceX - selfOrgan.worldX;
          const dy = sourceY - selfOrgan.worldY;
          const d = Math.hypot(dx, dy) || 1;
          detonateBlister(ctx, self, blister, {
            reactiveDirectional: true,
            dirX: dx / d,
            dirY: dy / d,
          });
        }
      }

      return rawDamage * (1 - reduction);
    },
  },
};

export function getAdjacentOrganIndices(
  creature: CreatureEntity,
  originSocket: SocketIndex
): number[] {
  const [prev, next] = getAdjacentSockets(originSocket);
  const indices: number[] = [];
  for (let i = 0; i < creature.organs.length; i++) {
    const s = creature.organs[i].mount.socket;
    if (s === prev || s === next) {
      indices.push(i);
    }
  }
  return indices;
}

export interface BlueprintPhysicsPreview {
  totalMass: number;
  momentOfInertia: number;
  netForwardThrust: number;
  netRightThrust: number;
  netSpinTorque: number;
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
      const isSpinJet =
        Math.abs(mount.mountAngleOffsetRad) >= SIM_CONFIG.spinJetAngleThresholdRad;
      const thrustMag = spec.continuousThrust ?? 3350;
      if (!isSpinJet) {
        // Gimbaled Swim Jet: clean linear thrust with zero accidental spin
        netForwardThrust += thrustMag * 0.85;
        organVectors.push({
          socket: mount.socket,
          organId: mount.organId,
          localX,
          localY,
          kind: "THRUST",
          vx: 1,
          vy: 0,
        });
      } else {
        const tx = -Math.cos(worldAngle);
        const ty = -Math.sin(worldAngle);
        const fx = tx * thrustMag;
        const fy = ty * thrustMag;
        netForwardThrust += fx;
        netRightThrust += fy;
        netSpinTorque += localX * fy - localY * fx;
        organVectors.push({
          socket: mount.socket,
          organId: mount.organId,
          localX,
          localY,
          kind: "THRUST",
          vx: tx,
          vy: ty,
        });
      }
    } else if (mount.organId === "RECOIL_SPITTER") {
      const rx = -Math.cos(worldAngle) * (spec.spitterRecoilImpulse ?? 4600);
      const ry = -Math.sin(worldAngle) * (spec.spitterRecoilImpulse ?? 4600);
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

export { getLowHpKnockbackMultiplier };
