export type OrganId =
  | "JET_FLAGELLA"     // Continuous/burst directional thrust + real torque when off-center
  | "BONE_SPIKE"       // Velocity-scaled puncture damage + knockback on tip contact
  | "BUMPER_SAC"       // High-elasticity bounce pad + Spacebar radial repulse blast
  | "HARPOON_TENDRIL"  // Active elastic tether to reel or whip enemies
  | "RECOIL_SPITTER"   // Fires heavy acid globs + real Newton's 3rd law recoil
  | "GRINDER_MAW"      // Continuous grinding contact damage + brief snare/grip
  | "VOLATILE_BLISTER" // Explodes with massive knockback on hard hit or manual trigger (6s regrow)
  | "CHITIN_PLATE";    // Heavy directional armor (+mass/inertia, 75% dmg reduction on arc)

export type SynergyId =
  | "BOMB_LOBBER"       // VOLATILE_BLISTER + RECOIL_SPITTER
  | "SUPERHEATED_LANCE" // JET_FLAGELLA + BONE_SPIKE
  | "SLINGSHOT_WHIP"    // HARPOON_TENDRIL + BUMPER_SAC
  | "REACTIVE_CARAPACE" // CHITIN_PLATE + VOLATILE_BLISTER
  | "MEAT_HOOK"         // GRINDER_MAW + HARPOON_TENDRIL
  | "PINBALL_THRUSTER"  // JET_FLAGELLA + BUMPER_SAC
  | "SERRATED_RIPPER"   // BONE_SPIKE + GRINDER_MAW
  | "SIEGE_MORTAR";     // RECOIL_SPITTER + CHITIN_PLATE

export type MutationId =
  | "CENTRIFUGE_OVERCLOCK" // High |ω| accelerates all organ cooldowns up to 3x
  | "CHAIN_REACTION"       // Blister/Bumper blast triggers adjacent active organs free (90t ICD)
  | "DOUBLE_TAP_REFLEX"    // Fire weapons fire a 2nd shot 10 ticks later with full recoil
  | "BOUNCY_MEMBRANE"      // Core restitution 1.15 + spin sparks + bonus slam knockback
  | "KINETIC_VAMPIRISM"    // Heavy impacts (>220) heal 20% of damage + 1.5s thrust surge
  | "GRAVITY_STOMACH"      // Holding Boost emits 220px gravity pull on mines, shots, & foes
  | "RIM_WALKER"           // 65% less corrosive rim damage + 45% thrust while in rim
  | "MITOSIS_BUD";         // Every 10s on heavy hit / <50% HP, buds a fast mini-clone for 5s

export type SocketIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7; // 8 radial sockets (0 = Front, clockwise)

export interface OrganMount {
  socket: SocketIndex;
  organId: OrganId;
  mountAngleOffsetRad: number; // Allowed steps: -60°, -30°, 0°, +30°, +60°, or 180° (flipped)
}

export interface ActiveSynergy {
  id: SynergyId;
  socketA: SocketIndex;
  socketB: SocketIndex;
  organA: OrganId;
  organB: OrganId;
}

export interface CreatureBlueprint {
  id: string;
  name: string;
  color: string;        // Bioluminescent accent hue
  organs: OrganMount[]; // 1 to 8 mounted organs
  mutations?: MutationId[]; // Up to 2 Rule-Bender Core Mutations
}

export type ControlScheme = "DIRECTIONAL" | "TANK";

export interface ControlInput {
  moveX: number;        // -1..1 screen-space horizontal intent (DIRECTIONAL mode)
  moveY: number;        // -1..1 screen-space vertical intent (DIRECTIONAL mode)
  throttle: number;     // -1 (reverse) to +1 (forward) (TANK mode)
  turn: number;         // -1 (left) to +1 (right) (Q/E in DIRECTIONAL, A/D in TANK)
  boost: boolean;       // Space: Jet Flagella burst + Bumper blast + Gravity Stomach pull
  firePrimary: boolean; // J / Shift / K / Z / X (and E in TANK): Harpoon, Spitter, Blister
  scheme?: ControlScheme; // Defaults to "DIRECTIONAL"
}

export interface MountedOrganState {
  mount: OrganMount;
  localX: number;       // Precomputed offset from creature core center
  localY: number;
  worldX: number;
  worldY: number;
  worldAngle: number;
  radius: number;
  mass: number;
  restitution: number;
  cooldownTicks: number;
  disabledTicks: number; // Used for Volatile Blister regrow timer
  flashTicks: number;
  synergyCooldownTicks: number; // Internal cooldown for Slingshot Whip / Reactive Carapace
  superheated: boolean;         // Visual & combat state for Superheated Lance
}

export interface ContactPartRef {
  kind: "CORE" | "ORGAN" | "TOY";
  organIndex: number | null;
  organId: OrganId | null;
  toyId?: number | null;
}

export interface ContactEvent {
  bodyAId: number;
  partA: ContactPartRef;
  bodyBId: number;
  partB: ContactPartRef;
  worldX: number;
  worldY: number;
  normalX: number;      // Unit normal pointing A -> B
  normalY: number;
  closingSpeed: number; // Relative speed along contact normal at contact point
  impulseMagnitude: number;
}

export interface ToyContactEvent {
  toyId: number;
  toyKind: ArenaToyKind;
  creatureId: number;
  creaturePart: ContactPartRef;
  worldX: number;
  worldY: number;
  normalX: number; // Unit normal pointing Creature -> Toy
  normalY: number;
  closingSpeed: number;
  impulseMagnitude: number;
}

export type ArenaToyKind = "SPORE_MINE" | "CORAL_PILLAR";

export interface ArenaToyEntity {
  id: number;
  kind: ArenaToyKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  angularVelocity: number;
  forceX: number;
  forceY: number;
  torque: number;
  radius: number;
  mass: number;
  invMass: number;
  momentOfInertia: number;
  invInertia: number;
  restitution: number;
  isStatic: boolean;
  disabledTicks: number; // Used for Spore Mine 8s respawn timer
  flashTicks: number;
  pulsePhase: number;
  homeX: number;
  homeY: number;
}

export interface CreatureEntity {
  id: number;
  blueprintId: string;
  name: string;
  color: string;
  isPlayer: boolean;
  isClone: boolean;
  ownerCreatureId: number | null;
  cloneTicksRemaining: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  angularVelocity: number;
  forceX: number;       // Substep force accumulator (managed by physics.ts)
  forceY: number;
  torque: number;
  coreRadius: number;
  coreRestitution: number;
  totalMass: number;
  invMass: number;
  momentOfInertia: number;
  invInertia: number;
  hp: number;
  maxHp: number;
  organs: MountedOrganState[];
  mutations: MutationId[];
  activeSynergies: ActiveSynergy[];
  chainReactionCooldownTicks: number;
  mitosisCooldownTicks: number;
  vampirismSurgeTicks: number;
  recentBlastHitTicks: number; // Tracks 20-tick AoE blast dampening window
  hitFlashTicks: number;
  wobblePhase: number;
  wobbleAmp: number;
  alive: boolean;
  inCorrosiveRim: boolean;
  lastThrottle: number;
  lastBoost: boolean;
}

export interface TetherConstraint {
  id: number;
  sourceCreatureId: number;
  sourceSocket: SocketIndex;
  targetCreatureId: number; // >0 if latched onto creature, 0 if latched onto arena toy
  targetToyId?: number;     // >0 if latched onto drifting Spore Mine
  restLength: number;
  stiffness: number;
  damping: number;
  ticksRemaining: number;
}

export type ProjectileKind = "ACID_GLOB" | "HARPOON" | "BOMB_GLOB" | "SIEGE_SLUG";

export interface ProjectileEntity {
  id: number;
  ownerCreatureId: number;
  kind: ProjectileKind;
  sourceSocket?: SocketIndex;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  knockback: number;
  ticksRemaining: number;
  explosionRadius?: number;
  pierceRemaining?: number;
  hitCreatureIds?: number[];
}

export type SimEventCueKind =
  | "COLLISION_THUD"
  | "SPIKE_HIT"
  | "SUPERHEATED_HIT"
  | "BUMPER_BOING"
  | "BUMPER_BLAST"
  | "SLINGSHOT_BLAST"
  | "JET_BURST"
  | "SPITTER_FIRE"
  | "ACID_HIT"
  | "BOMB_EXPLODE"
  | "SIEGE_HIT"
  | "HARPOON_FIRE"
  | "HARPOON_LATCH"
  | "GRINDER_SHRED"
  | "BLISTER_EXPLODE"
  | "REACTIVE_BLAST"
  | "MINE_EXPLODE"
  | "CORAL_BOUNCE"
  | "CHITIN_BLOCK"
  | "GRAVITY_PULL"
  | "CHAIN_TRIGGER"
  | "MITOSIS_SPAWN"
  | "VAMPIRISM_HEAL"
  | "CORROSIVE_TICK"
  | "CREATURE_KO"
  | "CALLOUT";

export interface SimEventCue {
  id: number;
  tick: number;
  kind: SimEventCueKind;
  x: number;
  y: number;
  intensity: number; // 0..1.5+
  radius?: number;
  color?: string;
  label?: string;    // Floating combat callout text (e.g. "-34", "MEGA LAUNCH!", "BOMB LOB!")
}

export interface SimSnapshot {
  tick: number;
  seed: number;
  arenaRadius: number;
  safeRadius: number;
  creatures: CreatureEntity[];
  arenaToys: ArenaToyEntity[];
  projectiles: ProjectileEntity[];
  tethers: TetherConstraint[];
  winnerId: string | null;
  hitStopTicks: number;
  cues: SimEventCue[];
  maxPenetrationSeen: number;
}

export type GameMode = "GAUNTLET" | "CHAOS_PIT" | "SANDBOX";

export interface PhysicsStepOptions {
  dragEnabled?: boolean;
  corrosiveRimEnabled?: boolean;
  arenaContainmentEnabled?: boolean;
  knockbackScalingEnabled?: boolean;
  testDriveContainmentRadius?: number;
}
