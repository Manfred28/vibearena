import type { RoundAutopsy, SlotAutopsy, WarbandAutopsy } from '../sim/types.ts';
import { formatRuneSummary } from './workshop.ts';

export interface AutopsyHighlight {
  slotId: string;
  severity: 'warn' | 'good';
  message: string;
}

export function getPlacementOrdinal(placement: number): string {
  if (placement === 1) return '1st';
  if (placement === 2) return '2nd';
  if (placement === 3) return '3rd';
  return `${placement}th`;
}

export function analyzeSlotWarnings(
  warband: WarbandAutopsy,
  matchDurationSec: number,
): AutopsyHighlight[] {
  const highlights: AutopsyHighlight[] = [];

  for (const slot of warband.slots) {
    if (slot.runes.length > 0 && slot.runeActivations === 0) {
      highlights.push({
        slotId: slot.slotId,
        severity: 'warn',
        message: `${slot.slotId.replace('_', ' ')} (${slot.chassis}) died at ${slot.survivalSeconds}s before ${formatRuneSummary(slot.runes[0])} ever fired.`,
      });
    } else if (slot.chassis === 'ARCANIST' && slot.survivalSeconds < Math.min(6, matchDurationSec * 0.4)) {
      highlights.push({
        slotId: slot.slotId,
        severity: 'warn',
        message: `${slot.slotId.replace('_', ' ')} Arcanist was eliminated early (${slot.survivalSeconds}s) — consider Shockwave peel or backline repositioning.`,
      });
    }
  }

  return highlights;
}

export function getTopSlotByDamage(slots: readonly SlotAutopsy[]): SlotAutopsy | null {
  if (slots.length === 0) return null;
  let best = slots[0];
  for (let i = 1; i < slots.length; i++) {
    if (slots[i].damageDealt > best.damageDealt) best = slots[i];
  }
  return best;
}

export function summarizeNemesisHeadline(autopsy: RoundAutopsy, warbandId: string): string {
  const wb = autopsy.warbands[warbandId];
  if (!wb?.nemesis) return 'No enemy dealt significant damage to your warband this round.';
  const nem = wb.nemesis;
  const runeStr = nem.topSlotRune ? ` (${formatRuneSummary(nem.topSlotRune)})` : '';
  const slotStr = nem.topSlotChassis ? ` led by ${nem.topSlotChassis}${runeStr}` : '';
  return `${nem.warbandName} dealt ${nem.damageDealtToYou} dmg to your warband${slotStr}.`;
}
