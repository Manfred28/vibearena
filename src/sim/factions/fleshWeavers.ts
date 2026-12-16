import { CONFIG } from '../../config.ts';
import type { FactionHook } from './hooks.ts';

export const FLESH_WEAVERS_FACTION: FactionHook = {
  factionId: 'FLESH_WEAVERS',
  displayName: CONFIG.factions.FLESH_WEAVERS.name,
  subtitle: CONFIG.factions.FLESH_WEAVERS.subtitle,
  passiveName: 'Stitched Monstrosity',
  passiveDescription:
    'Warband capped at 3 squad slots (Bolster allowed, Open Slot disabled). All base units gain +25% max HP and +25% mass.',
  verbName: 'Splice',
  verbCost: CONFIG.match.costs.fleshSplice,
  verbDescription:
    'Unlock a 2nd rune socket on a slot and socket a drafted rune into it (max 2 spliced slots per warband).',
  exclusiveEffect: CONFIG.factions.FLESH_WEAVERS.exclusiveEffect,
  maxSlots: CONFIG.factions.FLESH_WEAVERS.maxSlots,
  canOpenNewSlot: false,

  onBattleStart(_blueprint, spawnedUnits) {
    const cfg = CONFIG.factions.FLESH_WEAVERS;
    for (const u of spawnedUnits) {
      if (u.isMinion) continue;
      u.maxHp = Math.round(u.maxHp * cfg.hpMult);
      u.hp = u.maxHp;
      u.mass = Number((u.mass * cfg.massMult).toFixed(3));
      u.radius = Number((u.radius * 1.07).toFixed(2));
    }
  },
};
