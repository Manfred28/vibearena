import { CONFIG } from '../../config.ts';
import type { FactionHook } from './hooks.ts';

export const BARROW_COURT_FACTION: FactionHook = {
  factionId: 'BARROW_COURT',
  displayName: CONFIG.factions.BARROW_COURT.name,
  subtitle: CONFIG.factions.BARROW_COURT.subtitle,
  passiveName: "Death's Echo",
  passiveDescription:
    'ON_DEATH runes fire at 3.2× potency (up from 2.5×). Non-minion deaths enter the Public Graveyard.',
  verbName: 'Necromantic Harvest',
  verbCost: CONFIG.match.costs.barrowHarvest,
  verbDescription:
    'Raise a Risen Copy from the previous round’s Graveyard (75% max HP, -2% max HP/sec decay; max 2/round).',
  exclusiveEffect: CONFIG.factions.BARROW_COURT.exclusiveEffect,
  maxSlots: CONFIG.factions.BARROW_COURT.maxSlots,
  canOpenNewSlot: true,

  onWorkshopSetup(participant) {
    participant.harvestsUsedThisRound = 0;
  },

  modifyTriggerPotency(_unit, triggerId, basePotency) {
    if (triggerId === 'ON_DEATH') {
      return CONFIG.factions.BARROW_COURT.onDeathPotency;
    }
    return basePotency;
  },
};
