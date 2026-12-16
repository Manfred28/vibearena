import {
  ArrowRight,
  Eye,
  EyeOff,
  FastForward,
  MessageSquareText,
  Pause,
  Play,
  Trophy,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { soundEngine } from '../audio/soundEngine.ts';
import { CONFIG } from '../config.ts';
import { renderSimSnapshot } from '../render/canvasRenderer.ts';
import { ParticleSystem } from '../render/particles.ts';
import { WarbandSimulation } from '../sim/engine.ts';
import { deriveBattleSeed } from '../sim/match.ts';
import type { MatchState, RoundAutopsy, SimSnapshot } from '../sim/types.ts';
import { FactionCrestIcon } from '../ui/icons.ts';
import type { PlaybackSpeed } from '../ui/sandbox.ts';

interface BattleViewProps {
  match: MatchState;
  onBattleComplete: (autopsy: RoundAutopsy, finalSnap: SimSnapshot) => void;
}

export function BattleView({ match, onBattleComplete }: BattleViewProps) {
  const battleSeed = deriveBattleSeed(match.matchSeed, match.round);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);
  const [showDebug, setShowDebug] = useState<boolean>(false);
  const [showCallouts, setShowCallouts] = useState<boolean>(false);
  const [battleDone, setBattleDone] = useState<boolean>(false);

  const simRef = useRef<WarbandSimulation | null>(null);
  const particlesRef = useRef<ParticleSystem | null>(null);
  const completedRef = useRef<boolean>(false);

  if (!simRef.current) {
    simRef.current = new WarbandSimulation(
      match.participants.map((p) => p.blueprint),
      battleSeed,
    );
  }
  if (!particlesRef.current) {
    particlesRef.current = new ParticleSystem();
  }

  const [snapshot, setSnapshot] = useState<SimSnapshot>(() => simRef.current!.getSnapshot());
  const snapshotRef = useRef<SimSnapshot>(snapshot);
  snapshotRef.current = snapshot;

  const colorMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of match.participants) {
      map.set(p.id, p.color);
    }
    return map;
  }, [match.participants]);

  const factionMap = useMemo(() => {
    const map = new Map(match.participants.map((p) => [p.id, p.faction]));
    return map;
  }, [match.participants]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);

  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const speedRef = useRef(speed);
  speedRef.current = speed;
  const showDebugRef = useRef(showDebug);
  showDebugRef.current = showDebug;
  const showCalloutsRef = useRef(showCallouts);
  showCalloutsRef.current = showCallouts;

  const renderFrame = useCallback((snap: SimSnapshot) => {
    const canvas = canvasRef.current;
    const host = hostRef.current;
    if (!canvas || !host) return;
    const rect = host.getBoundingClientRect();
    const cssW = Math.max(300, Math.floor(rect.width));
    const cssH = Math.max(300, Math.floor(rect.height));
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
    soundEngine.resetBattleDiff();
    particlesRef.current?.reset();
    let rafId = 0;
    let lastTime = performance.now();
    let accumulator = 0;
    let lastUiSync = 0;
    const stepMs = 1000 / CONFIG.sim.tickRate;

    const frame = (now: number) => {
      const elapsed = Math.min(100, now - lastTime);
      lastTime = now;

      let currentSnap = snapshotRef.current;
      let stepped = false;

      if (isPlayingRef.current && simRef.current && !simRef.current.isFinished()) {
        accumulator += elapsed * speedRef.current;
        let steps = 0;
        while (accumulator >= stepMs && steps < 8) {
          accumulator -= stepMs;
          steps += 1;
        }
        if (steps > 0) {
          for (let i = 0; i < steps; i++) {
            simRef.current.step();
          }
          currentSnap = simRef.current.getSnapshot();
          snapshotRef.current = currentSnap;
          particlesRef.current?.ingestSnapshot(currentSnap, colorMap);
          soundEngine.processSnapshot(currentSnap, true);
          stepped = true;

          if (simRef.current.isFinished()) {
            setSnapshot(currentSnap);
            setIsPlaying(false);
            setBattleDone(true);
          } else if (now - lastUiSync >= 80) {
            lastUiSync = now;
            setSnapshot(currentSnap);
          }
        }
      } else {
        accumulator = 0;
      }

      if (particlesRef.current) {
        const dtSec = (elapsed / 1000) * (isPlayingRef.current ? Math.min(2, speedRef.current) : 1);
        particlesRef.current.update(dtSec);
      }

      renderFrame(currentSnap);

      if (stepped && simRef.current?.isFinished()) {
        setSnapshot(currentSnap);
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [colorMap, renderFrame]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const observer = new ResizeObserver(() => renderFrame(snapshotRef.current));
    observer.observe(host);
    return () => observer.disconnect();
  }, [renderFrame]);

  const handleProceedResults = useCallback(() => {
    if (!simRef.current || completedRef.current) return;
    if (!simRef.current.isFinished()) {
      simRef.current.runToCompletion();
    }
    const finalSnap = simRef.current.getSnapshot();
    snapshotRef.current = finalSnap;
    setSnapshot(finalSnap);
    setIsPlaying(false);
    setBattleDone(true);
    completedRef.current = true;
    onBattleComplete(simRef.current.getRoundAutopsy(match.round), finalSnap);
  }, [match.round, onBattleComplete]);

  const elapsedSec = snapshot.tick / CONFIG.sim.tickRate;
  const suddenDeathActive = snapshot.tick >= CONFIG.suddenDeath.startTick;
  const ticksUntilSD = Math.max(0, CONFIG.suddenDeath.startTick - snapshot.tick);
  const sdProgress = Math.min(1, snapshot.tick / Math.max(1, CONFIG.suddenDeath.startTick));
  const winnerMeta = snapshot.winnerWarbandId
    ? snapshot.warbands.find((w) => w.id === snapshot.winnerWarbandId) ?? null
    : null;

  return (
    <div className="relative flex-1 w-full h-full min-h-0 bg-[#0B0E14] overflow-hidden select-none">
      {/* Edge-to-Edge Dominant Arena Canvas */}
      <div ref={hostRef} className="w-full h-full">
        <canvas ref={canvasRef} className="block w-full h-full" />
      </div>

      {/* Minimal Floating Top HUD Pill */}
      <div className="pointer-events-none absolute top-3 inset-x-4 z-20 flex justify-center">
        <div className="pointer-events-auto tactical-glass rounded-xl px-4 py-2 flex items-center gap-4 max-w-full shadow-2xl">
          {/* Round & Clock */}
          <div className="flex items-center gap-2.5 shrink-0 pr-3 border-r border-white/10">
            <span className="font-display text-xs font-bold uppercase tracking-wider text-amber-400">
              R{match.round}/{match.totalRounds}
            </span>
            <span className="font-mono text-xs font-semibold tabular-nums text-white w-11 text-right">
              {elapsedSec.toFixed(1)}s
            </span>
          </div>

          {/* Warband Alive Counters */}
          <div className="flex items-center gap-3 overflow-x-auto">
            {snapshot.warbands.map((wb) => {
              const alive = snapshot.aliveByWarband[wb.id] ?? 0;
              const isWinner = snapshot.winnerWarbandId === wb.id;
              const fid = factionMap.get(wb.id) ?? 'NEUTRAL';
              return (
                <div
                  key={wb.id}
                  className={`flex items-center gap-1.5 text-xs shrink-0 transition-opacity ${
                    alive === 0 && !isWinner ? 'opacity-35' : ''
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: wb.color }}
                  />
                  <FactionCrestIcon
                    faction={fid}
                    className="w-3.5 h-3.5 shrink-0"
                    style={{ color: wb.color }}
                  />
                  <span className="font-medium text-slate-200 max-w-[104px] truncate">
                    {wb.name}
                  </span>
                  <span className="font-mono text-[11px] font-bold tabular-nums px-1.5 py-0.5 rounded bg-white/6 text-slate-100">
                    {alive}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Sudden Death Countdown Bar */}
          <div className="hidden md:flex items-center gap-2.5 shrink-0 pl-3 border-l border-white/10">
            <div className="flex flex-col gap-1 w-32">
              <div className="flex items-center justify-between text-[10px] font-mono tabular-nums">
                <span className={suddenDeathActive ? 'text-rose-400 font-bold' : 'text-slate-400'}>
                  {suddenDeathActive ? 'MIASMA CLOSING' : 'SUDDEN DEATH'}
                </span>
                <span className={suddenDeathActive ? 'text-rose-300 font-bold' : 'text-slate-300'}>
                  {suddenDeathActive
                    ? 'ACTIVE'
                    : `${(ticksUntilSD / CONFIG.sim.tickRate).toFixed(0)}s`}
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-150 ${
                    suddenDeathActive
                      ? 'bg-gradient-to-r from-rose-500 via-red-500 to-purple-500 animate-pulse'
                      : 'bg-gradient-to-r from-amber-500/80 to-rose-500/90'
                  }`}
                  style={{ width: `${Math.round(sdProgress * 100)}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Round Finished Floating Banner */}
      {battleDone && (
        <div className="pointer-events-none absolute bottom-16 inset-x-4 z-20 flex justify-center">
          <div className="pointer-events-auto tactical-glass animate-slide-up rounded-xl px-5 py-3 flex items-center gap-4 border border-amber-400/40 shadow-2xl">
            <div className="flex items-center gap-2.5">
              <Trophy className="w-5 h-5 text-amber-400 shrink-0" />
              <div>
                <div className="font-display text-sm font-bold text-white">
                  {winnerMeta ? `${winnerMeta.name} Claims Round ${match.round}` : `Round ${match.round} Draw`}
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-400">
                  Finished in {elapsedSec.toFixed(1)}s
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={handleProceedResults}
              className="cta-essence inline-flex items-center gap-2 px-4 py-2 text-xs font-bold uppercase tracking-wide rounded-lg cursor-pointer whitespace-nowrap"
            >
              View Autopsy
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Floating Bottom Playback Control Pill */}
      <div className="pointer-events-none absolute bottom-3 inset-x-4 z-20 flex justify-center">
        <div className="pointer-events-auto tactical-glass rounded-xl px-3 py-1.5 flex items-center gap-2 shadow-2xl">
          <button
            type="button"
            onClick={() => {
              soundEngine.playHover();
              setIsPlaying((p) => !p);
            }}
            disabled={battleDone}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-white/10 bg-[#182030] text-white hover:bg-[#222d42] disabled:opacity-35 transition-colors cursor-pointer"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {isPlaying ? 'Pause' : 'Resume'}
          </button>

          <div className="inline-flex items-center p-0.5 rounded-lg bg-[#0B0E14]/90 border border-white/10">
            {([1, 2, 4] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  soundEngine.playHover();
                  setSpeed(s);
                }}
                className={`px-2.5 py-1 text-xs font-mono tabular-nums rounded-md transition-colors cursor-pointer ${
                  speed === s
                    ? 'bg-amber-500/20 text-amber-300 font-bold border border-amber-400/40'
                    : 'text-slate-400 hover:text-white border border-transparent'
                }`}
              >
                {s}x
              </button>
            ))}
          </div>

          <div className="h-5 w-px bg-white/10 mx-0.5" />

          <button
            type="button"
            onClick={() => {
              soundEngine.playHover();
              setShowCallouts((c) => !c);
            }}
            title="Toggle Floating Combat Text"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
              showCallouts
                ? 'border-sky-400/50 bg-sky-500/15 text-sky-300'
                : 'border-white/10 bg-[#151c29] text-slate-400 hover:text-white'
            }`}
          >
            <MessageSquareText className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Callouts</span>
          </button>

          <button
            type="button"
            onClick={() => {
              soundEngine.playHover();
              setShowDebug((d) => !d);
            }}
            title="Toggle Debug Radii & Target Vectors"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
              showDebug
                ? 'border-amber-400/50 bg-amber-500/15 text-amber-300'
                : 'border-white/10 bg-[#151c29] text-slate-400 hover:text-white'
            }`}
          >
            {showDebug ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">Debug</span>
          </button>

          {!battleDone && (
            <>
              <div className="h-5 w-px bg-white/10 mx-0.5" />
              <button
                type="button"
                onClick={handleProceedResults}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-amber-400/35 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 transition-colors cursor-pointer"
              >
                <FastForward className="w-3.5 h-3.5" />
                Skip
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
