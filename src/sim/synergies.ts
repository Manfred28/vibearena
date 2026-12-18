import {
  ALL_SYNERGY_IDS,
  CORE_BODY_PLANS,
  ORGAN_SPECS,
  SIM_CONFIG,
  SYNERGY_SPECS,
  type SynergySpec,
} from "../config.ts";
import type {
  ActiveSynergy,
  CoreBodyPlanId,
  OrganId,
  OrganNode,
  SynergyId,
} from "./types.ts";

/**
 * Checks whether two OrganNodes are directly attached in the branching tree (parent-child).
 */
export function areDirectlyAttached(a: OrganNode, b: OrganNode): boolean {
  if (a.nodeId === b.nodeId) return false;
  return a.parentId === b.nodeId || b.parentId === a.nodeId;
}

/**
 * Checks whether two OrganNodes are adjacent via EITHER:
 * 1. Direct parent-child attachment in the branching tree, OR
 * 2. Spatial proximity within `rA + rB + SIM_CONFIG.organProximitySynergyPad` (12px).
 */
export function areNodesAdjacent(a: OrganNode, b: OrganNode): boolean {
  if (a.nodeId === b.nodeId) return false;
  if (areDirectlyAttached(a, b)) return true;
  const rA = ORGAN_SPECS[a.organId].radius;
  const rB = ORGAN_SPECS[b.organId].radius;
  const maxDist = rA + rB + SIM_CONFIG.organProximitySynergyPad;
  const dx = a.localX - b.localX;
  const dy = a.localY - b.localY;
  return dx * dx + dy * dy <= maxDist * maxDist;
}

/**
 * 1-Hop Neural Conduit check:
 * Returns the nodeId of a non-severed `CALCIFIED_SPINE` if BOTH `a` and `b`
 * are directly attached to that SAME Spine node (max 1 Spine hop).
 * A 2-hop chain (`A -> Spine1 -> Spine2 -> B`) returns null.
 */
export function findSharedSpineConduit(
  a: OrganNode,
  b: OrganNode,
  allNodes: readonly OrganNode[]
): string | null {
  if (
    a.nodeId === b.nodeId ||
    a.organId === "CALCIFIED_SPINE" ||
    b.organId === "CALCIFIED_SPINE"
  ) {
    return null;
  }
  for (let i = 0; i < allNodes.length; i++) {
    const s = allNodes[i];
    if (s.organId !== "CALCIFIED_SPINE") continue;
    if (areDirectlyAttached(a, s) && areDirectlyAttached(b, s)) {
      return s.nodeId;
    }
  }
  return null;
}

/**
 * Drifter Neural Membrane check:
 * Returns true if the core plan acts as a neural conduit and both nodes are Depth-1
 * core-mounted organs within `SIM_CONFIG.drifterCoreConduitMaxAngleRad` of each other.
 */
export function areNodesCoreConduitLinked(
  a: OrganNode,
  b: OrganNode,
  coreBodyPlan: CoreBodyPlanId = "DRIFTER"
): boolean {
  if (!CORE_BODY_PLANS[coreBodyPlan]?.coreIsConduit) return false;
  if (a.nodeId === b.nodeId) return false;
  if (a.parentId !== "CORE" || b.parentId !== "CORE") return false;
  if (a.organId === "CALCIFIED_SPINE" || b.organId === "CALCIFIED_SPINE") return false;
  const angA = Math.atan2(a.localY, a.localX);
  const angB = Math.atan2(b.localY, b.localX);
  let diff = angA - angB;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return Math.abs(diff) <= SIM_CONFIG.drifterCoreConduitMaxAngleRad;
}

/**
 * Checks whether two organs form one of the Proximity/Graph/Conduit Synergies.
 */
export function matchSynergyPair(a: OrganId, b: OrganId): SynergySpec | null {
  for (let i = 0; i < ALL_SYNERGY_IDS.length; i++) {
    const spec = SYNERGY_SPECS[ALL_SYNERGY_IDS[i]];
    if ((spec.organA === a && spec.organB === b) || (spec.organA === b && spec.organB === a)) {
      return spec;
    }
  }
  return null;
}

/**
 * Computes all active Proximity, Parent-Child, 1-Hop Calcified Spine Conduit,
 * and Drifter Core Neural Membrane Synergies across active OrganNodes.
 */
export function computeActiveSynergies(
  organs: readonly OrganNode[],
  coreBodyPlan: CoreBodyPlanId = "DRIFTER"
): ActiveSynergy[] {
  const active: ActiveSynergy[] = [];
  for (let i = 0; i < organs.length; i++) {
    const nodeA = organs[i];
    if (nodeA.organId === "CALCIFIED_SPINE") continue;
    for (let j = i + 1; j < organs.length; j++) {
      const nodeB = organs[j];
      if (nodeB.organId === "CALCIFIED_SPINE") continue;

      const match = matchSynergyPair(nodeA.organId, nodeB.organId);
      if (!match) continue;

      const direct = areNodesAdjacent(nodeA, nodeB);
      const viaSpine = direct ? null : findSharedSpineConduit(nodeA, nodeB, organs);
      const viaCore =
        !direct && viaSpine === null && areNodesCoreConduitLinked(nodeA, nodeB, coreBodyPlan);

      if (direct || viaSpine !== null || viaCore) {
        active.push({
          id: match.id,
          nodeIdA: nodeA.nodeId,
          nodeIdB: nodeB.nodeId,
          organA: nodeA.organId,
          organB: nodeB.organId,
          viaSpineNodeId: viaSpine ?? undefined,
          viaCoreConduit: viaCore || undefined,
        });
      }
    }
  }
  return active;
}

/**
 * Checks if a specific mounted node participates in a given SynergyId.
 */
export function nodeHasSynergy(
  synergies: readonly ActiveSynergy[],
  nodeId: string,
  synergyId: SynergyId
): boolean {
  for (let i = 0; i < synergies.length; i++) {
    const syn = synergies[i];
    if (syn.id === synergyId && (syn.nodeIdA === nodeId || syn.nodeIdB === nodeId)) {
      return true;
    }
  }
  return false;
}

/**
 * Finds the partner nodeId for a given nodeId & synergyId (if active).
 */
export function getSynergyPartnerNodeId(
  synergies: readonly ActiveSynergy[],
  nodeId: string,
  synergyId: SynergyId
): string | null {
  for (let i = 0; i < synergies.length; i++) {
    const syn = synergies[i];
    if (syn.id !== synergyId) continue;
    if (syn.nodeIdA === nodeId) return syn.nodeIdB;
    if (syn.nodeIdB === nodeId) return syn.nodeIdA;
  }
  return null;
}

/**
 * Lists all synergies an organ can participate in (for the Creature Lab full inspector).
 */
export function getPossibleSynergiesForOrgan(organId: OrganId): Array<{
  synergy: SynergySpec;
  partnerOrganId: OrganId;
}> {
  const out: Array<{ synergy: SynergySpec; partnerOrganId: OrganId }> = [];
  for (let i = 0; i < ALL_SYNERGY_IDS.length; i++) {
    const spec = SYNERGY_SPECS[ALL_SYNERGY_IDS[i]];
    if (spec.organA === organId) {
      out.push({ synergy: spec, partnerOrganId: spec.organB });
    } else if (spec.organB === organId) {
      out.push({ synergy: spec, partnerOrganId: spec.organA });
    }
  }
  return out;
}

/**
 * Preview helper for the Freeform Creature Lab:
 * Given a candidate OrganNode at its snapped position, returns every existing node
 * that would form a Proximity, Parent-Child, or 1-Hop Calcified Spine Synergy!
 */
export function previewSynergiesForCandidate(
  existingNodes: readonly OrganNode[],
  candidate: OrganNode,
  ignoreNodeIds?: ReadonlySet<string>,
  coreBodyPlan: CoreBodyPlanId = "DRIFTER"
): Array<{
  neighborNode: OrganNode;
  synergy: SynergySpec;
  viaSpineNodeId?: string;
  viaCoreConduit?: boolean;
}> {
  const filteredExisting = existingNodes.filter(
    (n) => n.nodeId !== candidate.nodeId && !ignoreNodeIds?.has(n.nodeId)
  );
  const combined = [...filteredExisting, candidate];
  const results: Array<{
    neighborNode: OrganNode;
    synergy: SynergySpec;
    viaSpineNodeId?: string;
    viaCoreConduit?: boolean;
  }> = [];

  for (let i = 0; i < filteredExisting.length; i++) {
    const other = filteredExisting[i];
    const match = matchSynergyPair(candidate.organId, other.organId);
    if (!match) continue;
    const direct = areNodesAdjacent(candidate, other);
    const viaSpine = direct ? null : findSharedSpineConduit(candidate, other, combined);
    const viaCore =
      !direct && viaSpine === null && areNodesCoreConduitLinked(candidate, other, coreBodyPlan);
    if (direct || viaSpine !== null || viaCore) {
      results.push({
        neighborNode: other,
        synergy: match,
        viaSpineNodeId: viaSpine ?? undefined,
        viaCoreConduit: viaCore || undefined,
      });
    }
  }
  return results;
}
