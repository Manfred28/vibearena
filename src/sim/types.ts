export type ChassisId = 'VANGUARD' | 'SKIRMISHER' | 'ARCANIST';

export type TriggerId =
  | 'ON_ENGAGE'      // 1x: fires once when first closing within engagement range of an enemy
  | 'ON_FIRST_HIT'   // 1x: fires once the first time unit deals or takes damage
  | 'ON_LOW_HP'      // 1x: fires once when dropping below 40% max HP
  | 'ON_DEATH'       // 1x: fires once when HP reaches 0
  | 'ON_EVERY_5S';   // Repeatable: fires every 300 ticks while alive

export type EffectId =
  | 'SPAWN_MINIONS'  // Summons fragile swarmlings (hard-capped at generation 2)
  | 'SHOCKWAVE'      // Radial knockback impulse + light AoE damage
  | 'MIASMA_POOL'    // Lingering ground hazard pulsing enemy damage every 15 ticks
  | 'SIPHON_TETHER'  // Elastic tether to nearest enemy (3s), slowing & draining HP
  | 'WARD_PULSE';    // Grants nearby allies a temporary flat damage-absorption shield

export type TargetDirective =
  | 'NEAREST'
  | 'HIGHEST_MASS'
  | 'LOWEST_HP'
  | 'BACKLINE';      // Ignores enemy frontliners until crossing enemy midline

export type FormationRow = 'FRONT' | 'MID' | 'BACK';
export type FormationCol = 'LEFT' | 'CENTER' | 'RIGHT';

export interface RuneSocket {
  trigger: TriggerId;
  effect: EffectId;
}

export interface SquadSlot {
  slotId: string;
  row: FormationRow;
  col: FormationCol;
  chassis: ChassisId;
  rune: RuneSocket | null;
  directive: TargetDirective;
}

export interface WarbandBlueprint {
  id: string;
  name: string;
  color: string;
  slots: SquadSlot[]; // Phase 1: 3 to 5 active slots on the 3x3 grid
}

export interface UnitEntity {
  id: number;
  warbandId: string;
  slotId: string;
  row: FormationRow;
  chassis: ChassisId;
  rune: RuneSocket | null;
  directive: TargetDirective;
  isMinion: boolean;
  generation: number; // 0 = base unit; max 2 for spawned minions
  parentId: number | null;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  radius: number;
  mass: number;
  hp: number;
  maxHp: number;
  shieldHp: number;
  shieldTicksRemaining: number;
  attackCooldown: number;
  runeCooldown: number;
  oneShotFired: boolean;
  tetherTargetId: number | null;
  tetherTicksRemaining: number;
  tetherDrainPerTick: number;
  tetherSlowFactor: number;
  swiftStepTicks: number;
  lastTargetId: number | null;
  lungeTicks: number;
  shieldBlockFlashTicks: number;
  hitFlashTicks: number;
}

export interface ProjectileEntity {
  id: number;
  warbandId: string;
  sourceUnitId: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  ticksRemaining: number;
}

export interface HazardZone {
  id: number;
  warbandId: string; // Friendly units are immune
  x: number;
  y: number;
  radius: number;
  damagePerPulse: number;
  ticksRemaining: number;
  maxTicks: number;
  pulseCountdown: number;
}

export type VisualEventKind =
  | 'SHOCKWAVE'
  | 'WARD_PULSE'
  | 'SPAWN_MINIONS'
  | 'SIPHON_BURST'
  | 'SHIELD_BLOCK'
  | 'MELEE_SLASH';

export interface VisualEvent {
  id: number;
  kind: VisualEventKind;
  warbandId: string;
  x: number;
  y: number;
  tx?: number;
  ty?: number;
  radius: number;
  angle?: number;
  ticksRemaining: number;
  maxTicks: number;
}

export interface WarbandMeta {
  id: string;
  name: string;
  color: string;
}

export interface SimSnapshot {
  tick: number;
  seed: number;
  arenaRadius: number;
  safeZoneRadius: number;
  warbands: WarbandMeta[];
  units: UnitEntity[];
  projectiles: ProjectileEntity[];
  hazards: HazardZone[];
  visualEvents: VisualEvent[];
  aliveByWarband: Record<string, number>;
  winnerWarbandId: string | null;
  peakUnitCount: number;
}

export const ALL_CHASSIS: readonly ChassisId[] = ['VANGUARD', 'SKIRMISHER', 'ARCANIST'];
export const ALL_TRIGGERS: readonly TriggerId[] = [
  'ON_ENGAGE',
  'ON_FIRST_HIT',
  'ON_LOW_HP',
  'ON_DEATH',
  'ON_EVERY_5S',
];
export const ALL_EFFECTS: readonly EffectId[] = [
  'SPAWN_MINIONS',
  'SHOCKWAVE',
  'MIASMA_POOL',
  'SIPHON_TETHER',
  'WARD_PULSE',
];
export const ALL_DIRECTIVES: readonly TargetDirective[] = [
  'NEAREST',
  'HIGHEST_MASS',
  'LOWEST_HP',
  'BACKLINE',
];
export const ALL_ROWS: readonly FormationRow[] = ['FRONT', 'MID', 'BACK'];
export const ALL_COLS: readonly FormationCol[] = ['LEFT', 'CENTER', 'RIGHT'];
