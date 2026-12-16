import { CONFIG } from '../config.ts';
import { getFactionHook } from './factions/hooks.ts';
import { createRng } from './prng.ts';
import {
  ALL_COLS,
  ALL_ROWS,
  ALL_TRIGGERS,
  BASE_EFFECTS,
  type BotPersona,
  type ChassisId,
  type DraftCard,
  type FactionId,
  type FormationCol,
  type FormationRow,
  type MatchParticipant,
  type MatchState,
  type RoundAutopsy,
  type RuneSocket,
  type SquadSlot,
  type TargetDirective,
  type TriggerId,
} from './types.ts';

export interface ParticipantSetup {
  id: string;
  name: string;
  color: string;
  faction: FactionId;
  isBot: boolean;
  botPersona?: BotPersona;
}

export interface SoloMatchConfig {
  matchSeed: number;
  spectateAllBots: boolean;
  participants: ParticipantSetup[];
}

export function deriveSeed(matchSeed: number, saltA: number, saltB: number): number {
  let h = (matchSeed >>> 0) ^ Math.imul((saltA + 1) >>> 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h ^= Math.imul((saltB + 1) >>> 0, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 13), 0x27d4eb2f) >>> 0;
  return (h >>> 0) || 1;
}

export function deriveBattleSeed(matchSeed: number, round: number): number {
  return deriveSeed(matchSeed, round, 7771);
}

export function slotKey(row: FormationRow, col: FormationCol): string {
  return `${row}_${col}`;
}

export function generateMirroredDraft(matchSeed: number, round: number): DraftCard[] {
  const rng = createRng(deriveSeed(matchSeed, round, 9001));
  const usedPairs = new Set<string>();
  const cards: DraftCard[] = [];

  // Ensure diverse effects across the 4 mirrored cards
  const shuffledEffects = [...BASE_EFFECTS];
  for (let i = shuffledEffects.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    const tmp = shuffledEffects[i];
    shuffledEffects[i] = shuffledEffects[j];
    shuffledEffects[j] = tmp;
  }

  for (let i = 0; i < CONFIG.match.mirroredDraftSize; i++) {
    const effect = shuffledEffects[i % shuffledEffects.length];
    let trigger = rng.pick(ALL_TRIGGERS);
    let guard = 0;
    while (usedPairs.has(`${trigger}:${effect}`) && guard < 12) {
      trigger = rng.pick(ALL_TRIGGERS);
      guard++;
    }
    usedPairs.add(`${trigger}:${effect}`);
    cards.push({
      cardId: `r${round}_card_${i + 1}`,
      rune: { trigger, effect, tier: 1 },
      isFactionExclusive: false,
    });
  }

  return cards;
}

export function getParticipantDraftCards(
  state: MatchState,
  participantId: string,
): DraftCard[] {
  const idx = state.participants.findIndex((p) => p.id === participantId);
  if (idx < 0) return state.mirroredDraft;
  const participant = state.participants[idx];
  const hook = getFactionHook(participant.faction);

  if (!hook.exclusiveEffect) {
    return state.mirroredDraft;
  }

  // Deterministic 5th personal faction card
  const rng = createRng(deriveSeed(state.matchSeed, state.round, 5500 + idx));
  const trigger = rng.pick(ALL_TRIGGERS);
  const exclusiveCard: DraftCard = {
    cardId: `r${state.round}_faction_${participant.faction}`,
    rune: {
      trigger,
      effect: hook.exclusiveEffect,
      tier: 1,
    },
    isFactionExclusive: true,
  };

  return [...state.mirroredDraft, exclusiveCard];
}

function createStartingSlots(matchSeed: number, participantIdx: number): SquadSlot[] {
  const rng = createRng(deriveSeed(matchSeed, 0, 100 + participantIdx));
  const startingRune: RuneSocket = {
    trigger: rng.pick(ALL_TRIGGERS),
    effect: rng.pick(BASE_EFFECTS),
    tier: 1,
  };

  return [
    {
      slotId: slotKey('FRONT', 'CENTER'),
      row: 'FRONT',
      col: 'CENTER',
      chassis: 'VANGUARD',
      rune: null,
      secondaryRune: null,
      spliced: false,
      bolsterLevel: 0,
      isRisen: false,
      directive: 'NEAREST',
    },
    {
      slotId: slotKey('MID', 'CENTER'),
      row: 'MID',
      col: 'CENTER',
      chassis: 'SKIRMISHER',
      rune: startingRune,
      secondaryRune: null,
      spliced: false,
      bolsterLevel: 0,
      isRisen: false,
      directive: 'BACKLINE',
    },
    {
      slotId: slotKey('BACK', 'CENTER'),
      row: 'BACK',
      col: 'CENTER',
      chassis: 'ARCANIST',
      rune: null,
      secondaryRune: null,
      spliced: false,
      bolsterLevel: 0,
      isRisen: false,
      directive: 'HIGHEST_MASS',
    },
  ];
}

export function createMatch(setup: SoloMatchConfig): MatchState {
  const seed = (setup.matchSeed >>> 0) || 1;
  const participants: MatchParticipant[] = setup.participants.map((p, idx) => {
    const slots = createStartingSlots(seed, idx);
    const participant: MatchParticipant = {
      id: p.id,
      name: p.name,
      color: p.color,
      faction: p.faction,
      isBot: setup.spectateAllBots ? true : p.isBot,
      botPersona: p.botPersona ?? 'REACTIVE',
      blueprint: {
        id: p.id,
        name: p.name,
        color: p.color,
        faction: p.faction,
        slots,
      },
      essence: CONFIG.match.startingEssence,
      points: 0,
      expansionsUsed: 0,
      harvestsUsedThisRound: 0,
      cumulativeHpPct: 0,
      cumulativeKills: 0,
      placementHistory: [],
    };
    const hook = getFactionHook(p.faction);
    hook.onMatchStart?.(participant);
    hook.onWorkshopSetup?.(participant, 1);
    return participant;
  });

  return {
    matchSeed: seed,
    round: 1,
    totalRounds: CONFIG.match.totalRounds,
    phase: 'WORKSHOP',
    spectateAllBots: setup.spectateAllBots,
    participants,
    mirroredDraft: generateMirroredDraft(seed, 1),
    publicGraveyard: [],
    roundHistory: [],
    lastAutopsy: null,
  };
}

function updateParticipant(
  state: MatchState,
  participantId: string,
  updater: (p: MatchParticipant) => MatchParticipant,
): MatchState {
  return {
    ...state,
    participants: state.participants.map((p) => (p.id === participantId ? updater(p) : p)),
  };
}

function cloneSlots(slots: readonly SquadSlot[]): SquadSlot[] {
  return slots.map((s) => ({
    ...s,
    rune: s.rune ? { ...s.rune } : null,
    secondaryRune: s.secondaryRune ? { ...s.secondaryRune } : null,
  }));
}

// ---------------------------------------------------------------------------
// FREE TACTICAL TINKERING (0 Essence)
// ---------------------------------------------------------------------------
export function repositionSlot(
  state: MatchState,
  participantId: string,
  fromSlotId: string,
  toRow: FormationRow,
  toCol: FormationCol,
): MatchState {
  const targetId = slotKey(toRow, toCol);
  if (fromSlotId === targetId) return state;

  return updateParticipant(state, participantId, (p) => {
    const slots = cloneSlots(p.blueprint.slots);
    const fromSlot = slots.find((s) => s.slotId === fromSlotId);
    if (!fromSlot) return p;

    const existingTarget = slots.find((s) => s.slotId === targetId);
    if (existingTarget) {
      // Swap grid coordinates
      const origRow = fromSlot.row;
      const origCol = fromSlot.col;
      fromSlot.row = toRow;
      fromSlot.col = toCol;
      fromSlot.slotId = targetId;

      existingTarget.row = origRow;
      existingTarget.col = origCol;
      existingTarget.slotId = slotKey(origRow, origCol);
    } else {
      fromSlot.row = toRow;
      fromSlot.col = toCol;
      fromSlot.slotId = targetId;
    }

    return {
      ...p,
      blueprint: { ...p.blueprint, slots },
    };
  });
}

export function setSlotDirective(
  state: MatchState,
  participantId: string,
  slotId: string,
  directive: TargetDirective,
): MatchState {
  return updateParticipant(state, participantId, (p) => {
    const slots = cloneSlots(p.blueprint.slots);
    const slot = slots.find((s) => s.slotId === slotId);
    if (!slot) return p;
    slot.directive = directive;
    return { ...p, blueprint: { ...p.blueprint, slots } };
  });
}

// ---------------------------------------------------------------------------
// ESSENCE WORKSHOP ACTIONS
// ---------------------------------------------------------------------------
export function draftNewRune(
  state: MatchState,
  participantId: string,
  slotId: string,
  cardId: string,
): MatchState {
  const cost = CONFIG.match.costs.draftNewRune;
  const cards = getParticipantDraftCards(state, participantId);
  const card = cards.find((c) => c.cardId === cardId);
  if (!card) return state;

  return updateParticipant(state, participantId, (p) => {
    if (p.essence < cost) return p;
    const slots = cloneSlots(p.blueprint.slots);
    const slot = slots.find((s) => s.slotId === slotId);
    if (!slot) return p;

    if (!slot.rune) {
      slot.rune = { ...card.rune, tier: 1 };
    } else if (slot.spliced && !slot.secondaryRune) {
      slot.secondaryRune = { ...card.rune, tier: 1 };
    } else {
      return p;
    }

    return {
      ...p,
      essence: p.essence - cost,
      blueprint: { ...p.blueprint, slots },
    };
  });
}

export function swapRune(
  state: MatchState,
  participantId: string,
  slotId: string,
  cardId: string,
  socketIndex: 0 | 1 = 0,
): MatchState {
  const cost = CONFIG.match.costs.swapRune;
  const cards = getParticipantDraftCards(state, participantId);
  const card = cards.find((c) => c.cardId === cardId);
  if (!card) return state;

  return updateParticipant(state, participantId, (p) => {
    if (p.essence < cost) return p;
    const slots = cloneSlots(p.blueprint.slots);
    const slot = slots.find((s) => s.slotId === slotId);
    if (!slot) return p;

    if (socketIndex === 0) {
      if (!slot.rune) return p;
      slot.rune = { ...card.rune, tier: 1 };
    } else {
      if (!slot.spliced || !slot.secondaryRune) return p;
      slot.secondaryRune = { ...card.rune, tier: 1 };
    }

    return {
      ...p,
      essence: p.essence - cost,
      blueprint: { ...p.blueprint, slots },
    };
  });
}

export function empowerRune(
  state: MatchState,
  participantId: string,
  slotId: string,
  socketIndex: 0 | 1 = 0,
): MatchState {
  const cost = CONFIG.match.costs.empowerTier2;
  return updateParticipant(state, participantId, (p) => {
    if (p.essence < cost) return p;
    const slots = cloneSlots(p.blueprint.slots);
    const slot = slots.find((s) => s.slotId === slotId);
    if (!slot) return p;

    const target = socketIndex === 0 ? slot.rune : slot.secondaryRune;
    if (!target || target.tier === 2) return p;
    target.tier = 2;

    return {
      ...p,
      essence: p.essence - cost,
      blueprint: { ...p.blueprint, slots },
    };
  });
}

export function openNewSlot(
  state: MatchState,
  participantId: string,
  row: FormationRow,
  col: FormationCol,
  chassis: ChassisId,
): MatchState {
  const cost = CONFIG.match.costs.expandWarband;
  const newId = slotKey(row, col);

  return updateParticipant(state, participantId, (p) => {
    const hook = getFactionHook(p.faction);
    if (!hook.canOpenNewSlot) return p;
    if (p.essence < cost) return p;
    if (p.expansionsUsed >= CONFIG.match.maxExpansionsPerMatch) return p;
    if (p.blueprint.slots.length >= hook.maxSlots) return p;
    if (p.blueprint.slots.some((s) => s.slotId === newId)) return p;

    const slots = cloneSlots(p.blueprint.slots);
    slots.push({
      slotId: newId,
      row,
      col,
      chassis,
      rune: null,
      secondaryRune: null,
      spliced: false,
      bolsterLevel: 0,
      isRisen: false,
      directive: chassis === 'SKIRMISHER' ? 'BACKLINE' : chassis === 'ARCANIST' ? 'HIGHEST_MASS' : 'NEAREST',
    });

    return {
      ...p,
      essence: p.essence - cost,
      expansionsUsed: p.expansionsUsed + 1,
      blueprint: { ...p.blueprint, slots },
    };
  });
}

export function bolsterSlot(
  state: MatchState,
  participantId: string,
  slotId: string,
): MatchState {
  const cost = CONFIG.match.costs.expandWarband;
  return updateParticipant(state, participantId, (p) => {
    if (p.essence < cost) return p;
    if (p.expansionsUsed >= CONFIG.match.maxExpansionsPerMatch) return p;
    const slots = cloneSlots(p.blueprint.slots);
    const slot = slots.find((s) => s.slotId === slotId);
    if (!slot) return p;

    slot.bolsterLevel = (slot.bolsterLevel ?? 0) + 1;
    return {
      ...p,
      essence: p.essence - cost,
      expansionsUsed: p.expansionsUsed + 1,
      blueprint: { ...p.blueprint, slots },
    };
  });
}

// ---------------------------------------------------------------------------
// FACTION WORKSHOP VERBS
// ---------------------------------------------------------------------------

/** Flesh-Weavers: Splice (2 Essence) unlocks a 2nd rune socket & sockets a drafted rune. */
export function spliceSlot(
  state: MatchState,
  participantId: string,
  slotId: string,
  cardId: string,
): MatchState {
  const cost = CONFIG.match.costs.fleshSplice;
  const cards = getParticipantDraftCards(state, participantId);
  const card = cards.find((c) => c.cardId === cardId);
  if (!card) return state;

  return updateParticipant(state, participantId, (p) => {
    if (p.faction !== 'FLESH_WEAVERS') return p;
    if (p.essence < cost) return p;

    const splicedCount = p.blueprint.slots.filter((s) => s.spliced).length;
    if (splicedCount >= CONFIG.factions.FLESH_WEAVERS.maxSplicedSlots) return p;

    const slots = cloneSlots(p.blueprint.slots);
    const slot = slots.find((s) => s.slotId === slotId);
    if (!slot || slot.spliced) return p;

    slot.spliced = true;
    if (!slot.rune) {
      slot.rune = { ...card.rune, tier: 1 };
    } else {
      slot.secondaryRune = { ...card.rune, tier: 1 };
    }

    return {
      ...p,
      essence: p.essence - cost,
      blueprint: { ...p.blueprint, slots },
    };
  });
}

/** Barrow Court: Necromantic Harvest (1 Essence, max 2/round) raises a Risen Copy from Graveyard. */
export function harvestGraveyard(
  state: MatchState,
  participantId: string,
  graveEntryId: string,
  targetRow: FormationRow,
  targetCol: FormationCol,
): MatchState {
  const cost = CONFIG.match.costs.barrowHarvest;
  const entry = state.publicGraveyard.find((g) => g.entryId === graveEntryId);
  if (!entry) return state;

  const targetId = slotKey(targetRow, targetCol);

  return updateParticipant(state, participantId, (p) => {
    if (p.faction !== 'BARROW_COURT') return p;
    if (p.essence < cost) return p;
    if (p.harvestsUsedThisRound >= CONFIG.factions.BARROW_COURT.maxHarvestsPerRound) return p;

    const hook = getFactionHook(p.faction);
    const slots = cloneSlots(p.blueprint.slots);
    const existingIdx = slots.findIndex((s) => s.slotId === targetId);

    if (existingIdx < 0 && slots.length >= hook.maxSlots) {
      return p;
    }

    const risenSlot: SquadSlot = {
      slotId: targetId,
      row: targetRow,
      col: targetCol,
      chassis: entry.chassis,
      rune: entry.rune ? { trigger: entry.rune.trigger, effect: entry.rune.effect, tier: 1 } : null,
      secondaryRune: null,
      spliced: false,
      bolsterLevel: 0,
      isRisen: true,
      risenSourceWarbandId: entry.originalWarbandId,
      directive:
        entry.chassis === 'SKIRMISHER'
          ? 'BACKLINE'
          : entry.chassis === 'ARCANIST'
            ? 'HIGHEST_MASS'
            : 'NEAREST',
    };

    if (existingIdx >= 0) {
      slots[existingIdx] = risenSlot;
    } else {
      slots.push(risenSlot);
    }

    return {
      ...p,
      essence: p.essence - cost,
      harvestsUsedThisRound: p.harvestsUsedThisRound + 1,
      blueprint: { ...p.blueprint, slots },
    };
  });
}

/** Clockwork Guild: Rewire Trigger (1 Essence) changes the TriggerId of any socketed rune. */
export function rewireTrigger(
  state: MatchState,
  participantId: string,
  slotId: string,
  newTrigger: TriggerId,
  socketIndex: 0 | 1 = 0,
): MatchState {
  const cost = CONFIG.match.costs.clockworkRewire;
  return updateParticipant(state, participantId, (p) => {
    if (p.faction !== 'CLOCKWORK_GUILD') return p;
    if (p.essence < cost) return p;

    const slots = cloneSlots(p.blueprint.slots);
    const slot = slots.find((s) => s.slotId === slotId);
    if (!slot) return p;

    const rune = socketIndex === 0 ? slot.rune : slot.secondaryRune;
    if (!rune || rune.trigger === newTrigger) return p;
    rune.trigger = newTrigger;

    return {
      ...p,
      essence: p.essence - cost,
      blueprint: { ...p.blueprint, slots },
    };
  });
}

// ---------------------------------------------------------------------------
// ROUND PROGRESSION & SCORING
// ---------------------------------------------------------------------------
export function resolveRoundComplete(state: MatchState, autopsy: RoundAutopsy): MatchState {
  const count = state.participants.length;
  const table = CONFIG.match.placementPoints[count] ?? CONFIG.match.placementPoints[4];

  const nextParticipants = state.participants.map((p) => {
    const wbAutopsy = autopsy.warbands[p.id];
    const placement = wbAutopsy?.placement ?? count;
    const pts = table[placement - 1] ?? 0;

    return {
      ...p,
      points: p.points + pts,
      cumulativeHpPct: p.cumulativeHpPct + (wbAutopsy?.survivingHpPct ?? 0),
      cumulativeKills: p.cumulativeKills + (wbAutopsy?.totalKills ?? 0),
      placementHistory: [...p.placementHistory, placement],
    };
  });

  const isFinalRound = state.round >= state.totalRounds;
  return {
    ...state,
    phase: isFinalRound ? 'MATCH_OVER' : 'AUTOPSY',
    participants: nextParticipants,
    publicGraveyard: autopsy.graveyard,
    roundHistory: [...state.roundHistory, autopsy],
    lastAutopsy: autopsy,
  };
}

export function advanceToNextWorkshop(state: MatchState): MatchState {
  if (state.round >= state.totalRounds) {
    return { ...state, phase: 'MATCH_OVER' };
  }

  const nextRound = state.round + 1;
  const nextParticipants = state.participants.map((p) => {
    const banked = Math.min(CONFIG.match.essenceBankCap, p.essence);
    const updated: MatchParticipant = {
      ...p,
      essence: banked + CONFIG.match.roundIncome,
      harvestsUsedThisRound: 0,
    };
    const hook = getFactionHook(updated.faction);
    hook.onWorkshopSetup?.(updated, nextRound);
    return updated;
  });

  return {
    ...state,
    round: nextRound,
    phase: 'WORKSHOP',
    participants: nextParticipants,
    mirroredDraft: generateMirroredDraft(state.matchSeed, nextRound),
  };
}

export function getRankedStandings(participants: readonly MatchParticipant[]): MatchParticipant[] {
  return [...participants].sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (Math.abs(b.cumulativeHpPct - a.cumulativeHpPct) > 1e-6) {
      return b.cumulativeHpPct - a.cumulativeHpPct;
    }
    if (b.cumulativeKills !== a.cumulativeKills) return b.cumulativeKills - a.cumulativeKills;
    return a.id.localeCompare(b.id);
  });
}

export function findOpenGridCell(
  slots: readonly SquadSlot[],
  preferredRows: readonly FormationRow[],
): { row: FormationRow; col: FormationCol } | null {
  const occupied = new Set(slots.map((s) => s.slotId));
  const colOrder: readonly FormationCol[] = ['CENTER', 'LEFT', 'RIGHT'];
  for (const row of preferredRows) {
    for (const col of colOrder) {
      if (!occupied.has(slotKey(row, col))) {
        return { row, col };
      }
    }
  }
  for (const row of ALL_ROWS) {
    for (const col of ALL_COLS) {
      if (!occupied.has(slotKey(row, col))) {
        return { row, col };
      }
    }
  }
  return null;
}
