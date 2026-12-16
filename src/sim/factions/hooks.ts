import type {
  EffectId,
  FactionId,
  MatchParticipant,
  RuneSocket,
  TriggerId,
  UnitEntity,
  WarbandBlueprint,
} from '../types.ts';
import { BARROW_COURT_FACTION } from './barrowCourt.ts';
import { CLOCKWORK_GUILD_FACTION } from './clockworkGuild.ts';
import { FLESH_WEAVERS_FACTION } from './fleshWeavers.ts';
import { NEUTRAL_FACTION } from './neutral.ts';

export interface FactionHook {
  readonly factionId: FactionId;
  readonly displayName: string;
  readonly subtitle: string;
  readonly passiveName: string;
  readonly passiveDescription: string;
  readonly verbName: string | null;
  readonly verbCost: number;
  readonly verbDescription: string;
  readonly exclusiveEffect: EffectId | null;
  readonly maxSlots: number;
  readonly canOpenNewSlot: boolean;

  onMatchStart?(participant: MatchParticipant): void;
  onWorkshopSetup?(participant: MatchParticipant, round: number): void;
  onBattleStart?(blueprint: WarbandBlueprint, spawnedUnits: UnitEntity[]): void;
  onUnitDeath?(unit: UnitEntity, killer: UnitEntity | null): void;
  onRuneTriggered?(unit: UnitEntity, rune: RuneSocket): void;
  modifyTriggerPotency?(unit: UnitEntity, triggerId: TriggerId, basePotency: number): number;
  modifyTriggerInterval?(unit: UnitEntity, triggerId: TriggerId, baseTicks: number): number;
}

export const FACTION_REGISTRY: Record<FactionId, FactionHook> = {
  NEUTRAL: NEUTRAL_FACTION,
  FLESH_WEAVERS: FLESH_WEAVERS_FACTION,
  BARROW_COURT: BARROW_COURT_FACTION,
  CLOCKWORK_GUILD: CLOCKWORK_GUILD_FACTION,
};

export function getFactionHook(faction?: FactionId): FactionHook {
  return FACTION_REGISTRY[faction ?? 'NEUTRAL'] ?? NEUTRAL_FACTION;
}
