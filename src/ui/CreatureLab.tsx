import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  RotateCcw,
  RotateCw,
  Trash2,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Sparkles,
  Zap,
} from "lucide-react";
import {
  ALL_MUTATION_IDS,
  ALL_ORGAN_IDS,
  ALLOWED_MOUNT_ANGLES_DEG,
  MUTATION_SPECS,
  ORGAN_SPECS,
  SIM_CONFIG,
  SOCKET_INDICES,
  SOCKET_LABELS,
  SYNERGY_SPECS,
  getSocketAngleRad,
} from "../config.ts";
import { soundEngine } from "../audio/soundEngine.ts";
import {
  renderArenaSnapshot,
  renderBlueprintPreviewCanvas,
} from "../render/canvasRenderer.ts";
import { ParticlePool } from "../render/particles.ts";
import { BOT_ARCHETYPES, type BotArchetypeMeta } from "../sim/botAI.ts";
import { ArenaSimulation, EMPTY_INPUT } from "../sim/engine.ts";
import { computeBlueprintPhysicsPreview } from "../sim/organs.ts";
import {
  computeActiveSynergies,
  getPossibleSynergiesForOrgan,
  previewSynergiesAtSocket,
} from "../sim/synergies.ts";
import type {
  ControlScheme,
  CreatureBlueprint,
  GameMode,
  MutationId,
  OrganId,
  SocketIndex,
} from "../sim/types.ts";
import { OrganIcon } from "./OrganIcons.tsx";
import { useKeyboardInput } from "./useKeyboardInput.ts";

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
  roundIndex: number;
  blueprint: CreatureBlueprint;
  ownedBench: OrganId[];
  draftBatch: DraftBatch | null;
  opponentIndex: number;
  onChangeOpponentIndex: (idx: number) => void;
  onUpdateBlueprint: (next: CreatureBlueprint) => void;
  onUpdateBench: (next: OrganId[]) => void;
  onClaimDraft: (offer: DraftOffer) => void;
  onEnterArena: () => void;
}

interface PointerDragState {
  organId: OrganId;
  fromSocket?: SocketIndex;
  fromBenchIndex?: number;
  startX: number;
  startY: number;
  curX: number;
  curY: number;
  isDragging: boolean;
  hoveredSocket: SocketIndex | null;
  overBenchZone: boolean;
}

const DEG_TO_RAD = Math.PI / 180;

const TEST_DUMMY_BLUEPRINT: CreatureBlueprint = {
  id: "test-dummy",
  name: "Target Buoy",
  color: "#94a3b8",
  organs: [
    { socket: 0, organId: "BUMPER_SAC", mountAngleOffsetRad: 0 },
    { socket: 4, organId: "BUMPER_SAC", mountAngleOffsetRad: 0 },
  ],
};

export const CreatureLab: React.FC<CreatureLabProps> = ({
  mode,
  controlScheme,
  roundIndex,
  blueprint,
  ownedBench,
  draftBatch,
  opponentIndex,
  onChangeOpponentIndex,
  onUpdateBlueprint,
  onUpdateBench,
  onClaimDraft,
  onEnterArena,
}) => {
  const [leftTab, setLeftTab] = useState<"ORGANS" | "MUTATIONS">("ORGANS");
  const [selectedSocket, setSelectedSocket] = useState<SocketIndex>(0);
  const [inspectedOrganId, setInspectedOrganId] = useState<OrganId | null>(null);
  const [hoveredMutationId, setHoveredMutationId] = useState<MutationId | null>(null);
  const [hoveredSynergyBadge, setHoveredSynergyBadge] = useState<string | null>(null);
  const [dragState, setDragState] = useState<PointerDragState | null>(null);
  const [testDriveResetNonce, setTestDriveResetNonce] = useState(0);
  const [testTelemetry, setTestTelemetry] = useState<{ speed: number; spin: number }>({
    speed: 0,
    spin: 0,
  });

  const { inputRef, activeKeys } = useKeyboardInput(true, controlScheme, () =>
    soundEngine.unlock()
  );

  const testCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const scoutCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const benchZoneRef = useRef<HTMLElement | null>(null);
  const socketNodeRefs = useRef<Record<number, SVGGElement | null>>({});

  const physicsPreview = useMemo(
    () => computeBlueprintPhysicsPreview(blueprint),
    [blueprint]
  );

  const activeSynergies = useMemo(
    () => computeActiveSynergies(blueprint.organs),
    [blueprint.organs]
  );

  const equippedMutations = blueprint.mutations ?? [];

  const selectedMount = useMemo(
    () => blueprint.organs.find((o) => o.socket === selectedSocket) ?? null,
    [blueprint.organs, selectedSocket]
  );

  const activeOpponent: BotArchetypeMeta =
    BOT_ARCHETYPES[opponentIndex % BOT_ARCHETYPES.length];

  const placeOrganAtSocket = useCallback(
    (
      organId: OrganId,
      targetSocket: SocketIndex,
      fromSocket?: SocketIndex,
      fromBenchIndex?: number
    ) => {
      soundEngine.unlock();
      const nextOrgans = blueprint.organs.map((o) => ({ ...o }));
      const nextBench = ownedBench.slice();
      const existingAtTargetIdx = nextOrgans.findIndex((o) => o.socket === targetSocket);

      if (fromSocket !== undefined) {
        if (fromSocket === targetSocket) return;
        const fromIdx = nextOrgans.findIndex((o) => o.socket === fromSocket);
        if (fromIdx === -1) return;
        if (existingAtTargetIdx !== -1) {
          nextOrgans[existingAtTargetIdx].socket = fromSocket;
        }
        nextOrgans[fromIdx].socket = targetSocket;
        onUpdateBlueprint({ ...blueprint, organs: nextOrgans });
        setSelectedSocket(targetSocket);
        setInspectedOrganId(organId);
        setHoveredMutationId(null);
        return;
      }

      if (mode === "GAUNTLET") {
        if (
          fromBenchIndex === undefined ||
          fromBenchIndex < 0 ||
          fromBenchIndex >= nextBench.length
        ) {
          return;
        }
        const picked = nextBench.splice(fromBenchIndex, 1)[0];
        if (existingAtTargetIdx !== -1) {
          nextBench.push(nextOrgans[existingAtTargetIdx].organId);
          nextOrgans[existingAtTargetIdx] = {
            socket: targetSocket,
            organId: picked,
            mountAngleOffsetRad: 0,
          };
        } else {
          nextOrgans.push({
            socket: targetSocket,
            organId: picked,
            mountAngleOffsetRad: 0,
          });
        }
        onUpdateBench(nextBench);
        onUpdateBlueprint({ ...blueprint, organs: nextOrgans });
        setSelectedSocket(targetSocket);
        setInspectedOrganId(picked);
        setHoveredMutationId(null);
      } else {
        if (existingAtTargetIdx !== -1) {
          nextOrgans[existingAtTargetIdx] = {
            socket: targetSocket,
            organId,
            mountAngleOffsetRad: 0,
          };
        } else if (nextOrgans.length < 8) {
          nextOrgans.push({
            socket: targetSocket,
            organId,
            mountAngleOffsetRad: 0,
          });
        }
        onUpdateBlueprint({ ...blueprint, organs: nextOrgans });
        setSelectedSocket(targetSocket);
        setInspectedOrganId(organId);
        setHoveredMutationId(null);
      }
    },
    [blueprint, mode, onUpdateBench, onUpdateBlueprint, ownedBench]
  );

  const removeOrganAtSocket = useCallback(
    (socket: SocketIndex) => {
      const mount = blueprint.organs.find((o) => o.socket === socket);
      if (!mount || blueprint.organs.length <= 1) return;
      const nextOrgans = blueprint.organs.filter((o) => o.socket !== socket);
      if (mode === "GAUNTLET") {
        onUpdateBench([...ownedBench, mount.organId]);
      }
      onUpdateBlueprint({ ...blueprint, organs: nextOrgans });
    },
    [blueprint, mode, onUpdateBench, onUpdateBlueprint, ownedBench]
  );

  const handlePaletteClick = useCallback(
    (organId: OrganId, benchIdx?: number) => {
      const isOccupied = blueprint.organs.some((o) => o.socket === selectedSocket);
      let target: SocketIndex = selectedSocket;
      if (isOccupied) {
        const empty = SOCKET_INDICES.find(
          (s) => !blueprint.organs.some((o) => o.socket === s)
        );
        if (empty !== undefined) target = empty;
      }
      placeOrganAtSocket(organId, target, undefined, benchIdx);
    },
    [blueprint.organs, placeOrganAtSocket, selectedSocket]
  );

  // Unified Pointer Drag-and-Drop across Bench, Catalog, and SVG Sockets!
  const hitTestSocket = useCallback((clientX: number, clientY: number): SocketIndex | null => {
    let best: SocketIndex | null = null;
    let bestDist = 42; // Generous drop radius in CSS px
    for (const s of SOCKET_INDICES) {
      const el = socketNodeRefs.current[s];
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const d = Math.hypot(clientX - cx, clientY - cy);
      if (d < bestDist) {
        bestDist = d;
        best = s;
      }
    }
    return best;
  }, []);

  const isOverBenchZone = useCallback((clientX: number, clientY: number): boolean => {
    const el = benchZoneRef.current;
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
  }, []);

  useEffect(() => {
    if (!dragState) return;

    const onPointerMove = (e: PointerEvent) => {
      const moved = Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY);
      const isDragging = dragState.isDragging || moved > 6;
      const hoveredSocket = isDragging ? hitTestSocket(e.clientX, e.clientY) : null;
      const overBenchZone =
        isDragging && dragState.fromSocket !== undefined
          ? isOverBenchZone(e.clientX, e.clientY)
          : false;

      setDragState((prev) =>
        prev
          ? {
              ...prev,
              curX: e.clientX,
              curY: e.clientY,
              isDragging,
              hoveredSocket,
              overBenchZone,
            }
          : null
      );
    };

    const onPointerUp = (e: PointerEvent) => {
      const moved = Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY);
      const wasDragging = dragState.isDragging || moved > 6;

      if (wasDragging) {
        const dropSocket = hitTestSocket(e.clientX, e.clientY);
        if (dropSocket !== null) {
          placeOrganAtSocket(
            dragState.organId,
            dropSocket,
            dragState.fromSocket,
            dragState.fromBenchIndex
          );
        } else if (
          dragState.fromSocket !== undefined &&
          isOverBenchZone(e.clientX, e.clientY)
        ) {
          removeOrganAtSocket(dragState.fromSocket);
        }
      } else {
        // Clean Click behavior!
        if (dragState.fromSocket !== undefined) {
          setSelectedSocket(dragState.fromSocket);
          setInspectedOrganId(dragState.organId);
        } else {
          handlePaletteClick(dragState.organId, dragState.fromBenchIndex);
          setInspectedOrganId(dragState.organId);
        }
      }
      setDragState(null);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };
  }, [
    dragState,
    handlePaletteClick,
    hitTestSocket,
    isOverBenchZone,
    placeOrganAtSocket,
    removeOrganAtSocket,
  ]);

  // Embedded Live Test-Drive simulation (includes a Target Buoy + 1 Spore Mine + 1 Coral Pillar!)
  useEffect(() => {
    const canvas = testCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const sim = new ArenaSimulation(
      [
        { blueprint, isPlayer: true, x: -95, y: 0, angle: 0 },
        { blueprint: TEST_DUMMY_BLUEPRINT, isPlayer: false, x: 95, y: -25, angle: Math.PI },
      ],
      {
        seed: 777 + testDriveResetNonce,
        arenaRadius: SIM_CONFIG.testDriveArenaRadius,
        safeRadiusStart: SIM_CONFIG.testDriveArenaRadius - 12,
        enableShrink: false,
        enableArenaToys: false,
        testDriveMode: true,
        physicsOptions: { corrosiveRimEnabled: false },
      }
    );
    // Drop a live Spore Mine & Coral Pillar right in the test tank so combos are instantly playable!
    sim.addArenaToy("SPORE_MINE", 15, 78);
    sim.addArenaToy("CORAL_PILLAR", 15, -92);

    const particles = new ParticlePool();
    let rafId = 0;
    let lastTime = performance.now();
    let acc = 0;
    let shakeAmp = 0;
    let telemetryTick = 0;
    const startTime = lastTime;

    const loop = (now: number) => {
      const frameDt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      acc += frameDt;

      let snap = sim.getSnapshot();
      while (acc >= SIM_CONFIG.dt) {
        snap = sim.step({
          [sim.creatures[0].id]: inputRef.current,
          [sim.creatures[1].id]: EMPTY_INPUT,
        });
        particles.ingestSnapshot(snap);
        soundEngine.processSnapshot(snap);
        for (const cue of snap.cues) {
          if (cue.kind === "BLISTER_EXPLODE" || cue.kind === "MINE_EXPLODE")
            shakeAmp = Math.max(shakeAmp, 9);
          else if (cue.kind === "BUMPER_BLAST" || cue.kind === "BOMB_EXPLODE")
            shakeAmp = Math.max(shakeAmp, 6);
        }
        acc -= SIM_CONFIG.dt;
      }

      telemetryTick++;
      if (telemetryTick % 5 === 0) {
        const player = sim.creatures[0];
        if (player) {
          setTestTelemetry({
            speed: Math.hypot(player.vx, player.vy),
            spin: Math.abs(player.angularVelocity),
          });
        }
      }

      particles.update(frameDt);
      shakeAmp = Math.max(0, shakeAmp * Math.pow(0.84, frameDt * 60));

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const targetW = Math.round(rect.width * dpr);
        const targetH = Math.round(rect.height * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        ctx.save();
        ctx.scale(dpr, dpr);
        renderArenaSnapshot(ctx, snap, particles, {
          width: rect.width,
          height: rect.height,
          timeSec: (now - startTime) / 1000,
          isTestDrive: true,
          shakeAmp,
          showCallouts: true,
        });
        ctx.restore();
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [blueprint, inputRef, testDriveResetNonce]);

  // Animated Opponent Scouting Silhouette
  useEffect(() => {
    const canvas = scoutCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    const t0 = performance.now();
    const render = (now: number) => {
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
        renderBlueprintPreviewCanvas(
          ctx,
          activeOpponent.blueprint,
          rect.width,
          rect.height,
          (now - t0) / 1000
        );
        ctx.restore();
      }
      rafId = requestAnimationFrame(render);
    };
    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [activeOpponent]);

  const setSelectedSocketAngleDeg = (deg: number) => {
    const idx = blueprint.organs.findIndex((o) => o.socket === selectedSocket);
    if (idx === -1) return;
    const nextOrgans = blueprint.organs.map((o, i) =>
      i === idx ? { ...o, mountAngleOffsetRad: deg * DEG_TO_RAD } : o
    );
    onUpdateBlueprint({ ...blueprint, organs: nextOrgans });
  };

  const stepSelectedSocketAngle = (dir: -1 | 1) => {
    if (!selectedMount) return;
    const curDeg = Math.round(selectedMount.mountAngleOffsetRad / DEG_TO_RAD);
    const curIdx = ALLOWED_MOUNT_ANGLES_DEG.indexOf(
      curDeg as (typeof ALLOWED_MOUNT_ANGLES_DEG)[number]
    );
    const nextIdx =
      curIdx === -1
        ? 2
        : (curIdx + dir + ALLOWED_MOUNT_ANGLES_DEG.length) %
          ALLOWED_MOUNT_ANGLES_DEG.length;
    setSelectedSocketAngleDeg(ALLOWED_MOUNT_ANGLES_DEG[nextIdx]);
  };

  const toggleMutation = (mutId: MutationId) => {
    if (mode === "GAUNTLET") return; // In Gauntlet, mutations come from Drafts
    soundEngine.unlock();
    const has = equippedMutations.includes(mutId);
    let next: MutationId[];
    if (has) {
      next = equippedMutations.filter((m) => m !== mutId);
    } else if (equippedMutations.length < 2) {
      next = [...equippedMutations, mutId];
    } else {
      next = [equippedMutations[1], mutId];
    }
    onUpdateBlueprint({ ...blueprint, mutations: next });
  };

  // Drag / Hover "Would Synergize!" live preview on the blueprint
  const dragSynergyPreview = useMemo(() => {
    if (dragState?.isDragging && dragState.hoveredSocket !== null) {
      return previewSynergiesAtSocket(
        blueprint.organs,
        dragState.organId,
        dragState.hoveredSocket,
        dragState.fromSocket
      );
    }
    if (inspectedOrganId && !selectedMount) {
      return previewSynergiesAtSocket(blueprint.organs, inspectedOrganId, selectedSocket);
    }
    return [];
  }, [blueprint.organs, dragState, inspectedOrganId, selectedMount, selectedSocket]);

  // Which organ or mutation is shown in the full untruncated Inspector
  const inspectorOrganId: OrganId | null =
    dragState?.organId ?? inspectedOrganId ?? selectedMount?.organId ?? null;
  const inspectorSpec = inspectorOrganId ? ORGAN_SPECS[inspectorOrganId] : null;
  const inspectorSynergies = useMemo(
    () => (inspectorOrganId ? getPossibleSynergiesForOrgan(inspectorOrganId) : []),
    [inspectorOrganId]
  );

  const selectedAngleDeg = selectedMount
    ? Math.round(selectedMount.mountAngleOffsetRad / DEG_TO_RAD)
    : 0;

  const spinTorqueNormalized = Math.max(
    -1,
    Math.min(1, physicsPreview.netSpinTorque / 140000)
  );
  const spinLabel =
    Math.abs(physicsPreview.netSpinTorque) < 12000
      ? "Balanced"
      : physicsPreview.netSpinTorque > 0
      ? "Clockwise Spin"
      : "Counter-CW Spin";

  const opponentSynergies = useMemo(
    () => computeActiveSynergies(activeOpponent.blueprint.organs),
    [activeOpponent]
  );

  return (
    <div className="grid grid-cols-12 gap-3 flex-1 min-h-0 p-3 max-w-[1600px] w-full mx-auto relative">
      {/* LEFT COLUMN (3 cols): Drafts + Organ Bench/Palette + Mutations + Full Inspector */}
      <aside
        ref={benchZoneRef}
        className={`col-span-3 flex flex-col min-h-0 bg-[#0b1722]/90 border rounded-xl p-3 gap-2 transition-colors ${
          dragState?.overBenchZone
            ? "border-rose-400 bg-rose-950/25"
            : "border-slate-800/80"
        }`}
      >
        {/* Starter / Between-Round / Milestone Gauntlet Draft */}
        {mode === "GAUNTLET" && draftBatch && draftBatch.offers.length > 0 ? (
          <div className="flex flex-col gap-1.5 pb-2 border-b border-slate-800/80 shrink-0">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-xs font-semibold text-cyan-300 tracking-tight">
                {draftBatch.title}
              </h2>
              <span className="text-[11px] text-slate-400 shrink-0">
                {draftBatch.subtitle}
              </span>
            </div>
            <div className="flex flex-col gap-1.5">
              {draftBatch.offers.map((offer, idx) => {
                if (offer.kind === "ORGAN") {
                  const spec = ORGAN_SPECS[offer.organId];
                  return (
                    <button
                      key={`draft-org-${offer.organId}-${idx}`}
                      onMouseEnter={() => {
                        if (dragState?.isDragging) return;
                        setInspectedOrganId(offer.organId);
                        setHoveredMutationId(null);
                      }}
                      onClick={() => {
                        soundEngine.unlock();
                        onClaimDraft(offer);
                      }}
                      className="flex items-center gap-2 p-2 rounded-lg bg-cyan-950/40 hover:bg-cyan-900/50 border border-cyan-500/35 hover:border-cyan-400 text-left transition-colors cursor-pointer"
                    >
                      <OrganIcon organId={offer.organId} size={22} className="shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-100">
                            {spec.name}
                          </span>
                          <span className="text-[11px] text-cyan-300 shrink-0">Claim</span>
                        </div>
                        <p className="text-[11px] text-slate-300 leading-snug">
                          {spec.role} · {spec.keybindHint}
                        </p>
                      </div>
                    </button>
                  );
                } else {
                  const mSpec = MUTATION_SPECS[offer.mutationId];
                  return (
                    <button
                      key={`draft-mut-${offer.mutationId}-${idx}`}
                      onMouseEnter={() => setHoveredMutationId(offer.mutationId)}
                      onMouseLeave={() => setHoveredMutationId(null)}
                      onClick={() => {
                        soundEngine.unlock();
                        onClaimDraft(offer);
                      }}
                      className="flex items-center gap-2 p-2 rounded-lg bg-amber-950/35 hover:bg-amber-900/45 border border-amber-500/40 hover:border-amber-300 text-left transition-colors cursor-pointer"
                    >
                      <Sparkles
                        className="w-5 h-5 shrink-0"
                        style={{ color: mSpec.color }}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-amber-200">
                            {mSpec.name}
                          </span>
                          <span className="text-[11px] text-amber-300 shrink-0">
                            Mutation
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-300 leading-snug">
                          {mSpec.shortRule}
                        </p>
                      </div>
                    </button>
                  );
                }
              })}
            </div>
          </div>
        ) : null}

        {/* Palette Mode Tabs (Organs vs Core Mutations) */}
        <div className="flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#071018] border border-slate-800">
            <button
              onClick={() => setLeftTab("ORGANS")}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                leftTab === "ORGANS"
                  ? "bg-slate-800 text-cyan-200"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {mode === "GAUNTLET" ? `Bench (${ownedBench.length})` : "Organs (8)"}
            </button>
            <button
              onClick={() => setLeftTab("MUTATIONS")}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                leftTab === "MUTATIONS"
                  ? "bg-slate-800 text-amber-200"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Mutations ({equippedMutations.length}/2)
            </button>
          </div>
          {dragState?.overBenchZone && (
            <span className="text-[11px] font-semibold text-rose-300 whitespace-nowrap">
              Drop to Remove
            </span>
          )}
        </div>

        {/* Scrollable Compact Palette List (Zero Truncation on Descriptions — Full Details in Inspector!) */}
        <div className="flex-1 min-h-0 overflow-y-auto pr-1 flex flex-col gap-1">
          {leftTab === "ORGANS" ? (
            mode === "GAUNTLET" ? (
              ownedBench.length === 0 ? (
                <div className="flex-1 flex flex-col justify-center items-center text-center px-3 py-4 text-xs text-slate-400 border border-dashed border-slate-800 rounded-lg">
                  <p className="text-slate-200 font-medium">All owned organs mounted</p>
                  <p className="mt-1 leading-relaxed">
                    Drag organs between sockets on the core to trigger glowing Adjacency Synergies, or drag an organ here to bench it.
                  </p>
                </div>
              ) : (
                ownedBench.map((orgId, idx) => {
                  const spec = ORGAN_SPECS[orgId];
                  return (
                    <div
                      key={`${orgId}-${idx}`}
                      onMouseEnter={() => {
                        if (dragState?.isDragging) return;
                        setInspectedOrganId(orgId);
                        setHoveredMutationId(null);
                      }}
                      onPointerDown={(e) => {
                        e.preventDefault();
                        setDragState({
                          organId: orgId,
                          fromBenchIndex: idx,
                          startX: e.clientX,
                          startY: e.clientY,
                          curX: e.clientX,
                          curY: e.clientY,
                          isDragging: false,
                          hoveredSocket: null,
                          overBenchZone: false,
                        });
                      }}
                      className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg bg-[#0f1f2d] hover:bg-[#162d41] border border-slate-800 hover:border-cyan-500/45 transition-colors cursor-grab active:cursor-grabbing select-none"
                    >
                      <OrganIcon organId={orgId} size={22} className="shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-100">
                            {spec.name}
                          </span>
                          <span className="text-[11px] font-mono text-slate-400 shrink-0">
                            {spec.mass.toFixed(1)}kg
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {spec.role} · {spec.keybindHint}
                        </div>
                      </div>
                    </div>
                  );
                })
              )
            ) : (
              ALL_ORGAN_IDS.map((orgId) => {
                const spec = ORGAN_SPECS[orgId];
                const isInspected = inspectorOrganId === orgId;
                return (
                  <div
                    key={orgId}
                    onMouseEnter={() => {
                      if (dragState?.isDragging) return;
                      setInspectedOrganId(orgId);
                      setHoveredMutationId(null);
                    }}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      setDragState({
                        organId: orgId,
                        startX: e.clientX,
                        startY: e.clientY,
                        curX: e.clientX,
                        curY: e.clientY,
                        isDragging: false,
                        hoveredSocket: null,
                        overBenchZone: false,
                      });
                    }}
                    className={`flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg border transition-colors cursor-grab active:cursor-grabbing select-none ${
                      isInspected
                        ? "bg-[#152b3e] border-cyan-500/50"
                        : "bg-[#0f1f2d] hover:bg-[#152a3d] border-slate-800"
                    }`}
                  >
                    <OrganIcon organId={orgId} size={22} className="shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-100">
                          {spec.name}
                        </span>
                        <span className="text-[11px] font-mono text-slate-400 shrink-0">
                          {spec.mass.toFixed(1)}kg
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {spec.role} · {spec.keybindHint}
                      </div>
                    </div>
                  </div>
                );
              })
            )
          ) : (
            ALL_MUTATION_IDS.map((mutId) => {
              const spec = MUTATION_SPECS[mutId];
              const equipped = equippedMutations.includes(mutId);
              const lockedInGauntlet = mode === "GAUNTLET" && !equipped;
              return (
                <button
                  key={mutId}
                  onMouseEnter={() => setHoveredMutationId(mutId)}
                  onMouseLeave={() => setHoveredMutationId(null)}
                  onClick={() => toggleMutation(mutId)}
                  disabled={lockedInGauntlet}
                  className={`flex items-start gap-2 px-2.5 py-2 rounded-lg border text-left transition-colors ${
                    equipped
                      ? "bg-amber-950/40 border-amber-400/70"
                      : lockedInGauntlet
                      ? "bg-[#0c1824] border-slate-800/60 opacity-45 cursor-not-allowed"
                      : "bg-[#0f1f2d] hover:bg-[#162b3e] border-slate-800 cursor-pointer"
                  }`}
                >
                  <Sparkles
                    className="w-4 h-4 mt-0.5 shrink-0"
                    style={{ color: spec.color }}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-100">
                        {spec.name}
                      </span>
                      <span
                        className={`text-[10px] font-mono shrink-0 ${
                          equipped ? "text-amber-300 font-bold" : "text-slate-500"
                        }`}
                      >
                        {equipped ? "EQUIPPED" : mode === "GAUNTLET" ? "DRAFT" : "EQUIP"}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-300 leading-snug mt-0.5">
                      {spec.shortRule}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Always-Visible Full Untruncated Organ / Mutation Inspector */}
        <div className="shrink-0 bg-[#071018] border border-slate-800 rounded-lg p-2.5 flex flex-col gap-1.5">
          {hoveredMutationId ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <span
                  className="text-xs font-semibold"
                  style={{ color: MUTATION_SPECS[hoveredMutationId].color }}
                >
                  {MUTATION_SPECS[hoveredMutationId].name}
                </span>
                <span className="text-[10px] text-slate-400">Core Mutation</span>
              </div>
              <p className="text-[11px] text-slate-200 leading-relaxed">
                {MUTATION_SPECS[hoveredMutationId].description}
              </p>
            </>
          ) : inspectorSpec ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <OrganIcon organId={inspectorSpec.id} size={18} />
                  <span className="text-xs font-semibold text-slate-100">
                    {inspectorSpec.name}
                  </span>
                </div>
                <span className="text-[11px] font-mono text-cyan-300">
                  {inspectorSpec.keybindHint}
                </span>
              </div>
              <p className="text-[11px] text-slate-300 leading-relaxed">
                {inspectorSpec.description}
              </p>
              <div className="flex items-center gap-2 text-[10px] font-mono text-slate-400">
                <span>Mass {inspectorSpec.mass.toFixed(1)}kg</span>
                <span>·</span>
                <span>
                  CD{" "}
                  {inspectorSpec.cooldownTicks > 0
                    ? `${(inspectorSpec.cooldownTicks / 60).toFixed(1)}s`
                    : "Continuous"}
                </span>
                <span>·</span>
                <span>Bounce {inspectorSpec.restitution.toFixed(2)}</span>
              </div>
              {inspectorSynergies.length > 0 && (
                <div className="pt-1 border-t border-slate-800/80 flex flex-col gap-0.5">
                  <span className="text-[10px] font-semibold text-amber-300">
                    Adjacency Synergies:
                  </span>
                  {inspectorSynergies.map(({ synergy, partnerOrganId }) => (
                    <div
                      key={synergy.id}
                      className="text-[10.5px] text-slate-300 leading-snug"
                    >
                      <span className="text-slate-400">
                        + {ORGAN_SPECS[partnerOrganId].name} →{" "}
                      </span>
                      <span style={{ color: synergy.color }} className="font-semibold">
                        {synergy.name}
                      </span>
                      <span className="text-slate-400">: {synergy.shortRule}</span>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <p className="text-xs text-slate-400">
              Hover or select any organ or mutation to inspect full physics rules and synergies.
            </p>
          )}
        </div>
      </aside>

      {/* CENTER COLUMN (5 cols): Radial Core Blueprint + Glowing Synergy Arcs + Controls */}
      <section className="col-span-5 flex flex-col min-h-0 bg-[#0b1722]/90 border border-slate-800/80 rounded-xl p-3 gap-2">
        <div className="flex items-center justify-between gap-2 shrink-0">
          <div>
            <h2 className="text-sm font-semibold text-slate-100 tracking-tight">
              Creature Blueprint
            </h2>
            <p className="text-xs text-slate-400">
              Drag organs onto or between sockets · Place pairs adjacent for Synergies
            </p>
          </div>
          <div className="text-right text-xs text-slate-300 font-mono tabular-nums shrink-0">
            <span>{physicsPreview.totalMass.toFixed(1)} kg</span>
            <span className="mx-1.5 text-slate-600">·</span>
            <span>I {(physicsPreview.momentOfInertia / 1000).toFixed(1)}k</span>
          </div>
        </div>

        {/* Active Build Summary Strip (Synergy & Mutation Pill Badges with Hover Rules) */}
        <div className="flex flex-wrap items-center gap-1.5 min-h-[26px] shrink-0">
          {activeSynergies.length === 0 && equippedMutations.length === 0 ? (
            <span className="text-[11px] text-slate-500">
              No active combos yet — mount Jet + Spike, Blister + Spitter, or Harpoon + Bumper side by side!
            </span>
          ) : (
            <>
              {activeSynergies.map((syn, idx) => {
                const spec = SYNERGY_SPECS[syn.id];
                return (
                  <span
                    key={`${syn.id}-${idx}`}
                    onMouseEnter={() =>
                      setHoveredSynergyBadge(`${spec.name}: ${spec.description}`)
                    }
                    onMouseLeave={() => setHoveredSynergyBadge(null)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border cursor-help"
                    style={{
                      color: spec.color,
                      borderColor: `${spec.color}66`,
                      backgroundColor: `${spec.color}18`,
                    }}
                  >
                    <Zap className="w-3 h-3" />
                    {spec.name}
                  </span>
                );
              })}
              {equippedMutations.map((mutId) => {
                const spec = MUTATION_SPECS[mutId];
                return (
                  <span
                    key={mutId}
                    onMouseEnter={() =>
                      setHoveredSynergyBadge(`${spec.name}: ${spec.description}`)
                    }
                    onMouseLeave={() => setHoveredSynergyBadge(null)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border cursor-help"
                    style={{
                      color: spec.color,
                      borderColor: `${spec.color}70`,
                      backgroundColor: `${spec.color}1c`,
                    }}
                  >
                    <Sparkles className="w-3 h-3" />
                    {spec.name}
                  </span>
                );
              })}
            </>
          )}
        </div>

        {/* Hover Rule Banner OR Live "Would Synergize!" Drag Tooltip */}
        {(dragSynergyPreview.length > 0 || hoveredSynergyBadge) && (
          <div className="px-2.5 py-1.5 rounded-lg bg-amber-950/45 border border-amber-400/50 text-[11px] text-amber-100 leading-snug shrink-0">
            {dragSynergyPreview.length > 0 ? (
              <div className="flex flex-col gap-0.5">
                {dragSynergyPreview.map((p) => (
                  <div key={`${p.neighborSocket}-${p.synergy.id}`}>
                    <span className="font-bold text-amber-300">⚡ Links with </span>
                    <span className="font-semibold">
                      {ORGAN_SPECS[p.neighborOrganId].name}
                    </span>
                    <span className="text-amber-300"> → {p.synergy.name}: </span>
                    <span>{p.synergy.shortRule}</span>
                  </div>
                ))}
              </div>
            ) : (
              <span>{hoveredSynergyBadge}</span>
            )}
          </div>
        )}

        {/* Interactive Radial Socket Blueprint SVG */}
        <div className="flex-1 min-h-0 flex items-center justify-center relative">
          <svg
            viewBox="-162 -140 330 280"
            className="w-full h-full max-h-[345px] select-none"
          >
            <defs>
              <radialGradient id="labCoreGrad" cx="40%" cy="35%" r="65%">
                <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.62" />
                <stop offset="65%" stopColor="#0284c7" stopOpacity="0.24" />
                <stop offset="100%" stopColor="#082f49" stopOpacity="0.92" />
              </radialGradient>
              <marker
                id="arrowThrust"
                viewBox="0 0 10 10"
                refX="7"
                refY="5"
                markerWidth="5"
                markerHeight="5"
                orient="auto-start-reverse"
              >
                <path d="M0 1L10 5L0 9Z" fill="#38bdf8" />
              </marker>
              <marker
                id="arrowRecoil"
                viewBox="0 0 10 10"
                refX="7"
                refY="5"
                markerWidth="5"
                markerHeight="5"
                orient="auto-start-reverse"
              >
                <path d="M0 1L10 5L0 9Z" fill="#a3e635" />
              </marker>
              <marker
                id="arrowSpin"
                viewBox="0 0 10 10"
                refX="7"
                refY="5"
                markerWidth="5"
                markerHeight="5"
                orient="auto"
              >
                <path d="M0 1L10 5L0 9Z" fill="#f59e0b" />
              </marker>
            </defs>

            {/* Depth rings & forward heading axis (FRONT positioned cleanly outside socket 0!) */}
            <circle
              cx="0"
              cy="0"
              r="116"
              fill="none"
              stroke="rgba(56,189,248,0.08)"
              strokeDasharray="4 6"
            />
            <circle
              cx="0"
              cy="0"
              r="76"
              fill="none"
              stroke="rgba(148,163,184,0.16)"
            />
            <line
              x1="-126"
              y1="0"
              x2="132"
              y2="0"
              stroke="rgba(148,163,184,0.12)"
              strokeDasharray="3 5"
            />
            <text
              x="156"
              y="4"
              textAnchor="end"
              fill="#94a3b8"
              fontSize="9"
              fontWeight="700"
              letterSpacing="0.06em"
            >
              FRONT
            </text>

            {/* Net Spin Torque Preview Arc */}
            {Math.abs(spinTorqueNormalized) > 0.1 && (
              <path
                d={
                  spinTorqueNormalized > 0
                    ? "M 0 -106 A 106 106 0 0 1 82 -67"
                    : "M 0 106 A 106 106 0 0 0 82 67"
                }
                fill="none"
                stroke="#f59e0b"
                strokeWidth={2 + Math.abs(spinTorqueNormalized) * 2.2}
                strokeLinecap="round"
                markerEnd="url(#arrowSpin)"
                opacity="0.88"
              />
            )}

            {/* LIVE GLOWING SYNERGY ARCS connecting neighboring sockets */}
            {activeSynergies.map((syn, idx) => {
              const spec = SYNERGY_SPECS[syn.id];
              const a1 = getSocketAngleRad(syn.socketA);
              const a2 = getSocketAngleRad(syn.socketB);
              const x1 = Math.cos(a1) * 76;
              const y1 = Math.sin(a1) * 76;
              const x2 = Math.cos(a2) * 76;
              const y2 = Math.sin(a2) * 76;
              // Midpoint slightly pushed outward to form a sleek curved arc
              const mx = (x1 + x2) * 0.56;
              const my = (y1 + y2) * 0.56;

              return (
                <g key={`arc-${syn.id}-${idx}`}>
                  <path
                    d={`M ${x1} ${y1} Q ${mx * 1.12} ${my * 1.12} ${x2} ${y2}`}
                    fill="none"
                    stroke={spec.color}
                    strokeWidth="7"
                    opacity="0.24"
                    strokeLinecap="round"
                  />
                  <path
                    d={`M ${x1} ${y1} Q ${mx * 1.12} ${my * 1.12} ${x2} ${y2}`}
                    fill="none"
                    stroke={spec.color}
                    strokeWidth="2.8"
                    strokeLinecap="round"
                  />
                  <circle
                    cx={mx * 1.06}
                    cy={my * 1.06}
                    r="8"
                    fill="#071018"
                    stroke={spec.color}
                    strokeWidth="1.8"
                  />
                  <text
                    x={mx * 1.06}
                    y={my * 1.06 + 3}
                    textAnchor="middle"
                    fill={spec.color}
                    fontSize="8.5"
                    fontWeight="800"
                  >
                    ⚡
                  </text>
                </g>
              );
            })}

            {/* DRAG PREVIEW "WOULD SYNERGIZE!" GOLD ARCS */}
            {dragState?.isDragging &&
              dragState.hoveredSocket !== null &&
              dragSynergyPreview.map((p) => {
                const a1 = getSocketAngleRad(dragState.hoveredSocket!);
                const a2 = getSocketAngleRad(p.neighborSocket);
                const x1 = Math.cos(a1) * 76;
                const y1 = Math.sin(a1) * 76;
                const x2 = Math.cos(a2) * 76;
                const y2 = Math.sin(a2) * 76;
                const mx = (x1 + x2) * 0.58;
                const my = (y1 + y2) * 0.58;
                return (
                  <path
                    key={`preview-${p.neighborSocket}`}
                    d={`M ${x1} ${y1} Q ${mx * 1.14} ${my * 1.14} ${x2} ${y2}`}
                    fill="none"
                    stroke="#fde047"
                    strokeWidth="3.5"
                    strokeDasharray="5 4"
                    strokeLinecap="round"
                  />
                );
              })}

            {/* Central Organism Core (with exclusive Player white inner ring) */}
            <circle
              cx="0"
              cy="0"
              r="52"
              fill="url(#labCoreGrad)"
              stroke="#22d3ee"
              strokeWidth="2.8"
            />
            <circle
              cx="0"
              cy="0"
              r="41"
              fill="none"
              stroke="rgba(255,255,255,0.65)"
              strokeWidth="1.2"
            />
            <circle cx="-8" cy="0" r="16" fill="rgba(56,189,248,0.28)" />
            <circle cx="21" cy="-13" r="5.6" fill="#040a10" />
            <circle cx="23" cy="-13" r="2.4" fill="#f8fafc" />
            <circle cx="21" cy="13" r="5.6" fill="#040a10" />
            <circle cx="23" cy="13" r="2.4" fill="#f8fafc" />

            {/* 8 Interactive Radial Sockets */}
            {SOCKET_INDICES.map((socketIdx) => {
              const ang = getSocketAngleRad(socketIdx);
              const sx = Math.cos(ang) * 76;
              const sy = Math.sin(ang) * 76;
              const mount = blueprint.organs.find((o) => o.socket === socketIdx);
              const isSelected = selectedSocket === socketIdx;
              const isDragOrigin =
                dragState?.isDragging && dragState.fromSocket === socketIdx;
              const isDropTarget =
                dragState?.isDragging && dragState.hoveredSocket === socketIdx;
              const isSynergyNeighborHighlight = dragSynergyPreview.some(
                (p) => p.neighborSocket === socketIdx
              );
              const spec = mount ? ORGAN_SPECS[mount.organId] : null;
              const totalAngleDeg = mount
                ? ((ang + mount.mountAngleOffsetRad) * 180) / Math.PI
                : (ang * 180) / Math.PI;
              const vec = physicsPreview.organVectors.find((v) => v.socket === socketIdx);

              return (
                <g
                  key={socketIdx}
                  ref={(el) => {
                    socketNodeRefs.current[socketIdx] = el;
                  }}
                  transform={`translate(${sx}, ${sy})`}
                  onMouseEnter={() => {
                    if (dragState?.isDragging) return;
                    if (mount) {
                      setInspectedOrganId(mount.organId);
                      setHoveredMutationId(null);
                    }
                  }}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    setSelectedSocket(socketIdx);
                    if (mount) {
                      setInspectedOrganId(mount.organId);
                      setDragState({
                        organId: mount.organId,
                        fromSocket: socketIdx,
                        startX: e.clientX,
                        startY: e.clientY,
                        curX: e.clientX,
                        curY: e.clientY,
                        isDragging: false,
                        hoveredSocket: null,
                        overBenchZone: false,
                      });
                    }
                  }}
                  className={mount ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"}
                >
                  {/* Gold "Would Synergize!" Neighbor Ring */}
                  {isSynergyNeighborHighlight && (
                    <circle
                      cx="0"
                      cy="0"
                      r="27"
                      fill="rgba(250, 204, 21, 0.18)"
                      stroke="#fde047"
                      strokeWidth="2.4"
                    />
                  )}

                  {/* Selection / Drop Target Halo */}
                  {(isSelected || isDropTarget) && (
                    <circle
                      cx="0"
                      cy="0"
                      r="24.5"
                      fill={
                        isDropTarget
                          ? "rgba(56, 189, 248, 0.22)"
                          : "rgba(56, 189, 248, 0.1)"
                      }
                      stroke={isDropTarget ? "#fde047" : "#38bdf8"}
                      strokeWidth={isDropTarget ? 2.4 : 1.8}
                      strokeDasharray={isDropTarget ? undefined : "4 3"}
                    />
                  )}

                  {/* Socket Base Circle */}
                  <circle
                    cx="0"
                    cy="0"
                    r="20"
                    fill={mount ? "#0e2233" : "rgba(15, 23, 42, 0.72)"}
                    stroke={
                      isSelected
                        ? "#7dd3fc"
                        : spec
                        ? spec.accentColor
                        : "rgba(100, 116, 139, 0.45)"
                    }
                    strokeWidth={mount ? 2 : 1.3}
                    opacity={isDragOrigin ? 0.35 : 1}
                  />

                  {mount && spec ? (
                    <g opacity={isDragOrigin ? 0.35 : 1}>
                      <g transform={`rotate(${totalAngleDeg})`}>
                        <line
                          x1="0"
                          y1="0"
                          x2="24"
                          y2="0"
                          stroke={spec.accentColor}
                          strokeWidth="2.4"
                          strokeLinecap="round"
                        />
                        <circle cx="24" cy="0" r="3" fill={spec.accentColor} />
                      </g>
                      <circle cx="0" cy="0" r="11" fill={spec.accentColor} opacity="0.22" />
                      <text
                        x="0"
                        y="3.5"
                        textAnchor="middle"
                        fill="#f8fafc"
                        fontSize="8.5"
                        fontWeight="700"
                      >
                        {spec.shortLabel}
                      </text>
                    </g>
                  ) : (
                    <text
                      x="0"
                      y="3.5"
                      textAnchor="middle"
                      fill="#475569"
                      fontSize="11"
                      fontWeight="600"
                    >
                      +
                    </text>
                  )}

                  {/* Live Thrust / Recoil Force Preview Vector Arrow */}
                  {vec && vec.kind !== "NONE" && !isDragOrigin && (
                    <line
                      x1="0"
                      y1="0"
                      x2={vec.vx * 40}
                      y2={vec.vy * 40}
                      stroke={vec.kind === "THRUST" ? "#38bdf8" : "#a3e635"}
                      strokeWidth="2.2"
                      markerEnd={
                        vec.kind === "THRUST" ? "url(#arrowThrust)" : "url(#arrowRecoil)"
                      }
                      opacity="0.92"
                    />
                  )}
                </g>
              );
            })}
          </svg>
        </div>

        {/* Selected Socket Orientation & Move Strip */}
        <div className="bg-[#0f1f2d] border border-slate-800 rounded-lg p-2.5 flex flex-col gap-2 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {selectedMount ? (
                <>
                  <OrganIcon organId={selectedMount.organId} size={18} className="shrink-0" />
                  <span className="text-xs font-semibold text-slate-100">
                    {ORGAN_SPECS[selectedMount.organId].name}
                  </span>
                  <span className="text-xs text-slate-500">·</span>
                  <span className="text-xs text-slate-400 whitespace-nowrap">
                    {SOCKET_LABELS[selectedSocket]}
                  </span>
                </>
              ) : (
                <span className="text-xs text-slate-400">
                  Empty Socket ({SOCKET_LABELS[selectedSocket]}) — drag or click any organ to mount
                </span>
              )}
            </div>

            {selectedMount && (
              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={() => stepSelectedSocketAngle(-1)}
                  title="Rotate -30°"
                  className="p-1.5 rounded-md bg-slate-800/80 hover:bg-slate-700 text-slate-200 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => stepSelectedSocketAngle(1)}
                  title="Rotate +30°"
                  className="p-1.5 rounded-md bg-slate-800/80 hover:bg-slate-700 text-slate-200 transition-colors cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => removeOrganAtSocket(selectedSocket)}
                  disabled={blueprint.organs.length <= 1}
                  title="Remove Organ"
                  className="p-1.5 rounded-md bg-slate-800/80 hover:bg-rose-900/70 disabled:opacity-35 text-rose-300 transition-colors cursor-pointer disabled:cursor-not-allowed"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              {ALLOWED_MOUNT_ANGLES_DEG.map((deg) => {
                const active = selectedMount !== null && selectedAngleDeg === deg;
                return (
                  <button
                    key={deg}
                    disabled={!selectedMount}
                    onClick={() => setSelectedSocketAngleDeg(deg)}
                    className={`px-2 py-1 text-[11px] font-mono rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                      active
                        ? "bg-cyan-500/25 text-cyan-200 border border-cyan-400/60"
                        : "bg-slate-900/80 text-slate-400 hover:text-slate-100 border border-slate-800"
                    }`}
                  >
                    {deg === 180 ? "Flip" : `${deg > 0 ? "+" : ""}${deg}°`}
                  </button>
                );
              })}
            </div>

            <span className="text-[11px] text-amber-300 font-medium whitespace-nowrap">
              {spinLabel}
            </span>
          </div>

          {selectedMount && (
            <div className="flex items-center gap-1 pt-1 border-t border-slate-800/70">
              <span className="text-[11px] text-slate-500 mr-1 whitespace-nowrap">
                Move to:
              </span>
              {SOCKET_INDICES.map((s) => (
                <button
                  key={s}
                  disabled={s === selectedSocket}
                  onClick={() => placeOrganAtSocket(selectedMount.organId, s, selectedSocket)}
                  className={`flex-1 py-0.5 text-[10px] font-mono rounded transition-colors cursor-pointer ${
                    s === selectedSocket
                      ? "bg-cyan-500/20 text-cyan-300 font-semibold"
                      : "bg-slate-900/70 hover:bg-slate-800 text-slate-400 hover:text-slate-100"
                  }`}
                >
                  {s === 0 ? "F" : s === 2 ? "R" : s === 4 ? "B" : s === 6 ? "L" : s}
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* RIGHT COLUMN (4 cols): Embedded Live Test-Drive (with Mine + Coral Pillar!) + Opponent Scouting */}
      <aside className="col-span-4 flex flex-col min-h-0 gap-3">
        <div className="flex-[1.45] min-h-0 flex flex-col bg-[#0b1722]/90 border border-slate-800/80 rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-3 py-2 border-b border-slate-800/80 shrink-0">
            <div className="flex items-baseline gap-2">
              <h2 className="text-sm font-semibold text-slate-100 tracking-tight">
                Live Test-Drive
              </h2>
              <span className="text-xs text-slate-400">
                {controlScheme === "DIRECTIONAL"
                  ? "WASD · Q/E · Space · J"
                  : "W/S · A/D · Space · J/E"}
              </span>
            </div>
            <button
              onClick={() => setTestDriveResetNonce((n) => n + 1)}
              title="Reset Test-Drive Tank"
              className="flex items-center gap-1 px-2 py-1 text-xs text-slate-300 hover:text-white bg-slate-800/70 hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              Reset
            </button>
          </div>
          <div className="flex-1 min-h-0 relative bg-[#071018]">
            <canvas ref={testCanvasRef} className="w-full h-full block" />
            {/* Live Test-Drive Speed & Spin Telemetry Badge */}
            <div className="absolute top-2 right-2 flex items-center gap-2 pointer-events-none text-[11px] font-mono tabular-nums bg-[#071018]/85 border border-slate-800/90 rounded-md px-2.5 py-1 text-slate-300">
              <span className={testTelemetry.speed >= 320 ? "text-cyan-300 font-semibold" : ""}>
                {Math.round(testTelemetry.speed)} px/s
              </span>
              <span className="text-slate-700">·</span>
              <span className={testTelemetry.spin >= 6 ? "text-amber-300 font-semibold" : ""}>
                {testTelemetry.spin.toFixed(1)} rad/s
              </span>
            </div>
            <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between pointer-events-none text-[11px] font-mono">
              <div className="flex items-center gap-1 bg-[#071018]/85 border border-slate-800/90 rounded-md px-2 py-1">
                <span className={activeKeys.up ? "text-cyan-300 font-bold" : "text-slate-500"}>W</span>
                <span className={activeKeys.left ? "text-cyan-300 font-bold" : "text-slate-500"}>A</span>
                <span className={activeKeys.down ? "text-cyan-300 font-bold" : "text-slate-500"}>S</span>
                <span className={activeKeys.right ? "text-cyan-300 font-bold" : "text-slate-500"}>D</span>
                {controlScheme === "DIRECTIONAL" && (
                  <>
                    <span className="mx-0.5 text-slate-700">·</span>
                    <span className={activeKeys.rotLeft ? "text-cyan-300 font-bold" : "text-slate-500"}>Q</span>
                    <span className={activeKeys.rotRight ? "text-cyan-300 font-bold" : "text-slate-500"}>E</span>
                  </>
                )}
                <span className="mx-0.5 text-slate-700">·</span>
                <span className={activeKeys.boost ? "text-amber-300 font-bold" : "text-slate-500"}>SPACE</span>
                <span className="mx-0.5 text-slate-700">·</span>
                <span className={activeKeys.fire ? "text-lime-300 font-bold" : "text-slate-500"}>
                  {controlScheme === "DIRECTIONAL" ? "J/SHF" : "J/E"}
                </span>
              </div>
              <span className="text-slate-400 bg-[#071018]/85 px-2 py-1 rounded-md border border-slate-800/70">
                Elastic Tank
              </span>
            </div>
          </div>
        </div>

        {/* Opponent Scouting Card */}
        <div className="flex-1 min-h-0 flex flex-col bg-[#0b1722]/90 border border-slate-800/80 rounded-xl p-3 gap-2">
          <div className="flex items-center justify-between gap-2 shrink-0">
            <div className="min-w-0">
              <h3 className="text-xs font-medium text-slate-400">
                {mode === "GAUNTLET"
                  ? `Next Opponent · Round ${roundIndex + 1} of 5`
                  : mode === "CHAOS_PIT"
                  ? "Chaos Pit Rival Preview (4-Way FFA)"
                  : "Sandbox Duel Opponent"}
              </h3>
              <p
                className="text-sm font-semibold truncate"
                style={{ color: activeOpponent.blueprint.color }}
              >
                {activeOpponent.title}
              </p>
            </div>
            {mode !== "GAUNTLET" && (
              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={() =>
                    onChangeOpponentIndex(
                      (opponentIndex - 1 + BOT_ARCHETYPES.length) % BOT_ARCHETYPES.length
                    )
                  }
                  className="p-1 rounded-md bg-slate-800/80 hover:bg-slate-700 text-slate-200 cursor-pointer"
                  aria-label="Previous Opponent"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  onClick={() =>
                    onChangeOpponentIndex((opponentIndex + 1) % BOT_ARCHETYPES.length)
                  }
                  className="p-1 rounded-md bg-slate-800/80 hover:bg-slate-700 text-slate-200 cursor-pointer"
                  aria-label="Next Opponent"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          <div className="flex-1 min-h-0 flex items-center gap-3">
            <div className="w-24 h-24 shrink-0 rounded-lg bg-[#071018] border border-slate-800/80 overflow-hidden">
              <canvas ref={scoutCanvasRef} className="w-full h-full block" />
            </div>
            <div className="min-w-0 flex-1 flex flex-col gap-1">
              <p className="text-xs text-slate-200 leading-snug">
                {activeOpponent.tagline}
              </p>
              <div className="text-[11px] text-amber-300 font-medium leading-snug">
                {opponentSynergies.map((s) => SYNERGY_SPECS[s.id].name).join(" · ")}
                {activeOpponent.blueprint.mutations?.length ? (
                  <>
                    {" · "}
                    <span className="text-cyan-300">
                      {activeOpponent.blueprint.mutations
                        .map((m) => MUTATION_SPECS[m].name)
                        .join(", ")}
                    </span>
                  </>
                ) : null}
              </div>
              <p className="text-[11px] text-slate-400 leading-snug">
                {activeOpponent.blueprint.organs
                  .map((o) => ORGAN_SPECS[o.organId].shortLabel)
                  .join(" · ")}
              </p>
            </div>
          </div>

          <button
            onClick={() => {
              soundEngine.unlock();
              onEnterArena();
            }}
            className="w-full py-2.5 px-4 rounded-lg bg-cyan-400 hover:bg-cyan-300 active:bg-cyan-500 text-slate-950 font-display font-bold text-sm tracking-wide transition-colors cursor-pointer shrink-0 whitespace-nowrap"
          >
            {mode === "GAUNTLET"
              ? `Enter Arena — Round ${roundIndex + 1}`
              : mode === "CHAOS_PIT"
              ? "Enter 4-Creature Chaos Pit"
              : "Enter Sandbox Duel"}
          </button>
        </div>
      </aside>

      {/* Floating Pointer Drag Ghost */}
      {dragState?.isDragging && (
        <div
          className="fixed pointer-events-none z-50 -translate-x-1/2 -translate-y-1/2 flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#0c1d2c]/95 border border-cyan-400 shadow-2xl"
          style={{ left: dragState.curX, top: dragState.curY }}
        >
          <OrganIcon organId={dragState.organId} size={22} />
          <span className="text-xs font-semibold text-slate-100 whitespace-nowrap">
            {ORGAN_SPECS[dragState.organId].name}
          </span>
        </div>
      )}
    </div>
  );
};
