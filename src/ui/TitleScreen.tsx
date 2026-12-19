import React, { useEffect, useRef, useState } from "react";
import {
  Play,
  Volume2,
  VolumeX,
  Crosshair,
  Keyboard,
  Swords,
  Compass,
  FlaskConical,
  Users,
  Dices,
  Lock,
  X,
  AlertCircle,
  BookOpen,
  Dna,
  Skull,
} from "lucide-react";
import { SIM_CONFIG } from "../config.ts";
import { generateRandomRoomName, slugifyRoomName } from "../net/network.ts";
import { renderArenaSnapshot, updateFollowCamera, type CameraState } from "../render/canvasRenderer.ts";
import { ParticlePool } from "../render/particles.ts";
import { BOT_ARCHETYPES, computeBotInput } from "../sim/botAI.ts";
import { ArenaSimulation } from "../sim/engine.ts";
import type { ControlInput, ControlScheme, GameMode } from "../sim/types.ts";

const PLAYER_NAME_KEY = "abyssal_hunter_player_name";

function loadSavedPlayerName(): string {
  try {
    const saved = window.localStorage.getItem(PLAYER_NAME_KEY);
    if (saved && saved.trim()) return saved.trim().slice(0, 20);
  } catch {
    // Ignore storage unavailability
  }
  return `Hunter-${Math.floor(100 + Math.random() * 899)}`;
}

interface TitleScreenProps {
  mode: GameMode;
  controlScheme: ControlScheme;
  muted: boolean;
  initialInvite?: { room: string; password: string } | null;
  notice?: string | null;
  onDismissNotice?: () => void;
  onSelectMode: (mode: GameMode) => void;
  onChangeControlScheme: (scheme: ControlScheme) => void;
  onToggleMute: () => void;
  onStartGame: (selectedMode: GameMode) => void;
  onOpenGuide?: () => void;
  onJoinMultiplayer: (params: {
    isHost: boolean;
    playerName: string;
    roomName: string;
    password: string;
  }) => void;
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
    meta: "3 Hearts · Draft",
    icon: Swords,
  },
  {
    id: "LIVE_GRAFT_PIT",
    title: "Live-Graft Pit",
    summary: "Spawn as an 8-Bio larva, graft severed & drifting organs live, evolve up to 28 Bio.",
    meta: "5P Scavenge · 8→28 Bio",
    icon: Dna,
  },
  {
    id: "LEVIATHAN_HUNT",
    title: "Leviathan Hunt",
    summary: "3-hunter co-op raid against the 3-phase Abyssal Sovereign. Zero friendly fire.",
    meta: "Co-op Boss Raid",
    icon: Skull,
  },
  {
    id: "CHAOS_PIT",
    title: "Chaos Pit",
    summary: "4-creature free-for-all skirmish with full organ palette and Biomass Blooms.",
    meta: "4-Way FFA",
    icon: Compass,
  },
  {
    id: "SANDBOX",
    title: "Sandbox Lab",
    summary: "Experiment freely with 40 Biomass, all 12 organs, Core swaps, and custom rivals.",
    meta: "40 Biomass · Open Build",
    icon: FlaskConical,
  },
];

export const TitleScreen: React.FC<TitleScreenProps> = ({
  mode,
  controlScheme,
  muted,
  initialInvite,
  notice,
  onDismissNotice,
  onSelectMode,
  onChangeControlScheme,
  onToggleMute,
  onStartGame,
  onOpenGuide,
  onJoinMultiplayer,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [mpModalOpen, setMpModalOpen] = useState<boolean>(() => Boolean(initialInvite));
  const [mpTab, setMpTab] = useState<"HOST" | "JOIN">(() =>
    initialInvite ? "JOIN" : "HOST"
  );
  const [playerName, setPlayerName] = useState<string>(loadSavedPlayerName);
  const [roomName, setRoomName] = useState<string>(() =>
    initialInvite ? initialInvite.room : generateRandomRoomName()
  );
  const [roomPassword, setRoomPassword] = useState<string>(
    () => initialInvite?.password ?? ""
  );

  useEffect(() => {
    if (initialInvite) {
      setMpTab("JOIN");
      setRoomName(initialInvite.room);
      setRoomPassword(initialInvite.password);
      setMpModalOpen(true);
    }
  }, [initialInvite]);

  const handleOpenMpModal = (tab: "HOST" | "JOIN") => {
    setMpTab(tab);
    if (tab === "HOST" && (!roomName.trim() || initialInvite?.room === roomName)) {
      setRoomName(generateRandomRoomName());
      setRoomPassword("");
    }
    setMpModalOpen(true);
  };

  const handleSubmitMp = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedName = playerName.trim().slice(0, 20) || "Abyssal Hunter";
    const cleanedRoom = slugifyRoomName(roomName);
    try {
      window.localStorage.setItem(PLAYER_NAME_KEY, cleanedName);
    } catch {
      // Ignore
    }
    setMpModalOpen(false);
    onJoinMultiplayer({
      isHost: mpTab === "HOST",
      playerName: cleanedName,
      roomName: cleanedRoom,
      password: roomPassword.trim(),
    });
  };

  // Enter starts immediately like a native game title menu (suppressed while modal is open)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (mpModalOpen) {
        if (e.code === "Escape") {
          setMpModalOpen(false);
        }
        return;
      }
      if (e.code === "Enter") {
        e.preventDefault();
        onStartGame(mode);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mode, onStartGame, mpModalOpen]);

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
        {/* Top Utility Strip (Combat Guide, Audio & Controls) */}
        <div className="flex items-center justify-end gap-2.5">
          {onOpenGuide && (
            <button
              onClick={onOpenGuide}
              className="h-10 px-3.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/40 text-xs font-semibold text-cyan-200 flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <BookOpen className="w-3.5 h-3.5 text-cyan-300" />
              Combat Guide
            </button>
          )}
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
            className="h-10 px-3.5 rounded-lg bg-[#081521]/80 hover:bg-[#0e2234]/90 border border-slate-700/70 text-xs font-medium text-slate-200 flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            {controlScheme === "MOUSE_AIM" ? (
              <>
                <Crosshair className="w-3.5 h-3.5 text-cyan-300" />
                Mouse-Aim + WASD
              </>
            ) : controlScheme === "TANK" ? (
              <>
                <Compass className="w-3.5 h-3.5 text-cyan-300" />
                Tank (W Forward)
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
        <div className="max-w-2xl flex flex-col gap-5 animate-game-in">
          <div>
            <h1 className="font-display font-extrabold text-5xl md:text-6xl tracking-tight text-slate-50 leading-[1.02]">
              Abyssal Hunter
            </h1>
            <p className="mt-2.5 text-sm md:text-base text-slate-300/90 leading-relaxed max-w-lg">
              Grow branching deep-sea predators, whip spiked tails with real rotational momentum, and shear rival limbs into edible scrap.
            </p>
          </div>

          {/* Play Mode Selector */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5" role="radiogroup" aria-label="Game Mode">
            {MODE_OPTIONS.map((item, idx) => {
              const Icon = item.icon;
              const active = mode === item.id;
              const spanFull = idx === MODE_OPTIONS.length - 1 && MODE_OPTIONS.length % 2 === 1;
              return (
                <button
                  key={item.id}
                  role="radio"
                  aria-checked={active}
                  onClick={() => onSelectMode(item.id)}
                  onDoubleClick={() => onStartGame(item.id)}
                  className={`group w-full px-3.5 py-3 rounded-xl border text-left transition-all duration-150 cursor-pointer flex items-start gap-3 active:scale-[0.99] ${
                    spanFull ? "sm:col-span-2" : ""
                  } ${
                    active
                      ? item.id === "LEVIATHAN_HUNT"
                        ? "bg-[#1a1226]/92 border-rose-400/75 shadow-[0_0_24px_rgba(244,63,94,0.16)]"
                        : item.id === "LIVE_GRAFT_PIT"
                        ? "bg-[#0a2224]/92 border-emerald-400/75 shadow-[0_0_24px_rgba(52,211,153,0.16)]"
                        : "bg-[#0d2233]/92 border-cyan-400/75 shadow-[0_0_24px_rgba(34,211,238,0.14)]"
                      : "bg-[#07131e]/75 border-slate-800/90 hover:border-slate-600/80 hover:bg-[#0a1a28]/85"
                  }`}
                >
                  <div
                    className={`mt-0.5 w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                      active
                        ? item.id === "LEVIATHAN_HUNT"
                          ? "bg-rose-400/20 text-rose-300"
                          : item.id === "LIVE_GRAFT_PIT"
                          ? "bg-emerald-400/20 text-emerald-300"
                          : "bg-cyan-400/18 text-cyan-300"
                        : "bg-slate-900/90 text-slate-400 group-hover:text-slate-200"
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span
                        className={`font-display font-bold text-sm ${
                          active ? "text-white" : "text-slate-200"
                        }`}
                      >
                        {item.title}
                      </span>
                      <span className="text-[10px] font-mono text-slate-400 whitespace-nowrap">
                        {item.meta}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-400 leading-snug">
                      {item.summary}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Optional Room Notice (e.g. Kicked / Host Left) */}
          {notice && (
            <div className="rounded-xl bg-amber-950/85 border border-amber-500/45 px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs text-amber-100">
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 text-amber-300 shrink-0" />
                <span className="truncate">{notice}</span>
              </div>
              {onDismissNotice && (
                <button
                  onClick={onDismissNotice}
                  aria-label="Dismiss notice"
                  className="p-0.5 rounded hover:bg-amber-900/60 text-amber-200 cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          {/* Primary Play & Multiplayer Actions */}
          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={() => onStartGame(mode)}
              className="h-12 px-8 rounded-xl bg-cyan-400 hover:bg-cyan-300 active:scale-[0.98] text-slate-950 font-display font-extrabold text-base tracking-wide flex items-center gap-2.5 shadow-[0_8px_30px_rgba(34,211,238,0.28)] transition-all cursor-pointer whitespace-nowrap"
            >
              <Play className="w-4.5 h-4.5 fill-current" />
              Play
            </button>
            <button
              onClick={() => handleOpenMpModal("HOST")}
              className="h-12 px-5 rounded-xl bg-[#0b1e2e]/90 hover:bg-[#112c42] active:scale-[0.98] border border-cyan-500/45 text-cyan-200 font-display font-bold text-sm tracking-wide flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap"
            >
              <Users className="w-4 h-4 text-cyan-300" />
              Multiplayer
            </button>
            <span className="text-xs text-slate-400 font-mono">
              Press Enter to dive
            </span>
          </div>
        </div>

        {/* Quiet Bottom Controls Summary */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400/85 font-mono">
          <span>
            {controlScheme === "TANK" ? "W / S Thrust Forward" : "WASD Swim"}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {controlScheme === "MOUSE_AIM"
              ? "Mouse Aim & Whip"
              : controlScheme === "TANK"
              ? "A / D Turn"
              : "Q / E Rotate"}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {controlScheme === "KEYBOARD" ? "J / Shift Fire" : "LMB / J Fire"}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {controlScheme === "KEYBOARD" ? "Space Boost" : "RMB / Space Boost"}
          </span>
          <span aria-hidden="true">·</span>
          <span>Esc Pause</span>
        </div>
      </div>

      {/* Multiplayer Create / Join Modal */}
      {mpModalOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#030910]/80 backdrop-blur-xs flex items-center justify-center p-4 animate-overlay-in"
          onClick={() => setMpModalOpen(false)}
        >
          <form
            onSubmit={handleSubmitMp}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[#091622] border border-slate-700/90 p-6 shadow-2xl flex flex-col gap-5 animate-game-in"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="font-display font-bold text-xl text-slate-50 flex items-center gap-2">
                  <Users className="w-5 h-5 text-cyan-400" />
                  Multiplayer Room
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  Direct browser P2P & encrypted relay — no account required.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMpModalOpen(false)}
                aria-label="Close Multiplayer Modal"
                className="w-8 h-8 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-slate-300 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Host / Join Switcher */}
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#050d15] border border-slate-800">
              <button
                type="button"
                onClick={() => setMpTab("HOST")}
                className={`py-2 rounded-lg text-xs font-display font-bold transition-colors cursor-pointer ${
                  mpTab === "HOST"
                    ? "bg-cyan-500/20 text-cyan-200 border border-cyan-400/40"
                    : "text-slate-400 hover:text-slate-200 border border-transparent"
                }`}
              >
                Create Room
              </button>
              <button
                type="button"
                onClick={() => setMpTab("JOIN")}
                className={`py-2 rounded-lg text-xs font-display font-bold transition-colors cursor-pointer ${
                  mpTab === "JOIN"
                    ? "bg-cyan-500/20 text-cyan-200 border border-cyan-400/40"
                    : "text-slate-400 hover:text-slate-200 border border-transparent"
                }`}
              >
                Join Room
              </button>
            </div>

            <div className="flex flex-col gap-3.5">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="mp-player-name"
                  className="text-xs font-medium text-slate-300"
                >
                  Player Name
                </label>
                <input
                  id="mp-player-name"
                  type="text"
                  maxLength={20}
                  required
                  value={playerName}
                  onChange={(e) => setPlayerName(e.target.value)}
                  placeholder="Abyssal Hunter"
                  className="h-10 px-3 rounded-lg bg-[#050d15] border border-slate-700/90 focus:border-cyan-400 focus:outline-none text-sm text-slate-100"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="mp-room-name"
                  className="text-xs font-medium text-slate-300"
                >
                  Room Name
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="mp-room-name"
                    type="text"
                    maxLength={32}
                    required
                    value={roomName}
                    onChange={(e) => setRoomName(e.target.value)}
                    placeholder="abyssal-reef-42"
                    className="flex-1 h-10 px-3 rounded-lg bg-[#050d15] border border-slate-700/90 focus:border-cyan-400 focus:outline-none text-sm font-mono text-slate-100"
                  />
                  {mpTab === "HOST" && (
                    <button
                      type="button"
                      onClick={() => setRoomName(generateRandomRoomName())}
                      title="Generate random room name"
                      className="h-10 w-10 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-cyan-300 flex items-center justify-center cursor-pointer shrink-0"
                    >
                      <Dices className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="mp-room-pwd"
                  className="text-xs font-medium text-slate-300 flex items-center gap-1.5"
                >
                  <Lock className="w-3.5 h-3.5 text-slate-400" />
                  Room Password
                  <span className="text-slate-500 font-normal">(optional)</span>
                </label>
                <input
                  id="mp-room-pwd"
                  type="password"
                  maxLength={32}
                  value={roomPassword}
                  onChange={(e) => setRoomPassword(e.target.value)}
                  placeholder="Leave blank for open room"
                  className="h-10 px-3 rounded-lg bg-[#050d15] border border-slate-700/90 focus:border-cyan-400 focus:outline-none text-sm text-slate-100"
                />
              </div>
            </div>

            <button
              type="submit"
              className="w-full h-11 rounded-xl bg-cyan-400 hover:bg-cyan-300 active:scale-[0.985] text-slate-950 font-display font-extrabold text-sm tracking-wide flex items-center justify-center gap-2 shadow-[0_8px_24px_rgba(34,211,238,0.22)] transition-all cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              {mpTab === "HOST" ? "Create & Enter Lobby" : "Join Lobby"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
