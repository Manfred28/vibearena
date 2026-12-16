import { ALL_SYNERGY_IDS, SYNERGY_SPECS, type SynergySpec } from "../config.ts";
import type {
  ActiveSynergy,
  OrganId,
  OrganMount,
  SocketIndex,
  SynergyId,
} from "./types.ts";

/**
 * Returns the two circularly adjacent sockets on the 8-socket ring (0 wraps to 7 and 1).
 */
export function getAdjacentSockets(socket: SocketIndex): [SocketIndex, SocketIndex] {
  const prev = ((socket + 7) % 8) as SocketIndex;
  const next = ((socket + 1) % 8) as SocketIndex;
  return [prev, next];
}

export function areSocketsAdjacent(a: SocketIndex, b: SocketIndex): boolean {
  const diff = Math.abs(a - b);
  return diff === 1 || diff === 7;
}

/**
 * Checks whether two organs form one of the 8 Adjacency Synergies.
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
 * Computes all active Adjacency Synergies for a mounted organ layout (deduplicated per socket pair).
 */
export function computeActiveSynergies(organs: readonly OrganMount[]): ActiveSynergy[] {
  const bySocket = new Map<SocketIndex, OrganMount>();
  for (let i = 0; i < organs.length; i++) {
    bySocket.set(organs[i].socket, organs[i]);
  }

  const active: ActiveSynergy[] = [];
  // Check each undirected edge (s, (s + 1) % 8) exactly once -> zero duplicates!
  for (let s = 0; s < 8; s++) {
    const socketA = s as SocketIndex;
    const socketB = ((s + 1) % 8) as SocketIndex;
    const mountA = bySocket.get(socketA);
    const mountB = bySocket.get(socketB);
    if (!mountA || !mountB) continue;

    const match = matchSynergyPair(mountA.organId, mountB.organId);
    if (match) {
      active.push({
        id: match.id,
        socketA,
        socketB,
        organA: mountA.organId,
        organB: mountB.organId,
      });
    }
  }

  return active;
}

/**
 * Checks if a specific mounted socket participates in a given SynergyId.
 */
export function socketHasSynergy(
  synergies: readonly ActiveSynergy[],
  socket: SocketIndex,
  synergyId: SynergyId
): boolean {
  for (let i = 0; i < synergies.length; i++) {
    const syn = synergies[i];
    if (syn.id === synergyId && (syn.socketA === socket || syn.socketB === socket)) {
      return true;
    }
  }
  return false;
}

/**
 * Finds the partner socket for a given socket & synergyId (if active).
 */
export function getSynergyPartnerSocket(
  synergies: readonly ActiveSynergy[],
  socket: SocketIndex,
  synergyId: SynergyId
): SocketIndex | null {
  for (let i = 0; i < synergies.length; i++) {
    const syn = synergies[i];
    if (syn.id !== synergyId) continue;
    if (syn.socketA === socket) return syn.socketB;
    if (syn.socketB === socket) return syn.socketA;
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
 * Preview helper for the Creature Lab: when dragging or hovering `candidateOrganId`
 * over `targetSocket`, returns every neighboring socket that WOULD trigger a synergy!
 */
export function previewSynergiesAtSocket(
  organs: readonly OrganMount[],
  candidateOrganId: OrganId,
  targetSocket: SocketIndex,
  ignoreSourceSocket?: SocketIndex
): Array<{
  neighborSocket: SocketIndex;
  neighborOrganId: OrganId;
  synergy: SynergySpec;
}> {
  const [prev, next] = getAdjacentSockets(targetSocket);
  const neighbors = [prev, next];
  const results: Array<{
    neighborSocket: SocketIndex;
    neighborOrganId: OrganId;
    synergy: SynergySpec;
  }> = [];

  for (const nSocket of neighbors) {
    if (ignoreSourceSocket !== undefined && nSocket === ignoreSourceSocket) continue;
    const mount = organs.find((o) => o.socket === nSocket);
    if (!mount) continue;
    const match = matchSynergyPair(candidateOrganId, mount.organId);
    if (match) {
      results.push({
        neighborSocket: nSocket,
        neighborOrganId: mount.organId,
        synergy: match,
      });
    }
  }

  return results;
}
