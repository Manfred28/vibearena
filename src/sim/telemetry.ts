import { CONFIG } from '../config.ts';
import type {
  ChassisId,
  FactionId,
  GraveyardEntry,
  NemesisSummary,
  RoundAutopsy,
  RuneSocket,
  SlotAutopsy,
  UnitEntity,
  WarbandAutopsy,
  WarbandBlueprint,
} from './types.ts';

interface MutableSlotStats {
  slotId: string;
  chassis: ChassisId;
  runes: RuneSocket[];
  isRisen: boolean;
  bolsterLevel: number;
  damageDealt: number;
  damageTaken: number;
  damageMitigated: number;
  kills: number;
  runeActivations: number;
  lastAliveTick: number;
}

interface MutableWarbandStats {
  warbandId: string;
  warbandName: string;
  faction: FactionId;
  totalDamageDealt: number;
  totalDamageMitigated: number;
  totalKills: number;
  totalRuneActivations: number;
  eliminatedAtTick: number | null;
  startingMaxHp: number;
  slots: Map<string, MutableSlotStats>;
  // incomingDamage[enemyWarbandId][enemySlotId] = dmg
  incomingByEnemy: Map<string, { total: number; bySlot: Map<string, number> }>;
}

/**
 * Pure deterministic combat telemetry tracker producing RoundAutopsy and Public Graveyard.
 */
export class CombatTelemetry {
  private readonly warbands = new Map<string, MutableWarbandStats>();
  private readonly graveyard: GraveyardEntry[] = [];
  private nextGraveId = 1;

  constructor(blueprints: readonly WarbandBlueprint[], initialUnits: readonly UnitEntity[]) {
    for (const bp of blueprints) {
      const slots = new Map<string, MutableSlotStats>();
      for (const s of bp.slots) {
        const runes: RuneSocket[] = [];
        if (s.rune) runes.push({ ...s.rune, tier: s.rune.tier ?? 1 });
        if (s.secondaryRune) runes.push({ ...s.secondaryRune, tier: s.secondaryRune.tier ?? 1 });
        slots.set(s.slotId, {
          slotId: s.slotId,
          chassis: s.chassis,
          runes,
          isRisen: Boolean(s.isRisen),
          bolsterLevel: s.bolsterLevel ?? 0,
          damageDealt: 0,
          damageTaken: 0,
          damageMitigated: 0,
          kills: 0,
          runeActivations: 0,
          lastAliveTick: 0,
        });
      }
      this.warbands.set(bp.id, {
        warbandId: bp.id,
        warbandName: bp.name,
        faction: bp.faction ?? 'NEUTRAL',
        totalDamageDealt: 0,
        totalDamageMitigated: 0,
        totalKills: 0,
        totalRuneActivations: 0,
        eliminatedAtTick: null,
        startingMaxHp: 0,
        slots,
        incomingByEnemy: new Map(),
      });
    }

    for (const u of initialUnits) {
      const wb = this.warbands.get(u.warbandId);
      if (wb) {
        wb.startingMaxHp += u.maxHp;
      }
    }
  }

  public recordDamage(
    attackerWarbandId: string | null,
    attackerSlotId: string | null,
    target: UnitEntity,
    actualDamageToHpAndShield: number,
    mitigatedAmount: number,
  ): void {
    const targetWb = this.warbands.get(target.warbandId);
    if (targetWb) {
      if (mitigatedAmount > 0) {
        targetWb.totalDamageMitigated += mitigatedAmount;
      }
      const targetSlot = targetWb.slots.get(target.slotId);
      if (targetSlot) {
        if (actualDamageToHpAndShield > 0) {
          targetSlot.damageTaken += actualDamageToHpAndShield;
        }
        if (mitigatedAmount > 0) {
          targetSlot.damageMitigated += mitigatedAmount;
        }
      }

      if (attackerWarbandId && attackerWarbandId !== target.warbandId && actualDamageToHpAndShield > 0) {
        let enemyEntry = targetWb.incomingByEnemy.get(attackerWarbandId);
        if (!enemyEntry) {
          enemyEntry = { total: 0, bySlot: new Map() };
          targetWb.incomingByEnemy.set(attackerWarbandId, enemyEntry);
        }
        enemyEntry.total += actualDamageToHpAndShield;
        if (attackerSlotId) {
          enemyEntry.bySlot.set(
            attackerSlotId,
            (enemyEntry.bySlot.get(attackerSlotId) ?? 0) + actualDamageToHpAndShield,
          );
        }
      }
    }

    if (attackerWarbandId && attackerWarbandId !== target.warbandId && actualDamageToHpAndShield > 0) {
      const attackerWb = this.warbands.get(attackerWarbandId);
      if (attackerWb) {
        attackerWb.totalDamageDealt += actualDamageToHpAndShield;
        if (attackerSlotId) {
          const slotStats = attackerWb.slots.get(attackerSlotId);
          if (slotStats) {
            slotStats.damageDealt += actualDamageToHpAndShield;
          }
        }
      }
    }
  }

  public recordRuneActivation(unit: UnitEntity): void {
    const wb = this.warbands.get(unit.warbandId);
    if (!wb) return;
    wb.totalRuneActivations += 1;
    const slot = wb.slots.get(unit.slotId);
    if (slot) {
      slot.runeActivations += 1;
    }
  }

  public recordUnitDeath(
    victim: UnitEntity,
    killerWarbandId: string | null,
    killerSlotId: string | null,
    tick: number,
  ): void {
    if (killerWarbandId && killerWarbandId !== victim.warbandId) {
      const killerWb = this.warbands.get(killerWarbandId);
      if (killerWb) {
        killerWb.totalKills += 1;
        if (killerSlotId) {
          const slot = killerWb.slots.get(killerSlotId);
          if (slot) slot.kills += 1;
        }
      }
    }

    // Record every non-minion death in the Public Graveyard (normalized to Tier I primary rune)
    if (!victim.isMinion) {
      const victimWb = this.warbands.get(victim.warbandId);
      const primaryRune = victim.runes[0]
        ? {
            trigger: victim.runes[0].trigger,
            effect: victim.runes[0].effect,
            tier: 1 as const,
          }
        : null;

      this.graveyard.push({
        entryId: `grave_${this.nextGraveId++}`,
        originalWarbandId: victim.warbandId,
        originalWarbandName: victimWb?.warbandName ?? victim.warbandId,
        chassis: victim.chassis,
        rune: primaryRune,
        diedAtTick: tick,
      });
    }
  }

  public recordTickSurvival(units: readonly UnitEntity[], tick: number): void {
    const aliveWarbands = new Set<string>();
    for (const u of units) {
      if (u.hp <= 0) continue;
      aliveWarbands.add(u.warbandId);
      const wb = this.warbands.get(u.warbandId);
      if (wb) {
        const slot = wb.slots.get(u.slotId);
        if (slot && tick > slot.lastAliveTick) {
          slot.lastAliveTick = tick;
        }
      }
    }

    for (const wb of this.warbands.values()) {
      if (wb.eliminatedAtTick === null && !aliveWarbands.has(wb.warbandId)) {
        wb.eliminatedAtTick = tick;
      }
    }
  }

  public finalize(
    roundNumber: number,
    seed: number,
    durationTicks: number,
    survivingUnits: readonly UnitEntity[],
    winnerWarbandId: string | null,
  ): RoundAutopsy {
    const remainingHpByWarband = new Map<string, number>();
    for (const u of survivingUnits) {
      if (u.hp <= 0) continue;
      remainingHpByWarband.set(
        u.warbandId,
        (remainingHpByWarband.get(u.warbandId) ?? 0) + u.hp,
      );
      const wb = this.warbands.get(u.warbandId);
      const slot = wb?.slots.get(u.slotId);
      if (slot && durationTicks > slot.lastAliveTick) {
        slot.lastAliveTick = durationTicks;
      }
    }

    // Determine deterministic placements (1st -> last)
    const entries = [...this.warbands.values()];
    entries.sort((a, b) => {
      if (a.warbandId === winnerWarbandId) return -1;
      if (b.warbandId === winnerWarbandId) return 1;

      const aAlive = a.eliminatedAtTick === null ? 1 : 0;
      const bAlive = b.eliminatedAtTick === null ? 1 : 0;
      if (aAlive !== bAlive) return bAlive - aAlive;

      if (a.eliminatedAtTick !== null && b.eliminatedAtTick !== null) {
        if (a.eliminatedAtTick !== b.eliminatedAtTick) {
          return b.eliminatedAtTick - a.eliminatedAtTick; // Survived longer ranks higher
        }
      }

      const aHpPct = (remainingHpByWarband.get(a.warbandId) ?? 0) / Math.max(1, a.startingMaxHp);
      const bHpPct = (remainingHpByWarband.get(b.warbandId) ?? 0) / Math.max(1, b.startingMaxHp);
      if (Math.abs(aHpPct - bHpPct) > 1e-6) return bHpPct - aHpPct;

      if (Math.abs(a.totalDamageDealt - b.totalDamageDealt) > 1e-6) {
        return b.totalDamageDealt - a.totalDamageDealt;
      }
      return a.warbandId.localeCompare(b.warbandId);
    });

    const placements = entries.map((e) => e.warbandId);
    const placementById = new Map<string, number>();
    placements.forEach((id, idx) => placementById.set(id, idx + 1));

    const warbandAutopsies: Record<string, WarbandAutopsy> = {};
    for (const wb of entries) {
      const remHp = remainingHpByWarband.get(wb.warbandId) ?? 0;
      const survivingHpPct = Math.min(1, remHp / Math.max(1, wb.startingMaxHp));

      // Compute primary nemesis
      let nemesis: NemesisSummary | null = null;
      let bestEnemyId: string | null = null;
      let bestEnemyDmg = 0;

      for (const [enemyId, rec] of wb.incomingByEnemy.entries()) {
        if (
          rec.total > bestEnemyDmg ||
          (rec.total === bestEnemyDmg && bestEnemyId !== null && enemyId < bestEnemyId)
        ) {
          bestEnemyDmg = rec.total;
          bestEnemyId = enemyId;
        }
      }

      if (bestEnemyId) {
        const enemyRec = wb.incomingByEnemy.get(bestEnemyId)!;
        const enemyWb = this.warbands.get(bestEnemyId);
        let topSlotId: string | null = null;
        let topSlotDmg = 0;
        for (const [sid, sdmg] of enemyRec.bySlot.entries()) {
          if (sdmg > topSlotDmg || (sdmg === topSlotDmg && topSlotId !== null && sid < topSlotId)) {
            topSlotDmg = sdmg;
            topSlotId = sid;
          }
        }
        const enemySlot = topSlotId ? enemyWb?.slots.get(topSlotId) : undefined;
        nemesis = {
          warbandId: bestEnemyId,
          warbandName: enemyWb?.warbandName ?? bestEnemyId,
          damageDealtToYou: Math.round(bestEnemyDmg),
          topSlotId,
          topSlotChassis: enemySlot?.chassis ?? null,
          topSlotRune: enemySlot?.runes[0] ? { ...enemySlot.runes[0] } : null,
          topSlotDamage: Math.round(topSlotDmg),
        };
      }

      const slotAutopsies: SlotAutopsy[] = [...wb.slots.values()].map((s) => ({
        slotId: s.slotId,
        chassis: s.chassis,
        runes: s.runes.map((r) => ({ ...r })),
        isRisen: s.isRisen,
        bolsterLevel: s.bolsterLevel,
        damageDealt: Math.round(s.damageDealt),
        damageTaken: Math.round(s.damageTaken),
        damageMitigated: Math.round(s.damageMitigated),
        survivalSeconds: Number((s.lastAliveTick / CONFIG.sim.tickRate).toFixed(1)),
        runeActivations: s.runeActivations,
        kills: s.kills,
      }));

      warbandAutopsies[wb.warbandId] = {
        warbandId: wb.warbandId,
        warbandName: wb.warbandName,
        faction: wb.faction,
        placement: placementById.get(wb.warbandId) ?? entries.length,
        eliminatedAtTick: wb.eliminatedAtTick,
        survivingHpPct,
        totalDamageDealt: Math.round(wb.totalDamageDealt),
        totalDamageMitigated: Math.round(wb.totalDamageMitigated),
        totalKills: wb.totalKills,
        totalRuneActivations: wb.totalRuneActivations,
        nemesis,
        slots: slotAutopsies,
      };
    }

    return {
      roundNumber,
      seed,
      durationTicks,
      winnerWarbandId,
      placements,
      warbands: warbandAutopsies,
      graveyard: this.graveyard.map((g) => ({
        ...g,
        rune: g.rune ? { ...g.rune } : null,
      })),
    };
  }
}
