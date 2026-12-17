import React, { useEffect, useRef } from "react";
import { Play, Volume2, VolumeX, Crosshair, Keyboard, Swords, Compass, FlaskConical } from "lucide-react";
import { SIM_CONFIG } from "../config.ts";
import { renderArenaSnapshot, updateFollowCamera, type CameraState } from "../render/canvasRenderer.ts";
import { ParticlePool } from "../render/particles.ts";
import { BOT_ARCHETYPES, computeBotInput } from "../sim/botAI.ts";
import { ArenaSimulation } from "../sim/engine.ts";
import type { ControlInput, ControlScheme, GameMode } from "../sim/types.ts";

interface TitleScreenProps {
  mode: GameMode;
  controlScheme: ControlScheme;
  muted: boolean;
  onSelectMode: (mode: GameMode) => void;
  onChangeControlScheme: (scheme: ControlScheme) => void;
  onToggleMute: () => void;
  onStartGame: (selectedMode: GameMode) => void;
}

const MODE_OPTIONS: Array<{
  id: GameMode;
  title: string;
  summary: string;
  meta: string;
  icon: React.FC<{ className?: string }>;
}> = [
  {
    id: "GAUNTLET",
    title: "5-Round Gauntlet",
    summary: "Pick a Core, draft organs & mutations between hunts, survive 5 abyssal rivals.",
    meta: "3 Hearts · Roguelite Draft",
    icon: Swords,
  },
  {
    id: "CHAOS_PIT",
    title: "Chaos Pit",
    summary: "4-creature free-for-all skirmish with full organ palette and Biomass Blooms.",
    meta: "4-Way FFA · Full Palette",
    icon: Compass,
  },
  {
    id: "SANDBOX",
    title: "Sandbox Lab",
    summary: "Experiment freely with 40 Biomass, all 9 organs, Core swaps, and custom rivals.",
    meta: "40 Biomass · Open Build",
    icon: FlaskConical,
  },
];

export const TitleScreen: React.FC<TitleScreenProps> = ({
  mode,
  controlScheme,
  muted,
  onSelectMode,
  onChangeControlScheme,
  onToggleMute,
  onStartGame,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Enter starts immediately like a native game title menu
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Enter") {
        e.preventDefault();
        onStartGame(mode);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mode, onStartGame]);

  // Live ambient AI-vs-AI underwater battle running behind the title menu
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let simSeed = 9101;
    const createAmbientSim = (seed: number) =>
      new ArenaSimulation(
        [
          { blueprint: BOT_ARCHETYPES[0].blueprint, isPlayer: false },
          { blueprint: BOT_ARCHETYPES[1].blueprint, isPlayer: false },
          { blueprint: BOT_ARCHETYPES[3].blueprint, isPlayer: false },
        ],
        { seed, enableArenaToys: true, enableBlooms: true }
      );

    let sim = createAmbientSim(simSeed);
    let particles = new ParticlePool();
    let latestSnap = sim.getSnapshot();
    let camera: CameraState = { x: 0, y: 0, zoom: 0.72 };

    let rafId = 0;
    let lastTime = performance.now();
    const startTime = lastTime;
    let acc = 0;
    let restartHoldSec = 0;

    const loop = (now: number) => {
      const frameDt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      acc += frameDt;

      while (acc >= SIM_CONFIG.dt) {
        if (latestSnap.winnerId === null) {
          const inputs: Record<number, ControlInput> = {};
          for (const c of sim.creatures) {
            if (!c.isClone) {
              inputs[c.id] = computeBotInput(c, latestSnap);
            }
          }
          latestSnap = sim.step(inputs);
          particles.ingestSnapshot(latestSnap);
        } else {
          restartHoldSec += SIM_CONFIG.dt;
          if (restartHoldSec > 2.2) {
            restartHoldSec = 0;
            simSeed += 73;
            sim = createAmbientSim(simSeed);
            particles = new ParticlePool();
            latestSnap = sim.getSnapshot();
          }
        }
        acc -= SIM_CONFIG.dt;
      }

      particles.update(frameDt);

      // Gentle cinematic camera drifting across the live skirmish
      const living = latestSnap.creatures.filter((c) => c.alive && !c.isClone);
      if (living.length > 0) {
        let cx = 0;
        let cy = 0;
        for (const c of living) {
          cx += c.x;
          cy += c.y;
        }
        cx /= living.length;
        cy /= living.length;
        const focusTarget = { x: cx - 140, y: cy };
        camera = updateFollowCamera(camera, latestSnap, focusTarget, frameDt, false);
        camera.zoom = Math.min(camera.zoom, 0.78);
      }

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
        renderArenaSnapshot(ctx, latestSnap, particles, {
          width: rect.width,
          height: rect.height,
          timeSec: (now - startTime) / 1000,
          camera,
          shakeAmp: 0,
          showCallouts: false,
          aimWorld: null,
        });
        ctx.restore();
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#040b12]">
      {/* Live AI-vs-AI Open-Water Backdrop */}
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full block" />

      {/* Measured Atmospheric Scrim for Left-Anchored Menu Legibility */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            "linear-gradient(98deg, rgba(4,11,18,0.92) 0%, rgba(4,11,18,0.78) 38%, rgba(4,11,18,0.28) 72%, rgba(4,11,18,0.45) 100%)",
        }}
      />
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            "radial-gradient(circle at 75% 45%, transparent 20%, rgba(4,11,18,0.58) 100%)",
        }}
      />

      {/* Foreground Title Menu */}
      <div className="relative z-10 h-full w-full flex flex-col justify-between p-8 md:p-12 lg:p-16">
        {/* Top Utility Strip (Minimal Audio & Controls only) */}
        <div className="flex items-center justify-end gap-2.5">
          <button
            onClick={() =>
              onChangeControlScheme(
                controlScheme === "MOUSE_AIM" ? "KEYBOARD" : "MOUSE_AIM"
              )
            }
            className="h-10 px-3.5 rounded-lg bg-[#081521]/80 hover:bg-[#0e2234]/90 border border-slate-700/70 text-xs font-medium text-slate-200 flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            {controlScheme === "MOUSE_AIM" ? (
              <>
                <Crosshair className="w-3.5 h-3.5 text-cyan-300" />
                Mouse-Aim + WASD
              </>
            ) : (
              <>
                <Keyboard className="w-3.5 h-3.5 text-cyan-300" />
                Keyboard Only
              </>
            )}
          </button>

          <button
            onClick={onToggleMute}
            aria-label={muted ? "Unmute Audio" : "Mute Audio"}
            className="h-10 w-10 rounded-lg bg-[#081521]/80 hover:bg-[#0e2234]/90 border border-slate-700/70 text-slate-200 flex items-center justify-center transition-colors cursor-pointer"
          >
            {muted ? (
              <VolumeX className="w-4 h-4 text-rose-400" />
            ) : (
              <Volume2 className="w-4 h-4 text-cyan-300" />
            )}
          </button>
        </div>

        {/* Center-Left Hero & Mode Selection */}
        <div className="max-w-lg flex flex-col gap-7 animate-game-in">
          <div>
            <h1 className="font-display font-extrabold text-5xl md:text-6xl tracking-tight text-slate-50 leading-[1.02]">
              Abyssal Hunter
            </h1>
            <p className="mt-3 text-sm md:text-base text-slate-300/90 leading-relaxed max-w-md">
              Grow branching deep-sea predators, whip spiked tails with real rotational momentum, and shear rival limbs into edible scrap.
            </p>
          </div>

          {/* Play Mode Selector */}
          <div className="flex flex-col gap-2.5" role="radiogroup" aria-label="Game Mode">
            {MODE_OPTIONS.map((item) => {
              const Icon = item.icon;
              const active = mode === item.id;
              return (
                <button
                  key={item.id}
                  role="radio"
                  aria-checked={active}
                  onClick={() => onSelectMode(item.id)}
                  onDoubleClick={() => onStartGame(item.id)}
                  className={`group w-full px-4 py-3.5 rounded-xl border text-left transition-all duration-150 cursor-pointer flex items-start gap-3.5 active:scale-[0.99] ${
                    active
                      ? "bg-[#0d2233]/92 border-cyan-400/75 shadow-[0_0_24px_rgba(34,211,238,0.14)]"
                      : "bg-[#07131e]/75 border-slate-800/90 hover:border-slate-600/80 hover:bg-[#0a1a28]/85"
                  }`}
                >
                  <div
                    className={`mt-0.5 w-9 h-9 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                      active
                        ? "bg-cyan-400/18 text-cyan-300"
                        : "bg-slate-900/90 text-slate-400 group-hover:text-slate-200"
                    }`}
                  >
                    <Icon className="w-4.5 h-4.5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span
                        className={`font-display font-bold text-base ${
                          active ? "text-white" : "text-slate-200"
                        }`}
                      >
                        {item.title}
                      </span>
                      <span className="text-[11px] font-mono text-slate-400 whitespace-nowrap">
                        {item.meta}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-400 leading-snug">
                      {item.summary}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Primary Play Action */}
          <div className="flex items-center gap-4">
            <button
              onClick={() => onStartGame(mode)}
              className="h-12 px-8 rounded-xl bg-cyan-400 hover:bg-cyan-300 active:scale-[0.98] text-slate-950 font-display font-extrabold text-base tracking-wide flex items-center gap-2.5 shadow-[0_8px_30px_rgba(34,211,238,0.28)] transition-all cursor-pointer whitespace-nowrap"
            >
              <Play className="w-4.5 h-4.5 fill-current" />
              Play
            </button>
            <span className="text-xs text-slate-400 font-mono">
              Press Enter to dive
            </span>
          </div>
        </div>

        {/* Quiet Bottom Controls Summary */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400/85 font-mono">
          <span>WASD Swim</span>
          <span aria-hidden="true">·</span>
          <span>
            {controlScheme === "MOUSE_AIM" ? "Mouse Aim & Whip" : "Q / E Rotate"}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {controlScheme === "MOUSE_AIM" ? "LMB Fire" : "J / Shift Fire"}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {controlScheme === "MOUSE_AIM" ? "RMB / Space Boost" : "Space Boost"}
          </span>
          <span aria-hidden="true">·</span>
          <span>Esc Pause</span>
        </div>
      </div>
    </div>
  );
};
