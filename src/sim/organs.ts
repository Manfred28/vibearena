import { CORE_BODY_PLANS, ORGAN_SPECS, SIM_CONFIG } from "../config.ts";
import {
  getCreatureThrustMultiplier,
  getLowHpKnockbackMultiplier,
  hasMutation,
} from "./mutations.ts";
import {
  applyForceAtWorldPoint,
  applyImpulseAtWorldPoint,
  applyImpulseToToy,
  isSpinJetNode,
  recomputeMassProperties,
  wrapAngleRad,
} from "./physics.ts";
import {
  areNodesAdjacent,
  getSynergyPartnerNodeId,
  nodeHasSynergy,
} from "./synergies.ts";
import { areCreaturesAllied } from "./gameModes.ts";
import type {
  ArenaToyEntity,
  ContactEvent,
  ContactPartRef,
  ControlInput,
  CoreBodyPlanId,
  CreatureBlueprint,
  CreatureEntity,
  MountedOrganState,
  OrganDepth,
  OrganId,
  OrganNode,
  ProjectileKind,
  SimEventCueKind,
  SynergyId,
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
    isAoEBlast?: boolean,
    sourceOrganId?: OrganId,
    organDamageMult?: number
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
    sourceNodeId?: string;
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
  triggerChainReaction(creature: CreatureEntity, originNodeId: string): void;
  emitCue(
    kind: SimEventCueKind,
    x: number,
    y: number,
    intensity: number,
    radius?: number,
    color?: string,
    label?: string,
    sourceCreatureId?: number,
    targetCreatureId?: number,
    organId?: OrganId
  ): void;
  recordSynergyProc(creatureId: number, synergyId: SynergyId): void;
  requestHitStop(ticks: number): void;
  spawnInkCloud(
    owner: CreatureEntity,
    x: number,
    y: number,
    radius: number,
    durationTicks: number,
    hasWhirlpool: boolean
  ): void;
  igniteNearbyInkClouds(
    owner: CreatureEntity,
    x: number,
    y: number,
    searchRadius: number
  ): boolean;
  triggerVoltaicDischarge(
    owner: CreatureEntity,
    organ: MountedOrganState,
    opts?: {
      free?: boolean;
      targetX?: number;
      targetY?: number;
      fromFaraday?: boolean;
    }
  ): boolean;
  hasActiveTerrainAnchor(creatureId: number): boolean;
  releaseTerrainAnchors(creatureId: number): boolean;
}

export interface OrganPlugin {
  id: OrganId;
  onSubstepForce?: (
    creature: CreatureEntity,
    organ: MountedOrganState,
    input: ControlInput
  ) => void;
  onTickActive?: (
    ctx: OrganHookContext,
    creature: CreatureEntity,
    organ: MountedOrganState,
    organIndex: number,
    input: ControlInput,
    forceFreeFire?: boolean,
    fromTelegraphRelease?: boolean
  ) => void;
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
  modifyIncomingDamage?: (
    ctx: OrganHookContext,
    self: CreatureEntity,
    selfOrgan: MountedOrganState,
    rawDamage: number,
    sourceX: number,
    sourceY: number
  ) => number;
}

// ============================================================================
// Freeform Branching Anatomy Placement, Validation & Tree Helpers
// ============================================================================

export function computeTotalBiomass(nodes: readonly Pick<OrganNode, "organId">[]): number {
  let total = 0;
  for (let i = 0; i < nodes.length; i++) {
    total += ORGAN_SPECS[nodes[i].organId].biomassCost;
  }
  return total;
}

/**
 * Returns a Set containing all descendant nodeIds beneath `rootNodeId` (NOT including rootNodeId).
 */
export function getDescendantNodeIds(
  nodes: readonly OrganNode[],
  rootNodeId: string
): Set<string> {
  const descendants = new Set<string>();
  const queue: string[] = [rootNodeId];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (n.parentId === cur && !descendants.has(n.nodeId)) {
        descendants.add(n.nodeId);
        queue.push(n.nodeId);
      }
    }
  }
  return descendants;
}

export interface PlacementValidationResult {
  valid: boolean;
  reason?: string;
}

/**
 * Returns the maximum allowed branch depth for `organId` on a given Core Body Plan.
 * Dart allows Depth-4 Small organs (Whipfoil); Leviathan allows Depth-3 Medium organs (Fortress Sockets).
 */
export function getMaxDepthForOrgan(
  organId: OrganId,
  coreBodyPlan: CoreBodyPlanId = "DRIFTER"
): OrganDepth {
  const spec = ORGAN_SPECS[organId];
  const plan = CORE_BODY_PLANS[coreBodyPlan] ?? CORE_BODY_PLANS.DRIFTER;
  if (spec.sizeClass === "LARGE") return 1;
  if (spec.sizeClass === "MEDIUM") return plan.maxMediumDepth;
  return plan.maxSmallDepth;
}

/**
 * Returns true if `localAngleRad` lies inside a core's rear armored shell arc (e.g. Nautilus 150° rear shell).
 */
export function isAngleInNautilusRearArc(
  localAngleRad: number,
  coreBodyPlan: CoreBodyPlanId
): boolean {
  const arc = CORE_BODY_PLANS[coreBodyPlan]?.rearArmorArcRad ?? 0;
  if (arc <= 0) return false;
  const diffFromRear = Math.abs(wrapAngleRad(localAngleRad - Math.PI));
  return diffFromRear < arc * 0.5;
}

/**
 * Validates a candidate OrganNode placement against:
 * 1. Valid parent (`CORE` or existing node with depth < allowed max)
 * 2. Core-plan specific depth rules (Large D1, Medium D1-2 [D3 on Leviathan], Small D1-3 [D4 on Dart])
 * 3. Nautilus rear 150° shell mount lock & Siphonophore twin-lobe anchor validation
 * 4. Touching/attached to parent surface (neither sunk inside Core/Tail nor floating detached)
 * 5. Non-overlap with all other nodes (`dist >= (rA + rB) * 0.85`)
 * 6. Organ count cap (`<= 16`) and Biomass Budget (`<= biomassBudget`)
 */
export function validateOrganPlacement(
  existingNodes: readonly OrganNode[],
  candidate: OrganNode,
  biomassBudget: number,
  ignoreNodeIds?: ReadonlySet<string>,
  coreBodyPlan: CoreBodyPlanId = "DRIFTER"
): PlacementValidationResult {
  const activeExisting = existingNodes.filter(
    (n) => n.nodeId !== candidate.nodeId && !ignoreNodeIds?.has(n.nodeId)
  );

  if (activeExisting.length + 1 > SIM_CONFIG.maxOrgansPerCreature) {
    return { valid: false, reason: `Max ${SIM_CONFIG.maxOrgansPerCreature} organs reached` };
  }

  const totalBiomass =
    computeTotalBiomass(activeExisting) + ORGAN_SPECS[candidate.organId].biomassCost;
  if (totalBiomass > biomassBudget) {
    return { valid: false, reason: `Exceeds Biomass budget (${totalBiomass}/${biomassBudget})` };
  }

  const candSpec = ORGAN_SPECS[candidate.organId];
  const candR = candSpec.radius;
  const plan = CORE_BODY_PLANS[coreBodyPlan] ?? CORE_BODY_PLANS.DRIFTER;
  const coreRadius = plan.radius;
  const allowedMaxDepth = getMaxDepthForOrgan(candidate.organId, coreBodyPlan);

  // Anatomical Depth Rule (with Dart Depth-4 Small and Leviathan Depth-3 Medium chassis perks)
  if (candidate.depth > allowedMaxDepth) {
    const label =
      candSpec.sizeClass === "LARGE"
        ? "Large organs mount on Core only (Depth 1)"
        : `${candSpec.sizeClass === "MEDIUM" ? "Medium" : "Small"} organs max branch depth is ${allowedMaxDepth} on ${plan.name}`;
    return { valid: false, reason: label };
  }

  const isTailMount = plan.hasArticulatedTail && candidate.mountSegment === "TAIL";
  const distFromCore = Math.hypot(candidate.localX, candidate.localY);
  const minCoreDist = coreRadius + candR * 0.42;
  if (distFromCore < minCoreDist) {
    return { valid: false, reason: "Overlaps Core" };
  }

  if (plan.hasArticulatedTail) {
    const tailX = -plan.tailOffset;
    const distFromTail = Math.hypot(candidate.localX - tailX, candidate.localY);
    const minTailDist = plan.tailRadius + candR * 0.42;
    if (distFromTail < minTailDist) {
      return { valid: false, reason: "Overlaps Rear Lobe" };
    }
  }

  // Validate parent & attachment distance
  if (candidate.parentId === "CORE") {
    if (candidate.depth !== 1) {
      return { valid: false, reason: "Core attachment must be depth 1" };
    }
    if (isTailMount) {
      const distFromTail = Math.hypot(candidate.localX + plan.tailOffset, candidate.localY);
      const maxTailAttach = plan.tailRadius + candR * 1.2;
      if (distFromTail > maxTailAttach) {
        return { valid: false, reason: "Detached from Rear Lobe" };
      }
    } else {
      const maxCoreAttach = coreRadius + candR * 1.2;
      if (distFromCore > maxCoreAttach) {
        return { valid: false, reason: "Detached from Core" };
      }
      if (plan.rearArmorArcRad > 0) {
        const attachAngle = Math.atan2(candidate.localY, candidate.localX);
        if (isAngleInNautilusRearArc(attachAngle, coreBodyPlan)) {
          return { valid: false, reason: "Rear Shell blocks mounts (150° carapace)" };
        }
      }
    }
  } else {
    const parent = activeExisting.find((n) => n.nodeId === candidate.parentId);
    if (!parent) {
      return { valid: false, reason: "Parent organ missing" };
    }
    if (parent.depth >= allowedMaxDepth || parent.depth >= SIM_CONFIG.maxBranchDepth) {
      return { valid: false, reason: `Max branch depth (${allowedMaxDepth}) reached` };
    }
    if (candidate.depth !== parent.depth + 1) {
      return { valid: false, reason: "Depth mismatch with parent" };
    }
    const parentR = ORGAN_SPECS[parent.organId].radius;
    const distToParent = Math.hypot(
      candidate.localX - parent.localX,
      candidate.localY - parent.localY
    );
    const minAttach = (parentR + candR) * 0.65;
    const maxAttach = (parentR + candR) * 1.18;
    if (distToParent < minAttach) {
      return { valid: false, reason: "Sunk too deep into parent" };
    }
    if (distToParent > maxAttach) {
      return { valid: false, reason: "Detached from parent" };
    }
  }

  // Check non-overlap against all other nodes (excluding parent which is checked above)
  for (let i = 0; i < activeExisting.length; i++) {
    const other = activeExisting[i];
    if (other.nodeId === candidate.parentId) continue;
    const otherR = ORGAN_SPECS[other.organId].radius;
    const minSep = (candR + otherR) * SIM_CONFIG.organOverlapFactor;
    const dx = candidate.localX - other.localX;
    const dy = candidate.localY - other.localY;
    if (dx * dx + dy * dy < minSep * minSep) {
      return { valid: false, reason: `Overlaps ${ORGAN_SPECS[other.organId].shortLabel}` };
    }
  }

  return { valid: true };
}

/**
 * Generates a deterministic unique nodeId that doesn't collide with existing nodes.
 */
export function generateNextNodeId(existingNodes: readonly OrganNode[]): string {
  let maxNum = 0;
  for (let i = 0; i < existingNodes.length; i++) {
    const m = /^n(\d+)$/.exec(existingNodes[i].nodeId);
    if (m) {
      const n = Number(m[1]);
      if (n > maxNum) maxNum = n;
    }
  }
  return `n${maxNum + 1}`;
}

/**
 * Magnetic Surface-Snap helper for the Freeform Creature Lab:
 * Snaps cursor position in creature-local space onto the nearest surface of either
 * the Core (or Siphonophore Rear Lobe) OR any existing organ below allowed depth.
 */
export function snapOrganToSurface(params: {
  existingNodes: readonly OrganNode[];
  organId: OrganId;
  cursorLocalX: number;
  cursorLocalY: number;
  biomassBudget: number;
  nodeId?: string;
  preservedAngleOffsetFromOutward?: number;
  ignoreNodeIds?: ReadonlySet<string>;
  coreBodyPlan?: CoreBodyPlanId;
}): { node: OrganNode; valid: boolean; reason?: string } {
  const {
    existingNodes,
    organId,
    cursorLocalX,
    cursorLocalY,
    biomassBudget,
    ignoreNodeIds,
  } = params;
  const coreBodyPlan = params.coreBodyPlan ?? "DRIFTER";
  const plan = CORE_BODY_PLANS[coreBodyPlan] ?? CORE_BODY_PLANS.DRIFTER;
  const coreRadius = plan.radius;
  const candR = ORGAN_SPECS[organId].radius;
  const allowedMaxDepth = getMaxDepthForOrgan(organId, coreBodyPlan);
  const nodeId = params.nodeId ?? generateNextNodeId(existingNodes);

  type Anchor = {
    parentId: "CORE" | string;
    cx: number;
    cy: number;
    r: number;
    depth: OrganDepth;
    mountSegment?: "CORE" | "TAIL";
  };

  const anchors: Anchor[] = [
    { parentId: "CORE", cx: 0, cy: 0, r: coreRadius, depth: 1, mountSegment: "CORE" },
  ];

  if (plan.hasArticulatedTail) {
    anchors.push({
      parentId: "CORE",
      cx: -plan.tailOffset,
      cy: 0,
      r: plan.tailRadius,
      depth: 1,
      mountSegment: "TAIL",
    });
  }

  for (let i = 0; i < existingNodes.length; i++) {
    const n = existingNodes[i];
    if (n.nodeId === nodeId || ignoreNodeIds?.has(n.nodeId)) continue;
    if (n.depth < SIM_CONFIG.maxBranchDepth) {
      anchors.push({
        parentId: n.nodeId,
        cx: n.localX,
        cy: n.localY,
        r: ORGAN_SPECS[n.organId].radius,
        depth: (n.depth + 1) as OrganDepth,
        mountSegment: n.mountSegment,
      });
    }
  }

  let bestNode: OrganNode | null = null;
  let bestValid = false;
  let bestReason: string | undefined;
  let bestScore = Infinity;

  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i];
    const dx = cursorLocalX - a.cx;
    const dy = cursorLocalY - a.cy;
    const d = Math.hypot(dx, dy);
    const outAngle = d > 1e-4 ? Math.atan2(dy, dx) : Math.atan2(a.cy, a.cx);
    const snapDist = a.r + candR * SIM_CONFIG.organSnapEmbedFactor;
    const lx = a.cx + Math.cos(outAngle) * snapDist;
    const ly = a.cy + Math.sin(outAngle) * snapDist;

    const candidate: OrganNode = {
      nodeId,
      parentId: a.parentId,
      organId,
      localX: Math.round(lx * 10) / 10,
      localY: Math.round(ly * 10) / 10,
      mountAngleRad: wrapAngleRad(
        outAngle + (params.preservedAngleOffsetFromOutward ?? 0)
      ),
      depth: a.depth,
      ...(a.mountSegment === "TAIL" ? { mountSegment: "TAIL" as const } : {}),
    };

    const res = validateOrganPlacement(
      existingNodes,
      candidate,
      biomassBudget,
      ignoreNodeIds,
      coreBodyPlan
    );
    const distToCursor = Math.hypot(lx - cursorLocalX, ly - cursorLocalY);
    const depthViolated = !res.valid && candidate.depth > allowedMaxDepth;
    const penalty = res.valid ? 0 : depthViolated && distToCursor < 34 ? 26 : 1000;
    const score = distToCursor + penalty;
    if (score < bestScore) {
      bestScore = score;
      bestNode = candidate;
      bestValid = res.valid;
      bestReason = res.reason;
    }
  }

  return {
    node: bestNode!,
    valid: bestValid,
    reason: bestReason,
  };
}

/**
 * Helper to create a clean surface-snapped OrganNode directly attached to CORE (or Siphonophore Tail)
 * or a parent node (used for deterministic Bot Archetypes and Starter Blueprints).
 */
export function buildAttachedNode(params: {
  nodeId: string;
  parent: "CORE" | OrganNode;
  organId: OrganId;
  attachAngleRad: number;
  mountAngleRad?: number;
  coreBodyPlan?: CoreBodyPlanId;
  mountSegment?: "CORE" | "TAIL";
}): OrganNode {
  const candR = ORGAN_SPECS[params.organId].radius;
  const plan = CORE_BODY_PLANS[params.coreBodyPlan ?? "DRIFTER"] ?? CORE_BODY_PLANS.DRIFTER;
  const isTailRoot =
    params.parent === "CORE" && plan.hasArticulatedTail && params.mountSegment === "TAIL";
  const px =
    params.parent === "CORE"
      ? isTailRoot
        ? -plan.tailOffset
        : 0
      : params.parent.localX;
  const py = params.parent === "CORE" ? 0 : params.parent.localY;
  const pr =
    params.parent === "CORE"
      ? isTailRoot
        ? plan.tailRadius
        : plan.radius
      : ORGAN_SPECS[params.parent.organId].radius;
  const dist = pr + candR * SIM_CONFIG.organSnapEmbedFactor;
  const localX = Math.round((px + Math.cos(params.attachAngleRad) * dist) * 10) / 10;
  const localY = Math.round((py + Math.sin(params.attachAngleRad) * dist) * 10) / 10;
  const depth = (params.parent === "CORE" ? 1 : params.parent.depth + 1) as OrganDepth;
  const inheritedSegment =
    params.parent === "CORE"
      ? isTailRoot
        ? "TAIL"
        : undefined
      : params.mountSegment ?? params.parent.mountSegment;

  return {
    nodeId: params.nodeId,
    parentId: params.parent === "CORE" ? "CORE" : params.parent.nodeId,
    organId: params.organId,
    localX,
    localY,
    mountAngleRad: wrapAngleRad(params.mountAngleRad ?? params.attachAngleRad),
    depth,
    ...(inheritedSegment === "TAIL" ? { mountSegment: "TAIL" as const } : {}),
  };
}

/**
 * Re-seats all depth-1 organs (and shifts/rotates their subtrees rigidly)
 * when a player switches Core Body-Plans in the Lab so nothing sinks into the Core,
 * violates Nautilus's rear 150° shell lock, or exceeds the new plan's branch depth limits.
 */
export function rescaleBlueprintForCorePlan(
  blueprint: CreatureBlueprint,
  nextCorePlan: CoreBodyPlanId
): CreatureBlueprint {
  const nextPlan = CORE_BODY_PLANS[nextCorePlan] ?? CORE_BODY_PLANS.DRIFTER;
  const nextCoreR = nextPlan.radius;
  const sorted = blueprint.organs.slice().sort((a, b) => a.depth - b.depth);
  const transformById = new Map<
    string,
    { oldX: number; oldY: number; newX: number; newY: number; rotDelta: number; segment?: "CORE" | "TAIL" }
  >();
  const keptIds = new Set<string>();
  const nextOrgans: OrganNode[] = [];

  for (const node of sorted) {
    const allowedDepth = getMaxDepthForOrgan(node.organId, nextCorePlan);
    if (node.depth > allowedDepth) continue;
    if (node.parentId !== "CORE" && !keptIds.has(node.parentId)) continue;

    const candR = ORGAN_SPECS[node.organId].radius;
    if (node.parentId === "CORE") {
      const keepTail = nextPlan.hasArticulatedTail && node.mountSegment === "TAIL";
      const anchorX = keepTail ? -nextPlan.tailOffset : 0;
      const anchorR = keepTail ? nextPlan.tailRadius : nextCoreR;
      const oldAng = Math.atan2(node.localY, node.localX - (node.mountSegment === "TAIL" ? -44 : 0));
      let newAng = oldAng;
      if (!keepTail && nextPlan.rearArmorArcRad > 0 && isAngleInNautilusRearArc(oldAng, nextCorePlan)) {
        const edgeLimit = Math.PI - nextPlan.rearArmorArcRad * 0.5 - 0.14;
        newAng = oldAng >= 0 ? edgeLimit : -edgeLimit;
      }
      const rotDelta = wrapAngleRad(newAng - oldAng);
      const targetDist = anchorR + candR * SIM_CONFIG.organSnapEmbedFactor;
      const nx = Math.round((anchorX + Math.cos(newAng) * targetDist) * 10) / 10;
      const ny = Math.round(Math.sin(newAng) * targetDist * 10) / 10;
      const seg = keepTail ? ("TAIL" as const) : undefined;
      transformById.set(node.nodeId, {
        oldX: node.localX,
        oldY: node.localY,
        newX: nx,
        newY: ny,
        rotDelta,
        segment: seg,
      });
      const updated: OrganNode = {
        ...node,
        localX: nx,
        localY: ny,
        mountAngleRad: wrapAngleRad(node.mountAngleRad + rotDelta),
        mountSegment: seg,
      };
      if (!seg) delete updated.mountSegment;
      keptIds.add(node.nodeId);
      nextOrgans.push(updated);
    } else {
      const parentT = transformById.get(node.parentId);
      if (!parentT) continue;
      const relX = node.localX - parentT.oldX;
      const relY = node.localY - parentT.oldY;
      const cosD = Math.cos(parentT.rotDelta);
      const sinD = Math.sin(parentT.rotDelta);
      const nx = Math.round((parentT.newX + relX * cosD - relY * sinD) * 10) / 10;
      const ny = Math.round((parentT.newY + relX * sinD + relY * cosD) * 10) / 10;
      transformById.set(node.nodeId, {
        oldX: node.localX,
        oldY: node.localY,
        newX: nx,
        newY: ny,
        rotDelta: parentT.rotDelta,
        segment: parentT.segment,
      });
      const updated: OrganNode = {
        ...node,
        localX: nx,
        localY: ny,
        mountAngleRad: wrapAngleRad(node.mountAngleRad + parentT.rotDelta),
        mountSegment: parentT.segment,
      };
      if (!parentT.segment) delete updated.mountSegment;
      keptIds.add(node.nodeId);
      nextOrgans.push(updated);
    }
  }

  return {
    ...blueprint,
    coreBodyPlan: nextCorePlan,
    organs: nextOrgans,
  };
}

// ============================================================================
// Organ Combat Helpers & Plugin Implementations
// ============================================================================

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
    (spec.bumperBlastRadius ?? 190) * (opts.overcharged ? 1.15 : 1);
  const impulse =
    (spec.bumperBlastImpulse ?? 11200) *
    (opts.overcharged ? SIM_CONFIG.synergySlingshotImpulseMult : 1);
  const damage = (spec.bumperBlastDamage ?? 15) * (opts.overcharged ? 1.35 : 1);

  if (!opts.freeTrigger) {
    organ.cooldownTicks = spec.cooldownTicks;
    organ.maxCooldownTicks = spec.cooldownTicks;
  }
  organ.flashTicks = 16;

  for (let i = 0; i < ctx.creatures.length; i++) {
    const target = ctx.creatures[i];
    if (!target.alive || target.id === creature.id) continue;
    if (target.isClone && target.ownerCreatureId === creature.id) continue;
    if (areCreaturesAllied(creature, target)) continue;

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
      true,
      "BUMPER_SAC"
    );
  }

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

  if (opts.overcharged) {
    ctx.recordSynergyProc(creature.id, "SLINGSHOT_WHIP");
  }
  ctx.emitCue(
    opts.overcharged ? "SLINGSHOT_BLAST" : "BUMPER_BLAST",
    organ.worldX,
    organ.worldY,
    opts.overcharged ? 1.25 : 1.05,
    radius,
    spec.accentColor,
    opts.overcharged ? "WHIP BLAST!" : undefined,
    creature.id,
    undefined,
    "BUMPER_SAC"
  );

  if (!opts.fromChain) {
    ctx.triggerChainReaction(creature, organ.node.nodeId);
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
    : spec.blisterExplosionDamage ?? 22;

  if (isReactive) {
    organ.synergyCooldownTicks = SIM_CONFIG.synergyReactiveCarapaceCooldownTicks;
    organ.flashTicks = 14;
  } else {
    organ.disabledTicks = spec.blisterRegrowTicks ?? 360;
    organ.cooldownTicks = spec.cooldownTicks;
    organ.flashTicks = 14;
    recomputeMassProperties(owner);
  }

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

  for (let i = 0; i < ctx.creatures.length; i++) {
    const target = ctx.creatures[i];
    if (!target.alive || target.id === owner.id) continue;
    if (target.isClone && target.ownerCreatureId === owner.id) continue;
    if (areCreaturesAllied(owner, target)) continue;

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
      true,
      "VOLATILE_BLISTER"
    );
  }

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

  if (isReactive) {
    ctx.recordSynergyProc(owner.id, "REACTIVE_CARAPACE");
  }
  ctx.emitCue(
    isReactive ? "REACTIVE_BLAST" : "BLISTER_EXPLODE",
    organ.worldX,
    organ.worldY,
    isReactive ? 1.15 : 1.3,
    radius,
    spec.accentColor,
    isReactive ? "REACTIVE!" : undefined,
    owner.id,
    undefined,
    "VOLATILE_BLISTER"
  );
  ctx.requestHitStop(isReactive ? 2 : SIM_CONFIG.blisterHitStopTicks);

  if (nodeHasSynergy(owner.activeSynergies, organ.node.nodeId, "DEPTH_CHARGE_PLUME")) {
    ctx.igniteNearbyInkClouds(owner, organ.worldX, organ.worldY, radius + 90);
  }

  if (!isReactive && !opts.fromChain) {
    ctx.triggerChainReaction(owner, organ.node.nodeId);
  }
}

/**
 * Finds whether a radial blast hits a non-severed organ circle (like Chitin Plate) on the facing arc.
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
    if (org.severed || org.disabledTicks > 0) continue;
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
      organId: target.organs[bestIndex].node.organId,
      nodeId: target.organs[bestIndex].node.nodeId,
    };
  }
  return { kind: "CORE", organIndex: null, organId: null, nodeId: null };
}

export const ORGAN_PLUGINS: Record<OrganId, OrganPlugin> = {
  CALCIFIED_SPINE: {
    id: "CALCIFIED_SPINE",
  },
  JET_FLAGELLA: {
    id: "JET_FLAGELLA",
    onSubstepForce(creature, organ, input) {
      const spec = ORGAN_SPECS.JET_FLAGELLA;
      const thrustMag = (spec.continuousThrust ?? 3450) * getCreatureThrustMultiplier(creature);
      const tx = -Math.cos(organ.worldAngle);
      const ty = -Math.sin(organ.worldAngle);
      const rx = organ.worldX - creature.x;
      const ry = organ.worldY - creature.y;
      const rLen = Math.hypot(rx, ry) || 1;
      const torqueLever = Math.abs((rx * ty - ry * tx) / rLen);

      const scheme = input.scheme ?? "MOUSE_AIM";
      if (scheme !== "TANK") {
        const moveLen = Math.hypot(input.moveX, input.moveY);
        if (moveLen > 0.05) {
          const ux = input.moveX / moveLen;
          const uy = input.moveY / moveLen;
          const scale = Math.min(1, moveLen);
          const spinJet = isSpinJetNode(organ.node);

          if (!spinJet) {
            // Gimbaled Swim Jet: clean directional thrust along WASD intent
            applyForceAtWorldPoint(
              creature,
              ux * thrustMag * 0.85 * scale,
              uy * thrustMag * 0.85 * scale,
              creature.x,
              creature.y
            );
          } else {
            // Explicit Spin Jet (|angleFromRadial| >= 45°): full off-center torque!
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
      const burst = (spec.burstImpulse ?? 4600) * getCreatureThrustMultiplier(creature);
      const scheme = input.scheme ?? "MOUSE_AIM";
      const spinJet = isSpinJetNode(organ.node);

      if (scheme !== "TANK" && !spinJet) {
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
        const cd = spec.burstCooldownTicks ?? 50;
        organ.cooldownTicks = cd;
        organ.maxCooldownTicks = cd;
      }
      organ.flashTicks = 12;
      ctx.emitCue("JET_BURST", organ.worldX, organ.worldY, 0.9, 34, spec.accentColor);
    },
  },

  BONE_SPIKE: {
    id: "BONE_SPIKE",
    onContact(ctx, self, selfOrgan, other, otherPart, event, outNx, outNy) {
      if (areCreaturesAllied(self, other)) return;
      if (selfOrgan.cooldownTicks > 0) return;
      if (event.closingSpeed < 30) return;
      const spec = ORGAN_SPECS.BONE_SPIKE;

      const tipX = Math.cos(selfOrgan.worldAngle);
      const tipY = Math.sin(selfOrgan.worldAngle);
      const alignment = Math.max(0.42, tipX * outNx + tipY * outNy);

      const isSuperheated = selfOrgan.superheated;
      const hasRipper = nodeHasSynergy(
        self.activeSynergies,
        selfOrgan.node.nodeId,
        "SERRATED_RIPPER"
      );

      // Bonus scaling for rotational whips (accessible on touchpad & Q/E, includes Siphonophore tail swing!)
      const onTail =
        CORE_BODY_PLANS[self.coreBodyPlan]?.hasArticulatedTail &&
        selfOrgan.node.mountSegment === "TAIL";
      const effOmega = Math.abs(
        self.angularVelocity + (onTail ? self.tailAngularVelocity : 0)
      );
      const spinBonus =
        effOmega >= SIM_CONFIG.spikeSpinBonusMinOmega
          ? 1 +
            Math.min(
              SIM_CONFIG.spikeSpinBonusMax,
              (effOmega - SIM_CONFIG.spikeSpinBonusMinOmega) * SIM_CONFIG.spikeSpinBonusSlope
            )
          : 1;

      let rawDamage = Math.min(
        SIM_CONFIG.spikeBaseRawDamageCap,
        ((spec.spikeBaseDamage ?? 8.2) +
          event.closingSpeed * (spec.spikeSpeedScale ?? 0.16)) *
          alignment *
          spinBonus
      );

      if (isSuperheated) {
        rawDamage += SIM_CONFIG.synergySuperheatedBonusDamage;
      }
      if (hasRipper && event.closingSpeed > 135) {
        rawDamage += SIM_CONFIG.synergyRipperBonusDamage;
      }

      const hasPendulumScythe =
        nodeHasSynergy(self.activeSynergies, selfOrgan.node.nodeId, "PENDULUM_SCYTHE") &&
        ctx.hasActiveTerrainAnchor(self.id) &&
        (Math.hypot(self.vx, self.vy) >= SIM_CONFIG.synergyPendulumMinSpeed ||
          selfOrgan.tipSpeed >= SIM_CONFIG.synergyPendulumMinSpeed);

      if (hasPendulumScythe) {
        rawDamage *= SIM_CONFIG.synergyPendulumDamageMult;
      }

      // Reasonable hard cap so stacked kinetic whips feel punchy without one-shotting hulls
      rawDamage = Math.min(SIM_CONFIG.spikeTotalRawDamageCap, rawDamage);

      const isWhipHit =
        (selfOrgan.node.depth >= 2 &&
          selfOrgan.tipSpeed >= SIM_CONFIG.whipTrailSpeedThreshold) ||
        effOmega >= 3.2 ||
        event.closingSpeed >= 230;
      const limbBonusMult = isWhipHit ? spec.limbDamageBonusMult ?? 1.4 : 1;

      const dealt = ctx.applyDamage(
        other,
        rawDamage,
        otherPart,
        event.worldX,
        event.worldY,
        self,
        false,
        "BONE_SPIKE",
        limbBonusMult
      );

      const kbMult = isSuperheated ? SIM_CONFIG.synergySuperheatedKnockbackMult : 1;
      const bonusKb =
        (spec.spikeBonusKnockback ?? 3300) *
        Math.min(1.6, Math.max(0.65, event.closingSpeed / 210)) *
        alignment *
        kbMult;

      ctx.applyScaledKnockback(
        other,
        outNx * bonusKb,
        outNy * bonusKb,
        event.worldX,
        event.worldY
      );

      // Post-clash joust rebound: bounce attacker cleanly back so fighters separate into fresh approaches
      const selfRebound = bonusKb * 0.38;
      applyImpulseAtWorldPoint(
        self,
        -outNx * selfRebound,
        -outNy * selfRebound,
        self.x,
        self.y
      );

      if (hasPendulumScythe) {
        const tangX = -outNy;
        const tangY = outNx;
        const spinImp = SIM_CONFIG.synergyPendulumSpinImpulse;
        applyImpulseAtWorldPoint(
          other,
          tangX * spinImp * 0.45,
          tangY * spinImp * 0.45,
          other.x + outNx * other.coreRadius,
          other.y + outNy * other.coreRadius
        );
      }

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
        ctx.recordSynergyProc(self.id, "SERRATED_RIPPER");
        ctx.emitCue(
          "GRINDER_SHRED",
          event.worldX,
          event.worldY,
          0.95,
          26,
          "#e879f9",
          "RIPPED!",
          self.id,
          other.id,
          "BONE_SPIKE"
        );
      }

      selfOrgan.cooldownTicks = spec.cooldownTicks;
      selfOrgan.maxCooldownTicks = spec.cooldownTicks;
      selfOrgan.flashTicks = 10;
      const intensity = Math.min(1.35, event.closingSpeed / 240);

      if (hasPendulumScythe && dealt >= 10) {
        ctx.recordSynergyProc(self.id, "PENDULUM_SCYTHE");
      } else if (isSuperheated && dealt >= 10) {
        ctx.recordSynergyProc(self.id, "SUPERHEATED_LANCE");
      }

      const isSweetSpotCrit = isWhipHit && dealt >= 14;
      ctx.emitCue(
        isSuperheated ? "SUPERHEATED_HIT" : isSweetSpotCrit || hasPendulumScythe ? "MELEE_CRIT" : "SPIKE_HIT",
        event.worldX,
        event.worldY,
        isSuperheated || isSweetSpotCrit || hasPendulumScythe ? Math.max(1.1, intensity) : intensity,
        isSuperheated ? 40 : hasPendulumScythe ? 38 : isSweetSpotCrit ? 36 : 24,
        hasPendulumScythe ? "#2dd4bf" : isSuperheated ? "#38bdf8" : isSweetSpotCrit ? "#fde047" : spec.accentColor,
        hasPendulumScythe && dealt >= 10
          ? "PENDULUM!"
          : isSuperheated && dealt >= 10
            ? "SUPERHEATED!"
            : isSweetSpotCrit
              ? "WHIP CRIT!"
              : undefined,
        self.id,
        other.id,
        "BONE_SPIKE"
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
    onContact(ctx, self, selfOrgan, other, _otherPart, event) {
      if (areCreaturesAllied(self, other)) return;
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

      if (event.closingSpeed > SIM_CONFIG.synergyPinballTriggerSpeed) {
        const jetNodeId = getSynergyPartnerNodeId(
          self.activeSynergies,
          selfOrgan.node.nodeId,
          "PINBALL_THRUSTER"
        );
        if (jetNodeId !== null) {
          const jetOrgan = self.organs.find(
            (o) => !o.severed && o.node.nodeId === jetNodeId
          );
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
            ctx.recordSynergyProc(self.id, "PINBALL_THRUSTER");
            ctx.emitCue(
              "JET_BURST",
              jetOrgan.worldX,
              jetOrgan.worldY,
              0.9,
              32,
              "#fde047",
              "PINBALL!",
              self.id,
              self.id,
              "JET_FLAGELLA"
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
    onTickActive(ctx, creature, organ, organIndex, input, forceFreeFire, fromTelegraphRelease) {
      const spec = ORGAN_SPECS.HARPOON_TENDRIL;
      if (!forceFreeFire && !fromTelegraphRelease) {
        if (!input.firePrimary || organ.cooldownTicks > 0 || (organ.telegraphTicks ?? 0) > 0) {
          return;
        }
        organ.telegraphTicks = SIM_CONFIG.heavyWeaponTelegraphTicks;
        organ.telegraphMaxTicks = SIM_CONFIG.heavyWeaponTelegraphTicks;
        organ.flashTicks = Math.max(organ.flashTicks, 6);
        ctx.emitCue("WEAPON_CHARGE", organ.worldX, organ.worldY, 0.75, 22, spec.accentColor);
        return;
      }
      const dirX = Math.cos(organ.worldAngle);
      const dirY = Math.sin(organ.worldAngle);
      const speed = spec.harpoonSpeed ?? 940;

      ctx.spawnProjectile({
        ownerCreatureId: creature.id,
        kind: "HARPOON",
        sourceNodeId: organ.node.nodeId,
        x: organ.worldX + dirX * (organ.radius + 6),
        y: organ.worldY + dirY * (organ.radius + 6),
        vx: creature.vx * 0.35 + dirX * speed,
        vy: creature.vy * 0.35 + dirY * speed,
        radius: 9,
        damage: 7,
        knockback: 550,
        ticksRemaining: spec.harpoonRangeTicks ?? 48,
      });

      if (!forceFreeFire) {
        const hasDoubleTap = hasMutation(creature, "DOUBLE_TAP_REFLEX");
        const baseCd = hasDoubleTap
          ? Math.round(spec.cooldownTicks * SIM_CONFIG.mutationDoubleTapCooldownMult)
          : spec.cooldownTicks;
        const cd = fromTelegraphRelease
          ? Math.max(12, baseCd - SIM_CONFIG.heavyWeaponTelegraphTicks)
          : baseCd;
        organ.cooldownTicks = cd;
        organ.maxCooldownTicks = cd;
        if (hasDoubleTap) {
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
    onTickActive(ctx, creature, organ, organIndex, input, forceFreeFire, fromTelegraphRelease) {
      const spec = ORGAN_SPECS.RECOIL_SPITTER;
      const hasBombLobber = nodeHasSynergy(
        creature.activeSynergies,
        organ.node.nodeId,
        "BOMB_LOBBER"
      );
      const hasSiegeMortar = nodeHasSynergy(
        creature.activeSynergies,
        organ.node.nodeId,
        "SIEGE_MORTAR"
      );

      if (!forceFreeFire && !fromTelegraphRelease) {
        if (!input.firePrimary || organ.cooldownTicks > 0 || (organ.telegraphTicks ?? 0) > 0) {
          return;
        }
        if (hasBombLobber || hasSiegeMortar) {
          organ.telegraphTicks = SIM_CONFIG.heavyWeaponTelegraphTicks;
          organ.telegraphMaxTicks = SIM_CONFIG.heavyWeaponTelegraphTicks;
          organ.flashTicks = Math.max(organ.flashTicks, 6);
          ctx.emitCue(
            "WEAPON_CHARGE",
            organ.worldX,
            organ.worldY,
            0.85,
            24,
            hasBombLobber ? "#f97316" : "#a3e635"
          );
          return;
        }
      }
      const dirX = Math.cos(organ.worldAngle);
      const dirY = Math.sin(organ.worldAngle);

      const hasAnchoredHowitzer =
        nodeHasSynergy(creature.activeSynergies, organ.node.nodeId, "ANCHORED_HOWITZER") &&
        ctx.hasActiveTerrainAnchor(creature.id);

      let kind: ProjectileKind = "ACID_GLOB";
      let speed = spec.spitterGlobSpeed ?? 680;
      let radius = spec.spitterGlobRadius ?? 9.5;
      let damage = spec.spitterGlobDamage ?? 14;
      let knockback = spec.spitterGlobKnockback ?? 3400;
      let recoil = spec.spitterRecoilImpulse ?? 4600;
      let ticksRemaining = spec.spitterGlobTicks ?? 72;
      let explosionRadius: number | undefined;
      let pierceRemaining: number | undefined;

      if (hasBombLobber) {
        kind = "BOMB_GLOB";
        radius = 12;
        recoil *= SIM_CONFIG.synergyBombRecoilMult;
        explosionRadius = SIM_CONFIG.synergyBombExplosionRadius;
        if (hasSiegeMortar) {
          // Bulwark still braces recoil when paired with Bomb Lobber, without double-dipping Siege Slug speed/damage/pierce
          recoil *= SIM_CONFIG.synergySiegeRecoilMult;
        }
      } else if (hasSiegeMortar) {
        kind = "SIEGE_SLUG";
        speed *= SIM_CONFIG.synergySiegeSpeedMult;
        damage += SIM_CONFIG.synergySiegeBonusDamage;
        knockback *= SIM_CONFIG.synergySiegeKnockbackMult;
        recoil *= SIM_CONFIG.synergySiegeRecoilMult;
        pierceRemaining = 2;
      }

      if (hasAnchoredHowitzer) {
        recoil *= SIM_CONFIG.synergyAnchoredRecoilMult;
        speed *= SIM_CONFIG.synergyAnchoredSpeedMult;
        ticksRemaining = Math.round(ticksRemaining * 1.15);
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
        ticksRemaining,
        explosionRadius,
        pierceRemaining,
      });

      applyImpulseAtWorldPoint(
        creature,
        -dirX * recoil,
        -dirY * recoil,
        organ.worldX,
        organ.worldY
      );

      if (!forceFreeFire) {
        const hasDoubleTap = hasMutation(creature, "DOUBLE_TAP_REFLEX");
        const synergyCdMult = hasBombLobber
          ? SIM_CONFIG.synergyBombCooldownMult
          : hasSiegeMortar
            ? SIM_CONFIG.synergySiegeCooldownMult
            : 1;
        const baseCd = Math.round(
          spec.cooldownTicks *
            synergyCdMult *
            (hasDoubleTap ? SIM_CONFIG.mutationDoubleTapCooldownMult : 1)
        );
        const cd = fromTelegraphRelease
          ? Math.max(12, baseCd - SIM_CONFIG.heavyWeaponTelegraphTicks)
          : baseCd;
        organ.cooldownTicks = cd;
        organ.maxCooldownTicks = cd;
        if (hasDoubleTap) {
          ctx.scheduleDelayedFire(
            creature.id,
            organIndex,
            SIM_CONFIG.mutationDoubleTapDelayTicks
          );
        }
      }
      organ.flashTicks = 10;
      if (hasBombLobber) ctx.recordSynergyProc(creature.id, "BOMB_LOBBER");
      if (hasSiegeMortar) ctx.recordSynergyProc(creature.id, "SIEGE_MORTAR");
      if (hasAnchoredHowitzer) ctx.recordSynergyProc(creature.id, "ANCHORED_HOWITZER");
      ctx.emitCue(
        "SPITTER_FIRE",
        organ.worldX,
        organ.worldY,
        hasBombLobber ? 1.05 : 0.9,
        hasBombLobber ? 30 : 24,
        hasBombLobber ? "#f97316" : hasAnchoredHowitzer ? "#34d399" : spec.accentColor,
        hasBombLobber
          ? "BOMB LOB!"
          : hasSiegeMortar
            ? "SIEGE!"
            : hasAnchoredHowitzer
              ? "BRACED!"
              : undefined,
        creature.id,
        undefined,
        "RECOIL_SPITTER"
      );
    },
  },

  GRINDER_MAW: {
    id: "GRINDER_MAW",
    onContact(ctx, self, selfOrgan, other, otherPart, event, outNx, outNy) {
      if (areCreaturesAllied(self, other)) return;
      if (selfOrgan.cooldownTicks > 0) return;
      const spec = ORGAN_SPECS.GRINDER_MAW;

      const isMeatHookActive =
        nodeHasSynergy(self.activeSynergies, selfOrgan.node.nodeId, "MEAT_HOOK") &&
        ctx.tethers.some(
          (t) =>
            (t.sourceCreatureId === self.id && t.targetCreatureId === other.id) ||
            (t.targetCreatureId === self.id && t.sourceCreatureId === other.id)
        );

      const rawDamage =
        (spec.grinderDamagePerHit ?? 7.2) +
        (isMeatHookActive ? SIM_CONFIG.synergyMeatHookBonusShred : 0);

      ctx.applyDamage(
        other,
        rawDamage,
        otherPart,
        event.worldX,
        event.worldY,
        self,
        false,
        "GRINDER_MAW",
        spec.limbDamageBonusMult ?? 1.35
      );

      if (isMeatHookActive) {
        const heal =
          SIM_CONFIG.synergyMeatHookHealPerSec *
          ((spec.grinderTickCooldown ?? 7) / SIM_CONFIG.tickRate);
        ctx.healCreature(self, heal);
        ctx.recordSynergyProc(self.id, "MEAT_HOOK");
        ctx.emitCue(
          "VAMPIRISM_HEAL",
          self.x,
          self.y,
          0.6,
          20,
          "#fb7185",
          "MEAT HOOK!",
          self.id,
          self.id,
          "GRINDER_MAW"
        );
      }

      const snare = spec.grinderSnareImpulse ?? 920;
      const relVx = other.vx - self.vx;
      const relVy = other.vy - self.vy;
      const relSpeed = Math.hypot(relVx, relVy);
      const dampX = relSpeed > 1e-4 ? -(relVx / relSpeed) * snare * 0.35 : 0;
      const dampY = relSpeed > 1e-4 ? -(relVy / relSpeed) * snare * 0.35 : 0;
      // When not Meat-Hook tethered, impart a violent sideways tear + mild rebound instead of endless suction
      const tearPull = isMeatHookActive ? -0.55 : 0.25;
      const tangSign = (self.id + other.id) % 2 === 0 ? 1 : -1;
      const tangX = -outNy * tangSign;
      const tangY = outNx * tangSign;

      applyImpulseAtWorldPoint(
        other,
        outNx * snare * tearPull + tangX * snare * 0.55 + dampX,
        outNy * snare * tearPull + tangY * snare * 0.55 + dampY,
        event.worldX,
        event.worldY
      );

      const gCd = spec.grinderTickCooldown ?? 11;
      selfOrgan.cooldownTicks = gCd;
      selfOrgan.maxCooldownTicks = gCd;
      selfOrgan.flashTicks = 8;
      ctx.emitCue("GRINDER_SHRED", event.worldX, event.worldY, 0.85, 22, spec.accentColor);
    },
  },

  VOLATILE_BLISTER: {
    id: "VOLATILE_BLISTER",
    onTickActive(ctx, creature, organ, _organIndex, input, forceFreeFire) {
      if (organ.disabledTicks > 0 || organ.severed) return;
      if (!forceFreeFire) {
        if (!input.firePrimary || organ.cooldownTicks > 0) return;
        if (nodeHasSynergy(creature.activeSynergies, organ.node.nodeId, "BOMB_LOBBER")) {
          return;
        }
      }
      detonateBlister(ctx, creature, organ, { fromChain: Boolean(forceFreeFire) });
    },
    onContact(ctx, self, selfOrgan, other, _otherPart, event) {
      if (areCreaturesAllied(self, other)) return;
      if (selfOrgan.disabledTicks > 0 || selfOrgan.severed) return;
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

      const blisterNodeId = getSynergyPartnerNodeId(
        self.activeSynergies,
        selfOrgan.node.nodeId,
        "REACTIVE_CARAPACE"
      );
      if (blisterNodeId !== null && rawDamage >= 4) {
        const blister = self.organs.find(
          (o) => !o.severed && o.node.nodeId === blisterNodeId
        );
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

      const voltNodeId = getSynergyPartnerNodeId(
        self.activeSynergies,
        selfOrgan.node.nodeId,
        "FARADAY_SHELL"
      );
      if (voltNodeId !== null && rawDamage >= 4) {
        const volt = self.organs.find(
          (o) => !o.severed && o.node.nodeId === voltNodeId
        );
        if (volt && volt.disabledTicks === 0) {
          volt.voltaicCharge = Math.min(
            100,
            (volt.voltaicCharge ?? 0) + SIM_CONFIG.synergyFaradayChargeGain
          );
          volt.flashTicks = 12;
          if (volt.synergyCooldownTicks === 0) {
            volt.synergyCooldownTicks = SIM_CONFIG.synergyFaradayCooldownTicks;
            ctx.triggerVoltaicDischarge(self, volt, {
              free: true,
              targetX: sourceX,
              targetY: sourceY,
              fromFaraday: true,
            });
          }
        }
      }

      return rawDamage * (1 - reduction);
    },
  },

  BIO_ANCHOR: {
    id: "BIO_ANCHOR",
    onTickActive(ctx, creature, organ, _organIndex, input, forceFreeFire) {
      const spec = ORGAN_SPECS.BIO_ANCHOR;
      const maxTether = spec.anchorTetherTicks ?? 195;

      // Boost while anchored cleanly releases the terrain cable for a tangent slingshot launch!
      if (!forceFreeFire && input.boost) {
        const hasAgedAnchor = ctx.tethers.some(
          (t) =>
            t.sourceCreatureId === creature.id &&
            t.anchorWorldX !== undefined &&
            t.ticksRemaining < maxTether - 10
        );
        if (hasAgedAnchor) {
          ctx.releaseTerrainAnchors(creature.id);
          return;
        }
      }

      if (!forceFreeFire && (!input.firePrimary || organ.cooldownTicks > 0)) return;

      // Don't spam-replace an actively held fresh terrain anchor from this same node
      if (
        !forceFreeFire &&
        ctx.tethers.some(
          (t) =>
            t.sourceCreatureId === creature.id &&
            t.sourceNodeId === organ.node.nodeId &&
            t.anchorWorldX !== undefined &&
            t.ticksRemaining > maxTether - 28
        )
      ) {
        return;
      }

      const dirX = Math.cos(organ.worldAngle);
      const dirY = Math.sin(organ.worldAngle);
      const speed = spec.anchorSpeed ?? 1240;

      ctx.spawnProjectile({
        ownerCreatureId: creature.id,
        kind: "ANCHOR_HOOK",
        sourceNodeId: organ.node.nodeId,
        x: organ.worldX + dirX * (organ.radius + 7),
        y: organ.worldY + dirY * (organ.radius + 7),
        vx: creature.vx * 0.25 + dirX * speed,
        vy: creature.vy * 0.25 + dirY * speed,
        radius: 10.5,
        damage: 9,
        knockback: 1800,
        ticksRemaining: spec.anchorRangeTicks ?? 56,
      });

      if (!forceFreeFire) {
        organ.cooldownTicks = spec.cooldownTicks;
        organ.maxCooldownTicks = spec.cooldownTicks;
      }
      organ.flashTicks = 10;
      ctx.emitCue("ANCHOR_FIRE", organ.worldX, organ.worldY, 0.9, 24, spec.accentColor);
    },
  },

  VOLTAIC_NODE: {
    id: "VOLTAIC_NODE",
    onTickActive(ctx, creature, organ, _organIndex, input, forceFreeFire) {
      if (organ.severed || organ.disabledTicks > 0) return;
      const spec = ORGAN_SPECS.VOLTAIC_NODE;
      if (!forceFreeFire) {
        if (!input.firePrimary || organ.cooldownTicks > 0) return;
        if ((organ.voltaicCharge ?? 0) < (spec.voltaicMinChargeToFire ?? 55)) return;
      }
      ctx.triggerVoltaicDischarge(creature, organ, { free: Boolean(forceFreeFire) });
    },
    onContact(ctx, self, selfOrgan, other, _otherPart, event) {
      if (areCreaturesAllied(self, other)) return;
      if (event.closingSpeed < 30) return;
      const gain = Math.min(35, event.closingSpeed * 0.14);
      selfOrgan.voltaicCharge = Math.min(100, (selfOrgan.voltaicCharge ?? 0) + gain);
      selfOrgan.flashTicks = 8;
      if (
        selfOrgan.cooldownTicks === 0 &&
        (selfOrgan.voltaicCharge ?? 0) >= 65
      ) {
        ctx.triggerVoltaicDischarge(self, selfOrgan, {
          targetX: other.x,
          targetY: other.y,
        });
      }
    },
  },

  INK_VENT: {
    id: "INK_VENT",
    onTickActive(ctx, creature, organ, _organIndex, input, forceFreeFire) {
      if (!forceFreeFire && (!input.boost || organ.cooldownTicks > 0)) return;
      const spec = ORGAN_SPECS.INK_VENT;
      const dirX = Math.cos(organ.worldAngle);
      const dirY = Math.sin(organ.worldAngle);
      const hasWhirlpool = nodeHasSynergy(
        creature.activeSynergies,
        organ.node.nodeId,
        "WHIRLPOOL_GULLET"
      );

      ctx.spawnInkCloud(
        creature,
        organ.worldX + dirX * (organ.radius + 18),
        organ.worldY + dirY * (organ.radius + 18),
        spec.inkCloudRadius ?? 128,
        spec.inkCloudDurationTicks ?? 270,
        hasWhirlpool
      );

      const recoil = spec.inkVentRecoilImpulse ?? 3800;
      applyImpulseAtWorldPoint(
        creature,
        -dirX * recoil,
        -dirY * recoil,
        organ.worldX,
        organ.worldY
      );

      if (!forceFreeFire) {
        organ.cooldownTicks = spec.cooldownTicks;
        organ.maxCooldownTicks = spec.cooldownTicks;
      }
      organ.flashTicks = 12;
      if (hasWhirlpool) ctx.recordSynergyProc(creature.id, "WHIRLPOOL_GULLET");
      ctx.emitCue(
        "INK_VENT",
        organ.worldX,
        organ.worldY,
        1.0,
        spec.inkCloudRadius ?? 128,
        spec.accentColor,
        hasWhirlpool ? "WHIRLPOOL!" : "INK CLOUD!",
        creature.id,
        undefined,
        "INK_VENT"
      );
    },
  },
};

export function getAdjacentOrganIndices(
  creature: CreatureEntity,
  originNodeId: string
): number[] {
  const origin = creature.organs.find((o) => o.node.nodeId === originNodeId);
  if (!origin) return [];
  const indices: number[] = [];
  for (let i = 0; i < creature.organs.length; i++) {
    const org = creature.organs[i];
    if (org.severed || org.disabledTicks > 0) continue;
    if (org.node.nodeId === originNodeId) continue;
    if (areNodesAdjacent(origin.node, org.node)) {
      indices.push(i);
    }
  }
  return indices;
}

export interface BlueprintPhysicsPreview {
  totalMass: number;
  momentOfInertia: number;
  boundingRadius: number;
  totalBiomass: number;
  turnAgilityDegPerSecSq: number;
  netForwardThrust: number;
  netRightThrust: number;
  netSpinTorque: number;
  recoilForward: number;
  recoilTorque: number;
  organVectors: Array<{
    nodeId: string;
    organId: OrganId;
    localX: number;
    localY: number;
    kind: "THRUST" | "RECOIL" | "NONE";
    vx: number;
    vy: number;
  }>;
}

/**
 * Pure physics preview calculator for the Freeform Creature Lab UI.
 */
export function computeBlueprintPhysicsPreview(
  blueprint: CreatureBlueprint
): BlueprintPhysicsPreview {
  const plan = CORE_BODY_PLANS[blueprint.coreBodyPlan ?? "DRIFTER"];
  let totalMass: number = plan.mass;
  let inertia = 0.5 * plan.mass * plan.radius * plan.radius;
  let boundingRadius: number = plan.radius;
  let totalBiomass = 0;
  let netForwardThrust = 0;
  let netRightThrust = 0;
  let netSpinTorque = 0;
  let recoilForward = 0;
  let recoilTorque = 0;

  const organVectors: BlueprintPhysicsPreview["organVectors"] = [];

  for (const node of blueprint.organs) {
    const spec = ORGAN_SPECS[node.organId];
    const localX = node.localX;
    const localY = node.localY;
    const worldAngle = node.mountAngleRad;

    totalMass += spec.mass;
    totalBiomass += spec.biomassCost;
    inertia += spec.mass * (0.5 * spec.radius * spec.radius + localX * localX + localY * localY);
    const reach = Math.hypot(localX, localY) + spec.radius;
    if (reach > boundingRadius) boundingRadius = reach;

    if (node.organId === "JET_FLAGELLA") {
      const spinJet = isSpinJetNode(node);
      const thrustMag = spec.continuousThrust ?? 3450;
      if (!spinJet) {
        netForwardThrust += thrustMag * 0.85;
        organVectors.push({
          nodeId: node.nodeId,
          organId: node.organId,
          localX,
          localY,
          kind: "THRUST",
          vx: -Math.cos(worldAngle),
          vy: -Math.sin(worldAngle),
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
          nodeId: node.nodeId,
          organId: node.organId,
          localX,
          localY,
          kind: "THRUST",
          vx: tx,
          vy: ty,
        });
      }
    } else if (node.organId === "RECOIL_SPITTER") {
      const rx = -Math.cos(worldAngle) * (spec.spitterRecoilImpulse ?? 4600);
      const ry = -Math.sin(worldAngle) * (spec.spitterRecoilImpulse ?? 4600);
      recoilForward += rx;
      recoilTorque += localX * ry - localY * rx;
      organVectors.push({
        nodeId: node.nodeId,
        organId: node.organId,
        localX,
        localY,
        kind: "RECOIL",
        vx: -Math.cos(worldAngle),
        vy: -Math.sin(worldAngle),
      });
    } else if (node.organId === "INK_VENT") {
      const rx = -Math.cos(worldAngle) * (spec.inkVentRecoilImpulse ?? 3800);
      const ry = -Math.sin(worldAngle) * (spec.inkVentRecoilImpulse ?? 3800);
      recoilForward += rx;
      recoilTorque += localX * ry - localY * rx;
      organVectors.push({
        nodeId: node.nodeId,
        organId: node.organId,
        localX,
        localY,
        kind: "RECOIL",
        vx: -Math.cos(worldAngle),
        vy: -Math.sin(worldAngle),
      });
    } else {
      organVectors.push({
        nodeId: node.nodeId,
        organId: node.organId,
        localX,
        localY,
        kind: "NONE",
        vx: Math.cos(worldAngle),
        vy: Math.sin(worldAngle),
      });
    }
  }

  if (plan.hasArticulatedTail) {
    boundingRadius = Math.max(boundingRadius, plan.tailOffset + plan.tailRadius);
  }

  const maxAlphaRad = (SIM_CONFIG.maxMouseTurnTorque * plan.turnTorqueMult) / Math.max(1, inertia);
  const turnAgilityDegPerSecSq = (maxAlphaRad * 180) / Math.PI;

  return {
    totalMass,
    momentOfInertia: inertia,
    boundingRadius,
    totalBiomass,
    turnAgilityDegPerSecSq,
    netForwardThrust,
    netRightThrust,
    netSpinTorque,
    recoilForward,
    recoilTorque,
    organVectors,
  };
}

export { getLowHpKnockbackMultiplier };
