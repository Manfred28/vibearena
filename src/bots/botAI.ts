import { CONFIG } from '../config.ts';
import { WarbandSimulation } from '../sim/engine.ts';
import { getFactionHook } from '../sim/factions/hooks.ts';
import {
  advanceToNextWorkshop,
  bolsterSlot,
  createMatch,
  deriveBattleSeed,
  deriveSeed,
  draftNewRune,
  empowerRune,
  findOpenGridCell,
  getParticipantDraftCards,
  harvestGraveyard,
  openNewSlot,
  repositionSlot,
  resolveRoundComplete,
  rewireTrigger,
  setSlotDirective,
  spliceSlot,
  swapRune,
  type SoloMatchConfig,
} from '../sim/match.ts';
import { createRng, type SeededRng } from '../sim/prng.ts';
import type {
  BotPersona,
  ChassisId,
  DraftCard,
  EffectId,
  MatchParticipant,
  MatchState,
  SquadSlot,
  TargetDirective,
  TriggerId,
} from '../sim/types.ts';

function resolveConcretePersona(
  persona: BotPersona | undefined,
  matchSeed: number,
  participantIdx: number,
): 'SPECIALIST' | 'TEMPO' | 'REACTIVE' {
  if (persona === 'SPECIALIST' || persona === 'TEMPO' || persona === 'REACTIVE') {
    return persona;
  }
  const rng = createRng(deriveSeed(matchSeed, 0, 3300 + participantIdx));
  return rng.pick(['SPECIALIST', 'TEMPO', 'REACTIVE'] as const);
}

function getParticipant(state: MatchState, id: string): MatchParticipant {
  return state.participants.find((p) => p.id === id)!;
}

function scoreDraftCard(
  card: DraftCard,
  slot: SquadSlot,
  preferredEffects: readonly EffectId[],
  preferredTriggers: readonly TriggerId[],
  faction: MatchParticipant['faction'],
): number {
  let score = 10;
  const efIdx = preferredEffects.indexOf(card.rune.effect);
  if (efIdx >= 0) score += (preferredEffects.length - efIdx) * 4;

  const trIdx = preferredTriggers.indexOf(card.rune.trigger);
  if (trIdx >= 0) score += (preferredTriggers.length - trIdx) * 2.5;

  if (card.isFactionExclusive) score += 5;

  // Faction synergies
  if (faction === 'BARROW_COURT' && card.rune.trigger === 'ON_DEATH') score += 7;
  if (faction === 'CLOCKWORK_GUILD' && card.rune.trigger === 'ON_EVERY_5S') score += 6;
  if (faction === 'FLESH_WEAVERS' && card.rune.effect === 'ACID_BILE') score += 5;

  // Chassis synergies
  if (slot.chassis === 'VANGUARD' && (card.rune.effect === 'WARD_PULSE' || card.rune.effect === 'SHOCKWAVE')) {
    score += 3;
  }
  if (slot.chassis === 'ARCANIST' && (card.rune.effect === 'MIASMA_POOL' || card.rune.effect === 'SIPHON_TETHER')) {
    score += 3;
  }
  if (slot.chassis === 'SKIRMISHER' && (card.rune.trigger === 'ON_ENGAGE' || card.rune.trigger === 'ON_DEATH')) {
    score += 3;
  }

  return score;
}

function pickBestCardForSlot(
  cards: readonly DraftCard[],
  slot: SquadSlot,
  preferredEffects: readonly EffectId[],
  preferredTriggers: readonly TriggerId[],
  faction: MatchParticipant['faction'],
  rng: SeededRng,
): DraftCard {
  let best = cards[0];
  let bestScore = -Infinity;
  for (const card of cards) {
    const jitter = rng.range(0, 1.5);
    const s = scoreDraftCard(card, slot, preferredEffects, preferredTriggers, faction) + jitter;
    if (s > bestScore) {
      bestScore = s;
      best = card;
    }
  }
  return best;
}

function inspectPublicThreatProfile(
  state: MatchState,
  botId: string,
): 'SHIELD_HEAVY' | 'SKIRMISHER_RUSH' | 'ARCANIST_POKE' | 'BALANCED' {
  const autopsy = state.lastAutopsy;
  if (!autopsy) return 'BALANCED';

  const myAutopsy = autopsy.warbands[botId];
  const leaderId = autopsy.placements[0] === botId ? autopsy.placements[1] : autopsy.placements[0];
  const threatId = myAutopsy?.nemesis?.warbandId ?? leaderId;
  if (!threatId) return 'BALANCED';

  const threatAutopsy = autopsy.warbands[threatId];
  if (!threatAutopsy) return 'BALANCED';

  let vanguards = 0;
  let skirmishers = 0;
  let arcanists = 0;
  for (const s of threatAutopsy.slots) {
    if (s.chassis === 'VANGUARD') vanguards++;
    else if (s.chassis === 'SKIRMISHER') skirmishers++;
    else arcanists++;
  }

  if (threatAutopsy.totalDamageMitigated > 160 || vanguards >= 2) {
    return 'SHIELD_HEAVY';
  }
  if (skirmishers >= 2 || myAutopsy?.nemesis?.topSlotChassis === 'SKIRMISHER') {
    return 'SKIRMISHER_RUSH';
  }
  if (arcanists >= 2 || myAutopsy?.nemesis?.topSlotChassis === 'ARCANIST') {
    return 'ARCANIST_POKE';
  }
  return 'BALANCED';
}

function applyFreeFormationAndDirectives(
  state: MatchState,
  botId: string,
  persona: 'SPECIALIST' | 'TEMPO' | 'REACTIVE',
  threat: 'SHIELD_HEAVY' | 'SKIRMISHER_RUSH' | 'ARCANIST_POKE' | 'BALANCED',
): MatchState {
  let cur = state;
  const bot = getParticipant(cur, botId);

  for (const slot of bot.blueprint.slots) {
    let directive: TargetDirective = slot.directive;
    if (persona === 'TEMPO') {
      directive = slot.chassis === 'SKIRMISHER' ? 'BACKLINE' : slot.chassis === 'ARCANIST' ? 'LOWEST_HP' : 'NEAREST';
    } else if (persona === 'REACTIVE') {
      if (threat === 'SHIELD_HEAVY') {
        directive = slot.chassis === 'ARCANIST' ? 'HIGHEST_MASS' : 'BACKLINE';
      } else if (threat === 'SKIRMISHER_RUSH') {
        directive = 'NEAREST';
      } else if (threat === 'ARCANIST_POKE') {
        directive = slot.chassis === 'SKIRMISHER' ? 'BACKLINE' : 'LOWEST_HP';
      }
    } else {
      // SPECIALIST
      directive =
        slot.chassis === 'ARCANIST'
          ? 'HIGHEST_MASS'
          : slot.chassis === 'SKIRMISHER'
            ? 'LOWEST_HP'
            : 'NEAREST';
    }
    cur = setSlotDirective(cur, botId, slot.slotId, directive);
  }

  // Keep Vanguards in FRONT and Arcanists in BACK via free reposition
  const refreshed = getParticipant(cur, botId);
  for (const slot of refreshed.blueprint.slots) {
    if (slot.chassis === 'VANGUARD' && slot.row !== 'FRONT') {
      const openFront = findOpenGridCell(getParticipant(cur, botId).blueprint.slots, ['FRONT']);
      if (openFront && openFront.row === 'FRONT') {
        cur = repositionSlot(cur, botId, slot.slotId, openFront.row, openFront.col);
      }
    } else if (slot.chassis === 'ARCANIST' && slot.row === 'FRONT') {
      const openBack = findOpenGridCell(getParticipant(cur, botId).blueprint.slots, ['BACK', 'MID']);
      if (openBack && openBack.row !== 'FRONT') {
        cur = repositionSlot(cur, botId, slot.slotId, openBack.row, openBack.col);
      }
    }
  }

  return cur;
}

/**
 * Pure deterministic workshop turn for one AI Bot participant.
 * Inspects only public information (mirrored draft, public graveyard, previous RoundAutopsy).
 */
export function runBotWorkshopTurn(state: MatchState, botId: string): MatchState {
  const pIdx = state.participants.findIndex((p) => p.id === botId);
  if (pIdx < 0) return state;

  let cur = state;
  const initialBot = getParticipant(cur, botId);
  if (!initialBot.isBot) return state;

  const rng = createRng(deriveSeed(state.matchSeed, state.round, 4000 + pIdx));
  const persona = resolveConcretePersona(initialBot.botPersona, state.matchSeed, pIdx);
  const hook = getFactionHook(initialBot.faction);
  const cards = getParticipantDraftCards(cur, botId);
  const threat = persona === 'REACTIVE' ? inspectPublicThreatProfile(cur, botId) : 'BALANCED';

  // Determine preferred rune priorities by persona + reactive read
  let preferredEffects: EffectId[] = ['WARD_PULSE', 'MIASMA_POOL', 'SIPHON_TETHER', 'SHOCKWAVE', 'SPAWN_MINIONS'];
  let preferredTriggers: TriggerId[] = ['ON_LOW_HP', 'ON_FIRST_HIT', 'ON_ENGAGE', 'ON_DEATH', 'ON_EVERY_5S'];

  if (persona === 'TEMPO') {
    preferredEffects = ['SHOCKWAVE', 'SPAWN_MINIONS', 'SIPHON_TETHER', 'MIASMA_POOL', 'WARD_PULSE'];
    preferredTriggers = ['ON_ENGAGE', 'ON_DEATH', 'ON_FIRST_HIT', 'ON_LOW_HP', 'ON_EVERY_5S'];
  } else if (persona === 'REACTIVE') {
    if (threat === 'SHIELD_HEAVY') {
      preferredEffects = ['ACID_BILE', 'MIASMA_POOL', 'SIPHON_TETHER', 'ARC_TESLA', 'SHOCKWAVE'];
    } else if (threat === 'SKIRMISHER_RUSH') {
      preferredEffects = ['SHOCKWAVE', 'WARD_PULSE', 'ARC_TESLA', 'MIASMA_POOL', 'SOUL_SHACKLE'];
    } else if (threat === 'ARCANIST_POKE') {
      preferredEffects = ['SOUL_SHACKLE', 'SIPHON_TETHER', 'SPAWN_MINIONS', 'WARD_PULSE', 'SHOCKWAVE'];
    }
  } else {
    // SPECIALIST
    preferredEffects = ['WARD_PULSE', 'SIPHON_TETHER', 'MIASMA_POOL', 'SHOCKWAVE', 'SPAWN_MINIONS'];
    preferredTriggers = ['ON_EVERY_5S', 'ON_LOW_HP', 'ON_FIRST_HIT', 'ON_ENGAGE', 'ON_DEATH'];
  }

  // Run up to 5 deterministic workshop decisions while Essence remains
  for (let iter = 0; iter < 5; iter++) {
    const bot = getParticipant(cur, botId);
    if (bot.essence <= 0) break;
    const prevEssence = bot.essence;

    // 1. Barrow Court Necromantic Harvest (1 Essence) if graveyard has strong units and slot space exists
    if (
      bot.faction === 'BARROW_COURT' &&
      bot.essence >= CONFIG.match.costs.barrowHarvest &&
      bot.harvestsUsedThisRound < CONFIG.factions.BARROW_COURT.maxHarvestsPerRound &&
      cur.publicGraveyard.length > 0 &&
      bot.blueprint.slots.length < hook.maxSlots
    ) {
      const openCell = findOpenGridCell(bot.blueprint.slots, ['FRONT', 'MID', 'BACK']);
      if (openCell) {
        const sortedGrave = [...cur.publicGraveyard].sort((a, b) => {
          const aScore = (a.rune ? 2 : 0) + (a.chassis === 'VANGUARD' ? 1.2 : 1);
          const bScore = (b.rune ? 2 : 0) + (b.chassis === 'VANGUARD' ? 1.2 : 1);
          return bScore - aScore || a.entryId.localeCompare(b.entryId);
        });
        const pick = sortedGrave[0];
        if (pick) {
          cur = harvestGraveyard(cur, botId, pick.entryId, openCell.row, openCell.col);
          if (getParticipant(cur, botId).essence < prevEssence) continue;
        }
      }
    }

    // 2. SPECIALIST: Prioritize Empower Tier II (3 Essence) & Bolster Slot on core slots
    if (persona === 'SPECIALIST') {
      const empowerTarget = bot.blueprint.slots.find((s) => s.rune && s.rune.tier !== 2);
      if (empowerTarget && bot.essence >= CONFIG.match.costs.empowerTier2) {
        cur = empowerRune(cur, botId, empowerTarget.slotId, 0);
        if (getParticipant(cur, botId).essence < prevEssence) continue;
      }

      // Bank up to 2 Essence if close to Empower on Round 1–4
      if (
        empowerTarget &&
        bot.essence <= 2 &&
        cur.round < cur.totalRounds &&
        bot.blueprint.slots.filter((s) => s.rune).length >= 2 &&
        rng.next() < CONFIG.bots.specialistSaveForTier2Prob
      ) {
        break;
      }

      // Bolster core slot (Vanguard or Arcanist)
      if (
        bot.essence >= CONFIG.match.costs.expandWarband &&
        bot.expansionsUsed < CONFIG.match.maxExpansionsPerMatch
      ) {
        const core = [...bot.blueprint.slots].sort((a, b) => (a.bolsterLevel ?? 0) - (b.bolsterLevel ?? 0))[0];
        if (core && (core.bolsterLevel ?? 0) < 2) {
          cur = bolsterSlot(cur, botId, core.slotId);
          if (getParticipant(cur, botId).essence < prevEssence) continue;
        }
      }
    }

    // 3. TEMPO: Prioritize Opening Slots 4 & 5 with SKIRMISHER (or Bolster if Flesh-Weavers)
    if (
      persona === 'TEMPO' &&
      bot.essence >= CONFIG.match.costs.expandWarband &&
      bot.expansionsUsed < CONFIG.match.maxExpansionsPerMatch
    ) {
      if (hook.canOpenNewSlot && bot.blueprint.slots.length < hook.maxSlots) {
        const openCell = findOpenGridCell(bot.blueprint.slots, ['MID', 'FRONT', 'BACK']);
        if (openCell) {
          const chassis: ChassisId = bot.blueprint.slots.length === 3 ? 'SKIRMISHER' : rng.pick(['SKIRMISHER', 'VANGUARD']);
          cur = openNewSlot(cur, botId, openCell.row, openCell.col, chassis);
          if (getParticipant(cur, botId).essence < prevEssence) continue;
        }
      } else if (!hook.canOpenNewSlot) {
        const core = [...bot.blueprint.slots].sort((a, b) => (a.bolsterLevel ?? 0) - (b.bolsterLevel ?? 0))[0];
        if (core) {
          cur = bolsterSlot(cur, botId, core.slotId);
          if (getParticipant(cur, botId).essence < prevEssence) continue;
        }
      }
    }

    // 4. Flesh-Weavers Splice (2 Essence) when all 3 primary sockets filled or on core slot
    if (
      bot.faction === 'FLESH_WEAVERS' &&
      bot.essence >= CONFIG.match.costs.fleshSplice
    ) {
      const splicedCount = bot.blueprint.slots.filter((s) => s.spliced).length;
      if (splicedCount < CONFIG.factions.FLESH_WEAVERS.maxSplicedSlots) {
        const spliceTarget = bot.blueprint.slots.find((s) => !s.spliced && s.rune);
        if (spliceTarget) {
          const card = pickBestCardForSlot(cards, spliceTarget, preferredEffects, preferredTriggers, bot.faction, rng);
          cur = spliceSlot(cur, botId, spliceTarget.slotId, card.cardId);
          if (getParticipant(cur, botId).essence < prevEssence) continue;
        }
      }
    }

    // 5. Draft New Rune into any empty primary rune slot (2 Essence)
    if (bot.essence >= CONFIG.match.costs.draftNewRune) {
      const emptyRuneSlot = bot.blueprint.slots.find((s) => !s.rune);
      if (emptyRuneSlot) {
        const card = pickBestCardForSlot(cards, emptyRuneSlot, preferredEffects, preferredTriggers, bot.faction, rng);
        cur = draftNewRune(cur, botId, emptyRuneSlot.slotId, card.cardId);
        if (getParticipant(cur, botId).essence < prevEssence) continue;
      }
    }

    // 6. REACTIVE / General expansion (Open Slot or Bolster)
    if (
      bot.essence >= CONFIG.match.costs.expandWarband &&
      bot.expansionsUsed < CONFIG.match.maxExpansionsPerMatch
    ) {
      if (hook.canOpenNewSlot && bot.blueprint.slots.length < hook.maxSlots) {
        const wantChassis: ChassisId =
          threat === 'ARCANIST_POKE'
            ? 'SKIRMISHER'
            : threat === 'SKIRMISHER_RUSH'
              ? 'VANGUARD'
              : 'ARCANIST';
        const prefRows =
          wantChassis === 'VANGUARD'
            ? (['FRONT', 'MID', 'BACK'] as const)
            : wantChassis === 'ARCANIST'
              ? (['BACK', 'MID', 'FRONT'] as const)
              : (['MID', 'FRONT', 'BACK'] as const);
        const cell = findOpenGridCell(bot.blueprint.slots, prefRows);
        if (cell) {
          cur = openNewSlot(cur, botId, cell.row, cell.col, wantChassis);
          if (getParticipant(cur, botId).essence < prevEssence) continue;
        }
      } else {
        const core = [...bot.blueprint.slots].sort((a, b) => (a.bolsterLevel ?? 0) - (b.bolsterLevel ?? 0))[0];
        if (core) {
          cur = bolsterSlot(cur, botId, core.slotId);
          if (getParticipant(cur, botId).essence < prevEssence) continue;
        }
      }
    }

    // 7. Empower Tier II if 3+ Essence available
    if (bot.essence >= CONFIG.match.costs.empowerTier2) {
      const upTarget = bot.blueprint.slots.find((s) => s.rune && s.rune.tier !== 2);
      if (upTarget) {
        cur = empowerRune(cur, botId, upTarget.slotId, 0);
        if (getParticipant(cur, botId).essence < prevEssence) continue;
      }
    }

    // 8. Clockwork Guild Rewire Trigger (1 Essence): only rewire ON_DEATH on backline Arcanists into ON_EVERY_5S
    if (bot.faction === 'CLOCKWORK_GUILD' && bot.essence >= CONFIG.match.costs.clockworkRewire && cur.round >= 3) {
      const rewireCandidate = bot.blueprint.slots.find(
        (s) => s.rune && s.rune.trigger === 'ON_DEATH' && s.chassis === 'ARCANIST',
      );
      if (rewireCandidate) {
        cur = rewireTrigger(cur, botId, rewireCandidate.slotId, 'ON_EVERY_5S', 0);
        if (getParticipant(cur, botId).essence < prevEssence) continue;
      }
    }

    // 9. Swap Rune (1 Essence) on final round or if a strong faction/counter card is available
    if (bot.essence >= CONFIG.match.costs.swapRune && (cur.round === cur.totalRounds || persona === 'REACTIVE')) {
      const swapTarget = bot.blueprint.slots.find((s) => s.rune && s.rune.tier !== 2);
      if (swapTarget) {
        const bestCard = pickBestCardForSlot(cards, swapTarget, preferredEffects, preferredTriggers, bot.faction, rng);
        if (
          swapTarget.rune &&
          (bestCard.rune.effect !== swapTarget.rune.effect || bestCard.isFactionExclusive)
        ) {
          cur = swapRune(cur, botId, swapTarget.slotId, bestCard.cardId, 0);
          if (getParticipant(cur, botId).essence < prevEssence) continue;
        }
      }
    }

    // Bank remaining Essence (up to 2) for next round
    break;
  }

  // Apply free tactical positioning and directives
  cur = applyFreeFormationAndDirectives(cur, botId, persona, threat);
  return cur;
}

export function runAllBotWorkshops(state: MatchState): MatchState {
  let cur = state;
  for (const p of state.participants) {
    if (p.isBot) {
      cur = runBotWorkshopTurn(cur, p.id);
    }
  }
  return cur;
}

/**
 * Runs an entire 6-round all-bot match headlessly and deterministically (used by balance CLI & replay checks).
 */
export function runHeadlessSoloMatch(setup: SoloMatchConfig): MatchState {
  let state = createMatch({ ...setup, spectateAllBots: true });

  for (let r = 1; r <= state.totalRounds; r++) {
    state = runAllBotWorkshops(state);
    const battleSeed = deriveBattleSeed(state.matchSeed, state.round);
    const blueprints = state.participants.map((p) => p.blueprint);
    const sim = new WarbandSimulation(blueprints, battleSeed);
    sim.runToCompletion();
    const autopsy = sim.getRoundAutopsy(state.round);
    state = resolveRoundComplete(state, autopsy);
    if (state.phase !== 'MATCH_OVER') {
      state = advanceToNextWorkshop(state);
    }
  }

  return state;
}
