import { Shield, Sparkles, Swords, X, Zap } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { soundEngine } from '../audio/soundEngine.ts';
import { CONFIG } from '../config.ts';
import {
  drawUnitTokenPreview,
  getFactionUnitMeta,
  type UnitAssetKey,
} from '../render/unitAssets.ts';
import { getFactionHook } from '../sim/factions/hooks.ts';
import { ALL_FACTIONS, type ChassisId, type FactionId } from '../sim/types.ts';
import { EffectIcon, FactionCrestIcon } from '../ui/icons.ts';
import { EFFECT_LABELS } from '../ui/sandbox.ts';
import { FACTION_WARBAND_ART, FactionUnitPortrait } from '../ui/unitPortraits.tsx';
import { FACTION_THEME } from '../ui/workshop.ts';

interface UnitCodexModalProps {
  initialFaction?: FactionId;
  onClose: () => void;
}

const CODEX_FACTION_COLORS: Record<FactionId, string> = {
  FLESH_WEAVERS: '#65a30d',
  BARROW_COURT: '#9333ea',
  CLOCKWORK_GUILD: '#0284c7',
  NEUTRAL: '#d97706',
};

const UNIT_KEYS: readonly UnitAssetKey[] = ['VANGUARD', 'SKIRMISHER', 'ARCANIST', 'MINION'];

function LiveUnitTokenCanvas({
  faction,
  unitKey,
  color,
}: {
  faction: FactionId;
  unitKey: UnitAssetKey;
  color: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let rafId = 0;
    let tick = 0;

    const frame = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const dpr = Math.min(2, window.devicePixelRatio || 1);
          const cssSize = 76;
          if (canvas.width !== cssSize * dpr || canvas.height !== cssSize * dpr) {
            canvas.width = cssSize * dpr;
            canvas.height = cssSize * dpr;
          }
          ctx.save();
          ctx.scale(dpr, dpr);
          drawUnitTokenPreview(ctx, cssSize, faction, unitKey, color, tick);
          ctx.restore();
        }
      }
      tick += 1;
      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [faction, unitKey, color]);

  return <canvas ref={canvasRef} className="w-[76px] h-[76px] shrink-0 block" />;
}

function getUnitStatLine(unitKey: UnitAssetKey): {
  hp: number;
  dmg: number;
  speed: number;
  trait: string;
} {
  if (unitKey === 'MINION') {
    const m = CONFIG.minion;
    return {
      hp: m.hp,
      dmg: m.attackDamage,
      speed: m.speed,
      trait: 'Swarm summons (×2 per cast)',
    };
  }
  const c = CONFIG.chassis[unitKey];
  if (unitKey === 'VANGUARD') {
    return {
      hp: c.hp,
      dmg: c.attackDamage,
      speed: c.speed,
      trait: `120° Front Tower Shield (-${Math.round(c.frontProjectileReduction * 100)}% proj dmg)`,
    };
  }
  if (unitKey === 'SKIRMISHER') {
    return {
      hp: c.hp,
      dmg: c.attackDamage,
      speed: c.speed,
      trait: 'Deploys ×2 agile strikers · Swift Step burst on kill',
    };
  }
  return {
    hp: c.hp,
    dmg: c.attackDamage,
    speed: c.speed,
    trait: `Ranged arcane bolts (${c.attackRange}u) · Auto-kites melee`,
  };
}

export function UnitCodexModal({ initialFaction = 'FLESH_WEAVERS', onClose }: UnitCodexModalProps) {
  const [selectedFaction, setSelectedFaction] = useState<FactionId>(initialFaction);
  const hook = getFactionHook(selectedFaction);
  const theme = FACTION_THEME[selectedFaction];
  const color = CODEX_FACTION_COLORS[selectedFaction];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#06080d]/80 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="tactical-glass animate-slide-up w-full max-w-5xl max-h-[90vh] rounded-2xl border border-white/15 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="shrink-0 flex items-center justify-between gap-4 px-5 py-3.5 border-b border-white/10 bg-[#101521]/95">
          <div>
            <h2 className="font-display text-lg font-bold text-white">
              Faction Unit Compendium
            </h2>
            <p className="text-xs text-slate-400">
              Unique battlefield sprites, portraits, and warband doctrines across all 4 factions.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              soundEngine.playHover();
              onClose();
            }}
            className="p-2 rounded-lg border border-white/10 bg-[#161e2e] text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Faction Tabs */}
        <div className="shrink-0 grid grid-cols-2 sm:grid-cols-4 gap-2 px-5 py-3 border-b border-white/10 bg-[#0d111a]/80">
          {ALL_FACTIONS.map((fid) => {
            const fHook = getFactionHook(fid);
            const fTheme = FACTION_THEME[fid];
            const active = selectedFaction === fid;
            return (
              <button
                key={fid}
                type="button"
                onClick={() => {
                  soundEngine.playSocket();
                  setSelectedFaction(fid);
                }}
                className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-left transition-all cursor-pointer ${
                  active
                    ? fTheme.selectedBorderClass
                    : 'border-white/10 bg-[#131822] text-slate-400 hover:text-white'
                }`}
              >
                <span className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border ${fTheme.badgeClass}`}>
                  <FactionCrestIcon faction={fid} className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="font-display text-xs font-bold text-white truncate">
                    {fHook.displayName}
                  </div>
                  <div className="text-[10px] text-slate-400 truncate">
                    {fHook.maxSlots} Max Slots
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Body: Painted Faction Warband Banner + 4 Live Unit Asset Cards */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
          {/* Hero Showcase Strip */}
          <div className="relative rounded-xl overflow-hidden border border-white/12 bg-[#0B0E14] grid grid-cols-1 md:grid-cols-12">
            <div className="md:col-span-5 relative h-44 md:h-48 overflow-hidden">
              <img
                src={FACTION_WARBAND_ART[selectedFaction]}
                alt={`${hook.displayName} warband concept art`}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover object-center"
              />
              <div className="absolute inset-0 bg-gradient-to-r from-transparent via-transparent to-[#111622] hidden md:block" />
              <div className="absolute inset-0 bg-gradient-to-t from-[#111622] via-transparent to-transparent md:hidden" />
            </div>

            <div className="md:col-span-7 p-4 flex flex-col justify-between bg-[#111622]">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md border text-[11px] font-semibold ${theme.badgeClass}`}>
                    <FactionCrestIcon faction={selectedFaction} className="w-3.5 h-3.5" />
                    {hook.displayName}
                  </span>
                  {hook.exclusiveEffect && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-300">
                      <EffectIcon effect={hook.exclusiveEffect} className="w-3.5 h-3.5" />
                      {EFFECT_LABELS[hook.exclusiveEffect]}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  <span className={`font-semibold ${theme.textClass}`}>{hook.passiveName}:</span>{' '}
                  {hook.passiveDescription}
                </p>
              </div>

              <div className="pt-3 mt-2 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                <span>
                  Workshop Ability:{' '}
                  <strong className="text-white">
                    {hook.verbName ? `${hook.verbName} (${hook.verbCost} Essence)` : 'Standard Expansion'}
                  </strong>
                </span>
                <span className="font-mono text-[11px] text-slate-500">
                  4 Unique Arena Models
                </span>
              </div>
            </div>
          </div>

          {/* 4 Unique Unit Asset Cards (Live Animated Canvas Token + Custom SVG Portrait + Stats) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {UNIT_KEYS.map((unitKey) => {
              const meta = getFactionUnitMeta(selectedFaction, unitKey);
              const stats = getUnitStatLine(unitKey);

              return (
                <div
                  key={`${selectedFaction}-${unitKey}`}
                  className="tactical-card rounded-xl p-3.5 flex items-center gap-3.5"
                >
                  {/* Live Animated Top-Down Arena Sprite Preview */}
                  <div className="flex flex-col items-center gap-1 shrink-0">
                    <LiveUnitTokenCanvas
                      faction={selectedFaction}
                      unitKey={unitKey}
                      color={color}
                    />
                    <span className="text-[9px] font-mono uppercase tracking-wider text-slate-500">
                      Arena Token
                    </span>
                  </div>

                  {/* Unit Identity + Portrait Badge + Stats */}
                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-display text-sm font-bold text-white truncate">
                          {meta.title}
                        </div>
                        <div className="text-[11px] font-medium" style={{ color: meta.accentHex }}>
                          {meta.roleTag}
                        </div>
                      </div>
                      {unitKey !== 'MINION' && (
                        <div className="w-9 h-9 rounded-lg bg-[#0d111a] border border-white/12 flex items-center justify-center shrink-0">
                          <FactionUnitPortrait
                            faction={selectedFaction}
                            chassis={unitKey as ChassisId}
                            className="w-7 h-7"
                          />
                        </div>
                      )}
                    </div>

                    <p className="text-[11px] text-slate-300 leading-snug">
                      {meta.visualBrief}
                    </p>

                    <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono tabular-nums text-slate-300">
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/6">
                        <Shield className="w-3 h-3 text-emerald-400" /> {stats.hp} HP
                      </span>
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/6">
                        <Swords className="w-3 h-3 text-amber-400" /> {stats.dmg} DMG
                      </span>
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/6">
                        <Zap className="w-3 h-3 text-sky-400" /> {stats.speed} SPD
                      </span>
                    </div>

                    <div className="text-[10px] text-slate-400 flex items-center gap-1">
                      <Sparkles className="w-3 h-3 text-amber-400/80 shrink-0" />
                      <span className="truncate">{stats.trait}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
