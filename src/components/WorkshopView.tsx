import {
  ArrowRight,
  ArrowRightLeft,
  ArrowUpCircle,
  ChevronDown,
  ChevronUp,
  Play,
  Plus,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { soundEngine } from '../audio/soundEngine.ts';
import { CONFIG } from '../config.ts';
import { getFactionUnitMeta } from '../render/unitAssets.ts';
import { getFactionHook } from '../sim/factions/hooks.ts';
import {
  bolsterSlot,
  draftNewRune,
  empowerRune,
  getParticipantDraftCards,
  getRankedStandings,
  harvestGraveyard,
  openNewSlot,
  repositionSlot,
  rewireTrigger,
  setSlotDirective,
  slotKey,
  spliceSlot,
  swapRune,
} from '../sim/match.ts';
import {
  ALL_CHASSIS,
  ALL_DIRECTIVES,
  ALL_TRIGGERS,
  type FormationCol,
  type FormationRow,
  type MatchState,
  type SquadSlot,
  type TargetDirective,
  type TriggerId,
} from '../sim/types.ts';
import {
  DirectiveIcon,
  EffectIcon,
  EssenceOrbIcon,
  FactionCrestIcon,
  TriggerIcon,
} from '../ui/icons.ts';
import { DIRECTIVE_LABELS, EFFECT_LABELS } from '../ui/sandbox.ts';
import { FactionUnitPortrait } from '../ui/unitPortraits.tsx';
import {
  EFFECT_SHORT_RULES,
  FACTION_THEME,
  getWorkshopCapabilities,
  TIER2_TWIST_DESCRIPTIONS,
  TRIGGER_CADENCE_BADGE,
} from '../ui/workshop.ts';

interface WorkshopViewProps {
  match: MatchState;
  humanId: string;
  onUpdateMatch: (next: MatchState) => void;
  onLaunchBattle: () => void;
}

// Left-to-right column order so FRONT faces "Enemy Front ->" cleanly on wide 16:9 screens
const DEPTH_COLS: readonly FormationRow[] = ['BACK', 'MID', 'FRONT'];
const LANE_ROWS: readonly FormationCol[] = ['LEFT', 'CENTER', 'RIGHT'];

const DEPTH_LABELS: Record<FormationRow, string> = {
  BACK: 'BACK',
  MID: 'MID',
  FRONT: 'FRONT',
};

const LANE_LABELS: Record<FormationCol, string> = {
  LEFT: 'LEFT',
  CENTER: 'CENTER',
  RIGHT: 'RIGHT',
};

function parseSlotId(slotId: string): { row: FormationRow; col: FormationCol } {
  const [row, col] = slotId.split('_') as [FormationRow, FormationCol];
  return { row, col };
}

function nextDirective(current: TargetDirective): TargetDirective {
  const idx = ALL_DIRECTIVES.indexOf(current);
  return ALL_DIRECTIVES[(idx + 1) % ALL_DIRECTIVES.length];
}

export function WorkshopView({
  match,
  humanId,
  onUpdateMatch,
  onLaunchBattle,
}: WorkshopViewProps) {
  const human = useMemo(
    () => match.participants.find((p) => p.id === humanId) ?? match.participants[0],
    [match.participants, humanId],
  );
  const hook = getFactionHook(human.faction);
  const factionTheme = FACTION_THEME[human.faction];
  const draftCards = useMemo(
    () => getParticipantDraftCards(match, human.id),
    [match, human.id],
  );
  const standings = useMemo(() => getRankedStandings(match.participants), [match.participants]);

  const [selectedCellId, setSelectedCellId] = useState<string>(
    human.blueprint.slots[0]?.slotId ?? 'MID_CENTER',
  );
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [activeSocketIdx, setActiveSocketIdx] = useState<0 | 1>(0);
  const [movingFromSlotId, setMovingFromSlotId] = useState<string | null>(null);
  const [dragPayload, setDragPayload] = useState<
    { kind: 'SLOT'; slotId: string } | { kind: 'CARD'; cardId: string } | null
  >(null);
  const [dragOverCellId, setDragOverCellId] = useState<string | null>(null);
  const [showRewire, setShowRewire] = useState(false);
  const [graveyardOpen, setGraveyardOpen] = useState(
    human.faction === 'BARROW_COURT' && match.publicGraveyard.length > 0,
  );

  const selectedSlot: SquadSlot | null =
    human.blueprint.slots.find((s) => s.slotId === selectedCellId) ?? null;
  const selectedCoords = parseSlotId(selectedCellId);
  const effectiveSocketIdx: 0 | 1 = selectedSlot?.spliced && activeSocketIdx === 1 ? 1 : 0;

  const activeCard = draftCards.find((c) => c.cardId === selectedCardId) ?? null;
  const caps = getWorkshopCapabilities(human, selectedSlot, match.publicGraveyard.length);
  const costs = CONFIG.match.costs;

  const applyCardToSlot = (slot: SquadSlot, cardId: string, socketIndex: 0 | 1 = 0) => {
    const targetRune = socketIndex === 0 ? slot.rune : slot.secondaryRune ?? null;
    if (!targetRune) {
      if (human.essence < costs.draftNewRune) return;
      soundEngine.playSocket();
      onUpdateMatch(draftNewRune(match, human.id, slot.slotId, cardId));
      setSelectedCardId(null);
    } else {
      if (human.essence < costs.swapRune) return;
      soundEngine.playSocket();
      onUpdateMatch(swapRune(match, human.id, slot.slotId, cardId, socketIndex));
      setSelectedCardId(null);
    }
  };

  const handleTileClick = (row: FormationRow, col: FormationCol) => {
    const id = slotKey(row, col);
    const existing = human.blueprint.slots.find((s) => s.slotId === id) ?? null;

    // 1. Click-to-move resolution
    if (movingFromSlotId) {
      if (movingFromSlotId !== id) {
        soundEngine.playHover();
        onUpdateMatch(repositionSlot(match, human.id, movingFromSlotId, row, col));
        setSelectedCellId(id);
      }
      setMovingFromSlotId(null);
      return;
    }

    // 2. If a draft card is armed in hand and user clicks an occupied slot, socket/swap directly!
    if (selectedCardId && existing) {
      const targetSocket: 0 | 1 =
        existing.slotId === selectedCellId && existing.spliced && activeSocketIdx === 1 ? 1 : 0;
      applyCardToSlot(existing, selectedCardId, targetSocket);
      setSelectedCellId(id);
      return;
    }

    soundEngine.playHover();
    setSelectedCellId(id);
    setActiveSocketIdx(0);
    setShowRewire(false);
  };

  const handleTileDrop = (row: FormationRow, col: FormationCol) => {
    const id = slotKey(row, col);
    const existing = human.blueprint.slots.find((s) => s.slotId === id) ?? null;

    if (dragPayload?.kind === 'SLOT' && dragPayload.slotId !== id) {
      soundEngine.playHover();
      onUpdateMatch(repositionSlot(match, human.id, dragPayload.slotId, row, col));
      setSelectedCellId(id);
    } else if (dragPayload?.kind === 'CARD' && existing) {
      const targetSocket: 0 | 1 =
        existing.spliced && existing.rune && !existing.secondaryRune
          ? 1
          : existing.slotId === selectedCellId && existing.spliced && activeSocketIdx === 1
            ? 1
            : 0;
      applyCardToSlot(existing, dragPayload.cardId, targetSocket);
      setSelectedCellId(id);
    }

    setDragPayload(null);
    setDragOverCellId(null);
  };

  const activeSocketRune =
    effectiveSocketIdx === 0 ? selectedSlot?.rune ?? null : selectedSlot?.secondaryRune ?? null;

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[#0B0E14]">
      {/* TOP WORKSHOP HUD BAR */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-5 py-2.5 border-b border-white/10 bg-[#101520]">
        {/* Left: Round Pips + Compact Standings Pills */}
        <div className="flex items-center gap-4 min-w-0">
          <div className="flex items-center gap-2 shrink-0">
            <span className="font-display text-sm font-bold text-white whitespace-nowrap">
              Round {match.round}/{match.totalRounds}
            </span>
            <div className="flex items-center gap-1" aria-label={`Round ${match.round} of ${match.totalRounds}`}>
              {Array.from({ length: match.totalRounds }).map((_, idx) => {
                const r = idx + 1;
                const active = r === match.round;
                const done = r < match.round;
                return (
                  <span
                    key={r}
                    className={`h-2 rounded-full transition-all ${
                      active
                        ? 'w-5 bg-amber-400 shadow-[0_0_8px_rgba(245,158,11,0.7)]'
                        : done
                          ? 'w-2 bg-amber-500/55'
                          : 'w-2 bg-white/15'
                    }`}
                  />
                );
              })}
            </div>
          </div>

          <div className="hidden xl:flex items-center gap-2">
            {standings.map((p, idx) => (
              <div
                key={p.id}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] whitespace-nowrap ${
                  p.id === human.id
                    ? 'border-amber-400/50 bg-amber-500/10 text-white font-semibold'
                    : 'border-white/10 bg-[#131822] text-slate-300'
                }`}
              >
                <span className="font-mono text-slate-400">#{idx + 1}</span>
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: p.color }} />
                <FactionCrestIcon faction={p.faction} className="w-3.5 h-3.5 opacity-80" />
                <span className="max-w-[92px] truncate">{p.name}</span>
                <span className="font-mono text-amber-300 font-semibold">{p.points}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Center/Right: Essence Wallet Orbs + Primary Fight CTA */}
        <div className="flex items-center gap-4 shrink-0">
          <div className="flex items-center gap-2.5 px-3 py-1.5 rounded-xl bg-[#0b0e14] border border-amber-500/25">
            <div className="flex items-center gap-1.5">
              {[0, 1, 2, 3, 4].map((idx) => (
                <span key={idx} className="essence-orb" data-filled={idx < human.essence} />
              ))}
            </div>
            <div className="leading-tight">
              <div className="font-mono text-xs font-bold text-amber-300">
                {human.essence} / 5 <span className="font-sans font-normal text-amber-200/75">Essence</span>
              </div>
              <div className="text-[10px] text-slate-400">+3 next round (bank max 2)</div>
            </div>
          </div>

          <button
            type="button"
            onClick={onLaunchBattle}
            className="cta-essence inline-flex items-center gap-2 px-5 py-2 text-xs font-bold tracking-wider uppercase rounded-xl whitespace-nowrap cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            Fight Round {match.round}
          </button>
        </div>
      </div>

      {/* CENTER STAGE: 3x3 Formation Grid + Contextual Action Sidebar (flex-1 min-h-0) */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-4 px-5 py-3 overflow-hidden">
        {/* LEFT/CENTER (7 cols): 3x3 Tactical Formation Board */}
        <section className="lg:col-span-7 flex flex-col justify-center min-h-0 gap-2">
          {/* Board Header + Enemy Front Directional Arrow */}
          <div className="flex items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2">
              <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] font-semibold ${factionTheme.badgeClass}`}>
                <FactionCrestIcon faction={human.faction} className="w-3.5 h-3.5" />
                {hook.displayName}
              </span>
              <span className="text-xs text-slate-400">
                {human.blueprint.slots.length}/{hook.maxSlots} Units ·{' '}
                {selectedCardId
                  ? 'Click any unit tile to socket selected rune'
                  : movingFromSlotId
                    ? 'Click any tile to move or swap unit (Free)'
                    : 'Drag units to reposition · Drag runes onto units'}
              </span>
            </div>

            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300 shrink-0">
              <span>Enemy Front</span>
              <ArrowRight className="w-4 h-4" />
            </div>
          </div>

          {/* Column Depth Labels: BACK | MID | FRONT */}
          <div className="grid grid-cols-[44px_1fr_1fr_1fr] gap-2.5 px-1 text-[10px] font-mono tracking-widest text-slate-500">
            <span />
            {DEPTH_COLS.map((depth) => (
              <div key={depth} className="text-center">
                {DEPTH_LABELS[depth]}
              </div>
            ))}
          </div>

          {/* 3x3 Grid Tiles */}
          <div className="space-y-2">
            {LANE_ROWS.map((lane) => (
              <div key={lane} className="grid grid-cols-[44px_1fr_1fr_1fr] items-stretch gap-2.5">
                <div className="flex items-center justify-end pr-1 text-[10px] font-mono tracking-wider text-slate-500">
                  {LANE_LABELS[lane]}
                </div>

                {DEPTH_COLS.map((depth) => {
                  const id = slotKey(depth, lane);
                  const slot = human.blueprint.slots.find((s) => s.slotId === id) ?? null;
                  const isSelected = selectedCellId === id;
                  const isMoveOrigin = movingFromSlotId === id;
                  const isDragOver = dragOverCellId === id;
                  const isArmedCardTarget = Boolean(selectedCardId && slot);

                  return (
                    <div
                      key={id}
                      role="button"
                      tabIndex={0}
                      draggable={Boolean(slot)}
                      onDragStart={() => {
                        if (slot) setDragPayload({ kind: 'SLOT', slotId: id });
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (dragOverCellId !== id) setDragOverCellId(id);
                      }}
                      onDragLeave={() => {
                        if (dragOverCellId === id) setDragOverCellId(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        handleTileDrop(depth, lane);
                      }}
                      onDragEnd={() => {
                        setDragPayload(null);
                        setDragOverCellId(null);
                      }}
                      onClick={() => handleTileClick(depth, lane)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleTileClick(depth, lane);
                        }
                      }}
                      className={`relative rounded-xl border p-2.5 min-h-[92px] flex flex-col justify-between transition-all cursor-pointer select-none ${
                        isDragOver
                          ? 'border-amber-400 bg-amber-500/15 shadow-[0_0_18px_rgba(245,158,11,0.28)]'
                          : isMoveOrigin
                            ? 'border-amber-400 bg-amber-500/12'
                            : slot
                              ? isSelected
                                ? 'border-amber-400 bg-[#1a2233] shadow-[0_0_16px_rgba(245,158,11,0.18)]'
                                : isArmedCardTarget
                                  ? 'border-amber-400/55 bg-[#151d2b] hover:border-amber-400'
                                  : 'border-white/12 bg-[#131822] hover:border-white/25 hover:bg-[#192030]'
                              : isSelected
                                ? 'border-amber-400/75 bg-[#131a26]'
                                : 'border-dashed border-white/10 bg-[#0e121b] hover:border-white/25'
                      }`}
                    >
                      {slot ? (
                        <>
                          {/* Top: Unique Faction Unit Portrait + Name + Count/Bolster */}
                          <div className="flex items-center justify-between gap-1.5">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className="w-7 h-7 rounded-md flex items-center justify-center shrink-0 border border-white/15 bg-[#0b0e14]/85"
                                style={{ boxShadow: `inset 0 0 0 1px ${human.color}40` }}
                              >
                                <FactionUnitPortrait
                                  faction={human.faction}
                                  chassis={slot.chassis}
                                  className="w-5.5 h-5.5"
                                />
                              </span>
                              <span className="font-display text-xs font-bold text-white truncate">
                                {getFactionUnitMeta(human.faction, slot.chassis).title}
                              </span>
                            </div>

                            <div className="flex items-center gap-1 shrink-0 font-mono text-[10px]">
                              {slot.chassis === 'SKIRMISHER' && (
                                <span className="px-1.5 py-0.5 rounded bg-white/10 text-slate-200">
                                  ×{2 + (slot.bolsterLevel ?? 0)}
                                </span>
                              )}
                              {(slot.bolsterLevel ?? 0) > 0 && slot.chassis !== 'SKIRMISHER' && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-semibold">
                                  +{slot.bolsterLevel}
                                </span>
                              )}
                              {slot.isRisen && (
                                <span className="px-1.5 py-0.5 rounded bg-violet-500/25 text-violet-200">
                                  Risen
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Middle: Socketed Rune Chip(s) with Tier I / II Roman Numeral */}
                          <div className="space-y-1 my-1">
                            <div className="flex items-center justify-between gap-1 px-1.5 py-0.5 rounded-md bg-[#0b0e14]/75 border border-white/8 text-[10px]">
                              {slot.rune ? (
                                <>
                                  <span className="inline-flex items-center gap-1 min-w-0 text-slate-200">
                                    <EffectIcon
                                      effect={slot.rune.effect}
                                      className="w-3 h-3 shrink-0 text-amber-300"
                                    />
                                    <span className="truncate">{EFFECT_LABELS[slot.rune.effect]}</span>
                                  </span>
                                  <span
                                    className={`font-mono font-bold px-1 rounded shrink-0 ${
                                      slot.rune.tier === 2
                                        ? 'bg-amber-400 text-slate-950'
                                        : 'bg-white/10 text-slate-300'
                                    }`}
                                  >
                                    {slot.rune.tier === 2 ? 'II' : 'I'}
                                  </span>
                                </>
                              ) : (
                                <span className="text-slate-500">Empty Rune Socket</span>
                              )}
                            </div>

                            {slot.spliced && (
                              <div className="flex items-center justify-between gap-1 px-1.5 py-0.5 rounded-md bg-rose-500/10 border border-rose-400/25 text-[10px]">
                                {slot.secondaryRune ? (
                                  <>
                                    <span className="inline-flex items-center gap-1 min-w-0 text-rose-200">
                                      <EffectIcon
                                        effect={slot.secondaryRune.effect}
                                        className="w-3 h-3 shrink-0 text-rose-300"
                                      />
                                      <span className="truncate">
                                        {EFFECT_LABELS[slot.secondaryRune.effect]}
                                      </span>
                                    </span>
                                    <span
                                      className={`font-mono font-bold px-1 rounded shrink-0 ${
                                        slot.secondaryRune.tier === 2
                                          ? 'bg-amber-400 text-slate-950'
                                          : 'bg-rose-400/20 text-rose-200'
                                      }`}
                                    >
                                      {slot.secondaryRune.tier === 2 ? 'II' : 'I'}
                                    </span>
                                  </>
                                ) : (
                                  <span className="text-rose-300/80">+ Open Splice Socket</span>
                                )}
                              </div>
                            )}
                          </div>

                          {/* Bottom: Clickable Target Directive Pill */}
                          <button
                            type="button"
                            title="Click to cycle Target Directive (Free)"
                            onClick={(e) => {
                              e.stopPropagation();
                              soundEngine.playHover();
                              onUpdateMatch(
                                setSlotDirective(
                                  match,
                                  human.id,
                                  slot.slotId,
                                  nextDirective(slot.directive),
                                ),
                              );
                            }}
                            className="inline-flex items-center gap-1 self-start px-2 py-0.5 rounded-full bg-white/6 hover:bg-white/14 border border-white/10 text-[10px] font-medium text-slate-300 hover:text-white transition-colors cursor-pointer"
                          >
                            <DirectiveIcon directive={slot.directive} className="w-3 h-3 text-slate-400" />
                            <span>{DIRECTIVE_LABELS[slot.directive]}</span>
                          </button>
                        </>
                      ) : (
                        <div className="flex-1 flex flex-col items-center justify-center gap-1 text-slate-500">
                          <Plus className="w-4 h-4 opacity-60" />
                          <span className="text-[10px] font-medium">
                            {movingFromSlotId
                              ? 'Move Here'
                              : hook.canOpenNewSlot && caps.canOpenNewSlot
                                ? 'Open Slot (2)'
                                : 'Empty'}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </section>

        {/* RIGHT (5 cols): Contextual Slot Upgrade & Faction Action Panel */}
        <aside className="lg:col-span-5 flex flex-col min-h-0 overflow-y-auto tactical-panel rounded-2xl p-4 space-y-3.5">
          {selectedSlot ? (
            <>
              {/* Selected Slot Header */}
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/10">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border border-white/15 bg-[#0b0e14]"
                    style={{ boxShadow: `inset 0 0 0 1px ${human.color}50` }}
                  >
                    <FactionUnitPortrait
                      faction={human.faction}
                      chassis={selectedSlot.chassis}
                      className="w-8 h-8"
                    />
                  </span>
                  <div className="min-w-0">
                    <h2 className="font-display text-sm font-bold text-white truncate">
                      {getFactionUnitMeta(human.faction, selectedSlot.chassis).title}
                      {(selectedSlot.bolsterLevel ?? 0) > 0 && (
                        <span className="ml-1.5 font-mono text-amber-300">
                          +{selectedSlot.bolsterLevel}
                        </span>
                      )}
                    </h2>
                    <div className="text-[11px] text-slate-400">
                      {getFactionUnitMeta(human.faction, selectedSlot.chassis).roleTag} ·{' '}
                      {DEPTH_LABELS[selectedSlot.row]} {LANE_LABELS[selectedSlot.col]}
                      {selectedSlot.isRisen ? ' · Risen Copy (75% HP)' : ''}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playHover();
                    setMovingFromSlotId((prev) =>
                      prev === selectedSlot.slotId ? null : selectedSlot.slotId,
                    );
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                    movingFromSlotId === selectedSlot.slotId
                      ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                      : 'border-white/10 bg-[#1c2333] text-slate-200 hover:border-white/25'
                  }`}
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  {movingFromSlotId === selectedSlot.slotId ? 'Cancel' : 'Move'}
                </button>
              </div>

              {/* Target Directive Pills (Free) */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400 font-medium">Target Directive</span>
                  <span className="text-slate-500">Free</span>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {ALL_DIRECTIVES.map((dir) => (
                    <button
                      key={dir}
                      type="button"
                      onClick={() => {
                        soundEngine.playHover();
                        onUpdateMatch(setSlotDirective(match, human.id, selectedSlot.slotId, dir));
                      }}
                      className={`flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-lg border text-[10px] font-medium transition-colors cursor-pointer ${
                        selectedSlot.directive === dir
                          ? 'border-amber-400/80 bg-amber-500/15 text-amber-200'
                          : 'border-white/10 bg-[#0d111a] text-slate-400 hover:text-white'
                      }`}
                    >
                      <DirectiveIcon directive={dir} className="w-3.5 h-3.5" />
                      <span className="truncate max-w-full">{DIRECTIVE_LABELS[dir]}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Equipped Rune Socket Inspector + Empower Tier II */}
              <div className="p-3 rounded-xl bg-[#0d111a] border border-white/10 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-300">
                    {selectedSlot.spliced ? 'Dual-Socket Runes' : 'Rune Socket'}
                  </span>
                  {selectedSlot.spliced && (
                    <div className="inline-flex items-center p-0.5 rounded-md bg-[#131822] border border-white/10 text-[10px]">
                      <button
                        type="button"
                        onClick={() => setActiveSocketIdx(0)}
                        className={`px-2 py-0.5 rounded cursor-pointer ${
                          effectiveSocketIdx === 0
                            ? 'bg-amber-500/20 text-amber-200 font-semibold'
                            : 'text-slate-400'
                        }`}
                      >
                        Socket I
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveSocketIdx(1)}
                        className={`px-2 py-0.5 rounded cursor-pointer ${
                          effectiveSocketIdx === 1
                            ? 'bg-rose-500/25 text-rose-200 font-semibold'
                            : 'text-slate-400'
                        }`}
                      >
                        Socket II
                      </button>
                    </div>
                  )}
                </div>

                {activeSocketRune ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <TriggerIcon
                          trigger={activeSocketRune.trigger}
                          className="w-4 h-4 text-slate-300 shrink-0"
                        />
                        <EffectIcon
                          effect={activeSocketRune.effect}
                          className="w-4 h-4 text-amber-300 shrink-0"
                        />
                        <span className="text-xs font-semibold text-white truncate">
                          {TRIGGER_CADENCE_BADGE[activeSocketRune.trigger].shortWhen} →{' '}
                          {EFFECT_LABELS[activeSocketRune.effect]}
                        </span>
                      </div>
                      <span
                        className={`font-mono text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0 ${
                          activeSocketRune.tier === 2
                            ? 'bg-amber-400 text-slate-950'
                            : 'bg-white/10 text-slate-300'
                        }`}
                      >
                        Tier {activeSocketRune.tier === 2 ? 'II' : 'I'}
                      </span>
                    </div>

                    <p className="text-[11px] text-slate-400 leading-snug">
                      <span className="text-amber-300 font-medium">
                        {TIER2_TWIST_DESCRIPTIONS[activeSocketRune.effect].title}:
                      </span>{' '}
                      {TIER2_TWIST_DESCRIPTIONS[activeSocketRune.effect].detail}
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">
                    Drag a rune card from your bottom hand onto this tile—or click a card below to equip it.
                  </p>
                )}

                {/* Slot Upgrade Action Buttons */}
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    disabled={
                      !activeSocketRune ||
                      activeSocketRune.tier === 2 ||
                      human.essence < costs.empowerTier2
                    }
                    onClick={() => {
                      soundEngine.playUpgrade();
                      onUpdateMatch(
                        empowerRune(match, human.id, selectedSlot.slotId, effectiveSocketIdx),
                      );
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-[11px] font-bold rounded-lg bg-amber-500/90 text-slate-950 hover:bg-amber-400 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Empower II ({costs.empowerTier2})
                  </button>

                  <button
                    type="button"
                    disabled={!caps.canBolsterSelected}
                    title="Grant +1 Skirmisher or +30% HP & Mass"
                    onClick={() => {
                      soundEngine.playSpend();
                      onUpdateMatch(bolsterSlot(match, human.id, selectedSlot.slotId));
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-[11px] font-semibold rounded-lg border border-white/12 bg-[#171f2e] text-slate-100 hover:border-amber-400/60 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <ArrowUpCircle className="w-3.5 h-3.5 text-amber-400" />
                    Bolster ({costs.expandWarband})
                  </button>
                </div>
              </div>

              {/* FACTION VERB PANEL */}
              {human.faction === 'FLESH_WEAVERS' && (
                <div className="p-3 rounded-xl border border-rose-500/30 bg-rose-500/8 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-display font-bold text-rose-200">
                      Splice 2nd Socket ({costs.fleshSplice} Essence)
                    </span>
                    <span className="font-mono text-[11px] text-rose-300">
                      {caps.splicedCount}/{caps.maxSpliced} used
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={!caps.canSpliceSelected || !(activeCard ?? draftCards[0])}
                    onClick={() => {
                      const card = activeCard ?? draftCards[0];
                      if (!card) return;
                      soundEngine.playUpgrade();
                      onUpdateMatch(spliceSlot(match, human.id, selectedSlot.slotId, card.cardId));
                      setSelectedCardId(null);
                    }}
                    className="w-full py-1.5 px-3 rounded-lg bg-rose-500 hover:bg-rose-400 text-white text-xs font-bold disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer truncate"
                  >
                    Splice with {EFFECT_LABELS[(activeCard ?? draftCards[0]).rune.effect]} (
                    {costs.fleshSplice})
                  </button>
                </div>
              )}

              {human.faction === 'CLOCKWORK_GUILD' && (
                <div className="p-3 rounded-xl border border-sky-500/30 bg-sky-500/8 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-display text-xs font-bold text-sky-200 inline-flex items-center gap-1.5">
                      <Wrench className="w-3.5 h-3.5" />
                      Rewire Trigger ({costs.clockworkRewire} Essence)
                    </span>
                    <button
                      type="button"
                      disabled={!activeSocketRune || human.essence < costs.clockworkRewire}
                      onClick={() => setShowRewire((v) => !v)}
                      className="text-[11px] font-semibold text-sky-300 hover:text-white disabled:opacity-35 cursor-pointer"
                    >
                      {showRewire ? 'Close' : 'Pick Trigger'}
                    </button>
                  </div>
                  {showRewire && activeSocketRune && (
                    <div className="grid grid-cols-3 gap-1.5">
                      {ALL_TRIGGERS.map((tr: TriggerId) => {
                        const isCur = activeSocketRune.trigger === tr;
                        return (
                          <button
                            key={tr}
                            type="button"
                            disabled={isCur || human.essence < costs.clockworkRewire}
                            onClick={() => {
                              soundEngine.playSocket();
                              onUpdateMatch(
                                rewireTrigger(
                                  match,
                                  human.id,
                                  selectedSlot.slotId,
                                  tr,
                                  effectiveSocketIdx,
                                ),
                              );
                              setShowRewire(false);
                            }}
                            className={`flex items-center gap-1 px-2 py-1.5 rounded-lg border text-[10px] font-medium cursor-pointer disabled:opacity-35 ${
                              isCur
                                ? 'border-white/10 bg-[#0d111a] text-slate-500'
                                : 'border-sky-400/40 bg-[#111c2b] text-sky-100 hover:bg-sky-500/25'
                            }`}
                          >
                            <TriggerIcon trigger={tr} className="w-3 h-3 shrink-0" />
                            <span className="truncate">
                              {tr === 'ON_EVERY_5S'
                                ? 'Every 3.5s'
                                : TRIGGER_CADENCE_BADGE[tr].shortWhen}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            /* EMPTY TILE INSPECTOR */
            <div className="space-y-3.5">
              <div className="pb-2.5 border-b border-white/10">
                <h2 className="font-display text-sm font-bold text-white">
                  Open Tile · {DEPTH_LABELS[selectedCoords.row]} {LANE_LABELS[selectedCoords.col]}
                </h2>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Deploy a new unit here or reposition an existing squad for free.
                </p>
              </div>

              {/* + Open New Slot (2 Essence) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-white">
                    + Open New Slot ({costs.expandWarband} Essence)
                  </span>
                  <span className="font-mono text-[11px] text-slate-400">
                    {caps.remainingExpansions}/{CONFIG.match.maxExpansionsPerMatch} left
                  </span>
                </div>

                {!hook.canOpenNewSlot ? (
                  <p className="text-xs text-rose-300/90 bg-rose-500/10 border border-rose-500/25 rounded-lg p-2.5">
                    Stitched Monstrosity caps Flesh-Weavers at 3 elite units. Click a unit tile to Bolster or Splice it.
                  </p>
                ) : (
                  <div className="grid grid-cols-3 gap-2">
                    {ALL_CHASSIS.map((ch) => {
                      const meta = getFactionUnitMeta(human.faction, ch);
                      return (
                        <button
                          key={ch}
                          type="button"
                          disabled={!caps.canOpenNewSlot}
                          onClick={() => {
                            soundEngine.playSpend();
                            onUpdateMatch(
                              openNewSlot(match, human.id, selectedCoords.row, selectedCoords.col, ch),
                            );
                          }}
                          className="tactical-card p-2.5 rounded-xl flex flex-col items-center gap-1.5 text-center disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                        >
                          <FactionUnitPortrait faction={human.faction} chassis={ch} className="w-7 h-7" />
                          <span className="font-display text-[11px] font-bold text-white leading-tight">
                            {meta.title}
                          </span>
                          <span className="text-[10px] text-slate-400">
                            {ch === 'VANGUARD' ? 'Tank' : ch === 'SKIRMISHER' ? 'Pair ×2' : 'Ranged'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Move Existing Unit Here (Free) */}
              <div className="space-y-1.5 pt-2 border-t border-white/10">
                <span className="text-[11px] font-medium text-slate-400">Move Unit Here (Free)</span>
                <div className="flex flex-wrap gap-1.5">
                  {human.blueprint.slots.map((slot) => (
                    <button
                      key={slot.slotId}
                      type="button"
                      onClick={() => {
                        soundEngine.playHover();
                        onUpdateMatch(
                          repositionSlot(
                            match,
                            human.id,
                            slot.slotId,
                            selectedCoords.row,
                            selectedCoords.col,
                          ),
                        );
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-white/10 bg-[#0d111a] hover:border-amber-400/60 text-[11px] text-slate-200 cursor-pointer"
                    >
                      <FactionUnitPortrait
                        faction={human.faction}
                        chassis={slot.chassis}
                        className="w-4 h-4"
                      />
                      {getFactionUnitMeta(human.faction, slot.chassis).title}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* BARROW COURT COLLAPSIBLE GRAVEYARD HARVEST TRAY */}
          {human.faction === 'BARROW_COURT' && (
            <div className="mt-auto rounded-xl border border-violet-500/35 bg-violet-500/10 overflow-hidden">
              <button
                type="button"
                onClick={() => {
                  soundEngine.playHover();
                  setGraveyardOpen((v) => !v);
                }}
                className="w-full flex items-center justify-between px-3 py-2 text-xs font-bold text-violet-200 cursor-pointer hover:bg-violet-500/15"
              >
                <span className="inline-flex items-center gap-1.5">
                  <FactionCrestIcon faction="BARROW_COURT" className="w-4 h-4 text-teal-300" />
                  Graveyard Harvest ({costs.barrowHarvest} Essence)
                </span>
                <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-teal-300">
                  {caps.remainingHarvests}/2 · {match.publicGraveyard.length} dead
                  {graveyardOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
                </span>
              </button>

              {graveyardOpen && (
                <div className="px-2.5 pb-2.5 space-y-1.5 max-h-32 overflow-y-auto">
                  {match.publicGraveyard.length === 0 ? (
                    <p className="text-[11px] text-violet-200/70 px-1">
                      Fallen warband units appear here after Round 1.
                    </p>
                  ) : (
                    match.publicGraveyard.map((g) => {
                      const origFaction =
                        match.participants.find((p) => p.id === g.originalWarbandId)?.faction ??
                        'BARROW_COURT';
                      return (
                      <div
                        key={g.entryId}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#0d101b] border border-violet-400/25 text-[11px]"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <FactionUnitPortrait
                            faction={origFaction}
                            chassis={g.chassis}
                            className="w-5 h-5 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="text-white font-medium truncate">
                              {getFactionUnitMeta(origFaction, g.chassis).title}
                              {g.rune ? ` · ${EFFECT_LABELS[g.rune.effect]}` : ''}
                            </div>
                            <div className="text-[10px] text-slate-400 truncate">
                              {g.originalWarbandName}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={!caps.canHarvest}
                          onClick={() => {
                            soundEngine.playSocket();
                            onUpdateMatch(
                              harvestGraveyard(
                                match,
                                human.id,
                                g.entryId,
                                selectedCoords.row,
                                selectedCoords.col,
                              ),
                            );
                          }}
                          className="px-2.5 py-1 rounded-md bg-violet-400 hover:bg-violet-300 text-slate-950 font-bold text-[10px] disabled:opacity-35 cursor-pointer whitespace-nowrap"
                        >
                          Raise Here
                        </button>
                      </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          )}
        </aside>
      </div>

      {/* BOTTOM HAND: 5 MIRRORED + FACTION SIGNATURE RUNE DRAFT CARDS */}
      <div className="shrink-0 px-5 pb-3 pt-2 border-t border-white/10 bg-[#0d111a]/95">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-display font-bold text-white">Mirrored Draft Hand</span>
            <span className="text-slate-400">
              Drag any rune card onto a unit tile, or click to select then click a unit
            </span>
          </div>
          {selectedCardId && (
            <button
              type="button"
              onClick={() => setSelectedCardId(null)}
              className="text-[11px] text-amber-300 hover:text-amber-200 underline cursor-pointer"
            >
              Clear selection
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          {draftCards.map((card) => {
            const cadence = TRIGGER_CADENCE_BADGE[card.rune.trigger];
            const cadenceLabel =
              human.faction === 'CLOCKWORK_GUILD' && card.rune.trigger === 'ON_EVERY_5S'
                ? '0.8× Every 3.5s'
                : cadence.label;
            const isSelected = selectedCardId === card.cardId;
            const costToApply = activeSocketRune ? costs.swapRune : costs.draftNewRune;
            const canAfford = human.essence >= costToApply;

            return (
              <div
                key={card.cardId}
                role="button"
                tabIndex={0}
                draggable
                data-selected={isSelected}
                onMouseEnter={() => soundEngine.playHover()}
                onDragStart={() => {
                  setDragPayload({ kind: 'CARD', cardId: card.cardId });
                  setSelectedCardId(card.cardId);
                }}
                onDragEnd={() => {
                  setDragPayload(null);
                  setDragOverCellId(null);
                }}
                onClick={() => {
                  soundEngine.playHover();
                  setSelectedCardId((prev) => (prev === card.cardId ? null : card.cardId));
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedCardId((prev) => (prev === card.cardId ? null : card.cardId));
                  }
                }}
                className={`draft-hand-card rounded-xl p-3 flex flex-col justify-between gap-2 cursor-grab active:cursor-grabbing select-none ${
                  card.isFactionExclusive ? factionTheme.borderClass : ''
                }`}
              >
                {/* Top Icons + Cadence Potency Badge */}
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5">
                    <span className="w-6 h-6 rounded-md bg-white/6 border border-white/10 flex items-center justify-center text-slate-200">
                      <TriggerIcon trigger={card.rune.trigger} className="w-3.5 h-3.5" />
                    </span>
                    <span className="w-6 h-6 rounded-md bg-amber-500/12 border border-amber-400/30 flex items-center justify-center text-amber-300">
                      <EffectIcon effect={card.rune.effect} className="w-3.5 h-3.5" />
                    </span>
                  </div>

                  <span
                    className={`px-1.5 py-0.5 rounded-md border font-mono text-[10px] font-semibold whitespace-nowrap ${cadence.toneClass}`}
                  >
                    {cadenceLabel}
                  </span>
                </div>

                {/* Title + Concise 2-Line Rules */}
                <div>
                  <div className="flex items-baseline justify-between gap-1">
                    <span className="font-display text-xs font-bold text-white truncate">
                      {EFFECT_LABELS[card.rune.effect]}
                    </span>
                    {card.isFactionExclusive && (
                      <span className={`text-[9px] font-bold uppercase tracking-wider shrink-0 ${factionTheme.textClass}`}>
                        Faction
                      </span>
                    )}
                  </div>
                  <p className="text-[10px] text-slate-400 leading-snug line-clamp-2 mt-0.5">
                    <span className="text-slate-200 font-medium">{cadence.shortWhen}:</span>{' '}
                    {EFFECT_SHORT_RULES[card.rune.effect]}
                  </p>
                </div>

                {/* Bottom Cost & Direct Quick-Socket Button */}
                <div className="flex items-center justify-between gap-1.5 pt-1.5 border-t border-white/8">
                  <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-amber-300">
                    <EssenceOrbIcon className="w-3 h-3" />
                    {activeSocketRune ? `${costs.swapRune} Swap` : `${costs.draftNewRune} New`}
                  </span>

                  <button
                    type="button"
                    disabled={!selectedSlot || !canAfford}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (selectedSlot) {
                        applyCardToSlot(selectedSlot, card.cardId, effectiveSocketIdx);
                      }
                    }}
                    className="px-2 py-0.5 rounded-md bg-amber-500/18 hover:bg-amber-400 hover:text-slate-950 border border-amber-400/40 text-amber-200 text-[10px] font-bold transition-colors disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                  >
                    {activeSocketRune ? 'Swap' : 'Socket'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
