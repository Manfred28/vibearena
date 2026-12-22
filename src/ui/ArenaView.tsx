import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  RotateCcw,
  ArrowLeft,
  Trophy,
  Skull,
  Pause,
  Play,
  Sparkles,
  Crosshair,
  Compass,
  Keyboard,
  Heart,
  Volume2,
  VolumeX,
  Home,
  MessageSquare,
  Wifi,
  Settings,
  LogOut,
  Eye,
  Crown,
} from "lucide-react";
import {
  CORE_BODY_PLANS,
  MUTATION_SPECS,
  ORGAN_SPECS,
  SIM_CONFIG,
  SYNERGY_SPECS,
} from "../config.ts";
import { soundEngine } from "../audio/soundEngine.ts";
import type { NetworkDiagnosticsSummary } from "../net/diagnostics.ts";
import type {
  DraftSeriesState,
  MatchSpawnEntry,
  P2PNetworkManager,
  MatchHoldStatus,
} from "../net/network.ts";
import {
  SnapshotPacker,
  SnapshotUnpacker,
  interpolateSnapshots,
  type PackedSnapshot,
} from "../net/snapshotCodec.ts";
import {
  renderArenaSnapshot,
  screenToWorld,
  updateFollowCamera,
  type CameraState,
} from "../render/canvasRenderer.ts";
import { ParticlePool } from "../render/particles.ts";
import { computeBotInput } from "../sim/botAI.ts";
import { ArenaSimulation, EMPTY_INPUT, type CreatureSpawnSpec } from "../sim/engine.ts";
import { areCreaturesAllied } from "../sim/gameModes.ts";
import { ARENA_MAPS, pickArenaMapForSeed } from "../sim/maps.ts";
import { computeTotalBiomass } from "../sim/organs.ts";
import { computeActiveSynergies } from "../sim/synergies.ts";
import type {
  ControlInput,
  ControlScheme,
  CreatureBlueprint,
  CreatureMatchStats,
  GameMode,
  OrganId,
  SimEventCue,
  SimSnapshot,
  SynergyId,
} from "../sim/types.ts";
import { useKeyboardInput } from "./useKeyboardInput.ts";
import { OrganIcon } from "./OrganIcons.tsx";
import { NetworkDiagnosticsModal, getTransportLabel } from "./NetworkDiagnosticsModal.tsx";
import { MatchHoldOverlay, type MatchHold } from "./MatchHoldOverlay.tsx";
import { startBackgroundTicker } from "../net/backgroundTicker.ts";
import { RivalInspectorModal, type InspectableRival } from "./RivalInspectorModal.tsx";

/** Pre-fight (and post-reconnect) countdown length. */
const MATCH_COUNTDOWN_MS = 3000;
const HOLD_STATUS_EVERY_MS = 500;

export interface PlayerDrop {
  name: string;
  kind: "unload" | "silent"; // Page refreshed/closed vs. connection went quiet
  since: number; // performance.now() timestamps
  deadline: number;
}

interface ArenaViewProps {
  mode: GameMode;
  controlScheme: ControlScheme;
  muted: boolean;
  volume: number;
  onToggleMute: () => void;
  onChangeVolume: (vol: number) => void;
  onChangeControlScheme: (next: ControlScheme) => void;
  roundIndex: number;
  gauntletHearts?: number;
  seed: number;
  playerBlueprint: CreatureBlueprint;
  opponentBlueprints: CreatureBlueprint[];
  soloSpawns?: CreatureSpawnSpec[];
  onMatchComplete: (
    playerWon: boolean,
    nemesisOrganId?: OrganId | null,
    nemesisDamage?: number
  ) => void;
  onRematch: () => void;
  onBackToLab: () => void;
  onBackToTitle: () => void;
  // Optional multiplayer netcode props (preserve single-player 100% when omitted)
  netManager?: P2PNetworkManager | null;
  isHost?: boolean;
  localPeerId?: string;
  hostPeerId?: string;
  peerToCreatureId?: Record<string, number>;
  matchId?: string;
  multiplayerSpawns?: MatchSpawnEntry[];
  enableArenaToys?: boolean;
  enableBlooms?: boolean;
  netDiagnostics?: NetworkDiagnosticsSummary | null;
  remoteInputsRef?: React.MutableRefObject<Record<number, ControlInput>>;
  incomingSnapshotHandlerRef?: React.MutableRefObject<
    ((matchId: string, packed: PackedSnapshot) => void) | null
  >;
  incomingStatusHandlerRef?: React.MutableRefObject<
    ((matchId: string, status: MatchHoldStatus) => void) | null
  >;
  // Host only: players currently disconnected, and players whose creature must be eliminated
  dropsRef?: React.MutableRefObject<Map<string, PlayerDrop>>;
  forfeitsRef?: React.MutableRefObject<Set<string>>;
  onReturnToLobby?: () => void;
  onHostRematch?: () => void;
  onLeaveMultiplayer?: () => void;
  draftSeries?: DraftSeriesState | null;
  onMpMatchEnd?: (result: {
    matchId: string;
    winnerBlueprintId: string | null;
    eliminationOrder?: string[];
    survivorHpFracByBlueprintId?: Record<string, number>;
    nemesisOrganId: OrganId | null;
    nemesisDamage: number;
  }) => void;
  onHostNextDraftRound?: () => void;
  onHostNewDraftSeries?: () => void;
}

interface HudFeedEntry {
  id: number;
  side: "LEFT" | "RIGHT";
  text: string;
  accentColor: string;
  subjectTag?: string;
  subjectColor?: string;
  organId?: OrganId;
  createdAtSec: number;
  isMajor: boolean;
}

const FEED_LINGER_SEC = 3.1;
const FEED_MAX_PER_SIDE = 4;

interface HudState {
  tick: number;
  winnerId: string | null;
  winnerTeamId: number | null;
  winnerName: string | null;
  winnerColor: string | null;
  localCreatureIdResolved: number;
  localTeamId: number;
  liveGraftEnabled: boolean;
  liveGraftBiomassCap: number;
  playerBiomassUsed: number;
  playerGraftCount: number;
  playerHp: number;
  playerMaxHp: number;
  playerAlive: boolean;
  playerIntactLimbs: number;
  playerTotalLimbs: number;
  playerOrgans: Array<{
    nodeId: string;
    organId: OrganId;
    label: string;
    color: string;
    severed: boolean;
    damaged: boolean;
    disabled: boolean;
    cooldownFrac: number;
    cooldownSec: number;
    voltaicCharge?: number;
  }>;
  playerSuperchargeSec: number;
  playerApexSurgeSec: number;
  playerSlipstreamSec: number;
  playerDisruptSec: number;
  playerStaggerSec: number;
  playerAnchored: boolean;
  activeBloomCount: number;
  apexBloomActive: boolean;
  boss: {
    id: number;
    name: string;
    color: string;
    hp: number;
    maxHp: number;
    alive: boolean;
    phase: 1 | 2 | 3;
    intactLimbs: number;
    totalLimbs: number;
  } | null;
  allies: Array<{
    id: number;
    name: string;
    color: string;
    hp: number;
    maxHp: number;
    alive: boolean;
    intactLimbs: number;
    totalLimbs: number;
  }>;
  opponents: Array<{
    id: number;
    name: string;
    color: string;
    hp: number;
    maxHp: number;
    alive: boolean;
    intactLimbs: number;
    totalLimbs: number;
    graftCount: number;
    biomassUsed: number;
    supercharged: boolean;
    apexSurged: boolean;
    slipstream: boolean;
    disrupted: boolean;
    staggered: boolean;
    anchored: boolean;
  }>;
  leftFeed: HudFeedEntry[];
  rightFeed: HudFeedEntry[];
  koCause: string | null;
  nemesisOrganId: OrganId | null;
  nemesisDamage: number;
  matchStatsByCreatureId?: Record<number, CreatureMatchStats>;
}

interface BufferedSnapshot {
  recvTime: number;
  snap: SimSnapshot;
}

function classifyCueForFeed(
  cue: SimEventCue,
  snap: SimSnapshot,
  localId: number
): Omit<HudFeedEntry, "id" | "createdAtSec"> | null {
  const lbl = (cue.label ?? "").trim();
  const upper = lbl.toUpperCase();
  // Skip raw damage numbers and routine hit ticks (these stay as world popups on the fighter)
  if (lbl && /^[+-]?\d+!?$/.test(lbl)) return null;

  let subjectCreatureId: number | undefined;
  let text: string | null = null;
  let accentColor = cue.color ?? "#e2e8f0";
  let organId: OrganId | undefined = cue.organId;
  let isMajor = false;

  switch (cue.kind) {
    case "LIMB_SEVER": {
      subjectCreatureId = cue.targetCreatureId ?? cue.sourceCreatureId;
      const orgName = cue.organId ? ORGAN_SPECS[cue.organId].shortLabel : "Limb";
      text = `Lost ${orgName}`;
      accentColor = "#fb7185";
      isMajor = true;
      break;
    }
    case "LIMB_REGROW": {
      subjectCreatureId = cue.targetCreatureId ?? cue.sourceCreatureId;
      const orgName = cue.organId ? ORGAN_SPECS[cue.organId].shortLabel : "Limb";
      text = `Regrew ${orgName}`;
      accentColor = "#34d399";
      break;
    }
    case "LIMB_GRAFT": {
      subjectCreatureId = cue.sourceCreatureId ?? cue.targetCreatureId;
      const orgName = cue.organId ? ORGAN_SPECS[cue.organId].shortLabel : "Organ";
      text = `Grafted ${orgName}`;
      accentColor = "#34d399";
      isMajor = true;
      break;
    }
    case "BOSS_PHASE": {
      subjectCreatureId = cue.sourceCreatureId;
      text = lbl || "Boss Phase Shift";
      accentColor = cue.color ?? "#f43f5e";
      isMajor = true;
      break;
    }
    case "ARMOR_CRACK": {
      subjectCreatureId = cue.targetCreatureId ?? cue.sourceCreatureId;
      text = "Armor Cracked";
      accentColor = "#fb7185";
      organId = organId ?? "CHITIN_PLATE";
      isMajor = true;
      break;
    }
    case "SHELL_DEFLECT": {
      subjectCreatureId = cue.targetCreatureId ?? cue.sourceCreatureId;
      text = "Shell Deflect";
      accentColor = "#38bdf8";
      break;
    }
    case "BLISTER_EXPLODE": {
      subjectCreatureId = cue.sourceCreatureId;
      text = "Blister Blast";
      accentColor = "#f97316";
      organId = organId ?? "VOLATILE_BLISTER";
      isMajor = true;
      break;
    }
    case "REACTIVE_BLAST": {
      subjectCreatureId = cue.sourceCreatureId;
      text = "Reactive Carapace";
      accentColor = "#fb923c";
      organId = organId ?? "VOLATILE_BLISTER";
      isMajor = true;
      break;
    }
    case "BOMB_EXPLODE": {
      subjectCreatureId = cue.sourceCreatureId;
      text = upper.includes("DEPTH") ? "Depth Charge" : "Bomb Detonation";
      accentColor = "#f97316";
      organId = organId ?? "RECOIL_SPITTER";
      isMajor = upper.includes("DEPTH");
      break;
    }
    case "SLINGSHOT_BLAST": {
      subjectCreatureId = cue.sourceCreatureId;
      text = "Slingshot Whip";
      accentColor = "#fde047";
      organId = organId ?? "HARPOON_TENDRIL";
      isMajor = true;
      break;
    }
    case "VOLTAIC_ZAP": {
      organId = organId ?? "VOLTAIC_NODE";
      accentColor = "#38bdf8";
      if (upper.includes("FARADAY")) {
        subjectCreatureId = cue.sourceCreatureId;
        text = "Faraday Shell";
        isMajor = true;
      } else if (upper.includes("TRIPWIRE")) {
        subjectCreatureId = cue.targetCreatureId ?? cue.sourceCreatureId;
        text = "Tripwire Shock";
      } else if (upper.includes("TESLA")) {
        subjectCreatureId = cue.targetCreatureId ?? cue.sourceCreatureId;
        text = "Tesla Shock";
      } else if (cue.targetCreatureId !== undefined) {
        subjectCreatureId = cue.targetCreatureId;
        text = "Voltaic Disrupted";
      } else {
        return null;
      }
      break;
    }
    case "INK_VENT": {
      subjectCreatureId = cue.sourceCreatureId;
      text = upper.includes("WHIRLPOOL") ? "Whirlpool Ink" : "Ink Cloud";
      accentColor = "#a78bfa";
      organId = organId ?? "INK_VENT";
      break;
    }
    case "INK_IGNITE": {
      subjectCreatureId = cue.sourceCreatureId;
      text = "Ignited Ink";
      accentColor = "#fb923c";
      organId = organId ?? "INK_VENT";
      isMajor = true;
      break;
    }
    case "ANCHOR_LATCH": {
      subjectCreatureId = cue.sourceCreatureId;
      text = "Bio-Anchor Latched";
      accentColor = "#2dd4bf";
      organId = organId ?? "BIO_ANCHOR";
      break;
    }
    case "HARPOON_LATCH": {
      subjectCreatureId = cue.sourceCreatureId;
      text = upper.includes("TESLA") ? "Tesla Harpoon" : "Harpoon Latched";
      accentColor = "#a78bfa";
      organId = organId ?? "HARPOON_TENDRIL";
      break;
    }
    case "MELEE_CRIT": {
      subjectCreatureId = cue.sourceCreatureId;
      text = upper.includes("PENDULUM") ? "Pendulum Scythe" : "Whip Crit";
      accentColor = "#fbbf24";
      organId = organId ?? "BONE_SPIKE";
      isMajor = true;
      break;
    }
    case "SUPERHEATED_HIT": {
      subjectCreatureId = cue.sourceCreatureId;
      text = "Superheated Lance";
      accentColor = "#fb923c";
      organId = organId ?? "BONE_SPIKE";
      break;
    }
    case "BLOOM_CONSUME": {
      subjectCreatureId = cue.sourceCreatureId;
      const isApex = upper.includes("APEX");
      text = isApex ? "Apex Bloom Surge" : "Biomass Surge";
      accentColor = isApex ? "#facc15" : "#22d3ee";
      isMajor = true;
      break;
    }
    case "JET_BURST": {
      if (!upper) return null;
      subjectCreatureId = cue.sourceCreatureId;
      if (upper.includes("SLINGSHOT")) {
        text = "Anchor Slingshot";
        accentColor = "#2dd4bf";
        organId = organId ?? "BIO_ANCHOR";
      } else if (upper.includes("PINBALL")) {
        text = "Pinball Thrust";
        accentColor = "#fde047";
        organId = organId ?? "BUMPER_SAC";
      } else if (upper.includes("SLIPSTREAM")) {
        text = "Slipstream Surge";
        accentColor = "#38bdf8";
      } else {
        return null;
      }
      break;
    }
    case "SPITTER_FIRE": {
      if (!upper) return null;
      subjectCreatureId = cue.sourceCreatureId;
      organId = organId ?? "RECOIL_SPITTER";
      if (upper.includes("SIEGE")) {
        text = "Siege Mortar";
        accentColor = "#fb923c";
      } else if (upper.includes("BRACED")) {
        text = "Braced Howitzer";
        accentColor = "#2dd4bf";
      } else if (upper.includes("BOMB")) {
        text = "Bomb Lobber";
        accentColor = "#fb923c";
      } else {
        return null;
      }
      break;
    }
    case "CHAIN_TRIGGER": {
      subjectCreatureId = cue.sourceCreatureId;
      text = "Chain Reaction";
      accentColor = "#fbbf24";
      break;
    }
    case "MITOSIS_SPAWN": {
      subjectCreatureId = cue.sourceCreatureId;
      text = "Mitosis Bud";
      accentColor = "#34d399";
      break;
    }
    case "CREATURE_KO": {
      subjectCreatureId = cue.targetCreatureId ?? cue.sourceCreatureId;
      text = "Neutralized";
      accentColor = "#f43f5e";
      isMajor = true;
      break;
    }
    case "CALLOUT": {
      if (!upper) return null;
      if (upper.includes("SLIPSTREAM")) {
        subjectCreatureId = cue.sourceCreatureId ?? cue.targetCreatureId;
        text = "Slipstream";
        accentColor = "#38bdf8";
      } else if (upper.includes("DISRUPT")) {
        subjectCreatureId = cue.targetCreatureId ?? cue.sourceCreatureId;
        text = "Disrupted";
        accentColor = "#38bdf8";
      } else {
        return null;
      }
      break;
    }
    default:
      return null;
  }

  if (subjectCreatureId === undefined || !text) return null;
  const side: "LEFT" | "RIGHT" = subjectCreatureId === localId ? "LEFT" : "RIGHT";
  const subject = snap.creatures.find((c) => c.id === subjectCreatureId);
  const nonCloneRivals = snap.creatures.filter((c) => !c.isClone && c.id !== localId);
  const showSubjectTag = side === "RIGHT" && nonCloneRivals.length > 1 && Boolean(subject);

  return {
    side,
    text,
    accentColor,
    organId,
    subjectTag: showSubjectTag ? subject!.name : undefined,
    subjectColor: subject?.color,
    isMajor,
  };
}

function applyCueShake(cues: readonly SimEventCue[], currentShake: number): number {
  let shakeAmp = currentShake;
  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i];
    if (cue.kind === "BOSS_PHASE") {
      shakeAmp = Math.max(shakeAmp, 16);
    } else if (cue.kind === "BLISTER_EXPLODE" || cue.kind === "MINE_EXPLODE") {
      shakeAmp = Math.max(shakeAmp, 15);
    } else if (
      cue.kind === "BOMB_EXPLODE" ||
      cue.kind === "SLINGSHOT_BLAST" ||
      cue.kind === "BUMPER_BLAST" ||
      cue.kind === "CREATURE_KO"
    ) {
      shakeAmp = Math.max(shakeAmp, 12);
    } else if (cue.kind === "LIMB_SEVER") {
      shakeAmp = Math.max(shakeAmp, 10);
    } else if (
      cue.kind === "SUPERHEATED_HIT" ||
      cue.kind === "REACTIVE_BLAST" ||
      cue.kind === "SIEGE_HIT"
    ) {
      shakeAmp = Math.max(shakeAmp, 9);
    } else if (cue.kind === "BLOOM_CONSUME" || cue.kind === "LIMB_GRAFT") {
      shakeAmp = Math.max(shakeAmp, 7);
    } else if (
      cue.kind === "SPIKE_HIT" ||
      cue.kind === "BUMPER_BOING" ||
      cue.kind === "REEF_BOUNCE"
    ) {
      shakeAmp = Math.max(shakeAmp, 5.5 * cue.intensity);
    }
  }
  return shakeAmp;
}

export const ArenaView: React.FC<ArenaViewProps> = ({
  mode,
  controlScheme,
  muted,
  volume,
  onToggleMute,
  onChangeVolume,
  onChangeControlScheme,
  roundIndex,
  gauntletHearts = SIM_CONFIG.gauntletMaxHearts,
  seed,
  playerBlueprint,
  opponentBlueprints,
  soloSpawns,
  onMatchComplete,
  onRematch,
  onBackToLab,
  onBackToTitle,
  netManager = null,
  isHost = false,
  localPeerId,
  hostPeerId,
  peerToCreatureId,
  matchId,
  multiplayerSpawns,
  enableArenaToys = true,
  enableBlooms = true,
  netDiagnostics = null,
  remoteInputsRef,
  incomingSnapshotHandlerRef,
  incomingStatusHandlerRef,
  dropsRef,
  forfeitsRef,
  onReturnToLobby,
  onHostRematch,
  onLeaveMultiplayer,
  draftSeries = null,
  onMpMatchEnd,
  onHostNextDraftRound,
  onHostNewDraftSeries,
}) => {
  const isMultiplayer = Boolean(netManager && multiplayerSpawns && multiplayerSpawns.length > 0);
  const localCreatureId = useMemo(() => {
    if (!isMultiplayer || !localPeerId) return undefined;
    if (peerToCreatureId && peerToCreatureId[localPeerId] !== undefined) {
      return peerToCreatureId[localPeerId];
    }
    const found = multiplayerSpawns?.find((s) => s.peerId === localPeerId);
    return found?.creatureId;
  }, [isMultiplayer, localPeerId, peerToCreatureId, multiplayerSpawns]);

  const activeLocalBlueprint = useMemo(() => {
    if (isMultiplayer && multiplayerSpawns && localCreatureId !== undefined) {
      const entry = multiplayerSpawns.find((s) => s.creatureId === localCreatureId);
      if (entry) return entry.blueprint;
    }
    return playerBlueprint;
  }, [isMultiplayer, multiplayerSpawns, localCreatureId, playerBlueprint]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [paused, setPaused] = useState(false);
  const [diagOpen, setDiagOpen] = useState(false);
  const [showCallouts, setShowCallouts] = useState(true);
  const [inspectedRivalIdx, setInspectedRivalIdx] = useState<number | null>(null);
  const [hold, setHold] = useState<MatchHold | null>(null);
  const pingMsRef = useRef(0);
  pingMsRef.current = netDiagnostics?.overallPingMs ?? 0;
  const pausedRef = useRef(false);
  // In multiplayer, Esc opens a non-pausing menu overlay without freezing the match
  pausedRef.current = isMultiplayer ? false : paused;
  const showCalloutsRef = useRef(true);
  showCalloutsRef.current = showCallouts;
  const controlSchemeRef = useRef<ControlScheme>(controlScheme);
  controlSchemeRef.current = controlScheme;

  const inspectableRivals = useMemo<InspectableRival[]>(() => {
    if (isMultiplayer && multiplayerSpawns) {
      return multiplayerSpawns
        .filter((s) => s.creatureId !== localCreatureId)
        .map((s) => ({ creatureId: s.creatureId, blueprint: s.blueprint }));
    }
    if (soloSpawns && soloSpawns.length > 0) {
      return soloSpawns
        .map((s, idx) => ({ creatureId: idx + 1, blueprint: s.blueprint, isPlayer: s.isPlayer }))
        .filter((s) => !s.isPlayer)
        .map((s) => ({ creatureId: s.creatureId, blueprint: s.blueprint }));
    }
    return opponentBlueprints.map((bp, i) => ({
      creatureId: i + 2,
      blueprint: bp,
    }));
  }, [isMultiplayer, multiplayerSpawns, localCreatureId, soloSpawns, opponentBlueprints]);

  // Keep latest object props in a ref so parent re-renders (e.g. diagnostics/lobby heartbeat)
  // never tear down and restart an in-progress simulation or guest interpolation loop.
  const simPropsRef = useRef({
    playerBlueprint,
    opponentBlueprints,
    soloSpawns,
    multiplayerSpawns,
    activeLocalBlueprint,
    onMpMatchEnd,
  });
  simPropsRef.current = {
    playerBlueprint,
    opponentBlueprints,
    soloSpawns,
    multiplayerSpawns,
    activeLocalBlueprint,
    onMpMatchEnd,
  };

  const pointerScreenRef = useRef<{ x: number; y: number } | null>(null);
  const aimWorldRef = useRef<{ x: number; y: number } | null>(null);
  const cameraRef = useRef<CameraState>({
    x: -SIM_CONFIG.duelSpawnDistance,
    y: 0,
    zoom: 0.9,
  });

  const {
    inputRef,
    activeKeys,
    setMouseWorldAim,
    setMouseButtons,
    clearMouseButtons,
  } = useKeyboardInput(!paused && !diagOpen, controlScheme, () => soundEngine.unlock());

  const playerSynergies = useMemo(
    () => computeActiveSynergies(activeLocalBlueprint.organs),
    [activeLocalBlueprint.organs]
  );

  const [hud, setHud] = useState<HudState>(() => {
    const playerPlan = CORE_BODY_PLANS[activeLocalBlueprint.coreBodyPlan ?? "DRIFTER"];
    const initOpps = isMultiplayer && multiplayerSpawns
      ? multiplayerSpawns
          .filter((s) => s.creatureId !== localCreatureId && !s.isBoss)
          .map((s) => {
            const p = CORE_BODY_PLANS[s.blueprint.coreBodyPlan ?? "DRIFTER"];
            return {
              id: s.creatureId,
              name: s.blueprint.name,
              color: s.blueprint.color,
              hp: p.maxHp,
              maxHp: p.maxHp,
              alive: true,
              intactLimbs: s.blueprint.organs.length,
              totalLimbs: s.blueprint.organs.length,
              graftCount: 0,
              biomassUsed: computeTotalBiomass(s.blueprint.organs),
              supercharged: false,
              apexSurged: false,
              slipstream: false,
              disrupted: false,
              staggered: false,
              anchored: false,
            };
          })
      : opponentBlueprints.map((bp, i) => {
          const oppPlan = CORE_BODY_PLANS[bp.coreBodyPlan ?? "DRIFTER"];
          return {
            id: i + 2,
            name: bp.name,
            color: bp.color,
            hp: oppPlan.maxHp,
            maxHp: oppPlan.maxHp,
            alive: true,
            intactLimbs: bp.organs.length,
            totalLimbs: bp.organs.length,
            graftCount: 0,
            biomassUsed: computeTotalBiomass(bp.organs),
            supercharged: false,
            apexSurged: false,
            slipstream: false,
            disrupted: false,
            staggered: false,
            anchored: false,
          };
        });

    return {
      tick: 0,
      winnerId: null,
      winnerTeamId: null,
      winnerName: null,
      winnerColor: null,
      localCreatureIdResolved: localCreatureId ?? 1,
      localTeamId: 0,
      liveGraftEnabled: mode === "LIVE_GRAFT_PIT",
      liveGraftBiomassCap: SIM_CONFIG.liveGraftBiomassCap,
      playerBiomassUsed: computeTotalBiomass(activeLocalBlueprint.organs),
      playerGraftCount: 0,
      playerHp: playerPlan.maxHp,
      playerMaxHp: playerPlan.maxHp,
      playerAlive: true,
      playerIntactLimbs: activeLocalBlueprint.organs.length,
      playerTotalLimbs: activeLocalBlueprint.organs.length,
      playerOrgans: activeLocalBlueprint.organs.map((o) => ({
        nodeId: o.nodeId,
        organId: o.organId,
        label: ORGAN_SPECS[o.organId].shortLabel,
        color: ORGAN_SPECS[o.organId].accentColor,
        severed: false,
        damaged: false,
        disabled: false,
        cooldownFrac: 0,
        cooldownSec: 0,
        voltaicCharge: o.organId === "VOLTAIC_NODE" ? 0 : undefined,
      })),
      playerSuperchargeSec: 0,
      playerApexSurgeSec: 0,
      playerSlipstreamSec: 0,
      playerDisruptSec: 0,
      playerStaggerSec: 0,
      playerAnchored: false,
      activeBloomCount: 0,
      apexBloomActive: false,
      boss: null,
      allies: [],
      opponents: initOpps,
      leftFeed: [],
      rightFeed: [],
      koCause: null,
      nemesisOrganId: null,
      nemesisDamage: 0,
      matchStatsByCreatureId: undefined,
    };
  });

  const spawnsKey = useMemo(() => {
    if (isMultiplayer && multiplayerSpawns) {
      return `mp|${mode}|${matchId ?? ""}|${seed}|${multiplayerSpawns
        .map((s) => `${s.creatureId}:${s.blueprint.id}:${s.blueprint.organs.length}`)
        .join(",")}`;
    }
    return `${mode}|${seed}|${playerBlueprint.id}|${playerBlueprint.coreBodyPlan ?? "DRIFTER"}|${
      playerBlueprint.organs.length
    }|${(playerBlueprint.mutations ?? []).join(",")}|${
      soloSpawns
        ? soloSpawns.map((s) => s.blueprint.id).join(",")
        : opponentBlueprints.map((b) => b.id).join(",")
    }`;
  }, [isMultiplayer, mode, matchId, seed, multiplayerSpawns, playerBlueprint, soloSpawns, opponentBlueprints]);

  // Reset Rival Inspector whenever a new match/seed begins
  useEffect(() => {
    setInspectedRivalIdx(null);
  }, [spawnsKey]);

  // Escape key opens Pause / Menu (or closes Rival Inspector); Enter continues cleanly after match ends
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Escape") {
        if (inspectedRivalIdx !== null) {
          e.preventDefault();
          setInspectedRivalIdx(null);
          return;
        }
        if (diagOpen) {
          e.preventDefault();
          setDiagOpen(false);
          return;
        }
        if (hud.winnerId === null) {
          e.preventDefault();
          setPaused((p) => !p);
        }
      } else if (e.code === "Enter" && hud.winnerId !== null && inspectedRivalIdx === null) {
        if (isMultiplayer) {
          if (isHost) {
            if (draftSeries) {
              if (!draftSeries.seriesFinished && onHostNextDraftRound) {
                e.preventDefault();
                onHostNextDraftRound();
              } else if (draftSeries.seriesFinished && onHostNewDraftSeries) {
                e.preventDefault();
                onHostNewDraftSeries();
              }
            } else if (onHostRematch) {
              e.preventDefault();
              onHostRematch();
            }
          }
          return;
        }
        e.preventDefault();
        const won = hud.winnerId === activeLocalBlueprint.id;
        if (mode === "GAUNTLET") {
          onMatchComplete(won, hud.nemesisOrganId, hud.nemesisDamage);
        } else {
          onRematch();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    inspectedRivalIdx,
    diagOpen,
    hud.winnerId,
    hud.nemesisOrganId,
    hud.nemesisDamage,
    activeLocalBlueprint.id,
    mode,
    isMultiplayer,
    isHost,
    draftSeries,
    onHostNextDraftRound,
    onHostNewDraftSeries,
    onHostRematch,
    onMatchComplete,
    onRematch,
  ]);

  // Window-level pointerup / blur safety
  useEffect(() => {
    const onGlobalPointerUp = (e: PointerEvent) => {
      if (e.button === 0) setMouseButtons(false, undefined);
      if (e.button === 2) setMouseButtons(undefined, false);
    };
    const onWindowBlur = () => clearMouseButtons();
    window.addEventListener("pointerup", onGlobalPointerUp);
    window.addEventListener("blur", onWindowBlur);
    return () => {
      window.removeEventListener("pointerup", onGlobalPointerUp);
      window.removeEventListener("blur", onWindowBlur);
    };
  }, [setMouseButtons, clearMouseButtons]);

  // Main Simulation (Single-Player & MP Host) OR Interpolation/Input Client (MP Guest)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const particles = new ParticlePool();
    soundEngine.resetCursor();
    // Multiplayer opens on a held countdown; the host's status messages keep guests in step
    setHold(
      isMultiplayer
        ? { kind: "COUNTDOWN", endsAt: performance.now() + MATCH_COUNTDOWN_MS }
        : null
    );

    let rafId = 0;
    let lastTime = performance.now();
    const startTime = lastTime;
    let shakeAmp = 0;
    let hudSyncCounter = 0;
    let koCause: string | null = null;
    let lastFeedCueId = 0;
    let leftFeedBuf: HudFeedEntry[] = [];
    let rightFeedBuf: HudFeedEntry[] = [];

    const ingestFeedCues = (snap: SimSnapshot) => {
      const localC =
        localCreatureId !== undefined
          ? snap.creatures.find((c) => c.id === localCreatureId)
          : snap.creatures[0];
      const resolvedLocalId = localC?.id ?? localCreatureId ?? 1;
      const nowSec = snap.tick / SIM_CONFIG.tickRate;

      for (let i = 0; i < snap.cues.length; i++) {
        const cue = snap.cues[i];
        if (cue.id <= lastFeedCueId) continue;
        lastFeedCueId = cue.id;
        const parsed = classifyCueForFeed(cue, snap, resolvedLocalId);
        if (!parsed) continue;
        const targetBuf = parsed.side === "LEFT" ? leftFeedBuf : rightFeedBuf;
        // Deduplicate identical consecutive alerts within 0.55s
        const duplicate = targetBuf.some(
          (e) =>
            e.text === parsed.text &&
            e.subjectTag === parsed.subjectTag &&
            nowSec - e.createdAtSec < 0.55
        );
        if (duplicate) continue;
        targetBuf.push({
          ...parsed,
          id: cue.id,
          createdAtSec: nowSec,
        });
        if (targetBuf.length > FEED_MAX_PER_SIDE) {
          targetBuf.shift();
        }
      }
    };

    const syncHud = (snap: SimSnapshot) => {
      const localC =
        localCreatureId !== undefined
          ? snap.creatures.find((c) => c.id === localCreatureId)
          : snap.creatures[0];
      const resolvedLocalId = localC?.id ?? localCreatureId ?? 1;
      const nowSec = snap.tick / SIM_CONFIG.tickRate;

      leftFeedBuf = leftFeedBuf.filter((e) => nowSec - e.createdAtSec < FEED_LINGER_SEC);
      rightFeedBuf = rightFeedBuf.filter((e) => nowSec - e.createdAtSec < FEED_LINGER_SEC);

      const anchoredIds = new Set<number>();
      for (let i = 0; i < snap.tethers.length; i++) {
        const t = snap.tethers[i];
        if (t.anchorWorldX !== undefined) {
          anchoredIds.add(t.sourceCreatureId);
        }
      }

      const playerIntact = localC
        ? localC.organs.filter((o) => !o.severed).length
        : 0;
      const bossEntity = snap.creatures.find(
        (c) => !c.isClone && (c.isBoss || (snap.bossCreatureId !== null && c.id === snap.bossCreatureId))
      );
      const nonSelfNonBoss = snap.creatures.filter(
        (o) => !o.isClone && o.id !== localC?.id && o.id !== bossEntity?.id
      );
      const allyEntities = localC
        ? nonSelfNonBoss.filter((o) => areCreaturesAllied(localC, o))
        : [];
      const enemyEntities = localC
        ? nonSelfNonBoss.filter((o) => !areCreaturesAllied(localC, o))
        : nonSelfNonBoss;

      const opps = enemyEntities.map((o) => ({
        id: o.id,
        name: o.name,
        color: o.color,
        hp: o.hp,
        maxHp: o.maxHp,
        alive: o.alive,
        intactLimbs: o.organs.filter((org) => !org.severed).length,
        totalLimbs: o.organs.length,
        graftCount: o.graftCount ?? 0,
        biomassUsed: computeTotalBiomass(o.organs.map((org) => org.node)),
        supercharged: o.superchargeTicks > 0,
        apexSurged: o.apexSurgeTicks > 0,
        slipstream: o.slipstreamTicks > 0,
        disrupted: o.hydroDisruptTicks > 0,
        staggered: o.turnStaggerTicks > 0,
        anchored: anchoredIds.has(o.id),
      }));
      const alliesHud = allyEntities.map((a) => ({
        id: a.id,
        name: a.name,
        color: a.color,
        hp: a.hp,
        maxHp: a.maxHp,
        alive: a.alive,
        intactLimbs: a.organs.filter((org) => !org.severed).length,
        totalLimbs: a.organs.length,
      }));
      const bossHud = bossEntity
        ? {
            id: bossEntity.id,
            name: bossEntity.name,
            color: bossEntity.color,
            hp: bossEntity.hp,
            maxHp: bossEntity.maxHp,
            alive: bossEntity.alive,
            phase: bossEntity.bossPhase ?? 1,
            intactLimbs: bossEntity.organs.filter((org) => !org.severed).length,
            totalLimbs: bossEntity.organs.length,
          }
        : null;
      const activeBlooms = snap.biomassBlooms;
      const winnerCreature =
        snap.winnerId && snap.winnerId !== "DRAW"
          ? snap.creatures.find((c) => c.blueprintId === snap.winnerId && !c.isClone)
          : null;

      setHud({
        tick: snap.tick,
        winnerId: snap.winnerId,
        winnerTeamId: snap.winnerTeamId ?? null,
        winnerName: winnerCreature?.name ?? null,
        winnerColor: winnerCreature?.color ?? null,
        localCreatureIdResolved: resolvedLocalId,
        localTeamId: localC?.teamId ?? 0,
        liveGraftEnabled: Boolean(snap.liveGraftEnabled),
        liveGraftBiomassCap: snap.liveGraftBiomassCap ?? SIM_CONFIG.liveGraftBiomassCap,
        playerBiomassUsed: localC
          ? computeTotalBiomass(localC.organs.map((org) => org.node))
          : 0,
        playerGraftCount: localC?.graftCount ?? 0,
        playerHp: localC?.hp ?? 0,
        playerMaxHp: localC?.maxHp ?? SIM_CONFIG.coreMaxHp,
        playerAlive: localC?.alive ?? false,
        playerIntactLimbs: playerIntact,
        playerTotalLimbs: localC?.organs.length ?? 0,
        playerOrgans: (localC?.organs ?? []).map((o) => {
          const spec = ORGAN_SPECS[o.node.organId];
          const isDisabled = o.disabledTicks > 0;
          let cooldownFrac = 0;
          let cooldownSec = 0;
          if (!o.severed) {
            if (isDisabled) {
              cooldownFrac = Math.min(1, o.disabledTicks / 360);
              cooldownSec = o.disabledTicks / SIM_CONFIG.tickRate;
            } else if (o.cooldownTicks > 0) {
              const denom = Math.max(1, o.maxCooldownTicks || spec.cooldownTicks || 60);
              cooldownFrac = Math.min(1, o.cooldownTicks / denom);
              cooldownSec = o.cooldownTicks / SIM_CONFIG.tickRate;
            }
          }
          return {
            nodeId: o.node.nodeId,
            organId: o.node.organId,
            label: spec.shortLabel,
            color: spec.accentColor,
            severed: o.severed,
            damaged:
              !o.severed &&
              o.maxHp > 0 &&
              o.hp / o.maxHp < SIM_CONFIG.limbDamagedVisualThreshold,
            disabled: isDisabled,
            cooldownFrac,
            cooldownSec,
            voltaicCharge:
              o.node.organId === "VOLTAIC_NODE"
                ? Math.round(o.voltaicCharge ?? 0)
                : undefined,
          };
        }),
        playerSuperchargeSec: localC ? localC.superchargeTicks / SIM_CONFIG.tickRate : 0,
        playerApexSurgeSec: localC ? localC.apexSurgeTicks / SIM_CONFIG.tickRate : 0,
        playerSlipstreamSec: localC ? localC.slipstreamTicks / SIM_CONFIG.tickRate : 0,
        playerDisruptSec: localC ? localC.hydroDisruptTicks / SIM_CONFIG.tickRate : 0,
        playerStaggerSec: localC ? localC.turnStaggerTicks / SIM_CONFIG.tickRate : 0,
        playerAnchored: localC ? anchoredIds.has(localC.id) : false,
        activeBloomCount: activeBlooms.length,
        apexBloomActive: activeBlooms.some((b) => b.isApex),
        boss: bossHud,
        allies: alliesHud,
        opponents: opps,
        leftFeed: leftFeedBuf.slice(),
        rightFeed: rightFeedBuf.slice(),
        koCause,
        nemesisOrganId: snap.playerNemesisOrganId ?? null,
        nemesisDamage: snap.playerNemesisDamage ?? 0,
        matchStatsByCreatureId: snap.matchStatsByCreatureId,
      });
    };

    const resolveKoCause = (snap: SimSnapshot): string => {
      if (snap.winnerId === "DRAW") return "Mutual Abyssal Annihilation";
      const localC =
        localCreatureId !== undefined
          ? snap.creatures.find((c) => c.id === localCreatureId)
          : snap.creatures[0];
      if (snap.winnerTeamId !== null && snap.winnerTeamId !== undefined && (localC?.teamId ?? 0) > 0) {
        if (snap.winnerTeamId === localC!.teamId) {
          return "Abyssal Sovereign Slain by the Hunter Pack";
        }
        return "All Hunters Neutralized by the Abyssal Sovereign";
      }
      const winnerC = snap.creatures.find((c) => c.blueprintId === snap.winnerId && !c.isClone);
      if (snap.winnerId === simPropsRef.current.activeLocalBlueprint.id) {
        return isMultiplayer
          ? "All Rival Predators Neutralized"
          : "Rival Organism Neutralized";
      }
      return winnerC
        ? `${winnerC.name} Claimed the Abyss`
        : "Your Organism Core Breached";
    };

    const isLiveGraftMode = mode === "LIVE_GRAFT_PIT";
    const modeSimOptions = {
      seed,
      mapId: pickArenaMapForSeed(seed),
      enableArenaToys,
      enableBlooms,
      arenaRadius: isLiveGraftMode ? SIM_CONFIG.liveGraftArenaRadius : undefined,
      currentStartRadius: isLiveGraftMode ? SIM_CONFIG.liveGraftCurrentStart : undefined,
      liveGraftEnabled: isLiveGraftMode,
      liveGraftBiomassCap: SIM_CONFIG.liveGraftBiomassCap,
    };

    // =========================================================================
    // PATH A: MULTIPLAYER GUEST (Input Sender + Snapshot Unpacker & Interpolator)
    // =========================================================================
    if (isMultiplayer && !isHost && netManager && hostPeerId && localCreatureId !== undefined) {
      const unpacker = new SnapshotUnpacker();
      const buffer: BufferedSnapshot[] = [];
      let latestRawSnap: SimSnapshot | null = null;
      let cameraInitialized = false;
      let lastInputSentAt = 0;
      let lastSentSnapshot: ControlInput | null = null;

      // Build an initial preview snapshot so canvas renders immediately and unpacker
      // already has full creature metadata even before the first keyframe arrives
      const previewSim = new ArenaSimulation(
        (simPropsRef.current.multiplayerSpawns ?? []).map((s) => ({
          blueprint: s.blueprint,
          isPlayer: s.creatureId === localCreatureId,
          isHuman: s.isHuman,
          peerId: s.peerId,
          teamId: s.teamId,
          isBoss: s.isBoss,
          bossScale: s.bossScale,
          maxHpOverride: s.maxHpOverride,
          coreMassOverride: s.coreMassOverride,
        })),
        modeSimOptions
      );
      let renderSnap: SimSnapshot = previewSim.getSnapshot();
      unpacker.seedMetaFromSnapshot(renderSnap);
      const initLocal = renderSnap.creatures.find((c) => c.id === localCreatureId);
      cameraRef.current = {
        x: initLocal?.x ?? 0,
        y: initLocal?.y ?? 0,
        zoom: 0.9,
      };
      syncHud(renderSnap);

      let heldAtTick: number | null = 0;
      let lastStatusN = 0;
      if (incomingStatusHandlerRef) {
        incomingStatusHandlerRef.current = (incomingMatchId, status) => {
          if (incomingMatchId !== matchId || status.n <= lastStatusN) return;
          lastStatusN = status.n;
          if (status.kind === "LIVE") {
            heldAtTick = null;
            setHold(null);
            return;
          }
          heldAtTick = status.tick;
          setHold({
            kind: status.kind,
            endsAt: performance.now() + status.remainingMs - pingMsRef.current / 2,
            resuming: status.resuming,
            waitingFor: status.waitingFor,
          });
        };
      }

      if (incomingSnapshotHandlerRef) {
        incomingSnapshotHandlerRef.current = (incomingMatchId, packed) => {
          if (matchId && incomingMatchId !== matchId) return;
          const unpacked = unpacker.unpack(packed);
          if (!unpacked) return;

          const now = performance.now();
          if (latestRawSnap && unpacked.tick < latestRawSnap.tick) {
            return;
          }
          latestRawSnap = unpacked;
          if (heldAtTick !== null && (unpacked.tick > heldAtTick || unpacked.winnerId !== null)) {
            heldAtTick = null;
            setHold(null);
          }
          buffer.push({ recvTime: now, snap: unpacked });
          if (buffer.length > 8) buffer.shift();

          if (!cameraInitialized) {
            const lc = unpacked.creatures.find((c) => c.id === localCreatureId);
            if (lc) {
              cameraRef.current = { x: lc.x, y: lc.y, zoom: 0.9 };
              cameraInitialized = true;
            }
          }

          particles.ingestSnapshot(unpacked, localCreatureId);
          ingestFeedCues(unpacked);
          soundEngine.processSnapshot(unpacked);
          shakeAmp = applyCueShake(unpacked.cues, shakeAmp);

          if (unpacked.winnerId !== null && !koCause) {
            koCause = resolveKoCause(unpacked);
            syncHud(unpacked);
            if (matchId) {
              const localNem =
                localCreatureId !== undefined
                  ? unpacked.nemesisByCreatureId?.[localCreatureId]
                  : undefined;
              simPropsRef.current.onMpMatchEnd?.({
                matchId,
                winnerBlueprintId: unpacked.winnerId,
                eliminationOrder: unpacked.eliminationOrder,
                nemesisOrganId: localNem?.organId ?? unpacked.playerNemesisOrganId ?? null,
                nemesisDamage: localNem?.damage ?? unpacked.playerNemesisDamage ?? 0,
              });
            }
          }
        };
      }

      const sendLocalInputIfNeeded = (now: number) => {
        const cur = inputRef.current;
        const prev = lastSentSnapshot;
        const edgeChanged =
          !prev ||
          prev.boost !== cur.boost ||
          prev.firePrimary !== cur.firePrimary ||
          prev.scheme !== cur.scheme;
        const moveChanged =
          !prev ||
          Math.abs(prev.moveX - cur.moveX) > 0.02 ||
          Math.abs(prev.moveY - cur.moveY) > 0.02 ||
          Math.abs(prev.throttle - cur.throttle) > 0.02 ||
          Math.abs(prev.turn - cur.turn) > 0.02;
        const aimChanged =
          cur.hasAimTarget &&
          (!prev ||
            !prev.hasAimTarget ||
            Math.hypot(
              (cur.aimWorldX ?? 0) - (prev.aimWorldX ?? 0),
              (cur.aimWorldY ?? 0) - (prev.aimWorldY ?? 0)
            ) > 4);
        const elapsed = now - lastInputSentAt;

        if (edgeChanged || ((moveChanged || aimChanged) && elapsed >= 20) || elapsed >= 150) {
          netManager.sendInput(hostPeerId, localCreatureId, cur);
          lastSentSnapshot = { ...cur };
          lastInputSentAt = now;
        }
      };

      // The render loop stops when this tab is hidden, so release held keys on the host right away
      const sendInputOnLeave = () => {
        setTimeout(() => netManager.sendInput(hostPeerId, localCreatureId, inputRef.current), 0);
      };
      window.addEventListener("blur", sendInputOnLeave);

      const guestLoop = (now: number) => {
        const frameDt = Math.min(0.05, (now - lastTime) / 1000);
        lastTime = now;

        const rect = canvas.getBoundingClientRect();
        if (
          controlSchemeRef.current === "MOUSE_AIM" &&
          pointerScreenRef.current &&
          rect.width > 0 &&
          rect.height > 0
        ) {
          const worldPt = screenToWorld(
            pointerScreenRef.current.x,
            pointerScreenRef.current.y,
            rect.width,
            rect.height,
            renderSnap.arenaRadius,
            false,
            cameraRef.current
          );
          aimWorldRef.current = worldPt;
          setMouseWorldAim(worldPt.x, worldPt.y);
        } else if (controlSchemeRef.current !== "MOUSE_AIM") {
          aimWorldRef.current = null;
        }

        if (latestRawSnap === null || latestRawSnap.winnerId === null) {
          sendLocalInputIfNeeded(now);
        }

        // Compute interpolated snapshot over ~58ms render delay (with capped velocity extrapolation)
        if (buffer.length >= 2) {
          const renderTime = now - 58;
          let prevEntry = buffer[0];
          let nextEntry = buffer[buffer.length - 1];

          if (renderTime <= buffer[0].recvTime) {
            renderSnap = buffer[0].snap;
          } else if (renderTime >= nextEntry.recvTime) {
            const extrapSec = Math.min(0.065, (renderTime - nextEntry.recvTime) / 1000);
            const secondLast = buffer[buffer.length - 2];
            renderSnap = interpolateSnapshots(secondLast.snap, nextEntry.snap, 1, extrapSec);
          } else {
            for (let i = 0; i < buffer.length - 1; i++) {
              if (buffer[i].recvTime <= renderTime && renderTime <= buffer[i + 1].recvTime) {
                prevEntry = buffer[i];
                nextEntry = buffer[i + 1];
                break;
              }
            }
            const span = Math.max(1, nextEntry.recvTime - prevEntry.recvTime);
            const alpha = (renderTime - prevEntry.recvTime) / span;
            renderSnap = interpolateSnapshots(prevEntry.snap, nextEntry.snap, alpha, 0);
          }
        } else if (buffer.length === 1) {
          renderSnap = buffer[0].snap;
        }

        particles.update(frameDt);
        shakeAmp = Math.max(0, shakeAmp * Math.pow(0.84, frameDt * 60));

        cameraRef.current = updateFollowCamera(
          cameraRef.current,
          renderSnap,
          controlSchemeRef.current === "MOUSE_AIM" ? aimWorldRef.current : null,
          frameDt,
          false,
          localCreatureId
        );

        hudSyncCounter++;
        if (hudSyncCounter % 4 === 0 && latestRawSnap && latestRawSnap.winnerId === null) {
          syncHud(latestRawSnap);
        }

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        if (rect.width > 0 && rect.height > 0) {
          const tw = Math.round(rect.width * dpr);
          const th = Math.round(rect.height * dpr);
          if (canvas.width !== tw || canvas.height !== th) {
            canvas.width = tw;
            canvas.height = th;
          }
          ctx.save();
          ctx.scale(dpr, dpr);
          renderArenaSnapshot(ctx, renderSnap, particles, {
            width: rect.width,
            height: rect.height,
            timeSec: (now - startTime) / 1000,
            camera: cameraRef.current,
            shakeAmp,
            showCallouts: showCalloutsRef.current,
            aimWorld:
              controlSchemeRef.current === "MOUSE_AIM" ? aimWorldRef.current : null,
            localCreatureId,
          });
          ctx.restore();
        }

        rafId = requestAnimationFrame(guestLoop);
      };

      rafId = requestAnimationFrame(guestLoop);
      return () => {
        cancelAnimationFrame(rafId);
        window.removeEventListener("blur", sendInputOnLeave);
        if (incomingStatusHandlerRef) {
          incomingStatusHandlerRef.current = null;
        }
        if (incomingSnapshotHandlerRef) {
          incomingSnapshotHandlerRef.current = null;
        }
      };
    }

    // =========================================================================
    // PATH B: SINGLE-PLAYER OR MULTIPLAYER HOST (Authoritative 60 Hz Simulation)
    // =========================================================================
    const currentProps = simPropsRef.current;
    const spawnSpecs: CreatureSpawnSpec[] =
      isMultiplayer && currentProps.multiplayerSpawns
        ? currentProps.multiplayerSpawns.map((s) => ({
            blueprint: s.blueprint,
            isPlayer: s.creatureId === localCreatureId,
            isHuman: s.isHuman,
            peerId: s.peerId,
            teamId: s.teamId,
            isBoss: s.isBoss,
            bossScale: s.bossScale,
            maxHpOverride: s.maxHpOverride,
            coreMassOverride: s.coreMassOverride,
          }))
        : currentProps.soloSpawns && currentProps.soloSpawns.length > 0
        ? currentProps.soloSpawns
        : [
            { blueprint: currentProps.playerBlueprint, isPlayer: true, isHuman: true },
            ...currentProps.opponentBlueprints.map((bp) => ({
              blueprint: bp,
              isPlayer: false,
              isHuman: false,
            })),
          ];

    const sim = new ArenaSimulation(spawnSpecs, modeSimOptions);

    const packer = isMultiplayer ? new SnapshotPacker() : null;
    const pendingBroadcastCues: SimEventCue[] = [];
    let ticksSinceBroadcast = 0;
    let winnerBroadcastsRemaining = 0;

    const remotePeerIds =
      isMultiplayer && currentProps.multiplayerSpawns
        ? currentProps.multiplayerSpawns
            .filter((s) => s.isHuman && s.peerId && s.peerId !== localPeerId)
            .map((s) => s.peerId!)
        : [];

    let acc = 0;
    let latestSnap: SimSnapshot = sim.getSnapshot();

    const p0 =
      localCreatureId !== undefined
        ? latestSnap.creatures.find((c) => c.id === localCreatureId)
        : latestSnap.creatures[0];
    cameraRef.current = {
      x: p0?.x ?? -SIM_CONFIG.duelSpawnDistance,
      y: p0?.y ?? 0,
      zoom: 0.9,
    };

    syncHud(latestSnap);

    // Immediately send tick-0 keyframe snapshot so guests snap to live match instantly
    if (isMultiplayer && isHost && netManager && packer && matchId && remotePeerIds.length > 0) {
      const initPacked = packer.pack(latestSnap, [], true);
      netManager.sendSnapshot(matchId, initPacked, remotePeerIds);
    }

    // Host-side match hold: opening countdown, and a duel's pause while a player reconnects
    let countdownMs = isMultiplayer ? MATCH_COUNTDOWN_MS : 0;
    let resuming = false;
    let droppedCount = 0;
    let statusN = 0;
    let lastStatusAt = -Infinity;
    let lastStatusKind: MatchHoldStatus["kind"] | null = null;
    const forfeitedNames: string[] = [];

    let lastFrameAt = performance.now();

    const updateHold = (now: number, frameDt: number): boolean => {
      if (!isMultiplayer || !netManager || !matchId) return false;
      const isDuel = spawnSpecs.length === 2;

      for (const peerId of forfeitsRef?.current ?? []) {
        const entry = currentProps.multiplayerSpawns?.find((s) => s.peerId === peerId);
        if (!entry || latestSnap.winnerId !== null) continue;
        sim.forfeitCreature(entry.creatureId);
        forfeitedNames.push(entry.name);
        if (isDuel) countdownMs = 0;
      }
      forfeitsRef?.current.clear();

      const dropped = remotePeerIds.flatMap((id) => dropsRef?.current.get(id) ?? []);
      const someoneReturned = dropped.length < droppedCount;
      droppedCount = dropped.length;

      if (latestSnap.winnerId !== null) {
        // A player who refreshed on the results screen needs the final snapshot again
        if (someoneReturned) winnerBroadcastsRemaining = 40;
        return false;
      }

      const paused = isDuel && dropped.length > 0;
      if (paused) {
        countdownMs = MATCH_COUNTDOWN_MS;
        resuming = latestSnap.tick > 0;
      } else if (lastStatusKind === "COUNTDOWN") {
        countdownMs = Math.max(0, countdownMs - frameDt * 1000);
      }

      const kind = paused ? "PAUSED" : countdownMs > 0 ? "COUNTDOWN" : "LIVE";
      if (
        kind !== lastStatusKind ||
        (kind !== "LIVE" && now - lastStatusAt >= HOLD_STATUS_EVERY_MS)
      ) {
        lastStatusKind = kind;
        lastStatusAt = now;
        const remainingMs = paused
          ? Math.max(0, dropped[0].deadline - performance.now())
          : countdownMs;
        const waitingFor = paused ? dropped[0].name : undefined;
        netManager.sendControl({
          type: "matchStatus",
          matchId,
          status: { n: ++statusN, kind, tick: latestSnap.tick, remainingMs, resuming, waitingFor },
        });
        setHold(
          kind === "LIVE"
            ? null
            : { kind, endsAt: performance.now() + remainingMs, resuming, waitingFor }
        );
        if (kind !== "LIVE" && packer && remotePeerIds.length > 0) {
          // Full keyframe, so a player who just refreshed sees the held match
          netManager.sendSnapshot(matchId, packer.pack(latestSnap, [], true), remotePeerIds);
        }
      }
      return kind !== "LIVE";
    };

    const advance = (now: number) => {
      const frameDt = Math.max(0, Math.min(0.05, (now - lastTime) / 1000));
      lastTime = now;

      const rect = canvas.getBoundingClientRect();
      const held = updateHold(now, frameDt);

      if (
        controlSchemeRef.current === "MOUSE_AIM" &&
        pointerScreenRef.current &&
        rect.width > 0 &&
        rect.height > 0
      ) {
        const worldPt = screenToWorld(
          pointerScreenRef.current.x,
          pointerScreenRef.current.y,
          rect.width,
          rect.height,
          latestSnap.arenaRadius,
          false,
          cameraRef.current
        );
        aimWorldRef.current = worldPt;
        setMouseWorldAim(worldPt.x, worldPt.y);
      } else if (controlSchemeRef.current !== "MOUSE_AIM") {
        aimWorldRef.current = null;
      }

      if (!pausedRef.current) {
        if (!held) acc += frameDt;
        while (acc >= SIM_CONFIG.dt) {
          if (latestSnap.winnerId === null) {
            const inputs: Record<number, ControlInput> = {};
            for (const c of sim.creatures) {
              const isLocalCreature =
                localCreatureId !== undefined ? c.id === localCreatureId : c.isPlayer;
              if (isLocalCreature) {
                inputs[c.id] = inputRef.current;
              } else if (c.isHuman) {
                inputs[c.id] = remoteInputsRef?.current[c.id] ?? EMPTY_INPUT;
              } else if (!c.isClone) {
                inputs[c.id] = computeBotInput(c, latestSnap);
              }
            }

            latestSnap = sim.step(inputs);
            particles.ingestSnapshot(latestSnap, localCreatureId);
            ingestFeedCues(latestSnap);
            soundEngine.processSnapshot(latestSnap);
            shakeAmp = applyCueShake(latestSnap.cues, shakeAmp);

            if (isMultiplayer && isHost && netManager && packer && matchId) {
              for (let i = 0; i < latestSnap.cues.length; i++) {
                pendingBroadcastCues.push(latestSnap.cues[i]);
              }
              ticksSinceBroadcast++;
              const allDirect = netManager.areAllRemotePeersDirect(remotePeerIds);
              // 30 Hz (every 2 ticks) over direct BC/RTC; 20 Hz (every 3 ticks) if any peer is MQTT-relay-only
              const broadcastEvery = allDirect ? 2 : 3;
              const matchJustEnded = latestSnap.winnerId !== null;
              if (matchJustEnded) {
                winnerBroadcastsRemaining = 2;
              }

              if (
                remotePeerIds.length > 0 &&
                (latestSnap.tick === 1 ||
                  ticksSinceBroadcast >= broadcastEvery ||
                  matchJustEnded)
              ) {
                const packed = packer.pack(latestSnap, pendingBroadcastCues, matchJustEnded);
                pendingBroadcastCues.length = 0;
                ticksSinceBroadcast = 0;
                netManager.sendSnapshot(matchId, packed, remotePeerIds);
              }
            }

            if (latestSnap.winnerId !== null && !koCause) {
              koCause =
                forfeitedNames.length > 0
                  ? `${forfeitedNames.join(", ")} left the match · Win by forfeit`
                  : resolveKoCause(latestSnap);
              syncHud(latestSnap);
              if (isMultiplayer && matchId) {
                const localNem =
                  localCreatureId !== undefined
                    ? latestSnap.nemesisByCreatureId?.[localCreatureId]
                    : undefined;
                const survivorHpFracByBlueprintId: Record<string, number> = {};
                for (const c of latestSnap.creatures) {
                  if (!c.isClone && c.alive) {
                    survivorHpFracByBlueprintId[c.blueprintId] =
                      c.maxHp > 0 ? c.hp / c.maxHp : 0;
                  }
                }
                simPropsRef.current.onMpMatchEnd?.({
                  matchId,
                  winnerBlueprintId: latestSnap.winnerId,
                  eliminationOrder: latestSnap.eliminationOrder,
                  survivorHpFracByBlueprintId,
                  nemesisOrganId: localNem?.organId ?? latestSnap.playerNemesisOrganId ?? null,
                  nemesisDamage: localNem?.damage ?? latestSnap.playerNemesisDamage ?? 0,
                });
              }
            }
          } else if (
            winnerBroadcastsRemaining > 0 &&
            isMultiplayer &&
            isHost &&
            netManager &&
            packer &&
            matchId &&
            remotePeerIds.length > 0
          ) {
            ticksSinceBroadcast++;
            if (ticksSinceBroadcast >= 6) {
              ticksSinceBroadcast = 0;
              winnerBroadcastsRemaining--;
              const packed = packer.pack(latestSnap, [], true);
              netManager.sendSnapshot(matchId, packed, remotePeerIds);
            }
          }
          acc -= SIM_CONFIG.dt;
        }

        particles.update(frameDt);
        shakeAmp = Math.max(0, shakeAmp * Math.pow(0.84, frameDt * 60));

        cameraRef.current = updateFollowCamera(
          cameraRef.current,
          latestSnap,
          controlSchemeRef.current === "MOUSE_AIM" ? aimWorldRef.current : null,
          frameDt,
          false,
          localCreatureId
        );

        hudSyncCounter++;
        if (hudSyncCounter % 4 === 0 && latestSnap.winnerId === null) {
          syncHud(latestSnap);
        }
      }
    };

    const hostLoop = (now: number) => {
      lastFrameAt = now;
      advance(now);

      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (rect.width > 0 && rect.height > 0) {
        const tw = Math.round(rect.width * dpr);
        const th = Math.round(rect.height * dpr);
        if (canvas.width !== tw || canvas.height !== th) {
          canvas.width = tw;
          canvas.height = th;
        }
        ctx.save();
        ctx.scale(dpr, dpr);
        renderArenaSnapshot(ctx, latestSnap, particles, {
          width: rect.width,
          height: rect.height,
          timeSec: (now - startTime) / 1000,
          camera: cameraRef.current,
          shakeAmp,
          showCallouts: showCalloutsRef.current,
          aimWorld:
            controlSchemeRef.current === "MOUSE_AIM" ? aimWorldRef.current : null,
          localCreatureId,
        });
        ctx.restore();
      }

      rafId = requestAnimationFrame(hostLoop);
    };

    rafId = requestAnimationFrame(hostLoop);
    // Browsers stop animation frames in hidden tabs; guests still need a running host
    const stopTicker = isMultiplayer
      ? startBackgroundTicker(() => {
          const now = performance.now();
          if (now - lastFrameAt > 100) advance(now);
        })
      : null;
    return () => {
      cancelAnimationFrame(rafId);
      stopTicker?.();
    };
  }, [
    spawnsKey,
    seed,
    inputRef,
    setMouseWorldAim,
    isMultiplayer,
    isHost,
    netManager,
    localPeerId,
    hostPeerId,
    localCreatureId,
    matchId,
    enableArenaToys,
    enableBlooms,
    remoteInputsRef,
    incomingSnapshotHandlerRef,
    incomingStatusHandlerRef,
    dropsRef,
    forfeitsRef,
  ]);

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    pointerScreenRef.current = { x: sx, y: sy };
    if (controlScheme === "MOUSE_AIM" && rect.width > 0 && rect.height > 0) {
      const worldPt = screenToWorld(
        sx,
        sy,
        rect.width,
        rect.height,
        SIM_CONFIG.arenaRadius,
        false,
        cameraRef.current
      );
      aimWorldRef.current = worldPt;
      setMouseWorldAim(worldPt.x, worldPt.y);
    }
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    soundEngine.unlock();
    handleCanvasPointerMove(e);
    if (e.button === 0) {
      setMouseButtons(true, undefined);
    } else if (e.button === 2) {
      setMouseButtons(undefined, true);
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button === 0) {
      setMouseButtons(false, undefined);
    } else if (e.button === 2) {
      setMouseButtons(undefined, false);
    }
  };

  const elapsedSec = hud.tick / SIM_CONFIG.tickRate;
  const apexStartsIn = Math.max(
    0,
    (SIM_CONFIG.apexBloomSpawnTick - hud.tick) / SIM_CONFIG.tickRate
  );
  const apexPassed = hud.tick >= SIM_CONFIG.apexBloomSpawnTick;

  const matchEnded = hud.winnerId !== null;
  const playerWon =
    hud.winnerTeamId !== null && hud.localTeamId > 0
      ? hud.winnerTeamId === hud.localTeamId
      : hud.winnerId === activeLocalBlueprint.id;
  const isDraw = hud.winnerId === "DRAW";
  const isGauntletFinalWin = !isMultiplayer && mode === "GAUNTLET" && playerWon && roundIndex >= 4;

  const hasBoostOrgan =
    activeLocalBlueprint.organs.some(
      (o) => o.organId === "JET_FLAGELLA" || o.organId === "BUMPER_SAC"
    ) || (activeLocalBlueprint.mutations ?? []).includes("GRAVITY_STOMACH");
  const hasFireOrgan = activeLocalBlueprint.organs.some(
    (o) =>
      o.organId === "HARPOON_TENDRIL" ||
      o.organId === "RECOIL_SPITTER" ||
      o.organId === "VOLATILE_BLISTER" ||
      o.organId === "BIO_ANCHOR" ||
      o.organId === "INK_VENT"
  );

  const playerHpPct = Math.max(0, Math.min(100, (hud.playerHp / hud.playerMaxHp) * 100));
  const lowHpDanger = hud.playerAlive && playerHpPct < 30;
  const isSpectating = isMultiplayer && !hud.playerAlive && !matchEnded;

  return (
    <div className="relative h-screen w-screen bg-[#040b12] overflow-hidden select-none">
      {/* 100% Fullscreen Open-Water 2D Physics Canvas */}
      <canvas
        ref={canvasRef}
        onPointerMove={handleCanvasPointerMove}
        onPointerDown={handleCanvasPointerDown}
        onPointerUp={handleCanvasPointerUp}
        onPointerLeave={() => {
          pointerScreenRef.current = null;
        }}
        onContextMenu={(e) => e.preventDefault()}
        className={`w-full h-full block ${
          controlScheme === "MOUSE_AIM" ? "cursor-crosshair" : "cursor-default"
        }`}
      />

      {/* Diegetic Low-HP Crimson Danger Vignette */}
      <div
        className="absolute inset-0 pointer-events-none transition-opacity duration-300"
        style={{
          opacity: lowHpDanger ? 0.65 : 0,
          background:
            "radial-gradient(circle at center, transparent 58%, rgba(190, 18, 60, 0.42) 100%)",
        }}
      />

      {/* Opening Hunt Banner (Fades cleanly in 1.1s, never blocks clicks) */}
      {hold && !matchEnded && multiplayerSpawns && (
        <MatchHoldOverlay
          hold={hold}
          spawns={multiplayerSpawns}
          localCreatureId={localCreatureId}
        />
      )}

      {!hold && !matchEnded && elapsedSec < 1.3 && (
        <div
          key={spawnsKey}
          className="absolute inset-0 flex items-center justify-center pointer-events-none z-10"
        >
          <div className="animate-hunt-banner text-center">
            <div className="text-xs font-mono tracking-[0.26em] text-cyan-300/90 uppercase">
              {mode === "LEVIATHAN_HUNT"
                ? "Co-op Boss Raid · Abyssal Sovereign"
                : mode === "LIVE_GRAFT_PIT"
                ? "Live-Graft Pit · Scavenge & Evolve"
                : isMultiplayer
                ? draftSeries
                  ? `Draft Round ${draftSeries.roundIndex + 1} of ${draftSeries.totalRounds}`
                  : (multiplayerSpawns?.length ?? 2) <= 2
                  ? "Multiplayer 1v1 Duel"
                  : `Multiplayer ${multiplayerSpawns?.length}-Way FFA`
                : mode === "GAUNTLET"
                ? `Round ${roundIndex + 1} of 5`
                : mode === "CHAOS_PIT"
                ? "4-Way Abyssal FFA"
                : "Open-Water Duel"}
            </div>
            <div className="font-display font-extrabold text-5xl tracking-wider text-slate-50 drop-shadow-[0_4px_24px_rgba(34,211,238,0.45)]">
              {mode === "LEVIATHAN_HUNT"
                ? "RAID"
                : mode === "LIVE_GRAFT_PIT"
                ? "EVOLVE"
                : "HUNT"}
            </div>
          </div>
        </div>
      )}

      {/* Spectator Notice when eliminated early in Multiplayer FFA */}
      {isSpectating && (() => {
        const aliveSurvivors = hud.opponents.filter((o) => o.alive).length;
        return (
          <div className="absolute bottom-12 left-1/2 -translate-x-1/2 z-10 pointer-events-none flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-[#07131e]/90 border border-slate-700/80 text-xs font-mono text-slate-200 shadow-lg">
            <Eye className="w-3.5 h-3.5 text-cyan-300" />
            <span>
              Eliminated · {aliveSurvivors} Alive · Spectating Survivors
            </span>
          </div>
        );
      })()}

      {/* Top Frameless Game HUD */}
      <div className="absolute top-0 left-0 right-0 px-5 pt-4 pb-10 flex items-start justify-between gap-4 pointer-events-none bg-gradient-to-b from-[#040b12]/75 via-[#040b12]/25 to-transparent">
        {/* Player Gauge (Top-Left, anchored to localCreatureId in Multiplayer) */}
        <div className="w-72 flex flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-display font-bold text-sm text-slate-50 truncate drop-shadow">
                {activeLocalBlueprint.name}
              </span>
              {!isMultiplayer && mode === "GAUNTLET" && (
                <div className="flex items-center gap-0.5 shrink-0">
                  {Array.from({ length: SIM_CONFIG.gauntletMaxHearts }, (_, i) => (
                    <Heart
                      key={i}
                      className={`w-3.5 h-3.5 ${
                        i < gauntletHearts
                          ? "fill-rose-400 text-rose-400 drop-shadow-[0_0_6px_rgba(251,113,133,0.55)]"
                          : "text-slate-700"
                      }`}
                    />
                  ))}
                </div>
              )}
            </div>
            <span className="font-mono text-xs font-semibold tabular-nums text-slate-100 shrink-0">
              {hud.playerAlive ? (
                <>
                  {Math.ceil(hud.playerHp)}
                  <span className="text-slate-400 font-normal">/{hud.playerMaxHp}</span>
                </>
              ) : (
                <span className="text-rose-400">KO</span>
              )}
            </span>
          </div>

          {/* Fighting-Game Health Bar with Delayed Impact Drain Trail */}
          <div className="relative h-3 rounded-sm bg-slate-950/85 border border-slate-700/70 overflow-hidden shadow-[0_2px_12px_rgba(0,0,0,0.45)]">
            <div
              className="absolute inset-y-0 left-0 bg-rose-300/75 transition-[width] duration-500 ease-out"
              style={{ width: `${playerHpPct}%` }}
            />
            <div
              className="relative h-full transition-[width] duration-75"
              style={{
                width: `${playerHpPct}%`,
                backgroundColor:
                  hud.playerApexSurgeSec > 0
                    ? "#facc15"
                    : hud.playerSuperchargeSec > 0
                    ? "#38bdf8"
                    : lowHpDanger
                    ? "#f43f5e"
                    : activeLocalBlueprint.color,
              }}
            />
          </div>

          {/* Limb Integrity Pips + Active Timed Statuses */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div
              className="flex items-center gap-1"
              title={`Intact Limbs: ${hud.playerIntactLimbs}/${hud.playerTotalLimbs}`}
            >
              {Array.from({ length: hud.playerTotalLimbs }, (_, i) => (
                <span
                  key={i}
                  className={`h-1.5 rounded-full transition-all ${
                    i < hud.playerIntactLimbs
                      ? "w-3 bg-cyan-300/90"
                      : "w-2 bg-slate-800 border border-slate-700"
                  }`}
                />
              ))}
              <span className="ml-1 text-[10px] font-mono tabular-nums text-slate-400">
                {hud.playerIntactLimbs}/{hud.playerTotalLimbs}
              </span>
            </div>

            {(hud.playerApexSurgeSec > 0 ||
              hud.playerSuperchargeSec > 0 ||
              hud.playerSlipstreamSec > 0 ||
              hud.playerAnchored ||
              hud.playerDisruptSec > 0 ||
              hud.playerStaggerSec > 0) && (
              <div className="flex items-center flex-wrap justify-end gap-x-2 gap-y-0.5 text-[10.5px] font-mono font-semibold tabular-nums">
                {hud.playerApexSurgeSec > 0 && (
                  <span className="text-amber-300 flex items-center gap-0.5 drop-shadow">
                    <Sparkles className="w-3 h-3" />
                    APEX {hud.playerApexSurgeSec.toFixed(1)}s
                  </span>
                )}
                {hud.playerSuperchargeSec > 0 && (
                  <span className="text-cyan-300 drop-shadow">
                    SURGE {hud.playerSuperchargeSec.toFixed(1)}s
                  </span>
                )}
                {hud.playerSlipstreamSec > 0 && (
                  <span className="text-sky-300 drop-shadow">
                    SLIPSTREAM {hud.playerSlipstreamSec.toFixed(1)}s
                  </span>
                )}
                {hud.playerAnchored && (
                  <span className="text-teal-300 drop-shadow">ANCHORED</span>
                )}
                {hud.playerDisruptSec > 0 && (
                  <span className="text-violet-300 drop-shadow">
                    DISRUPTED {hud.playerDisruptSec.toFixed(1)}s
                  </span>
                )}
                {hud.playerStaggerSec > 0 && (
                  <span className="text-rose-300 drop-shadow">
                    STAGGER {hud.playerStaggerSec.toFixed(1)}s
                  </span>
                )}
              </div>
            )}
          </div>

          {hud.playerOrgans.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {hud.playerOrgans.map((org) => {
                const showCd = !org.severed && org.cooldownFrac > 0.02;
                const showCharge =
                  !org.severed &&
                  org.organId === "VOLTAIC_NODE" &&
                  org.voltaicCharge !== undefined;
                return (
                  <span
                    key={org.nodeId}
                    className={`relative overflow-hidden px-1.5 py-0.5 rounded text-[9.5px] font-mono tabular-nums leading-none border ${
                      org.severed
                        ? "bg-rose-950/50 border-rose-500/40 text-rose-400/75 line-through"
                        : org.disabled
                        ? "bg-amber-950/50 border-amber-500/45 text-amber-200/80"
                        : org.damaged
                        ? "bg-amber-950/60 border-amber-400/70 text-amber-200 animate-pulse"
                        : showCd
                        ? "bg-slate-950/85 border-slate-700/80 text-slate-300"
                        : "bg-slate-900/85 border-slate-700/75 text-slate-200"
                    }`}
                  >
                    {showCd && (
                      <span
                        className="absolute inset-y-0 left-0 pointer-events-none opacity-30"
                        style={{
                          width: `${Math.round(org.cooldownFrac * 100)}%`,
                          backgroundColor: org.disabled ? "#f59e0b" : org.color,
                        }}
                      />
                    )}
                    {showCharge && (org.voltaicCharge ?? 0) > 0 && (
                      <span
                        className="absolute bottom-0 left-0 h-[2px] pointer-events-none bg-sky-300"
                        style={{ width: `${Math.min(100, org.voltaicCharge ?? 0)}%` }}
                      />
                    )}
                    <span className="relative z-10 flex items-center gap-1">
                      <span>{org.label}</span>
                      {showCd && org.cooldownSec >= 0.4 && (
                        <span className="text-[8.5px] text-slate-400">
                          {org.cooldownSec.toFixed(1)}s
                        </span>
                      )}
                      {showCharge && (org.voltaicCharge ?? 0) >= 20 && (
                        <span className="text-[8.5px] text-sky-300">
                          {org.voltaicCharge}%
                        </span>
                      )}
                    </span>
                  </span>
                );
              })}
            </div>
          )}

          {/* Live-Graft Pit Biomass & Graft Growth Meter */}
          {hud.liveGraftEnabled && (
            <div className="mt-0.5 flex flex-col gap-1">
              <div className="flex items-center justify-between text-[10.5px] font-mono tabular-nums">
                <span className="text-emerald-300 font-semibold">
                  LIVE GRAFT · {hud.playerGraftCount} {hud.playerGraftCount === 1 ? "Graft" : "Grafts"}
                </span>
                <span
                  className={
                    hud.playerBiomassUsed >= hud.liveGraftBiomassCap
                      ? "text-amber-300 font-bold"
                      : "text-emerald-200 font-bold"
                  }
                >
                  {hud.playerBiomassUsed}/{hud.liveGraftBiomassCap} Bio
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-slate-950/85 border border-emerald-500/35 overflow-hidden">
                <div
                  className="h-full transition-[width] duration-200"
                  style={{
                    width: `${Math.min(
                      100,
                      (hud.playerBiomassUsed / Math.max(1, hud.liveGraftBiomassCap)) * 100
                    )}%`,
                    backgroundColor:
                      hud.playerBiomassUsed >= hud.liveGraftBiomassCap
                        ? "#fbbf24"
                        : "#34d399",
                  }}
                />
              </div>
            </div>
          )}

          {/* Allied Hunter Pack Mini-Status (Leviathan Hunt Co-op Raid) */}
          {hud.allies.length > 0 && (
            <div className="mt-1 flex flex-col gap-1">
              <div className="text-[10px] font-mono uppercase tracking-wider text-emerald-300/85">
                Allied Pack
              </div>
              <div className="flex flex-col gap-1">
                {hud.allies.map((ally) => {
                  const allyPct = Math.max(0, Math.min(100, (ally.hp / Math.max(1, ally.maxHp)) * 100));
                  return (
                    <div
                      key={ally.id}
                      className={`flex flex-col gap-0.5 transition-opacity ${
                        !ally.alive ? "opacity-40" : ""
                      }`}
                    >
                      <div className="flex items-baseline justify-between text-[10.5px]">
                        <span className="font-medium text-emerald-200 truncate">
                          {ally.name}
                        </span>
                        <span className="font-mono tabular-nums text-slate-300 shrink-0">
                          {ally.alive ? `${Math.ceil(ally.hp)}/${ally.maxHp}` : "KO"}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-sm bg-slate-950/85 border border-emerald-500/40 overflow-hidden">
                        <div
                          className="h-full transition-[width] duration-100"
                          style={{
                            width: `${allyPct}%`,
                            backgroundColor: "#34d399",
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Side-Aligned Combat Event Ticker (Player Triggers & Limb Losses) */}
          {showCallouts && !matchEnded && hud.leftFeed.length > 0 && (
            <div className="mt-1 flex flex-col items-start gap-1">
              {hud.leftFeed.map((entry) => {
                const age = Math.max(0, elapsedSec - entry.createdAtSec);
                const opacity =
                  age > FEED_LINGER_SEC - 0.75
                    ? Math.max(0, (FEED_LINGER_SEC - age) / 0.75)
                    : 1;
                return (
                  <div
                    key={entry.id}
                    style={{ opacity }}
                    className={`px-2 py-0.5 rounded-md bg-[#06111c]/82 border text-[11px] font-medium flex items-center gap-1.5 shadow-sm transition-opacity duration-150 ${
                      entry.isMajor
                        ? "border-slate-600/80 text-slate-50"
                        : "border-slate-800/80 text-slate-200"
                    }`}
                  >
                    {entry.organId ? (
                      <OrganIcon organId={entry.organId} size={13} className="shrink-0" />
                    ) : (
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: entry.accentColor }}
                      />
                    )}
                    <span style={{ color: entry.accentColor }}>{entry.text}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Center Boss Health Bar (Leviathan Hunt) + Minimal Clock & Objective Line */}
        <div className="flex flex-col items-center text-center pt-0.5">
          {hud.boss && (() => {
            const boss = hud.boss;
            const bossPct = Math.max(0, Math.min(100, (boss.hp / Math.max(1, boss.maxHp)) * 100));
            const phaseLabel =
              boss.phase === 3
                ? "Phase III · Voltaic Meltdown"
                : boss.phase === 2
                ? "Phase II · Abyssal Frenzy"
                : "Phase I · Armored Fortress";
            const phaseFill =
              boss.phase === 3 ? "#fb923c" : boss.phase === 2 ? "#f43f5e" : "#c084fc";
            return (
              <div className="w-[360px] max-w-[44vw] mb-1.5 px-3.5 py-2 rounded-xl bg-[#090d1a]/88 border border-rose-500/45 shadow-[0_8px_28px_rgba(0,0,0,0.55)]">
                <div className="flex items-baseline justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Skull className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                    <span className="font-display font-extrabold text-xs tracking-wider uppercase text-slate-50 truncate">
                      {boss.name}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] font-bold tabular-nums text-slate-100 shrink-0">
                    {boss.alive ? `${Math.ceil(boss.hp)}/${boss.maxHp}` : "SLAIN"}
                  </span>
                </div>
                <div className="mt-1 relative h-3 rounded-sm bg-slate-950/90 border border-slate-700/80 overflow-hidden">
                  <div
                    className="absolute inset-y-0 left-0 bg-amber-200/60 transition-[width] duration-500 ease-out"
                    style={{ width: `${bossPct}%` }}
                  />
                  <div
                    className="relative h-full transition-[width] duration-75"
                    style={{ width: `${bossPct}%`, backgroundColor: phaseFill }}
                  />
                  {/* Phase 3 (30%) and Phase 2 (65%) threshold dividers */}
                  <div
                    className="absolute inset-y-0 w-[1.5px] bg-slate-950/90"
                    style={{ left: `${SIM_CONFIG.bossPhase3HpFrac * 100}%` }}
                  />
                  <div
                    className="absolute inset-y-0 w-[1.5px] bg-slate-950/90"
                    style={{ left: `${SIM_CONFIG.bossPhase2HpFrac * 100}%` }}
                  />
                </div>
                <div className="mt-1 flex items-center justify-between text-[10px] font-mono tabular-nums">
                  <span
                    className={
                      boss.phase === 3
                        ? "text-orange-300 font-semibold"
                        : boss.phase === 2
                        ? "text-rose-300 font-semibold"
                        : "text-fuchsia-300"
                    }
                  >
                    {phaseLabel}
                  </span>
                  <span className="text-slate-400">
                    {boss.intactLimbs}/{boss.totalLimbs} limbs
                  </span>
                </div>
              </div>
            );
          })()}

          {isMultiplayer && draftSeries && (
            <div className="text-[10px] font-mono font-bold tracking-wider uppercase text-amber-300/95 drop-shadow">
              Draft Round {draftSeries.roundIndex + 1}/{draftSeries.totalRounds}
            </div>
          )}
          <div className="flex items-center gap-2">
            <span className="font-mono text-base font-bold tabular-nums text-slate-100 drop-shadow">
              {elapsedSec.toFixed(1)}s
            </span>
            <span
              className="px-1.5 py-0.5 rounded text-[10px] font-medium border border-slate-700/80 bg-slate-950/75 text-slate-300"
              style={{ borderColor: `${ARENA_MAPS[pickArenaMapForSeed(seed)].accentColor}55` }}
            >
              {ARENA_MAPS[pickArenaMapForSeed(seed)].name}
            </span>
          </div>
          {elapsedSec >= SIM_CONFIG.suddenDeathStartTick / SIM_CONFIG.tickRate ? (
            <div className="text-[11px] font-semibold whitespace-nowrap text-orange-400 animate-pulse drop-shadow">
              SUDDEN DEATH · RING CLOSING
            </div>
          ) : (
            enableBlooms && !hud.boss && (
              <div
                className={`text-[11px] font-medium whitespace-nowrap drop-shadow ${
                  hud.apexBloomActive
                    ? "text-amber-300 font-semibold"
                    : hud.activeBloomCount > 0
                    ? "text-cyan-300"
                    : "text-slate-400"
                }`}
              >
                {hud.apexBloomActive
                  ? "Golden Apex Bloom at Center"
                  : apexPassed
                  ? hud.activeBloomCount > 0
                    ? `${hud.activeBloomCount} Biomass Bloom${hud.activeBloomCount > 1 ? "s" : ""}`
                    : ARENA_MAPS[pickArenaMapForSeed(seed)].hasLavaRim
                    ? "Lava Rim Active"
                    : "Open Water"
                  : `Apex Bloom in ${Math.ceil(apexStartsIn)}s${
                      hud.activeBloomCount > 0 ? ` · ${hud.activeBloomCount} Active` : ""
                    }`}
              </div>
            )
          )}
        </div>

        {/* Rival Gauges + Network Indicator (MP) + Menu/Pause Button (Top-Right) */}
        <div className="flex items-start gap-2.5">
          <div
            className={`w-60 flex flex-col ${
              hud.opponents.length >= 3 ? "gap-1.5" : "gap-2"
            }`}
          >
            {hud.opponents.map((opp) => {
              const oppPct = Math.max(0, Math.min(100, (opp.hp / opp.maxHp) * 100));
              const compactRival = hud.opponents.length >= 3;
              return (
                <div
                  key={opp.id}
                  className={`flex flex-col ${compactRival ? "gap-0.5" : "gap-1"} transition-opacity ${
                    !opp.alive ? "opacity-35" : ""
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span
                      className="font-display font-bold text-xs truncate drop-shadow"
                      style={{ color: opp.color }}
                    >
                      {opp.name}
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-slate-200 shrink-0">
                      {opp.alive ? `${Math.ceil(opp.hp)}/${opp.maxHp}` : "KO"}
                    </span>
                  </div>
                  <div
                    className={`relative ${
                      compactRival ? "h-1.5" : "h-2"
                    } rounded-sm bg-slate-950/85 border border-slate-700/70 overflow-hidden`}
                  >
                    <div
                      className="absolute inset-y-0 right-0 bg-white/50 transition-[width] duration-500 ease-out"
                      style={{ width: `${oppPct}%` }}
                    />
                    <div
                      className="relative h-full ml-auto transition-[width] duration-75"
                      style={{
                        width: `${oppPct}%`,
                        backgroundColor: opp.apexSurged ? "#facc15" : opp.color,
                      }}
                    />
                  </div>
                  {opp.alive && (
                    <div className="flex items-center justify-end flex-wrap gap-x-1.5 gap-y-0.5 text-[10px] font-mono tabular-nums text-slate-400">
                      {opp.apexSurged && (
                        <span className="text-amber-300 font-semibold">APEX</span>
                      )}
                      {!opp.apexSurged && opp.supercharged && (
                        <span className="text-cyan-300 font-semibold">SURGE</span>
                      )}
                      {opp.slipstream && (
                        <span className="text-sky-300 font-semibold">SLIP</span>
                      )}
                      {opp.anchored && (
                        <span className="text-teal-300 font-semibold">ANCHOR</span>
                      )}
                      {opp.disrupted && (
                        <span className="text-violet-300 font-semibold">DISRUPT</span>
                      )}
                      {opp.staggered && (
                        <span className="text-rose-300 font-semibold">STAGGER</span>
                      )}
                      {hud.liveGraftEnabled && (
                        <span className="text-emerald-300/90">
                          {opp.biomassUsed} Bio
                        </span>
                      )}
                      <span>
                        {opp.intactLimbs}/{opp.totalLimbs} limbs
                      </span>
                    </div>
                  )}
                </div>
              );
            })}

            {/* Side-Aligned Combat Event Ticker (Rival Triggers & Limb Losses) */}
            {showCallouts && !matchEnded && hud.rightFeed.length > 0 && (
              <div className="mt-1 flex flex-col items-end gap-1">
                {hud.rightFeed.map((entry) => {
                  const age = Math.max(0, elapsedSec - entry.createdAtSec);
                  const opacity =
                    age > FEED_LINGER_SEC - 0.75
                      ? Math.max(0, (FEED_LINGER_SEC - age) / 0.75)
                      : 1;
                  return (
                    <div
                      key={entry.id}
                      style={{ opacity }}
                      className={`px-2 py-0.5 rounded-md bg-[#06111c]/82 border text-[11px] font-medium flex items-center gap-1.5 shadow-sm transition-opacity duration-150 ${
                        entry.isMajor
                          ? "border-slate-600/80 text-slate-50"
                          : "border-slate-800/80 text-slate-200"
                      }`}
                    >
                      {entry.subjectTag && (
                        <span
                          className="text-[10px] font-mono truncate max-w-[78px]"
                          style={{ color: entry.subjectColor ?? "#94a3b8" }}
                        >
                          {entry.subjectTag}
                        </span>
                      )}
                      <span style={{ color: entry.accentColor }}>{entry.text}</span>
                      {entry.organId ? (
                        <OrganIcon organId={entry.organId} size={13} className="shrink-0" />
                      ) : (
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: entry.accentColor }}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex flex-col items-end gap-1.5 shrink-0">
            <button
              onClick={() => setPaused((p) => !p)}
              title={isMultiplayer ? "Match Menu (Esc)" : "Pause (Esc)"}
              aria-label={isMultiplayer ? "Match Menu" : "Pause Game"}
              className="pointer-events-auto w-9 h-9 rounded-lg bg-[#07131e]/75 hover:bg-[#0e2234] border border-slate-700/70 text-slate-200 flex items-center justify-center transition-colors cursor-pointer"
            >
              {isMultiplayer ? (
                <Settings className="w-4 h-4" />
              ) : paused ? (
                <Play className="w-4 h-4" />
              ) : (
                <Pause className="w-4 h-4" />
              )}
            </button>

            {isMultiplayer && netDiagnostics && (
              <button
                onClick={() => setDiagOpen(true)}
                title="Open Network Diagnostics"
                className="pointer-events-auto px-2 py-1 rounded-md bg-[#07131e]/80 hover:bg-[#0e2234] border border-slate-700/70 text-[10px] font-mono tabular-nums text-slate-300 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Wifi
                  className={`w-3 h-3 ${
                    netDiagnostics.overallTransport === "BC"
                      ? "text-emerald-300"
                      : netDiagnostics.overallTransport === "RTC"
                      ? "text-cyan-300"
                      : "text-amber-300"
                  }`}
                />
                <span>{getTransportLabel(netDiagnostics.overallTransport)}</span>
                {netDiagnostics.overallPingMs !== null && (
                  <span className="text-slate-400">{netDiagnostics.overallPingMs}ms</span>
                )}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Quiet Diegetic Bottom Keycaps */}
      <div className="absolute bottom-3.5 left-1/2 -translate-x-1/2 flex items-center gap-4 text-[11px] font-mono pointer-events-none opacity-70">
        <span
          className={
            activeKeys.up || activeKeys.down || activeKeys.left || activeKeys.right
              ? "text-cyan-300 font-semibold"
              : "text-slate-400"
          }
        >
          {controlScheme === "TANK" ? "[W/S] Forward" : "[WASD] Swim"}
        </span>

        {controlScheme === "MOUSE_AIM" ? (
          <>
            <span className="text-slate-400">[Mouse] Whip</span>
            <span
              className={
                activeKeys.fire
                  ? "text-lime-300 font-semibold"
                  : hasFireOrgan
                  ? "text-slate-300"
                  : "text-slate-600"
              }
            >
              [LMB] Fire
            </span>
            <span
              className={
                activeKeys.boost
                  ? "text-amber-300 font-semibold"
                  : hasBoostOrgan
                  ? "text-slate-300"
                  : "text-slate-600"
              }
            >
              [RMB / Space] Boost
            </span>
          </>
        ) : controlScheme === "TANK" ? (
          <>
            <span
              className={
                activeKeys.left || activeKeys.right || activeKeys.rotLeft || activeKeys.rotRight
                  ? "text-cyan-300 font-semibold"
                  : "text-slate-400"
              }
            >
              [A/D] Turn
            </span>
            <span
              className={
                activeKeys.fire
                  ? "text-lime-300 font-semibold"
                  : hasFireOrgan
                  ? "text-slate-300"
                  : "text-slate-600"
              }
            >
              [LMB / J] Fire
            </span>
            <span
              className={
                activeKeys.boost
                  ? "text-amber-300 font-semibold"
                  : hasBoostOrgan
                  ? "text-slate-300"
                  : "text-slate-600"
              }
            >
              [RMB / Space] Boost
            </span>
          </>
        ) : (
          <>
            <span
              className={
                activeKeys.rotLeft || activeKeys.rotRight
                  ? "text-cyan-300 font-semibold"
                  : "text-slate-400"
              }
            >
              [Q/E] Turn
            </span>
            <span
              className={
                activeKeys.fire
                  ? "text-lime-300 font-semibold"
                  : hasFireOrgan
                  ? "text-slate-300"
                  : "text-slate-600"
              }
            >
              [J / Shift] Fire
            </span>
            <span
              className={
                activeKeys.boost
                  ? "text-amber-300 font-semibold"
                  : hasBoostOrgan
                  ? "text-slate-300"
                  : "text-slate-600"
              }
            >
              [Space] Boost
            </span>
          </>
        )}

        <span className="text-slate-500">[Esc] Menu</span>
      </div>

      {/* Pause (SP) or Non-Pausing Match Overlay (MP) */}
      {paused && !matchEnded && (
        <div className="absolute inset-0 z-30 bg-[#030910]/70 backdrop-blur-xs flex items-center justify-center p-4 animate-overlay-in">
          <div className="bg-[#091622] border border-slate-700/80 rounded-2xl p-6 w-96 shadow-2xl flex flex-col gap-5 animate-game-in">
            <div className="text-center">
              <h2 className="text-2xl font-display font-bold text-slate-50">
                {isMultiplayer ? "Match Menu" : "Paused"}
              </h2>
              {isMultiplayer && (
                <p className="mt-0.5 text-[11px] font-mono text-amber-300/90">
                  Live match continues in background
                </p>
              )}
              <p className="mt-1 text-xs text-slate-400">
                {activeLocalBlueprint.organs
                  .map((o) => ORGAN_SPECS[o.organId].shortLabel)
                  .join(" · ")}
              </p>
              {(playerSynergies.length > 0 ||
                (activeLocalBlueprint.mutations?.length ?? 0) > 0) && (
                <p className="mt-1 text-xs text-amber-300/90">
                  {[
                    ...playerSynergies.map((s) => SYNERGY_SPECS[s.id].name),
                    ...(activeLocalBlueprint.mutations ?? []).map(
                      (m) => MUTATION_SPECS[m].name
                    ),
                  ].join(" · ")}
                </p>
              )}
            </div>

            {/* Inline Audio, Aim & Callout Controls */}
            <div className="flex flex-col gap-3 py-3 border-y border-slate-800/90">
              <div className="flex items-center gap-3">
                <button
                  onClick={onToggleMute}
                  aria-label={muted ? "Unmute Audio" : "Mute Audio"}
                  className="w-8 h-8 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700/80 flex items-center justify-center text-slate-200 cursor-pointer shrink-0"
                >
                  {muted ? (
                    <VolumeX className="w-4 h-4 text-rose-400" />
                  ) : (
                    <Volume2 className="w-4 h-4 text-cyan-300" />
                  )}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={muted ? 0 : volume}
                  onChange={(e) => onChangeVolume(Number(e.target.value))}
                  aria-label="Master Volume"
                  className="game-slider flex-1"
                />
                <span className="w-9 text-right font-mono text-[11px] tabular-nums text-slate-400">
                  {muted ? "Off" : `${Math.round(volume * 100)}%`}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() =>
                    onChangeControlScheme(
                      controlScheme === "MOUSE_AIM"
                        ? "TANK"
                        : controlScheme === "TANK"
                        ? "KEYBOARD"
                        : "MOUSE_AIM"
                    )
                  }
                  className="py-2 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-xs font-medium text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  {controlScheme === "MOUSE_AIM" ? (
                    <>
                      <Crosshair className="w-3.5 h-3.5 text-cyan-300" />
                      Mouse-Aim
                    </>
                  ) : controlScheme === "TANK" ? (
                    <>
                      <Compass className="w-3.5 h-3.5 text-cyan-300" />
                      Tank
                    </>
                  ) : (
                    <>
                      <Keyboard className="w-3.5 h-3.5 text-cyan-300" />
                      Keyboard
                    </>
                  )}
                </button>

                <button
                  onClick={() => setShowCallouts((s) => !s)}
                  className={`py-2 px-3 rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                    showCallouts
                      ? "bg-cyan-500/15 border-cyan-400/50 text-cyan-200"
                      : "bg-slate-900 border-slate-700/80 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  Callouts: {showCallouts ? "On" : "Off"}
                </button>
              </div>

              {isMultiplayer && netDiagnostics && (
                <button
                  onClick={() => setDiagOpen(true)}
                  className="w-full py-2 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-xs font-mono text-slate-200 flex items-center justify-between cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Wifi className="w-3.5 h-3.5 text-cyan-300" />
                    Network Diagnostics
                  </span>
                  <span className="text-slate-400">
                    {getTransportLabel(netDiagnostics.overallTransport)}
                    {netDiagnostics.overallPingMs !== null
                      ? ` · ${netDiagnostics.overallPingMs}ms`
                      : ""}
                  </span>
                </button>
              )}
            </div>

            <div className="flex flex-col gap-2">
              <button
                onClick={() => setPaused(false)}
                className="w-full py-2.5 rounded-xl bg-cyan-400 hover:bg-cyan-300 active:scale-[0.98] text-slate-950 font-display font-bold text-sm transition-all cursor-pointer"
              >
                Resume
              </button>
              {isMultiplayer ? (
                <>
                  {isHost && onReturnToLobby && (
                    <button
                      onClick={onReturnToLobby}
                      className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-sm font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      End Match & Return to Lobby
                    </button>
                  )}
                  <button
                    onClick={onLeaveMultiplayer ?? onBackToTitle}
                    className="w-full py-2 rounded-xl hover:bg-rose-950/60 text-rose-300 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Leave Match
                  </button>
                </>
              ) : (
                <>
                  <button
                    onClick={onBackToLab}
                    className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-sm font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    Evolution Lab
                  </button>
                  <button
                    onClick={onBackToTitle}
                    className="w-full py-2 rounded-xl hover:bg-slate-800/70 text-slate-400 hover:text-slate-200 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Home className="w-3.5 h-3.5" />
                    Title Menu
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Match Outcome Modal */}
      {matchEnded && (
        <div className="absolute inset-0 z-30 bg-[#030910]/80 backdrop-blur-xs flex items-center justify-center p-4 animate-overlay-in">
          <div className="bg-[#091622] border border-slate-700/90 rounded-2xl p-6 w-[480px] max-w-[94vw] max-h-[92vh] overflow-y-auto text-center flex flex-col gap-4 shadow-2xl animate-game-in">
            <div className="flex flex-col items-center gap-2">
              {(() => {
                const isMpSeriesChamp =
                  isMultiplayer &&
                  !!draftSeries?.seriesFinished &&
                  draftSeries.championSlotId === localPeerId;
                const selfStanding =
                  isMultiplayer && draftSeries
                    ? draftSeries.standings.find((s) => s.slotId === localPeerId)
                    : undefined;
                const isMultiFfaDraft =
                  isMultiplayer &&
                  !!draftSeries &&
                  draftSeries.standings.length >= 3 &&
                  draftSeries.lastRoundMatchId === matchId &&
                  !!selfStanding?.lastPlacement;
                const place = selfStanding?.lastPlacement ?? null;
                const placeLabel =
                  place === 1
                    ? "1st Place"
                    : place === 2
                    ? "2nd Place"
                    : place === 3
                    ? "3rd Place"
                    : place !== null
                    ? `${place}th Place`
                    : null;
                return (
                  <>
                    <div
                      className={`w-14 h-14 rounded-2xl flex items-center justify-center ${
                        isMpSeriesChamp
                          ? "bg-amber-500/20 text-amber-300 border border-amber-400/50"
                          : playerWon
                          ? "bg-cyan-500/18 text-cyan-300 border border-cyan-400/45"
                          : isMultiFfaDraft && place === 2
                          ? "bg-sky-500/18 text-sky-300 border border-sky-400/45"
                          : "bg-rose-500/18 text-rose-300 border border-rose-400/45"
                      }`}
                    >
                      {isMpSeriesChamp || playerWon || (isMultiFfaDraft && place === 2) ? (
                        <Trophy className="w-7 h-7" />
                      ) : (
                        <Skull className="w-7 h-7" />
                      )}
                    </div>
                    <h2 className="text-3xl font-display font-extrabold text-slate-50">
                      {isMpSeriesChamp
                        ? "Series Champion"
                        : isDraw
                        ? "Draw"
                        : mode === "LEVIATHAN_HUNT"
                        ? playerWon
                          ? "Sovereign Slain"
                          : "Raid Wiped"
                        : isGauntletFinalWin
                        ? "Apex Hunter"
                        : isMultiFfaDraft && placeLabel
                        ? placeLabel
                        : playerWon
                        ? "Victory"
                        : "Eliminated"}
                    </h2>
                  </>
                );
              })()}
              <p className="text-sm text-slate-300">{hud.koCause}</p>
            </div>

            <div className="flex items-center justify-center flex-wrap gap-x-4 gap-y-1 text-xs font-mono tabular-nums text-slate-400 py-2 border-y border-slate-800/80">
              <span>{elapsedSec.toFixed(1)}s</span>
              <span>·</span>
              <span>HP {Math.ceil(hud.playerHp)}</span>
              <span>·</span>
              <span>
                Limbs {hud.playerIntactLimbs}/{hud.playerTotalLimbs}
              </span>
              {hud.liveGraftEnabled && (
                <>
                  <span>·</span>
                  <span className="text-emerald-300">
                    {hud.playerGraftCount} Grafts ({hud.playerBiomassUsed} Bio)
                  </span>
                </>
              )}
            </div>

            {/* Post-Match Combat Breakdown & Rival Blueprint Inspector */}
            {(() => {
              const statsMap = hud.matchStatsByCreatureId;
              const localStats = statsMap?.[hud.localCreatureIdResolved];
              const primaryRivalIdx = (() => {
                if (inspectableRivals.length === 0) return -1;
                if (hud.winnerId && hud.winnerId !== activeLocalBlueprint.id && hud.winnerId !== "DRAW") {
                  const winIdx = inspectableRivals.findIndex(
                    (r) => r.blueprint.id === hud.winnerId
                  );
                  if (winIdx >= 0) return winIdx;
                }
                if (statsMap) {
                  let bestIdx = 0;
                  let bestDmg = -1;
                  for (let i = 0; i < inspectableRivals.length; i++) {
                    const dmg = statsMap[inspectableRivals[i].creatureId]?.damageDealt ?? 0;
                    if (dmg > bestDmg) {
                      bestDmg = dmg;
                      bestIdx = i;
                    }
                  }
                  return bestIdx;
                }
                return 0;
              })();
              const primaryRival =
                primaryRivalIdx >= 0 ? inspectableRivals[primaryRivalIdx] : undefined;
              const rivalStats = primaryRival
                ? statsMap?.[primaryRival.creatureId]
                : undefined;

              const topOrgans = (st?: CreatureMatchStats): Array<[OrganId, number]> => {
                if (!st) return [];
                return (Object.entries(st.damageByOrgan) as Array<[OrganId, number]>)
                  .filter(([, v]) => v > 0.5)
                  .sort((a, b) => b[1] - a[1])
                  .slice(0, 3);
              };
              const playerTop = topOrgans(localStats);
              const rivalTop = topOrgans(rivalStats);
              const maxOrganDmg = Math.max(
                1,
                playerTop[0]?.[1] ?? 0,
                rivalTop[0]?.[1] ?? 0
              );

              const formatProcs = (st?: CreatureMatchStats): Array<[SynergyId, number]> => {
                if (!st) return [];
                return (Object.entries(st.synergyProcs) as Array<[SynergyId, number]>)
                  .filter(([, count]) => count > 0)
                  .sort((a, b) => b[1] - a[1])
                  .slice(0, 3);
              };
              const playerProcs = formatProcs(localStats);
              const rivalProcs = formatProcs(rivalStats);

              return (
                <div className="rounded-xl bg-[#06101a]/90 border border-slate-800/90 px-3.5 py-3 text-left flex flex-col gap-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
                      Combat Breakdown
                    </span>
                    {primaryRival && (
                      <button
                        onClick={() => setInspectedRivalIdx(primaryRivalIdx)}
                        className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-cyan-500/35 text-[11px] font-medium text-cyan-200 flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0"
                      >
                        <Eye className="w-3.5 h-3.5 text-cyan-300" />
                        Inspect {inspectableRivals.length > 1 ? "Rivals" : primaryRival.blueprint.name}
                      </button>
                    )}
                  </div>

                  {localStats && (
                    <>
                      <div className="grid grid-cols-4 gap-2 text-center py-1.5 rounded-lg bg-slate-950/60 border border-slate-800/70">
                        <div>
                          <div className="text-[9.5px] font-mono uppercase text-slate-500">
                            Damage
                          </div>
                          <div className="mt-0.5 text-xs font-mono font-bold tabular-nums text-cyan-200">
                            {Math.round(localStats.damageDealt)}
                            {rivalStats && (
                              <span className="text-slate-500 font-normal">
                                /{Math.round(rivalStats.damageDealt)}
                              </span>
                            )}
                          </div>
                        </div>
                        <div>
                          <div className="text-[9.5px] font-mono uppercase text-slate-500">
                            Max Hit
                          </div>
                          <div className="mt-0.5 text-xs font-mono font-bold tabular-nums text-amber-200">
                            {Math.round(localStats.biggestHit)}
                            {rivalStats && (
                              <span className="text-slate-500 font-normal">
                                /{Math.round(rivalStats.biggestHit)}
                              </span>
                            )}
                          </div>
                        </div>
                        <div>
                          <div className="text-[9.5px] font-mono uppercase text-slate-500">
                            Limbs Cut
                          </div>
                          <div className="mt-0.5 text-xs font-mono font-bold tabular-nums text-rose-300">
                            {localStats.limbsSeveredDealt}
                            {rivalStats && (
                              <span className="text-slate-500 font-normal">
                                /{rivalStats.limbsSeveredDealt}
                              </span>
                            )}
                          </div>
                        </div>
                        <div>
                          <div className="text-[9.5px] font-mono uppercase text-slate-500">
                            Healed
                          </div>
                          <div className="mt-0.5 text-xs font-mono font-bold tabular-nums text-emerald-300">
                            {Math.round(localStats.healingDone)}
                            {rivalStats && (
                              <span className="text-slate-500 font-normal">
                                /{Math.round(rivalStats.healingDone)}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {(playerTop.length > 0 || rivalTop.length > 0) && (
                        <div className="grid grid-cols-2 gap-3 text-[11px]">
                          <div className="flex flex-col gap-1 min-w-0">
                            <div className="text-[10px] font-mono text-cyan-300/85 truncate">
                              You · Top Organs
                            </div>
                            {playerTop.length > 0 ? (
                              playerTop.map(([organId, dmg]) => (
                                <div key={organId} className="flex items-center gap-1.5 min-w-0">
                                  <OrganIcon organId={organId} size={14} className="shrink-0" />
                                  <div className="flex-1 min-w-0">
                                    <div className="flex items-center justify-between gap-1 text-[10.5px]">
                                      <span className="text-slate-200 truncate">
                                        {ORGAN_SPECS[organId].shortLabel}
                                      </span>
                                      <span className="font-mono tabular-nums text-slate-400 shrink-0">
                                        {Math.round(dmg)}
                                      </span>
                                    </div>
                                    <div className="h-1 rounded-full bg-slate-800/90 overflow-hidden mt-0.5">
                                      <div
                                        className="h-full rounded-full"
                                        style={{
                                          width: `${Math.max(8, (dmg / maxOrganDmg) * 100)}%`,
                                          backgroundColor: activeLocalBlueprint.color,
                                        }}
                                      />
                                    </div>
                                  </div>
                                </div>
                              ))
                            ) : (
                              <div className="text-[10.5px] text-slate-500">Core rams only</div>
                            )}
                          </div>

                          {primaryRival && (
                            <div className="flex flex-col gap-1 min-w-0">
                              <div
                                className="text-[10px] font-mono truncate"
                                style={{ color: primaryRival.blueprint.color }}
                              >
                                {primaryRival.blueprint.name}
                              </div>
                              {rivalTop.length > 0 ? (
                                rivalTop.map(([organId, dmg]) => (
                                  <div key={organId} className="flex items-center gap-1.5 min-w-0">
                                    <OrganIcon organId={organId} size={14} className="shrink-0" />
                                    <div className="flex-1 min-w-0">
                                      <div className="flex items-center justify-between gap-1 text-[10.5px]">
                                        <span className="text-slate-200 truncate">
                                          {ORGAN_SPECS[organId].shortLabel}
                                        </span>
                                        <span className="font-mono tabular-nums text-slate-400 shrink-0">
                                          {Math.round(dmg)}
                                        </span>
                                      </div>
                                      <div className="h-1 rounded-full bg-slate-800/90 overflow-hidden mt-0.5">
                                        <div
                                          className="h-full rounded-full"
                                          style={{
                                            width: `${Math.max(8, (dmg / maxOrganDmg) * 100)}%`,
                                            backgroundColor: primaryRival.blueprint.color,
                                          }}
                                        />
                                      </div>
                                    </div>
                                  </div>
                                ))
                              ) : (
                                <div className="text-[10.5px] text-slate-500">Core rams only</div>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {(playerProcs.length > 0 || rivalProcs.length > 0) && (
                        <div className="pt-1.5 border-t border-slate-800/80 flex flex-col gap-1 text-[10.5px]">
                          {playerProcs.length > 0 && (
                            <div className="text-slate-300 truncate">
                              <span className="font-mono text-amber-300/90 mr-1.5">
                                Your Synergies:
                              </span>
                              {playerProcs
                                .map(([id, count]) => `${SYNERGY_SPECS[id].name} ×${count}`)
                                .join(" · ")}
                            </div>
                          )}
                          {rivalProcs.length > 0 && primaryRival && (
                            <div className="text-slate-400 truncate">
                              <span
                                className="font-mono mr-1.5"
                                style={{ color: primaryRival.blueprint.color }}
                              >
                                {primaryRival.blueprint.name}:
                              </span>
                              {rivalProcs
                                .map(([id, count]) => `${SYNERGY_SPECS[id].name} ×${count}`)
                                .join(" · ")}
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })()}

            {!isMultiplayer && mode === "GAUNTLET" && !playerWon && (() => {
              const remainingHearts = Math.max(0, gauntletHearts - 1);
              const nemesisSpec = hud.nemesisOrganId
                ? ORGAN_SPECS[hud.nemesisOrganId]
                : null;
              return (
                <div className="rounded-xl bg-rose-950/35 border border-rose-500/35 px-4 py-3 text-left flex flex-col gap-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-rose-200">
                      {remainingHearts > 0
                        ? `−1 Heart · ${remainingHearts}/${SIM_CONFIG.gauntletMaxHearts} Left`
                        : "Run Over · 0 Hearts Left"}
                    </span>
                    <div className="flex items-center gap-1">
                      {Array.from({ length: SIM_CONFIG.gauntletMaxHearts }, (_, i) => (
                        <Heart
                          key={i}
                          className={`w-3.5 h-3.5 ${
                            i < remainingHearts
                              ? "fill-rose-400 text-rose-400"
                              : "text-slate-700"
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                  {nemesisSpec && hud.nemesisDamage > 0 && hud.nemesisOrganId && (
                    <div className="text-xs text-amber-200/95 flex items-center gap-2">
                      <OrganIcon organId={hud.nemesisOrganId} size={22} className="shrink-0" />
                      <span>
                        Top threat: <strong>{nemesisSpec.name}</strong> (
                        {Math.round(hud.nemesisDamage)} dmg)
                      </span>
                    </div>
                  )}
                  {remainingHearts > 0 && (
                    <div className="text-[11px] text-cyan-300/90">
                      +1 Free Draft Reroll granted for your counter-build.
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Multiplayer Draft Gauntlet Standings */}
            {isMultiplayer && draftSeries && (() => {
              const useFfaPoints = draftSeries.standings.length >= 3;
              const sorted = draftSeries.standings.slice().sort((a, b) => {
                const ptsDiff = (b.points ?? b.wins) - (a.points ?? a.wins);
                if (ptsDiff !== 0) return ptsDiff;
                if (b.wins !== a.wins) return b.wins - a.wins;
                return (a.lastPlacement ?? 99) - (b.lastPlacement ?? 99);
              });
              const leaderScore = useFfaPoints
                ? sorted[0]?.points ?? sorted[0]?.wins ?? 0
                : sorted[0]?.wins ?? 0;
              const selfEntry = draftSeries.standings.find((s) => s.slotId === localPeerId);
              const isLastPlace4p =
                draftSeries.standings.length >= 4 &&
                selfEntry?.lastPlacement !== undefined &&
                selfEntry?.lastPlacement !== null &&
                selfEntry.lastPlacement >= draftSeries.standings.length;
              const ordinal = (n: number) =>
                n === 1 ? "1st" : n === 2 ? "2nd" : n === 3 ? "3rd" : `${n}th`;
              return (
                <div className="rounded-xl bg-[#06101a]/90 border border-slate-800 px-3.5 py-3 text-left flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                    <span className="text-amber-300 font-semibold flex items-center gap-1.5">
                      <Crown className="w-3.5 h-3.5" />
                      {draftSeries.seriesFinished
                        ? draftSeries.championName
                          ? `Champion: ${draftSeries.championName}`
                          : "Series Complete"
                        : `Standings · Round ${draftSeries.roundIndex + 1}/${draftSeries.totalRounds}`}
                    </span>
                    {!draftSeries.seriesFinished && !playerWon && (
                      <span className="text-cyan-300">
                        {isLastPlace4p ? "+2 Rerolls next draft" : "+1 Reroll next draft"}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-col gap-1">
                    {sorted.map((s, rankIdx) => {
                      const isSelf = s.slotId === localPeerId;
                      const isChamp =
                        draftSeries.seriesFinished && draftSeries.championSlotId === s.slotId;
                      const score = useFfaPoints ? s.points ?? s.wins : s.wins;
                      return (
                        <div
                          key={s.slotId}
                          className={`px-2.5 py-1.5 rounded-lg border flex items-center justify-between gap-2 text-xs ${
                            isChamp
                              ? "bg-amber-500/15 border-amber-400/50"
                              : isSelf
                              ? "bg-cyan-950/35 border-cyan-500/40"
                              : "bg-slate-900/50 border-slate-800/80"
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-mono text-[10px] text-slate-500 w-3.5 shrink-0">
                              {rankIdx + 1}.
                            </span>
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: s.color }}
                            />
                            <span className="font-medium text-slate-100 truncate">
                              {s.name}
                              {isSelf ? " (You)" : ""}
                            </span>
                            {!s.isHuman && (
                              <span className="text-[10px] font-mono text-slate-500">AI</span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 font-mono tabular-nums shrink-0">
                            {useFfaPoints && s.lastPlacement && (
                              <span className="text-[10px] text-slate-400">
                                {ordinal(s.lastPlacement)}
                                {s.lastPointsDelta && s.lastPointsDelta > 0
                                  ? ` +${s.lastPointsDelta}`
                                  : ""}
                              </span>
                            )}
                            <span
                              className={`font-bold ${
                                score > 0 && score === leaderScore
                                  ? "text-amber-300"
                                  : "text-slate-300"
                              }`}
                            >
                              {useFfaPoints
                                ? `${score} pts`
                                : `${s.wins} ${s.wins === 1 ? "Win" : "Wins"}`}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            <div className="flex flex-col gap-2 pt-1">
              {isMultiplayer ? (
                draftSeries ? (
                  isHost ? (
                    draftSeries.seriesFinished ? (
                      <>
                        <button
                          onClick={onHostNewDraftSeries}
                          className="w-full py-3 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 active:scale-[0.98] text-slate-950 font-display font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer"
                        >
                          <Sparkles className="w-4 h-4" />
                          Start New Draft Series
                        </button>
                        <button
                          onClick={onReturnToLobby}
                          className="w-full py-2.5 px-4 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-slate-200 text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                        >
                          <ArrowLeft className="w-4 h-4" />
                          Back to Lobby
                        </button>
                        <span className="text-[11px] font-mono text-slate-500">
                          Press Enter for a fresh draft series
                        </span>
                      </>
                    ) : (
                      <>
                        <button
                          onClick={onHostNextDraftRound}
                          className="w-full py-3 px-4 rounded-xl bg-cyan-400 hover:bg-cyan-300 active:scale-[0.98] text-slate-950 font-display font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer"
                        >
                          <Sparkles className="w-4 h-4" />
                          {draftSeries.roundIndex === 0 || draftSeries.roundIndex === 2
                            ? `Milestone Draft · Round ${draftSeries.roundIndex + 2}/${draftSeries.totalRounds}`
                            : `Next Round Draft · Round ${draftSeries.roundIndex + 2}/${draftSeries.totalRounds}`}
                        </button>
                        <button
                          onClick={onReturnToLobby}
                          className="w-full py-2.5 px-4 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-slate-200 text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                        >
                          <ArrowLeft className="w-4 h-4" />
                          End Series &amp; Return to Lobby
                        </button>
                        <span className="text-[11px] font-mono text-slate-500">
                          Press Enter to open Round {draftSeries.roundIndex + 2} Draft
                        </span>
                      </>
                    )
                  ) : (
                    <>
                      <div className="py-2.5 px-4 rounded-xl bg-slate-900/90 border border-slate-800 text-xs font-mono text-cyan-200">
                        {draftSeries.seriesFinished
                          ? "Series complete — waiting for host to start a new series or return to Lobby..."
                          : `Waiting for host to open Round ${draftSeries.roundIndex + 2} Draft...`}
                      </div>
                      <button
                        onClick={onLeaveMultiplayer ?? onBackToTitle}
                        className="w-full py-2.5 px-4 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-slate-300 text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                      >
                        <LogOut className="w-4 h-4" />
                        Leave Room
                      </button>
                    </>
                  )
                ) : isHost ? (
                  <>
                    <button
                      onClick={onHostRematch}
                      className="w-full py-3 px-4 rounded-xl bg-cyan-400 hover:bg-cyan-300 active:scale-[0.98] text-slate-950 font-display font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4" />
                      Rematch (New Seed)
                    </button>
                    <button
                      onClick={onReturnToLobby}
                      className="w-full py-2.5 px-4 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-slate-200 text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      Back to Lobby / Lab
                    </button>
                    <span className="text-[11px] font-mono text-slate-500">
                      Press Enter for immediate rematch
                    </span>
                  </>
                ) : (
                  <>
                    <div className="py-2.5 px-4 rounded-xl bg-slate-900/90 border border-slate-800 text-xs font-mono text-cyan-200">
                      Waiting for host to Rematch or return to Lobby...
                    </div>
                    <button
                      onClick={onLeaveMultiplayer ?? onBackToTitle}
                      className="w-full py-2.5 px-4 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-slate-300 text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                      Leave Room
                    </button>
                  </>
                )
              ) : mode === "GAUNTLET" && playerWon ? (
                <>
                  <button
                    onClick={() => onMatchComplete(true)}
                    className="w-full py-3 px-4 rounded-xl bg-cyan-400 hover:bg-cyan-300 active:scale-[0.98] text-slate-950 font-display font-bold text-sm transition-all cursor-pointer"
                  >
                    {isGauntletFinalWin
                      ? "Start New Gauntlet"
                      : roundIndex === 0 || roundIndex === 2
                      ? `Milestone Draft · Round ${roundIndex + 2}`
                      : `Draft Upgrade · Round ${roundIndex + 2}`}
                  </button>
                  <span className="text-[11px] font-mono text-slate-500">
                    Press Enter to continue
                  </span>
                </>
              ) : mode === "GAUNTLET" && !playerWon ? (
                <>
                  <button
                    onClick={() =>
                      onMatchComplete(false, hud.nemesisOrganId, hud.nemesisDamage)
                    }
                    className="w-full py-3 px-4 rounded-xl bg-cyan-400 hover:bg-cyan-300 active:scale-[0.98] text-slate-950 font-display font-bold text-sm transition-all cursor-pointer"
                  >
                    {gauntletHearts - 1 > 0
                      ? "Counter-Build in Lab (+1 Reroll)"
                      : "Start New Gauntlet"}
                  </button>
                  <span className="text-[11px] font-mono text-slate-500">
                    Press Enter to continue
                  </span>
                </>
              ) : (
                <>
                  <button
                    onClick={onRematch}
                    className="w-full py-3 px-4 rounded-xl bg-cyan-400 hover:bg-cyan-300 active:scale-[0.98] text-slate-950 font-display font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    Rematch
                  </button>
                  <button
                    onClick={onBackToLab}
                    className="w-full py-2.5 px-4 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-slate-200 text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    Evolution Lab
                  </button>
                  <span className="text-[11px] font-mono text-slate-500">
                    Press Enter to continue
                  </span>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Rival Blueprint Inspector Overlay */}
      {matchEnded && inspectedRivalIdx !== null && inspectableRivals.length > 0 && (
        <RivalInspectorModal
          rivals={inspectableRivals}
          selectedIndex={inspectedRivalIdx}
          onSelectIndex={setInspectedRivalIdx}
          onClose={() => setInspectedRivalIdx(null)}
        />
      )}

      {/* Network Diagnostics Modal */}
      {diagOpen && netDiagnostics && (
        <NetworkDiagnosticsModal
          diagnostics={netDiagnostics}
          onClose={() => setDiagOpen(false)}
        />
      )}
    </div>
  );
};
