import { CONFIG } from '../../config.ts';
import type { FactionHook } from './hooks.ts';

export const CLOCKWORK_GUILD_FACTION: FactionHook = {
  factionId: 'CLOCKWORK_GUILD',
  displayName: CONFIG.factions.CLOCKWORK_GUILD.name,
  subtitle: CONFIG.factions.CLOCKWORK_GUILD.subtitle,
  passiveName: 'Overclocked Capacitor',
  passiveDescription:
    'ON_EVERY_5S triggers fire every 3.5s (210 ticks). Triggering any rune grants +30% move & attack speed for 1.0s.',
  verbName: 'Rewire Trigger',
  verbCost: CONFIG.match.costs.clockworkRewire,
  verbDescription: 'Change the Trigger (WHEN) of any socketed rune to any other trigger.',
  exclusiveEffect: CONFIG.factions.CLOCKWORK_GUILD.exclusiveEffect,
  maxSlots: CONFIG.factions.CLOCKWORK_GUILD.maxSlots,
  canOpenNewSlot: true,

  modifyTriggerInterval(_unit, triggerId, baseTicks) {
    if (triggerId === 'ON_EVERY_5S') {
      return CONFIG.factions.CLOCKWORK_GUILD.overclockIntervalTicks;
    }
    return baseTicks;
  },

  onRuneTriggered(unit) {
    if (unit.hp > 0) {
      unit.overclockTicks = Math.max(
        unit.overclockTicks,
        CONFIG.factions.CLOCKWORK_GUILD.overclockBurstTicks,
      );
    }
  },
};
