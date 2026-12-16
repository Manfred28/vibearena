export type ChassisId = 'VANGUARD' | 'SKIRMISHER' | 'ARCANIST';

export type FactionId = 'NEUTRAL' | 'FLESH_WEAVERS' | 'BARROW_COURT' | 'CLOCKWORK_GUILD';

export type BotPersona = 'SPECIALIST' | 'TEMPO' | 'REACTIVE' | 'RANDOM';

export type TriggerId =
  | 'ON_ENGAGE'      // 1x: fires once when first closing within engagement range of an enemy
  | 'ON_FIRST_HIT'   // 1x: fires once the first time unit deals or takes damage
  | 'ON_LOW_HP'      // 1x: fires once when dropping below 40% max HP
  | 'ON_DEATH'       // 1x: fires once when HP reaches 0
  | 'ON_EVERY_5S';   // Repeatable: fires every 300 ticks while alive (210 for Clockwork Guild)

export type BaseEffectId =
  | 'SPAWN_MINIONS'  // Summons fragile swarmlings (hard-capped at generation 2)
  | 'SHOCKWAVE'      // Radial knockback impulse + light AoE damage
  | 'MIASMA_POOL'    // Lingering ground hazard pulsing enemy damage every 15 ticks
  | 'SIPHON_TETHER'  // Elastic tether to nearest enemy (3s), slowing & draining HP
  | 'WARD_PULSE';    // Grants nearby allies a temporary flat damage-absorption shield

export type FactionEffectId =
  | 'ACID_BILE'      // Flesh-Weavers: corrosive glob stripping shields & applying armor break
  | 'SOUL_SHACKLE'   // Barrow Court: curses enemy; dying while shackled raises a skeleton swarmling
  | 'ARC_TESLA';     // Clockwork Guild: chain lightning across 3 enemies interrupting attacks

export type EffectId = BaseEffectId | FactionEffectId;

export type TargetDirective =
  | 'NEAREST'
  | 'HIGHEST_MASS'
  | 'LOWEST_HP'
  | 'BACKLINE';      // Ignores enemy frontliners until crossing enemy midline

export type FormationRow = 'FRONT' | 'MID' | 'BACK';
export type FormationCol = 'LEFT' | 'CENTER' | 'RIGHT';

export type RuneTier = 1 | 2;

export interface RuneSocket {
  trigger: TriggerId;
  effect: EffectId;
  tier?: RuneTier; // defaults to 1
}

export interface SquadSlot {
  slotId: string;
  row: FormationRow;
  col: FormationCol;
  chassis: ChassisId;
  rune: RuneSocket | null;
  secondaryRune?: RuneSocket | null; // Flesh-Weavers Splice 2nd socket
  spliced?: boolean;
  bolsterLevel?: number; // Number of Bolster Slot upgrades on this slot
  isRisen?: boolean; // Barrow Court Harvested Risen Copy
  risenSourceWarbandId?: string;
  directive: TargetDirective;
}

export interface WarbandBlueprint {
  id: string;
  name: string;
  color: string;
  faction?: FactionId; // defaults to NEUTRAL
  slots: SquadSlot[];
}

export interface ActiveTether {
  targetId: number;
  ticksRemaining: number;
  drainPerTick: number;
  slowFactor: number;
  convertOverhealToShield: boolean;
}

export interface UnitEntity {
  id: number;
  warbandId: string;
  faction: FactionId;
  slotId: string;
  row: FormationRow;
  chassis: ChassisId;
  rune: RuneSocket | null; // primary rune (mirrors runes[0] ?? null)
  runes: RuneSocket[];     // 0, 1, or 2 (Flesh-Weavers Splice) independent sockets
  directive: TargetDirective;
  isMinion: boolean;
  isRisen: boolean;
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
  shieldAegisTier2: boolean; // WARD_PULSE II speed + melee reflect flag
  attackCooldown: number;
  runeCooldown: number;       // mirrors runeCooldowns[0] ?? 0
  runeCooldowns: number[];    // per-socket repeatable cooldowns
  oneShotFired: boolean;      // mirrors runeOneShotFired[0] ?? false
  runeOneShotFired: boolean[];// per-socket one-shot flags
  tetherTargetId: number | null; // mirrors tethers[0]?.targetId ?? null
  tetherTicksRemaining: number;  // mirrors tethers[0]?.ticksRemaining ?? 0
  tetherDrainPerTick: number;
  tetherSlowFactor: number;
  tethers: ActiveTether[];       // supports Tier II Twin Conduit (up to 2)
  swiftStepTicks: number;
  overclockTicks: number;        // Clockwork Guild +30% speed & attack speed
  armorBreakTicks: number;       // Flesh-Weavers Acid Bile +20% damage taken
  soulShackleTicks: number;      // Barrow Court Soul Shackle curse timer
  soulShackleCasterWarbandId: string | null;
  soulShackleTier2: boolean;
  teslaSlowTicks: number;        // Clockwork Arc Tesla II brief slow
  volatileExplosionPotency: number; // SPAWN_MINIONS II Volatile Brood death shockwave
  lastTargetId: number | null;
  lungeTicks: number;
  recoilTicks: number;
  recoilAngle: number;
  shieldBlockFlashTicks: number;
  hitFlashTicks: number;
}

export interface ProjectileEntity {
  id: number;
  warbandId: string;
  sourceUnitId: number;
  sourceSlotId: string;
  kind: 'ARCANE_BOLT' | 'ACID_BILE';
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  ticksRemaining: number;
  ignoreTowerShield?: boolean;
  shieldDamageMult?: number;
  armorBreakTicks?: number;
  splashRadius?: number;
}

export interface HazardZone {
  id: number;
  warbandId: string; // Friendly units are immune
  sourceSlotId: string;
  x: number;
  y: number;
  radius: number;
  damagePerPulse: number;
  ticksRemaining: number;
  maxTicks: number;
  pulseCountdown: number;
  isTier2: boolean; // Creeping Blight drifts toward enemies & halves shield gains
}

export interface DelayedEffect {
  id: number;
  kind: 'SHOCKWAVE_AFTERSHOCK';
  warbandId: string;
  casterId: number;
  sourceSlotId: string;
  x: number;
  y: number;
  radius: number;
  damage: number;
  impulse: number;
  ticksRemaining: number;
}

export type VisualEventKind =
  | 'SHOCKWAVE'
  | 'SHOCKWAVE_AFTERSHOCK'
  | 'WARD_PULSE'
  | 'SPAWN_MINIONS'
  | 'SIPHON_BURST'
  | 'SHIELD_BLOCK'
  | 'MELEE_SLASH'
  | 'ACID_SPLASH'
  | 'SOUL_SHACKLE'
  | 'ARC_TESLA';

export interface VisualEvent {
  id: number;
  kind: VisualEventKind;
  warbandId: string;
  x: number;
  y: number;
  tx?: number;
  ty?: number;
  points?: Array<{ x: number; y: number }>; // For multi-jump Arc Tesla chains
  radius: number;
  angle?: number;
  ticksRemaining: number;
  maxTicks: number;
}

export type CombatCueKind =
  | 'MELEE_HIT'
  | 'SHIELD_BLOCK'
  | 'PROJECTILE_LAUNCH'
  | 'UNIT_DEATH'
  | 'RUNE_FIRE'
  | 'TESLA_STUN'
  | 'SOUL_SHACKLE';

export interface CombatCue {
  id: number;
  tick: number;
  kind: CombatCueKind;
  warbandId: string;
  x: number;
  y: number;
  vx?: number;
  vy?: number;
  angle?: number;
  radius?: number;
  effect?: EffectId;
  projectileKind?: 'ARCANE_BOLT' | 'ACID_BILE';
  tier?: RuneTier;
  isMinion?: boolean;
}

export interface WarbandMeta {
  id: string;
  name: string;
  color: string;
  faction: FactionId;
}

export interface GraveyardEntry {
  entryId: string;
  originalWarbandId: string;
  originalWarbandName: string;
  chassis: ChassisId;
  rune: RuneSocket | null; // Always stored as Tier I
  diedAtTick: number;
}

export interface SlotAutopsy {
  slotId: string;
  chassis: ChassisId;
  runes: RuneSocket[];
  isRisen: boolean;
  bolsterLevel: number;
  damageDealt: number;
  damageTaken: number;
  damageMitigated: number;
  survivalSeconds: number;
  runeActivations: number;
  kills: number;
}

export interface NemesisSummary {
  warbandId: string;
  warbandName: string;
  damageDealtToYou: number;
  topSlotId: string | null;
  topSlotChassis: ChassisId | null;
  topSlotRune: RuneSocket | null;
  topSlotDamage: number;
}

export interface WarbandAutopsy {
  warbandId: string;
  warbandName: string;
  faction: FactionId;
  placement: number; // 1 = winner, 2 = 2nd, ...
  eliminatedAtTick: number | null;
  survivingHpPct: number;
  totalDamageDealt: number;
  totalDamageMitigated: number;
  totalKills: number;
  totalRuneActivations: number;
  nemesis: NemesisSummary | null;
  slots: SlotAutopsy[];
}

export interface RoundAutopsy {
  roundNumber: number;
  seed: number;
  durationTicks: number;
  winnerWarbandId: string | null;
  placements: string[]; // warbandIds ordered 1st -> last
  warbands: Record<string, WarbandAutopsy>;
  graveyard: GraveyardEntry[];
}

export interface DraftCard {
  cardId: string;
  rune: RuneSocket;
  isFactionExclusive?: boolean;
}

export interface MatchParticipant {
  id: string;
  name: string;
  color: string;
  faction: FactionId;
  isBot: boolean;
  botPersona?: BotPersona;
  blueprint: WarbandBlueprint;
  essence: number;
  points: number;
  expansionsUsed: number;
  harvestsUsedThisRound: number;
  cumulativeHpPct: number;
  cumulativeKills: number;
  placementHistory: number[];
}

export type MatchPhase = 'SETUP' | 'WORKSHOP' | 'BATTLE' | 'AUTOPSY' | 'MATCH_OVER';

export interface MatchState {
  matchSeed: number;
  round: number; // 1..6
  totalRounds: number;
  phase: MatchPhase;
  spectateAllBots: boolean;
  participants: MatchParticipant[];
  mirroredDraft: DraftCard[];
  publicGraveyard: GraveyardEntry[];
  roundHistory: RoundAutopsy[];
  lastAutopsy: RoundAutopsy | null;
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
  delayedEffects: DelayedEffect[];
  visualEvents: VisualEvent[];
  combatCues: CombatCue[];
  aliveByWarband: Record<string, number>;
  winnerWarbandId: string | null;
  peakUnitCount: number;
}

export const ALL_CHASSIS: readonly ChassisId[] = ['VANGUARD', 'SKIRMISHER', 'ARCANIST'];
export const ALL_FACTIONS: readonly FactionId[] = [
  'FLESH_WEAVERS',
  'BARROW_COURT',
  'CLOCKWORK_GUILD',
  'NEUTRAL',
];
export const ALL_TRIGGERS: readonly TriggerId[] = [
  'ON_ENGAGE',
  'ON_FIRST_HIT',
  'ON_LOW_HP',
  'ON_DEATH',
  'ON_EVERY_5S',
];
export const BASE_EFFECTS: readonly BaseEffectId[] = [
  'SPAWN_MINIONS',
  'SHOCKWAVE',
  'MIASMA_POOL',
  'SIPHON_TETHER',
  'WARD_PULSE',
];
export const FACTION_EFFECTS: readonly FactionEffectId[] = [
  'ACID_BILE',
  'SOUL_SHACKLE',
  'ARC_TESLA',
];
export const ALL_EFFECTS: readonly EffectId[] = [...BASE_EFFECTS, ...FACTION_EFFECTS];
export const ALL_DIRECTIVES: readonly TargetDirective[] = [
  'NEAREST',
  'HIGHEST_MASS',
  'LOWEST_HP',
  'BACKLINE',
];
export const ALL_ROWS: readonly FormationRow[] = ['FRONT', 'MID', 'BACK'];
export const ALL_COLS: readonly FormationCol[] = ['LEFT', 'CENTER', 'RIGHT'];
