export type OrganId =
  | "JET_FLAGELLA"     // Continuous/burst directional thrust + real torque when off-center
  | "BONE_SPIKE"       // Velocity-scaled puncture damage + knockback on tip contact
  | "BUMPER_SAC"       // High-elasticity bounce pad + Spacebar radial repulse blast
  | "HARPOON_TENDRIL"  // Active elastic tether to reel or whip enemies
  | "RECOIL_SPITTER"   // Fires heavy acid globs + real Newton's 3rd law recoil
  | "GRINDER_MAW"      // Continuous grinding contact damage + brief snare/grip
  | "VOLATILE_BLISTER" // Explodes with massive knockback on hard hit or manual trigger (6s regrow)
  | "CHITIN_PLATE";    // Heavy directional armor (+mass/inertia, 75% dmg reduction on arc)

export type SocketIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7; // 8 radial sockets (0 = Front, clockwise)

export interface OrganMount {
  socket: SocketIndex;
  organId: OrganId;
  mountAngleOffsetRad: number; // Allowed steps: -60°, -30°, 0°, +30°, +60°, or 180° (flipped)
}

export interface CreatureBlueprint {
  id: string;
  name: string;
  color: string;        // Bioluminescent accent hue
  organs: OrganMount[]; // 1 to 8 mounted organs
}

export interface ControlInput {
  throttle: number;     // -1 (reverse) to +1 (forward)
  turn: number;         // -1 (left) to +1 (right)
  boost: boolean;       // Space: Jet Flagella burst + Bumper blast
  firePrimary: boolean; // J / E / Shift: Harpoon, Recoil Spitter, manual Blister detonate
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
}

export interface ContactPartRef {
  kind: "CORE" | "ORGAN";
  organIndex: number | null;
  organId: OrganId | null;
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

export interface CreatureEntity {
  id: number;
  blueprintId: string;
  name: string;
  color: string;
  isPlayer: boolean;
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
  totalMass: number;
  invMass: number;
  momentOfInertia: number;
  invInertia: number;
  hp: number;
  maxHp: number;
  organs: MountedOrganState[];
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
  targetCreatureId: number;
  restLength: number;
  stiffness: number;
  damping: number;
  ticksRemaining: number;
}

export interface ProjectileEntity {
  id: number;
  ownerCreatureId: number;
  kind: "ACID_GLOB" | "HARPOON";
  sourceSocket?: SocketIndex;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  knockback: number;
  ticksRemaining: number;
}

export type SimEventCueKind =
  | "COLLISION_THUD"
  | "SPIKE_HIT"
  | "BUMPER_BOING"
  | "BUMPER_BLAST"
  | "JET_BURST"
  | "SPITTER_FIRE"
  | "ACID_HIT"
  | "HARPOON_FIRE"
  | "HARPOON_LATCH"
  | "GRINDER_SHRED"
  | "BLISTER_EXPLODE"
  | "CHITIN_BLOCK"
  | "CORROSIVE_TICK"
  | "CREATURE_KO";

export interface SimEventCue {
  id: number;
  tick: number;
  kind: SimEventCueKind;
  x: number;
  y: number;
  intensity: number; // 0..1+
  radius?: number;
  color?: string;
}

export interface SimSnapshot {
  tick: number;
  seed: number;
  arenaRadius: number;
  safeRadius: number;
  creatures: CreatureEntity[];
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
}
