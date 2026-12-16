import { ORGAN_SPECS, SIM_CONFIG, getSocketAngleRad } from "../config.ts";
import type {
  ContactEvent,
  ContactPartRef,
  ControlInput,
  CreatureBlueprint,
  CreatureEntity,
  MountedOrganState,
  PhysicsStepOptions,
  ProjectileEntity,
  TetherConstraint,
} from "./types.ts";

/**
 * STRICT SOLVER ENCAPSULATION (Anti-Rot Contract):
 * ONLY this module (`src/sim/physics.ts`) is permitted to mutate:
 *   body.x, body.y, body.vx, body.vy, body.angle, body.angularVelocity
 * All organs, tethers, projectiles, and arena effects MUST act via
 * `applyForceAtWorldPoint`, `applyTorque`, or `applyImpulseAtWorldPoint`.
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
  maxPenetration: number;
}

/**
 * Creates a fully initialized CreatureEntity from a blueprint with exact
 * composite circle offsets, mass, and parallel-axis moment of inertia.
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
}): CreatureEntity {
  const organs: MountedOrganState[] = params.blueprint.organs.slice(0, 8).map((mount) => {
    const spec = ORGAN_SPECS[mount.organId];
    const socketAngle = getSocketAngleRad(mount.socket);
    const localX = Math.cos(socketAngle) * spec.socketDistance;
    const localY = Math.sin(socketAngle) * spec.socketDistance;
    return {
      mount: { ...mount },
      localX,
      localY,
      worldX: params.x + localX,
      worldY: params.y + localY,
      worldAngle: params.angle + socketAngle + mount.mountAngleOffsetRad,
      radius: spec.radius,
      mass: spec.mass,
      restitution: spec.restitution,
      cooldownTicks: 0,
      disabledTicks: 0,
      flashTicks: 0,
    };
  });

  const creature: CreatureEntity = {
    id: params.id,
    blueprintId: params.blueprint.id,
    name: params.blueprint.name,
    color: params.blueprint.color,
    isPlayer: params.isPlayer,
    x: params.x,
    y: params.y,
    vx: params.vx ?? 0,
    vy: params.vy ?? 0,
    angle: params.angle,
    angularVelocity: params.angularVelocity ?? 0,
    forceX: 0,
    forceY: 0,
    torque: 0,
    coreRadius: SIM_CONFIG.coreRadius,
    totalMass: SIM_CONFIG.coreMass,
    invMass: 1 / SIM_CONFIG.coreMass,
    momentOfInertia: 1,
    invInertia: 1,
    hp: SIM_CONFIG.coreMaxHp,
    maxHp: SIM_CONFIG.coreMaxHp,
    organs,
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
 * Recomputes total mass and parallel-axis moment of inertia around the core center.
 *   totalMass = coreMass + sum(organ.mass)
 *   I = 0.5 * coreMass * coreRadius^2 + sum(organ.mass * (0.5 * organ.radius^2 + distSq))
 */
export function recomputeMassProperties(body: CreatureEntity): void {
  let totalMass = SIM_CONFIG.coreMass;
  let inertia = 0.5 * SIM_CONFIG.coreMass * body.coreRadius * body.coreRadius;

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
 * Applies forgiving core keyboard swim and rotational steering forces.
 */
export function applyCoreControlForces(
  body: CreatureEntity,
  input: ControlInput
): void {
  const throttle = Math.max(-1, Math.min(1, input.throttle));
  const turn = Math.max(-1, Math.min(1, input.turn));

  if (throttle !== 0) {
    const mag =
      throttle > 0
        ? throttle * SIM_CONFIG.coreForwardForce
        : throttle * SIM_CONFIG.coreReverseForce;
    const fx = Math.cos(body.angle) * mag;
    const fy = Math.sin(body.angle) * mag;
    applyForceAtWorldPoint(body, fx, fy, body.x, body.y);
  }

  if (turn !== 0) {
    // Scale steering torque mildly with inertia so heavy builds still feel controllable yet hefty
    const inertiaScale = Math.sqrt(body.momentOfInertia / 12000);
    const tau = turn * SIM_CONFIG.coreSteerTorque * Math.max(0.85, Math.min(1.85, inertiaScale));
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

function applyTetherSpringDamperForces(
  tethers: readonly TetherConstraint[],
  creatures: readonly CreatureEntity[]
): void {
  if (tethers.length === 0) return;

  for (let i = 0; i < tethers.length; i++) {
    const tether = tethers[i];
    if (tether.ticksRemaining <= 0) continue;

    let source: CreatureEntity | undefined;
    let target: CreatureEntity | undefined;
    for (let c = 0; c < creatures.length; c++) {
      const cr = creatures[c];
      if (cr.id === tether.sourceCreatureId) source = cr;
      if (cr.id === tether.targetCreatureId) target = cr;
    }
    if (!source || !target || !source.alive || !target.alive) continue;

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

    const bx = target.x;
    const by = target.y;

    const dx = bx - ax;
    const dy = by - ay;
    const dist = Math.hypot(dx, dy);
    if (dist < 1e-5) continue;

    const nx = dx / dist; // Unit vector A -> B
    const ny = dy / dist;

    // Elastic tension activates when stretched past restLength
    const rawStretch = dist - tether.restLength;
    if (rawStretch <= 0) continue;

    const stretch = Math.min(rawStretch, SIM_CONFIG.maxTetherStretch);

    // Anchor point velocity on source includes spin
    const rAx = ax - source.x;
    const rAy = ay - source.y;
    const vAx = source.vx - source.angularVelocity * rAy;
    const vAy = source.vy + source.angularVelocity * rAx;

    const relVelAlongTether = (target.vx - vAx) * nx + (target.vy - vAy) * ny;
    let forceMag = tether.stiffness * stretch + tether.damping * relVelAlongTether;
    if (forceMag < 0) forceMag = 0;
    if (forceMag > SIM_CONFIG.maxTetherForce) forceMag = SIM_CONFIG.maxTetherForce;

    const fx = nx * forceMag;
    const fy = ny * forceMag;

    // Pull source toward target at socket point, and target toward source at center
    applyForceAtWorldPoint(source, fx, fy, ax, ay);
    applyForceAtWorldPoint(target, -fx, -fy, bx, by);
  }
}

function applyArenaSoftContainment(
  body: CreatureEntity,
  arenaRadius: number
): void {
  const dist = Math.hypot(body.x, body.y);
  const softStart = arenaRadius + (SIM_CONFIG.corrosiveRimSoftWallStart - SIM_CONFIG.arenaRadius);
  if (dist > softStart && dist > 1e-5) {
    const overshoot = dist - softStart;
    const nx = body.x / dist;
    const ny = body.y / dist;
    const forceMag = Math.min(overshoot * SIM_CONFIG.corrosiveRimWallStiffness * body.totalMass, 14000);
    applyForceAtWorldPoint(body, -nx * forceMag, -ny * forceMag, body.x, body.y);
  }
}

function buildColliders(body: CreatureEntity): CircleCollider[] {
  const list: CircleCollider[] = [
    {
      part: { kind: "CORE", organIndex: null, organId: null },
      wx: body.x,
      wy: body.y,
      radius: body.coreRadius,
      restitution: SIM_CONFIG.coreRestitution,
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
 * 2-iteration rotational circle-vs-circle contact impulse resolution,
 * and Baumgarte positional slop correction.
 */
export function stepPhysicsSubsteps(
  creatures: CreatureEntity[],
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

  // Deduplicate contacts across substeps within the tick by (bodyA, partA, bodyB, partB),
  // keeping the highest closingSpeed encounter so organ hooks fire cleanly.
  const contactMap = new Map<string, ContactEvent>();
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

    applyTetherSpringDamperForces(tethers, creatures);

    // b. Semi-Implicit Euler Integration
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

      // Normalize angle into [-PI, PI] to preserve floating-point precision over long matches
      if (body.angle > Math.PI) body.angle -= Math.PI * 2;
      else if (body.angle < -Math.PI) body.angle += Math.PI * 2;

      body.forceX = 0;
      body.forceY = 0;
      body.torque = 0;

      // c. Sync Composite Circles
      syncOrganWorldTransforms(body);
    }

    // d. Iterative Circle-vs-Circle Contact Solver (2 iterations per substep)
    for (let iter = 0; iter < SIM_CONFIG.contactIterations; iter++) {
      for (let a = 0; a < creatures.length; a++) {
        const bodyA = creatures[a];
        if (!bodyA.alive) continue;

        for (let b = a + 1; b < creatures.length; b++) {
          const bodyB = creatures[b];
          if (!bodyB.alive) continue;

          // Broadphase bounding radius check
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

              // Contact point relative velocity including spin:
              // vRel = (vB + (-wB*rBy, wB*rBx)) - (vA + (-wA*rAy, wA*rAx))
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

                // Apply -j*n to A and +j*n to B via exact impulse primitive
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

              // Positional slop correction to prevent sinking & jitter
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
    maxPenetration,
  };
}

/**
 * Advances projectile kinematics in sub-checked deterministic steps.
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
