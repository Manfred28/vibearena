import { ALL_SYNERGY_IDS, ORGAN_SPECS, SIM_CONFIG, SYNERGY_SPECS, type SynergySpec } from "../config.ts";
import type {
  ActiveSynergy,
  OrganId,
  OrganNode,
  SynergyId,
} from "./types.ts";

/**
 * Checks whether two OrganNodes are adjacent via EITHER:
 * 1. Direct parent-child attachment in the branching tree, OR
 * 2. Spatial proximity within `rA + rB + SIM_CONFIG.organProximitySynergyPad` (12px).
 */
export function areNodesAdjacent(a: OrganNode, b: OrganNode): boolean {
  if (a.nodeId === b.nodeId) return false;
  if (a.parentId === b.nodeId || b.parentId === a.nodeId) return true;
  const rA = ORGAN_SPECS[a.organId].radius;
  const rB = ORGAN_SPECS[b.organId].radius;
  const maxDist = rA + rB + SIM_CONFIG.organProximitySynergyPad;
  const dx = a.localX - b.localX;
  const dy = a.localY - b.localY;
  return dx * dx + dy * dy <= maxDist * maxDist;
}

/**
 * Checks whether two organs form one of the 8 Proximity/Graph Synergies.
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
 * Computes all active Proximity & Graph Adjacency Synergies across active OrganNodes
 * (deduplicated per undirected pair).
 */
export function computeActiveSynergies(organs: readonly OrganNode[]): ActiveSynergy[] {
  const active: ActiveSynergy[] = [];
  for (let i = 0; i < organs.length; i++) {
    const nodeA = organs[i];
    for (let j = i + 1; j < organs.length; j++) {
      const nodeB = organs[j];
      if (!areNodesAdjacent(nodeA, nodeB)) continue;
      const match = matchSynergyPair(nodeA.organId, nodeB.organId);
      if (match) {
        active.push({
          id: match.id,
          nodeIdA: nodeA.nodeId,
          nodeIdB: nodeB.nodeId,
          organA: nodeA.organId,
          organB: nodeB.organId,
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
 * that would form a Proximity or Parent-Child Synergy!
 */
export function previewSynergiesForCandidate(
  existingNodes: readonly OrganNode[],
  candidate: OrganNode,
  ignoreNodeIds?: ReadonlySet<string>
): Array<{
  neighborNode: OrganNode;
  synergy: SynergySpec;
}> {
  const results: Array<{ neighborNode: OrganNode; synergy: SynergySpec }> = [];
  for (let i = 0; i < existingNodes.length; i++) {
    const other = existingNodes[i];
    if (other.nodeId === candidate.nodeId) continue;
    if (ignoreNodeIds?.has(other.nodeId)) continue;
    if (!areNodesAdjacent(candidate, other)) continue;
    const match = matchSynergyPair(candidate.organId, other.organId);
    if (match) {
      results.push({ neighborNode: other, synergy: match });
    }
  }
  return results;
}
