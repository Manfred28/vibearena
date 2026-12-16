import React, { useEffect, useMemo, useRef, useState } from "react";
import { RotateCcw, RotateCw, Trash2, ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import {
  ALL_ORGAN_IDS,
  ALLOWED_MOUNT_ANGLES_DEG,
  ORGAN_SPECS,
  SIM_CONFIG,
  SOCKET_INDICES,
  SOCKET_LABELS,
  getSocketAngleRad,
} from "../config.ts";
import { soundEngine } from "../audio/soundEngine.ts";
import { renderArenaSnapshot, renderBlueprintPreviewCanvas } from "../render/canvasRenderer.ts";
import { ParticlePool } from "../render/particles.ts";
import { BOT_ARCHETYPES, type BotArchetypeMeta } from "../sim/botAI.ts";
import { ArenaSimulation, EMPTY_INPUT } from "../sim/engine.ts";
import { computeBlueprintPhysicsPreview } from "../sim/organs.ts";
import type {
  CreatureBlueprint,
  GameMode,
  OrganId,
  SocketIndex,
} from "../sim/types.ts";
import { OrganIcon } from "./OrganIcons.tsx";
import { useKeyboardInput } from "./useKeyboardInput.ts";

interface CreatureLabProps {
  mode: GameMode;
  roundIndex: number; // 0..4 in Gauntlet
  blueprint: CreatureBlueprint;
  ownedBench: OrganId[]; // Unmounted organs in Gauntlet inventory
  draftOptions: OrganId[] | null; // 1-of-3 organ draft between Gauntlet rounds
  opponentIndex: number;
  onChangeOpponentIndex: (idx: number) => void;
  onUpdateBlueprint: (next: CreatureBlueprint) => void;
  onUpdateBench: (next: OrganId[]) => void;
  onClaimDraftOrgan: (organId: OrganId) => void;
  onEnterArena: () => void;
}

const DEG_TO_RAD = Math.PI / 180;

const TEST_DUMMY_BLUEPRINT: CreatureBlueprint = {
  id: "test-dummy",
  name: "Target Buoy",
  color: "#64748b",
  organs: [
    { socket: 0, organId: "BUMPER_SAC", mountAngleOffsetRad: 0 },
    { socket: 4, organId: "BUMPER_SAC", mountAngleOffsetRad: 0 },
  ],
};

export const CreatureLab: React.FC<CreatureLabProps> = ({
  mode,
  roundIndex,
  blueprint,
  ownedBench,
  draftOptions,
  opponentIndex,
  onChangeOpponentIndex,
  onUpdateBlueprint,
  onUpdateBench,
  onClaimDraftOrgan,
  onEnterArena,
}) => {
  const [selectedSocket, setSelectedSocket] = useState<SocketIndex>(0);
  const [draggingFromSocket, setDraggingFromSocket] = useState<SocketIndex | null>(null);
  const [dragOrgan, setDragOrgan] = useState<{
    organId: OrganId;
    fromSocket?: SocketIndex;
    fromBenchIndex?: number;
  } | null>(null);
  const [testDriveResetNonce, setTestDriveResetNonce] = useState(0);

  const { inputRef, activeKeys } = useKeyboardInput(true, () => soundEngine.unlock());

  const testCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const scoutCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const physicsPreview = useMemo(
    () => computeBlueprintPhysicsPreview(blueprint),
    [blueprint]
  );

  const selectedMount = useMemo(
    () => blueprint.organs.find((o) => o.socket === selectedSocket) ?? null,
    [blueprint.organs, selectedSocket]
  );

  const activeOpponent: BotArchetypeMeta =
    BOT_ARCHETYPES[opponentIndex % BOT_ARCHETYPES.length];

  // Embedded Live Test-Drive simulation loop — immediately rebuilds whenever blueprint changes!
  useEffect(() => {
    const canvas = testCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const sim = new ArenaSimulation(
      [
        { blueprint, isPlayer: true, x: -75, y: 0, angle: 0 },
        { blueprint: TEST_DUMMY_BLUEPRINT, isPlayer: false, x: 95, y: 0, angle: Math.PI },
      ],
      {
        seed: 777 + testDriveResetNonce,
        arenaRadius: SIM_CONFIG.testDriveArenaRadius,
        safeRadiusStart: SIM_CONFIG.testDriveArenaRadius - 12,
        enableShrink: false,
        testDriveMode: true,
        physicsOptions: { corrosiveRimEnabled: false },
      }
    );

    const particles = new ParticlePool();
    let rafId = 0;
    let lastTime = performance.now();
    let acc = 0;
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
        acc -= SIM_CONFIG.dt;
      }

      particles.update(frameDt);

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

  const placeOrganAtSocket = (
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
        // Swap sockets
        nextOrgans[existingAtTargetIdx].socket = fromSocket;
      }
      nextOrgans[fromIdx].socket = targetSocket;
      onUpdateBlueprint({ ...blueprint, organs: nextOrgans });
      setSelectedSocket(targetSocket);
      return;
    }

    if (mode === "GAUNTLET") {
      // Moving from Gauntlet owned bench onto target socket
      if (fromBenchIndex === undefined || fromBenchIndex < 0 || fromBenchIndex >= nextBench.length) {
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
    } else {
      // Sandbox / Chaos Pit: free placement of any of the 8 organs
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
    }
  };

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

  const removeSelectedOrgan = () => {
    if (!selectedMount || blueprint.organs.length <= 1) return;
    const nextOrgans = blueprint.organs.filter((o) => o.socket !== selectedSocket);
    if (mode === "GAUNTLET") {
      onUpdateBench([...ownedBench, selectedMount.organId]);
    }
    onUpdateBlueprint({ ...blueprint, organs: nextOrgans });
  };

  const handlePaletteClick = (organId: OrganId, benchIdx?: number) => {
    // If selected socket is empty, place there; otherwise place in first empty socket or replace selected
    const isOccupied = blueprint.organs.some((o) => o.socket === selectedSocket);
    let target: SocketIndex = selectedSocket;
    if (isOccupied) {
      const empty = SOCKET_INDICES.find(
        (s) => !blueprint.organs.some((o) => o.socket === s)
      );
      if (empty !== undefined) target = empty;
    }
    placeOrganAtSocket(organId, target, undefined, benchIdx);
  };

  const selectedAngleDeg = selectedMount
    ? Math.round(selectedMount.mountAngleOffsetRad / DEG_TO_RAD)
    : 0;

  // Spin torque direction readability
  const spinTorqueNormalized = Math.max(-1, Math.min(1, physicsPreview.netSpinTorque / 140000));
  const spinLabel =
    Math.abs(physicsPreview.netSpinTorque) < 12000
      ? "Balanced"
      : physicsPreview.netSpinTorque > 0
      ? "Clockwise Spin"
      : "Counter-CW Spin";

  return (
    <div className="grid grid-cols-12 gap-3 flex-1 min-h-0 p-3 max-w-[1600px] w-full mx-auto">
      {/* LEFT COLUMN (3 cols): Draft Choices or Organ Palette */}
      <aside className="col-span-3 flex flex-col min-h-0 bg-[#0b1722]/90 border border-slate-800/80 rounded-xl p-3 gap-2.5">
        {mode === "GAUNTLET" && draftOptions && draftOptions.length > 0 ? (
          <div className="flex flex-col gap-2 pb-2.5 border-b border-slate-800/80 shrink-0">
            <div className="flex items-baseline justify-between">
              <h2 className="text-sm font-semibold text-cyan-300 tracking-tight">
                Round {roundIndex + 1} Organ Draft
              </h2>
              <span className="text-xs text-slate-400">Pick 1 of 3</span>
            </div>
            <div className="flex flex-col gap-1.5">
              {draftOptions.map((orgId) => {
                const spec = ORGAN_SPECS[orgId];
                return (
                  <button
                    key={orgId}
                    onClick={() => {
                      soundEngine.unlock();
                      onClaimDraftOrgan(orgId);
                    }}
                    className="group flex items-start gap-2.5 p-2 rounded-lg bg-cyan-950/40 hover:bg-cyan-900/50 border border-cyan-500/35 hover:border-cyan-400 text-left transition-colors cursor-pointer"
                  >
                    <div className="mt-0.5 shrink-0">
                      <OrganIcon organId={orgId} size={24} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-100 truncate">
                          {spec.name}
                        </span>
                        <span className="text-[11px] text-cyan-300 whitespace-nowrap shrink-0">
                          Claim
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 leading-snug line-clamp-2 mt-0.5">
                        {spec.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        <div className="flex items-baseline justify-between shrink-0">
          <h2 className="text-sm font-semibold text-slate-100 tracking-tight">
            {mode === "GAUNTLET" ? "Organ Bench" : "Modular Organs"}
          </h2>
          <span className="text-xs text-slate-400">
            {mode === "GAUNTLET"
              ? `${blueprint.organs.length}/8 Mounted · ${ownedBench.length} Spare`
              : "Click or drag to socket"}
          </span>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto pr-1 flex flex-col gap-1.5">
          {mode === "GAUNTLET" ? (
            ownedBench.length === 0 ? (
              <div className="flex-1 flex flex-col justify-center items-center text-center px-3 py-6 text-xs text-slate-400 border border-dashed border-slate-800 rounded-lg">
                <p className="text-slate-300 font-medium">All owned organs mounted</p>
                <p className="mt-1 leading-relaxed">
                  Drag organs between sockets on the core, rotate angles freely, or win a round to draft a new organ.
                </p>
              </div>
            ) : (
              ownedBench.map((orgId, idx) => {
                const spec = ORGAN_SPECS[orgId];
                return (
                  <button
                    key={`${orgId}-${idx}`}
                    draggable
                    onDragStart={() => setDragOrgan({ organId: orgId, fromBenchIndex: idx })}
                    onDragEnd={() => setDragOrgan(null)}
                    onClick={() => handlePaletteClick(orgId, idx)}
                    className="flex items-center gap-2.5 p-2 rounded-lg bg-[#0f1f2d] hover:bg-[#152a3d] border border-slate-800 hover:border-slate-600 text-left transition-colors cursor-grab active:cursor-grabbing"
                  >
                    <OrganIcon organId={orgId} size={24} className="shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-100 truncate">
                          {spec.name}
                        </span>
                        <span className="text-[11px] font-mono text-slate-400 shrink-0">
                          {spec.mass.toFixed(1)}kg
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 truncate">{spec.role}</p>
                    </div>
                  </button>
                );
              })
            )
          ) : (
            ALL_ORGAN_IDS.map((orgId) => {
              const spec = ORGAN_SPECS[orgId];
              return (
                <button
                  key={orgId}
                  draggable
                  onDragStart={() => setDragOrgan({ organId: orgId })}
                  onDragEnd={() => setDragOrgan(null)}
                  onClick={() => handlePaletteClick(orgId)}
                  className="flex items-start gap-2.5 p-2 rounded-lg bg-[#0f1f2d] hover:bg-[#152a3d] border border-slate-800 hover:border-cyan-500/40 text-left transition-colors cursor-grab active:cursor-grabbing"
                >
                  <OrganIcon organId={orgId} size={24} className="shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-100 truncate">
                        {spec.name}
                      </span>
                      <span className="text-[11px] font-mono text-slate-400 shrink-0">
                        {spec.mass.toFixed(1)}kg
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 leading-snug line-clamp-2">
                      {spec.description}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* CENTER COLUMN (5 cols): Interactive Radial Core Blueprint + Thrust/Spin Vector Preview */}
      <section className="col-span-5 flex flex-col min-h-0 bg-[#0b1722]/90 border border-slate-800/80 rounded-xl p-3 gap-2">
        <div className="flex items-center justify-between gap-2 shrink-0">
          <div>
            <h2 className="text-sm font-semibold text-slate-100 tracking-tight">
              Creature Blueprint
            </h2>
            <p className="text-xs text-slate-400">
              Click a socket to rotate · Drag sockets to reposition
            </p>
          </div>
          <div className="text-right text-xs text-slate-400 font-mono tabular-nums">
            <span>{physicsPreview.totalMass.toFixed(1)} kg</span>
            <span className="mx-1.5 text-slate-600">·</span>
            <span>I {(physicsPreview.momentOfInertia / 1000).toFixed(1)}k</span>
          </div>
        </div>

        {/* Interactive Radial Socket Blueprint SVG */}
        <div className="flex-1 min-h-0 flex items-center justify-center relative">
          <svg
            viewBox="-150 -138 300 276"
            className="w-full h-full max-h-[360px] select-none"
            onPointerLeave={() => setDraggingFromSocket(null)}
          >
            <defs>
              <radialGradient id="labCoreGrad" cx="40%" cy="35%" r="65%">
                <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.55" />
                <stop offset="65%" stopColor="#0284c7" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#082f49" stopOpacity="0.9" />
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

            {/* Depth rings & forward heading axis */}
            <circle cx="0" cy="0" r="118" fill="none" stroke="rgba(56,189,248,0.08)" strokeDasharray="4 6" />
            <circle cx="0" cy="0" r="82" fill="none" stroke="rgba(148,163,184,0.14)" />
            <line x1="-125" y1="0" x2="128" y2="0" stroke="rgba(148,163,184,0.12)" strokeDasharray="3 5" />
            <text x="122" y="-7" textAnchor="end" fill="#64748b" fontSize="9" fontWeight="600">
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
                strokeWidth={2 + Math.abs(spinTorqueNormalized) * 2}
                strokeLinecap="round"
                markerEnd="url(#arrowSpin)"
                opacity="0.85"
              />
            )}

            {/* Central Organism Core */}
            <circle
              cx="0"
              cy="0"
              r="54"
              fill="url(#labCoreGrad)"
              stroke="#38bdf8"
              strokeWidth="2.5"
            />
            <circle cx="-8" cy="0" r="18" fill="rgba(56,189,248,0.28)" />
            {/* Directional Eyes */}
            <circle cx="22" cy="-14" r="6" fill="#040a10" />
            <circle cx="24" cy="-14" r="2.6" fill="#f8fafc" />
            <circle cx="22" cy="14" r="6" fill="#040a10" />
            <circle cx="24" cy="14" r="2.6" fill="#f8fafc" />

            {/* 8 Clickable & Droppable Radial Sockets */}
            {SOCKET_INDICES.map((socketIdx) => {
              const ang = getSocketAngleRad(socketIdx);
              const sx = Math.cos(ang) * 76;
              const sy = Math.sin(ang) * 76;
              const mount = blueprint.organs.find((o) => o.socket === socketIdx);
              const isSelected = selectedSocket === socketIdx;
              const spec = mount ? ORGAN_SPECS[mount.organId] : null;
              const totalAngleDeg = mount
                ? ((ang + mount.mountAngleOffsetRad) * 180) / Math.PI
                : (ang * 180) / Math.PI;

              const vec = physicsPreview.organVectors.find((v) => v.socket === socketIdx);

              return (
                <g
                  key={socketIdx}
                  transform={`translate(${sx}, ${sy})`}
                  onClick={() => setSelectedSocket(socketIdx)}
                  onPointerDown={() => {
                    setSelectedSocket(socketIdx);
                    if (mount) {
                      setDraggingFromSocket(socketIdx);
                    }
                  }}
                  onPointerUp={() => {
                    if (draggingFromSocket !== null && draggingFromSocket !== socketIdx) {
                      const srcMount = blueprint.organs.find(
                        (o) => o.socket === draggingFromSocket
                      );
                      if (srcMount) {
                        placeOrganAtSocket(srcMount.organId, socketIdx, draggingFromSocket);
                      }
                    }
                    setDraggingFromSocket(null);
                  }}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragOrgan) {
                      placeOrganAtSocket(
                        dragOrgan.organId,
                        socketIdx,
                        dragOrgan.fromSocket,
                        dragOrgan.fromBenchIndex
                      );
                      setDragOrgan(null);
                    }
                  }}
                  className="cursor-pointer"
                >
                  {/* Selection Halo */}
                  {(isSelected || draggingFromSocket === socketIdx) && (
                    <circle
                      cx="0"
                      cy="0"
                      r="25"
                      fill={
                        draggingFromSocket === socketIdx
                          ? "rgba(251, 191, 36, 0.16)"
                          : "rgba(56,189,248,0.12)"
                      }
                      stroke={draggingFromSocket === socketIdx ? "#fbbf24" : "#38bdf8"}
                      strokeWidth="1.8"
                      strokeDasharray="4 3"
                    />
                  )}

                  {/* Socket Base Ring */}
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
                  />

                  {/* Mounted Organ Orientation Indicator + Short Label */}
                  {mount && spec ? (
                    <g>
                      <g transform={`rotate(${totalAngleDeg})`}>
                        {/* Direction pointer showing mounted organ aim/nozzle */}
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
                  {vec && vec.kind !== "NONE" && (
                    <line
                      x1="0"
                      y1="0"
                      x2={vec.vx * 42}
                      y2={vec.vy * 42}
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

        {/* Selected Socket Inspector & Angle/Flip Controls */}
        <div className="bg-[#0f1f2d] border border-slate-800 rounded-lg p-2.5 flex flex-col gap-2 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {selectedMount ? (
                <>
                  <OrganIcon organId={selectedMount.organId} size={20} className="shrink-0" />
                  <span className="text-xs font-semibold text-slate-100 truncate">
                    {ORGAN_SPECS[selectedMount.organId].name}
                  </span>
                  <span className="text-xs text-slate-500">·</span>
                  <span className="text-xs text-slate-400 whitespace-nowrap">
                    {SOCKET_LABELS[selectedSocket]}
                  </span>
                </>
              ) : (
                <span className="text-xs text-slate-400">
                  Empty Socket ({SOCKET_LABELS[selectedSocket]}) — pick an organ from the left panel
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
                  onClick={removeSelectedOrgan}
                  disabled={blueprint.organs.length <= 1}
                  title="Remove Organ"
                  className="p-1.5 rounded-md bg-slate-800/80 hover:bg-rose-900/70 disabled:opacity-35 text-rose-300 transition-colors cursor-pointer disabled:cursor-not-allowed"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Exact Allowed Mount Angles (-60, -30, 0, +30, +60, 180) + Move Socket quick controls */}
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

            <div className="flex items-center gap-2 text-[11px] text-slate-400 whitespace-nowrap">
              <span className="text-amber-300 font-medium">{spinLabel}</span>
            </div>
          </div>

          {/* Quick Reposition Row: Move selected organ to any socket with 1 click */}
          {selectedMount && (
            <div className="flex items-center gap-1 pt-1 border-t border-slate-800/70">
              <span className="text-[11px] text-slate-500 mr-1 whitespace-nowrap">Move to:</span>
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

      {/* RIGHT COLUMN (4 cols): Embedded Live Test-Drive Box + Opponent Scouting */}
      <aside className="col-span-4 flex flex-col min-h-0 gap-3">
        {/* Live Test-Drive Box */}
        <div className="flex-[1.55] min-h-0 flex flex-col bg-[#0b1722]/90 border border-slate-800/80 rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-3 py-2 border-b border-slate-800/80 shrink-0">
            <div className="flex items-baseline gap-2">
              <h2 className="text-sm font-semibold text-slate-100 tracking-tight">
                Live Test-Drive
              </h2>
              <span className="text-xs text-slate-400">Try WASD · Space · J</span>
            </div>
            <button
              onClick={() => setTestDriveResetNonce((n) => n + 1)}
              title="Reset Test-Drive Pose"
              className="flex items-center gap-1 px-2 py-1 text-xs text-slate-300 hover:text-white bg-slate-800/70 hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              Reset
            </button>
          </div>
          <div className="flex-1 min-h-0 relative bg-[#071018]">
            <canvas ref={testCanvasRef} className="w-full h-full block" />
            {/* Compact key indicator overlay */}
            <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between pointer-events-none text-[11px] font-mono">
              <div className="flex items-center gap-1 bg-[#071018]/80 border border-slate-800/90 rounded-md px-2 py-1">
                <span className={activeKeys.up ? "text-cyan-300 font-bold" : "text-slate-500"}>W</span>
                <span className={activeKeys.left ? "text-cyan-300 font-bold" : "text-slate-500"}>A</span>
                <span className={activeKeys.down ? "text-cyan-300 font-bold" : "text-slate-500"}>S</span>
                <span className={activeKeys.right ? "text-cyan-300 font-bold" : "text-slate-500"}>D</span>
                <span className="mx-1 text-slate-700">·</span>
                <span className={activeKeys.boost ? "text-amber-300 font-bold" : "text-slate-500"}>SPACE</span>
                <span className="mx-1 text-slate-700">·</span>
                <span className={activeKeys.fire ? "text-lime-300 font-bold" : "text-slate-500"}>J/E</span>
              </div>
              <span className="text-slate-500 bg-[#071018]/80 px-2 py-1 rounded-md border border-slate-800/70">
                Live 240Hz Physics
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
              <p className="text-sm font-semibold text-slate-100 truncate">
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
            <div className="min-w-0 flex-1 flex flex-col gap-1.5">
              <p className="text-xs text-slate-300 leading-snug">
                {activeOpponent.tagline}
              </p>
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
            className="w-full py-2.5 px-4 rounded-lg bg-cyan-500 hover:bg-cyan-400 active:bg-cyan-600 text-slate-950 font-display font-bold text-sm tracking-wide transition-colors cursor-pointer shrink-0 whitespace-nowrap"
          >
            {mode === "GAUNTLET"
              ? `Enter Arena — Round ${roundIndex + 1}`
              : mode === "CHAOS_PIT"
              ? "Enter 4-Creature Chaos Pit"
              : "Enter Sandbox Duel"}
          </button>
        </div>
      </aside>
    </div>
  );
};
