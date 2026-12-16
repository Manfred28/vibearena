import { Play, Plus, Shuffle, Trash2 } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { soundEngine } from '../audio/soundEngine.ts';
import { CONFIG } from '../config.ts';
import { renderSimSnapshot } from '../render/canvasRenderer.ts';
import { ParticleSystem } from '../render/particles.ts';
import { getFactionUnitMeta } from '../render/unitAssets.ts';
import { WarbandSimulation } from '../sim/engine.ts';
import { getFactionHook } from '../sim/factions/hooks.ts';
import { ALL_CHASSIS, ALL_FACTIONS, type BotPersona, type FactionId } from '../sim/types.ts';
import { EffectIcon, EssenceOrbIcon, FactionCrestIcon } from '../ui/icons.ts';
import {
  addBotOpponent,
  BOT_PERSONA_INFO,
  removeBotOpponent,
  type SoloSetupFormState,
} from '../ui/matchSetup.ts';
import {
  createInitialWarbands,
  EFFECT_LABELS,
  FACTION_PALETTE,
} from '../ui/sandbox.ts';
import { FACTION_WARBAND_ART, FactionUnitPortrait } from '../ui/unitPortraits.tsx';
import { FACTION_THEME } from '../ui/workshop.ts';

interface MatchSetupViewProps {
  form: SoloSetupFormState;
  onChange: (next: SoloSetupFormState) => void;
  onStartMatch: () => void;
}

const PERSONA_OPTIONS: readonly BotPersona[] = ['SPECIALIST', 'TEMPO', 'REACTIVE', 'RANDOM'];

const PERSONA_SHORT: Record<BotPersona, string> = {
  SPECIALIST: 'Specialist',
  TEMPO: 'Tempo',
  REACTIVE: 'Reactive',
  RANDOM: 'Random',
};

function nextFaction(current: FactionId): FactionId {
  const idx = ALL_FACTIONS.indexOf(current);
  return ALL_FACTIONS[(idx + 1) % ALL_FACTIONS.length];
}

export function MatchSetupView({ form, onChange, onStartMatch }: MatchSetupViewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);

  // Ambient AI skirmish running softly on full-screen Canvas behind frosted-glass setup panel
  useEffect(() => {
    let rafId = 0;
    let ambientSeed = 101;
    const makeAmbientSim = (seed: number) => {
      const wbs = createInitialWarbands();
      wbs[0].faction = 'FLESH_WEAVERS';
      wbs[1].faction = 'CLOCKWORK_GUILD';
      wbs[2].faction = 'BARROW_COURT';
      return new WarbandSimulation(wbs, seed);
    };

    let sim = makeAmbientSim(ambientSeed);
    const particles = new ParticleSystem();
    let lastTime = performance.now();
    let accumulator = 0;
    let restartDelay = 0;
    const stepMs = 1000 / CONFIG.sim.tickRate;

    const draw = () => {
      const canvas = canvasRef.current;
      const host = hostRef.current;
      if (!canvas || !host) return;
      const rect = host.getBoundingClientRect();
      const cssW = Math.max(320, Math.floor(rect.width));
      const cssH = Math.max(240, Math.floor(rect.height));
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);

      if (canvas.width !== Math.floor(cssW * dpr) || canvas.height !== Math.floor(cssH * dpr)) {
        canvas.width = Math.floor(cssW * dpr);
        canvas.height = Math.floor(cssH * dpr);
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const snap = sim.getSnapshot();
      const colorMap = new Map(snap.warbands.map((w) => [w.id, w.color]));
      particles.ingestSnapshot(snap, colorMap);

      ctx.save();
      ctx.scale(dpr, dpr);
      renderSimSnapshot(ctx, cssW, cssH, snap, {
        showDebug: false,
        showCallouts: false,
        particles,
      });
      ctx.restore();
    };

    const frame = (now: number) => {
      const elapsed = Math.min(80, now - lastTime);
      lastTime = now;

      if (!sim.isFinished()) {
        accumulator += elapsed * 0.85;
        let steps = 0;
        while (accumulator >= stepMs && steps < 4) {
          sim.step();
          accumulator -= stepMs;
          steps += 1;
        }
      } else {
        restartDelay += elapsed;
        if (restartDelay > 2200) {
          restartDelay = 0;
          ambientSeed += 17;
          sim = makeAmbientSim(ambientSeed);
          particles.reset();
        }
      }

      particles.update(elapsed / 1000);
      draw();
      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const handleRandomSeed = () => {
    soundEngine.playHover();
    onChange({ ...form, matchSeed: Math.floor(Math.random() * 99999) + 1 });
  };

  return (
    <div ref={hostRef} className="relative flex-1 min-h-0 w-full overflow-hidden flex items-center justify-center p-4">
      {/* Live Ambient AI Skirmish Backdrop */}
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full block opacity-55 pointer-events-none" />
      <div className="absolute inset-0 bg-gradient-to-b from-[#0B0E14]/65 via-[#0B0E14]/45 to-[#0B0E14]/85 pointer-events-none" />

      {/* Centered Frosted-Glass Setup Panel */}
      <div className="relative z-10 w-full max-w-5xl max-h-full overflow-y-auto tactical-glass rounded-2xl p-5 lg:p-6 space-y-5">
        {/* Top Row: Title + Identity + Seed + Spectate */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/10">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-white">
              6-Round Tactical Warband Trial
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">
              Choose your faction crest, assemble your rivals, and draft runes across 6 deterministic rounds.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Banner Color + Name */}
            <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#0d111a]/80 border border-white/10">
              <div className="flex items-center gap-1">
                {FACTION_PALETTE.slice(0, 5).map((swatch) => (
                  <button
                    key={swatch.hex}
                    type="button"
                    title={swatch.name}
                    onClick={() => {
                      soundEngine.playHover();
                      onChange({ ...form, playerColor: swatch.hex });
                    }}
                    className={`w-4 h-4 rounded-full transition-transform cursor-pointer ${
                      form.playerColor === swatch.hex
                        ? 'ring-2 ring-white scale-110'
                        : 'opacity-65 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: swatch.hex }}
                  />
                ))}
              </div>
              <input
                type="text"
                value={form.playerName}
                onChange={(e) => onChange({ ...form, playerName: e.target.value })}
                disabled={form.spectateAllBots}
                placeholder="Your Warband"
                className="w-28 bg-transparent text-xs font-medium text-white focus:outline-none disabled:opacity-45"
              />
            </div>

            {/* Seed Input */}
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0d111a]/80 border border-white/10 text-xs">
              <span className="text-slate-400">Seed</span>
              <input
                type="number"
                value={form.matchSeed}
                onChange={(e) => {
                  const v = Number.parseInt(e.target.value, 10);
                  if (!Number.isNaN(v)) onChange({ ...form, matchSeed: Math.max(1, v) });
                }}
                className="w-16 bg-transparent font-mono text-white text-right focus:outline-none"
              />
              <button
                type="button"
                onClick={handleRandomSeed}
                title="Randomize Seed"
                className="text-slate-400 hover:text-amber-300 transition-colors cursor-pointer"
              >
                <Shuffle className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Spectate Toggle */}
            <button
              type="button"
              onClick={() => {
                soundEngine.playHover();
                onChange({ ...form, spectateAllBots: !form.spectateAllBots });
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                form.spectateAllBots
                  ? 'border-amber-400/70 bg-amber-500/15 text-amber-200'
                  : 'border-white/10 bg-[#0d111a]/80 text-slate-300 hover:text-white'
              }`}
            >
              {form.spectateAllBots ? 'Spectate Bots: ON' : 'Play Solo'}
            </button>
          </div>
        </div>

        {/* Section 1: 4 Faction Selection Cards */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xs font-semibold tracking-wider uppercase text-slate-400">
              Select Faction Crest
            </h2>
            {form.spectateAllBots && (
              <div className="flex items-center gap-1.5 text-xs">
                <span className="text-slate-400">Slot 1 AI:</span>
                {PERSONA_OPTIONS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => {
                      soundEngine.playHover();
                      onChange({ ...form, playerSpectatePersona: p });
                    }}
                    className={`px-2 py-0.5 rounded-md border text-[11px] cursor-pointer transition-colors ${
                      form.playerSpectatePersona === p
                        ? 'border-amber-400 bg-amber-500/20 text-amber-200 font-semibold'
                        : 'border-white/10 bg-[#0d111a]/70 text-slate-400 hover:text-white'
                    }`}
                  >
                    {PERSONA_SHORT[p]}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {ALL_FACTIONS.map((fid) => {
              const hook = getFactionHook(fid);
              const theme = FACTION_THEME[fid];
              const selected = form.playerFaction === fid;

              return (
                <button
                  key={fid}
                  type="button"
                  onMouseEnter={() => soundEngine.playHover()}
                  onClick={() => {
                    soundEngine.playSocket();
                    onChange({ ...form, playerFaction: fid });
                  }}
                  className={`tactical-card text-left rounded-xl overflow-hidden flex flex-col justify-between cursor-pointer ${
                    selected ? theme.selectedBorderClass : 'hover:border-white/20'
                  }`}
                >
                  {/* Painted Faction Warband Concept Art Banner */}
                  <div className="relative h-24 w-full overflow-hidden bg-[#0B0E14] shrink-0">
                    <img
                      src={FACTION_WARBAND_ART[fid]}
                      alt={`${hook.displayName} warband`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover object-center transition-transform duration-300 group-hover:scale-105"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#131822] via-[#131822]/35 to-transparent" />
                    <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`w-6 h-6 rounded-md flex items-center justify-center shrink-0 border backdrop-blur-xs ${theme.badgeClass}`}
                        >
                          <FactionCrestIcon faction={fid} className="w-3.5 h-3.5" />
                        </span>
                        <span className="font-display text-sm font-bold text-white truncate drop-shadow">
                          {hook.displayName}
                        </span>
                      </div>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#0B0E14]/80 border border-white/10 text-slate-300 shrink-0">
                        {hook.maxSlots} Slots
                      </span>
                    </div>
                  </div>

                  <div className="p-3 flex-1 flex flex-col justify-between gap-2.5">
                    <div className="space-y-2">
                      {/* 3 Unique Faction Unit Portrait Chips */}
                      <div className="grid grid-cols-3 gap-1">
                        {ALL_CHASSIS.map((ch) => {
                          const unitMeta = getFactionUnitMeta(fid, ch);
                          return (
                            <div
                              key={ch}
                              title={`${unitMeta.title} (${unitMeta.roleTag})`}
                              className="flex flex-col items-center gap-0.5 rounded-md bg-[#0b0e14]/80 border border-white/8 py-1 px-1"
                            >
                              <FactionUnitPortrait faction={fid} chassis={ch} className="w-5 h-5" />
                              <span className="text-[9px] text-slate-300 truncate max-w-full leading-none">
                                {unitMeta.title.split(' ')[0]}
                              </span>
                            </div>
                          );
                        })}
                      </div>

                      <p className="text-[11px] text-slate-300 leading-snug line-clamp-2">
                        <span className={`font-semibold ${theme.textClass}`}>{hook.passiveName}:</span>{' '}
                        {hook.passiveDescription}
                      </p>
                    </div>

                    <div className="pt-2 border-t border-white/10 space-y-1 text-[11px]">
                      <div className="flex items-center justify-between gap-1 text-slate-300">
                        <span className="truncate">
                          {hook.verbName ? hook.verbName : 'Standard Expansion'}
                        </span>
                        {hook.verbCost > 0 && (
                          <span className="inline-flex items-center gap-1 font-mono text-amber-400 font-semibold shrink-0">
                            <EssenceOrbIcon className="w-3 h-3" />
                            {hook.verbCost}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 text-slate-400">
                        {hook.exclusiveEffect ? (
                          <>
                            <EffectIcon
                              effect={hook.exclusiveEffect}
                              className={`w-3.5 h-3.5 shrink-0 ${theme.textClass}`}
                            />
                            <span className={`truncate font-medium ${theme.textClass}`}>
                              {EFFECT_LABELS[hook.exclusiveEffect]}
                            </span>
                          </>
                        ) : (
                          <span>Flexible Base Runes</span>
                        )}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Section 2: Horizontal Opponent Roster (1 to 3 Bots) */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xs font-semibold tracking-wider uppercase text-slate-400">
              Opponent Roster ({form.bots.length} of 3 AI Rivals)
            </h2>
            <span className="text-[11px] text-slate-400">
              Click a rival&apos;s faction badge to switch faction · Pick an AI persona
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {form.bots.map((bot, idx) => {
              const hook = getFactionHook(bot.faction);
              const theme = FACTION_THEME[bot.faction];
              return (
                <div
                  key={bot.id}
                  className="rounded-xl border border-white/10 bg-[#10151f]/90 p-3 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: bot.color }}
                      />
                      <input
                        type="text"
                        value={bot.name}
                        onChange={(e) => {
                          const nextBots = form.bots.map((b, i) =>
                            i === idx ? { ...b, name: e.target.value } : b,
                          );
                          onChange({ ...form, bots: nextBots });
                        }}
                        className="w-full min-w-0 bg-transparent text-xs font-semibold text-white focus:outline-none border-b border-transparent focus:border-amber-400/60"
                      />
                    </div>
                    {form.bots.length > 1 && (
                      <button
                        type="button"
                        title="Remove Opponent"
                        onClick={() => {
                          soundEngine.playHover();
                          onChange(removeBotOpponent(form, bot.id));
                        }}
                        className="text-slate-500 hover:text-rose-400 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Clickable Faction Badge */}
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playHover();
                      const nextBots = form.bots.map((b, i) =>
                        i === idx ? { ...b, faction: nextFaction(b.faction) } : b,
                      );
                      onChange({ ...form, bots: nextBots });
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer transition-colors hover:brightness-110 ${theme.badgeClass}`}
                  >
                    <span className="inline-flex items-center gap-1.5 font-medium truncate">
                      <FactionCrestIcon faction={bot.faction} className="w-3.5 h-3.5 shrink-0" />
                      {hook.displayName}
                    </span>
                    <span className="text-[10px] opacity-75 shrink-0">Switch ↻</span>
                  </button>

                  {/* Clickable Persona Pills */}
                  <div className="grid grid-cols-4 gap-1">
                    {PERSONA_OPTIONS.map((p) => (
                      <button
                        key={p}
                        type="button"
                        title={BOT_PERSONA_INFO[p].summary}
                        onClick={() => {
                          soundEngine.playHover();
                          const nextBots = form.bots.map((b, i) =>
                            i === idx ? { ...b, persona: p } : b,
                          );
                          onChange({ ...form, bots: nextBots });
                        }}
                        className={`py-1 text-[10px] font-medium rounded-md border transition-colors cursor-pointer truncate ${
                          bot.persona === p
                            ? 'border-amber-400/80 bg-amber-500/20 text-amber-200'
                            : 'border-white/10 bg-[#0b0e14]/70 text-slate-400 hover:text-white'
                        }`}
                      >
                        {PERSONA_SHORT[p]}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}

            {form.bots.length < 3 && (
              <button
                type="button"
                onClick={() => {
                  soundEngine.playSpend();
                  onChange(addBotOpponent(form));
                }}
                className="rounded-xl border border-dashed border-white/15 bg-[#0d111a]/50 hover:border-amber-400/50 hover:bg-[#131822]/70 p-4 flex flex-col items-center justify-center gap-1.5 text-slate-400 hover:text-amber-300 transition-colors cursor-pointer"
              >
                <Plus className="w-5 h-5" />
                <span className="text-xs font-semibold">Add AI Opponent</span>
              </button>
            )}
          </div>
        </section>

        {/* Bottom CTA Strip */}
        <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-white/10">
          <div className="flex items-center gap-3 text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5 text-amber-300 font-medium">
              <EssenceOrbIcon className="w-4 h-4" />
              3 Essence / Round (Bank up to 2)
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {form.bots.length + 1}-Way Arena ·{' '}
              {form.bots.length + 1 === 4
                ? '4 / 2 / 1 / 0 pts'
                : form.bots.length + 1 === 3
                  ? '4 / 2 / 0 pts'
                  : '3 / 1 pts'}
            </span>
          </div>

          <button
            type="button"
            onClick={onStartMatch}
            className="cta-essence inline-flex items-center gap-2 px-7 py-2.5 text-sm font-bold tracking-wide rounded-xl uppercase cursor-pointer whitespace-nowrap"
          >
            <Play className="w-4 h-4 fill-current" />
            Enter Arena
          </button>
        </div>
      </div>
    </div>
  );
}
