import {
  AlertTriangle,
  ArrowRight,
  Crosshair,
  RotateCcw,
  Shield,
  Sparkles,
  Swords,
  Timer,
  Trophy,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { soundEngine } from '../audio/soundEngine.ts';
import { CONFIG } from '../config.ts';
import { renderSimSnapshot } from '../render/canvasRenderer.ts';
import { getFactionUnitMeta } from '../render/unitAssets.ts';
import { getFactionHook } from '../sim/factions/hooks.ts';
import { getRankedStandings } from '../sim/match.ts';
import type { MatchState, SimSnapshot } from '../sim/types.ts';
import {
  analyzeSlotWarnings,
  getPlacementOrdinal,
} from '../ui/autopsyPanel.ts';
import {
  EffectIcon,
  FactionCrestIcon,
  TriggerIcon,
} from '../ui/icons.ts';
import { EFFECT_LABELS, TRIGGER_LABELS } from '../ui/sandbox.ts';
import { FactionUnitPortrait } from '../ui/unitPortraits.tsx';

interface AutopsyViewProps {
  match: MatchState;
  humanId: string;
  backdropSnapshot: SimSnapshot | null;
  onContinueNextRound: () => void;
  onPlayAgain: () => void;
}

function prettySlotPosition(slotId: string): string {
  return slotId
    .split('_')
    .map((part) => part.charAt(0) + part.slice(1).toLowerCase())
    .join(' ');
}

export function AutopsyView({
  match,
  humanId,
  backdropSnapshot,
  onContinueNextRound,
  onPlayAgain,
}: AutopsyViewProps) {
  const autopsy = match.lastAutopsy;
  const isMatchOver = match.phase === 'MATCH_OVER';
  const [inspectId, setInspectId] = useState<string>(humanId);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);

  const standings = useMemo(() => getRankedStandings(match.participants), [match.participants]);

  // Render paused final battle canvas softly behind the slide-up glass overlay
  useEffect(() => {
    if (!backdropSnapshot) return;
    const draw = () => {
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
      renderSimSnapshot(ctx, cssW, cssH, backdropSnapshot, { showDebug: false });
      ctx.restore();
    };
    draw();
    const host = hostRef.current;
    if (!host) return;
    const observer = new ResizeObserver(draw);
    observer.observe(host);
    return () => observer.disconnect();
  }, [backdropSnapshot]);

  if (!autopsy) return null;

  const inspectedWb =
    autopsy.warbands[inspectId] ?? autopsy.warbands[humanId] ?? Object.values(autopsy.warbands)[0];
  const humanRoundWb = autopsy.warbands[humanId] ?? inspectedWb;
  const durationSec = Math.max(0.1, autopsy.durationTicks / CONFIG.sim.tickRate);
  const warnings = analyzeSlotWarnings(inspectedWb, durationSec);
  const pointsTable =
    CONFIG.match.placementPoints[match.participants.length] ?? CONFIG.match.placementPoints[4];
  const humanRoundPlace = humanRoundWb?.placement ?? match.participants.length;
  const humanPtsEarned = pointsTable[humanRoundPlace - 1] ?? 0;

  // Normalization maxima for proportional horizontal performance bars
  const maxDamage = Math.max(1, ...inspectedWb.slots.map((s) => s.damageDealt));
  const maxMitigated = Math.max(1, ...inspectedWb.slots.map((s) => s.damageMitigated));
  const maxActivations = Math.max(1, ...inspectedWb.slots.map((s) => s.runeActivations));
  const maxStandingPts = Math.max(1, ...standings.map((s) => s.points));

  const nemesis = inspectedWb.nemesis;
  const nemesisParticipant = nemesis
    ? match.participants.find((p) => p.id === nemesis.warbandId) ?? null
    : null;
  const inspectedParticipant =
    match.participants.find((p) => p.id === inspectedWb.warbandId) ?? match.participants[0];
  const inspectedFaction = inspectedParticipant?.faction ?? 'NEUTRAL';

  return (
    <div ref={hostRef} className="relative flex-1 min-h-0 w-full overflow-hidden bg-[#0B0E14]">
      {/* Soft Paused Final Battle Backdrop */}
      {backdropSnapshot && (
        <canvas
          ref={canvasRef}
          className="absolute inset-0 w-full h-full opacity-35 blur-[2px] pointer-events-none"
        />
      )}
      <div className="absolute inset-0 bg-gradient-to-b from-[#0B0E14]/75 via-[#0B0E14]/82 to-[#0B0E14]/94 pointer-events-none" />

      {/* Centered Slide-Up Autopsy Glass Panel */}
      <div className="relative z-10 h-full w-full flex items-center justify-center p-3 lg:p-5">
        <div className="tactical-glass animate-slide-up w-full max-w-[1220px] max-h-full rounded-2xl border border-white/12 shadow-2xl flex flex-col overflow-hidden">
          {/* Header Banner: Placement Badge + Points + Primary CTA */}
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 border-b border-white/10 bg-[#101521]/85">
            <div className="flex items-center gap-4">
              <div
                className={`flex flex-col items-center justify-center px-3.5 py-1.5 rounded-xl border ${
                  humanRoundPlace === 1
                    ? 'border-amber-400/50 bg-amber-500/15 text-amber-300'
                    : 'border-white/12 bg-[#161e2e] text-slate-100'
                }`}
              >
                <span className="font-display text-lg font-extrabold leading-none">
                  {getPlacementOrdinal(humanRoundPlace)}
                </span>
                <span className="font-mono text-[10px] font-bold text-amber-400 mt-0.5">
                  +{humanPtsEarned} PTS
                </span>
              </div>

              <div>
                <div className="flex items-center gap-2">
                  {isMatchOver && <Trophy className="w-5 h-5 text-amber-400" />}
                  <h1 className="font-display text-lg lg:text-xl font-bold text-white leading-tight">
                    {isMatchOver
                      ? `Match Complete — ${standings[0]?.name} Champion`
                      : `Round ${autopsy.roundNumber} of ${match.totalRounds} Autopsy`}
                  </h1>
                </div>
                <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-slate-400 mt-0.5">
                  <span>{durationSec.toFixed(1)}s combat</span>
                  <span aria-hidden="true">·</span>
                  <span>{autopsy.graveyard.length} fallen units</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-300">
                    {inspectedWb.totalDamageDealt} dmg · {inspectedWb.totalDamageMitigated} mitigated ·{' '}
                    {inspectedWb.totalRuneActivations} rune fires
                  </span>
                </div>
              </div>
            </div>

            <div className="shrink-0">
              {isMatchOver ? (
                <button
                  type="button"
                  onClick={onPlayAgain}
                  className="cta-essence inline-flex items-center gap-2 px-5 py-2.5 text-xs font-extrabold uppercase tracking-wider rounded-xl cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-4 h-4" />
                  Play Again
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onContinueNextRound}
                  className="cta-essence inline-flex items-center gap-2 px-5 py-2.5 text-xs font-extrabold uppercase tracking-wider rounded-xl cursor-pointer whitespace-nowrap"
                >
                  Continue to Workshop
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {/* Main Content Body */}
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-4 p-4 overflow-hidden">
            {/* Left Column (4 cols): Standings Cards + Primary Nemesis Card */}
            <div className="lg:col-span-4 flex flex-col gap-3 min-h-0 overflow-y-auto pr-0.5">
              {/* Standings Card List (No HTML Table) */}
              <section className="tactical-panel rounded-xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-xs font-bold uppercase tracking-wider text-slate-300">
                    Match Standings
                  </h2>
                  <span className="text-[11px] text-slate-500">Click warband to inspect</span>
                </div>

                <div className="space-y-1.5">
                  {standings.map((p, idx) => {
                    const roundWb = autopsy.warbands[p.id];
                    const roundPlace = roundWb?.placement ?? match.participants.length;
                    const awardedPts = pointsTable[roundPlace - 1] ?? 0;
                    const isSelected = inspectedWb.warbandId === p.id;
                    const pct = Math.max(8, Math.round((p.points / maxStandingPts) * 100));

                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          soundEngine.playHover();
                          setInspectId(p.id);
                        }}
                        className={`w-full text-left rounded-lg px-3 py-2 border transition-all cursor-pointer ${
                          isSelected
                            ? 'border-amber-400/60 bg-[#1a2234]'
                            : 'border-white/8 bg-[#121722]/90 hover:border-white/20'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-mono text-xs font-bold text-slate-400 w-5">
                              #{idx + 1}
                            </span>
                            <FactionCrestIcon
                              faction={p.faction}
                              className="w-4 h-4 shrink-0"
                              style={{ color: p.color }}
                            />
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-white truncate flex items-center gap-1.5">
                                {p.name}
                                {p.id === humanId && (
                                  <span className="text-[9px] font-bold uppercase px-1 py-0.2 rounded bg-amber-500/20 text-amber-300">
                                    You
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-slate-400 truncate">
                                {getFactionHook(p.faction).displayName}
                              </div>
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <div className="font-mono text-sm font-bold tabular-nums text-amber-300 leading-none">
                              {p.points}
                            </div>
                            <div className="font-mono text-[10px] tabular-nums text-slate-400 mt-0.5">
                              {getPlacementOrdinal(roundPlace)} (+{awardedPts})
                            </div>
                          </div>
                        </div>

                        <div className="mt-1.5 h-1 w-full rounded-full bg-white/6 overflow-hidden">
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${pct}%`, backgroundColor: p.color }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Primary Nemesis Card */}
              <section className="tactical-panel rounded-xl p-3.5 border border-rose-500/25 bg-gradient-to-br from-[#19131c] to-[#131822] space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Crosshair className="w-3.5 h-3.5 text-rose-400" />
                    <h2 className="font-display text-xs font-bold uppercase tracking-wider text-rose-300">
                      Primary Nemesis
                    </h2>
                  </div>
                  {nemesis && (
                    <span className="font-mono text-xs font-bold tabular-nums text-rose-300">
                      {nemesis.damageDealtToYou} DMG
                    </span>
                  )}
                </div>

                {nemesis ? (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {nemesisParticipant && (
                          <FactionCrestIcon
                            faction={nemesisParticipant.faction}
                            className="w-4 h-4 shrink-0"
                            style={{ color: nemesisParticipant.color }}
                          />
                        )}
                        <span className="text-sm font-bold text-white truncate">
                          {nemesis.warbandName}
                        </span>
                      </div>
                      {nemesisParticipant && (
                        <span className="text-[10px] font-medium text-slate-400 shrink-0">
                          {getFactionHook(nemesisParticipant.faction).displayName}
                        </span>
                      )}
                    </div>

                    {nemesis.topSlotChassis && (
                      <div className="rounded-lg border border-white/10 bg-[#0d111a]/90 p-2.5 flex items-center gap-3">
                        <div className="w-10 h-10 rounded-lg bg-[#14111d] border border-rose-400/35 flex items-center justify-center shrink-0">
                          <FactionUnitPortrait
                            faction={nemesisParticipant?.faction ?? 'NEUTRAL'}
                            chassis={nemesis.topSlotChassis}
                            className="w-7.5 h-7.5"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-white">
                            Top Threat:{' '}
                            {
                              getFactionUnitMeta(
                                nemesisParticipant?.faction ?? 'NEUTRAL',
                                nemesis.topSlotChassis,
                              ).title
                            }
                          </div>
                          {nemesis.topSlotRune ? (
                            <div className="flex items-center gap-1.5 text-[11px] text-amber-300 mt-0.5">
                              <TriggerIcon
                                trigger={nemesis.topSlotRune.trigger}
                                className="w-3.5 h-3.5 shrink-0"
                              />
                              <EffectIcon
                                effect={nemesis.topSlotRune.effect}
                                className="w-3.5 h-3.5 shrink-0"
                              />
                              <span className="truncate">
                                {TRIGGER_LABELS[nemesis.topSlotRune.trigger]} →{' '}
                                {EFFECT_LABELS[nemesis.topSlotRune.effect]}
                                {nemesis.topSlotRune.tier === 2 ? ' II' : ''}
                              </span>
                            </div>
                          ) : (
                            <div className="text-[11px] text-slate-400 mt-0.5">
                              Pure chassis pressure (no rune)
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400">
                    No enemy dealt significant damage to {inspectedWb.warbandName} this round.
                  </p>
                )}

                {warnings.length > 0 && (
                  <div className="pt-2 border-t border-white/10 space-y-1.5">
                    {warnings.slice(0, 2).map((w) => (
                      <div
                        key={w.slotId}
                        className="flex items-start gap-2 rounded-lg border border-amber-400/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200 leading-snug"
                      >
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-400" />
                        <span>{w.message}</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            {/* Right Column (8 cols): Visual Squad Slot Performance Bars (No HTML Table) */}
            <section className="lg:col-span-8 tactical-panel rounded-xl p-4 flex flex-col min-h-0 overflow-hidden">
              <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/10">
                <div>
                  <h2 className="font-display text-sm font-bold text-white">
                    {inspectedWb.warbandName} — Squad Performance
                  </h2>
                  <p className="text-[11px] text-slate-400">
                    Proportional telemetry per deployed unit slot
                  </p>
                </div>

                {/* Metric Legend */}
                <div className="flex flex-wrap items-center gap-3 text-[10px] font-medium text-slate-400">
                  <span className="inline-flex items-center gap-1">
                    <Swords className="w-3 h-3 text-amber-400" /> Damage
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Shield className="w-3 h-3 text-sky-400" /> Mitigated
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Timer className="w-3 h-3 text-emerald-400" /> Alive
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-violet-400" /> Rune Fires
                  </span>
                </div>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto pt-3 space-y-2.5 pr-1">
                {inspectedWb.slots.map((slot) => {
                  const unusedRune = slot.runes.length > 0 && slot.runeActivations === 0;
                  const dmgPct = Math.round((slot.damageDealt / maxDamage) * 100);
                  const mitPct = Math.round((slot.damageMitigated / maxMitigated) * 100);
                  const alivePct = Math.min(100, Math.round((slot.survivalSeconds / durationSec) * 100));
                  const runePct = Math.round((slot.runeActivations / maxActivations) * 100);

                  return (
                    <div
                      key={slot.slotId}
                      className={`rounded-xl border px-3.5 py-2.5 transition-colors ${
                        unusedRune
                          ? 'border-amber-400/50 bg-amber-500/[0.06]'
                          : 'border-white/9 bg-[#131822]/90'
                      }`}
                    >
                      {/* Top Row: Identity + Equipped Runes + Warning Badge */}
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-9 h-9 rounded-lg bg-[#0d111a] border border-white/12 flex items-center justify-center shrink-0">
                            <FactionUnitPortrait
                              faction={inspectedFaction}
                              chassis={slot.chassis}
                              className="w-7 h-7"
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-display text-xs font-bold text-white">
                                {getFactionUnitMeta(inspectedFaction, slot.chassis).title}
                              </span>
                              {slot.isRisen && (
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-300 border border-violet-400/30">
                                  Risen
                                </span>
                              )}
                              {slot.bolsterLevel > 0 && (
                                <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-400/30">
                                  +{slot.bolsterLevel}
                                </span>
                              )}
                              <span className="text-[10px] font-mono uppercase text-slate-500">
                                {prettySlotPosition(slot.slotId)}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                              {slot.runes.length === 0 ? (
                                <span className="text-[11px] text-slate-500">No Rune Socketed</span>
                              ) : (
                                slot.runes.map((r, rIdx) => (
                                  <span
                                    key={`${slot.slotId}-r${rIdx}`}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-[10px] text-slate-200"
                                  >
                                    <TriggerIcon
                                      trigger={r.trigger}
                                      className="w-3 h-3 text-slate-400"
                                    />
                                    <EffectIcon
                                      effect={r.effect}
                                      className="w-3 h-3 text-amber-300"
                                    />
                                    <span>
                                      {EFFECT_LABELS[r.effect]}
                                      {r.tier === 2 ? ' II' : ''}
                                    </span>
                                  </span>
                                ))
                              )}
                            </div>
                          </div>
                        </div>

                        {unusedRune && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-amber-400/50 bg-amber-500/15 text-[10px] font-bold uppercase tracking-wide text-amber-300 shrink-0">
                            <AlertTriangle className="w-3 h-3" />
                            Unused Rune
                          </span>
                        )}
                      </div>

                      {/* 4 Proportional Metric Bars */}
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                        {/* Damage Dealt */}
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[10px]">
                            <span className="text-slate-400">Damage</span>
                            <span className="font-mono font-bold tabular-nums text-amber-300">
                              {slot.damageDealt}
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-white/8 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-amber-500 to-orange-400"
                              style={{ width: `${slot.damageDealt > 0 ? Math.max(6, dmgPct) : 0}%` }}
                            />
                          </div>
                        </div>

                        {/* Damage Mitigated */}
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[10px]">
                            <span className="text-slate-400">Mitigated</span>
                            <span className="font-mono font-bold tabular-nums text-sky-300">
                              {slot.damageMitigated}
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-white/8 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-sky-500 to-cyan-300"
                              style={{
                                width: `${slot.damageMitigated > 0 ? Math.max(6, mitPct) : 0}%`,
                              }}
                            />
                          </div>
                        </div>

                        {/* Time Alive */}
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[10px]">
                            <span className="text-slate-400">Time Alive</span>
                            <span className="font-mono font-bold tabular-nums text-emerald-300">
                              {slot.survivalSeconds.toFixed(1)}s
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-white/8 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-300"
                              style={{ width: `${Math.max(4, alivePct)}%` }}
                            />
                          </div>
                        </div>

                        {/* Rune Activations */}
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[10px]">
                            <span className="text-slate-400">Rune Fires</span>
                            <span
                              className={`font-mono font-bold tabular-nums ${
                                unusedRune ? 'text-amber-400' : 'text-violet-300'
                              }`}
                            >
                              {slot.runeActivations}
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-white/8 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                unusedRune
                                  ? 'bg-amber-500/40'
                                  : 'bg-gradient-to-r from-violet-500 to-fuchsia-400'
                              }`}
                              style={{
                                width: `${slot.runeActivations > 0 ? Math.max(8, runePct) : 0}%`,
                              }}
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
