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
import { ARENA_MAPS, pickArenaMapForSeed } from "../sim/maps.ts";
import { computeActiveSynergies } from "../sim/synergies.ts";
import type {
  ControlInput,
  ControlScheme,
  CreatureBlueprint,
  GameMode,
  OrganId,
  SimEventCue,
  SimSnapshot,
} from "../sim/types.ts";
import { useKeyboardInput } from "./useKeyboardInput.ts";
import { OrganIcon } from "./OrganIcons.tsx";
import { NetworkDiagnosticsModal, getTransportLabel } from "./NetworkDiagnosticsModal.tsx";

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

interface HudState {
  tick: number;
  winnerId: string | null;
  winnerName: string | null;
  winnerColor: string | null;
  playerHp: number;
  playerMaxHp: number;
  playerAlive: boolean;
  playerIntactLimbs: number;
  playerTotalLimbs: number;
  playerOrgans: Array<{
    nodeId: string;
    label: string;
    color: string;
    severed: boolean;
    damaged: boolean;
  }>;
  playerSuperchargeSec: number;
  playerApexSurgeSec: number;
  activeBloomCount: number;
  apexBloomActive: boolean;
  opponents: Array<{
    id: number;
    name: string;
    color: string;
    hp: number;
    maxHp: number;
    alive: boolean;
    intactLimbs: number;
    totalLimbs: number;
    supercharged: boolean;
    apexSurged: boolean;
  }>;
  koCause: string | null;
  nemesisOrganId: OrganId | null;
  nemesisDamage: number;
}

interface BufferedSnapshot {
  recvTime: number;
  snap: SimSnapshot;
}

function applyCueShake(cues: readonly SimEventCue[], currentShake: number): number {
  let shakeAmp = currentShake;
  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i];
    if (cue.kind === "BLISTER_EXPLODE" || cue.kind === "MINE_EXPLODE") {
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
    } else if (cue.kind === "BLOOM_CONSUME") {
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
  const pausedRef = useRef(false);
  // In multiplayer, Esc opens a non-pausing menu overlay without freezing the match
  pausedRef.current = isMultiplayer ? false : paused;
  const showCalloutsRef = useRef(true);
  showCalloutsRef.current = showCallouts;
  const controlSchemeRef = useRef<ControlScheme>(controlScheme);
  controlSchemeRef.current = controlScheme;

  // Keep latest object props in a ref so parent re-renders (e.g. diagnostics/lobby heartbeat)
  // never tear down and restart an in-progress simulation or guest interpolation loop.
  const simPropsRef = useRef({
    playerBlueprint,
    opponentBlueprints,
    multiplayerSpawns,
    activeLocalBlueprint,
    onMpMatchEnd,
  });
  simPropsRef.current = {
    playerBlueprint,
    opponentBlueprints,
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
          .filter((s) => s.creatureId !== localCreatureId)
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
              supercharged: false,
              apexSurged: false,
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
            supercharged: false,
            apexSurged: false,
          };
        });

    return {
      tick: 0,
      winnerId: null,
      winnerName: null,
      winnerColor: null,
      playerHp: playerPlan.maxHp,
      playerMaxHp: playerPlan.maxHp,
      playerAlive: true,
      playerIntactLimbs: activeLocalBlueprint.organs.length,
      playerTotalLimbs: activeLocalBlueprint.organs.length,
      playerOrgans: activeLocalBlueprint.organs.map((o) => ({
        nodeId: o.nodeId,
        label: ORGAN_SPECS[o.organId].shortLabel,
        color: ORGAN_SPECS[o.organId].accentColor,
        severed: false,
        damaged: false,
      })),
      playerSuperchargeSec: 0,
      playerApexSurgeSec: 0,
      activeBloomCount: 0,
      apexBloomActive: false,
      opponents: initOpps,
      koCause: null,
      nemesisOrganId: null,
      nemesisDamage: 0,
    };
  });

  const spawnsKey = useMemo(() => {
    if (isMultiplayer && multiplayerSpawns) {
      return `mp|${matchId ?? ""}|${seed}|${multiplayerSpawns
        .map((s) => `${s.creatureId}:${s.blueprint.id}:${s.blueprint.organs.length}`)
        .join(",")}`;
    }
    return `${seed}|${playerBlueprint.id}|${playerBlueprint.coreBodyPlan ?? "DRIFTER"}|${
      playerBlueprint.organs.length
    }|${(playerBlueprint.mutations ?? []).join(",")}|${opponentBlueprints
      .map((b) => b.id)
      .join(",")}`;
  }, [isMultiplayer, matchId, seed, multiplayerSpawns, playerBlueprint, opponentBlueprints]);

  // Escape key opens Pause / Menu; Enter continues cleanly after match ends
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Escape") {
        if (diagOpen) {
          e.preventDefault();
          setDiagOpen(false);
          return;
        }
        if (hud.winnerId === null) {
          e.preventDefault();
          setPaused((p) => !p);
        }
      } else if (e.code === "Enter" && hud.winnerId !== null) {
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

    let rafId = 0;
    let lastTime = performance.now();
    const startTime = lastTime;
    let shakeAmp = 0;
    let hudSyncCounter = 0;
    let koCause: string | null = null;

    const syncHud = (snap: SimSnapshot) => {
      const localC =
        localCreatureId !== undefined
          ? snap.creatures.find((c) => c.id === localCreatureId)
          : snap.creatures[0];
      const playerIntact = localC
        ? localC.organs.filter((o) => !o.severed).length
        : 0;
      const opps = snap.creatures
        .filter((o) => !o.isClone && o.id !== localC?.id)
        .map((o) => ({
          id: o.id,
          name: o.name,
          color: o.color,
          hp: o.hp,
          maxHp: o.maxHp,
          alive: o.alive,
          intactLimbs: o.organs.filter((org) => !org.severed).length,
          totalLimbs: o.organs.length,
          supercharged: o.superchargeTicks > 0,
          apexSurged: o.apexSurgeTicks > 0,
        }));
      const activeBlooms = snap.biomassBlooms;
      const winnerCreature =
        snap.winnerId && snap.winnerId !== "DRAW"
          ? snap.creatures.find((c) => c.blueprintId === snap.winnerId && !c.isClone)
          : null;

      setHud({
        tick: snap.tick,
        winnerId: snap.winnerId,
        winnerName: winnerCreature?.name ?? null,
        winnerColor: winnerCreature?.color ?? null,
        playerHp: localC?.hp ?? 0,
        playerMaxHp: localC?.maxHp ?? SIM_CONFIG.coreMaxHp,
        playerAlive: localC?.alive ?? false,
        playerIntactLimbs: playerIntact,
        playerTotalLimbs: localC?.organs.length ?? 0,
        playerOrgans: (localC?.organs ?? []).map((o) => ({
          nodeId: o.node.nodeId,
          label: ORGAN_SPECS[o.node.organId].shortLabel,
          color: ORGAN_SPECS[o.node.organId].accentColor,
          severed: o.severed,
          damaged:
            !o.severed &&
            o.maxHp > 0 &&
            o.hp / o.maxHp < SIM_CONFIG.limbDamagedVisualThreshold,
        })),
        playerSuperchargeSec: localC ? localC.superchargeTicks / SIM_CONFIG.tickRate : 0,
        playerApexSurgeSec: localC ? localC.apexSurgeTicks / SIM_CONFIG.tickRate : 0,
        activeBloomCount: activeBlooms.length,
        apexBloomActive: activeBlooms.some((b) => b.isApex),
        opponents: opps,
        koCause,
        nemesisOrganId: snap.playerNemesisOrganId ?? null,
        nemesisDamage: snap.playerNemesisDamage ?? 0,
      });
    };

    const resolveKoCause = (snap: SimSnapshot): string => {
      if (snap.winnerId === "DRAW") return "Mutual Abyssal Annihilation";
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
        })),
        { seed, mapId: pickArenaMapForSeed(seed), enableArenaToys, enableBlooms }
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
          }))
        : [
            { blueprint: currentProps.playerBlueprint, isPlayer: true, isHuman: true },
            ...currentProps.opponentBlueprints.map((bp) => ({
              blueprint: bp,
              isPlayer: false,
              isHuman: false,
            })),
          ];

    const sim = new ArenaSimulation(spawnSpecs, {
      seed,
      mapId: pickArenaMapForSeed(seed),
      enableArenaToys,
      enableBlooms,
    });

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

    const hostLoop = (now: number) => {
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
        acc += frameDt;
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
              koCause = resolveKoCause(latestSnap);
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
    return () => cancelAnimationFrame(rafId);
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
  const playerWon = hud.winnerId === activeLocalBlueprint.id;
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
      o.organId === "VOLATILE_BLISTER"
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
      {!matchEnded && elapsedSec < 1.3 && (
        <div
          key={spawnsKey}
          className="absolute inset-0 flex items-center justify-center pointer-events-none z-10"
        >
          <div className="animate-hunt-banner text-center">
            <div className="text-xs font-mono tracking-[0.26em] text-cyan-300/90 uppercase">
              {isMultiplayer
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
              HUNT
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

          {/* Limb Integrity Pips + Active Surge Status */}
          <div className="flex items-center justify-between gap-2">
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

            {(hud.playerApexSurgeSec > 0 || hud.playerSuperchargeSec > 0) && (
              <div className="flex items-center gap-2 text-[11px] font-mono font-semibold tabular-nums">
                {hud.playerApexSurgeSec > 0 && (
                  <span className="text-amber-300 flex items-center gap-1 drop-shadow">
                    <Sparkles className="w-3 h-3" />
                    APEX {hud.playerApexSurgeSec.toFixed(1)}s
                  </span>
                )}
                {hud.playerSuperchargeSec > 0 && (
                  <span className="text-cyan-300 drop-shadow">
                    SURGE {hud.playerSuperchargeSec.toFixed(1)}s
                  </span>
                )}
              </div>
            )}
          </div>

          {hud.playerOrgans.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {hud.playerOrgans.map((org) => (
                <span
                  key={org.nodeId}
                  className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono leading-none border ${
                    org.severed
                      ? "bg-rose-950/50 border-rose-500/40 text-rose-400/75 line-through"
                      : org.damaged
                      ? "bg-amber-950/60 border-amber-400/70 text-amber-200 animate-pulse"
                      : "bg-slate-900/80 border-slate-700/70 text-slate-300"
                  }`}
                >
                  {org.label}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Center Minimal Clock & Objective Line */}
        <div className="flex flex-col items-center text-center pt-0.5">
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
            enableBlooms && (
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
                    <div className="flex items-center justify-end gap-1.5 text-[10px] font-mono tabular-nums text-slate-400">
                      {opp.apexSurged && (
                        <span className="text-amber-300 font-semibold">APEX</span>
                      )}
                      {!opp.apexSurged && opp.supercharged && (
                        <span className="text-cyan-300 font-semibold">SURGE</span>
                      )}
                      <span>
                        {opp.intactLimbs}/{opp.totalLimbs} limbs
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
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
          <div className="bg-[#091622] border border-slate-700/90 rounded-2xl p-6 w-[400px] text-center flex flex-col gap-4 shadow-2xl animate-game-in">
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

            <div className="flex items-center justify-center gap-4 text-xs font-mono tabular-nums text-slate-400 py-2.5 border-y border-slate-800/80">
              <span>{elapsedSec.toFixed(1)}s</span>
              <span>·</span>
              <span>HP {Math.ceil(hud.playerHp)}</span>
              <span>·</span>
              <span>
                Limbs {hud.playerIntactLimbs}/{hud.playerTotalLimbs}
              </span>
            </div>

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
