import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  RotateCcw,
  ArrowLeft,
  Trophy,
  Skull,
  Pause,
  Play,
  MessageSquare,
  Sparkles,
  Crosshair,
  Keyboard,
  Heart,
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

interface ArenaViewProps {
  mode: GameMode;
  controlScheme: ControlScheme;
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
  playerSpeed: number;
  playerSpin: number;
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
  onChangeControlScheme,
  roundIndex,
  gauntletHearts = SIM_CONFIG.gauntletMaxHearts,
  seed,
  playerBlueprint,
  opponentBlueprints,
  onMatchComplete,
  onRematch,
  onBackToLab,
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

  // Screen-space cursor & dynamic follow-camera refs (re-projected every frame so aim stays locked!)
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
      playerSpeed: 0,
      playerSpin: 0,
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

  // Window-level pointerup / blur safety so LMB/RMB never get stuck if released off-canvas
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
        playerSpeed: player ? Math.hypot(player.vx, player.vy) : 0,
        playerSpin: player ? Math.abs(player.angularVelocity) : 0,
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

      // Re-project mouse screen position into world space against current follow-camera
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

            // Visceral damped camera shake scaled by impact drama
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

        // Update dynamic follow-camera with subtle look-ahead toward mouse aim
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

  const playerKbRisk =
    1 + Math.max(0, 1 - hud.playerHp / hud.playerMaxHp) * SIM_CONFIG.lowHpKnockbackScale;

  return (
    <div className="relative flex-1 min-h-0 w-full bg-[#060e16] overflow-hidden select-none">
      {/* Full-Viewport Open-Water 2D Physics Arena Canvas */}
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

      {/* Top Non-Obstructive Combat HUD */}
      <div className="absolute top-3 left-4 right-4 flex items-start justify-between gap-4 pointer-events-none">
        {/* Player Vitals Card */}
        <div className="w-72 bg-[#0b1722]/88 backdrop-blur-sm border border-cyan-400/50 rounded-xl px-3.5 py-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-semibold text-cyan-200 truncate">
              {playerBlueprint.name} ·{" "}
              <span className="text-slate-400 font-normal">
                {CORE_BODY_PLANS[playerBlueprint.coreBodyPlan ?? "DRIFTER"].name}
              </span>
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-100 shrink-0">
              {Math.ceil(hud.playerHp)} / {hud.playerMaxHp}
            </span>
          </div>
          {mode === "GAUNTLET" && (
            <div className="mt-1 flex items-center gap-1 text-[11px] text-rose-300">
              {Array.from({ length: SIM_CONFIG.gauntletMaxHearts }, (_, i) => (
                <Heart
                  key={i}
                  className={`w-3 h-3 ${
                    i < gauntletHearts
                      ? "fill-rose-400 text-rose-400"
                      : "text-slate-700"
                  }`}
                />
              ))}
              <span className="ml-1 font-mono tabular-nums text-[10px] text-slate-400">
                Round {roundIndex + 1}/5
              </span>
            </div>
          )}
          <div className="mt-1.5 h-2 rounded-full bg-slate-900 overflow-hidden">
            <div
              className="h-full transition-[width] duration-75"
              style={{
                width: `${Math.max(0, Math.min(100, (hud.playerHp / hud.playerMaxHp) * 100))}%`,
                backgroundColor:
                  hud.playerApexSurgeSec > 0
                    ? "#facc15"
                    : hud.playerSuperchargeSec > 0
                    ? "#38bdf8"
                    : playerBlueprint.color,
              }}
            />
          </div>
          <div className="mt-1.5 flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-400">
            <span
              className={
                hud.playerIntactLimbs < hud.playerTotalLimbs
                  ? "text-amber-300 font-semibold"
                  : "text-slate-300"
              }
            >
              Limbs {hud.playerIntactLimbs}/{hud.playerTotalLimbs}
            </span>
            <span>{Math.round(hud.playerSpeed)} px/s</span>
            <span className={playerKbRisk >= 1.6 ? "text-amber-300 font-semibold" : ""}>
              KB {playerKbRisk.toFixed(1)}x
            </span>
          </div>
          {hud.playerOrgans.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1">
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
          {(hud.playerApexSurgeSec > 0 || hud.playerSuperchargeSec > 0) && (
            <div className="mt-1.5 flex items-center gap-1.5 text-[11px] font-semibold">
              {hud.playerApexSurgeSec > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-amber-200 flex items-center gap-1 font-mono tabular-nums">
                  <Sparkles className="w-3 h-3" />
                  APEX SURGE {hud.playerApexSurgeSec.toFixed(1)}s
                </span>
              )}
              {hud.playerSuperchargeSec > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 font-mono tabular-nums">
                  SUPERCHARGE {hud.playerSuperchargeSec.toFixed(1)}s
                </span>
              )}
            </div>
          )}
        </div>

        {/* Center Open-Water Timer, Bloom Objective Status, Callouts & Pause */}
        <div className="flex items-center gap-2 pointer-events-auto">
          <div className="bg-[#0b1722]/88 backdrop-blur-sm border border-slate-800/90 rounded-xl px-4 py-2 text-center">
            <div className="text-sm font-mono font-bold tabular-nums text-slate-100">
              {elapsedSec.toFixed(1)}s
            </div>
            <div
              className={`text-[11px] font-medium whitespace-nowrap ${
                hud.apexBloomActive
                  ? "text-amber-300 font-semibold"
                  : hud.activeBloomCount > 0
                  ? "text-cyan-300"
                  : "text-slate-400"
              }`}
            >
              {hud.apexBloomActive
                ? "Golden Apex Bloom at Center!"
                : apexPassed
                ? hud.activeBloomCount > 0
                  ? `${hud.activeBloomCount} Biomass Bloom${hud.activeBloomCount > 1 ? "s" : ""} Active`
                  : "Open Water · Hunt & Sever"
                : `Apex Bloom in ${Math.ceil(apexStartsIn)}s${
                    hud.activeBloomCount > 0 ? ` · ${hud.activeBloomCount} Active` : ""
                  }`}
            </div>
          </div>

          <button
            onClick={() => setShowCallouts((s) => !s)}
            title={showCallouts ? "Hide Floating Callouts" : "Show Floating Callouts"}
            className={`px-2.5 py-2.5 rounded-xl border text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              showCallouts
                ? "bg-[#0b1722]/88 border-cyan-500/40 text-cyan-200 hover:bg-slate-800"
                : "bg-[#0b1722]/88 border-slate-800 text-slate-400 hover:text-slate-200"
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            Callouts
          </button>

          <button
            onClick={() => setPaused((p) => !p)}
            title={paused ? "Resume" : "Pause"}
            className="p-2.5 rounded-xl bg-[#0b1722]/88 hover:bg-slate-800 border border-slate-800/90 text-slate-200 transition-colors cursor-pointer"
          >
            {paused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
          </button>
        </div>

        {/* Color-Matched Opponent Vitals Cards */}
        <div className="w-64 flex flex-col gap-1.5">
          {hud.opponents.map((opp) => (
            <div
              key={opp.id}
              className={`bg-[#0b1722]/88 backdrop-blur-sm border rounded-xl px-3.5 py-2 ${
                !opp.alive ? "opacity-40" : ""
              }`}
              style={{
                borderColor: opp.alive
                  ? opp.apexSurged
                    ? "rgba(250, 204, 21, 0.75)"
                    : `${opp.color}55`
                  : "rgba(30,41,59,0.7)",
              }}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span
                  className="text-xs font-semibold truncate"
                  style={{ color: opp.color }}
                >
                  {opp.name}
                </span>
                <span className="text-xs font-mono tabular-nums text-slate-200">
                  {opp.alive ? `${Math.ceil(opp.hp)} / ${opp.maxHp}` : "KO"}
                </span>
              </div>
              <div className="mt-1 h-1.5 rounded-full bg-slate-900 overflow-hidden">
                <div
                  className="h-full transition-[width] duration-75"
                  style={{
                    width: `${Math.max(0, Math.min(100, (opp.hp / opp.maxHp) * 100))}%`,
                    backgroundColor: opp.apexSurged ? "#facc15" : opp.color,
                  }}
                />
              </div>
              {opp.alive && (
                <div className="mt-1 flex items-center justify-between text-[10px] font-mono tabular-nums text-slate-400">
                  <span>
                    Limbs {opp.intactLimbs}/{opp.totalLimbs}
                  </span>
                  {opp.apexSurged ? (
                    <span className="text-amber-300 font-semibold">APEX</span>
                  ) : opp.supercharged ? (
                    <span className="text-cyan-300 font-semibold">SUPER</span>
                  ) : null}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Compact Bottom Keybind Strip */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-3 bg-[#0b1722]/90 backdrop-blur-sm border border-slate-800/90 rounded-xl px-4 py-2 text-xs pointer-events-none">
        <div className="flex items-center gap-1.5">
          <kbd
            className={`px-1.5 py-0.5 rounded font-mono text-[11px] border ${
              activeKeys.up || activeKeys.down || activeKeys.left || activeKeys.right
                ? "bg-cyan-500/25 border-cyan-400 text-cyan-200"
                : "bg-slate-900 border-slate-700 text-slate-300"
            }`}
          >
            WASD
          </kbd>
          <span className="text-slate-400 whitespace-nowrap">Swim</span>
        </div>

        <span className="text-slate-700">·</span>

        {controlScheme === "MOUSE_AIM" ? (
          <>
            <div className="flex items-center gap-1.5">
              <kbd className="px-1.5 py-0.5 rounded font-mono text-[11px] border bg-slate-900 border-slate-700 text-cyan-200">
                Mouse
              </kbd>
              <span className="text-slate-400 whitespace-nowrap">Aim &amp; Whip</span>
            </div>

            <span className="text-slate-700">·</span>

            <div className="flex items-center gap-1.5">
              <kbd
                className={`px-2 py-0.5 rounded font-mono text-[11px] border whitespace-nowrap ${
                  activeKeys.fire
                    ? "bg-lime-500/25 border-lime-400 text-lime-200"
                    : "bg-slate-900 border-slate-700 text-slate-300"
                }`}
              >
                LMB / J
              </kbd>
              <span
                className={`whitespace-nowrap ${
                  hasFireOrgan ? "text-lime-300" : "text-slate-500"
                }`}
              >
                Fire
              </span>
            </div>

            <span className="text-slate-700">·</span>

            <div className="flex items-center gap-1.5">
              <kbd
                className={`px-2 py-0.5 rounded font-mono text-[11px] border whitespace-nowrap ${
                  activeKeys.boost
                    ? "bg-amber-500/25 border-amber-400 text-amber-200"
                    : "bg-slate-900 border-slate-700 text-slate-300"
                }`}
              >
                RMB / Space
              </kbd>
              <span
                className={`whitespace-nowrap ${
                  hasBoostOrgan ? "text-amber-300" : "text-slate-500"
                }`}
              >
                Boost / Blast
              </span>
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center gap-1.5">
              <kbd
                className={`px-1.5 py-0.5 rounded font-mono text-[11px] border ${
                  activeKeys.rotLeft || activeKeys.rotRight
                    ? "bg-cyan-500/25 border-cyan-400 text-cyan-200"
                    : "bg-slate-900 border-slate-700 text-slate-300"
                }`}
              >
                Q/E
              </kbd>
              <span className="text-slate-400 whitespace-nowrap">Rotate</span>
            </div>

            <span className="text-slate-700">·</span>

            <div className="flex items-center gap-1.5">
              <kbd
                className={`px-2 py-0.5 rounded font-mono text-[11px] border ${
                  activeKeys.boost
                    ? "bg-amber-500/25 border-amber-400 text-amber-200"
                    : "bg-slate-900 border-slate-700 text-slate-300"
                }`}
              >
                Space
              </kbd>
              <span
                className={`whitespace-nowrap ${
                  hasBoostOrgan ? "text-amber-300" : "text-slate-500"
                }`}
              >
                Boost / Blast
              </span>
            </div>

            <span className="text-slate-700">·</span>

            <div className="flex items-center gap-1.5">
              <kbd
                className={`px-2 py-0.5 rounded font-mono text-[11px] border whitespace-nowrap ${
                  activeKeys.fire
                    ? "bg-lime-500/25 border-lime-400 text-lime-200"
                    : "bg-slate-900 border-slate-700 text-slate-300"
                }`}
              >
                J / Shift
              </kbd>
              <span
                className={`whitespace-nowrap ${
                  hasFireOrgan ? "text-lime-300" : "text-slate-500"
                }`}
              >
                Fire
              </span>
            </div>
          </>
        )}

        <span className="text-slate-700">·</span>

        <button
          onClick={() =>
            onChangeControlScheme(
              controlScheme === "MOUSE_AIM" ? "KEYBOARD" : "MOUSE_AIM"
            )
          }
          title="Switch between Mouse-Aim + WASD and Pure Keyboard controls"
          className="pointer-events-auto px-2 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-medium text-cyan-200 transition-colors cursor-pointer whitespace-nowrap flex items-center gap-1"
        >
          {controlScheme === "MOUSE_AIM" ? (
            <>
              <Crosshair className="w-3 h-3" />
              Mouse-Aim
            </>
          ) : (
            <>
              <Keyboard className="w-3 h-3" />
              Keyboard
            </>
          )}
        </button>
      </div>

      {/* Paused Overlay */}
      {paused && !matchEnded && (
        <div className="absolute inset-0 bg-[#040a10]/70 backdrop-blur-xs flex items-center justify-center">
          <div className="bg-[#0b1722] border border-slate-700/80 rounded-2xl p-6 w-88 text-center flex flex-col gap-3">
            <h2 className="text-xl font-display font-bold text-slate-100">Match Paused</h2>
            <p className="text-xs text-slate-400">
              {playerBlueprint.organs.map((o) => ORGAN_SPECS[o.organId].shortLabel).join(" · ")}
            </p>
            {(playerSynergies.length > 0 || (playerBlueprint.mutations?.length ?? 0) > 0) && (
              <p className="text-xs text-amber-300">
                {[
                  ...playerSynergies.map((s) => SYNERGY_SPECS[s.id].name),
                  ...(playerBlueprint.mutations ?? []).map((m) => MUTATION_SPECS[m].name),
                ].join(" · ")}
              </p>
            )}
            <div className="flex flex-col gap-2 pt-1">
              <button
                onClick={() => setPaused(false)}
                className="w-full py-2.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-semibold text-sm cursor-pointer"
              >
                Resume Hunt
              </button>
              <button
                onClick={onBackToLab}
                className="w-full py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm cursor-pointer"
              >
                Return to Creature Lab
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Match Outcome Modal */}
      {matchEnded && (
        <div className="absolute inset-0 bg-[#040a10]/75 backdrop-blur-xs flex items-center justify-center">
          <div className="bg-[#0b1722] border border-slate-700/90 rounded-2xl p-6 w-[380px] text-center flex flex-col gap-4 shadow-2xl">
            <div className="flex flex-col items-center gap-2">
              <div
                className={`w-12 h-12 rounded-xl flex items-center justify-center ${
                  playerWon
                    ? "bg-cyan-500/20 text-cyan-300 border border-cyan-400/40"
                    : "bg-rose-500/20 text-rose-300 border border-rose-400/40"
                }`}
              >
                {playerWon ? <Trophy className="w-6 h-6" /> : <Skull className="w-6 h-6" />}
              </div>
              <h2 className="text-2xl font-display font-bold text-slate-50">
                {isGauntletFinalWin
                  ? "Apex Hunter"
                  : playerWon
                  ? "Victory"
                  : "Eliminated"}
              </h2>
              <p className="text-sm text-slate-300">{hud.koCause}</p>
            </div>

            <div className="flex items-center justify-center gap-4 text-xs font-mono tabular-nums text-slate-400 py-2 border-y border-slate-800/80">
              <span>Time: {elapsedSec.toFixed(1)}s</span>
              <span>·</span>
              <span>HP Left: {Math.ceil(hud.playerHp)}</span>
              <span>·</span>
              <span>
                Limbs: {hud.playerIntactLimbs}/{hud.playerTotalLimbs}
              </span>
            </div>

            {mode === "GAUNTLET" && !playerWon && (() => {
              const remainingHearts = Math.max(0, gauntletHearts - 1);
              const nemesisSpec = hud.nemesisOrganId
                ? ORGAN_SPECS[hud.nemesisOrganId]
                : null;
              return (
                <div className="rounded-xl bg-rose-950/40 border border-rose-500/35 px-3.5 py-2.5 text-left flex flex-col gap-1.5">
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
                  {nemesisSpec && hud.nemesisDamage > 0 && (
                    <div className="text-[11px] text-amber-200/90 flex items-center gap-1.5">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: nemesisSpec.accentColor }}
                      />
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

            <div className="flex flex-col gap-2">
              {mode === "GAUNTLET" && playerWon ? (
                <button
                  onClick={() => onMatchComplete(true)}
                  className="w-full py-2.5 px-4 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-display font-bold text-sm transition-colors cursor-pointer"
                >
                  {isGauntletFinalWin
                    ? "Start New Gauntlet"
                    : roundIndex === 0 || roundIndex === 2
                    ? `Milestone Dual-Draft & Round ${roundIndex + 2}`
                    : `Draft Organ / Mutation & Round ${roundIndex + 2}`}
                </button>
              ) : mode === "GAUNTLET" && !playerWon ? (
                <button
                  onClick={() =>
                    onMatchComplete(false, hud.nemesisOrganId, hud.nemesisDamage)
                  }
                  className="w-full py-2.5 px-4 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-display font-bold text-sm transition-colors cursor-pointer"
                >
                  {gauntletHearts - 1 > 0
                    ? "Return to Lab (+1 Free Reroll)"
                    : "Start New Gauntlet"}
                </button>
              ) : (
                <>
                  <button
                    onClick={onRematch}
                    className="w-full py-2.5 px-4 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-display font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    Rematch
                  </button>
                  <button
                    onClick={onBackToLab}
                    className="w-full py-2 px-4 rounded-lg bg-slate-800/90 hover:bg-slate-700 text-slate-200 text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    Retune in Creature Lab
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
