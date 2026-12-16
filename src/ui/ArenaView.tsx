import React, { useEffect, useMemo, useRef, useState } from "react";
import { RotateCcw, ArrowLeft, Trophy, Skull, Pause, Play, MessageSquare } from "lucide-react";
import { MUTATION_SPECS, ORGAN_SPECS, SIM_CONFIG, SYNERGY_SPECS } from "../config.ts";
import { soundEngine } from "../audio/soundEngine.ts";
import { renderArenaSnapshot } from "../render/canvasRenderer.ts";
import { ParticlePool } from "../render/particles.ts";
import { computeBotInput } from "../sim/botAI.ts";
import { ArenaSimulation } from "../sim/engine.ts";
import { computeActiveSynergies } from "../sim/synergies.ts";
import type {
  ControlInput,
  ControlScheme,
  CreatureBlueprint,
  GameMode,
  SimSnapshot,
} from "../sim/types.ts";
import { useKeyboardInput } from "./useKeyboardInput.ts";

interface ArenaViewProps {
  mode: GameMode;
  controlScheme: ControlScheme;
  onChangeControlScheme: (next: ControlScheme) => void;
  roundIndex: number;
  seed: number;
  playerBlueprint: CreatureBlueprint;
  opponentBlueprints: CreatureBlueprint[];
  onMatchComplete: (playerWon: boolean) => void;
  onRematch: () => void;
  onBackToLab: () => void;
}

interface HudState {
  tick: number;
  safeRadius: number;
  winnerId: string | null;
  playerHp: number;
  playerMaxHp: number;
  playerAlive: boolean;
  playerInRim: boolean;
  playerSpeed: number;
  playerSpin: number;
  opponents: Array<{
    id: number;
    name: string;
    color: string;
    hp: number;
    maxHp: number;
    alive: boolean;
    inRim: boolean;
  }>;
  koCause: string | null;
}

export const ArenaView: React.FC<ArenaViewProps> = ({
  mode,
  controlScheme,
  onChangeControlScheme,
  roundIndex,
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

  const { inputRef, activeKeys } = useKeyboardInput(!paused, controlScheme, () =>
    soundEngine.unlock()
  );

  const playerSynergies = useMemo(
    () => computeActiveSynergies(playerBlueprint.organs),
    [playerBlueprint.organs]
  );

  const [hud, setHud] = useState<HudState>(() => ({
    tick: 0,
    safeRadius: SIM_CONFIG.safeRadiusStart,
    winnerId: null,
    playerHp: SIM_CONFIG.coreMaxHp,
    playerMaxHp: SIM_CONFIG.coreMaxHp,
    playerAlive: true,
    playerInRim: false,
    playerSpeed: 0,
    playerSpin: 0,
    opponents: opponentBlueprints.map((bp, i) => ({
      id: i + 2,
      name: bp.name,
      color: bp.color,
      hp: SIM_CONFIG.coreMaxHp,
      maxHp: SIM_CONFIG.coreMaxHp,
      alive: true,
      inRim: false,
    })),
    koCause: null,
  }));

  const spawnsKey = useMemo(
    () =>
      `${seed}|${playerBlueprint.id}|${playerBlueprint.organs.length}|${(
        playerBlueprint.mutations ?? []
      ).join(",")}|${opponentBlueprints.map((b) => b.id).join(",")}`,
    [seed, playerBlueprint, opponentBlueprints]
  );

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
      { seed, enableShrink: true, enableArenaToys: true }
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

    const syncHud = (snap: SimSnapshot) => {
      const player = snap.creatures[0];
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
          inRim: o.inCorrosiveRim,
        }));
      setHud({
        tick: snap.tick,
        safeRadius: snap.safeRadius,
        winnerId: snap.winnerId,
        playerHp: player?.hp ?? 0,
        playerMaxHp: player?.maxHp ?? SIM_CONFIG.coreMaxHp,
        playerAlive: player?.alive ?? false,
        playerInRim: player?.inCorrosiveRim ?? false,
        playerSpeed: player ? Math.hypot(player.vx, player.vy) : 0,
        playerSpin: player ? Math.abs(player.angularVelocity) : 0,
        opponents: opps,
        koCause,
      });
    };

    syncHud(latestSnap);

    const loop = (now: number) => {
      const frameDt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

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
                shakeAmp = Math.max(shakeAmp, 16);
              } else if (
                cue.kind === "BOMB_EXPLODE" ||
                cue.kind === "SLINGSHOT_BLAST" ||
                cue.kind === "BUMPER_BLAST" ||
                cue.kind === "CREATURE_KO"
              ) {
                shakeAmp = Math.max(shakeAmp, 12);
              } else if (
                cue.kind === "SUPERHEATED_HIT" ||
                cue.kind === "REACTIVE_BLAST" ||
                cue.kind === "SIEGE_HIT"
              ) {
                shakeAmp = Math.max(shakeAmp, 9);
              } else if (
                cue.kind === "SPIKE_HIT" ||
                cue.kind === "BUMPER_BOING" ||
                cue.kind === "CORAL_BOUNCE"
              ) {
                shakeAmp = Math.max(shakeAmp, 6 * cue.intensity);
              }
            }

            if (latestSnap.winnerId !== null && !koCause) {
              const player = latestSnap.creatures[0];
              const loser = latestSnap.creatures.find((c) => !c.isClone && !c.alive);
              if (loser?.inCorrosiveRim) {
                koCause =
                  loser.id === player.id
                    ? "Dissolved in the Corrosive Rim"
                    : "Ring-Out into the Corrosive Rim";
              } else if (latestSnap.winnerId === "DRAW") {
                koCause = "Mutual Abyssal Annihilation";
              } else {
                koCause =
                  latestSnap.winnerId === playerBlueprint.id
                    ? "Opponent Hull Breached"
                    : "Your Organism Hull Breached";
              }
              syncHud(latestSnap);
            }
          }
          acc -= SIM_CONFIG.dt;
        }

        particles.update(frameDt);
        shakeAmp = Math.max(0, shakeAmp * Math.pow(0.84, frameDt * 60));

        hudSyncCounter++;
        if (hudSyncCounter % 4 === 0 && latestSnap.winnerId === null) {
          syncHud(latestSnap);
        }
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
          shakeAmp,
          showCallouts: showCalloutsRef.current,
        });
        ctx.restore();
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [spawnsKey, playerBlueprint, opponentBlueprints, seed, inputRef]);

  const elapsedSec = hud.tick / SIM_CONFIG.tickRate;
  const shrinkStartsIn = Math.max(
    0,
    (SIM_CONFIG.shrinkDelayTicks - hud.tick) / SIM_CONFIG.tickRate
  );
  const isShrinking = hud.tick > SIM_CONFIG.shrinkDelayTicks;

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

  // Smash-style knockback risk multiplier display
  const playerKbRisk =
    1 + Math.max(0, 1 - hud.playerHp / hud.playerMaxHp) * SIM_CONFIG.lowHpKnockbackScale;

  return (
    <div className="relative flex-1 min-h-0 w-full bg-[#071018] overflow-hidden select-none">
      {/* Full-Viewport 2D Physics Arena Canvas */}
      <canvas ref={canvasRef} className="w-full h-full block" />

      {/* Top Non-Obstructive Combat HUD */}
      <div className="absolute top-3 left-4 right-4 flex items-start justify-between gap-4 pointer-events-none">
        {/* Player Vitals Card (Electric Cyan + White Identity Accent) */}
        <div className="w-68 bg-[#0b1722]/88 backdrop-blur-sm border border-cyan-400/50 rounded-xl px-3.5 py-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-semibold text-cyan-200 truncate">
              {playerBlueprint.name} (You)
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-100">
              {Math.ceil(hud.playerHp)} / {hud.playerMaxHp}
            </span>
          </div>
          <div className="mt-1.5 h-2 rounded-full bg-slate-900 overflow-hidden">
            <div
              className="h-full transition-[width] duration-75"
              style={{
                width: `${Math.max(0, Math.min(100, (hud.playerHp / hud.playerMaxHp) * 100))}%`,
                backgroundColor: hud.playerInRim ? "#f43f5e" : playerBlueprint.color,
              }}
            />
          </div>
          <div className="mt-1.5 flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-400">
            <span>{Math.round(hud.playerSpeed)} px/s</span>
            <span>{hud.playerSpin.toFixed(1)} rad/s</span>
            <span className={playerKbRisk >= 1.6 ? "text-amber-300 font-semibold" : ""}>
              KB {playerKbRisk.toFixed(1)}x
            </span>
          </div>
        </div>

        {/* Center Arena Timer, Callouts Toggle & Pause */}
        <div className="flex items-center gap-2 pointer-events-auto">
          <div className="bg-[#0b1722]/88 backdrop-blur-sm border border-slate-800/90 rounded-xl px-4 py-2 text-center">
            <div className="text-sm font-mono font-bold tabular-nums text-slate-100">
              {elapsedSec.toFixed(1)}s
            </div>
            <div
              className={`text-[11px] font-medium whitespace-nowrap ${
                isShrinking ? "text-rose-400" : "text-slate-400"
              }`}
            >
              {isShrinking
                ? `Rim Closing · ${Math.round(hud.safeRadius)}m`
                : `Rim Shrinks in ${Math.ceil(shrinkStartsIn)}s`}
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
              style={{ borderColor: opp.alive ? `${opp.color}55` : "rgba(30,41,59,0.7)" }}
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
                    backgroundColor: opp.inRim ? "#f43f5e" : opp.color,
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Compact Bottom Keybind Strip */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-3 bg-[#0b1722]/90 backdrop-blur-sm border border-slate-800/90 rounded-xl px-4 py-2 text-xs pointer-events-none">
        {controlScheme === "DIRECTIONAL" ? (
          <>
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
              <span className="text-slate-400 whitespace-nowrap">Move & Jets</span>
            </div>

            <span className="text-slate-700">·</span>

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
          </>
        ) : (
          <>
            <div className="flex items-center gap-1.5">
              <kbd
                className={`px-1.5 py-0.5 rounded font-mono text-[11px] border ${
                  activeKeys.up || activeKeys.down
                    ? "bg-cyan-500/25 border-cyan-400 text-cyan-200"
                    : "bg-slate-900 border-slate-700 text-slate-300"
                }`}
              >
                W/S
              </kbd>
              <span className="text-slate-400 whitespace-nowrap">Swim & Jets</span>
            </div>

            <span className="text-slate-700">·</span>

            <div className="flex items-center gap-1.5">
              <kbd
                className={`px-1.5 py-0.5 rounded font-mono text-[11px] border ${
                  activeKeys.left || activeKeys.right
                    ? "bg-cyan-500/25 border-cyan-400 text-cyan-200"
                    : "bg-slate-900 border-slate-700 text-slate-300"
                }`}
              >
                A/D
              </kbd>
              <span className="text-slate-400 whitespace-nowrap">Steer</span>
            </div>
          </>
        )}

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
            {controlScheme === "DIRECTIONAL" ? "J / Shift / K" : "J / E / Shift"}
          </kbd>
          <span
            className={`whitespace-nowrap ${
              hasFireOrgan ? "text-lime-300" : "text-slate-500"
            }`}
          >
            Fire Active
          </span>
        </div>

        <span className="text-slate-700">·</span>

        <button
          onClick={() =>
            onChangeControlScheme(
              controlScheme === "DIRECTIONAL" ? "TANK" : "DIRECTIONAL"
            )
          }
          title="Toggle Directional vs Classic Tank steering"
          className="pointer-events-auto px-2 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-medium text-cyan-200 transition-colors cursor-pointer whitespace-nowrap"
        >
          {controlScheme === "DIRECTIONAL" ? "8-Way" : "Tank"}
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
                Resume Fight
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
                  ? "Gauntlet Champion"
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
              <span>Rim: {Math.round(hud.safeRadius)}m</span>
            </div>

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
              ) : (
                <button
                  onClick={onRematch}
                  className="w-full py-2.5 px-4 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-display font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  {mode === "GAUNTLET" ? `Retry Round ${roundIndex + 1}` : "Rematch"}
                </button>
              )}

              <button
                onClick={onBackToLab}
                className="w-full py-2 px-4 rounded-lg bg-slate-800/90 hover:bg-slate-700 text-slate-200 text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                Retune in Creature Lab
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
