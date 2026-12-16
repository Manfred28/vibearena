import type { SimSnapshot, UnitEntity, WarbandBlueprint } from '../types.ts';

/**
 * Reserved Phase 2 FactionHook extension interface.
 * Intentionally inactive during Phase 0 & Phase 1 per scope fence.
 */
export interface FactionHook {
  readonly factionId: string;
  readonly displayName: string;
  onWarbandDeploy?(blueprint: WarbandBlueprint, spawnedUnits: UnitEntity[]): void;
  onTickStart?(snapshot: Readonly<SimSnapshot>): void;
  onUnitDamaged?(attacker: UnitEntity | null, defender: UnitEntity, amount: number): number;
  onUnitDeath?(unit: UnitEntity): void;
}
