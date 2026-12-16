import { ORGAN_SPECS, SIM_CONFIG, getSocketAngleRad } from "../config.ts";
import { getCreatureThrustMultiplier, hasMutation } from "./mutations.ts";
import { computeActiveSynergies } from "./synergies.ts";
import type {
  ArenaToyEntity,
  ArenaToyKind,
  ContactEvent,
  ContactPartRef,
  ControlInput,
  CreatureBlueprint,
  CreatureEntity,
  MountedOrganState,
  PhysicsStepOptions,
  ProjectileEntity,
  TetherConstraint,
  ToyContactEvent,
} from "./types.ts";

/**
 * STRICT SOLVER ENCAPSULATION (Anti-Rot Contract):
 * ONLY this module (`src/sim/physics.ts`) is permitted to mutate:
 *   x, y, vx, vy, angle, angularVelocity
 * on CreatureEntity, ArenaToyEntity, and ProjectileEntity.
 * All organs, synergies, mutations, tethers, and arena toys MUST act via
 * `applyForceAtWorldPoint`, `applyTorque`, `applyImpulseAtWorldPoint`,
 * `applyForceToToy`, `applyImpulseToToy`, or `applyForceToProjectile`.
 */

interface CircleCollider {
  part: ContactPartRef;
  wx: number;
  wy: number;
  radius: number;
  restitution: number;
}

export interface SubstepForceCallback {
  (creature: CreatureEntity, subDt: number): void;
}

export interface PhysicsStepResult {
  contacts: ContactEvent[];
  toyContacts: ToyContactEvent[];
  maxPenetration: number;
}

/**
 * Creates a fully initialized CreatureEntity from a blueprint with exact
 * composite circle offsets, mass, parallel-axis moment of inertia, synergies, and mutations.
 */
export function createCreatureEntity(params: {
  id: number;
  blueprint: CreatureBlueprint;
  isPlayer: boolean;
  x: number;
  y: number;
  angle: number;
  vx?: number;
  vy?: number;
  angularVelocity?: number;
  isClone?: boolean;
  ownerCreatureId?: number | null;
  cloneTicksRemaining?: number;
}): CreatureEntity {
  const isClone = params.isClone ?? false;
  const coreRadius = isClone
    ? SIM_CONFIG.mutationMitosisCloneRadius
    : SIM_CONFIG.coreRadius;
  const maxHp = isClone ? SIM_CONFIG.mutationMitosisCloneHp : SIM_CONFIG.coreMaxHp;
  const mutations = isClone ? [] : (params.blueprint.mutations ?? []).slice(0, 2);
  const coreRestitution =
    !isClone && mutations.includes("BOUNCY_MEMBRANE")
      ? SIM_CONFIG.mutationBouncyCoreRestitution
      : SIM_CONFIG.coreRestitution;

  const organs: MountedOrganState[] = params.blueprint.organs.slice(0, 8).map((mount) => {
    const spec = ORGAN_SPECS[mount.organId];
    const socketAngle = getSocketAngleRad(mount.socket);
    const distScale = isClone ? 0.65 : 1;
    const localX = Math.cos(socketAngle) * spec.socketDistance * distScale;
    const localY = Math.sin(socketAngle) * spec.socketDistance * distScale;
    return {
      mount: { ...mount },
      localX,
      localY,
      worldX: params.x + localX,
      worldY: params.y + localY,
      worldAngle: params.angle + socketAngle + mount.mountAngleOffsetRad,
      radius: isClone ? spec.radius * 0.8 : spec.radius,
      mass: isClone ? spec.mass * 0.5 : spec.mass,
      restitution: spec.restitution,
      cooldownTicks: 0,
      disabledTicks: 0,
      flashTicks: 0,
      synergyCooldownTicks: 0,
      superheated: false,
    };
  });

  const activeSynergies = isClone
    ? []
    : computeActiveSynergies(params.blueprint.organs);

  const creature: CreatureEntity = {
    id: params.id,
    blueprintId: params.blueprint.id,
    name: params.blueprint.name,
    color: params.blueprint.color,
    isPlayer: params.isPlayer,
    isClone,
    ownerCreatureId: params.ownerCreatureId ?? null,
    cloneTicksRemaining: params.cloneTicksRemaining ?? 0,
    x: params.x,
    y: params.y,
    vx: params.vx ?? 0,
    vy: params.vy ?? 0,
    angle: params.angle,
    angularVelocity: params.angularVelocity ?? 0,
    forceX: 0,
    forceY: 0,
    torque: 0,
    coreRadius,
    coreRestitution,
    totalMass: isClone ? SIM_CONFIG.mutationMitosisCloneMass : SIM_CONFIG.coreMass,
    invMass: 1 / (isClone ? SIM_CONFIG.mutationMitosisCloneMass : SIM_CONFIG.coreMass),
    momentOfInertia: 1,
    invInertia: 1,
    hp: maxHp,
    maxHp,
    organs,
    mutations,
    activeSynergies,
    chainReactionCooldownTicks: 0,
    mitosisCooldownTicks: 0,
    vampirismSurgeTicks: 0,
    recentBlastHitTicks: 0,
    hitFlashTicks: 0,
    wobblePhase: (params.id * 1.37) % (Math.PI * 2),
    wobbleAmp: 0.04,
    alive: true,
    inCorrosiveRim: false,
    lastThrottle: 0,
    lastBoost: false,
  };

  recomputeMassProperties(creature);
  syncOrganWorldTransforms(creature);
  return creature;
}

/**
 * Creates a physical Arena Toy (Drifting Spore Mine or Static Bouncy Coral Pillar).
 */
export function createArenaToyEntity(params: {
  id: number;
  kind: ArenaToyKind;
  x: number;
  y: number;
  vx?: number;
  vy?: number;
}): ArenaToyEntity {
  const isStatic = params.kind === "CORAL_PILLAR";
  const radius = isStatic ? SIM_CONFIG.coralPillarRadius : SIM_CONFIG.sporeMineRadius;
  const mass = isStatic ? 0 : SIM_CONFIG.sporeMineMass;
  const invMass = isStatic ? 0 : 1 / mass;
  const momentOfInertia = isStatic ? 0 : 0.5 * mass * radius * radius;
  const invInertia = isStatic ? 0 : 1 / momentOfInertia;
  const restitution = isStatic
    ? SIM_CONFIG.coralPillarRestitution
    : SIM_CONFIG.sporeMineRestitution;

  return {
    id: params.id,
    kind: params.kind,
    x: params.x,
    y: params.y,
    vx: params.vx ?? 0,
    vy: params.vy ?? 0,
    angle: 0,
    angularVelocity: 0,
    forceX: 0,
    forceY: 0,
    torque: 0,
    radius,
    mass,
    invMass,
    momentOfInertia,
    invInertia,
    restitution,
    isStatic,
    disabledTicks: 0,
    flashTicks: 0,
    pulsePhase: (params.id * 1.9) % (Math.PI * 2),
    homeX: params.x,
    homeY: params.y,
  };
}

/**
 * Safely respawns a detonated Spore Mine at a new safe arena coordinate inside physics.ts.
 */
export function respawnArenaToy(toy: ArenaToyEntity, x: number, y: number): void {
  toy.x = x;
  toy.y = y;
  toy.vx = 0;
  toy.vy = 0;
  toy.angle = 0;
  toy.angularVelocity = 0;
  toy.forceX = 0;
  toy.forceY = 0;
  toy.torque = 0;
  toy.disabledTicks = 0;
  toy.flashTicks = 12;
}

/**
 * Recomputes total mass and parallel-axis moment of inertia around the core center.
 */
export function recomputeMassProperties(body: CreatureEntity): void {
  const baseMass = body.isClone
    ? SIM_CONFIG.mutationMitosisCloneMass
    : SIM_CONFIG.coreMass;
  let totalMass = baseMass;
  let inertia = 0.5 * baseMass * body.coreRadius * body.coreRadius;

  for (let i = 0; i < body.organs.length; i++) {
    const organ = body.organs[i];
    if (organ.disabledTicks > 0) continue;
    const distSq = organ.localX * organ.localX + organ.localY * organ.localY;
    totalMass += organ.mass;
    inertia += organ.mass * (0.5 * organ.radius * organ.radius + distSq);
  }

  body.totalMass = Math.max(totalMass, 0.1);
  body.invMass = 1 / body.totalMass;
  body.momentOfInertia = Math.max(inertia, 1);
  body.invInertia = 1 / body.momentOfInertia;
}

/**
 * Updates every mounted organ's world position and world orientation from body pose.
 */
export function syncOrganWorldTransforms(body: CreatureEntity): void {
  const cos = Math.cos(body.angle);
  const sin = Math.sin(body.angle);
  for (let i = 0; i < body.organs.length; i++) {
    const organ = body.organs[i];
    organ.worldX = body.x + organ.localX * cos - organ.localY * sin;
    organ.worldY = body.y + organ.localX * sin + organ.localY * cos;
    organ.worldAngle =
      body.angle +
      getSocketAngleRad(organ.mount.socket) +
      organ.mount.mountAngleOffsetRad;
  }
}

/**
 * Continuous force applied at a world-space point (adds both linear force and r x F torque).
 */
export function applyForceAtWorldPoint(
  body: CreatureEntity,
  fx: number,
  fy: number,
  wx: number,
  wy: number
): void {
  if (!Number.isFinite(fx) || !Number.isFinite(fy)) return;
  body.forceX += fx;
  body.forceY += fy;
  const rx = wx - body.x;
  const ry = wy - body.y;
  body.torque += rx * fy - ry * fx;
}

/**
 * Pure rotational couple torque (e.g., core internal steering).
 */
export function applyTorque(body: CreatureEntity, tau: number): void {
  if (!Number.isFinite(tau)) return;
  body.torque += tau;
}

/**
 * Instant impulse applied at a world-space point (updates linear & angular velocity via invMass/invInertia).
 */
export function applyImpulseAtWorldPoint(
  body: CreatureEntity,
  ix: number,
  iy: number,
  wx: number,
  wy: number
): void {
  if (!Number.isFinite(ix) || !Number.isFinite(iy)) return;
  body.vx += ix * body.invMass;
  body.vy += iy * body.invMass;
  const rx = wx - body.x;
  const ry = wy - body.y;
  body.angularVelocity += (rx * iy - ry * ix) * body.invInertia;
  clampBodyVelocities(body);
}

/**
 * Applies a continuous force to a dynamic Arena Toy (e.g., Gravity Stomach pull or Tether).
 */
export function applyForceToToy(toy: ArenaToyEntity, fx: number, fy: number): void {
  if (toy.isStatic || toy.disabledTicks > 0) return;
  if (!Number.isFinite(fx) || !Number.isFinite(fy)) return;
  toy.forceX += fx;
  toy.forceY += fy;
}

/**
 * Applies an instant impulse to a dynamic Arena Toy (e.g., Bumper blast, Spore Mine chain, projectile hit).
 */
export function applyImpulseToToy(
  toy: ArenaToyEntity,
  ix: number,
  iy: number,
  wx?: number,
  wy?: number
): void {
  if (toy.isStatic || toy.disabledTicks > 0) return;
  if (!Number.isFinite(ix) || !Number.isFinite(iy)) return;
  toy.vx += ix * toy.invMass;
  toy.vy += iy * toy.invMass;
  if (wx !== undefined && wy !== undefined) {
    const rx = wx - toy.x;
    const ry = wy - toy.y;
    toy.angularVelocity += (rx * iy - ry * ix) * toy.invInertia;
  }
  clampToyVelocities(toy);
}

/**
 * Applies a force acceleration to a projectile (e.g., Gravity Stomach slurping shots).
 */
export function applyForceToProjectile(
  proj: ProjectileEntity,
  fx: number,
  fy: number,
  dt: number
): void {
  if (!Number.isFinite(fx) || !Number.isFinite(fy)) return;
  proj.vx += fx * dt;
  proj.vy += fy * dt;
  const spd = Math.hypot(proj.vx, proj.vy);
  if (spd > SIM_CONFIG.maxSpeed * 1.45) {
    const s = (SIM_CONFIG.maxSpeed * 1.45) / spd;
    proj.vx *= s;
    proj.vy *= s;
  }
}

/**
 * Reflects a projectile cleanly off a bouncy Coral Pillar (strictly inside physics.ts).
 */
export function bounceProjectileOffToy(
  proj: ProjectileEntity,
  toy: ArenaToyEntity,
  nx: number,
  ny: number
): void {
  const vn = proj.vx * nx + proj.vy * ny;
  if (vn < 0) {
    const bounce = Math.min(1.25, toy.restitution);
    proj.vx -= (1 + bounce) * vn * nx;
    proj.vy -= (1 + bounce) * vn * ny;
  }
  // Push cleanly outside pillar surface
  const minDist = proj.radius + toy.radius + 1;
  proj.x = toy.x + nx * minDist;
  proj.y = toy.y + ny * minDist;
}

function wrapAngleLocal(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Applies core keyboard swim and rotational steering forces.
 * Supports both modern 8-way DIRECTIONAL steering (with spin-friendly auto-facing & smart lateral traction)
 * and classic Asteroids-style TANK steering.
 */
export function applyCoreControlForces(
  body: CreatureEntity,
  input: ControlInput,
  autoAimAngle?: number,
  dragEnabled = true
): void {
  const scheme = input.scheme ?? "DIRECTIONAL";
  const turn = Math.max(-1, Math.min(1, input.turn));
  const thrustMult = getCreatureThrustMultiplier(body);
  const inertiaScale = Math.max(
    0.75,
    Math.min(1.85, Math.sqrt(body.momentOfInertia / 12000))
  );

  if (scheme === "TANK") {
    const throttle = Math.max(-1, Math.min(1, input.throttle));
    if (throttle !== 0) {
      const baseMag =
        throttle > 0
          ? throttle * SIM_CONFIG.coreForwardForce * 0.55 * (body.isClone ? 0.65 : 1)
          : throttle * SIM_CONFIG.coreReverseForce * 0.55 * (body.isClone ? 0.65 : 1);
      const mag = baseMag * thrustMult;
      const fx = Math.cos(body.angle) * mag;
      const fy = Math.sin(body.angle) * mag;
      applyForceAtWorldPoint(body, fx, fy, body.x, body.y);
    }

    if (turn !== 0) {
      const tau =
        turn *
        SIM_CONFIG.coreSteerTorque *
        inertiaScale *
        (body.isClone ? 0.55 : 1);
      applyTorque(body, tau);
    }
    return;
  }

  // DIRECTIONAL 8-way mode
  const rawMx = Number.isFinite(input.moveX) ? input.moveX : 0;
  const rawMy = Number.isFinite(input.moveY) ? input.moveY : 0;
  const moveLen = Math.hypot(rawMx, rawMy);
  const speed = Math.hypot(body.vx, body.vy);

  // Dual-regime traction weight: crisp control at swim speeds, 0 above 385 px/s so knockback launches stay huge!
  const tractionWeight =
    speed >= SIM_CONFIG.directionalTractionZeroSpeed
      ? 0
      : speed <= SIM_CONFIG.directionalTractionFullSpeed
      ? 1
      : (SIM_CONFIG.directionalTractionZeroSpeed - speed) /
        (SIM_CONFIG.directionalTractionZeroSpeed - SIM_CONFIG.directionalTractionFullSpeed);

  // Mass-aware core propulsion: heavy builds still feel weightier, never paralyzed
  const massAssist = Math.pow(Math.max(10, body.totalMass) / 18, 0.45);

  if (moveLen > 0.05) {
    const clampedMag = Math.min(1, moveLen);
    const ux = rawMx / moveLen;
    const uy = rawMy / moveLen;

    // 1. Direct screen-space core swim force (snappy ramp up to cruise speed, tapers cleanly above cruise)
    const velAlongMove = body.vx * ux + body.vy * uy;
    const cruiseCap = SIM_CONFIG.directionalCoreCruiseSpeed * thrustMult;
    const cruiseTaper =
      velAlongMove <= cruiseCap * 0.7
        ? 1
        : velAlongMove >= cruiseCap * 1.15
        ? 0.12
        : 1 - 0.88 * ((velAlongMove - cruiseCap * 0.7) / (cruiseCap * 0.45));
    const reverseMult =
      velAlongMove < -15 && tractionWeight > 0
        ? 1 + (SIM_CONFIG.directionalReverseBrakeBoost - 1) * tractionWeight
        : 1;
    const swimMag =
      clampedMag *
      SIM_CONFIG.coreForwardForce *
      massAssist *
      cruiseTaper *
      reverseMult *
      (body.isClone ? 0.65 : 1) *
      thrustMult;
    applyForceAtWorldPoint(body, ux * swimMag, uy * swimMag, body.x, body.y);

    // 2. Smart lateral traction below 385 px/s (crisp cornering, zero impact on high-speed knockback!)
    if (dragEnabled && tractionWeight > 0) {
      const latX = -uy;
      const latY = ux;
      const vLat = body.vx * latX + body.vy * latY;
      const latForce =
        -vLat *
        body.totalMass *
        SIM_CONFIG.directionalLateralTractionRate *
        tractionWeight *
        clampedMag;
      applyForceAtWorldPoint(body, latX * latForce, latY * latForce, body.x, body.y);
    }
  } else if (dragEnabled && tractionWeight > 0 && speed > 1) {
    // 2b. Crisp falloff braking on key release (stops in ~0.3s at swim speed; respects dragEnabled=false!)
    const brakeScale =
      body.totalMass * SIM_CONFIG.directionalSwimBrakeRate * tractionWeight;
    applyForceAtWorldPoint(
      body,
      -body.vx * brakeScale,
      -body.vy * brakeScale,
      body.x,
      body.y
    );
  }

  // 3. Spin-friendly auto-facing PD torque (Pure-WASD enemy-tracking aim, or movement direction if no target)
  // Only explicit Spin Jets (|mountAngleOffset| >= 45 deg) disable auto-facing—ordinary Jets never break your aim!
  if (Math.abs(turn) < 0.01) {
    const hasDesiredAngle =
      autoAimAngle !== undefined || moveLen > 0.05;
    if (hasDesiredAngle) {
      const absOmega = Math.abs(body.angularVelocity);
      const fadeStart = SIM_CONFIG.directionalAutoFaceSpinFadeStart;
      const fadeEnd = SIM_CONFIG.directionalAutoFaceSpinFadeEnd;
      const spinFade =
        absOmega <= fadeStart
          ? 1
          : absOmega >= fadeEnd
          ? 0
          : (fadeEnd - absOmega) / (fadeEnd - fadeStart);

      let hasExplicitSpinJet = false;
      for (let i = 0; i < body.organs.length; i++) {
        const org = body.organs[i];
        if (org.disabledTicks > 0 || org.mount.organId !== "JET_FLAGELLA") continue;
        if (Math.abs(org.mount.mountAngleOffsetRad) >= SIM_CONFIG.spinJetAngleThresholdRad) {
          hasExplicitSpinJet = true;
          break;
        }
      }

      const assistWeight = hasExplicitSpinJet ? 0 : spinFade;
      if (assistWeight > 0.01) {
        const desiredAngle =
          autoAimAngle !== undefined
            ? autoAimAngle
            : Math.atan2(rawMy, rawMx);
        const angleErr = wrapAngleLocal(desiredAngle - body.angle);
        const rawTau =
          (angleErr * SIM_CONFIG.directionalAutoFaceKp -
            body.angularVelocity * SIM_CONFIG.directionalAutoFaceKd) *
          inertiaScale *
          assistWeight *
          (body.isClone ? 0.6 : 1);
        const maxTau = SIM_CONFIG.coreSteerTorque * 1.65 * inertiaScale;
        const clampedTau = Math.max(-maxTau, Math.min(maxTau, rawTau));
        applyTorque(body, clampedTau);
      }
    }
  }

  // 4. Manual rotation (Q / E in Directional mode) always takes full priority
  if (Math.abs(turn) >= 0.01) {
    const tau =
      turn *
      SIM_CONFIG.coreSteerTorque *
      inertiaScale *
      (body.isClone ? 0.55 : 1);
    applyTorque(body, tau);
  }
}

function clampBodyVelocities(body: CreatureEntity): void {
  const speedSq = body.vx * body.vx + body.vy * body.vy;
  const maxSpeed = SIM_CONFIG.maxSpeed;
  if (speedSq > maxSpeed * maxSpeed) {
    const scale = maxSpeed / Math.sqrt(speedSq);
    body.vx *= scale;
    body.vy *= scale;
  }
  const maxAng = SIM_CONFIG.maxAngularSpeed;
  if (body.angularVelocity > maxAng) {
    body.angularVelocity = maxAng;
  } else if (body.angularVelocity < -maxAng) {
    body.angularVelocity = -maxAng;
  }
}

function clampToyVelocities(toy: ArenaToyEntity): void {
  const speedSq = toy.vx * toy.vx + toy.vy * toy.vy;
  const maxSpeed = SIM_CONFIG.maxSpeed;
  if (speedSq > maxSpeed * maxSpeed) {
    const scale = maxSpeed / Math.sqrt(speedSq);
    toy.vx *= scale;
    toy.vy *= scale;
  }
  const maxAng = SIM_CONFIG.maxAngularSpeed;
  if (toy.angularVelocity > maxAng) toy.angularVelocity = maxAng;
  else if (toy.angularVelocity < -maxAng) toy.angularVelocity = -maxAng;
}

function applyTetherSpringDamperForces(
  tethers: readonly TetherConstraint[],
  creatures: readonly CreatureEntity[],
  arenaToys: readonly ArenaToyEntity[]
): void {
  if (tethers.length === 0) return;

  for (let i = 0; i < tethers.length; i++) {
    const tether = tethers[i];
    if (tether.ticksRemaining <= 0) continue;

    let source: CreatureEntity | undefined;
    for (let c = 0; c < creatures.length; c++) {
      if (creatures[c].id === tether.sourceCreatureId) {
        source = creatures[c];
        break;
      }
    }
    if (!source || !source.alive) continue;

    // Anchor on the source creature's harpoon socket (creates whip torque when spinning!)
    let ax = source.x;
    let ay = source.y;
    for (let o = 0; o < source.organs.length; o++) {
      const org = source.organs[o];
      if (org.mount.socket === tether.sourceSocket) {
        ax = org.worldX;
        ay = org.worldY;
        break;
      }
    }

    // Target can be either another CreatureEntity OR a drifting Spore Mine!
    let targetCreature: CreatureEntity | undefined;
    let targetToy: ArenaToyEntity | undefined;
    if (tether.targetToyId && tether.targetToyId > 0) {
      for (let t = 0; t < arenaToys.length; t++) {
        if (arenaToys[t].id === tether.targetToyId) {
          targetToy = arenaToys[t];
          break;
        }
      }
      if (!targetToy || targetToy.disabledTicks > 0) continue;
    } else {
      for (let c = 0; c < creatures.length; c++) {
        if (creatures[c].id === tether.targetCreatureId) {
          targetCreature = creatures[c];
          break;
        }
      }
      if (!targetCreature || !targetCreature.alive) continue;
    }

    const bx = targetToy ? targetToy.x : targetCreature!.x;
    const by = targetToy ? targetToy.y : targetCreature!.y;
    const targetVx = targetToy ? targetToy.vx : targetCreature!.vx;
    const targetVy = targetToy ? targetToy.vy : targetCreature!.vy;

    const dx = bx - ax;
    const dy = by - ay;
    const dist = Math.hypot(dx, dy);
    if (dist < 1e-5) continue;

    const nx = dx / dist;
    const ny = dy / dist;

    const rawStretch = dist - tether.restLength;
    if (rawStretch <= 0) continue;

    const stretch = Math.min(rawStretch, SIM_CONFIG.maxTetherStretch);

    const rAx = ax - source.x;
    const rAy = ay - source.y;
    const vAx = source.vx - source.angularVelocity * rAy;
    const vAy = source.vy + source.angularVelocity * rAx;

    const relVelAlongTether = (targetVx - vAx) * nx + (targetVy - vAy) * ny;
    let forceMag = tether.stiffness * stretch + tether.damping * relVelAlongTether;
    if (forceMag < 0) forceMag = 0;
    if (forceMag > SIM_CONFIG.maxTetherForce) forceMag = SIM_CONFIG.maxTetherForce;

    const fx = nx * forceMag;
    const fy = ny * forceMag;

    applyForceAtWorldPoint(source, fx, fy, ax, ay);
    if (targetToy) {
      applyForceToToy(targetToy, -fx, -fy);
    } else if (targetCreature) {
      applyForceAtWorldPoint(targetCreature, -fx, -fy, bx, by);
    }
  }
}

function applyArenaSoftContainment(
  body: CreatureEntity,
  arenaRadius: number
): void {
  const dist = Math.hypot(body.x, body.y);
  const softStart =
    arenaRadius + (SIM_CONFIG.corrosiveRimSoftWallStart - SIM_CONFIG.arenaRadius);
  if (dist > softStart && dist > 1e-5) {
    const overshoot = dist - softStart;
    const nx = body.x / dist;
    const ny = body.y / dist;
    const forceMag = Math.min(
      overshoot * SIM_CONFIG.corrosiveRimWallStiffness * body.totalMass,
      36000
    );
    applyForceAtWorldPoint(body, -nx * forceMag, -ny * forceMag, body.x, body.y);
  }
}

function applyToyArenaSoftContainment(toy: ArenaToyEntity, arenaRadius: number): void {
  if (toy.isStatic || toy.disabledTicks > 0) return;
  const dist = Math.hypot(toy.x, toy.y);
  const bound = arenaRadius - 25;
  if (dist > bound && dist > 1e-5) {
    const overshoot = dist - bound;
    const nx = toy.x / dist;
    const ny = toy.y / dist;
    const forceMag = Math.min(overshoot * 65 * toy.mass, 6000);
    applyForceToToy(toy, -nx * forceMag, -ny * forceMag);
  }
}

function buildColliders(body: CreatureEntity): CircleCollider[] {
  const list: CircleCollider[] = [
    {
      part: { kind: "CORE", organIndex: null, organId: null },
      wx: body.x,
      wy: body.y,
      radius: body.coreRadius,
      restitution: body.coreRestitution,
    },
  ];
  for (let i = 0; i < body.organs.length; i++) {
    const organ = body.organs[i];
    if (organ.disabledTicks > 0) continue;
    list.push({
      part: { kind: "ORGAN", organIndex: i, organId: organ.mount.organId },
      wx: organ.worldX,
      wy: organ.worldY,
      radius: organ.radius,
      restitution: organ.restitution,
    });
  }
  return list;
}

/**
 * Executes 4 physics substeps (240 Hz) with semi-implicit Euler integration,
 * 2-iteration rotational circle-vs-circle contact impulse resolution (creatures & arena toys),
 * and Baumgarte positional slop correction.
 */
export function stepPhysicsSubsteps(
  creatures: CreatureEntity[],
  arenaToys: ArenaToyEntity[],
  tethers: readonly TetherConstraint[],
  arenaRadius: number,
  gatherSubstepForces: SubstepForceCallback,
  options: PhysicsStepOptions = {}
): PhysicsStepResult {
  const dragEnabled = options.dragEnabled ?? true;
  const arenaContainmentEnabled = options.arenaContainmentEnabled ?? true;

  const subDt = SIM_CONFIG.subDt;
  const linearDragFactor = dragEnabled
    ? Math.exp(-SIM_CONFIG.linearDampingRate * subDt)
    : 1;
  const angularDragFactor = dragEnabled
    ? Math.exp(-SIM_CONFIG.angularDampingRate * subDt)
    : 1;
  const toyDragFactor = dragEnabled ? Math.exp(-0.55 * subDt) : 1;

  const contactMap = new Map<string, ContactEvent>();
  const toyContactMap = new Map<string, ToyContactEvent>();
  let maxPenetration = 0;

  for (let step = 0; step < SIM_CONFIG.substeps; step++) {
    // a. Gather Forces
    for (let i = 0; i < creatures.length; i++) {
      const body = creatures[i];
      if (!body.alive) continue;
      gatherSubstepForces(body, subDt);
      if (arenaContainmentEnabled) {
        applyArenaSoftContainment(body, arenaRadius);
      }
    }

    for (let i = 0; i < arenaToys.length; i++) {
      const toy = arenaToys[i];
      if (toy.isStatic || toy.disabledTicks > 0) continue;
      if (arenaContainmentEnabled) {
        applyToyArenaSoftContainment(toy, arenaRadius);
      }
    }

    applyTetherSpringDamperForces(tethers, creatures, arenaToys);

    // b. Semi-Implicit Euler Integration (Creatures)
    for (let i = 0; i < creatures.length; i++) {
      const body = creatures[i];
      if (!body.alive) continue;

      body.vx += body.forceX * body.invMass * subDt;
      body.vy += body.forceY * body.invMass * subDt;
      body.angularVelocity += body.torque * body.invInertia * subDt;

      body.vx *= linearDragFactor;
      body.vy *= linearDragFactor;
      body.angularVelocity *= angularDragFactor;

      clampBodyVelocities(body);

      body.x += body.vx * subDt;
      body.y += body.vy * subDt;
      body.angle += body.angularVelocity * subDt;

      if (body.angle > Math.PI) body.angle -= Math.PI * 2;
      else if (body.angle < -Math.PI) body.angle += Math.PI * 2;

      body.forceX = 0;
      body.forceY = 0;
      body.torque = 0;

      // c. Sync Composite Circles
      syncOrganWorldTransforms(body);

      // c2. Elastic inner containment wall in Live Test-Drive mode (keeps creature inside dotted boundary)
      if (options.testDriveContainmentRadius && options.testDriveContainmentRadius > 0) {
        const maxCenterR = Math.max(
          24,
          options.testDriveContainmentRadius - (body.coreRadius + 14)
        );
        const dist = Math.hypot(body.x, body.y);
        if (dist > maxCenterR && dist > 1e-5) {
          const nx = body.x / dist;
          const ny = body.y / dist;
          const vn = body.vx * nx + body.vy * ny;
          if (vn > 0) {
            const j = -(1 + SIM_CONFIG.testDriveWallRestitution) * vn * body.totalMass;
            applyImpulseAtWorldPoint(body, nx * j, ny * j, body.x, body.y);
          }
          body.x = nx * maxCenterR;
          body.y = ny * maxCenterR;
          syncOrganWorldTransforms(body);
        }
      }
    }

    // b2. Semi-Implicit Euler Integration (Dynamic Arena Toys: Spore Mines)
    for (let i = 0; i < arenaToys.length; i++) {
      const toy = arenaToys[i];
      if (toy.isStatic || toy.disabledTicks > 0) continue;

      toy.vx += toy.forceX * toy.invMass * subDt;
      toy.vy += toy.forceY * toy.invMass * subDt;
      toy.angularVelocity += toy.torque * toy.invInertia * subDt;

      toy.vx *= toyDragFactor;
      toy.vy *= toyDragFactor;
      toy.angularVelocity *= toyDragFactor;

      clampToyVelocities(toy);

      toy.x += toy.vx * subDt;
      toy.y += toy.vy * subDt;
      toy.angle += toy.angularVelocity * subDt;

      toy.forceX = 0;
      toy.forceY = 0;
      toy.torque = 0;

      if (options.testDriveContainmentRadius && options.testDriveContainmentRadius > 0) {
        const maxToyR = Math.max(20, options.testDriveContainmentRadius - toy.radius - 4);
        const dist = Math.hypot(toy.x, toy.y);
        if (dist > maxToyR && dist > 1e-5) {
          const nx = toy.x / dist;
          const ny = toy.y / dist;
          const vn = toy.vx * nx + toy.vy * ny;
          if (vn > 0) {
            const j = -(1 + SIM_CONFIG.testDriveWallRestitution) * vn * toy.mass;
            applyImpulseToToy(toy, nx * j, ny * j);
          }
          toy.x = nx * maxToyR;
          toy.y = ny * maxToyR;
        }
      }
    }

    // d. Iterative Circle-vs-Circle Contact Solver (2 iterations per substep)
    for (let iter = 0; iter < SIM_CONFIG.contactIterations; iter++) {
      // d1. Creature vs Creature
      for (let a = 0; a < creatures.length; a++) {
        const bodyA = creatures[a];
        if (!bodyA.alive) continue;

        for (let b = a + 1; b < creatures.length; b++) {
          const bodyB = creatures[b];
          if (!bodyB.alive) continue;

          // Friendly clones don't collide with their own creator
          if (
            (bodyA.isClone && bodyA.ownerCreatureId === bodyB.id) ||
            (bodyB.isClone && bodyB.ownerCreatureId === bodyA.id)
          ) {
            continue;
          }

          const maxReach = SIM_CONFIG.coreRadius + 56;
          const dxBroad = bodyB.x - bodyA.x;
          const dyBroad = bodyB.y - bodyA.y;
          if (dxBroad * dxBroad + dyBroad * dyBroad > (maxReach * 2) * (maxReach * 2)) {
            continue;
          }

          const collidersA = buildColliders(bodyA);
          const collidersB = buildColliders(bodyB);
          let posCorrected = false;

          for (let ca = 0; ca < collidersA.length; ca++) {
            const colA = collidersA[ca];
            for (let cb = 0; cb < collidersB.length; cb++) {
              const colB = collidersB[cb];

              const dx = colB.wx - colA.wx;
              const dy = colB.wy - colA.wy;
              const minDist = colA.radius + colB.radius;
              const distSq = dx * dx + dy * dy;
              if (distSq >= minDist * minDist) continue;

              const dist = Math.sqrt(distSq);
              let nx: number;
              let ny: number;
              if (dist > 1e-6) {
                nx = dx / dist;
                ny = dy / dist;
              } else {
                const bdx = bodyB.x - bodyA.x;
                const bdy = bodyB.y - bodyA.y;
                const bDist = Math.hypot(bdx, bdy);
                nx = bDist > 1e-6 ? bdx / bDist : 1;
                ny = bDist > 1e-6 ? bdy / bDist : 0;
              }

              const penetration = minDist - dist;
              const contactX = colA.wx + nx * (colA.radius - penetration * 0.5);
              const contactY = colA.wy + ny * (colA.radius - penetration * 0.5);

              const rAx = contactX - bodyA.x;
              const rAy = contactY - bodyA.y;
              const rBx = contactX - bodyB.x;
              const rBy = contactY - bodyB.y;

              const vAx = bodyA.vx - bodyA.angularVelocity * rAy;
              const vAy = bodyA.vy + bodyA.angularVelocity * rAx;
              const vBx = bodyB.vx - bodyB.angularVelocity * rBy;
              const vBy = bodyB.vy + bodyB.angularVelocity * rBx;

              const relVx = vBx - vAx;
              const relVy = vBy - vAy;
              const velAlongNormal = relVx * nx + relVy * ny;

              if (velAlongNormal < 0) {
                const rACrossN = rAx * ny - rAy * nx;
                const rBCrossN = rBx * ny - rBy * nx;
                const invMassSum =
                  bodyA.invMass +
                  bodyB.invMass +
                  rACrossN * rACrossN * bodyA.invInertia +
                  rBCrossN * rBCrossN * bodyB.invInertia;

                const restitution = Math.max(colA.restitution, colB.restitution);
                const j = (-(1 + restitution) * velAlongNormal) / invMassSum;
                const ix = j * nx;
                const iy = j * ny;

                applyImpulseAtWorldPoint(bodyA, -ix, -iy, contactX, contactY);
                applyImpulseAtWorldPoint(bodyB, ix, iy, contactX, contactY);

                const closingSpeed = -velAlongNormal;
                const pairKey = `${bodyA.id}:${colA.part.kind}:${colA.part.organIndex ?? -1}|${bodyB.id}:${colB.part.kind}:${colB.part.organIndex ?? -1}`;
                const existing = contactMap.get(pairKey);
                if (!existing || closingSpeed > existing.closingSpeed) {
                  contactMap.set(pairKey, {
                    bodyAId: bodyA.id,
                    partA: colA.part,
                    bodyBId: bodyB.id,
                    partB: colB.part,
                    worldX: contactX,
                    worldY: contactY,
                    normalX: nx,
                    normalY: ny,
                    closingSpeed,
                    impulseMagnitude: j,
                  });
                }
              }

              const correctionDepth = Math.max(penetration - SIM_CONFIG.positionSlop, 0);
              if (correctionDepth > 0) {
                const totalInvMass = bodyA.invMass + bodyB.invMass;
                if (totalInvMass > 0) {
                  const corrMag =
                    (correctionDepth * SIM_CONFIG.positionCorrectionPercent) / totalInvMass;
                  const corrX = corrMag * nx;
                  const corrY = corrMag * ny;
                  bodyA.x -= corrX * bodyA.invMass;
                  bodyA.y -= corrY * bodyA.invMass;
                  bodyB.x += corrX * bodyB.invMass;
                  bodyB.y += corrY * bodyB.invMass;
                  posCorrected = true;
                }
              }
            }
          }

          if (posCorrected) {
            syncOrganWorldTransforms(bodyA);
            syncOrganWorldTransforms(bodyB);
          }
        }
      }

      // d2. Creature vs Arena Toy (Drifting Spore Mines & Bouncy Coral Pillars)
      for (let c = 0; c < creatures.length; c++) {
        const body = creatures[c];
        if (!body.alive) continue;
        const colliders = buildColliders(body);
        let posCorrected = false;

        for (let t = 0; t < arenaToys.length; t++) {
          const toy = arenaToys[t];
          if (toy.disabledTicks > 0) continue;

          for (let ci = 0; ci < colliders.length; ci++) {
            const col = colliders[ci];
            const dx = toy.x - col.wx;
            const dy = toy.y - col.wy;
            const minDist = col.radius + toy.radius;
            const distSq = dx * dx + dy * dy;
            if (distSq >= minDist * minDist) continue;

            const dist = Math.sqrt(distSq);
            const nx = dist > 1e-6 ? dx / dist : 1;
            const ny = dist > 1e-6 ? dy / dist : 0;
            const penetration = minDist - dist;

            const contactX = col.wx + nx * (col.radius - penetration * 0.5);
            const contactY = col.wy + ny * (col.radius - penetration * 0.5);

            const rAx = contactX - body.x;
            const rAy = contactY - body.y;
            const vAx = body.vx - body.angularVelocity * rAy;
            const vAy = body.vy + body.angularVelocity * rAx;

            const relVx = toy.vx - vAx;
            const relVy = toy.vy - vAy;
            const velAlongNormal = relVx * nx + relVy * ny;

            if (velAlongNormal < 0) {
              const rACrossN = rAx * ny - rAy * nx;
              const invMassSum =
                body.invMass +
                toy.invMass +
                rACrossN * rACrossN * body.invInertia;
              const restitution = Math.max(col.restitution, toy.restitution);
              const j = (-(1 + restitution) * velAlongNormal) / invMassSum;

              applyImpulseAtWorldPoint(body, -j * nx, -j * ny, contactX, contactY);
              if (!toy.isStatic) {
                applyImpulseToToy(toy, j * nx, j * ny, contactX, contactY);
              }

              // BOUNCY_MEMBRANE gives extra spin spark on Coral Pillar bounces!
              if (toy.isStatic && hasMutation(body, "BOUNCY_MEMBRANE")) {
                applyImpulseAtWorldPoint(
                  body,
                  -ny * SIM_CONFIG.mutationBouncySpinImpulse * 0.35,
                  nx * SIM_CONFIG.mutationBouncySpinImpulse * 0.35,
                  contactX,
                  contactY
                );
              }

              const closingSpeed = -velAlongNormal;
              const key = `${body.id}:${col.part.kind}:${col.part.organIndex ?? -1}|toy:${toy.id}`;
              const prev = toyContactMap.get(key);
              if (!prev || closingSpeed > prev.closingSpeed) {
                toyContactMap.set(key, {
                  toyId: toy.id,
                  toyKind: toy.kind,
                  creatureId: body.id,
                  creaturePart: col.part,
                  worldX: contactX,
                  worldY: contactY,
                  normalX: nx,
                  normalY: ny,
                  closingSpeed,
                  impulseMagnitude: j,
                });
              }
            }

            const correctionDepth = Math.max(penetration - SIM_CONFIG.positionSlop, 0);
            if (correctionDepth > 0) {
              const totalInvMass = body.invMass + toy.invMass;
              if (totalInvMass > 0) {
                const corrMag =
                  (correctionDepth * SIM_CONFIG.positionCorrectionPercent) / totalInvMass;
                body.x -= corrMag * nx * body.invMass;
                body.y -= corrMag * ny * body.invMass;
                if (!toy.isStatic) {
                  toy.x += corrMag * nx * toy.invMass;
                  toy.y += corrMag * ny * toy.invMass;
                }
                posCorrected = true;
              }
            }
          }
        }

        if (posCorrected) {
          syncOrganWorldTransforms(body);
        }
      }

      // d3. Arena Toy vs Arena Toy (Spore Mines bouncing off Coral Pillars & each other)
      for (let a = 0; a < arenaToys.length; a++) {
        const toyA = arenaToys[a];
        if (toyA.disabledTicks > 0) continue;
        for (let b = a + 1; b < arenaToys.length; b++) {
          const toyB = arenaToys[b];
          if (toyB.disabledTicks > 0) continue;
          if (toyA.isStatic && toyB.isStatic) continue;

          const dx = toyB.x - toyA.x;
          const dy = toyB.y - toyA.y;
          const minDist = toyA.radius + toyB.radius;
          const distSq = dx * dx + dy * dy;
          if (distSq >= minDist * minDist) continue;

          const dist = Math.sqrt(distSq);
          const nx = dist > 1e-6 ? dx / dist : 1;
          const ny = dist > 1e-6 ? dy / dist : 0;
          const pen = minDist - dist;

          const relVx = toyB.vx - toyA.vx;
          const relVy = toyB.vy - toyA.vy;
          const velAlongNormal = relVx * nx + relVy * ny;
          const invMassSum = toyA.invMass + toyB.invMass;

          if (velAlongNormal < 0 && invMassSum > 0) {
            const e = Math.max(toyA.restitution, toyB.restitution);
            const j = (-(1 + e) * velAlongNormal) / invMassSum;
            if (!toyA.isStatic) applyImpulseToToy(toyA, -j * nx, -j * ny);
            if (!toyB.isStatic) applyImpulseToToy(toyB, j * nx, j * ny);
          }

          const corr = Math.max(pen - SIM_CONFIG.positionSlop, 0);
          if (corr > 0 && invMassSum > 0) {
            const cm = (corr * SIM_CONFIG.positionCorrectionPercent) / invMassSum;
            if (!toyA.isStatic) {
              toyA.x -= cm * nx * toyA.invMass;
              toyA.y -= cm * ny * toyA.invMass;
            }
            if (!toyB.isStatic) {
              toyB.x += cm * nx * toyB.invMass;
              toyB.y += cm * ny * toyB.invMass;
            }
          }
        }
      }
    }

    // Measure post-resolution max penetration for invariant monitoring
    if (step === SIM_CONFIG.substeps - 1) {
      for (let a = 0; a < creatures.length; a++) {
        const bodyA = creatures[a];
        if (!bodyA.alive) continue;
        const collidersA = buildColliders(bodyA);
        for (let b = a + 1; b < creatures.length; b++) {
          const bodyB = creatures[b];
          if (!bodyB.alive) continue;
          if (
            (bodyA.isClone && bodyA.ownerCreatureId === bodyB.id) ||
            (bodyB.isClone && bodyB.ownerCreatureId === bodyA.id)
          ) {
            continue;
          }
          const collidersB = buildColliders(bodyB);
          for (let ca = 0; ca < collidersA.length; ca++) {
            for (let cb = 0; cb < collidersB.length; cb++) {
              const dx = collidersB[cb].wx - collidersA[ca].wx;
              const dy = collidersB[cb].wy - collidersA[ca].wy;
              const minDist = collidersA[ca].radius + collidersB[cb].radius;
              const dist = Math.hypot(dx, dy);
              if (dist < minDist) {
                const pen = minDist - dist;
                if (pen > maxPenetration) maxPenetration = pen;
              }
            }
          }
        }
      }
    }
  }

  return {
    contacts: Array.from(contactMap.values()),
    toyContacts: Array.from(toyContactMap.values()),
    maxPenetration,
  };
}

/**
 * Advances projectile kinematics deterministically inside physics.ts.
 */
export function advanceProjectilePositions(
  projectiles: ProjectileEntity[],
  dt: number
): void {
  for (let i = 0; i < projectiles.length; i++) {
    const p = projectiles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
  }
}
