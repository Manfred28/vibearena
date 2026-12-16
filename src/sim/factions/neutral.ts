import { CONFIG } from '../../config.ts';
import type { FactionHook } from './hooks.ts';

export const NEUTRAL_FACTION: FactionHook = {
  factionId: 'NEUTRAL',
  displayName: CONFIG.factions.NEUTRAL.name,
  subtitle: CONFIG.factions.NEUTRAL.subtitle,
  passiveName: 'Standard Charter',
  passiveDescription: 'Balanced baseline warband with up to 5 grid slots and no structural restrictions.',
  verbName: null,
  verbCost: 0,
  verbDescription: 'No faction-specific workshop verb.',
  exclusiveEffect: null,
  maxSlots: CONFIG.factions.NEUTRAL.maxSlots,
  canOpenNewSlot: true,
};
