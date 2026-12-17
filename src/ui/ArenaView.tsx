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
  Keyboard,
  Heart,
  Volume2,
  VolumeX,
  Home,
  MessageSquare,
} from "lucide-react";
import {
  CORE_BODY_PLANS,
  MUTATION_SPECS,
  ORGAN_SPECS,
  SIM_CONFIG,
  SYNERGY_SPECS,
} from "../config.ts";
import { soundEngine } from "../audio/soundEngine.ts";
import {
  renderArenaSnapshot,
  screenToWorld,
  updateFollowCamera,
  type CameraState,
} from "../render/canvasRenderer.ts";
import { ParticlePool } from "../render/particles.ts";
import { computeBotInput } from "../sim/botAI.ts";
import { ArenaSimulation } from "../sim/engine.ts";
import { computeActiveSynergies } from "../sim/synergies.ts";
import type {
  ControlInput,
  ControlScheme,
  CreatureBlueprint,
  GameMode,
  OrganId,
  SimSnapshot,
} from "../sim/types.ts";
import { useKeyboardInput } from "./useKeyboardInput.ts";
import { OrganIcon } from "./OrganIcons.tsx";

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
}

interface HudState {
  tick: number;
  winnerId: string | null;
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
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [paused, setPaused] = useState(false);
  const [showCallouts, setShowCallouts] = useState(true);
  const pausedRef = useRef(false);
  pausedRef.current = paused;
  const showCalloutsRef = useRef(true);
  showCalloutsRef.current = showCallouts;
  const controlSchemeRef = useRef<ControlScheme>(controlScheme);
  controlSchemeRef.current = controlScheme;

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
  } = useKeyboardInput(!paused, controlScheme, () => soundEngine.unlock());

  const playerSynergies = useMemo(
    () => computeActiveSynergies(playerBlueprint.organs),
    [playerBlueprint.organs]
  );

  const [hud, setHud] = useState<HudState>(() => {
    const playerPlan = CORE_BODY_PLANS[playerBlueprint.coreBodyPlan ?? "DRIFTER"];
    return {
      tick: 0,
      winnerId: null,
      playerHp: playerPlan.maxHp,
      playerMaxHp: playerPlan.maxHp,
      playerAlive: true,
      playerIntactLimbs: playerBlueprint.organs.length,
      playerTotalLimbs: playerBlueprint.organs.length,
      playerOrgans: playerBlueprint.organs.map((o) => ({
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
      opponents: opponentBlueprints.map((bp, i) => {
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
      }),
      koCause: null,
      nemesisOrganId: null,
      nemesisDamage: 0,
    };
  });

  const spawnsKey = useMemo(
    () =>
      `${seed}|${playerBlueprint.id}|${playerBlueprint.coreBodyPlan ?? "DRIFTER"}|${playerBlueprint.organs.length}|${(
        playerBlueprint.mutations ?? []
      ).join(",")}|${opponentBlueprints.map((b) => b.id).join(",")}`,
    [seed, playerBlueprint, opponentBlueprints]
  );

  // Escape key pauses/resumes; Enter continues cleanly after match ends
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Escape") {
        if (hud.winnerId === null) {
          e.preventDefault();
          setPaused((p) => !p);
        }
      } else if (e.code === "Enter" && hud.winnerId !== null) {
        e.preventDefault();
        const won = hud.winnerId === playerBlueprint.id;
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
    hud.winnerId,
    hud.nemesisOrganId,
    hud.nemesisDamage,
    playerBlueprint.id,
    mode,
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

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const sim = new ArenaSimulation(
      [
        { blueprint: playerBlueprint, isPlayer: true },
        ...opponentBlueprints.map((bp) => ({ blueprint: bp, isPlayer: false })),
      ],
      { seed, enableArenaToys: true, enableBlooms: true }
    );

    const particles = new ParticlePool();
    soundEngine.resetCursor();

    let rafId = 0;
    let lastTime = performance.now();
    const startTime = lastTime;
    let acc = 0;
    let shakeAmp = 0;
    let hudSyncCounter = 0;
    let koCause: string | null = null;
    let latestSnap: SimSnapshot = sim.getSnapshot();

    const p0 = latestSnap.creatures[0];
    cameraRef.current = {
      x: p0?.x ?? -SIM_CONFIG.duelSpawnDistance,
      y: p0?.y ?? 0,
      zoom: 0.9,
    };

    const syncHud = (snap: SimSnapshot) => {
      const player = snap.creatures[0];
      const playerIntact = player
        ? player.organs.filter((o) => !o.severed).length
        : 0;
      const opps = snap.creatures
        .slice(1)
        .filter((o) => !o.isClone)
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
      setHud({
        tick: snap.tick,
        winnerId: snap.winnerId,
        playerHp: player?.hp ?? 0,
        playerMaxHp: player?.maxHp ?? SIM_CONFIG.coreMaxHp,
        playerAlive: player?.alive ?? false,
        playerIntactLimbs: playerIntact,
        playerTotalLimbs: player?.organs.length ?? 0,
        playerOrgans: (player?.organs ?? []).map((o) => ({
          nodeId: o.node.nodeId,
          label: ORGAN_SPECS[o.node.organId].shortLabel,
          color: ORGAN_SPECS[o.node.organId].accentColor,
          severed: o.severed,
          damaged: !o.severed && o.maxHp > 0 && o.hp / o.maxHp < SIM_CONFIG.limbDamagedVisualThreshold,
        })),
        playerSuperchargeSec: player ? player.superchargeTicks / SIM_CONFIG.tickRate : 0,
        playerApexSurgeSec: player ? player.apexSurgeTicks / SIM_CONFIG.tickRate : 0,
        activeBloomCount: activeBlooms.length,
        apexBloomActive: activeBlooms.some((b) => b.isApex),
        opponents: opps,
        koCause,
        nemesisOrganId: snap.playerNemesisOrganId ?? null,
        nemesisDamage: snap.playerNemesisDamage ?? 0,
      });
    };

    syncHud(latestSnap);

    const loop = (now: number) => {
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
              if (c.isPlayer) {
                inputs[c.id] = inputRef.current;
              } else if (!c.isClone) {
                inputs[c.id] = computeBotInput(c, latestSnap);
              }
            }
            latestSnap = sim.step(inputs);
            particles.ingestSnapshot(latestSnap);
            soundEngine.processSnapshot(latestSnap);

            for (const cue of latestSnap.cues) {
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

            if (latestSnap.winnerId !== null && !koCause) {
              if (latestSnap.winnerId === "DRAW") {
                koCause = "Mutual Abyssal Annihilation";
              } else {
                koCause =
                  latestSnap.winnerId === playerBlueprint.id
                    ? "Rival Organism Neutralized"
                    : "Your Organism Core Breached";
              }
              syncHud(latestSnap);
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
          false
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
        });
        ctx.restore();
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [spawnsKey, playerBlueprint, opponentBlueprints, seed, inputRef, setMouseWorldAim]);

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
  const playerWon = hud.winnerId === playerBlueprint.id;
  const isGauntletFinalWin = mode === "GAUNTLET" && playerWon && roundIndex >= 4;

  const hasBoostOrgan =
    playerBlueprint.organs.some(
      (o) => o.organId === "JET_FLAGELLA" || o.organId === "BUMPER_SAC"
    ) || (playerBlueprint.mutations ?? []).includes("GRAVITY_STOMACH");
  const hasFireOrgan = playerBlueprint.organs.some(
    (o) =>
      o.organId === "HARPOON_TENDRIL" ||
      o.organId === "RECOIL_SPITTER" ||
      o.organId === "VOLATILE_BLISTER"
  );

  const playerHpPct = Math.max(0, Math.min(100, (hud.playerHp / hud.playerMaxHp) * 100));
  const lowHpDanger = hud.playerAlive && playerHpPct < 30;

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
              {mode === "GAUNTLET"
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

      {/* Top Frameless Game HUD */}
      <div className="absolute top-0 left-0 right-0 px-5 pt-4 pb-10 flex items-start justify-between gap-4 pointer-events-none bg-gradient-to-b from-[#040b12]/75 via-[#040b12]/25 to-transparent">
        {/* Player Gauge (Top-Left) */}
        <div className="w-72 flex flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-display font-bold text-sm text-slate-50 truncate drop-shadow">
                {playerBlueprint.name}
              </span>
              {mode === "GAUNTLET" && (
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
              {Math.ceil(hud.playerHp)}
              <span className="text-slate-400 font-normal">/{hud.playerMaxHp}</span>
            </span>
          </div>

          {/* Fighting-Game Health Bar with Delayed Impact Drain Trail */}
          <div className="relative h-3 rounded-sm bg-slate-950/85 border border-slate-700/70 overflow-hidden shadow-[0_2px_12px_rgba(0,0,0,0.45)]">
            {/* Delayed white-amber damage drain bar */}
            <div
              className="absolute inset-y-0 left-0 bg-rose-300/75 transition-[width] duration-500 ease-out"
              style={{ width: `${playerHpPct}%` }}
            />
            {/* Live HP fill */}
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
                    : playerBlueprint.color,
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
          <div className="font-mono text-base font-bold tabular-nums text-slate-100 drop-shadow">
            {elapsedSec.toFixed(1)}s
          </div>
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
                : "Open Water"
              : `Apex Bloom in ${Math.ceil(apexStartsIn)}s${
                  hud.activeBloomCount > 0 ? ` · ${hud.activeBloomCount} Active` : ""
                }`}
          </div>
        </div>

        {/* Rival Gauges + Subtle Pause Button (Top-Right) */}
        <div className="flex items-start gap-3">
          <div className="w-60 flex flex-col gap-2">
            {hud.opponents.map((opp) => {
              const oppPct = Math.max(0, Math.min(100, (opp.hp / opp.maxHp) * 100));
              return (
                <div
                  key={opp.id}
                  className={`flex flex-col gap-1 transition-opacity ${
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
                  <div className="relative h-2 rounded-sm bg-slate-950/85 border border-slate-700/70 overflow-hidden">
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

          <button
            onClick={() => setPaused((p) => !p)}
            title="Pause (Esc)"
            aria-label="Pause Game"
            className="pointer-events-auto w-9 h-9 rounded-lg bg-[#07131e]/75 hover:bg-[#0e2234] border border-slate-700/70 text-slate-200 flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            {paused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Quiet Diegetic Bottom Keycaps (No bulky bar or web buttons) */}
      <div className="absolute bottom-3.5 left-1/2 -translate-x-1/2 flex items-center gap-4 text-[11px] font-mono pointer-events-none opacity-70">
        <span
          className={
            activeKeys.up || activeKeys.down || activeKeys.left || activeKeys.right
              ? "text-cyan-300 font-semibold"
              : "text-slate-400"
          }
        >
          [WASD] Swim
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

      {/* Game Pause Menu (Esc) */}
      {paused && !matchEnded && (
        <div className="absolute inset-0 z-30 bg-[#030910]/75 backdrop-blur-xs flex items-center justify-center p-4 animate-overlay-in">
          <div className="bg-[#091622] border border-slate-700/80 rounded-2xl p-6 w-96 shadow-2xl flex flex-col gap-5 animate-game-in">
            <div className="text-center">
              <h2 className="text-2xl font-display font-bold text-slate-50">Paused</h2>
              <p className="mt-1 text-xs text-slate-400">
                {playerBlueprint.organs
                  .map((o) => ORGAN_SPECS[o.organId].shortLabel)
                  .join(" · ")}
              </p>
              {(playerSynergies.length > 0 ||
                (playerBlueprint.mutations?.length ?? 0) > 0) && (
                <p className="mt-1 text-xs text-amber-300/90">
                  {[
                    ...playerSynergies.map((s) => SYNERGY_SPECS[s.id].name),
                    ...(playerBlueprint.mutations ?? []).map(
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
                      controlScheme === "MOUSE_AIM" ? "KEYBOARD" : "MOUSE_AIM"
                    )
                  }
                  className="py-2 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-xs font-medium text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  {controlScheme === "MOUSE_AIM" ? (
                    <>
                      <Crosshair className="w-3.5 h-3.5 text-cyan-300" />
                      Mouse-Aim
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
            </div>

            <div className="flex flex-col gap-2">
              <button
                onClick={() => setPaused(false)}
                className="w-full py-2.5 rounded-xl bg-cyan-400 hover:bg-cyan-300 active:scale-[0.98] text-slate-950 font-display font-bold text-sm transition-all cursor-pointer"
              >
                Resume
              </button>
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
            </div>
          </div>
        </div>
      )}

      {/* Match Outcome Modal */}
      {matchEnded && (
        <div className="absolute inset-0 z-30 bg-[#030910]/80 backdrop-blur-xs flex items-center justify-center p-4 animate-overlay-in">
          <div className="bg-[#091622] border border-slate-700/90 rounded-2xl p-6 w-[400px] text-center flex flex-col gap-4 shadow-2xl animate-game-in">
            <div className="flex flex-col items-center gap-2">
              <div
                className={`w-14 h-14 rounded-2xl flex items-center justify-center ${
                  playerWon
                    ? "bg-cyan-500/18 text-cyan-300 border border-cyan-400/45"
                    : "bg-rose-500/18 text-rose-300 border border-rose-400/45"
                }`}
              >
                {playerWon ? <Trophy className="w-7 h-7" /> : <Skull className="w-7 h-7" />}
              </div>
              <h2 className="text-3xl font-display font-extrabold text-slate-50">
                {isGauntletFinalWin
                  ? "Apex Hunter"
                  : playerWon
                  ? "Victory"
                  : "Eliminated"}
              </h2>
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

            {mode === "GAUNTLET" && !playerWon && (() => {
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

            <div className="flex flex-col gap-2 pt-1">
              {mode === "GAUNTLET" && playerWon ? (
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
              ) : mode === "GAUNTLET" && !playerWon ? (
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
                </>
              )}
              <span className="text-[11px] font-mono text-slate-500">
                Press Enter to continue
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
