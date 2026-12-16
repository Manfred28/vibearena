import {
  Eye,
  EyeOff,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Shuffle,
  StepForward,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CONFIG } from './config.ts';
import { renderSimSnapshot } from './render/canvasRenderer.ts';
import {
  ALL_CHASSIS,
  ALL_COLS,
  ALL_DIRECTIVES,
  ALL_EFFECTS,
  ALL_ROWS,
  ALL_TRIGGERS,
  type ChassisId,
  type EffectId,
  type FormationCol,
  type FormationRow,
  type SimSnapshot,
  type TargetDirective,
  type TriggerId,
  type WarbandBlueprint,
} from './sim/types.ts';
import {
  applySlotMutation,
  CHASSIS_LABELS,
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
} from './ui/sandbox.ts';

function chassisShortGlyph(chassis: ChassisId): string {
  if (chassis === 'VANGUARD') return 'VAN';
  if (chassis === 'SKIRMISHER') return 'SKR';
  return 'ARC';
}

export default function App() {
  const [warbands, setWarbands] = useState<WarbandBlueprint[]>(() => createInitialWarbands());
  const [selectedWarbandId, setSelectedWarbandId] = useState<string>('wb-1');
  const [selectedSlotId, setSelectedSlotId] = useState<string>('FRONT_LEFT');
  const [seed, setSeed] = useState<number>(42);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);
  const [showDebug, setShowDebug] = useState<boolean>(false);

  const controllerRef = useRef<SandboxController | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = new SandboxController(warbands, seed);
  }

  const [snapshot, setSnapshot] = useState<SimSnapshot>(() => controllerRef.current!.getSnapshot());
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const showDebugRef = useRef<boolean>(showDebug);
  showDebugRef.current = showDebug;

  const isPlayingRef = useRef<boolean>(isPlaying);
  isPlayingRef.current = isPlaying;
  const speedRef = useRef<PlaybackSpeed>(speed);
  speedRef.current = speed;

  const restartSimulation = useCallback(
    (nextWarbands: WarbandBlueprint[], nextSeed: number, autoPlay?: boolean) => {
      const snap = controllerRef.current!.reset(nextWarbands, nextSeed);
      setSnapshot(snap);
      if (autoPlay !== undefined) {
        setIsPlaying(autoPlay);
      }
    },
    [],
  );

  // Sync simulation when warbands or seed change
  const firstMountRef = useRef(true);
  useEffect(() => {
    if (firstMountRef.current) {
      firstMountRef.current = false;
      return;
    }
    restartSimulation(warbands, seed);
  }, [warbands, seed, restartSimulation]);

  // Fixed-timestep animation loop (60 ticks/sec * playback speed)
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let accumulator = 0;
    const stepMs = 1000 / CONFIG.sim.tickRate;

    const frame = (now: number) => {
      const elapsed = Math.min(100, now - lastTime);
      lastTime = now;

      if (isPlayingRef.current && controllerRef.current && !controllerRef.current.isFinished()) {
        accumulator += elapsed * speedRef.current;
        let steps = 0;
        const maxStepsPerFrame = 8;
        while (accumulator >= stepMs && steps < maxStepsPerFrame) {
          accumulator -= stepMs;
          steps += 1;
        }
        if (steps > 0) {
          const nextSnap = controllerRef.current.step(steps);
          setSnapshot(nextSnap);
          if (controllerRef.current.isFinished()) {
            setIsPlaying(false);
          }
        }
      } else {
        accumulator = 0;
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, []);

  // Draw snapshot to Canvas whenever snapshot, debug overlay, or container size changes
  const drawCanvas = useCallback(() => {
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
    renderSimSnapshot(ctx, cssW, cssH, snapshot, { showDebug: showDebugRef.current });
    ctx.restore();
  }, [snapshot]);

  useEffect(() => {
    drawCanvas();
  }, [drawCanvas, showDebug]);

  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;
    const observer = new ResizeObserver(() => {
      drawCanvas();
    });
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

  const handleStepOnce = () => {
    setIsPlaying(false);
    if (controllerRef.current) {
      const next = controllerRef.current.step(1);
      setSnapshot(next);
    }
  };

  const handleRandomizeSeed = () => {
    const nextSeed = Math.floor(Math.random() * 99999) + 1;
    setSeed(nextSeed);
    setIsPlaying(true);
  };

  const handleRestart = () => {
    restartSimulation(warbands, seed, true);
  };

  const handleAddWarband = () => {
    if (warbands.length >= 4) return;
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
    const rebuilt = createWarbandFromPreset(
      activeWarband.id,
      activeWarband.name,
      activeWarband.color,
      preset,
    );
    updateActiveWarband(() => rebuilt);
    setSelectedSlotId(rebuilt.slots[0]?.slotId ?? 'FRONT_LEFT');
  };

  const handleGridCellClick = (row: FormationRow, col: FormationCol) => {
    if (!activeWarband) return;
    const id = makeSlotId(row, col);
    const exists = activeWarband.slots.some((s) => s.slotId === id);
    if (exists && selectedSlotId !== id) {
      setSelectedSlotId(id);
      return;
    }
    const { warband: nextWb, activeSlotId } = toggleGridSlot(activeWarband, row, col);
    updateActiveWarband(() => nextWb);
    if (activeSlotId) {
      setSelectedSlotId(activeSlotId);
    }
  };

  const elapsedSeconds = snapshot.tick / CONFIG.sim.tickRate;
  const ticksUntilSuddenDeath = Math.max(0, CONFIG.suddenDeath.startTick - snapshot.tick);
  const suddenDeathActive = snapshot.tick >= CONFIG.suddenDeath.startTick;
  const winnerMeta = snapshot.winnerWarbandId
    ? snapshot.warbands.find((w) => w.id === snapshot.winnerWarbandId) ?? null
    : null;

  return (
    <div className="min-h-screen flex flex-col bg-[#0e1217] text-[#e6edf3]">
      {/* Top Bar: single-row 3-zone layout */}
      <header className="flex items-center justify-between gap-6 px-6 py-3.5 border-b border-[#1f2937] bg-[#11161d]">
        <div className="font-display text-lg font-semibold tracking-tight text-[#f1f5f9] whitespace-nowrap shrink-0">
          Warband Arena
        </div>

        <div className="hidden md:flex items-center gap-3 text-xs text-[#8b9bb0] font-mono tabular-nums whitespace-nowrap">
          <span>Tick {snapshot.tick}</span>
          <span aria-hidden="true">·</span>
          <span>{elapsedSeconds.toFixed(1)}s</span>
          <span aria-hidden="true">·</span>
          <span className={suddenDeathActive ? 'text-red-400 font-medium' : ''}>
            {suddenDeathActive
              ? `Sudden Death Active · Safe R ${Math.round(snapshot.safeZoneRadius)}`
              : `Sudden Death in ${(ticksUntilSuddenDeath / CONFIG.sim.tickRate).toFixed(1)}s`}
          </span>
          <span aria-hidden="true">·</span>
          <span>Units {snapshot.units.length}</span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setIsPlaying((p) => !p)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md bg-amber-500 text-slate-950 hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {isPlaying ? 'Pause' : 'Play'}
          </button>
        </div>
      </header>

      {/* Main Split Workspace: Arena Focal Anchor + Warband Builder Sidebar */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_410px] min-h-0">
        {/* Left: Dominant Circular Arena Viewport + Controls */}
        <section className="flex flex-col min-h-[540px] lg:min-h-0 border-b lg:border-b-0 lg:border-r border-[#1f2937]">
          {/* Unobtrusive Warband Alive HUD Strip */}
          <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-2.5 border-b border-[#1b232f] bg-[#10151c]">
            <div className="flex flex-wrap items-center gap-5">
              {snapshot.warbands.map((wb) => {
                const alive = snapshot.aliveByWarband[wb.id] ?? 0;
                const isWinner = snapshot.winnerWarbandId === wb.id;
                return (
                  <div
                    key={wb.id}
                    className={`flex items-center gap-2 text-xs ${
                      alive === 0 && !isWinner ? 'opacity-45' : ''
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-xs shrink-0"
                      style={{ backgroundColor: wb.color }}
                    />
                    <span className="font-medium text-[#e2e8f0]">{wb.name}</span>
                    <span className="font-mono tabular-nums text-[#8b9bb0]">{alive} alive</span>
                    {isWinner && (
                      <span className="text-amber-400 font-semibold">Winner</span>
                    )}
                  </div>
                );
              })}
            </div>

            {winnerMeta && (
              <div className="flex items-center gap-3 text-xs">
                <span className="text-amber-300 font-medium">
                  {winnerMeta.name} wins at {elapsedSeconds.toFixed(1)}s
                </span>
                <button
                  type="button"
                  onClick={handleRestart}
                  className="text-xs font-medium text-amber-400 hover:text-amber-300 underline underline-offset-2 whitespace-nowrap cursor-pointer"
                >
                  Replay
                </button>
              </div>
            )}
          </div>

          {/* HTML5 2D Canvas Battleground */}
          <div ref={canvasHostRef} className="relative flex-1 min-h-[420px] bg-[#0c1016]">
            <canvas ref={canvasRef} className="block w-full h-full" />
          </div>

          {/* Bottom Simulation Playback Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-t border-[#1b232f] bg-[#11161d]">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleStepOnce}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[#2a3647] bg-[#161e29] text-[#dbe4ee] hover:bg-[#1e2938] transition-colors whitespace-nowrap cursor-pointer"
              >
                <StepForward className="w-3.5 h-3.5" />
                Step +1
              </button>

              <button
                type="button"
                onClick={handleRestart}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[#2a3647] bg-[#161e29] text-[#dbe4ee] hover:bg-[#1e2938] transition-colors whitespace-nowrap cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restart
              </button>

              {/* Speed Segmented Control */}
              <div
                className="inline-flex items-center p-0.5 rounded-md bg-[#0c1016] border border-[#222d3b]"
                role="group"
                aria-label="Playback Speed"
              >
                {([1, 2, 4] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSpeed(s)}
                    className={`px-2.5 py-1 text-xs font-mono tabular-nums rounded transition-colors whitespace-nowrap cursor-pointer ${
                      speed === s
                        ? 'bg-[#263447] text-white font-semibold'
                        : 'text-[#8b9bb0] hover:text-white'
                    }`}
                  >
                    {s}x
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <label className="flex items-center gap-1.5 text-xs text-[#8b9bb0]">
                <span>Seed</span>
                <input
                  type="number"
                  value={seed}
                  onChange={(e) => {
                    const parsed = Number.parseInt(e.target.value, 10);
                    if (!Number.isNaN(parsed)) {
                      setSeed(Math.max(1, parsed));
                    }
                  }}
                  className="w-20 px-2 py-1 text-xs font-mono tabular-nums rounded-md border border-[#2a3647] bg-[#0c1016] text-[#f1f5f9] focus:outline-none focus:border-amber-500"
                />
              </label>

              <button
                type="button"
                onClick={handleRandomizeSeed}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[#2a3647] bg-[#161e29] text-[#dbe4ee] hover:bg-[#1e2938] transition-colors whitespace-nowrap cursor-pointer"
              >
                <Shuffle className="w-3.5 h-3.5" />
                Randomize
              </button>

              <button
                type="button"
                onClick={() => setShowDebug((d) => !d)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                  showDebug
                    ? 'border-amber-500/70 bg-amber-500/15 text-amber-300'
                    : 'border-[#2a3647] bg-[#161e29] text-[#9fb0c4] hover:text-white'
                }`}
              >
                {showDebug ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                Debug Overlay
              </button>
            </div>
          </div>
        </section>

        {/* Right: Warband Configurator Panel */}
        <aside className="flex flex-col bg-[#121821] overflow-y-auto">
          {/* Warband Selector Tabs (2 to 4 warbands) */}
          <div className="px-5 pt-4 pb-3 border-b border-[#1f2937]">
            <div className="flex items-center justify-between mb-2.5">
              <h2 className="font-display text-sm font-semibold text-[#f1f5f9]">
                Warbands ({warbands.length}/4)
              </h2>
              <button
                type="button"
                onClick={handleAddWarband}
                disabled={warbands.length >= 4}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-[#2a3647] bg-[#18212d] text-[#dbe4ee] hover:bg-[#223042] disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Warband
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {warbands.map((wb) => {
                const isSelected = activeWarband?.id === wb.id;
                return (
                  <button
                    key={wb.id}
                    type="button"
                    onClick={() => {
                      setSelectedWarbandId(wb.id);
                      setSelectedSlotId(wb.slots[0]?.slotId ?? 'FRONT_LEFT');
                    }}
                    className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-md text-left text-xs border transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-amber-500/80 bg-[#1a2433] text-white font-medium'
                        : 'border-[#222d3b] bg-[#0f151d] text-[#9fb0c4] hover:border-[#334459]'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: wb.color }}
                      />
                      <span className="truncate">{wb.name}</span>
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-[#7c8ea4] shrink-0">
                      {wb.slots.length}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {activeWarband && (
            <div className="p-5 space-y-5 flex-1">
              {/* Name, Color Swatches & Remove */}
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={activeWarband.name}
                    onChange={(e) =>
                      updateActiveWarband((wb) => ({ ...wb, name: e.target.value }))
                    }
                    aria-label="Warband Name"
                    className="flex-1 px-2.5 py-1.5 text-sm font-medium rounded-md border border-[#263242] bg-[#0d1219] text-[#f1f5f9] focus:outline-none focus:border-amber-500"
                  />
                  {warbands.length > 2 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveWarband(activeWarband.id)}
                      title="Remove Warband"
                      className="p-2 rounded-md border border-[#2a3647] bg-[#161e29] text-[#9fb0c4] hover:text-red-400 hover:border-red-500/50 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Color Swatch Picker */}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-[#8b9bb0]">Faction Color</span>
                  <div className="flex items-center gap-1.5">
                    {FACTION_PALETTE.map((swatch) => (
                      <button
                        key={swatch.hex}
                        type="button"
                        title={swatch.name}
                        onClick={() =>
                          updateActiveWarband((wb) => ({ ...wb, color: swatch.hex }))
                        }
                        className={`w-6 h-6 rounded-md transition-transform cursor-pointer ${
                          activeWarband.color === swatch.hex
                            ? 'ring-2 ring-white ring-offset-2 ring-offset-[#121821] scale-105'
                            : 'opacity-75 hover:opacity-100'
                        }`}
                        style={{ backgroundColor: swatch.hex }}
                      />
                    ))}
                  </div>
                </div>

                {/* One-Click Archetype Presets */}
                <div className="space-y-1.5">
                  <span className="text-xs text-[#8b9bb0] block">Load Preset Archetype</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {PRESET_ARCHETYPES.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleApplyPreset(preset.id)}
                        title={preset.summary}
                        className="px-2.5 py-1.5 text-left text-xs rounded-md border border-[#233041] bg-[#0f151d] text-[#cbd5e1] hover:border-amber-500/60 hover:text-white transition-colors truncate cursor-pointer"
                      >
                        {preset.name}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* 3x3 Formation Grid */}
              <div className="pt-4 border-t border-[#1f2937] space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-semibold text-[#f1f5f9]">
                    Formation Grid
                  </h3>
                  <span className="text-xs text-[#8b9bb0] font-mono tabular-nums">
                    {activeWarband.slots.length}/5 slots · min 3
                  </span>
                </div>

                <div className="space-y-1.5">
                  {ALL_ROWS.map((row) => (
                    <div key={row} className="grid grid-cols-[44px_1fr_1fr_1fr] items-center gap-1.5">
                      <span className="text-[11px] font-mono text-[#7c8ea4]">{row}</span>
                      {ALL_COLS.map((col) => {
                        const slotId = makeSlotId(row, col);
                        const slot = activeWarband.slots.find((s) => s.slotId === slotId);
                        const isSelected = activeSlot?.slotId === slotId;

                        return (
                          <button
                            key={slotId}
                            type="button"
                            onClick={() => handleGridCellClick(row, col)}
                            className={`h-14 rounded-md border px-1.5 py-1 flex flex-col items-center justify-center transition-colors cursor-pointer ${
                              slot
                                ? isSelected
                                  ? 'border-amber-400 bg-[#1e2b3d] text-white'
                                  : 'border-[#324358] bg-[#16202e] text-[#dce5f0] hover:border-[#4b6482]'
                                : 'border-dashed border-[#253244] bg-[#0d1219] text-[#53647a] hover:border-[#3b4e68] hover:text-[#8b9bb0]'
                            }`}
                          >
                            {slot ? (
                              <>
                                <span className="text-xs font-semibold leading-tight">
                                  {chassisShortGlyph(slot.chassis)}
                                </span>
                                <span className="text-[10px] text-[#8b9bb0] truncate max-w-full leading-tight mt-0.5">
                                  {slot.rune ? slot.rune.effect.replace('_', ' ').toLowerCase() : 'no rune'}
                                </span>
                              </>
                            ) : (
                              <span className="text-[11px]">+ Slot</span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
                <p className="text-[11px] text-[#7c8ea4]">
                  Click a filled slot to edit, or click it again to remove (3–5 slots active).
                </p>
              </div>

              {/* Selected Slot Editor */}
              {activeSlot && (
                <div className="pt-4 border-t border-[#1f2937] space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-sm font-semibold text-[#f1f5f9]">
                      Slot {activeSlot.row} / {activeSlot.col}
                    </h3>
                    {activeWarband.slots.length > 3 && (
                      <button
                        type="button"
                        onClick={() => handleGridCellClick(activeSlot.row, activeSlot.col)}
                        className="text-xs text-red-400 hover:text-red-300 cursor-pointer"
                      >
                        Remove Slot
                      </button>
                    )}
                  </div>

                  {/* Chassis */}
                  <label className="block space-y-1">
                    <span className="text-xs text-[#8b9bb0]">Chassis</span>
                    <select
                      value={activeSlot.chassis}
                      onChange={(e) =>
                        updateActiveWarband((wb) =>
                          applySlotMutation(wb, activeSlot.row, activeSlot.col, {
                            chassis: e.target.value as ChassisId,
                          }),
                        )
                      }
                      className="w-full px-2.5 py-1.5 text-xs rounded-md border border-[#263242] bg-[#0d1219] text-[#f1f5f9] focus:outline-none focus:border-amber-500"
                    >
                      {ALL_CHASSIS.map((ch) => (
                        <option key={ch} value={ch}>
                          {CHASSIS_LABELS[ch]}
                        </option>
                      ))}
                    </select>
                  </label>

                  {/* Trigger */}
                  <label className="block space-y-1">
                    <span className="text-xs text-[#8b9bb0]">Rune Trigger (When)</span>
                    <select
                      value={activeSlot.rune?.trigger ?? 'NONE'}
                      onChange={(e) => {
                        const val = e.target.value;
                        updateActiveWarband((wb) =>
                          applySlotMutation(wb, activeSlot.row, activeSlot.col, {
                            rune:
                              val === 'NONE'
                                ? null
                                : {
                                    trigger: val as TriggerId,
                                    effect: activeSlot.rune?.effect ?? 'SHOCKWAVE',
                                  },
                          }),
                        );
                      }}
                      className="w-full px-2.5 py-1.5 text-xs rounded-md border border-[#263242] bg-[#0d1219] text-[#f1f5f9] focus:outline-none focus:border-amber-500"
                    >
                      <option value="NONE">None</option>
                      {ALL_TRIGGERS.map((tr) => (
                        <option key={tr} value={tr}>
                          {TRIGGER_LABELS[tr]}
                        </option>
                      ))}
                    </select>
                  </label>

                  {/* Effect */}
                  {activeSlot.rune && (
                    <label className="block space-y-1">
                      <span className="text-xs text-[#8b9bb0]">Rune Effect (Do)</span>
                      <select
                        value={activeSlot.rune.effect}
                        onChange={(e) =>
                          updateActiveWarband((wb) =>
                            applySlotMutation(wb, activeSlot.row, activeSlot.col, {
                              rune: {
                                trigger: activeSlot.rune!.trigger,
                                effect: e.target.value as EffectId,
                              },
                            }),
                          )
                        }
                        className="w-full px-2.5 py-1.5 text-xs rounded-md border border-[#263242] bg-[#0d1219] text-[#f1f5f9] focus:outline-none focus:border-amber-500"
                      >
                        {ALL_EFFECTS.map((ef) => (
                          <option key={ef} value={ef}>
                            {EFFECT_LABELS[ef]}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  {/* Target Directive */}
                  <label className="block space-y-1">
                    <span className="text-xs text-[#8b9bb0]">Target Directive</span>
                    <select
                      value={activeSlot.directive}
                      onChange={(e) =>
                        updateActiveWarband((wb) =>
                          applySlotMutation(wb, activeSlot.row, activeSlot.col, {
                            directive: e.target.value as TargetDirective,
                          }),
                        )
                      }
                      className="w-full px-2.5 py-1.5 text-xs rounded-md border border-[#263242] bg-[#0d1219] text-[#f1f5f9] focus:outline-none focus:border-amber-500"
                    >
                      {ALL_DIRECTIVES.map((dir) => (
                        <option key={dir} value={dir}>
                          {DIRECTIVE_LABELS[dir]}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}
            </div>
          )}
        </aside>
      </main>
    </div>
  );
}
