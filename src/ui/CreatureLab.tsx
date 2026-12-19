import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  RotateCcw,
  RotateCw,
  Trash2,
  Play,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  FlipHorizontal2,
  Compass,
  Zap,
  Shield,
  Crosshair,
  RefreshCw,
  Heart,
  Dices,
  Flame,
  AlertTriangle,
  X,
  Home,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  Check,
  ArrowLeft,
  Trophy,
  Lock,
} from "lucide-react";
import {
  ALL_CORE_BODY_PLAN_IDS,
  ALL_MUTATION_IDS,
  ALL_ORGAN_IDS,
  ALL_SYNERGY_IDS,
  CORE_BODY_PLANS,
  MUTATION_SPECS,
  ORGAN_SPECS,
  SIM_CONFIG,
  SYNERGY_SPECS,
  type SynergySpec,
} from "../config.ts";
import { soundEngine } from "../audio/soundEngine.ts";
import type { DraftSeriesState } from "../net/network.ts";
import {
  renderArenaSnapshot,
  renderBlueprintPreviewCanvas,
  screenToWorld,
} from "../render/canvasRenderer.ts";
import { ParticlePool } from "../render/particles.ts";
import { BOT_ARCHETYPES } from "../sim/botAI.ts";
import { createLarvaBlueprint, createLeviathanBossBlueprint } from "../sim/gameModes.ts";
import { LAB_PRESETS } from "../sim/labPresets.ts";
import { ArenaSimulation, EMPTY_INPUT } from "../sim/engine.ts";
import {
  buildAttachedNode,
  computeBlueprintPhysicsPreview,
  computeTotalBiomass,
  generateNextNodeId,
  getDescendantNodeIds,
  getMaxDepthForOrgan,
  snapOrganToSurface,
  validateOrganPlacement,
} from "../sim/organs.ts";
import { isSpinJetNode, wrapAngleRad } from "../sim/physics.ts";
import {
  computeActiveSynergies,
  getPossibleSynergiesForOrgan,
  previewSynergiesForCandidate,
} from "../sim/synergies.ts";
import type {
  ControlInput,
  ControlScheme,
  CoreBodyPlanId,
  CreatureBlueprint,
  GameMode,
  MutationId,
  OrganDepth,
  OrganId,
  OrganNode,
} from "../sim/types.ts";
import { useKeyboardInput } from "./useKeyboardInput.ts";
import { OrganIcon } from "./OrganIcons.tsx";
import { CorePlanOverlay, DraftOverlay } from "./DraftOverlay.tsx";
import type { NemesisHint } from "../App.tsx";

export type DraftOffer =
  | { kind: "ORGAN"; organId: OrganId }
  | { kind: "MUTATION"; mutationId: MutationId };

export interface DraftBatch {
  title: string;
  subtitle: string;
  offers: DraftOffer[];
}

interface CreatureLabProps {
  mode: GameMode;
  controlScheme: ControlScheme;
  muted: boolean;
  roundIndex: number;
  hearts: number;
  bonusBiomass: number;
  freeRerolls: number;
  coreChosenForRun: boolean;
  nemesisHint: NemesisHint | null;
  onDismissNemesisHint: () => void;
  biomassBudget: number;
  blueprint: CreatureBlueprint;
  ownedBench: OrganId[];
  draftBatch: DraftBatch | null;
  opponentIndex: number;
  onChangeOpponentIndex: (next: number) => void;
  onChangeMode: (next: GameMode) => void;
  onSelectCorePlan: (plan: CoreBodyPlanId) => void;
  onUpdateBlueprint: (bp: CreatureBlueprint) => void;
  onUpdateBench: (bench: OrganId[]) => void;
  onClaimDraft: (offer: DraftOffer) => void;
  onRerollDraft: () => void;
  onDigestBenchOrgan: (benchIndex: number, reward: "BIOMASS" | "REROLL") => void;
  onOpenSettings: () => void;
  onBackToTitle: () => void;
  onEnterArena: () => void;
  multiplayerContext?: {
    roomName: string;
    playerColor: string;
    onSaveToLobby: () => void;
    onBackToLobby: () => void;
    draft?: {
      isHost: boolean;
      localPeerId: string;
      series: DraftSeriesState;
      localLockedIn: boolean;
      autoLaunchCountdownSec: number | null;
      onToggleLockIn: () => void;
      onHostLaunchRound: () => void;
    };
  };
}

type DragSource =
  | { kind: "PALETTE"; organId: OrganId; benchIndex?: number }
  | { kind: "NODE"; nodeId: string };

interface DragPreview {
  source: DragSource;
  node: OrganNode;
  shiftedDescendants: OrganNode[];
  mirrorNode: OrganNode | null;
  valid: boolean;
  reason?: string;
}

const DEG = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const ROTATE_STEP_RAD = 15 * DEG;

function buildTestDummyBlueprint(): CreatureBlueprint {
  const plate = buildAttachedNode({
    nodeId: "d1",
    parent: "CORE",
    organId: "CHITIN_PLATE",
    attachAngleRad: Math.PI,
  });
  const spike = buildAttachedNode({
    nodeId: "d2",
    parent: "CORE",
    organId: "BONE_SPIKE",
    attachAngleRad: 110 * DEG,
  });
  const tip = buildAttachedNode({
    nodeId: "d3",
    parent: spike,
    organId: "BUMPER_SAC",
    attachAngleRad: 110 * DEG,
  });
  return {
    id: "test-dummy",
    name: "Target Dummy",
    color: "#64748b",
    organs: [plate, spike, tip],
  };
}

const TEST_DUMMY_BLUEPRINT: CreatureBlueprint = buildTestDummyBlueprint();

function clonePresetForPlayer(
  bp: CreatureBlueprint,
  budget: number,
  color = "#22d3ee"
): CreatureBlueprint {
  // Trim highest-depth nodes if preset exceeds budget
  const organs = bp.organs.map((o) => ({ ...o }));
  while (computeTotalBiomass(organs) > budget && organs.length > 1) {
    // Remove leaf node with highest depth first
    let removeIdx = organs.length - 1;
    let bestDepth = -1;
    for (let i = organs.length - 1; i >= 0; i--) {
      const id = organs[i].nodeId;
      const hasChild = organs.some((c) => c.parentId === id);
      if (!hasChild && organs[i].depth > bestDepth) {
        bestDepth = organs[i].depth;
        removeIdx = i;
      }
    }
    organs.splice(removeIdx, 1);
  }
  return {
    id: "player-custom",
    name: bp.name,
    color,
    coreBodyPlan: bp.coreBodyPlan ?? "DRIFTER",
    organs,
    mutations: (bp.mutations ?? []).slice(0, 2),
  };
}

/**
 * Finds the mirrored twin across the X-axis (y = 0) if one exists.
 */
function findSymmetricTwin(
  nodes: readonly OrganNode[],
  node: OrganNode
): OrganNode | null {
  if (Math.abs(node.localY) < 6) return null;
  for (let i = 0; i < nodes.length; i++) {
    const other = nodes[i];
    if (other.nodeId === node.nodeId) continue;
    if (other.organId !== node.organId) continue;
    if (
      Math.abs(other.localX - node.localX) < 3.5 &&
      Math.abs(other.localY + node.localY) < 3.5
    ) {
      return other;
    }
  }
  return null;
}

/**
 * Builds a mirrored twin candidate across y = 0 when Mirror X Symmetry is enabled.
 */
function buildMirroredCandidate(
  existingWithPrimary: readonly OrganNode[],
  primary: OrganNode,
  biomassBudget: number,
  coreBodyPlan: CoreBodyPlanId
): OrganNode | null {
  if (Math.abs(primary.localY) < 8) return null;

  let mirrorParentId: "CORE" | string = "CORE";
  let mirrorDepth: OrganDepth = 1;

  if (primary.parentId !== "CORE") {
    const parentNode = existingWithPrimary.find((n) => n.nodeId === primary.parentId);
    if (!parentNode) return null;
    if (Math.abs(parentNode.localY) < 6) {
      mirrorParentId = parentNode.nodeId;
      mirrorDepth = primary.depth;
    } else {
      const parentTwin = findSymmetricTwin(existingWithPrimary, parentNode);
      if (!parentTwin) return null;
      mirrorParentId = parentTwin.nodeId;
      mirrorDepth = (parentTwin.depth + 1) as OrganDepth;
    }
  }

  const mirrorNode: OrganNode = {
    nodeId: generateNextNodeId(existingWithPrimary),
    parentId: mirrorParentId,
    organId: primary.organId,
    localX: primary.localX,
    localY: Math.round(-primary.localY * 10) / 10,
    mountAngleRad: wrapAngleRad(-primary.mountAngleRad),
    depth: mirrorDepth,
    mountSegment: primary.mountSegment,
  };

  const check = validateOrganPlacement(
    existingWithPrimary,
    mirrorNode,
    biomassBudget,
    undefined,
    coreBodyPlan
  );
  return check.valid ? mirrorNode : null;
}

/**
 * Computes the shifted subtree when dragging an existing node (moving children rigidly with parent).
 */
function buildMovedSubtree(
  allNodes: readonly OrganNode[],
  dragNodeId: string,
  snappedRoot: OrganNode,
  biomassBudget: number,
  coreBodyPlan: CoreBodyPlanId
): { shiftedDescendants: OrganNode[]; valid: boolean; reason?: string } {
  const originalRoot = allNodes.find((n) => n.nodeId === dragNodeId);
  if (!originalRoot) {
    return { shiftedDescendants: [], valid: false, reason: "Missing organ" };
  }
  const descIds = getDescendantNodeIds(allNodes, dragNodeId);
  if (descIds.size === 0) {
    return { shiftedDescendants: [], valid: true };
  }

  const dx = snappedRoot.localX - originalRoot.localX;
  const dy = snappedRoot.localY - originalRoot.localY;
  const depthDelta = snappedRoot.depth - originalRoot.depth;

  const descendants = allNodes
    .filter((n) => descIds.has(n.nodeId))
    .sort((a, b) => a.depth - b.depth);

  const shifted: OrganNode[] = [];
  const staticNodes = allNodes.filter(
    (n) => n.nodeId !== dragNodeId && !descIds.has(n.nodeId)
  );
  const runningNodes: OrganNode[] = [...staticNodes, snappedRoot];

  for (const child of descendants) {
    const newDepth = child.depth + depthDelta;
    const childMaxDepth = getMaxDepthForOrgan(child.organId, coreBodyPlan);
    if (newDepth > childMaxDepth) {
      return {
        shiftedDescendants: shifted,
        valid: false,
        reason: `Child exceeds max depth ${childMaxDepth}`,
      };
    }
    const movedChild: OrganNode = {
      ...child,
      localX: Math.round((child.localX + dx) * 10) / 10,
      localY: Math.round((child.localY + dy) * 10) / 10,
      depth: newDepth as OrganDepth,
      mountSegment: snappedRoot.mountSegment,
    };
    const res = validateOrganPlacement(
      runningNodes,
      movedChild,
      biomassBudget,
      undefined,
      coreBodyPlan
    );
    if (!res.valid) {
      return {
        shiftedDescendants: shifted,
        valid: false,
        reason: `Branch: ${res.reason ?? "Invalid"}`,
      };
    }
    shifted.push(movedChild);
    runningNodes.push(movedChild);
  }

  return { shiftedDescendants: shifted, valid: true };
}

/**
 * Clean vector glyph for each organ inside the SVG Blueprint Editor.
 */
function renderOrganGlyphSvg(organId: OrganId, r: number, accent: string): React.ReactNode {
  switch (organId) {
    case "CALCIFIED_SPINE":
      return (
        <g>
          <polygon
            points={`${-r * 0.45},${-r * 0.96} ${r * 0.28},${-r * 0.62} ${r * 0.88},${-r * 0.36} ${r * 0.88},${r * 0.36} ${r * 0.28},${r * 0.62} ${-r * 0.45},${r * 0.96} ${-r * 0.86},${r * 0.44} ${-r * 0.86},${-r * 0.44}`}
            fill="#475569"
            stroke="#cbd5e1"
            strokeWidth={1.3}
          />
          <ellipse cx={0} cy={0} rx={r * 0.72} ry={r * 0.56} fill="#e2e8f0" stroke="#94a3b8" strokeWidth={1} />
          <circle cx={0} cy={0} r={r * 0.32} fill="#38bdf8" />
          <circle cx={0} cy={0} r={r * 0.14} fill="#f0f9ff" />
        </g>
      );
    case "JET_FLAGELLA":
      return (
        <g>
          <path
            d={`M ${r * 0.65} ${-r * 0.38} Q ${r * 1.18} ${-r * 0.68} ${r * 1.56} ${-r * 0.28}`}
            fill="none"
            stroke={accent}
            strokeWidth={2}
            strokeLinecap="round"
          />
          <path
            d={`M ${r * 0.68} 0 Q ${r * 1.25} ${-r * 0.18} ${r * 1.68} 0`}
            fill="none"
            stroke="#bae6fd"
            strokeWidth={1.4}
            strokeLinecap="round"
          />
          <path
            d={`M ${r * 0.65} ${r * 0.38} Q ${r * 1.18} ${r * 0.68} ${r * 1.56} ${r * 0.28}`}
            fill="none"
            stroke={accent}
            strokeWidth={2}
            strokeLinecap="round"
          />
          <path
            d={`M ${-r * 0.62} ${-r * 0.52} Q ${0} ${-r * 0.78} ${r * 0.68} ${-r * 0.82} Q ${r * 0.84} 0 ${r * 0.68} ${r * 0.82} Q ${0} ${r * 0.78} ${-r * 0.62} ${r * 0.52} Z`}
            fill="#0c4a6e"
            stroke={accent}
            strokeWidth={1.7}
          />
          <path
            d={`M ${r * 0.15} ${-r * 0.48} Q ${r * 0.3} 0 ${r * 0.15} ${r * 0.48}`}
            fill="none"
            stroke="#bae6fd"
            strokeWidth={1.3}
            strokeOpacity={0.65}
          />
        </g>
      );
    case "BONE_SPIKE":
      return (
        <g>
          <circle cx={-r * 0.32} cy={0} r={r * 0.66} fill="#334155" stroke="#64748b" strokeWidth={1.2} />
          <polygon
            points={`${-r * 0.52},${-r * 0.66} ${r * 0.28},${-r * 0.55} ${r * 0.52},${-r * 0.4} ${r * 0.82},${-r * 0.45} ${r * 1.72},0 ${r * 0.82},${r * 0.45} ${r * 0.52},${r * 0.4} ${r * 0.28},${r * 0.55} ${-r * 0.52},${r * 0.66}`}
            fill="#f8fafc"
            stroke="#64748b"
            strokeWidth={1.3}
          />
          <line
            x1={-r * 0.22}
            y1={0}
            x2={r * 1.44}
            y2={0}
            stroke="#ffffff"
            strokeWidth={1.4}
            strokeLinecap="round"
          />
        </g>
      );
    case "BUMPER_SAC":
      return (
        <g>
          <circle
            cx={0}
            cy={0}
            r={r * 0.94}
            fill="#b45309"
            stroke="#fde68a"
            strokeWidth={2}
          />
          <circle cx={0} cy={0} r={r * 0.58} fill={accent} fillOpacity={0.55} stroke="#fef3c7" strokeWidth={1} />
          <ellipse cx={-r * 0.25} cy={-r * 0.34} rx={r * 0.34} ry={r * 0.15} transform="rotate(-24)" fill="#fffbeb" fillOpacity={0.75} />
        </g>
      );
    case "HARPOON_TENDRIL":
      return (
        <g>
          <circle
            cx={-r * 0.16}
            cy={0}
            r={r * 0.74}
            fill="#134e4a"
            stroke={accent}
            strokeWidth={1.8}
          />
          <circle cx={-r * 0.16} cy={0} r={r * 0.42} fill="none" stroke="#99f6e4" strokeOpacity={0.5} strokeWidth={1.2} />
          <polygon
            points={`${r * 0.08},${-r * 0.22} ${r * 0.86},${-r * 0.22} ${r * 0.68},${-r * 0.56} ${r * 1.56},0 ${r * 0.68},${r * 0.56} ${r * 0.86},${r * 0.22} ${r * 0.08},${r * 0.22}`}
            fill="#5eead4"
            stroke="#ccfbf1"
            strokeWidth={0.9}
          />
        </g>
      );
    case "RECOIL_SPITTER":
      return (
        <g>
          <rect
            x={-r * 0.68}
            y={-r * 0.65}
            width={r * 1.52}
            height={r * 1.3}
            rx={r * 0.45}
            fill="#365314"
            stroke={accent}
            strokeWidth={1.8}
          />
          <line x1={-r * 0.2} y1={-r * 0.52} x2={-r * 0.2} y2={r * 0.52} stroke="#bef264" strokeOpacity={0.45} strokeWidth={1.2} />
          <line x1={r * 0.2} y1={-r * 0.52} x2={r * 0.2} y2={r * 0.52} stroke="#bef264" strokeOpacity={0.45} strokeWidth={1.2} />
          <circle cx={-r * 0.36} cy={-r * 0.12} r={r * 0.18} fill="#d9f99d" fillOpacity={0.75} />
          <circle cx={r * 0.72} cy={0} r={r * 0.38} fill="#d9f99d" />
          <circle cx={r * 0.78} cy={0} r={r * 0.16} fill="#ffffff" />
        </g>
      );
    case "GRINDER_MAW":
      return (
        <g>
          <circle cx={-r * 0.1} cy={0} r={r * 0.74} fill="#881337" stroke={accent} strokeWidth={1.8} />
          <circle cx={r * 0.16} cy={0} r={r * 0.34} fill="#fef08a" fillOpacity={0.65} />
          <path
            d={`M ${-r * 0.1} ${-r * 0.22} Q ${r * 0.62} ${-r * 0.78} ${r * 1.24} ${-r * 0.14} L ${r * 0.18} ${-r * 0.14} Z`}
            fill="#e11d48"
            stroke="#fda4af"
            strokeWidth={1.3}
          />
          <path
            d={`M ${-r * 0.1} ${r * 0.22} Q ${r * 0.62} ${r * 0.78} ${r * 1.24} ${r * 0.14} L ${r * 0.18} ${r * 0.14} Z`}
            fill="#e11d48"
            stroke="#fda4af"
            strokeWidth={1.3}
          />
          <polygon points={`${r * 0.32},${-r * 0.16} ${r * 0.44},${-r * 0.02} ${r * 0.56},${-r * 0.16}`} fill="#f8fafc" />
          <polygon points={`${r * 0.66},${-r * 0.16} ${r * 0.78},${-r * 0.02} ${r * 0.9},${-r * 0.16}`} fill="#f8fafc" />
          <polygon points={`${r * 0.32},${r * 0.16} ${r * 0.44},${r * 0.02} ${r * 0.56},${r * 0.16}`} fill="#f8fafc" />
          <polygon points={`${r * 0.66},${r * 0.16} ${r * 0.78},${r * 0.02} ${r * 0.9},${r * 0.16}`} fill="#f8fafc" />
        </g>
      );
    case "VOLATILE_BLISTER":
      return (
        <g>
          <circle cx={0} cy={0} r={r * 0.9} fill="#991b1b" stroke="#fca5a5" strokeWidth={1.9} />
          <circle cx={0} cy={0} r={r * 0.5} fill="#fb923c" fillOpacity={0.78} />
          <circle cx={0} cy={0} r={r * 0.24} fill="#fef9c3" />
          <path
            d={`M ${-r * 0.42} ${-r * 0.38} L ${r * 0.08} 0 L ${r * 0.58} ${-r * 0.26} M ${r * 0.08} 0 L ${r * 0.4} ${r * 0.48}`}
            fill="none"
            stroke="#fef08a"
            strokeWidth={1.2}
            strokeLinecap="round"
          />
        </g>
      );
    case "CHITIN_PLATE":
      return (
        <g>
          <path
            d={`M ${-r * 0.24} ${-r * 0.94} A ${r * 0.98} ${r * 0.98} 0 0 1 ${-r * 0.24} ${r * 0.94} L ${r * 0.28} ${r * 0.66} A ${r * 0.66} ${r * 0.66} 0 0 0 ${r * 0.28} ${-r * 0.66} Z`}
            fill="#475569"
            stroke="#cbd5e1"
            strokeWidth={1.9}
          />
          <path
            d={`M ${-r * 0.08} ${-r * 0.72} A ${r * 0.78} ${r * 0.78} 0 0 1 ${-r * 0.08} ${r * 0.72}`}
            fill="none"
            stroke="#e2e8f0"
            strokeOpacity={0.65}
            strokeWidth={1.3}
          />
          <circle cx={r * 0.56} cy={0} r={1.6} fill="#f8fafc" />
          <circle cx={r * 0.34} cy={-r * 0.46} r={1.4} fill="#e2e8f0" />
          <circle cx={r * 0.34} cy={r * 0.46} r={1.4} fill="#e2e8f0" />
        </g>
      );
    case "BIO_ANCHOR":
      return (
        <g>
          <circle cx={-r * 0.14} cy={0} r={r * 0.74} fill="#0f766e" stroke="#5eead4" strokeWidth={1.8} />
          <circle cx={-r * 0.14} cy={0} r={r * 0.38} fill="none" stroke="#99f6e4" strokeOpacity={0.55} strokeWidth={1.2} />
          <path
            d={`M ${r * 0.16} 0 L ${r * 1.48} 0 M ${r * 1.24} 0 Q ${r * 1.05} ${-r * 0.65} ${r * 0.56} ${-r * 0.76} M ${r * 1.24} 0 Q ${r * 1.05} ${r * 0.65} ${r * 0.56} ${r * 0.76}`}
            fill="none"
            stroke="#99f6e4"
            strokeWidth={2.2}
            strokeLinecap="round"
          />
          <circle cx={r * 1.5} cy={0} r={2} fill="#f0fdfa" />
        </g>
      );
    case "VOLTAIC_NODE":
      return (
        <g>
          <path
            d={`M ${r * 0.15} ${-r * 0.54} Q ${r * 0.85} ${-r * 0.82} ${r * 1.18} ${-r * 0.32} M ${r * 0.15} ${r * 0.54} Q ${r * 0.85} ${r * 0.82} ${r * 1.18} ${r * 0.32}`}
            fill="none"
            stroke="#c7d2fe"
            strokeWidth={1.8}
            strokeLinecap="round"
          />
          <circle cx={0} cy={0} r={r * 0.84} fill="#3730a3" stroke={accent} strokeWidth={1.9} />
          <path
            d={`M ${r * 0.1} ${-r * 0.48} L ${-r * 0.2} 0 L ${r * 0.22} 0 L ${-r * 0.1} ${r * 0.48}`}
            fill="none"
            stroke="#e0e7ff"
            strokeWidth={1.7}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      );
    case "INK_VENT":
      return (
        <g>
          <polygon
            points={`${r * 0.15},${-r * 0.24} ${r * 1.15},${-r * 0.62} ${r * 1.15},${-r * 0.12}`}
            fill="#3b0764"
            stroke="#d8b4fe"
            strokeWidth={1.2}
          />
          <polygon
            points={`${r * 0.15},${r * 0.24} ${r * 1.15},${r * 0.62} ${r * 1.15},${r * 0.12}`}
            fill="#3b0764"
            stroke="#d8b4fe"
            strokeWidth={1.2}
          />
          <ellipse cx={-r * 0.08} cy={0} rx={r * 0.84} ry={r * 0.74} fill="#581c87" stroke={accent} strokeWidth={1.8} />
          <circle cx={-r * 0.24} cy={-r * 0.22} r={r * 0.18} fill="#e9d5ff" fillOpacity={0.75} />
          <circle cx={r * 0.2} cy={r * 0.22} r={r * 0.13} fill="#e9d5ff" fillOpacity={0.6} />
        </g>
      );
  }
}

function buildTaperedCollarSvgPath(
  px: number,
  py: number,
  parentR: number,
  cx: number,
  cy: number,
  childR: number
): string | null {
  const dx = cx - px;
  const dy = cy - py;
  const dist = Math.hypot(dx, dy);
  if (dist < 4) return null;
  const ux = dx / dist;
  const uy = dy / dist;
  const nx = -uy;
  const ny = ux;
  const sDist = Math.max(2, parentR * 0.58);
  const eDist = Math.max(sDist + 2, dist - childR * 0.36);
  const sx = px + ux * sDist;
  const sy = py + uy * sDist;
  const ex = px + ux * eDist;
  const ey = py + uy * eDist;
  const mx = (sx + ex) * 0.5;
  const my = (sy + ey) * 0.5;
  const baseW = Math.min(parentR * 0.5, Math.max(5, childR * 0.68));
  const childW = Math.max(4.2, childR * 0.54);
  const waistW = Math.max(2.8, (baseW + childW) * 0.34);
  return `M ${(sx + nx * baseW).toFixed(1)} ${(sy + ny * baseW).toFixed(1)} Q ${(mx + nx * waistW).toFixed(1)} ${(my + ny * waistW).toFixed(1)} ${(ex + nx * childW).toFixed(1)} ${(ey + ny * childW).toFixed(1)} L ${(ex - nx * childW).toFixed(1)} ${(ey - ny * childW).toFixed(1)} Q ${(mx - nx * waistW).toFixed(1)} ${(my - ny * waistW).toFixed(1)} ${(sx - nx * baseW).toFixed(1)} ${(sy - ny * baseW).toFixed(1)} Z`;
}

function sizeClassShort(sizeClass: "SMALL" | "MEDIUM" | "LARGE"): string {
  return sizeClass === "LARGE" ? "L" : sizeClass === "MEDIUM" ? "M" : "S";
}

export const CreatureLab: React.FC<CreatureLabProps> = ({
  mode,
  controlScheme,
  muted,
  roundIndex,
  hearts,
  bonusBiomass,
  freeRerolls,
  coreChosenForRun,
  nemesisHint,
  onDismissNemesisHint,
  biomassBudget,
  blueprint,
  ownedBench,
  draftBatch,
  opponentIndex,
  onChangeOpponentIndex,
  onChangeMode,
  onSelectCorePlan,
  onUpdateBlueprint,
  onUpdateBench,
  onClaimDraft,
  onRerollDraft,
  onDigestBenchOrgan,
  onOpenSettings,
  onBackToTitle,
  onEnterArena,
  multiplayerContext,
}) => {
  const corePlanId: CoreBodyPlanId = blueprint.coreBodyPlan ?? "DRIFTER";
  const coreSpec = CORE_BODY_PLANS[corePlanId];
  const svgRef = useRef<SVGSVGElement | null>(null);
  const testCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rivalCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    () => blueprint.organs[0]?.nodeId ?? null
  );
  const [mirrorX, setMirrorX] = useState(true);
  const [dragPreview, setDragPreview] = useState<DragPreview | null>(null);
  const [testDriveResetNonce, setTestDriveResetNonce] = useState(0);
  const [leftTab, setLeftTab] = useState<"ORGANS" | "MUTATIONS" | "SYNERGIES">("ORGANS");
  const [peekingBuild, setPeekingBuild] = useState(false);

  useEffect(() => {
    setPeekingBuild(false);
  }, [draftBatch]);

  // Refs for smooth pointer dragging without re-binding listeners
  const dragSourceRef = useRef<DragSource | null>(null);
  const dragMovedRef = useRef(false);
  const dragStartClientRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragPreviewRef = useRef<DragPreview | null>(null);
  dragPreviewRef.current = dragPreview;

  // Test-Drive Mouse Aim ref
  const testAimWorldRef = useRef<{ x: number; y: number } | null>(null);

  // Ensure selectedNodeId stays valid when blueprint changes
  useEffect(() => {
    if (
      selectedNodeId &&
      !blueprint.organs.some((o) => o.nodeId === selectedNodeId)
    ) {
      setSelectedNodeId(blueprint.organs[0]?.nodeId ?? null);
    }
  }, [blueprint.organs, selectedNodeId]);

  const selectedNode = useMemo(
    () => blueprint.organs.find((o) => o.nodeId === selectedNodeId) ?? null,
    [blueprint.organs, selectedNodeId]
  );

  // Live physics & synergy stats via the real simulation preview calculator!
  const physicsStats = useMemo(() => {
    const preview = computeBlueprintPhysicsPreview(blueprint);
    const hasSpinJet = blueprint.organs.some((n) => isSpinJetNode(n));
    return {
      mass: preview.totalMass,
      inertia: preview.momentOfInertia,
      boundingRadius: preview.boundingRadius,
      turnAccelDeg: Math.round(preview.turnAgilityDegPerSecSq),
      biomassUsed: preview.totalBiomass,
      hasSpinJet,
    };
  }, [blueprint]);

  const [hoveredOrganId, setHoveredOrganId] = useState<OrganId | null>(null);

  const activeSynergies = useMemo(
    () => computeActiveSynergies(blueprint.organs, corePlanId),
    [blueprint.organs, corePlanId]
  );

  const previewSynergies = useMemo(() => {
    if (!dragPreview) return [];
    const ignore = new Set<string>();
    if (dragPreview.source.kind === "NODE") {
      ignore.add(dragPreview.source.nodeId);
      for (const id of getDescendantNodeIds(
        blueprint.organs,
        dragPreview.source.nodeId
      )) {
        ignore.add(id);
      }
    }
    return previewSynergiesForCandidate(
      blueprint.organs,
      dragPreview.node,
      ignore,
      corePlanId
    );
  }, [dragPreview, blueprint.organs, corePlanId]);

  // Synergy discovery: when hovering a palette/bench organ or dragging, softly highlight compatible mounted organs
  const compatibleDiscovery = useMemo(() => {
    const candidateOrganId: OrganId | null = dragPreview
      ? dragPreview.node.organId
      : hoveredOrganId;
    const partnerNodes = new Map<string, SynergySpec>();
    const conduitNodeIds = new Set<string>();
    const summaries: Array<{ partnerOrganId: OrganId; synergy: SynergySpec }> = [];

    if (!candidateOrganId) {
      return { candidateOrganId: null, partnerNodes, conduitNodeIds, summaries };
    }

    const ignoredIds = new Set<string>();
    if (dragPreview?.source.kind === "NODE") {
      ignoredIds.add(dragPreview.source.nodeId);
      for (const dId of getDescendantNodeIds(blueprint.organs, dragPreview.source.nodeId)) {
        ignoredIds.add(dId);
      }
    }

    const possible = getPossibleSynergiesForOrgan(candidateOrganId);
    const seenSyn = new Set<string>();

    if (candidateOrganId === "CALCIFIED_SPINE") {
      // Highlight mounted organs that could bridge to another mounted organ via a spine
      for (let i = 0; i < blueprint.organs.length; i++) {
        const a = blueprint.organs[i];
        if (ignoredIds.has(a.nodeId)) continue;
        const aSyns = getPossibleSynergiesForOrgan(a.organId);
        for (const p of aSyns) {
          const match = blueprint.organs.find(
            (b) => !ignoredIds.has(b.nodeId) && b.nodeId !== a.nodeId && b.organId === p.partnerOrganId
          );
          if (match) {
            partnerNodes.set(a.nodeId, p.synergy);
            partnerNodes.set(match.nodeId, p.synergy);
            if (!seenSyn.has(p.synergy.id)) {
              seenSyn.add(p.synergy.id);
              summaries.push({ partnerOrganId: a.organId, synergy: p.synergy });
            }
          }
        }
      }
    } else {
      for (const entry of possible) {
        for (const mounted of blueprint.organs) {
          if (ignoredIds.has(mounted.nodeId)) continue;
          if (mounted.organId === entry.partnerOrganId) {
            partnerNodes.set(mounted.nodeId, entry.synergy);
            if (!seenSyn.has(entry.synergy.id)) {
              seenSyn.add(entry.synergy.id);
              summaries.push({ partnerOrganId: entry.partnerOrganId, synergy: entry.synergy });
            }
          }
        }
      }
      // Also subtly highlight any Calcified Spine connected to a compatible partner (1-hop bridge)
      for (const mounted of blueprint.organs) {
        if (ignoredIds.has(mounted.nodeId) || mounted.organId !== "CALCIFIED_SPINE") continue;
        const bridgesPartner = blueprint.organs.some(
          (other) =>
            partnerNodes.has(other.nodeId) &&
            (other.parentId === mounted.nodeId || mounted.parentId === other.nodeId)
        );
        if (bridgesPartner) conduitNodeIds.add(mounted.nodeId);
      }
    }

    return { candidateOrganId, partnerNodes, conduitNodeIds, summaries };
  }, [dragPreview, hoveredOrganId, blueprint.organs]);

  // "One Organ Away" potential combos based on organs currently mounted on the creature
  const potentialSynergies = useMemo(() => {
    const activeIds = new Set(activeSynergies.map((s) => s.id));
    const mountedOrganIds = new Set(blueprint.organs.map((o) => o.organId));
    const result: Array<{
      synergy: SynergySpec;
      haveOrganId: OrganId;
      needOrganId: OrganId;
      bothMounted: boolean;
    }> = [];

    for (const synId of ALL_SYNERGY_IDS) {
      if (activeIds.has(synId)) continue;
      const spec = SYNERGY_SPECS[synId];
      const hasA = mountedOrganIds.has(spec.organA);
      const hasB = mountedOrganIds.has(spec.organB);
      if (!hasA && !hasB) continue;
      result.push({
        synergy: spec,
        haveOrganId: hasA ? spec.organA : spec.organB,
        needOrganId: hasA ? spec.organB : spec.organA,
        bothMounted: hasA && hasB,
      });
    }
    return result.sort((a, b) => Number(b.bothMounted) - Number(a.bothMounted));
  }, [activeSynergies, blueprint.organs]);

  // Convert pointer client coords to SVG blueprint local space
  const clientToSvgLocal = useCallback(
    (clientX: number, clientY: number): { x: number; y: number } | null => {
      const svg = svgRef.current;
      if (!svg) return null;
      const ctm = svg.getScreenCTM();
      if (!ctm) return null;
      const pt = svg.createSVGPoint();
      pt.x = clientX;
      pt.y = clientY;
      const local = pt.matrixTransform(ctm.inverse());
      return { x: local.x, y: local.y };
    },
    []
  );

  // Compute drag preview at a given local coordinate
  const computeDragPreviewAt = useCallback(
    (source: DragSource, lx: number, ly: number): DragPreview => {
      if (source.kind === "PALETTE") {
        const snap = snapOrganToSurface({
          existingNodes: blueprint.organs,
          organId: source.organId,
          cursorLocalX: lx,
          cursorLocalY: ly,
          biomassBudget,
          coreBodyPlan: corePlanId,
        });

        let mirrorNode: OrganNode | null = null;
        if (mirrorX && snap.valid) {
          const canAffordSecondBenchCopy =
            mode !== "GAUNTLET" ||
            ownedBench.filter((id) => id === source.organId).length >= 2;
          if (canAffordSecondBenchCopy) {
            mirrorNode = buildMirroredCandidate(
              [...blueprint.organs, snap.node],
              snap.node,
              biomassBudget,
              corePlanId
            );
          }
        }

        return {
          source,
          node: snap.node,
          shiftedDescendants: [],
          mirrorNode,
          valid: snap.valid,
          reason: snap.reason,
        };
      }

      // Dragging an existing node (preserve its orientation offset & carry descendants!)
      const existing = blueprint.organs.find((n) => n.nodeId === source.nodeId);
      if (!existing) {
        const fallback = snapOrganToSurface({
          existingNodes: blueprint.organs,
          organId: "BONE_SPIKE",
          cursorLocalX: lx,
          cursorLocalY: ly,
          biomassBudget,
          coreBodyPlan: corePlanId,
        });
        return {
          source,
          node: fallback.node,
          shiftedDescendants: [],
          mirrorNode: null,
          valid: false,
          reason: "Node missing",
        };
      }

      const descIds = getDescendantNodeIds(blueprint.organs, existing.nodeId);
      const ignore = new Set<string>([existing.nodeId, ...descIds]);
      const oldParent =
        existing.parentId === "CORE"
          ? existing.mountSegment === "TAIL" && coreSpec.hasArticulatedTail
            ? { localX: -(coreSpec.tailOffset ?? 44), localY: 0 }
            : { localX: 0, localY: 0 }
          : blueprint.organs.find((n) => n.nodeId === existing.parentId) ?? {
              localX: 0,
              localY: 0,
            };
      const oldOutAngle = Math.atan2(
        existing.localY - oldParent.localY,
        existing.localX - oldParent.localX
      );
      const preservedOffset = wrapAngleRad(existing.mountAngleRad - oldOutAngle);

      const snap = snapOrganToSurface({
        existingNodes: blueprint.organs,
        organId: existing.organId,
        cursorLocalX: lx,
        cursorLocalY: ly,
        biomassBudget,
        nodeId: existing.nodeId,
        preservedAngleOffsetFromOutward: preservedOffset,
        ignoreNodeIds: ignore,
        coreBodyPlan: corePlanId,
      });

      if (!snap.valid) {
        return {
          source,
          node: snap.node,
          shiftedDescendants: [],
          mirrorNode: null,
          valid: false,
          reason: snap.reason,
        };
      }

      const subtree = buildMovedSubtree(
        blueprint.organs,
        existing.nodeId,
        snap.node,
        biomassBudget,
        corePlanId
      );

      return {
        source,
        node: snap.node,
        shiftedDescendants: subtree.shiftedDescendants,
        mirrorNode: null,
        valid: subtree.valid,
        reason: subtree.reason,
      };
    },
    [blueprint.organs, biomassBudget, corePlanId, mirrorX, mode, ownedBench]
  );

  // Quick click-to-attach an organ from Palette or Bench
  const quickAttachOrgan = useCallback(
    (organId: OrganId, benchIndex?: number) => {
      const probeRadii = [coreSpec.radius + 22, coreSpec.radius + 54, coreSpec.radius + 88];
      const probeAngles = [
        0,
        55 * DEG,
        -55 * DEG,
        115 * DEG,
        -115 * DEG,
        180 * DEG,
        28 * DEG,
        -28 * DEG,
        85 * DEG,
        -85 * DEG,
        148 * DEG,
        -148 * DEG,
      ];
      let chosen: OrganNode | null = null;
      for (const r of probeRadii) {
        for (const a of probeAngles) {
          const snap = snapOrganToSurface({
            existingNodes: blueprint.organs,
            organId,
            cursorLocalX: Math.cos(a) * r,
            cursorLocalY: Math.sin(a) * r,
            biomassBudget,
            coreBodyPlan: corePlanId,
          });
          if (snap.valid) {
            chosen = snap.node;
            break;
          }
        }
        if (chosen) break;
      }
      if (!chosen) return;

      const nextOrgans = [...blueprint.organs, chosen];
      let nextBench = ownedBench.slice();
      if (mode === "GAUNTLET" && benchIndex !== undefined) {
        nextBench.splice(benchIndex, 1);
      }

      if (mirrorX) {
        const secondBenchIdx =
          mode === "GAUNTLET" ? nextBench.indexOf(organId) : 0;
        if (mode !== "GAUNTLET" || secondBenchIdx >= 0) {
          const twin = buildMirroredCandidate(
            nextOrgans,
            chosen,
            biomassBudget,
            corePlanId
          );
          if (twin) {
            nextOrgans.push(twin);
            if (mode === "GAUNTLET" && secondBenchIdx >= 0) {
              nextBench.splice(secondBenchIdx, 1);
            }
          }
        }
      }

      onUpdateBlueprint({ ...blueprint, organs: nextOrgans });
      if (mode === "GAUNTLET") {
        onUpdateBench(nextBench);
      }
      setSelectedNodeId(chosen.nodeId);
    },
    [
      blueprint,
      biomassBudget,
      corePlanId,
      coreSpec.radius,
      mirrorX,
      mode,
      ownedBench,
      onUpdateBlueprint,
      onUpdateBench,
    ]
  );

  // Commit a drag drop onto the blueprint canvas
  const commitDragDrop = useCallback(
    (preview: DragPreview) => {
      if (!preview.valid) return;
      if (preview.source.kind === "PALETTE") {
        const nextOrgans = [...blueprint.organs, preview.node];
        const nextBench = ownedBench.slice();
        if (
          mode === "GAUNTLET" &&
          preview.source.benchIndex !== undefined
        ) {
          nextBench.splice(preview.source.benchIndex, 1);
        }
        if (preview.mirrorNode) {
          nextOrgans.push(preview.mirrorNode);
          if (mode === "GAUNTLET") {
            const idx2 = nextBench.indexOf(preview.source.organId);
            if (idx2 >= 0) nextBench.splice(idx2, 1);
          }
        }
        onUpdateBlueprint({ ...blueprint, organs: nextOrgans });
        if (mode === "GAUNTLET") {
          onUpdateBench(nextBench);
        }
        setSelectedNodeId(preview.node.nodeId);
      } else {
        const draggedNodeId = preview.source.nodeId;
        const descIds = getDescendantNodeIds(blueprint.organs, draggedNodeId);
        const kept = blueprint.organs.filter(
          (n) => n.nodeId !== draggedNodeId && !descIds.has(n.nodeId)
        );
        onUpdateBlueprint({
          ...blueprint,
          organs: [...kept, preview.node, ...preview.shiftedDescendants],
        });
        setSelectedNodeId(preview.node.nodeId);
      }
    },
    [blueprint, mode, ownedBench, onUpdateBlueprint, onUpdateBench]
  );

  // Global pointer tracking while dragging
  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const source = dragSourceRef.current;
      if (!source) return;
      const distMoved = Math.hypot(
        e.clientX - dragStartClientRef.current.x,
        e.clientY - dragStartClientRef.current.y
      );
      if (distMoved > 5) {
        dragMovedRef.current = true;
      }
      if (!dragMovedRef.current) return;
      const local = clientToSvgLocal(e.clientX, e.clientY);
      if (!local) return;
      setDragPreview(computeDragPreviewAt(source, local.x, local.y));
    };

    const onPointerUp = (e: PointerEvent) => {
      const source = dragSourceRef.current;
      if (!source) return;
      const moved = dragMovedRef.current;
      const preview = dragPreviewRef.current;
      dragSourceRef.current = null;
      dragMovedRef.current = false;
      setDragPreview(null);

      if (!moved) {
        if (source.kind === "PALETTE") {
          quickAttachOrgan(source.organId, source.benchIndex);
        } else {
          setSelectedNodeId(source.nodeId);
        }
        return;
      }

      // Only commit drop if pointer ended inside the SVG canvas bounding box
      const svg = svgRef.current;
      if (svg && preview && preview.valid) {
        const rect = svg.getBoundingClientRect();
        const insideSvg =
          e.clientX >= rect.left - 24 &&
          e.clientX <= rect.right + 24 &&
          e.clientY >= rect.top - 24 &&
          e.clientY <= rect.bottom + 24;
        if (insideSvg) {
          commitDragDrop(preview);
        }
      }
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };
  }, [clientToSvgLocal, computeDragPreviewAt, commitDragDrop, quickAttachOrgan]);

  // Rotate selected organ (and symmetric twin if Mirror X is ON!)
  const rotateSelectedOrgan = useCallback(
    (deltaRad: number | "OUTWARD" | "FLIP") => {
      if (!selectedNode) return;
      const parent =
        selectedNode.parentId === "CORE"
          ? selectedNode.mountSegment === "TAIL" && coreSpec.hasArticulatedTail
            ? { localX: -(coreSpec.tailOffset ?? 44), localY: 0 }
            : { localX: 0, localY: 0 }
          : blueprint.organs.find((n) => n.nodeId === selectedNode.parentId) ?? {
              localX: 0,
              localY: 0,
            };
      const outAngle = Math.atan2(
        selectedNode.localY - parent.localY,
        selectedNode.localX - parent.localX
      );
      const nextAngle =
        deltaRad === "OUTWARD"
          ? wrapAngleRad(outAngle)
          : deltaRad === "FLIP"
          ? wrapAngleRad(selectedNode.mountAngleRad + Math.PI)
          : wrapAngleRad(selectedNode.mountAngleRad + deltaRad);

      const twin = mirrorX ? findSymmetricTwin(blueprint.organs, selectedNode) : null;

      onUpdateBlueprint({
        ...blueprint,
        organs: blueprint.organs.map((n) => {
          if (n.nodeId === selectedNode.nodeId) {
            return { ...n, mountAngleRad: nextAngle };
          }
          if (twin && n.nodeId === twin.nodeId) {
            return { ...n, mountAngleRad: wrapAngleRad(-nextAngle) };
          }
          return n;
        }),
      });
    },
    [selectedNode, blueprint, mirrorX, onUpdateBlueprint]
  );

  // Remove selected organ AND any attached children (returning all to bench in Gauntlet)
  const removeSelectedOrgan = useCallback(() => {
    if (!selectedNode) return;
    const descIds = getDescendantNodeIds(blueprint.organs, selectedNode.nodeId);
    const removeSet = new Set<string>([selectedNode.nodeId, ...descIds]);
    const remaining = blueprint.organs.filter((n) => !removeSet.has(n.nodeId));
    if (remaining.length === 0) return; // Always keep at least 1 organ

    const removedOrgans = blueprint.organs
      .filter((n) => removeSet.has(n.nodeId))
      .map((n) => n.organId);

    onUpdateBlueprint({ ...blueprint, organs: remaining });
    if (mode === "GAUNTLET") {
      onUpdateBench([...ownedBench, ...removedOrgans]);
    }
    setSelectedNodeId(remaining[0]?.nodeId ?? null);
  }, [selectedNode, blueprint, mode, ownedBench, onUpdateBlueprint, onUpdateBench]);

  // Keyboard shortcuts inside Lab: R / Shift+R to rotate selected organ, Delete/Backspace to remove
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.code === "KeyR" && selectedNode) {
        e.preventDefault();
        rotateSelectedOrgan(e.shiftKey ? -ROTATE_STEP_RAD : ROTATE_STEP_RAD);
      } else if (
        (e.code === "Delete" || e.code === "Backspace") &&
        selectedNode
      ) {
        e.preventDefault();
        removeSelectedOrgan();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedNode, rotateSelectedOrgan, removeSelectedOrgan]);

  const handleToggleMutation = (mutationId: MutationId) => {
    if (mode === "GAUNTLET") return;
    const cur = blueprint.mutations ?? [];
    if (cur.includes(mutationId)) {
      onUpdateBlueprint({
        ...blueprint,
        mutations: cur.filter((m) => m !== mutationId),
      });
    } else {
      const next = cur.length < 2 ? [...cur, mutationId] : [cur[1], mutationId];
      onUpdateBlueprint({ ...blueprint, mutations: next });
    }
  };

  // ============================================================================
  // Live Embedded Test-Drive Tank (with full Mouse-Aim + Body-Whip + LMB/RMB!)
  // ============================================================================
  const {
    inputRef,
    activeKeys,
    setMouseWorldAim,
    setMouseButtons,
    clearMouseButtons,
  } = useKeyboardInput(true, controlScheme, () => soundEngine.unlock());

  useEffect(() => {
    const onGlobalUp = (e: PointerEvent) => {
      if (e.button === 0) setMouseButtons(false, undefined);
      if (e.button === 2) setMouseButtons(undefined, false);
    };
    const onBlur = () => clearMouseButtons();
    window.addEventListener("pointerup", onGlobalUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("pointerup", onGlobalUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [setMouseButtons, clearMouseButtons]);

  const blueprintKey = useMemo(
    () =>
      `${testDriveResetNonce}|${corePlanId}|${blueprint.organs
        .map(
          (o) =>
            `${o.nodeId}:${o.parentId}:${o.organId}:${o.localX}:${o.localY}:${o.mountAngleRad.toFixed(2)}`
        )
        .join(",")}|${(blueprint.mutations ?? []).join(",")}`,
    [blueprint, corePlanId, testDriveResetNonce]
  );

  useEffect(() => {
    const canvas = testCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const sim = new ArenaSimulation(
      [
        {
          blueprint,
          isPlayer: true,
          x: -115,
          y: 0,
          angle: 0,
        },
        {
          blueprint: TEST_DUMMY_BLUEPRINT,
          isPlayer: false,
          x: 118,
          y: 0,
          angle: Math.PI,
        },
      ],
      {
        seed: 7001 + testDriveResetNonce,
        arenaRadius: SIM_CONFIG.testDriveArenaRadius,
        testDriveMode: true,
        enableArenaToys: false,
        enableBlooms: false,
      }
    );

    // Add 1 Reef Rock cover + 1 Spore Mine inside the Test-Drive Tank
    sim.addArenaToy("REEF_ROCK", 18, -108);
    sim.addArenaToy("SPORE_MINE", 18, 102);

    const particles = new ParticlePool();
    let rafId = 0;
    let lastTime = performance.now();
    const startTime = lastTime;
    let acc = 0;
    let snap = sim.getSnapshot();

    const loop = (now: number) => {
      const frameDt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      acc += frameDt;

      while (acc >= SIM_CONFIG.dt) {
        const inputs: Record<number, ControlInput> = {
          [sim.creatures[0].id]: inputRef.current,
          [sim.creatures[1].id]: EMPTY_INPUT,
        };
        snap = sim.step(inputs);
        particles.ingestSnapshot(snap);
        soundEngine.processSnapshot(snap);

        // Keep both test-drive creatures alive & reset dummy if it dies so players can practice endlessly
        const player = sim.creatures[0];
        const dummy = sim.creatures[1];
        if (!player.alive) {
          player.alive = true;
          player.hp = player.maxHp;
        } else if (player.hp < player.maxHp * 0.4) {
          player.hp = Math.min(player.maxHp, player.hp + 0.35);
        }
        if (!dummy.alive) {
          dummy.alive = true;
          dummy.hp = dummy.maxHp;
          for (const org of dummy.organs) {
            org.severed = false;
            org.hp = org.maxHp;
          }
        }
        acc -= SIM_CONFIG.dt;
      }

      particles.update(frameDt);

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const tw = Math.round(rect.width * dpr);
        const th = Math.round(rect.height * dpr);
        if (canvas.width !== tw || canvas.height !== th) {
          canvas.width = tw;
          canvas.height = th;
        }
        ctx.save();
        ctx.scale(dpr, dpr);
        renderArenaSnapshot(ctx, snap, particles, {
          width: rect.width,
          height: rect.height,
          timeSec: (now - startTime) / 1000,
          isTestDrive: true,
          camera: { x: 0, y: 0, zoom: 1 },
          showCallouts: true,
          aimWorld: controlScheme === "MOUSE_AIM" ? testAimWorldRef.current : null,
        });
        ctx.restore();
      }
      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [blueprintKey, blueprint, inputRef, controlScheme, testDriveResetNonce]);

  const handleTestDrivePointerMove = (
    e: React.PointerEvent<HTMLCanvasElement>
  ) => {
    if (controlScheme !== "MOUSE_AIM") return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const pt = screenToWorld(
      e.clientX - rect.left,
      e.clientY - rect.top,
      rect.width,
      rect.height,
      SIM_CONFIG.testDriveArenaRadius,
      true,
      { x: 0, y: 0, zoom: 1 }
    );
    testAimWorldRef.current = pt;
    setMouseWorldAim(pt.x, pt.y);
  };

  const handleTestDrivePointerDown = (
    e: React.PointerEvent<HTMLCanvasElement>
  ) => {
    soundEngine.unlock();
    handleTestDrivePointerMove(e);
    if (e.button === 0) setMouseButtons(true, undefined);
    if (e.button === 2) setMouseButtons(undefined, true);
  };

  const handleTestDrivePointerUp = (
    e: React.PointerEvent<HTMLCanvasElement>
  ) => {
    if (e.button === 0) setMouseButtons(false, undefined);
    if (e.button === 2) setMouseButtons(undefined, false);
  };

  // ============================================================================
  // Upcoming Opponent Blueprint Preview Canvas
  // ============================================================================
  const activeRivalIdx =
    mode === "GAUNTLET"
      ? roundIndex % BOT_ARCHETYPES.length
      : opponentIndex % BOT_ARCHETYPES.length;
  const activeRival = useMemo(() => {
    if (mode === "LEVIATHAN_HUNT") {
      return {
        blueprint: createLeviathanBossBlueprint(),
        title: "3-Phase Apex Boss",
        tagline: "Fortress -> Ink Frenzy -> Voltaic Meltdown. You + 2 AI Hunter allies.",
      };
    }
    if (mode === "LIVE_GRAFT_PIT") {
      return {
        blueprint: createLarvaBlueprint("DART", "#f43f5e", "Scavenger Larva"),
        title: "4 Rival Larvae (5P Pit)",
        tagline: `Swim over severed or drifting organs to graft live up to ${SIM_CONFIG.liveGraftBiomassCap} Bio.`,
      };
    }
    return BOT_ARCHETYPES[activeRivalIdx];
  }, [mode, activeRivalIdx]);

  useEffect(() => {
    const canvas = rivalCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = 104;
    const h = 104;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.save();
    ctx.scale(dpr, dpr);
    renderBlueprintPreviewCanvas(ctx, activeRival.blueprint, w, h, 0);
    ctx.restore();
  }, [activeRival]);

  // Helper map to locate nodes by nodeId for SVG stalk & synergy arc drawing
  const nodeById = useMemo(() => {
    const map = new Map<string, OrganNode>();
    for (const n of blueprint.organs) map.set(n.nodeId, n);
    return map;
  }, [blueprint.organs]);

  const hiddenDragIds = useMemo(() => {
    if (!dragPreview || dragPreview.source.kind !== "NODE") {
      return new Set<string>();
    }
    const desc = getDescendantNodeIds(
      blueprint.organs,
      dragPreview.source.nodeId
    );
    return new Set<string>([dragPreview.source.nodeId, ...desc]);
  }, [dragPreview, blueprint.organs]);

  const biomassPct = Math.min(
    100,
    (physicsStats.biomassUsed / Math.max(1, biomassBudget)) * 100
  );

  const showCorePicker = mode === "GAUNTLET" && !coreChosenForRun;
  const showDraftModal =
    mode === "GAUNTLET" && coreChosenForRun && draftBatch !== null && !peekingBuild;

  return (
    <div className="relative h-screen w-screen flex flex-col overflow-hidden bg-[#040b12] text-slate-100">
      {/* Compact Game Top Bar (Evolution Chamber HUD) */}
      <header className="h-12 shrink-0 px-4 border-b border-slate-800/80 bg-[#07121c]/95 flex items-center justify-between gap-4 z-20">
        {/* Left: Title Exit / Lobby Back + Mode / Run Progress */}
        <div className="flex items-center gap-3 min-w-0">
          {multiplayerContext ? (
            <>
              <button
                onClick={multiplayerContext.onBackToLobby}
                title={
                  multiplayerContext.draft
                    ? multiplayerContext.draft.isHost
                      ? "End Draft Series & Return to Lobby"
                      : "Leave Room"
                    : "Return to Multiplayer Lobby"
                }
                className="h-8 px-2.5 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5 text-cyan-300" />
                {multiplayerContext.draft && !multiplayerContext.draft.isHost
                  ? "Leave"
                  : "Lobby"}
              </button>
              <div className="flex items-center gap-2 text-xs min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: multiplayerContext.playerColor }}
                />
                {multiplayerContext.draft ? (
                  <>
                    <span className="font-display font-bold text-slate-100 whitespace-nowrap">
                      Draft · Round {multiplayerContext.draft.series.roundIndex + 1}/
                      {multiplayerContext.draft.series.totalRounds}
                    </span>
                    <span className="hidden md:inline text-slate-600" aria-hidden="true">
                      ·
                    </span>
                    <span className="hidden md:inline text-cyan-200 font-medium whitespace-nowrap">
                      {coreSpec.name}
                    </span>
                    {bonusBiomass > 0 && (
                      <span className="hidden lg:inline text-[11px] font-mono text-emerald-300 whitespace-nowrap">
                        +{bonusBiomass}/{SIM_CONFIG.gauntletMaxBonusBiomass} Bio
                      </span>
                    )}
                  </>
                ) : (
                  <span className="font-display font-bold text-slate-100 truncate">
                    Room · {multiplayerContext.roomName}
                  </span>
                )}
              </div>
            </>
          ) : (
            <>
              <button
                onClick={onBackToTitle}
                title="Return to Title Menu"
                className="h-8 px-2.5 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Home className="w-3.5 h-3.5 text-cyan-300" />
                Menu
              </button>

              {mode === "GAUNTLET" ? (
                <div className="flex items-center gap-2.5 text-xs min-w-0">
                  <span className="font-display font-bold text-slate-100 whitespace-nowrap">
                    Gauntlet · Round {roundIndex + 1}/5
                  </span>
                  <span className="text-slate-600" aria-hidden="true">
                    ·
                  </span>
                  <span
                    className="flex items-center gap-1 shrink-0"
                    title="Gauntlet Hearts Remaining"
                  >
                    {Array.from({ length: SIM_CONFIG.gauntletMaxHearts }, (_, i) => (
                      <Heart
                        key={i}
                        className={`w-3.5 h-3.5 ${
                          i < hearts
                            ? "fill-rose-400 text-rose-400"
                            : "text-slate-700"
                        }`}
                      />
                    ))}
                  </span>
                  <span className="hidden md:inline text-slate-600" aria-hidden="true">
                    ·
                  </span>
                  <span className="hidden md:inline text-cyan-200 font-medium whitespace-nowrap">
                    {coreSpec.name}
                  </span>
                  {bonusBiomass > 0 && (
                    <span className="hidden lg:inline text-[11px] font-mono text-emerald-300 whitespace-nowrap">
                      +{bonusBiomass}/{SIM_CONFIG.gauntletMaxBonusBiomass} Bio
                    </span>
                  )}
                </div>
              ) : (
                <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#050d15] border border-slate-800">
                  {(
                    [
                      { id: "GAUNTLET", label: "Gauntlet" },
                      { id: "LIVE_GRAFT_PIT", label: "Live-Graft" },
                      { id: "LEVIATHAN_HUNT", label: "Boss Raid" },
                      { id: "CHAOS_PIT", label: "Chaos Pit" },
                      { id: "SANDBOX", label: "Sandbox" },
                    ] as const
                  ).map((item) => {
                    const active = mode === item.id;
                    return (
                      <button
                        key={item.id}
                        onClick={() => onChangeMode(item.id)}
                        className={`px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          active
                            ? item.id === "LEVIATHAN_HUNT"
                              ? "bg-rose-950/90 text-rose-200"
                              : item.id === "LIVE_GRAFT_PIT"
                              ? "bg-emerald-950/90 text-emerald-200"
                              : "bg-slate-800 text-cyan-200"
                            : "text-slate-400 hover:text-slate-100"
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>

        {/* Center: Biomass Gauge + Core Hull Switcher (Sandbox/FFA) */}
        <div className="flex items-center gap-4 shrink-0">
          <div className="w-40">
            <div className="flex items-baseline justify-between text-[11px] font-mono tabular-nums">
              <span className="text-slate-400">Biomass</span>
              <span
                className={
                  physicsStats.biomassUsed >= biomassBudget
                    ? "text-amber-300 font-bold"
                    : "text-cyan-300 font-bold"
                }
              >
                {physicsStats.biomassUsed}/{biomassBudget}
              </span>
            </div>
            <div className="mt-1 h-1.5 rounded-full bg-slate-900 overflow-hidden">
              <div
                className="h-full transition-[width] duration-150"
                style={{
                  width: `${biomassPct}%`,
                  backgroundColor:
                    physicsStats.biomassUsed >= biomassBudget
                      ? "#f59e0b"
                      : "#22d3ee",
                }}
              />
            </div>
          </div>

          {mode !== "GAUNTLET" && (
            <div
              className="hidden sm:flex items-center gap-1 p-0.5 rounded-lg bg-[#050d15] border border-slate-800"
              title="Switch Core Hull"
            >
              {ALL_CORE_BODY_PLAN_IDS.map((pid) => {
                const active = pid === corePlanId;
                return (
                  <button
                    key={pid}
                    onClick={() => onSelectCorePlan(pid)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      active
                        ? "bg-cyan-500/20 text-cyan-200"
                        : "text-slate-400 hover:text-slate-100"
                    }`}
                  >
                    {CORE_BODY_PLANS[pid].name}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Mirror X + Counter-Draft + Audio/Controls */}
        <div className="flex items-center gap-2 shrink-0">
          {mode === "GAUNTLET" && freeRerolls > 0 && !draftBatch && (
            <button
              onClick={onRerollDraft}
              className="h-8 px-2.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/55 text-amber-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Dices className="w-3.5 h-3.5" />
              Counter-Draft ({freeRerolls})
            </button>
          )}

          <button
            onClick={() => setMirrorX((m) => !m)}
            title="Mirror newly placed organs & rotations across centerline"
            className={`h-8 px-2.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              mirrorX
                ? "bg-cyan-500/18 border-cyan-400/55 text-cyan-200"
                : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200"
            }`}
          >
            <FlipHorizontal2 className="w-3.5 h-3.5" />
            Mirror {mirrorX ? "On" : "Off"}
          </button>

          <button
            onClick={onOpenSettings}
            title="Audio & Controls"
            aria-label="Audio and Controls"
            className="h-8 px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white flex items-center gap-1.5 text-xs transition-colors cursor-pointer"
          >
            {muted ? (
              <VolumeX className="w-3.5 h-3.5 text-rose-400" />
            ) : (
              <Volume2 className="w-3.5 h-3.5 text-cyan-300" />
            )}
            <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
          </button>
        </div>
      </header>

      {/* Main 3-Zone Evolution Chamber Workspace */}
      <div className="flex-1 min-h-0 grid grid-cols-[276px_1fr_320px] overflow-hidden">
        {/* LEFT TRAY: Tabbed Organs / Mutations / Synergies */}
        <aside className="min-h-0 border-r border-slate-800/80 bg-[#07121c] flex flex-col overflow-hidden">
          {/* Segmented Tab Switcher */}
          <div className="p-2.5 border-b border-slate-800/80">
            <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#050d15] border border-slate-800/80">
              <button
                onClick={() => setLeftTab("ORGANS")}
                className={`py-1.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  leftTab === "ORGANS"
                    ? "bg-slate-800 text-cyan-200"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {mode === "GAUNTLET"
                  ? `Bench (${ownedBench.length})`
                  : "Organs"}
              </button>
              <button
                onClick={() => setLeftTab("MUTATIONS")}
                className={`py-1.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  leftTab === "MUTATIONS"
                    ? "bg-slate-800 text-violet-200"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                Core ({(blueprint.mutations ?? []).length}/2)
              </button>
              <button
                onClick={() => setLeftTab("SYNERGIES")}
                className={`py-1.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  leftTab === "SYNERGIES"
                    ? "bg-slate-800 text-amber-200"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                Combos ({activeSynergies.length})
              </button>
            </div>
          </div>

          {/* Tab Body */}
          <div className="flex-1 min-h-0 overflow-y-auto p-3 flex flex-col gap-2">
            {leftTab === "ORGANS" && (
              <>
                <div className="text-[11px] text-slate-400 px-0.5 pb-1">
                  {mode === "GAUNTLET"
                    ? "Drag onto creature, or Digest unmounted parts for +1 Bio / Reroll."
                    : corePlanId === "DART"
                    ? "Drag or click · L: D1 · M: D1–2 · S: D1–4 (Dart)"
                    : corePlanId === "LEVIATHAN"
                    ? "Drag or click · L: D1 · M: D1–3 (Leviathan) · S: D1–3"
                    : "Drag or click to mount · L: Depth 1 · M: D1–2 · S: D1–3"}
                </div>

                {mode === "GAUNTLET" ? (
                  ownedBench.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-800 bg-slate-900/35 p-4 text-center text-xs text-slate-400 leading-relaxed">
                      {draftBatch
                        ? "Open your Evolution Draft to claim a new organ or mutation."
                        : "Bench is empty. Detach any limb to Digest it for +1 Bio or a Reroll, or win the next hunt to draft more."}
                    </div>
                  ) : (
                    ownedBench.map((organId, benchIndex) => {
                      const spec = ORGAN_SPECS[organId];
                      const canAfford =
                        physicsStats.biomassUsed + spec.biomassCost <= biomassBudget;
                      const canDigestBio =
                        bonusBiomass < SIM_CONFIG.gauntletMaxBonusBiomass;
                      return (
                        <div
                          key={`bench-${benchIndex}-${organId}`}
                          onMouseEnter={() => setHoveredOrganId(organId)}
                          onMouseLeave={() =>
                            setHoveredOrganId((cur) => (cur === organId ? null : cur))
                          }
                          onPointerDown={(e) => {
                            e.preventDefault();
                            setHoveredOrganId(null);
                            dragSourceRef.current = {
                              kind: "PALETTE",
                              organId,
                              benchIndex,
                            };
                            dragMovedRef.current = false;
                            dragStartClientRef.current = {
                              x: e.clientX,
                              y: e.clientY,
                            };
                          }}
                          className={`p-2.5 rounded-xl border transition-colors select-none cursor-grab active:cursor-grabbing ${
                            canAfford
                              ? "bg-[#0a1826] border-slate-800 hover:border-cyan-400/60"
                              : "bg-slate-900/45 border-slate-800/70"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <OrganIcon organId={organId} size={22} className="shrink-0" />
                              <span className="text-xs font-semibold text-slate-100 truncate">
                                {spec.name}
                              </span>
                            </div>
                            <span className="text-[11px] font-mono tabular-nums text-cyan-300 shrink-0">
                              {spec.biomassCost} Bio
                            </span>
                          </div>
                          <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400 font-mono tabular-nums">
                            <span className="font-sans truncate">{spec.role}</span>
                            <span className="shrink-0">
                              {sizeClassShort(spec.sizeClass)} · {spec.limbMaxHp} HP · D1
                              {spec.maxDepth > 1 ? `–${spec.maxDepth}` : ""}
                            </span>
                          </div>
                          <div
                            onPointerDown={(e) => e.stopPropagation()}
                            className="mt-2 pt-2 border-t border-slate-800/80 flex items-center gap-1.5"
                          >
                            <button
                              onClick={() => onDigestBenchOrgan(benchIndex, "BIOMASS")}
                              disabled={!canDigestBio}
                              className="flex-1 py-1.5 px-2 rounded-lg bg-emerald-950/60 hover:bg-emerald-900/70 disabled:opacity-35 border border-emerald-500/40 text-[10px] font-semibold text-emerald-200 flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                            >
                              <Flame className="w-3 h-3 shrink-0" />
                              {canDigestBio ? "Digest +1 Bio" : "Bio Max"}
                            </button>
                            <button
                              onClick={() => onDigestBenchOrgan(benchIndex, "REROLL")}
                              className="flex-1 py-1.5 px-2 rounded-lg bg-amber-950/60 hover:bg-amber-900/70 border border-amber-500/40 text-[10px] font-semibold text-amber-200 flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                            >
                              <Dices className="w-3 h-3 shrink-0" />
                              +1 Reroll
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )
                ) : (
                  ALL_ORGAN_IDS.map((organId) => {
                    const spec = ORGAN_SPECS[organId];
                    const canAfford =
                      physicsStats.biomassUsed + spec.biomassCost <= biomassBudget &&
                      blueprint.organs.length < SIM_CONFIG.maxOrgansPerCreature;
                    return (
                      <div
                        key={organId}
                        onMouseEnter={() => setHoveredOrganId(organId)}
                        onMouseLeave={() =>
                          setHoveredOrganId((cur) => (cur === organId ? null : cur))
                        }
                        onPointerDown={(e) => {
                          e.preventDefault();
                          setHoveredOrganId(null);
                          dragSourceRef.current = { kind: "PALETTE", organId };
                          dragMovedRef.current = false;
                          dragStartClientRef.current = {
                            x: e.clientX,
                            y: e.clientY,
                          };
                        }}
                        className={`p-2.5 rounded-xl border transition-colors select-none cursor-grab active:cursor-grabbing ${
                          canAfford
                            ? "bg-[#0a1826] border-slate-800 hover:border-cyan-400/60"
                            : "bg-slate-900/35 border-slate-800/60 opacity-50"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <OrganIcon organId={organId} size={22} className="shrink-0" />
                            <span className="text-xs font-semibold text-slate-100 truncate">
                              {spec.name}
                            </span>
                          </div>
                          <span className="text-[11px] font-mono tabular-nums text-cyan-300 shrink-0">
                            {spec.biomassCost} Bio
                          </span>
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400 font-mono tabular-nums">
                          <span className="font-sans truncate">{spec.role}</span>
                          <span className="shrink-0">
                            {sizeClassShort(spec.sizeClass)} · {spec.limbMaxHp} HP · D1
                            {getMaxDepthForOrgan(organId, corePlanId) > 1
                              ? `–${getMaxDepthForOrgan(organId, corePlanId)}`
                              : ""}
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </>
            )}

            {leftTab === "MUTATIONS" && (
              <>
                <div className="text-[11px] text-slate-400 px-0.5 pb-1">
                  {mode === "GAUNTLET"
                    ? "Equip up to 2 Core Mutations through Gauntlet drafts."
                    : "Toggle up to 2 rule-bending Core Mutations."}
                </div>
                {ALL_MUTATION_IDS.map((mId) => {
                  const spec = MUTATION_SPECS[mId];
                  const active = (blueprint.mutations ?? []).includes(mId);
                  return (
                    <button
                      key={mId}
                      onClick={() => handleToggleMutation(mId)}
                      disabled={mode === "GAUNTLET"}
                      className={`p-3 rounded-xl border text-left transition-colors ${
                        active
                          ? "bg-violet-950/50 border-violet-400/65 text-slate-100"
                          : "bg-[#0a1826]/70 border-slate-800/80 text-slate-400 hover:text-slate-200"
                      } ${mode === "GAUNTLET" ? "cursor-default" : "cursor-pointer"}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className="text-xs font-display font-bold"
                          style={{ color: active ? spec.color : undefined }}
                        >
                          {spec.name}
                        </span>
                        {active && (
                          <span className="text-[10px] font-mono text-amber-300">
                            ACTIVE
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-300/90 mt-1 leading-snug">
                        {spec.description}
                      </p>
                    </button>
                  );
                })}
              </>
            )}

            {leftTab === "SYNERGIES" && (
              <>
                <div className="text-[11px] text-slate-400 px-0.5 pb-1">
                  Link compatible organs directly, within 12px proximity, or across a Calcified Spine.
                </div>
                {activeSynergies.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-800 bg-slate-900/35 p-3.5 text-center text-xs text-slate-400 leading-relaxed">
                    No active combos yet. Hover or drag any organ to pulse compatible partners on your hull.
                  </div>
                ) : (
                  activeSynergies.map((syn, i) => {
                    const spec = SYNERGY_SPECS[syn.id];
                    return (
                      <div
                        key={`${syn.id}-${syn.nodeIdA}-${syn.nodeIdB}-${i}`}
                        className="p-3 rounded-xl bg-[#0a1826] border"
                        style={{ borderColor: `${spec.color}55` }}
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <div
                            className="text-xs font-display font-bold"
                            style={{ color: spec.color }}
                          >
                            {spec.name}
                          </div>
                          <span className="text-[10px] text-slate-400 shrink-0">
                            {ORGAN_SPECS[spec.organA].shortLabel} +{" "}
                            {ORGAN_SPECS[spec.organB].shortLabel}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-100 mt-1 leading-snug">
                          {spec.plainEffect}
                        </div>
                        <div className="text-[10px] text-slate-400 mt-1 leading-snug">
                          {spec.shortRule}
                        </div>
                      </div>
                    );
                  })
                )}

                {potentialSynergies.length > 0 && (
                  <div className="mt-2 pt-2.5 border-t border-slate-800/80 flex flex-col gap-1.5">
                    <div className="text-[11px] font-semibold text-slate-400 px-0.5">
                      Ready to Combine
                    </div>
                    {potentialSynergies.slice(0, 6).map((item) => (
                      <div
                        key={`pot-${item.synergy.id}`}
                        onMouseEnter={() => setHoveredOrganId(item.needOrganId)}
                        onMouseLeave={() =>
                          setHoveredOrganId((cur) =>
                            cur === item.needOrganId ? null : cur
                          )
                        }
                        className="p-2.5 rounded-xl bg-[#07131e]/85 border border-slate-800/85 hover:border-amber-400/50 transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className="text-xs font-display font-semibold truncate"
                            style={{ color: item.synergy.color }}
                          >
                            {item.synergy.name}
                          </span>
                          <span className="text-[10px] text-slate-400 whitespace-nowrap shrink-0">
                            {item.bothMounted
                              ? "Move closer"
                              : `Add ${ORGAN_SPECS[item.needOrganId].shortLabel}`}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-300/90 mt-0.5 leading-snug">
                          {item.synergy.plainEffect}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </aside>

        {/* CENTER CHAMBER: Full-Bleed Creature Blueprint + Floating Contextual Dock */}
        <main className="relative min-h-0 flex flex-col overflow-hidden bg-[#050d15]">
          {/* Subtle Ambient Radial Backdrop */}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                "radial-gradient(circle at 50% 48%, rgba(14, 52, 74, 0.36) 0%, rgba(5, 13, 21, 0) 68%)",
            }}
          />

          {/* Top-Left Quiet Physics & Core Trait Readout */}
          <div className="absolute top-3 left-4 z-10 flex flex-col gap-0.5 pointer-events-none">
            <div className="flex items-center gap-2.5 text-[11px] font-mono tabular-nums text-slate-400">
              <span>
                HP <strong className="text-slate-200">{coreSpec.maxHp}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Mass <strong className="text-slate-200">{physicsStats.mass.toFixed(1)}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Whip <strong className="text-cyan-300">{physicsStats.turnAccelDeg}°/s²</strong>
              </span>
            </div>
            <div className="text-[10px] text-slate-400 max-w-sm truncate">
              <span className="font-semibold" style={{ color: coreSpec.accentColor }}>
                {coreSpec.traitName}:
              </span>{" "}
              {coreSpec.traitShort}
            </div>
          </div>

          {/* Floating Resume Draft Prompt (When user clicked "Inspect Creature First") */}
          {mode === "GAUNTLET" && draftBatch && peekingBuild && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20">
              <button
                onClick={() => setPeekingBuild(false)}
                className="px-4 py-1.5 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-display font-bold text-xs flex items-center gap-1.5 shadow-[0_6px_24px_rgba(34,211,238,0.35)] cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Resume Evolution Draft
              </button>
            </div>
          )}

          {/* Floating Dismissible Nemesis Threat Hint */}
          {mode === "GAUNTLET" && nemesisHint && !showDraftModal && !showCorePicker && (
            <div className="absolute top-12 left-1/2 -translate-x-1/2 z-20 max-w-md px-3.5 py-2 rounded-xl bg-[#1c0c14]/92 border border-rose-500/45 flex items-center gap-2.5 text-xs shadow-lg">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <span className="text-rose-100">
                Top threat:{" "}
                <strong style={{ color: ORGAN_SPECS[nemesisHint.organId].accentColor }}>
                  {ORGAN_SPECS[nemesisHint.organId].name}
                </strong>{" "}
                ({nemesisHint.damage} dmg)
              </span>
              <button
                onClick={onDismissNemesisHint}
                aria-label="Dismiss hint"
                className="p-0.5 rounded hover:bg-rose-900/60 text-rose-300 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Spin-Jet Detection Indicator */}
          {physicsStats.hasSpinJet && (
            <div className="absolute top-3.5 right-4 z-10 text-[11px] font-mono font-semibold text-amber-300 flex items-center gap-1.5 pointer-events-none">
              <Zap className="w-3.5 h-3.5" />
              Spin-Jet Active
            </div>
          )}

          {/* Interactive Freeform Blueprint SVG */}
          <div className="relative flex-1 min-h-0 flex items-center justify-center overflow-hidden pb-16">
            <svg
              ref={svgRef}
              viewBox="-185 -148 370 296"
              preserveAspectRatio="xMidYMid meet"
              onWheel={(e) => {
                if (!selectedNode) return;
                e.preventDefault();
                rotateSelectedOrgan(e.deltaY > 0 ? ROTATE_STEP_RAD : -ROTATE_STEP_RAD);
              }}
              className="w-full h-full select-none touch-none"
            >
              <defs>
                <radialGradient id="labCoreGrad" cx="42%" cy="38%" r="65%">
                  <stop offset="0%" stopColor="#67e8f9" stopOpacity="0.95" />
                  <stop offset="65%" stopColor="#0891b2" stopOpacity="0.92" />
                  <stop offset="100%" stopColor="#0c4a6e" stopOpacity="0.98" />
                </radialGradient>
                <radialGradient id="labBgGlow" cx="50%" cy="50%" r="55%">
                  <stop offset="0%" stopColor="#0d2536" stopOpacity="0.55" />
                  <stop offset="100%" stopColor="#050d15" stopOpacity="0" />
                </radialGradient>
              </defs>

              <circle cx={0} cy={0} r={145} fill="url(#labBgGlow)" />

              {/* Concentric branch depth guides */}
              <circle
                cx={0}
                cy={0}
                r={52}
                fill="none"
                stroke="#1e3a4c"
                strokeWidth={0.9}
                strokeDasharray="3 5"
              />
              <circle
                cx={0}
                cy={0}
                r={88}
                fill="none"
                stroke="#172d3d"
                strokeWidth={0.85}
                strokeDasharray="3 6"
              />
              <circle
                cx={0}
                cy={0}
                r={124}
                fill="none"
                stroke="#122432"
                strokeWidth={0.8}
                strokeDasharray="2 7"
              />

              {/* Forward axis / Mirror X Symmetry centerline */}
              <line
                x1={-168}
                y1={0}
                x2={168}
                y2={0}
                stroke={mirrorX ? "#22d3ee" : "#1e293b"}
                strokeOpacity={mirrorX ? 0.3 : 0.45}
                strokeWidth={mirrorX ? 1.1 : 0.8}
                strokeDasharray={mirrorX ? "5 4" : "2 6"}
              />
              <g transform="translate(152, 0)" opacity={0.75}>
                <polygon points="10,0 2,-4.5 2,4.5" fill="#22d3ee" />
                <text
                  x={-2}
                  y={-8}
                  textAnchor="end"
                  fill="#67e8f9"
                  fontSize="8"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight={600}
                >
                  FRONT
                </text>
              </g>

              {/* Organic Tapered Root-Collar Seams */}
              {blueprint.organs.map((node) => {
                if (hiddenDragIds.has(node.nodeId)) return null;
                const parentNode =
                  node.parentId === "CORE" ? null : nodeById.get(node.parentId);
                if (node.parentId !== "CORE" && !parentNode) return null;
                const isTailRoot =
                  node.parentId === "CORE" &&
                  node.mountSegment === "TAIL" &&
                  Boolean(coreSpec.hasArticulatedTail);
                const px = parentNode
                  ? parentNode.localX
                  : isTailRoot
                  ? -(coreSpec.tailOffset ?? 44)
                  : 0;
                const py = parentNode ? parentNode.localY : 0;
                const pR = parentNode
                  ? ORGAN_SPECS[parentNode.organId].radius
                  : isTailRoot
                  ? coreSpec.tailRadius ?? 20
                  : coreSpec.radius;
                const cSpec = ORGAN_SPECS[node.organId];
                const collarPath = buildTaperedCollarSvgPath(
                  px,
                  py,
                  pR,
                  node.localX,
                  node.localY,
                  cSpec.radius
                );
                return (
                  <g key={`stalk-${node.nodeId}`}>
                    {collarPath && (
                      <path
                        d={collarPath}
                        fill="#0d2a3d"
                        stroke="#040c14"
                        strokeWidth={1}
                      />
                    )}
                    <line
                      x1={px}
                      y1={py}
                      x2={node.localX}
                      y2={node.localY}
                      stroke={cSpec.accentColor}
                      strokeOpacity={0.38}
                      strokeWidth={1.5}
                      strokeLinecap="round"
                    />
                  </g>
                );
              })}

              {/* Active Proximity, Graph, 1-Hop Spine Conduit & Drifter Core Conduit Synergy Arcs */}
              {activeSynergies.map((syn, idx) => {
                if (
                  hiddenDragIds.has(syn.nodeIdA) ||
                  hiddenDragIds.has(syn.nodeIdB)
                ) {
                  return null;
                }
                const a = nodeById.get(syn.nodeIdA);
                const b = nodeById.get(syn.nodeIdB);
                if (!a || !b) return null;
                const viaSpine = syn.viaSpineNodeId
                  ? nodeById.get(syn.viaSpineNodeId)
                  : null;
                const spec = SYNERGY_SPECS[syn.id];
                const pts = viaSpine
                  ? `${a.localX},${a.localY} ${viaSpine.localX},${viaSpine.localY} ${b.localX},${b.localY}`
                  : `${a.localX},${a.localY} ${b.localX},${b.localY}`;
                const mx = viaSpine
                  ? viaSpine.localX
                  : syn.viaCoreConduit
                  ? (a.localX + b.localX) * 0.25
                  : (a.localX + b.localX) * 0.5;
                const my = viaSpine
                  ? viaSpine.localY
                  : syn.viaCoreConduit
                  ? (a.localY + b.localY) * 0.25
                  : (a.localY + b.localY) * 0.5;
                return (
                  <g key={`syn-arc-${idx}`} pointerEvents="none">
                    {syn.viaCoreConduit ? (
                      <>
                        <path
                          d={`M ${a.localX} ${a.localY} Q 0 0 ${b.localX} ${b.localY}`}
                          fill="none"
                          stroke={spec.color}
                          strokeOpacity={0.28}
                          strokeWidth={5.5}
                          strokeLinecap="round"
                        />
                        <path
                          d={`M ${a.localX} ${a.localY} Q 0 0 ${b.localX} ${b.localY}`}
                          fill="none"
                          stroke={spec.color}
                          strokeWidth={1.7}
                          strokeDasharray="4 3"
                        />
                      </>
                    ) : (
                      <>
                        <polyline
                          points={pts}
                          fill="none"
                          stroke={spec.color}
                          strokeOpacity={0.28}
                          strokeWidth={5.5}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                        <polyline
                          points={pts}
                          fill="none"
                          stroke={spec.color}
                          strokeWidth={1.7}
                          strokeDasharray="4 3"
                          strokeLinejoin="round"
                        />
                      </>
                    )}
                    <circle
                      cx={mx}
                      cy={my}
                      r={3.5}
                      fill={spec.color}
                      stroke="#060e16"
                      strokeWidth={1}
                    />
                  </g>
                );
              })}

              {/* Core Organism Body */}
              <g pointerEvents="none">
                {/* SIPHONOPHORE Articulated Colonial Nerve Spine + Rear Nectophore Twin-Flanged Bell */}
                {coreSpec.hasArticulatedTail && coreSpec.tailRadius && (
                  <g>
                    {[0.25, 0.5, 0.75].map((frac, idx) => {
                      const bx = -(coreSpec.tailOffset ?? 44) * frac;
                      return (
                        <g key={`bract-${idx}`}>
                          <path
                            d={`M ${bx} -4.2 Q ${bx - 6} -15.5 ${bx - 10.5} -5 Z`}
                            fill="#c084fc"
                            fillOpacity={0.34}
                            stroke="#f5d0fe"
                            strokeOpacity={0.72}
                            strokeWidth={1.0}
                          />
                          <path
                            d={`M ${bx} 4.2 Q ${bx - 6} 15.5 ${bx - 10.5} 5 Z`}
                            fill="#c084fc"
                            fillOpacity={0.34}
                            stroke="#f5d0fe"
                            strokeOpacity={0.72}
                            strokeWidth={1.0}
                          />
                        </g>
                      );
                    })}
                    <path
                      d={`M 0 -7.8 Q ${-(coreSpec.tailOffset ?? 44) * 0.5} -4.2 ${-(coreSpec.tailOffset ?? 44)} -7.2 L ${-(coreSpec.tailOffset ?? 44)} 7.2 Q ${-(coreSpec.tailOffset ?? 44) * 0.5} 4.2 0 7.8 Z`}
                      fill="#3b0764"
                      stroke="#e879f9"
                      strokeOpacity={0.82}
                      strokeWidth={1.5}
                    />
                    <line
                      x1={0}
                      y1={0}
                      x2={-(coreSpec.tailOffset ?? 44)}
                      y2={0}
                      stroke="#f5d0fe"
                      strokeWidth={2.0}
                      strokeOpacity={0.9}
                    />
                    {[0.25, 0.5, 0.75].map((frac, idx) => (
                      <circle
                        key={`zooid-${idx}`}
                        cx={-(coreSpec.tailOffset ?? 44) * frac}
                        cy={0}
                        r={3.2}
                        fill="#fae8ff"
                        stroke="#a21caf"
                        strokeWidth={1.0}
                      />
                    ))}
                    {[-1, 0, 1].map((side) => {
                      const tx = -(coreSpec.tailOffset ?? 44);
                      const tr = coreSpec.tailRadius ?? 17;
                      const lm = side === 0 ? 2.4 : 2.0;
                      return (
                        <path
                          key={`streamer-${side}`}
                          d={`M ${tx - tr * 0.85} ${side * tr * 0.5} Q ${tx - tr * (lm * 0.68)} ${side * tr * 0.7} ${tx - tr * lm} ${side * tr * 0.34}`}
                          fill="none"
                          stroke={side === 0 ? "#fae8ff" : "#e879f9"}
                          strokeOpacity={0.62}
                          strokeWidth={side === 0 ? 2.0 : 1.5}
                          strokeLinecap="round"
                        />
                      );
                    })}
                    {(() => {
                      const tx = -(coreSpec.tailOffset ?? 44);
                      const tr = coreSpec.tailRadius ?? 17;
                      return (
                        <path
                          d={`M ${tx + tr * 1.15} 0 C ${tx + tr * 0.92} ${tr * 1.12} ${tx - tr * 0.45} ${tr * 1.24} ${tx - tr * 1.18} ${tr * 0.72} Q ${tx - tr * 0.74} 0 ${tx - tr * 1.18} ${-tr * 0.72} C ${tx - tr * 0.45} ${-tr * 1.24} ${tx + tr * 0.92} ${-tr * 1.12} ${tx + tr * 1.15} 0 Z`}
                          fill="#581c87"
                          stroke="#f0abfc"
                          strokeWidth={2}
                        />
                      );
                    })()}
                    <circle
                      cx={-(coreSpec.tailOffset ?? 44)}
                      cy={0}
                      r={(coreSpec.tailRadius ?? 17) * 0.36}
                      fill="#f0abfc"
                      fillOpacity={0.72}
                    />
                  </g>
                )}

                {corePlanId === "DART" && (
                  <g>
                    {[-1, 1].map((sign) => (
                      <g key={`dart-fin-${sign}`}>
                        <path
                          d={`M ${coreSpec.radius * 0.7} ${sign * coreSpec.radius * 0.2} Q ${coreSpec.radius * 0.08} ${sign * coreSpec.radius * 1.54} ${-coreSpec.radius * 1.1} ${sign * coreSpec.radius * 1.36} Q ${-coreSpec.radius * 0.56} ${sign * coreSpec.radius * 0.72} ${-coreSpec.radius * 0.74} ${sign * coreSpec.radius * 0.18} Z`}
                          fill="#38bdf8"
                          fillOpacity={0.34}
                          stroke="#bae6fd"
                          strokeOpacity={0.85}
                          strokeWidth={1.35}
                        />
                        <path
                          d={`M ${-coreSpec.radius * 0.68} ${sign * coreSpec.radius * 0.14} Q ${-coreSpec.radius * 1.22} ${sign * coreSpec.radius * 0.62} ${-coreSpec.radius * 1.48} ${sign * coreSpec.radius * 0.42} Q ${-coreSpec.radius * 1.04} ${sign * coreSpec.radius * 0.16} ${-coreSpec.radius * 0.92} 0 Z`}
                          fill="#38bdf8"
                          fillOpacity={0.42}
                          stroke="#7dd3fc"
                          strokeOpacity={0.75}
                          strokeWidth={1.1}
                        />
                      </g>
                    ))}
                  </g>
                )}

                {corePlanId === "DRIFTER" && (
                  <g>
                    {[-3, -2, -1, 0, 1, 2, 3].map((f) => {
                      const a = Math.PI + f * 0.24;
                      const x0 = Math.cos(a) * coreSpec.radius * 0.88;
                      const y0 = Math.sin(a) * coreSpec.radius * 0.88;
                      const len = coreSpec.radius * (0.5 + (3 - Math.abs(f)) * 0.1);
                      return (
                        <path
                          key={`frill-${f}`}
                          d={`M ${x0.toFixed(1)} ${y0.toFixed(1)} Q ${(x0 - len * 0.5).toFixed(1)} ${(y0 + (f % 2 === 0 ? 4 : -4)).toFixed(1)} ${(x0 - len).toFixed(1)} ${y0.toFixed(1)}`}
                          fill="none"
                          stroke={Math.abs(f) % 2 === 0 ? "#67e8f9" : "#22d3ee"}
                          strokeOpacity={0.44}
                          strokeWidth={2.6 - Math.abs(f) * 0.3}
                          strokeLinecap="round"
                        />
                      );
                    })}
                  </g>
                )}

                {corePlanId === "LEVIATHAN" && (
                  <g>
                    {[-1, 1].map((sign) => (
                      <g key={`lev-flange-${sign}`}>
                        <path
                          d={`M ${coreSpec.radius * 0.46} ${sign * coreSpec.radius * 0.76} L ${coreSpec.radius * 0.02} ${sign * coreSpec.radius * 1.14} L ${-coreSpec.radius * 0.56} ${sign * coreSpec.radius * 1.06} L ${-coreSpec.radius * 0.82} ${sign * coreSpec.radius * 0.68} L ${-coreSpec.radius * 0.36} ${sign * coreSpec.radius * 0.64} Z`}
                          fill="#1e293b"
                          stroke="#cbd5e1"
                          strokeOpacity={0.72}
                          strokeWidth={1.6}
                        />
                        <line
                          x1={-coreSpec.radius * 0.05}
                          y1={sign * coreSpec.radius * 0.92}
                          x2={-coreSpec.radius * 0.44}
                          y2={sign * coreSpec.radius * 0.9}
                          stroke="#fbbf24"
                          strokeOpacity={0.8}
                          strokeWidth={2}
                          strokeLinecap="round"
                        />
                      </g>
                    ))}
                  </g>
                )}

                {corePlanId === "NAUTILUS" && (
                  <g>
                    {[-2, -1, 0, 1, 2].map((t) => {
                      const sy = t * coreSpec.radius * 0.16;
                      const tipX = coreSpec.radius * (1.36 - Math.abs(t) * 0.08);
                      return (
                        <path
                          key={`naut-siphon-${t}`}
                          d={`M ${coreSpec.radius * 0.82} ${sy.toFixed(1)} Q ${(coreSpec.radius * 1.12).toFixed(1)} ${(sy * 1.25).toFixed(1)} ${tipX.toFixed(1)} ${(sy * 1.4).toFixed(1)}`}
                          fill="none"
                          stroke={t % 2 === 0 ? "#fef3c7" : "#fbbf24"}
                          strokeOpacity={0.78}
                          strokeWidth={t === 0 ? 2.4 : 1.8}
                          strokeLinecap="round"
                        />
                      );
                    })}
                  </g>
                )}

                {/* Sculpted Species-Specific Core Hull Silhouette */}
                {corePlanId === "DART" ? (
                  <path
                    d={`M ${coreSpec.radius * 1.36} 0 C ${coreSpec.radius * 0.88} ${coreSpec.radius * 0.52} ${coreSpec.radius * 0.18} ${coreSpec.radius * 0.88} ${-coreSpec.radius * 0.45} ${coreSpec.radius * 0.72} Q ${-coreSpec.radius * 0.98} ${coreSpec.radius * 0.48} ${-coreSpec.radius * 1.05} 0 Q ${-coreSpec.radius * 0.98} ${-coreSpec.radius * 0.48} ${-coreSpec.radius * 0.45} ${-coreSpec.radius * 0.72} C ${coreSpec.radius * 0.18} ${-coreSpec.radius * 0.88} ${coreSpec.radius * 0.88} ${-coreSpec.radius * 0.52} ${coreSpec.radius * 1.36} 0 Z`}
                    fill="url(#labCoreGrad)"
                    stroke="#7dd3fc"
                    strokeWidth={2.2}
                  />
                ) : corePlanId === "LEVIATHAN" ? (
                  <path
                    d={`M ${coreSpec.radius * 0.96} 0 C ${coreSpec.radius * 1.0} ${coreSpec.radius * 0.68} ${coreSpec.radius * 0.52} ${coreSpec.radius * 1.05} ${-coreSpec.radius * 0.12} ${coreSpec.radius * 1.02} L ${-coreSpec.radius * 0.78} ${coreSpec.radius * 0.82} L ${-coreSpec.radius * 1.04} ${coreSpec.radius * 0.42} L ${-coreSpec.radius * 0.94} 0 L ${-coreSpec.radius * 1.04} ${-coreSpec.radius * 0.42} L ${-coreSpec.radius * 0.78} ${-coreSpec.radius * 0.82} L ${-coreSpec.radius * 0.12} ${-coreSpec.radius * 1.02} C ${coreSpec.radius * 0.52} ${-coreSpec.radius * 1.05} ${coreSpec.radius * 1.0} ${-coreSpec.radius * 0.68} ${coreSpec.radius * 0.96} 0 Z`}
                    fill="#1e293b"
                    stroke="#cbd5e1"
                    strokeWidth={2.3}
                  />
                ) : corePlanId === "SIPHONOPHORE" ? (
                  <path
                    d={`M ${coreSpec.radius * 1.28} 0 C ${coreSpec.radius * 0.98} ${coreSpec.radius * 0.78} ${-coreSpec.radius * 0.18} ${coreSpec.radius * 0.96} ${-coreSpec.radius * 0.88} ${coreSpec.radius * 0.56} Q ${-coreSpec.radius * 1.08} 0 ${-coreSpec.radius * 0.88} ${-coreSpec.radius * 0.56} C ${-coreSpec.radius * 0.18} ${-coreSpec.radius * 0.96} ${coreSpec.radius * 0.98} ${-coreSpec.radius * 0.78} ${coreSpec.radius * 1.28} 0 Z`}
                    fill="#4c1d95"
                    stroke="#f0abfc"
                    strokeWidth={2.2}
                  />
                ) : (
                  <circle
                    cx={0}
                    cy={0}
                    r={coreSpec.radius}
                    fill={corePlanId === "NAUTILUS" ? "#78350f" : "url(#labCoreGrad)"}
                    stroke={corePlanId === "NAUTILUS" ? "#fde68a" : "#a5f3fc"}
                    strokeWidth={2.1}
                  />
                )}

                {/* NAUTILUS 150-degree Spiral-Coiled Pearl-Amber Rear Armor Shell (Mount-Locked Zone) */}
                {corePlanId === "NAUTILUS" && (() => {
                  const halfArc = (coreSpec.rearArmorArcRad || (150 * Math.PI) / 180) * 0.5;
                  const outerR = coreSpec.radius + 11;
                  const innerR = coreSpec.radius * 0.58;
                  const a1 = Math.PI - halfArc;
                  const a2 = Math.PI + halfArc;
                  const x1 = Math.cos(a1) * outerR;
                  const y1 = Math.sin(a1) * outerR;
                  const x2 = Math.cos(a2) * outerR;
                  const y2 = Math.sin(a2) * outerR;
                  const ix2 = Math.cos(a2) * innerR;
                  const iy2 = Math.sin(a2) * innerR;
                  const ix1 = Math.cos(a1) * innerR;
                  const iy1 = Math.sin(a1) * innerR;
                  const whorlX = -coreSpec.radius * 0.9;
                  return (
                    <g>
                      <path
                        d={`M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${outerR} ${outerR} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)} L ${ix2.toFixed(1)} ${iy2.toFixed(1)} A ${innerR} ${innerR} 0 0 0 ${ix1.toFixed(1)} ${iy1.toFixed(1)} Z`}
                        fill="#b45309"
                        fillOpacity={0.94}
                        stroke="#fef3c7"
                        strokeWidth={2.2}
                      />
                      {[-3, -2, -1, 0, 1, 2, 3].map((s) => {
                        const sa = Math.PI + s * (halfArc * 0.27);
                        const midA = sa + (s >= 0 ? 0.16 : -0.16);
                        const midR = (innerR + outerR) * 0.52;
                        return (
                          <g key={`rib-${s}`}>
                            <path
                              d={`M ${(Math.cos(sa) * innerR).toFixed(1)} ${(Math.sin(sa) * innerR).toFixed(1)} Q ${(Math.cos(midA) * midR).toFixed(1)} ${(Math.sin(midA) * midR).toFixed(1)} ${(Math.cos(sa) * outerR).toFixed(1)} ${(Math.sin(sa) * outerR).toFixed(1)}`}
                              fill="none"
                              stroke="#fef3c7"
                              strokeOpacity={0.75}
                              strokeWidth={1.35}
                            />
                            {Math.abs(s) <= 2 && (
                              <circle
                                cx={Math.cos(sa) * (outerR + 0.6)}
                                cy={Math.sin(sa) * (outerR + 0.6)}
                                r={2.8}
                                fill="#fef3c7"
                                stroke="#78350f"
                                strokeWidth={1.0}
                              />
                            )}
                          </g>
                        );
                      })}
                      {/* Spiral ammonite whorl boss */}
                      <circle
                        cx={whorlX}
                        cy={0}
                        r={8.4}
                        fill="#78350f"
                        stroke="#fde68a"
                        strokeWidth={1.5}
                      />
                      <path
                        d={`M ${whorlX} 0 a 2 2 0 1 1 2.2 2 a 4.2 4.2 0 1 1 -5 -3.6 a 6.4 6.4 0 1 1 7.2 5.2`}
                        fill="none"
                        stroke="#fffbeb"
                        strokeWidth={1.3}
                      />
                    </g>
                  );
                })()}

                <ellipse
                  cx={-coreSpec.radius * 0.2}
                  cy={-coreSpec.radius * 0.3}
                  rx={coreSpec.radius * 0.42}
                  ry={coreSpec.radius * 0.18}
                  transform="rotate(-22)"
                  fill="#ffffff"
                  fillOpacity={0.22}
                />

                {corePlanId === "DART" && (
                  <path
                    d={`M ${coreSpec.radius * 1.02} 0 L ${-coreSpec.radius * 0.8} 0 M ${coreSpec.radius * 0.64} 0 L ${coreSpec.radius * 0.14} ${-coreSpec.radius * 0.5} M ${coreSpec.radius * 0.64} 0 L ${coreSpec.radius * 0.14} ${coreSpec.radius * 0.5} M ${coreSpec.radius * 0.2} 0 L ${-coreSpec.radius * 0.3} ${-coreSpec.radius * 0.5} M ${coreSpec.radius * 0.2} 0 L ${-coreSpec.radius * 0.3} ${coreSpec.radius * 0.5}`}
                    stroke="#e0f2fe"
                    strokeOpacity={0.78}
                    strokeWidth={1.55}
                    strokeLinecap="round"
                  />
                )}

                {corePlanId === "DRIFTER" && (
                  <g>
                    {[0, 1, 2, 3, 4, 5].map((k) => {
                      const a = (k / 6) * Math.PI * 2 + 0.26;
                      const ex = Math.cos(a) * coreSpec.radius * 0.86;
                      const ey = Math.sin(a) * coreSpec.radius * 0.86;
                      return (
                        <g key={`syn-${k}`}>
                          <line
                            x1={-coreSpec.radius * 0.06}
                            y1={0}
                            x2={ex}
                            y2={ey}
                            stroke="#67e8f9"
                            strokeOpacity={0.55}
                            strokeWidth={1.5}
                          />
                          <circle cx={ex * 0.88} cy={ey * 0.88} r={2.2} fill="#cffafe" />
                        </g>
                      );
                    })}
                    <circle
                      cx={-coreSpec.radius * 0.06}
                      cy={0}
                      r={coreSpec.radius * 0.62}
                      fill="none"
                      stroke="#a5f3fc"
                      strokeOpacity={0.55}
                      strokeWidth={1.5}
                    />
                  </g>
                )}

                {corePlanId === "LEVIATHAN" && (
                  <g>
                    {[-0.52, -0.2, 0.12, 0.42].map((off, idx) => (
                      <g key={`lev-plate-${idx}`}>
                        <path
                          d={`M ${coreSpec.radius * off} ${-coreSpec.radius * 0.68} Q ${coreSpec.radius * (off + 0.34)} 0 ${coreSpec.radius * off} ${coreSpec.radius * 0.68}`}
                          fill="none"
                          stroke="#cbd5e1"
                          strokeOpacity={0.55}
                          strokeWidth={2.2}
                        />
                        <circle
                          cx={coreSpec.radius * (off + 0.24)}
                          cy={-coreSpec.radius * 0.36}
                          r={1.8}
                          fill="#fbbf24"
                          fillOpacity={0.75}
                        />
                        <circle
                          cx={coreSpec.radius * (off + 0.24)}
                          cy={coreSpec.radius * 0.36}
                          r={1.8}
                          fill="#fbbf24"
                          fillOpacity={0.75}
                        />
                      </g>
                    ))}
                    <line
                      x1={-coreSpec.radius * 0.8}
                      y1={0}
                      x2={coreSpec.radius * 0.6}
                      y2={0}
                      stroke="#fbbf24"
                      strokeOpacity={0.62}
                      strokeWidth={2.8}
                      strokeLinecap="round"
                    />
                  </g>
                )}

                {corePlanId === "SIPHONOPHORE" && (
                  <g>
                    {[-0.38, -0.02, 0.32].map((off, idx) => (
                      <path
                        key={`siph-rib-${idx}`}
                        d={`M ${coreSpec.radius * off} ${-coreSpec.radius * 0.58} Q ${coreSpec.radius * (off + 0.18)} 0 ${coreSpec.radius * off} ${coreSpec.radius * 0.58}`}
                        fill="none"
                        stroke="#fae8ff"
                        strokeOpacity={0.58}
                        strokeWidth={1.5}
                      />
                    ))}
                  </g>
                )}

                <circle
                  cx={corePlanId === "NAUTILUS" ? coreSpec.radius * 0.12 : -4}
                  cy={0}
                  r={coreSpec.radius * 0.3}
                  fill="#cffafe"
                  fillOpacity={0.38}
                />
                {[-1, 1].map((sign) => {
                  const ex =
                    coreSpec.radius *
                    (corePlanId === "DART"
                      ? 0.56
                      : corePlanId === "NAUTILUS"
                      ? 0.52
                      : corePlanId === "SIPHONOPHORE"
                      ? 0.48
                      : 0.42);
                  const ey =
                    sign *
                    coreSpec.radius *
                    (corePlanId === "LEVIATHAN"
                      ? 0.35
                      : corePlanId === "DART"
                      ? 0.24
                      : 0.29);
                  const er =
                    coreSpec.radius *
                    (corePlanId === "NAUTILUS" ? 0.18 : corePlanId === "DART" ? 0.19 : 0.16);
                  return (
                    <g key={`eye-${sign}`}>
                      <circle cx={ex} cy={ey} r={er} fill="#020617" />
                      <circle
                        cx={ex + 0.6}
                        cy={ey}
                        r={er * 0.74}
                        fill={
                          corePlanId === "LEVIATHAN"
                            ? "#fbbf24"
                            : corePlanId === "SIPHONOPHORE"
                            ? "#f0abfc"
                            : corePlanId === "NAUTILUS"
                            ? "#fef08a"
                            : "#bae6fd"
                        }
                      />
                      {corePlanId === "NAUTILUS" ? (
                        <ellipse cx={ex + 1.2} cy={ey} rx={er * 0.48} ry={er * 0.24} fill="#020617" />
                      ) : corePlanId === "DART" ? (
                        <ellipse cx={ex + 1.2} cy={ey} rx={er * 0.28} ry={er * 0.52} fill="#020617" />
                      ) : (
                        <circle cx={ex + 1.2} cy={ey} r={er * 0.42} fill="#020617" />
                      )}
                      <circle cx={ex + 0.4} cy={ey - er * 0.22} r={er * 0.22} fill="#ffffff" />
                    </g>
                  );
                })}
              </g>

              {/* Mounted OrganNodes */}
              {blueprint.organs.map((node) => {
                if (hiddenDragIds.has(node.nodeId)) return null;
                const spec = ORGAN_SPECS[node.organId];
                const isSelected = node.nodeId === selectedNodeId;
                const isSpinJet = isSpinJetNode(node);
                const angleDeg = node.mountAngleRad * RAD_TO_DEG;
                const matchedSynergy = compatibleDiscovery.partnerNodes.get(node.nodeId);
                const isBridgeConduit = compatibleDiscovery.conduitNodeIds.has(node.nodeId);
                const hasAnyDiscovery = compatibleDiscovery.partnerNodes.size > 0;
                const nodeDimmed =
                  hasAnyDiscovery && !matchedSynergy && !isBridgeConduit && !isSelected;

                const showThrustArrow = node.organId === "JET_FLAGELLA";
                const thrustAngle = node.mountAngleRad + Math.PI;
                const arrowLen = 22;

                return (
                  <g
                    key={node.nodeId}
                    transform={`translate(${node.localX}, ${node.localY})`}
                    opacity={nodeDimmed ? 0.72 : 1}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      e.preventDefault();
                      setSelectedNodeId(node.nodeId);
                      dragSourceRef.current = {
                        kind: "NODE",
                        nodeId: node.nodeId,
                      };
                      dragMovedRef.current = false;
                      dragStartClientRef.current = {
                        x: e.clientX,
                        y: e.clientY,
                      };
                    }}
                    className="cursor-grab active:cursor-grabbing"
                  >
                    {matchedSynergy && (
                      <g pointerEvents="none" className="animate-pulse">
                        <circle
                          cx={0}
                          cy={0}
                          r={spec.radius + 9}
                          fill={matchedSynergy.color}
                          fillOpacity={0.14}
                          stroke={matchedSynergy.color}
                          strokeOpacity={0.85}
                          strokeWidth={2}
                        />
                        <circle
                          cx={0}
                          cy={0}
                          r={spec.radius + 14}
                          fill="none"
                          stroke={matchedSynergy.color}
                          strokeOpacity={0.38}
                          strokeWidth={1.2}
                          strokeDasharray="3 4"
                        />
                      </g>
                    )}
                    {!matchedSynergy && isBridgeConduit && (
                      <circle
                        cx={0}
                        cy={0}
                        r={spec.radius + 7}
                        fill="none"
                        stroke="#fbbf24"
                        strokeOpacity={0.55}
                        strokeWidth={1.4}
                        strokeDasharray="3 3"
                        pointerEvents="none"
                        className="animate-pulse"
                      />
                    )}
                    {isSelected && (
                      <circle
                        cx={0}
                        cy={0}
                        r={spec.radius + 5}
                        fill="none"
                        stroke="#22d3ee"
                        strokeWidth={1.8}
                        strokeDasharray="4 3"
                      />
                    )}
                    <circle
                      cx={0}
                      cy={0}
                      r={spec.radius}
                      fill="#0b1722"
                      fillOpacity={0.65}
                      stroke={
                        matchedSynergy
                          ? matchedSynergy.color
                          : isSelected
                          ? "#67e8f9"
                          : spec.accentColor
                      }
                      strokeOpacity={matchedSynergy || isSelected ? 0.95 : 0.45}
                      strokeWidth={matchedSynergy || isSelected ? 1.8 : 1}
                    />
                    <g transform={`rotate(${angleDeg})`}>
                      {renderOrganGlyphSvg(node.organId, spec.radius, spec.accentColor)}
                    </g>
                    {showThrustArrow && (
                      <g pointerEvents="none" opacity={0.85}>
                        <line
                          x1={Math.cos(thrustAngle) * (spec.radius + 2)}
                          y1={Math.sin(thrustAngle) * (spec.radius + 2)}
                          x2={Math.cos(thrustAngle) * (spec.radius + arrowLen)}
                          y2={Math.sin(thrustAngle) * (spec.radius + arrowLen)}
                          stroke={isSpinJet ? "#fbbf24" : "#38bdf8"}
                          strokeWidth={1.8}
                          strokeLinecap="round"
                        />
                        <circle
                          cx={Math.cos(thrustAngle) * (spec.radius + arrowLen)}
                          cy={Math.sin(thrustAngle) * (spec.radius + arrowLen)}
                          r={2.4}
                          fill={isSpinJet ? "#fbbf24" : "#38bdf8"}
                        />
                      </g>
                    )}
                    {node.depth > 1 && (
                      <text
                        x={0}
                        y={spec.radius + 9}
                        textAnchor="middle"
                        fill="#94a3b8"
                        fontSize="7"
                        fontFamily="JetBrains Mono, monospace"
                        pointerEvents="none"
                      >
                        D{node.depth}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Drag-and-Drop Ghost Silhouette & Live Synergy Previews */}
              {dragPreview && (
                <g pointerEvents="none">
                  {(() => {
                    const p =
                      dragPreview.node.parentId === "CORE"
                        ? dragPreview.node.mountSegment === "TAIL" && coreSpec.hasArticulatedTail
                          ? { localX: -(coreSpec.tailOffset ?? 44), localY: 0 }
                          : { localX: 0, localY: 0 }
                        : nodeById.get(dragPreview.node.parentId);
                    if (!p) return null;
                    return (
                      <line
                        x1={p.localX}
                        y1={p.localY}
                        x2={dragPreview.node.localX}
                        y2={dragPreview.node.localY}
                        stroke={dragPreview.valid ? "#34d399" : "#fb7185"}
                        strokeWidth={4}
                        strokeOpacity={0.55}
                        strokeDasharray="3 3"
                      />
                    );
                  })()}

                  {dragPreview.valid &&
                    previewSynergies.map((item, idx) => {
                      const viaSpine = item.viaSpineNodeId
                        ? nodeById.get(item.viaSpineNodeId)
                        : null;
                      const pts = viaSpine
                        ? `${dragPreview.node.localX},${dragPreview.node.localY} ${viaSpine.localX},${viaSpine.localY} ${item.neighborNode.localX},${item.neighborNode.localY}`
                        : `${dragPreview.node.localX},${dragPreview.node.localY} ${item.neighborNode.localX},${item.neighborNode.localY}`;
                      return (
                        <g key={`preview-syn-${idx}`}>
                          <polyline
                            points={pts}
                            fill="none"
                            stroke="#facc15"
                            strokeWidth={2.4}
                            strokeDasharray="4 3"
                            strokeLinejoin="round"
                          />
                          <circle
                            cx={item.neighborNode.localX}
                            cy={item.neighborNode.localY}
                            r={ORGAN_SPECS[item.neighborNode.organId].radius + 4}
                            fill="none"
                            stroke="#facc15"
                            strokeWidth={1.6}
                          />
                        </g>
                      );
                    })}

                  {dragPreview.shiftedDescendants.map((child) => {
                    const cSpec = ORGAN_SPECS[child.organId];
                    return (
                      <g
                        key={`ghost-child-${child.nodeId}`}
                        transform={`translate(${child.localX}, ${child.localY})`}
                        opacity={0.7}
                      >
                        <circle
                          cx={0}
                          cy={0}
                          r={cSpec.radius + 2}
                          fill="none"
                          stroke={dragPreview.valid ? "#34d399" : "#fb7185"}
                          strokeWidth={1.4}
                          strokeDasharray="3 3"
                        />
                        <g transform={`rotate(${child.mountAngleRad * RAD_TO_DEG})`}>
                          {renderOrganGlyphSvg(
                            child.organId,
                            cSpec.radius,
                            cSpec.accentColor
                          )}
                        </g>
                      </g>
                    );
                  })}

                  {dragPreview.mirrorNode && (
                    <g
                      transform={`translate(${dragPreview.mirrorNode.localX}, ${dragPreview.mirrorNode.localY})`}
                      opacity={0.58}
                    >
                      <circle
                        cx={0}
                        cy={0}
                        r={ORGAN_SPECS[dragPreview.mirrorNode.organId].radius + 4}
                        fill="none"
                        stroke="#22d3ee"
                        strokeWidth={1.5}
                        strokeDasharray="3 3"
                      />
                      <g
                        transform={`rotate(${
                          dragPreview.mirrorNode.mountAngleRad * RAD_TO_DEG
                        })`}
                      >
                        {renderOrganGlyphSvg(
                          dragPreview.mirrorNode.organId,
                          ORGAN_SPECS[dragPreview.mirrorNode.organId].radius,
                          ORGAN_SPECS[dragPreview.mirrorNode.organId].accentColor
                        )}
                      </g>
                    </g>
                  )}

                  <g
                    transform={`translate(${dragPreview.node.localX}, ${dragPreview.node.localY})`}
                  >
                    <circle
                      cx={0}
                      cy={0}
                      r={ORGAN_SPECS[dragPreview.node.organId].radius + 5}
                      fill={
                        dragPreview.valid
                          ? "rgba(52, 211, 153, 0.14)"
                          : "rgba(251, 113, 133, 0.16)"
                      }
                      stroke={dragPreview.valid ? "#34d399" : "#fb7185"}
                      strokeWidth={2.2}
                    />
                    <g
                      opacity={0.85}
                      transform={`rotate(${
                        dragPreview.node.mountAngleRad * RAD_TO_DEG
                      })`}
                    >
                      {renderOrganGlyphSvg(
                        dragPreview.node.organId,
                        ORGAN_SPECS[dragPreview.node.organId].radius,
                        ORGAN_SPECS[dragPreview.node.organId].accentColor
                      )}
                    </g>
                  </g>
                </g>
              )}
            </svg>

            {/* Floating Live Drag & Hover Synergy Discovery Feedback */}
            {dragPreview ? (
              <div className="absolute top-11 left-1/2 -translate-x-1/2 pointer-events-none z-20 max-w-md">
                {!dragPreview.valid ? (
                  <div className="px-3 py-1 rounded-lg bg-rose-950/92 border border-rose-500/60 text-xs font-medium text-rose-200 whitespace-nowrap">
                    {dragPreview.reason ?? "Cannot place here"}
                  </div>
                ) : previewSynergies.length > 0 ? (() => {
                  const uniqueSyns: SynergySpec[] = [];
                  const seen = new Set<string>();
                  for (const p of previewSynergies) {
                    if (!seen.has(p.synergy.id)) {
                      seen.add(p.synergy.id);
                      uniqueSyns.push(p.synergy);
                    }
                  }
                  return (
                    <div className="px-3.5 py-1.5 rounded-xl bg-[#181207]/95 border border-amber-400/70 shadow-lg flex flex-col items-center gap-0.5 text-center">
                      {uniqueSyns.map((syn) => (
                        <div
                          key={syn.id}
                          className="flex items-center gap-1.5 text-xs leading-snug"
                        >
                          <Sparkles
                            className="w-3.5 h-3.5 shrink-0"
                            style={{ color: syn.color }}
                          />
                          <span className="font-display font-bold" style={{ color: syn.color }}>
                            {syn.name}
                          </span>
                          <span className="text-slate-400" aria-hidden="true">
                            —
                          </span>
                          <span className="text-amber-100/95">{syn.plainEffect}</span>
                        </div>
                      ))}
                    </div>
                  );
                })() : (
                  <div className="px-3 py-1 rounded-lg bg-emerald-950/90 border border-emerald-400/50 text-xs font-medium text-emerald-200 whitespace-nowrap">
                    Depth {dragPreview.node.depth} · Release to attach
                    {dragPreview.mirrorNode ? " (+ Mirror Twin)" : ""}
                  </div>
                )}
              </div>
            ) : hoveredOrganId && compatibleDiscovery.summaries.length > 0 ? (
              <div className="absolute top-11 left-1/2 -translate-x-1/2 pointer-events-none z-20 max-w-md">
                <div className="px-3.5 py-1.5 rounded-xl bg-[#091522]/94 border border-amber-400/45 shadow-lg flex flex-col gap-0.5">
                  {compatibleDiscovery.summaries.slice(0, 2).map((item) => (
                    <div
                      key={item.synergy.id}
                      className="flex items-center gap-1.5 text-[11px] leading-snug"
                    >
                      <span
                        className="font-display font-bold shrink-0"
                        style={{ color: item.synergy.color }}
                      >
                        {item.synergy.name}
                      </span>
                      <span className="text-slate-500" aria-hidden="true">
                        —
                      </span>
                      <span className="text-slate-200">{item.synergy.plainEffect}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {/* Quick Sandbox Presets (Compact scrollable bottom-left strip above inspector) */}
            {mode !== "GAUNTLET" && (
              <div className="absolute bottom-[74px] left-4 right-4 max-w-[calc(100%-2rem)] flex items-center gap-1 overflow-x-auto bg-[#07121c]/88 border border-slate-800/90 rounded-lg p-1">
                <span className="text-[10px] text-slate-500 px-1.5 font-medium shrink-0">
                  Presets
                </span>
                {LAB_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    title={preset.description}
                    onClick={() => {
                      const next = clonePresetForPlayer(
                        preset.bp,
                        biomassBudget,
                        multiplayerContext?.playerColor ?? "#22d3ee"
                      );
                      onUpdateBlueprint(next);
                      setSelectedNodeId(next.organs[0]?.nodeId ?? null);
                    }}
                    className="px-2 py-1 rounded text-[11px] font-medium text-slate-300 hover:text-cyan-200 hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            )}

            {/* Floating Contextual Selected Organ Dock */}
            <div className="absolute bottom-3 left-4 right-4 z-10">
              {selectedNode ? (
                <div className="rounded-xl bg-[#07131e]/92 backdrop-blur-sm border border-slate-700/80 px-3.5 py-2.5 flex items-center justify-between gap-4 shadow-xl">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <OrganIcon
                      organId={selectedNode.organId}
                      size={28}
                      className="shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2">
                        <span className="text-xs font-display font-bold text-slate-100 truncate">
                          {ORGAN_SPECS[selectedNode.organId].name}
                        </span>
                        <span className="text-[10px] font-mono tabular-nums text-slate-400 whitespace-nowrap">
                          {sizeClassShort(ORGAN_SPECS[selectedNode.organId].sizeClass)} · D
                          {selectedNode.depth}/
                          {getMaxDepthForOrgan(selectedNode.organId, corePlanId)}{" "}
                          · {ORGAN_SPECS[selectedNode.organId].biomassCost} Bio ·{" "}
                          {ORGAN_SPECS[selectedNode.organId].limbMaxHp} HP
                        </span>
                      </div>
                      <div className="text-[10.5px] text-amber-200/90 truncate mt-0.5">
                        {selectedNode.organId === "CALCIFIED_SPINE" ? (
                          "Neural Conduit — bridges synergies between any two compatible organs mounted on it."
                        ) : (() => {
                          const possibilities = getPossibleSynergiesForOrgan(selectedNode.organId);
                          const activeOnNode = activeSynergies.find(
                            (s) =>
                              s.nodeIdA === selectedNode.nodeId ||
                              s.nodeIdB === selectedNode.nodeId
                          );
                          if (activeOnNode) {
                            const spec = SYNERGY_SPECS[activeOnNode.id];
                            return (
                              <>
                                <span className="font-semibold" style={{ color: spec.color }}>
                                  {spec.name}:
                                </span>{" "}
                                <span className="text-slate-200">{spec.plainEffect}</span>
                              </>
                            );
                          }
                          return possibilities.map((s, idx) => (
                            <span key={s.synergy.id}>
                              {idx > 0 && <span className="text-slate-500"> · </span>}
                              <span
                                className="font-semibold"
                                style={{ color: s.synergy.color }}
                              >
                                +{ORGAN_SPECS[s.partnerOrganId].shortLabel} ({s.synergy.name}):
                              </span>{" "}
                              <span className="text-slate-300">{s.synergy.plainEffect}</span>
                            </span>
                          ));
                        })()}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => rotateSelectedOrgan(-ROTATE_STEP_RAD)}
                      title="Rotate -15° (Shift+R or Scroll Up)"
                      className="h-8 px-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-xs text-slate-200 flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      -15°
                    </button>
                    <button
                      onClick={() => rotateSelectedOrgan(ROTATE_STEP_RAD)}
                      title="Rotate +15° (R or Scroll Down)"
                      className="h-8 px-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-xs text-slate-200 flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      +15°
                    </button>
                    <button
                      onClick={() => rotateSelectedOrgan("OUTWARD")}
                      title="Point Outward"
                      className="h-8 px-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-xs text-slate-300 flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <Compass className="w-3.5 h-3.5" />
                      Out
                    </button>
                    <button
                      onClick={() => rotateSelectedOrgan("FLIP")}
                      title="Flip 180°"
                      className="h-8 px-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-xs text-slate-300 cursor-pointer whitespace-nowrap"
                    >
                      180°
                    </button>
                    <button
                      onClick={removeSelectedOrgan}
                      disabled={blueprint.organs.length <= 1}
                      title="Detach limb (Delete / Backspace)"
                      className="h-8 w-8 rounded-lg bg-rose-950/60 hover:bg-rose-900/70 disabled:opacity-35 border border-rose-500/40 text-rose-300 flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="text-center text-xs text-slate-500 py-2">
                  Click any mounted organ to rotate (Scroll / R) or detach · Drag organs to branch up to Depth 3
                </div>
              )}
            </div>
          </div>
        </main>

        {/* RIGHT DOCK: Test-Drive Tank, Next Rival Dossier & Single Primary Hunt CTA */}
        <aside className="min-h-0 border-l border-slate-800/80 bg-[#07121c] flex flex-col overflow-hidden p-3 gap-3">
          {/* Live Test-Drive Tank */}
          <div className="flex flex-col gap-2 shrink-0">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-display font-bold text-slate-200">
                <Crosshair className="w-3.5 h-3.5 text-cyan-400" />
                Live Test Tank
              </div>
              <button
                onClick={() => setTestDriveResetNonce((n) => n + 1)}
                title="Reset Test Tank"
                className="w-7 h-7 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="relative aspect-square w-full rounded-xl overflow-hidden border border-slate-800 bg-[#040b12]">
              <canvas
                ref={testCanvasRef}
                onPointerMove={handleTestDrivePointerMove}
                onPointerDown={handleTestDrivePointerDown}
                onPointerUp={handleTestDrivePointerUp}
                onPointerLeave={() => {
                  testAimWorldRef.current = null;
                }}
                onContextMenu={(e) => e.preventDefault()}
                className={`w-full h-full block ${
                  controlScheme === "MOUSE_AIM" ? "cursor-crosshair" : "cursor-default"
                }`}
              />
              <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between pointer-events-none text-[10px] font-mono opacity-80">
                <span
                  className={
                    activeKeys.up || activeKeys.down || activeKeys.left || activeKeys.right
                      ? "text-cyan-300 font-semibold"
                      : "text-slate-400"
                  }
                >
                  {controlScheme === "TANK" ? "W/S Fwd · A/D Turn" : "WASD"}
                </span>
                <span
                  className={
                    activeKeys.fire ? "text-lime-300 font-semibold" : "text-slate-400"
                  }
                >
                  {controlScheme === "KEYBOARD" ? "J Fire" : "LMB / J Fire"}
                </span>
                <span
                  className={
                    activeKeys.boost ? "text-amber-300 font-semibold" : "text-slate-400"
                  }
                >
                  {controlScheme === "KEYBOARD" ? "Space Boost" : "RMB / Space Boost"}
                </span>
              </div>
            </div>
          </div>

          {/* Upcoming Rival Dossier (or Multiplayer Loadout Summary) */}
          <div className="flex-1 min-h-0 flex flex-col justify-between gap-3 overflow-y-auto">
            {multiplayerContext ? (
              multiplayerContext.draft ? (() => {
                const draftCtx = multiplayerContext.draft;
                const useFfaPoints = draftCtx.series.standings.length >= 3;
                const standings = draftCtx.series.standings.slice().sort((a, b) => {
                  const ptsDiff = (b.points ?? b.wins) - (a.points ?? a.wins);
                  if (ptsDiff !== 0) return ptsDiff;
                  if (b.wins !== a.wins) return b.wins - a.wins;
                  return (a.lastPlacement ?? 99) - (b.lastPlacement ?? 99);
                });
                const humanStandings = draftCtx.series.standings.filter((s) => s.isHuman);
                const lockedHumanCount = humanStandings.filter((s) => s.roundReady).length;
                return (
                  <div className="rounded-xl bg-[#0a1826]/85 border border-slate-800 p-3.5 flex flex-col gap-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-mono text-amber-300 flex items-center gap-1.5 font-semibold">
                        <Trophy className="w-3.5 h-3.5" />
                        Round {draftCtx.series.roundIndex + 1}/{draftCtx.series.totalRounds}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-cyan-300">
                        {lockedHumanCount}/{humanStandings.length} Locked In
                      </span>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      {standings.map((entry, idx) => {
                        const isSelf = entry.slotId === draftCtx.localPeerId;
                        const score = useFfaPoints ? entry.points ?? entry.wins : entry.wins;
                        return (
                          <div
                            key={entry.slotId}
                            className={`px-2.5 py-1.5 rounded-lg border flex items-center justify-between gap-2 text-[11px] ${
                              isSelf
                                ? "bg-cyan-950/35 border-cyan-500/40"
                                : "bg-[#06101a]/80 border-slate-800/90"
                            }`}
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="text-[10px] font-mono text-slate-500 w-3 shrink-0">
                                {idx + 1}.
                              </span>
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: entry.color }}
                              />
                              <span className="font-medium text-slate-100 truncate">
                                {entry.name}
                              </span>
                              {!entry.isHuman && (
                                <span className="text-[9px] font-mono text-slate-500">AI</span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 shrink-0 font-mono tabular-nums">
                              <span className="text-amber-300/95">
                                {useFfaPoints ? `${score}pt` : `${entry.wins}W`}
                              </span>
                              <span
                                className={
                                  entry.roundReady ? "text-emerald-300" : "text-slate-400"
                                }
                              >
                                {entry.roundReady ? "Ready" : "Drafting"}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="flex flex-col gap-1 pt-1 border-t border-slate-800/80">
                      <label
                        htmlFor="mp-creature-name"
                        className="text-[10px] font-mono text-slate-400"
                      >
                        Predator Name
                      </label>
                      <input
                        id="mp-creature-name"
                        type="text"
                        maxLength={28}
                        value={blueprint.name}
                        onChange={(e) =>
                          onUpdateBlueprint({ ...blueprint, name: e.target.value })
                        }
                        className="h-8 px-2.5 rounded-lg bg-[#050d15] border border-slate-700/80 focus:border-cyan-400 focus:outline-none text-xs text-slate-100"
                      />
                    </div>
                  </div>
                );
              })() : (
                <div className="rounded-xl bg-[#0a1826]/85 border border-slate-800 p-3.5 flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono text-slate-400">
                      Multiplayer Loadout
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-cyan-300">
                      {physicsStats.biomassUsed}/{biomassBudget} Bio
                    </span>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="mp-creature-name"
                      className="text-[10px] font-mono text-slate-400"
                    >
                      Predator Name
                    </label>
                    <input
                      id="mp-creature-name"
                      type="text"
                      maxLength={28}
                      value={blueprint.name}
                      onChange={(e) =>
                        onUpdateBlueprint({ ...blueprint, name: e.target.value })
                      }
                      className="h-8 px-2.5 rounded-lg bg-[#050d15] border border-slate-700/80 focus:border-cyan-400 focus:outline-none text-xs text-slate-100"
                    />
                  </div>

                  <div className="text-[11px] text-slate-300 flex flex-col gap-1.5 font-mono">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400 font-sans">Core Hull</span>
                      <span className="text-cyan-200">{coreSpec.name}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400 font-sans">Mutations</span>
                      <span className="text-violet-200">
                        {(blueprint.mutations ?? []).length}/2
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400 font-sans">Active Combos</span>
                      <span className="text-amber-300">{activeSynergies.length}</span>
                    </div>
                  </div>
                </div>
              )
            ) : (
              <div className="rounded-xl bg-[#0a1826]/85 border border-slate-800 p-3 flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[11px] font-mono text-slate-400">
                    {mode === "GAUNTLET"
                      ? `Round ${roundIndex + 1} Rival`
                      : mode === "LEVIATHAN_HUNT"
                      ? "Raid Target (+2 Allies)"
                      : mode === "LIVE_GRAFT_PIT"
                      ? "Pit Scavengers (5P)"
                      : mode === "CHAOS_PIT"
                      ? "Lead Rival (+2 FFA)"
                      : "Sparring Rival"}
                  </div>
                  {mode !== "GAUNTLET" &&
                    mode !== "LEVIATHAN_HUNT" &&
                    mode !== "LIVE_GRAFT_PIT" && (
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() =>
                          onChangeOpponentIndex(
                            (opponentIndex - 1 + BOT_ARCHETYPES.length) %
                              BOT_ARCHETYPES.length
                          )
                        }
                        aria-label="Previous Rival"
                        className="w-6 h-6 rounded bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 flex items-center justify-center cursor-pointer"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() =>
                          onChangeOpponentIndex(
                            (opponentIndex + 1) % BOT_ARCHETYPES.length
                          )
                        }
                        aria-label="Next Rival"
                        className="w-6 h-6 rounded bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 flex items-center justify-center cursor-pointer"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  <canvas
                    ref={rivalCanvasRef}
                    className="w-[92px] h-[92px] rounded-lg bg-[#050d15] border border-slate-800 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div
                      className="text-sm font-display font-bold truncate"
                      style={{ color: activeRival.blueprint.color }}
                    >
                      {activeRival.blueprint.name}
                    </div>
                    <div className="text-[11px] font-medium text-slate-300">
                      {activeRival.title}
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1 leading-snug">
                      {activeRival.tagline}
                    </p>
                    <div className="mt-1.5 flex items-center gap-1.5 text-[10px] font-mono tabular-nums text-slate-400">
                      <span className="text-cyan-300/90">
                        {CORE_BODY_PLANS[activeRival.blueprint.coreBodyPlan ?? "DRIFTER"].name}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="flex items-center gap-1">
                        <Shield className="w-3 h-3 text-slate-500" />
                        {activeRival.blueprint.organs.length}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {computeTotalBiomass(activeRival.blueprint.organs)} Bio
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Single Dominant Primary CTA */}
            {multiplayerContext ? (
              multiplayerContext.draft ? (() => {
                const draftCtx = multiplayerContext.draft;
                const humanStandings = draftCtx.series.standings.filter((s) => s.isHuman);
                const allLocked =
                  humanStandings.length > 0 && humanStandings.every((s) => s.roundReady);
                const hasPendingPick = draftBatch !== null || !coreChosenForRun;
                return (
                  <div className="flex flex-col gap-2 shrink-0">
                    {hasPendingPick ? (
                      <button
                        onClick={() => setPeekingBuild(false)}
                        className="w-full h-12 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 active:scale-[0.985] text-slate-950 font-display font-extrabold text-sm tracking-wide flex items-center justify-center gap-2 transition-all cursor-pointer"
                      >
                        <Sparkles className="w-4 h-4" />
                        Claim Draft Upgrade First
                      </button>
                    ) : (
                      <button
                        onClick={draftCtx.onToggleLockIn}
                        className={`w-full h-12 px-4 rounded-xl font-display font-extrabold text-sm tracking-wide flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-[0.985] ${
                          draftCtx.localLockedIn
                            ? "bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/65 text-emerald-200"
                            : "bg-cyan-400 hover:bg-cyan-300 text-slate-950 shadow-[0_8px_24px_rgba(34,211,238,0.24)]"
                        }`}
                      >
                        {draftCtx.localLockedIn ? (
                          <>
                            <Lock className="w-4 h-4" />
                            Locked In (Click to Edit)
                          </>
                        ) : (
                          <>
                            <Check className="w-4 h-4" />
                            Lock In &amp; Ready
                          </>
                        )}
                      </button>
                    )}

                    {draftCtx.autoLaunchCountdownSec !== null && (
                      <div className="text-center text-xs font-mono text-emerald-300 font-semibold">
                        All locked in — launching Round {draftCtx.series.roundIndex + 1} in{" "}
                        {draftCtx.autoLaunchCountdownSec}s...
                      </div>
                    )}

                    {draftCtx.isHost && !hasPendingPick && (
                      <button
                        onClick={draftCtx.onHostLaunchRound}
                        className={`w-full h-10 px-4 rounded-xl font-display font-bold text-xs tracking-wide flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                          allLocked
                            ? "bg-emerald-400 hover:bg-emerald-300 text-slate-950"
                            : "bg-slate-800/90 hover:bg-slate-700 text-slate-200 border border-slate-700"
                        }`}
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        {allLocked
                          ? `Launch Round ${draftCtx.series.roundIndex + 1} Now`
                          : `Force Start Round ${draftCtx.series.roundIndex + 1}`}
                      </button>
                    )}
                  </div>
                );
              })() : (
                <button
                  onClick={multiplayerContext.onSaveToLobby}
                  className="w-full h-12 px-4 rounded-xl bg-cyan-400 hover:bg-cyan-300 active:scale-[0.985] text-slate-950 font-display font-extrabold text-sm tracking-wide flex items-center justify-center gap-2 shadow-[0_8px_24px_rgba(34,211,238,0.24)] transition-all cursor-pointer shrink-0"
                >
                  <Check className="w-4 h-4" />
                  Save & Return to Lobby
                </button>
              )
            ) : (
              <button
                onClick={onEnterArena}
                className="w-full h-12 px-4 rounded-xl bg-cyan-400 hover:bg-cyan-300 active:scale-[0.985] text-slate-950 font-display font-extrabold text-sm tracking-wide flex items-center justify-center gap-2 shadow-[0_8px_24px_rgba(34,211,238,0.24)] transition-all cursor-pointer shrink-0"
              >
                <Play className="w-4 h-4 fill-current" />
                {mode === "GAUNTLET"
                  ? `Start Round ${roundIndex + 1} Hunt`
                  : mode === "LIVE_GRAFT_PIT"
                  ? "Enter Live-Graft Pit"
                  : mode === "LEVIATHAN_HUNT"
                  ? "Launch Leviathan Raid"
                  : mode === "CHAOS_PIT"
                  ? "Enter Chaos Pit"
                  : "Enter Arena"}
              </button>
            )}
          </div>
        </aside>
      </div>

      {/* Centered Roguelite Overlays (Core Hull Selection & Evolution Draft) */}
      {showCorePicker && (
        <CorePlanOverlay
          subtitle={
            multiplayerContext?.draft
              ? `Multiplayer Draft · ${multiplayerContext.draft.series.totalRounds} Rounds · Starter: 1 Bone Spike + 2 Jet Flagella`
              : undefined
          }
          onSelectCorePlan={onSelectCorePlan}
        />
      )}

      {showDraftModal && draftBatch && (
        <DraftOverlay
          draftBatch={draftBatch}
          roundIndex={roundIndex}
          biomassBudget={biomassBudget}
          bonusBiomass={bonusBiomass}
          freeRerolls={freeRerolls}
          mountedOrgans={blueprint.organs}
          onClaimDraft={onClaimDraft}
          onRerollDraft={onRerollDraft}
          onPeekBuild={() => setPeekingBuild(true)}
        />
      )}
    </div>
  );
};
