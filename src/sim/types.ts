export type CoreBodyPlanId =
  | "DART"
  | "DRIFTER"
  | "LEVIATHAN"
  | "NAUTILUS"
  | "SIPHONOPHORE";

export type OrganSizeClass = "SMALL" | "MEDIUM" | "LARGE";

export type OrganId =
  | "CALCIFIED_SPINE"  // 1-Bio structural bone segment + 1-hop Neural Conduit for synergies
  | "JET_FLAGELLA"     // Continuous/burst directional thrust + real torque when off-center
  | "BONE_SPIKE"       // Velocity-scaled puncture damage + 1.35x limb-shear on high-speed whip hits
  | "BUMPER_SAC"       // High-elasticity bounce pad + Spacebar/RMB radial repulse blast
  | "HARPOON_TENDRIL"  // Active elastic tether to reel or whip enemies & mines
  | "RECOIL_SPITTER"   // Fires heavy acid globs + real Newton's 3rd law recoil
  | "GRINDER_MAW"      // Large Depth-1 jaw: continuous shred + 1.35x limb damage + snare
  | "VOLATILE_BLISTER" // Explodes with massive knockback on hard hit or manual trigger (6s regrow)
  | "CHITIN_PLATE"     // Large Depth-1 Bulwark: dense 135-HP armor shield, 75% dmg reduction
  | "BIO_ANCHOR"       // Medium Depth-1/2 terrain hook: latches Reef Rocks or Rim for slingshot swings or bracing
  | "VOLTAIC_NODE"     // Small Depth-1/3 bio-capacitor: charges from motion/hits, forms tripwires & soft-disrupt arcs
  | "INK_VENT";        // Medium Depth-1/2 fluid nozzle: emits lingering ink drag cloud slowing enemy shots

export type SynergyId =
  | "BOMB_LOBBER"       // VOLATILE_BLISTER + RECOIL_SPITTER
  | "SUPERHEATED_LANCE" // JET_FLAGELLA + BONE_SPIKE
  | "SLINGSHOT_WHIP"    // HARPOON_TENDRIL + BUMPER_SAC
  | "REACTIVE_CARAPACE" // CHITIN_PLATE + VOLATILE_BLISTER
  | "MEAT_HOOK"         // GRINDER_MAW + HARPOON_TENDRIL
  | "PINBALL_THRUSTER"  // JET_FLAGELLA + BUMPER_SAC
  | "SERRATED_RIPPER"   // BONE_SPIKE + GRINDER_MAW
  | "SIEGE_MORTAR"      // RECOIL_SPITTER + CHITIN_PLATE
  | "PENDULUM_SCYTHE"   // BIO_ANCHOR + BONE_SPIKE
  | "ANCHORED_HOWITZER" // BIO_ANCHOR + RECOIL_SPITTER
  | "TESLA_TETHER"      // VOLTAIC_NODE + HARPOON_TENDRIL
  | "FARADAY_SHELL"     // VOLTAIC_NODE + CHITIN_PLATE
  | "DEPTH_CHARGE_PLUME"// INK_VENT + VOLATILE_BLISTER
  | "WHIRLPOOL_GULLET"; // INK_VENT + GRINDER_MAW

export type MutationId =
  | "CENTRIFUGE_OVERCLOCK" // High |ω| accelerates all organ cooldowns up to 3x
  | "CHAIN_REACTION"       // Blister/Bumper blast triggers nearby active organs free (90t ICD)
  | "DOUBLE_TAP_REFLEX"    // Fire weapons fire a 2nd shot 10 ticks later with full recoil
  | "BOUNCY_MEMBRANE"      // Core restitution 1.15 + spin sparks + bonus slam knockback
  | "KINETIC_VAMPIRISM"    // Heavy impacts heal 28% of damage + 1.6s thrust surge
  | "GRAVITY_STOMACH"      // Holding Boost emits 220px gravity pull on mines, scrap, shots, & foes
  | "RIM_WALKER"           // Current Rider: +50% thrust in Abyssal Current & +14% open-water speed
  | "MITOSIS_BUD";         // Every 10s on heavy hit / <50% HP, buds a fast mini-clone for 5s

export type OrganDepth = 1 | 2 | 3 | 4;

export interface OrganNode {
  nodeId: string;           // Stable deterministic ID (e.g. "n1", "n2")
  parentId: "CORE" | string;// Attached to CORE or another OrganNode
  organId: OrganId;
  localX: number;           // Position in creature local space (relative to Core center)
  localY: number;
  mountAngleRad: number;    // Outward/aim orientation in creature local space
  depth: OrganDepth;        // 1 = on Core, 2..3 = branches (4 for Dart small tips)
  mountSegment?: "CORE" | "TAIL"; // Siphonophore rear pendulum lobe mount
}

export interface ActiveSynergy {
  id: SynergyId;
  nodeIdA: string;
  nodeIdB: string;
  organA: OrganId;
  organB: OrganId;
  viaSpineNodeId?: string;  // Present when bridged via a 1-hop Calcified Spine conduit
  viaCoreConduit?: boolean; // Present when bridged via Drifter's Core Neural Membrane
}

export interface CreatureBlueprint {
  id: string;
  name: string;
  color: string;               // Bioluminescent accent hue
  coreBodyPlan?: CoreBodyPlanId; // Defaults to "DRIFTER"
  organs: OrganNode[];         // Freeform branching organ tree (up to 16 organs, depth <= 3)
  mutations?: MutationId[];    // Up to 2 Rule-Bender Core Mutations
}

export type ControlScheme = "MOUSE_AIM" | "KEYBOARD" | "TANK";

export interface ControlInput {
  moveX: number;          // -1..1 world-space horizontal intent (WASD)
  moveY: number;          // -1..1 world-space vertical intent (WASD)
  throttle: number;       // -1..1 forward/reverse throttle along facing (TANK mode & unit torque tests)
  turn: number;           // -1 (left) to +1 (right) (A/D in TANK, Q/E in KEYBOARD)
  boost: boolean;         // RMB or Space: Jet burst + Bumper blast + Gravity Stomach pull
  firePrimary: boolean;   // LMB or J/Shift: Harpoon, Spitter, Blister
  aimWorldX?: number;     // World-space mouse target X (MOUSE_AIM)
  aimWorldY?: number;     // World-space mouse target Y (MOUSE_AIM)
  hasAimTarget?: boolean; // True when mouse aim target is active
  scheme?: ControlScheme; // Defaults to "MOUSE_AIM"
}

export interface MountedOrganState {
  node: OrganNode;
  localX: number;
  localY: number;
  worldX: number;
  worldY: number;
  worldAngle: number;
  radius: number;
  mass: number;
  restitution: number;
  hp: number;
  maxHp: number;
  severed: boolean;
  cooldownTicks: number;
  maxCooldownTicks: number;     // Last applied cooldown duration for on-organ radial recharge arc
  readyPulseTicks: number;      // Brief glow pulse when cooldown finishes (0->ready transition)
  disabledTicks: number;        // Used for Volatile Blister regrow timer
  flashTicks: number;
  synergyCooldownTicks: number; // Internal cooldown for Slingshot Whip / Reactive Carapace
  superheated: boolean;         // Visual & combat state for Superheated Lance
  tipSpeed: number;             // Tangential + linear world speed of organ (px/s) for whip trails
  telegraphTicks?: number;      // Active heavy weapon charge countdown (>0 while winding up)
  telegraphMaxTicks?: number;   // Total charge duration for visual sightline progress
  voltaicCharge?: number;       // 0..100 kinetic/impact charge level on VOLTAIC_NODE
}

export interface ContactPartRef {
  kind: "CORE" | "ORGAN" | "TOY";
  organIndex: number | null;
  organId: OrganId | null;
  nodeId?: string | null;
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

export type ArenaMapId =
  | "OPEN_ABYSS"
  | "VOLCANIC_CALDERA"
  | "THERMAL_TRENCH"
  | "REEF_CLUSTER";

export interface ArenaCurrentLane {
  x: number;
  y: number;
  halfLength: number;
  halfWidth: number;
  dirX: number;
  dirY: number;
  force: number;
}

export type ArenaToyKind = "SPORE_MINE" | "REEF_ROCK";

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
  disabledTicks: number; // Used for Spore Mine respawn timer
  flashTicks: number;
  pulsePhase: number;
  homeX: number;
  homeY: number;
  armedTicks?: number;        // >0 when batted into a live depth-charge
  armedByCreatureId?: number; // Creature that batted this mine
  armGraceTicks?: number;     // Brief self-immunity window after batting
}

export interface EdibleScrapEntity {
  id: number;
  organId: OrganId;
  sourceCreatureId: number;
  color: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  angularVelocity: number;
  forceX: number;
  forceY: number;
  radius: number;
  ticksRemaining: number;
  pickupImmunityTicks: number; // Prevents severed owner from re-eating on frame 0
}

export interface BiomassBloomEntity {
  id: number;
  x: number;
  y: number;
  radius: number;
  isApex: boolean;
  pulsePhase: number;
}

export interface InkCloudEntity {
  id: number;
  ownerCreatureId: number;
  x: number;
  y: number;
  radius: number;
  ticksRemaining: number;
  maxTicks: number;
  ignitedTicks: number;
  hasWhirlpool: boolean;
}

export interface ElectricArcVisual {
  id: number;
  sourceCreatureId: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind: "TRIPWIRE" | "DISCHARGE" | "TETHER";
  ticksRemaining: number;
  color?: string;
}

export interface CreatureEntity {
  id: number;
  blueprintId: string;
  name: string;
  color: string;
  coreBodyPlan: CoreBodyPlanId;
  coreMass: number;
  turnTorqueMult: number;
  cruiseMult: number;
  isPlayer: boolean;
  isHuman?: boolean;
  peerId?: string;
  teamId?: number;              // Team ID for co-op raids (same teamId = no friendly fire)
  isBoss?: boolean;             // True for multi-phase Leviathan Hunt boss
  bossPhase?: 1 | 2 | 3;        // Active boss phase (1 = Fortress, 2 = Frenzy, 3 = Meltdown)
  bossScale?: number;           // Core radius scale multiplier for Boss chassis
  graftCount?: number;          // Number of live mid-match organs grafted in Live-Graft Pit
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
  boundingRadius: number; // Broad-phase bounding sphere around core + active branching organs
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
  superchargeTicks: number;     // 5s Bloom Supercharge (+30% thrust & cooldown speed)
  apexSurgeTicks: number;       // 10s Apex Bloom Surge (+45% damage + +30% thrust)
  recentBlastHitTicks: number;  // Tracks 20-tick AoE blast dampening window
  turnStaggerTicks: number;     // Brief turn-torque stagger after a heavy Chitin Armor Crack
  slipstreamTicks: number;      // Active hydrodynamic wake-drafting boost window
  hydroDisruptTicks: number;    // Soft thrust/cooldown disruption from Voltaic Node arcs
  drifterRegrowTimerTicks: number; // Drifter Core Neural Membrane passive severed-limb regrow timer
  tailAngleOffset: number;      // Siphonophore articulated rear lobe angle offset (rad)
  tailAngularVelocity: number;  // Siphonophore articulated rear lobe angular velocity (rad/s)
  tailWorldX: number;           // Siphonophore rear lobe world X (equals x for single-core plans)
  tailWorldY: number;           // Siphonophore rear lobe world Y (equals y for single-core plans)
  hitFlashTicks: number;
  wobblePhase: number;
  wobbleAmp: number;
  alive: boolean;
  inAbyssalCurrent: boolean;    // True when outside soft outer current boundary
  lastThrottle: number;
  lastBoost: boolean;
}

export interface TetherConstraint {
  id: number;
  sourceCreatureId: number;
  sourceNodeId: string;
  targetCreatureId: number; // >0 if latched onto creature, 0 if latched onto arena toy or terrain
  targetToyId?: number;     // >0 if latched onto drifting Spore Mine or Reef Rock
  anchorWorldX?: number;    // World anchor X when latched onto static terrain (Bio-Anchor)
  anchorWorldY?: number;    // World anchor Y when latched onto static terrain (Bio-Anchor)
  anchorKind?: "ROCK" | "RIM";
  electrified?: boolean;    // True when linked to Voltaic Node (Tesla Tether synergy)
  restLength: number;
  stiffness: number;
  damping: number;
  ticksRemaining: number;
}

export type ProjectileKind =
  | "ACID_GLOB"
  | "HARPOON"
  | "BOMB_GLOB"
  | "SIEGE_SLUG"
  | "ANCHOR_HOOK";

export interface ProjectileEntity {
  id: number;
  ownerCreatureId: number;
  kind: ProjectileKind;
  sourceNodeId?: string;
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
  | "MELEE_CRIT"
  | "BUMPER_BOING"
  | "BUMPER_BLAST"
  | "SLINGSHOT_BLAST"
  | "JET_BURST"
  | "WEAPON_CHARGE"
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
  | "REEF_BOUNCE"
  | "CHITIN_BLOCK"
  | "ARMOR_CRACK"
  | "FLESH_HIT"
  | "GRAVITY_PULL"
  | "CHAIN_TRIGGER"
  | "MITOSIS_SPAWN"
  | "VAMPIRISM_HEAL"
  | "LIMB_SEVER"
  | "LIMB_REGROW"
  | "LIMB_GRAFT"
  | "SCRAP_EAT"
  | "BLOOM_SPAWN"
  | "BLOOM_CONSUME"
  | "SHELL_DEFLECT"
  | "ANCHOR_FIRE"
  | "ANCHOR_LATCH"
  | "VOLTAIC_ZAP"
  | "INK_VENT"
  | "INK_IGNITE"
  | "BOSS_PHASE"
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
  label?: string;            // Floating combat callout text (e.g. "-34", "SEVERED!", "APEX SURGE!")
  sourceCreatureId?: number; // Creature that caused / triggered this cue
  targetCreatureId?: number; // Creature that received / suffered this cue
  organId?: OrganId;         // Optional organ context for HUD ticker icon
}

export interface CreatureMatchStats {
  damageDealt: number;
  damageTaken: number;
  healingDone: number;
  biggestHit: number;
  limbsSeveredDealt: number;
  limbsLost: number;
  damageByOrgan: Partial<Record<OrganId, number>>;
  synergyProcs: Partial<Record<SynergyId, number>>;
}

export interface SimSnapshot {
  tick: number;
  seed: number;
  mapId: ArenaMapId;
  hasLavaRim: boolean;
  suddenDeathActive: boolean;
  arenaRadius: number;
  currentStartRadius: number;
  creatures: CreatureEntity[];
  arenaToys: ArenaToyEntity[];
  edibleScrap: EdibleScrapEntity[];
  biomassBlooms: BiomassBloomEntity[];
  inkClouds: InkCloudEntity[];
  electricArcs: ElectricArcVisual[];
  projectiles: ProjectileEntity[];
  tethers: TetherConstraint[];
  winnerId: string | null;
  winnerTeamId?: number | null;
  liveGraftEnabled?: boolean;
  liveGraftBiomassCap?: number;
  bossCreatureId?: number | null;
  eliminationOrder?: string[];
  playerNemesisOrganId: OrganId | null;
  playerNemesisDamage: number;
  nemesisByCreatureId?: Record<number, { organId: OrganId; damage: number }>;
  matchStatsByCreatureId?: Record<number, CreatureMatchStats>;
  hitStopTicks: number;
  cues: SimEventCue[];
  maxPenetrationSeen: number;
}

export type GameMode =
  | "GAUNTLET"
  | "CHAOS_PIT"
  | "SANDBOX"
  | "LIVE_GRAFT_PIT"
  | "LEVIATHAN_HUNT";

export interface PhysicsStepOptions {
  dragEnabled?: boolean;
  arenaContainmentEnabled?: boolean;
  knockbackScalingEnabled?: boolean;
  testDriveContainmentRadius?: number;
  currentLanes?: readonly ArenaCurrentLane[];
}
