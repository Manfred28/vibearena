import { CONFIG } from '../config.ts';
import { getFactionHook } from '../sim/factions/hooks.ts';
import type {
  EffectId,
  FactionId,
  MatchParticipant,
  RuneSocket,
  SquadSlot,
  TriggerId,
} from '../sim/types.ts';
import { EFFECT_LABELS, TRIGGER_LABELS } from './sandbox.ts';

export const EFFECT_SHORT_RULES: Record<EffectId, string> = {
  SPAWN_MINIONS: 'Summon agile swarmlings that saturate single-target fire.',
  SHOCKWAVE: 'Blast nearby enemies away with knockback and AoE damage.',
  MIASMA_POOL: 'Drop a toxic ground pool pulsing area damage over time.',
  SIPHON_TETHER: 'Tether nearest foe to slow them and drain HP into healing.',
  WARD_PULSE: 'Grant nearby allies a flat damage-absorbing arcane barrier.',
  ACID_BILE: 'Hurl corrosive bile stripping shields and inflicting Armor Break.',
  SOUL_SHACKLE: 'Curse nearby foe; if they fall, raise a friendly skeleton.',
  ARC_TESLA: 'Chain lightning across 3 foes, interrupting their attacks.',
};

export const TIER2_TWIST_DESCRIPTIONS: Record<EffectId, { title: string; detail: string }> = {
  SPAWN_MINIONS: {
    title: 'Volatile Brood',
    detail: 'Spawned swarmlings detonate on death for a 0.5× Shockwave.',
  },
  SHOCKWAVE: {
    title: 'Aftershock',
    detail: 'Pulses again 1.0s later, pulling foes inward before blasting out.',
  },
  MIASMA_POOL: {
    title: 'Creeping Blight',
    detail: 'Drifts toward enemies and cuts their shield gains by 50%.',
  },
  SIPHON_TETHER: {
    title: 'Twin Conduit',
    detail: 'Latches onto 2 enemies; overheal at full HP becomes Shield.',
  },
  WARD_PULSE: {
    title: 'Aegis Surge',
    detail: 'Shielded allies gain +25% speed and reflect 25% melee damage.',
  },
  ACID_BILE: {
    title: 'Caustic Deluge',
    detail: 'Splashes corrosion to nearby foes and extends Armor Break.',
  },
  SOUL_SHACKLE: {
    title: 'Twin Chains',
    detail: 'Curses up to 2 foes and raises tougher +35% HP skeletons.',
  },
  ARC_TESLA: {
    title: 'Overvoltage',
    detail: 'Jumps to 4 targets with +20% damage and applies a brief slow.',
  },
};

export const TRIGGER_CADENCE_BADGE: Record<
  TriggerId,
  { label: string; shortWhen: string; toneClass: string }
> = {
  ON_ENGAGE: {
    label: '1.8× One-Shot',
    shortWhen: 'On Engage',
    toneClass: 'text-sky-300 border-sky-400/30 bg-sky-500/10',
  },
  ON_FIRST_HIT: {
    label: '2.0× One-Shot',
    shortWhen: 'On First Hit',
    toneClass: 'text-amber-300 border-amber-400/30 bg-amber-500/10',
  },
  ON_LOW_HP: {
    label: '2.5× One-Shot',
    shortWhen: 'Below 40% HP',
    toneClass: 'text-rose-300 border-rose-400/30 bg-rose-500/10',
  },
  ON_DEATH: {
    label: '2.5× One-Shot',
    shortWhen: 'On Death',
    toneClass: 'text-violet-300 border-violet-400/30 bg-violet-500/10',
  },
  ON_EVERY_5S: {
    label: '0.8× Every 5s',
    shortWhen: 'Every 5s',
    toneClass: 'text-emerald-300 border-emerald-400/30 bg-emerald-500/10',
  },
};

export const FACTION_THEME: Record<
  FactionId,
  {
    accentHex: string;
    textClass: string;
    borderClass: string;
    selectedBorderClass: string;
    softBgClass: string;
    badgeClass: string;
  }
> = {
  FLESH_WEAVERS: {
    accentHex: '#e11d48',
    textClass: 'text-rose-300',
    borderClass: 'border-rose-500/30',
    selectedBorderClass: 'border-rose-400 shadow-[0_0_20px_rgba(225,29,72,0.22)]',
    softBgClass: 'bg-rose-500/10',
    badgeClass: 'text-rose-200 bg-rose-500/15 border-rose-500/35',
  },
  BARROW_COURT: {
    accentHex: '#8b5cf6',
    textClass: 'text-violet-300',
    borderClass: 'border-violet-500/30',
    selectedBorderClass: 'border-violet-400 shadow-[0_0_20px_rgba(139,92,246,0.25)]',
    softBgClass: 'bg-violet-500/10',
    badgeClass: 'text-violet-200 bg-violet-500/15 border-violet-500/35',
  },
  CLOCKWORK_GUILD: {
    accentHex: '#38bdf8',
    textClass: 'text-sky-300',
    borderClass: 'border-sky-500/30',
    selectedBorderClass: 'border-sky-400 shadow-[0_0_20px_rgba(56,189,248,0.24)]',
    softBgClass: 'bg-sky-500/10',
    badgeClass: 'text-sky-200 bg-sky-500/15 border-sky-500/35',
  },
  NEUTRAL: {
    accentHex: '#94a3b8',
    textClass: 'text-slate-300',
    borderClass: 'border-slate-500/30',
    selectedBorderClass: 'border-amber-400 shadow-[0_0_20px_rgba(245,158,11,0.2)]',
    softBgClass: 'bg-slate-500/10',
    badgeClass: 'text-slate-200 bg-slate-500/15 border-slate-500/35',
  },
};

export function formatRuneSummary(rune: RuneSocket | null | undefined): string {
  if (!rune) return 'Empty Socket';
  const tierSuffix = rune.tier === 2 ? ' II' : '';
  return `${TRIGGER_LABELS[rune.trigger].split(' (')[0]} → ${EFFECT_LABELS[rune.effect]}${tierSuffix}`;
}

export interface WorkshopCapabilities {
  canDraftNew: boolean;
  canSwapPrimary: boolean;
  canSwapSecondary: boolean;
  canEmpowerPrimary: boolean;
  canEmpowerSecondary: boolean;
  canOpenNewSlot: boolean;
  canBolsterSelected: boolean;
  canSpliceSelected: boolean;
  canHarvest: boolean;
  canRewirePrimary: boolean;
  canRewireSecondary: boolean;
  splicedCount: number;
  maxSpliced: number;
  remainingExpansions: number;
  remainingHarvests: number;
}

export function getWorkshopCapabilities(
  participant: MatchParticipant,
  selectedSlot: SquadSlot | null,
  graveyardCount: number,
): WorkshopCapabilities {
  const hook = getFactionHook(participant.faction);
  const e = participant.essence;
  const costs = CONFIG.match.costs;
  const splicedCount = participant.blueprint.slots.filter((s) => s.spliced).length;
  const maxSpliced = CONFIG.factions.FLESH_WEAVERS.maxSplicedSlots;
  const remainingExpansions = Math.max(0, CONFIG.match.maxExpansionsPerMatch - participant.expansionsUsed);
  const remainingHarvests = Math.max(
    0,
    CONFIG.factions.BARROW_COURT.maxHarvestsPerRound - participant.harvestsUsedThisRound,
  );

  const hasOpenRuneSocket = Boolean(
    selectedSlot && (!selectedSlot.rune || (selectedSlot.spliced && !selectedSlot.secondaryRune)),
  );

  return {
    canDraftNew: e >= costs.draftNewRune && hasOpenRuneSocket,
    canSwapPrimary: e >= costs.swapRune && Boolean(selectedSlot?.rune),
    canSwapSecondary: e >= costs.swapRune && Boolean(selectedSlot?.spliced && selectedSlot?.secondaryRune),
    canEmpowerPrimary: e >= costs.empowerTier2 && Boolean(selectedSlot?.rune && selectedSlot.rune.tier !== 2),
    canEmpowerSecondary:
      e >= costs.empowerTier2 && Boolean(selectedSlot?.secondaryRune && selectedSlot.secondaryRune.tier !== 2),
    canOpenNewSlot:
      hook.canOpenNewSlot &&
      e >= costs.expandWarband &&
      remainingExpansions > 0 &&
      participant.blueprint.slots.length < hook.maxSlots,
    canBolsterSelected: e >= costs.expandWarband && remainingExpansions > 0 && Boolean(selectedSlot),
    canSpliceSelected:
      participant.faction === 'FLESH_WEAVERS' &&
      e >= costs.fleshSplice &&
      splicedCount < maxSpliced &&
      Boolean(selectedSlot && !selectedSlot.spliced),
    canHarvest:
      participant.faction === 'BARROW_COURT' &&
      e >= costs.barrowHarvest &&
      remainingHarvests > 0 &&
      graveyardCount > 0,
    canRewirePrimary:
      participant.faction === 'CLOCKWORK_GUILD' &&
      e >= costs.clockworkRewire &&
      Boolean(selectedSlot?.rune),
    canRewireSecondary:
      participant.faction === 'CLOCKWORK_GUILD' &&
      e >= costs.clockworkRewire &&
      Boolean(selectedSlot?.secondaryRune),
    splicedCount,
    maxSpliced,
    remainingExpansions,
    remainingHarvests,
  };
}
