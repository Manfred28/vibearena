import {
  Eye,
  EyeOff,
  MessageSquareText,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Shuffle,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { soundEngine } from '../audio/soundEngine.ts';
import { CONFIG } from '../config.ts';
import { renderSimSnapshot } from '../render/canvasRenderer.ts';
import { ParticleSystem } from '../render/particles.ts';
import { getFactionUnitMeta } from '../render/unitAssets.ts';
import { getFactionHook } from '../sim/factions/hooks.ts';
import {
  ALL_CHASSIS,
  ALL_COLS,
  ALL_DIRECTIVES,
  ALL_EFFECTS,
  ALL_FACTIONS,
  ALL_ROWS,
  ALL_TRIGGERS,
  type FormationCol,
  type FormationRow,
  type SimSnapshot,
  type TargetDirective,
  type WarbandBlueprint,
} from '../sim/types.ts';
import {
  DirectiveIcon,
  EffectIcon,
  FactionCrestIcon,
  TriggerIcon,
} from '../ui/icons.ts';
import {
  applySlotMutation,
  createInitialWarbands,
  createWarbandFromPreset,
  DIRECTIVE_LABELS,
  EFFECT_LABELS,
  FACTION_PALETTE,
  makeSlotId,
  PRESET_ARCHETYPES,
  SandboxController,
  toggleGridSlot,
  TRIGGER_LABELS,
  type PlaybackSpeed,
} from '../ui/sandbox.ts';
import { FactionUnitPortrait } from '../ui/unitPortraits.tsx';

const ROW_LABELS: Record<FormationRow, string> = {
  FRONT: 'Front',
  MID: 'Mid',
  BACK: 'Back',
};

export function SandboxView() {
  const [warbands, setWarbands] = useState<WarbandBlueprint[]>(() => createInitialWarbands());
  const [selectedWarbandId, setSelectedWarbandId] = useState<string>('wb-1');
  const [selectedSlotId, setSelectedSlotId] = useState<string>('FRONT_LEFT');
  const [seed, setSeed] = useState<number>(42);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);
  const [showDebug, setShowDebug] = useState<boolean>(false);
  const [showCallouts, setShowCallouts] = useState<boolean>(false);

  const controllerRef = useRef<SandboxController | null>(null);
  const particlesRef = useRef<ParticleSystem | null>(null);

  if (!controllerRef.current) {
    controllerRef.current = new SandboxController(warbands, seed);
  }
  if (!particlesRef.current) {
    particlesRef.current = new ParticleSystem();
  }

  const [snapshot, setSnapshot] = useState<SimSnapshot>(() => controllerRef.current!.getSnapshot());
  const snapshotRef = useRef<SimSnapshot>(snapshot);
  snapshotRef.current = snapshot;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);

  const showDebugRef = useRef<boolean>(showDebug);
  showDebugRef.current = showDebug;
  const showCalloutsRef = useRef<boolean>(showCallouts);
  showCalloutsRef.current = showCallouts;
  const isPlayingRef = useRef<boolean>(isPlaying);
  isPlayingRef.current = isPlaying;
  const speedRef = useRef<PlaybackSpeed>(speed);
  speedRef.current = speed;

  const colorMapRef = useRef<Map<string, string>>(new Map());
  useEffect(() => {
    const map = new Map<string, string>();
    for (const wb of warbands) {
      map.set(wb.id, wb.color);
    }
    colorMapRef.current = map;
  }, [warbands]);

  const restartSimulation = useCallback(
    (nextWarbands: WarbandBlueprint[], nextSeed: number, autoPlay?: boolean) => {
      soundEngine.resetBattleDiff();
      particlesRef.current?.reset();
      const snap = controllerRef.current!.reset(nextWarbands, nextSeed);
      snapshotRef.current = snap;
      setSnapshot(snap);
      if (autoPlay !== undefined) {
        setIsPlaying(autoPlay);
      }
    },
    [],
  );

  const firstMountRef = useRef(true);
  useEffect(() => {
    if (firstMountRef.current) {
      firstMountRef.current = false;
      return;
    }
    restartSimulation(warbands, seed);
  }, [warbands, seed, restartSimulation]);

  const drawCanvas = useCallback((snap: SimSnapshot) => {
    const canvas = canvasRef.current;
    const host = canvasHostRef.current;
    if (!canvas || !host) return;
    const rect = host.getBoundingClientRect();
    const cssW = Math.max(280, Math.floor(rect.width));
    const cssH = Math.max(280, Math.floor(rect.height));
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    if (canvas.width !== Math.floor(cssW * dpr) || canvas.height !== Math.floor(cssH * dpr)) {
      canvas.width = Math.floor(cssW * dpr);
      canvas.height = Math.floor(cssH * dpr);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.scale(dpr, dpr);
    renderSimSnapshot(ctx, cssW, cssH, snap, {
      showDebug: showDebugRef.current,
      showCallouts: showCalloutsRef.current,
      particles: particlesRef.current,
    });
    ctx.restore();
  }, []);

  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let accumulator = 0;
    let lastUiSync = 0;
    const stepMs = 1000 / CONFIG.sim.tickRate;

    const frame = (now: number) => {
      const elapsed = Math.min(100, now - lastTime);
      lastTime = now;

      let currentSnap = snapshotRef.current;
      if (isPlayingRef.current && controllerRef.current && !controllerRef.current.isFinished()) {
        accumulator += elapsed * speedRef.current;
        let steps = 0;
        while (accumulator >= stepMs && steps < 8) {
          accumulator -= stepMs;
          steps += 1;
        }
        if (steps > 0) {
          currentSnap = controllerRef.current.step(steps);
          snapshotRef.current = currentSnap;
          particlesRef.current?.ingestSnapshot(currentSnap, colorMapRef.current);
          soundEngine.processSnapshot(currentSnap, true);
          if (controllerRef.current.isFinished()) {
            setSnapshot(currentSnap);
            setIsPlaying(false);
          } else if (now - lastUiSync >= 90) {
            lastUiSync = now;
            setSnapshot(currentSnap);
          }
        }
      } else {
        accumulator = 0;
      }

      if (particlesRef.current) {
        particlesRef.current.update(
          (elapsed / 1000) * (isPlayingRef.current ? Math.min(2, speedRef.current) : 1),
        );
      }

      drawCanvas(currentSnap);
      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [drawCanvas]);

  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;
    const observer = new ResizeObserver(() => drawCanvas(snapshotRef.current));
    observer.observe(host);
    return () => observer.disconnect();
  }, [drawCanvas]);

  const activeWarband = useMemo(
    () => warbands.find((w) => w.id === selectedWarbandId) ?? warbands[0],
    [warbands, selectedWarbandId],
  );

  const activeSlot = useMemo(() => {
    if (!activeWarband) return null;
    return activeWarband.slots.find((s) => s.slotId === selectedSlotId) ?? activeWarband.slots[0] ?? null;
  }, [activeWarband, selectedSlotId]);

  const handleAddWarband = () => {
    if (warbands.length >= 4) return;
    soundEngine.playSocket();
    const nextIndex = warbands.length + 1;
    const usedColors = new Set(warbands.map((w) => w.color));
    const nextColor =
      FACTION_PALETTE.find((p) => !usedColors.has(p.hex))?.hex ??
      FACTION_PALETTE[nextIndex % FACTION_PALETTE.length].hex;
    const preset = PRESET_ARCHETYPES[warbands.length % PRESET_ARCHETYPES.length];
    const id = `wb-${Date.now()}`;
    const created = createWarbandFromPreset(id, `Warband ${nextIndex}`, nextColor, preset);
    setWarbands((prev) => [...prev, created]);
    setSelectedWarbandId(id);
    setSelectedSlotId(created.slots[0]?.slotId ?? 'FRONT_LEFT');
  };

  const handleRemoveWarband = (id: string) => {
    if (warbands.length <= 2) return;
    soundEngine.playHover();
    setWarbands((prev) => {
      const next = prev.filter((w) => w.id !== id);
      if (selectedWarbandId === id && next[0]) {
        setSelectedWarbandId(next[0].id);
        setSelectedSlotId(next[0].slots[0]?.slotId ?? 'FRONT_LEFT');
      }
      return next;
    });
  };

  const updateActiveWarband = (updater: (wb: WarbandBlueprint) => WarbandBlueprint) => {
    if (!activeWarband) return;
    setWarbands((prev) => prev.map((w) => (w.id === activeWarband.id ? updater(w) : w)));
  };

  const handleApplyPreset = (presetId: string) => {
    const preset = PRESET_ARCHETYPES.find((p) => p.id === presetId);
    if (!preset || !activeWarband) return;
    soundEngine.playSocket();
    const rebuilt = createWarbandFromPreset(
      activeWarband.id,
      activeWarband.name,
      activeWarband.color,
      preset,
    );
    rebuilt.faction = activeWarband.faction;
    updateActiveWarband(() => rebuilt);
    setSelectedSlotId(rebuilt.slots[0]?.slotId ?? 'FRONT_LEFT');
  };

  const handleGridCellClick = (row: FormationRow, col: FormationCol) => {
    if (!activeWarband) return;
    soundEngine.playHover();
    const id = makeSlotId(row, col);
    const exists = activeWarband.slots.some((s) => s.slotId === id);
    if (exists && selectedSlotId !== id) {
      setSelectedSlotId(id);
      return;
    }
    const { warband: nextWb, activeSlotId } = toggleGridSlot(activeWarband, row, col);
    updateActiveWarband(() => nextWb);
    if (activeSlotId) setSelectedSlotId(activeSlotId);
  };

  const elapsedSeconds = snapshot.tick / CONFIG.sim.tickRate;
  const ticksUntilSuddenDeath = Math.max(0, CONFIG.suddenDeath.startTick - snapshot.tick);
  const suddenDeathActive = snapshot.tick >= CONFIG.suddenDeath.startTick;
  const winnerMeta = snapshot.winnerWarbandId
    ? snapshot.warbands.find((w) => w.id === snapshot.winnerWarbandId) ?? null
    : null;

  return (
    <div className="flex-1 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_420px] min-h-0 overflow-hidden bg-[#0B0E14]">
      {/* Left: Live Sandbox Arena Stage */}
      <section className="relative flex flex-col min-h-0 border-b lg:border-b-0 lg:border-r border-white/10">
        {/* Top Floating Status Bar */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-white/10 bg-[#101521]">
          <div className="flex flex-wrap items-center gap-4">
            {snapshot.warbands.map((wb) => {
              const alive = snapshot.aliveByWarband[wb.id] ?? 0;
              const isWinner = snapshot.winnerWarbandId === wb.id;
              return (
                <div
                  key={wb.id}
                  className={`flex items-center gap-1.5 text-xs ${alive === 0 && !isWinner ? 'opacity-35' : ''}`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: wb.color }}
                  />
                  <span className="font-medium text-slate-200">{wb.name}</span>
                  <span className="font-mono text-[11px] font-bold tabular-nums px-1.5 py-0.5 rounded bg-white/6 text-slate-200">
                    {alive}
                  </span>
                  {isWinner && <span className="text-amber-400 font-bold text-[11px]">WIN</span>}
                </div>
              );
            })}
          </div>

          <div className="flex items-center gap-2.5 text-xs font-mono tabular-nums text-slate-400">
            <span className="text-white">{elapsedSeconds.toFixed(1)}s</span>
            <span aria-hidden="true">·</span>
            <span className={suddenDeathActive ? 'text-rose-400 font-bold' : ''}>
              {suddenDeathActive
                ? 'SUDDEN DEATH'
                : `SD ${(ticksUntilSuddenDeath / CONFIG.sim.tickRate).toFixed(0)}s`}
            </span>
            {winnerMeta && (
              <>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => restartSimulation(warbands, seed, true)}
                  className="font-sans font-semibold text-amber-400 hover:text-amber-300 cursor-pointer"
                >
                  Replay
                </button>
              </>
            )}
          </div>
        </div>

        <div ref={canvasHostRef} className="relative flex-1 min-h-0 bg-[#0B0E14]">
          <canvas ref={canvasRef} className="block w-full h-full" />
        </div>

        {/* Bottom Playback & Seed Controls */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-t border-white/10 bg-[#101521]">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                soundEngine.playHover();
                setIsPlaying((p) => !p);
              }}
              className="cta-essence inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg cursor-pointer"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {isPlaying ? 'Pause' : 'Play'}
            </button>
            <button
              type="button"
              onClick={() => {
                soundEngine.playHover();
                restartSimulation(warbands, seed, true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-white/10 bg-[#171f2e] text-slate-200 hover:bg-[#1f2a3e] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restart
            </button>

            <div className="inline-flex items-center p-0.5 rounded-lg bg-[#0B0E14] border border-white/10">
              {([1, 2, 4] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSpeed(s)}
                  className={`px-2.5 py-1 text-xs font-mono tabular-nums rounded-md cursor-pointer ${
                    speed === s
                      ? 'bg-amber-500/20 text-amber-300 font-bold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {s}x
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs text-slate-400">
              <span>Seed</span>
              <input
                type="number"
                value={seed}
                onChange={(e) => {
                  const parsed = Number.parseInt(e.target.value, 10);
                  if (!Number.isNaN(parsed)) setSeed(Math.max(1, parsed));
                }}
                className="w-20 px-2 py-1 text-xs font-mono tabular-nums rounded-lg border border-white/10 bg-[#0B0E14] text-white"
              />
            </label>
            <button
              type="button"
              onClick={() => {
                soundEngine.playHover();
                setSeed(Math.floor(Math.random() * 99999) + 1);
                setIsPlaying(true);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-white/10 bg-[#171f2e] text-slate-200 hover:bg-[#1f2a3e] cursor-pointer"
            >
              <Shuffle className="w-3.5 h-3.5" />
              Rnd
            </button>
            <button
              type="button"
              onClick={() => setShowCallouts((c) => !c)}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                showCallouts
                  ? 'border-sky-400/50 bg-sky-500/15 text-sky-300'
                  : 'border-white/10 bg-[#171f2e] text-slate-400 hover:text-white'
              }`}
            >
              <MessageSquareText className="w-3.5 h-3.5" />
              Text
            </button>
            <button
              type="button"
              onClick={() => setShowDebug((d) => !d)}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                showDebug
                  ? 'border-amber-400/50 bg-amber-500/15 text-amber-300'
                  : 'border-white/10 bg-[#171f2e] text-slate-400 hover:text-white'
              }`}
            >
              {showDebug ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              Debug
            </button>
          </div>
        </div>
      </section>

      {/* Right: Tactile Card-and-Grid Sandbox Builder (Zero <select> Elements) */}
      <aside className="flex flex-col bg-[#111622] min-h-0 overflow-y-auto">
        <div className="px-4 pt-3.5 pb-3 border-b border-white/10">
          <div className="flex items-center justify-between mb-2">
            <h2 className="font-display text-xs font-bold uppercase tracking-wider text-slate-300">
              Warbands ({warbands.length}/4)
            </h2>
            <button
              type="button"
              onClick={handleAddWarband}
              disabled={warbands.length >= 4}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg border border-white/10 bg-[#192132] text-slate-200 hover:bg-[#232e44] disabled:opacity-35 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {warbands.map((wb) => (
              <button
                key={wb.id}
                type="button"
                onClick={() => {
                  soundEngine.playHover();
                  setSelectedWarbandId(wb.id);
                  setSelectedSlotId(wb.slots[0]?.slotId ?? 'FRONT_LEFT');
                }}
                className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-xs border cursor-pointer transition-colors ${
                  activeWarband?.id === wb.id
                    ? 'border-amber-400/70 bg-[#1c2538] text-white font-semibold'
                    : 'border-white/8 bg-[#0d111a] text-slate-400 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  <FactionCrestIcon
                    faction={wb.faction ?? 'NEUTRAL'}
                    className="w-3.5 h-3.5 shrink-0"
                    style={{ color: wb.color }}
                  />
                  <span className="truncate">{wb.name}</span>
                </span>
                <span className="font-mono tabular-nums text-[11px] text-slate-500">
                  {wb.slots.length}
                </span>
              </button>
            ))}
          </div>
        </div>

        {activeWarband && (
          <div className="p-4 space-y-4 flex-1">
            {/* Name + Faction Pill Grid + Preset Chips */}
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={activeWarband.name}
                  onChange={(e) => updateActiveWarband((wb) => ({ ...wb, name: e.target.value }))}
                  className="flex-1 px-3 py-1.5 text-sm font-semibold rounded-lg border border-white/12 bg-[#0B0E14] text-white"
                />
                {warbands.length > 2 && (
                  <button
                    type="button"
                    title="Remove Warband"
                    onClick={() => handleRemoveWarband(activeWarband.id)}
                    className="p-2 rounded-lg border border-white/10 bg-[#171f2e] text-slate-400 hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Faction Tactical Buttons */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Faction
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {ALL_FACTIONS.map((fid) => {
                    const active = (activeWarband.faction ?? 'NEUTRAL') === fid;
                    return (
                      <button
                        key={fid}
                        type="button"
                        onClick={() => {
                          soundEngine.playSocket();
                          updateActiveWarband((wb) => ({ ...wb, faction: fid }));
                        }}
                        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                          active
                            ? 'border-amber-400/70 bg-amber-500/15 text-amber-200'
                            : 'border-white/8 bg-[#0d111a] text-slate-400 hover:text-white'
                        }`}
                      >
                        <FactionCrestIcon faction={fid} className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{getFactionHook(fid).displayName}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Preset Chips */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Quick Presets
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {PRESET_ARCHETYPES.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleApplyPreset(preset.id)}
                      className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-white/10 bg-[#151c2a] text-slate-300 hover:border-amber-400/50 hover:text-white transition-colors cursor-pointer"
                    >
                      {preset.name}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* 3x3 Formation Grid */}
            <div className="pt-3 border-t border-white/10 space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-xs font-bold uppercase tracking-wider text-slate-300">
                  Formation Grid
                </h3>
                <span className="text-[11px] text-slate-500">Click cell to select / toggle</span>
              </div>
              <div className="space-y-1.5">
                {ALL_ROWS.map((row) => (
                  <div key={row} className="grid grid-cols-[38px_1fr_1fr_1fr] items-center gap-1.5">
                    <span className="text-[10px] font-mono uppercase text-slate-500">
                      {ROW_LABELS[row]}
                    </span>
                    {ALL_COLS.map((col) => {
                      const slotId = makeSlotId(row, col);
                      const slot = activeWarband.slots.find((s) => s.slotId === slotId);
                      const isSelected = activeSlot?.slotId === slotId;
                      return (
                        <button
                          key={slotId}
                          type="button"
                          onClick={() => handleGridCellClick(row, col)}
                          className={`h-14 rounded-lg border px-1.5 py-1 flex flex-col items-center justify-center cursor-pointer transition-all ${
                            slot
                              ? isSelected
                                ? 'border-amber-400 bg-[#1e2940] text-white shadow-md'
                                : 'border-white/15 bg-[#151c2a] text-slate-200 hover:border-white/30'
                              : 'border-dashed border-white/10 bg-[#0d111a] text-slate-600 hover:text-slate-400'
                          }`}
                        >
                          {slot ? (
                            <>
                              <div className="flex items-center gap-1 max-w-full">
                                <FactionUnitPortrait
                                  faction={activeWarband.faction ?? 'NEUTRAL'}
                                  chassis={slot.chassis}
                                  className="w-4.5 h-4.5 shrink-0"
                                />
                                <span className="text-[10px] font-semibold leading-tight truncate">
                                  {getFactionUnitMeta(activeWarband.faction, slot.chassis).title}
                                </span>
                              </div>
                              <span className="text-[10px] text-slate-400 truncate max-w-full leading-tight mt-0.5">
                                {slot.rune
                                  ? `${EFFECT_LABELS[slot.rune.effect]}${slot.rune.tier === 2 ? ' II' : ''}`
                                  : 'No Rune'}
                              </span>
                            </>
                          ) : (
                            <span className="text-[10px]">+ Unit</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>

            {/* Selected Unit Inspector (Zero <select> Elements) */}
            {activeSlot && (
              <div className="pt-3 border-t border-white/10 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-xs font-bold uppercase tracking-wider text-white">
                    {ROW_LABELS[activeSlot.row]} {activeSlot.col.toLowerCase()} Unit
                  </h3>
                  {activeSlot.rune && (
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playUpgrade();
                        updateActiveWarband((wb) =>
                          applySlotMutation(wb, activeSlot.row, activeSlot.col, {
                            rune: {
                              ...activeSlot.rune!,
                              tier: activeSlot.rune!.tier === 2 ? 1 : 2,
                            },
                          }),
                        );
                      }}
                      className={`px-2.5 py-0.5 text-[11px] font-bold rounded-md border cursor-pointer ${
                        activeSlot.rune.tier === 2
                          ? 'border-amber-400 bg-amber-500/20 text-amber-300'
                          : 'border-white/12 bg-[#161e2e] text-slate-300 hover:text-white'
                      }`}
                    >
                      Tier {activeSlot.rune.tier === 2 ? 'II' : 'I'}
                    </button>
                  )}
                </div>

                {/* Chassis Selector */}
                <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-[#0B0E14] border border-white/10">
                  {ALL_CHASSIS.map((ch) => (
                    <button
                      key={ch}
                      type="button"
                      onClick={() => {
                        soundEngine.playHover();
                        updateActiveWarband((wb) =>
                          applySlotMutation(wb, activeSlot.row, activeSlot.col, { chassis: ch }),
                        );
                      }}
                      className={`flex items-center justify-center gap-1 px-1 py-1.5 text-[10px] font-semibold rounded-md cursor-pointer ${
                        activeSlot.chassis === ch
                          ? 'bg-[#212c42] text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      <FactionUnitPortrait
                        faction={activeWarband.faction ?? 'NEUTRAL'}
                        chassis={ch}
                        className="w-4 h-4 shrink-0"
                      />
                      <span className="truncate">
                        {getFactionUnitMeta(activeWarband.faction, ch).title.split(' ')[0]}
                      </span>
                    </button>
                  ))}
                </div>

                {/* Directive Selector */}
                <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[#0B0E14] border border-white/10">
                  {ALL_DIRECTIVES.map((dir) => (
                    <button
                      key={dir}
                      type="button"
                      onClick={() => {
                        soundEngine.playHover();
                        updateActiveWarband((wb) =>
                          applySlotMutation(wb, activeSlot.row, activeSlot.col, {
                            directive: dir as TargetDirective,
                          }),
                        );
                      }}
                      className={`flex items-center justify-center gap-1 py-1.5 text-[11px] font-medium rounded-md cursor-pointer ${
                        activeSlot.directive === dir
                          ? 'bg-[#212c42] text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      <DirectiveIcon directive={dir} className="w-3 h-3" />
                      {DIRECTIVE_LABELS[dir]}
                    </button>
                  ))}
                </div>

                {/* Trigger Pill Grid */}
                <div className="space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Rune Trigger
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playHover();
                        updateActiveWarband((wb) =>
                          applySlotMutation(wb, activeSlot.row, activeSlot.col, { rune: null }),
                        );
                      }}
                      className={`px-2 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer ${
                        !activeSlot.rune
                          ? 'border-amber-400/70 bg-amber-500/15 text-amber-200'
                          : 'border-white/8 bg-[#0d111a] text-slate-400 hover:text-white'
                      }`}
                    >
                      No Rune
                    </button>
                    {ALL_TRIGGERS.map((tr) => {
                      const active = activeSlot.rune?.trigger === tr;
                      return (
                        <button
                          key={tr}
                          type="button"
                          onClick={() => {
                            soundEngine.playSocket();
                            updateActiveWarband((wb) =>
                              applySlotMutation(wb, activeSlot.row, activeSlot.col, {
                                rune: {
                                  trigger: tr,
                                  effect: activeSlot.rune?.effect ?? 'SHOCKWAVE',
                                  tier: activeSlot.rune?.tier ?? 1,
                                },
                              }),
                            );
                          }}
                          className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer ${
                            active
                              ? 'border-amber-400/70 bg-amber-500/15 text-amber-200'
                              : 'border-white/8 bg-[#0d111a] text-slate-400 hover:text-white'
                          }`}
                        >
                          <TriggerIcon trigger={tr} className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{TRIGGER_LABELS[tr]}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Effect Pill Grid */}
                {activeSlot.rune && (
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Rune Effect
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {ALL_EFFECTS.map((ef) => {
                        const active = activeSlot.rune?.effect === ef;
                        return (
                          <button
                            key={ef}
                            type="button"
                            onClick={() => {
                              soundEngine.playSocket();
                              updateActiveWarband((wb) =>
                                applySlotMutation(wb, activeSlot.row, activeSlot.col, {
                                  rune: {
                                    trigger: activeSlot.rune!.trigger,
                                    effect: ef,
                                    tier: activeSlot.rune!.tier ?? 1,
                                  },
                                }),
                              );
                            }}
                            className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer ${
                              active
                                ? 'border-amber-400/70 bg-amber-500/15 text-amber-200'
                                : 'border-white/8 bg-[#0d111a] text-slate-400 hover:text-white'
                            }`}
                          >
                            <EffectIcon effect={ef} className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">{EFFECT_LABELS[ef]}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}
