import type { MutationId, OrganId, SocketIndex, SynergyId } from "./sim/types.ts";

export interface OrganSpec {
  id: OrganId;
  name: string;
  shortLabel: string;
  role: string;
  keybindHint: string;
  description: string;
  accentColor: string;
  mass: number;
  radius: number;
  restitution: number;
  socketDistance: number; // Distance from core center
  cooldownTicks: number;
  // Optional organ-specific parameters
  continuousThrust?: number;
  burstImpulse?: number;
  burstCooldownTicks?: number;
  spikeBaseDamage?: number;
  spikeSpeedScale?: number;
  spikeBonusKnockback?: number;
  bumperBlastRadius?: number;
  bumperBlastImpulse?: number;
  bumperBlastDamage?: number;
  harpoonSpeed?: number;
  harpoonRangeTicks?: number;
  harpoonTetherTicks?: number;
  harpoonRestLength?: number;
  harpoonStiffness?: number;
  harpoonDamping?: number;
  spitterGlobSpeed?: number;
  spitterGlobRadius?: number;
  spitterGlobDamage?: number;
  spitterGlobKnockback?: number;
  spitterGlobTicks?: number;
  spitterRecoilImpulse?: number;
  grinderDamagePerHit?: number;
  grinderSnareImpulse?: number;
  grinderTickCooldown?: number;
  blisterTriggerSpeed?: number;
  blisterExplosionRadius?: number;
  blisterExplosionImpulse?: number;
  blisterSelfRecoilImpulse?: number;
  blisterExplosionDamage?: number;
  blisterRegrowTicks?: number;
  chitinDamageReduction?: number;
}

export interface SynergySpec {
  id: SynergyId;
  name: string;
  organA: OrganId;
  organB: OrganId;
  color: string;
  shortRule: string;
  description: string;
}

export interface MutationSpec {
  id: MutationId;
  name: string;
  shortLabel: string;
  color: string;
  shortRule: string;
  description: string;
}

export const ALLOWED_MOUNT_ANGLES_DEG = [-60, -30, 0, 30, 60, 180] as const;
export const ALLOWED_MOUNT_ANGLES_RAD = ALLOWED_MOUNT_ANGLES_DEG.map(
  (deg) => (deg * Math.PI) / 180
);

export const SOCKET_INDICES: readonly SocketIndex[] = [0, 1, 2, 3, 4, 5, 6, 7];

export const SOCKET_LABELS: Record<SocketIndex, string> = {
  0: "Front",
  1: "Front-Right",
  2: "Right",
  3: "Rear-Right",
  4: "Rear",
  5: "Rear-Left",
  6: "Left",
  7: "Front-Left",
};

export function getSocketAngleRad(socket: SocketIndex): number {
  return (socket * Math.PI) / 4; // 0 = Front (+X), clockwise by 45 deg
}

export const SIM_CONFIG = {
  // Fixed timestep & 240Hz sub-stepping
  tickRate: 60,
  dt: 1 / 60,
  substeps: 4,
  subDt: 1 / 240,
  contactIterations: 2,

  // Body & Violent Pinball drag physics (lower damping, higher speed & spin caps)
  coreRadius: 30,
  coreMass: 10,
  coreRestitution: 0.55,
  coreMaxHp: 245,
  linearDampingRate: 0.85,   // Snappy glide & pinball carry (was 1.55)
  angularDampingRate: 1.25,  // High-RPM Beyblade spin builds (was 3.1)
  maxSpeed: 740,             // px/s cap (was 560)
  maxAngularSpeed: 18.0,     // rad/s cap (was 10.5)

  // Smash-style Low-HP Knockback Scaling: 1 + (1 - hp/maxHp) * 1.35
  lowHpKnockbackScale: 1.35,
  megaLaunchImpulseThreshold: 5800,

  // AoE Blast Damage Dampening (keeps 100% knockback, prevents 1-frame burst KOs)
  aoeBlastDampenWindowTicks: 20, // 0.33s window
  aoeBlastDampenFactor: 0.35,    // Subsequent AoE blasts deal 35% damage, 100% knockback

  // Positional slop correction (Baumgarte-style)
  positionSlop: 0.25,
  positionCorrectionPercent: 0.68,
  contactVelocityThreshold: 5,

  // Tether safety bounds
  maxTetherForce: 3450,
  maxTetherStretch: 440,

  // Core keyboard swim/steer forces & Directional 8-way assist (snappy arcade accel + dual-regime falloff)
  coreForwardForce: 5400,
  coreReverseForce: 4000,
  coreSteerTorque: 155000,
  directionalCoreCruiseSpeed: 250,       // Snappy ramp up to ~250 px/s cruise; Jets/Boost/Knockback push higher!
  directionalTractionFullSpeed: 330,     // Full lateral traction & braking below 330 px/s
  directionalTractionZeroSpeed: 385,     // Zero traction above 385 px/s (preserves huge knockback launches!)
  directionalLateralTractionRate: 7.2,   // Crisp cornering without ice-skating
  directionalSwimBrakeRate: 3.4,         // Quick stop on key release (~0.3s) at swim speeds
  directionalReverseBrakeBoost: 1.6,     // Snappy 180-degree direction reversals
  directionalAutoFaceKp: 185000,         // Snappy proportional auto-facing torque
  directionalAutoFaceKd: 36000,          // Critically damped derivative term (no overshoot)
  directionalAutoFaceSpinFadeStart: 3.2, // rad/s where assist starts fading
  directionalAutoFaceSpinFadeEnd: 6.5,   // rad/s where assist reaches 0 (preserves Beyblade spin!)
  directionalTargetAimMaxDist: 560,      // Max distance for pure-WASD smart enemy-tracking aim
  directionalJetDotThreshold: 0.15,      // Jets fire when aligned with move vector
  directionalJetLeverThreshold: 0.45,    // Or when mounted tangentially for spin builds
  spinJetAngleThresholdRad: (45 * Math.PI) / 180, // >= 45 deg offset = explicit Spin Jet; < 45 deg = clean Gimbal Jet

  // Bot AI self-preservation constants
  botPredictHorizonSec: 0.45,
  botMineAvoidRadius: 118,
  botRecoilRimFrac: 0.68,
  botRecoilOutwardDot: 0.25,

  // Arena & shrinking corrosive rim
  arenaRadius: 560,
  safeRadiusStart: 520,
  safeRadiusMin: 115,
  shrinkDelayTicks: 18 * 60,     // Starts shrinking at 18s
  shrinkDurationTicks: 20 * 60,  // Shrinks over 20s
  corrosiveDps: 30,              // Rapid corrosive damage outside safeRadius
  corrosiveRimSoftWallStart: 610,
  corrosiveRimWallStiffness: 135,
  maxMatchTicks: 65 * 60,        // Safety hard timeout (65s)

  // Hit-stop & combat juice
  heavyImpactHitStopThreshold: 225,
  heavyImpactHitStopTicks: 3,
  blisterHitStopTicks: 4,
  spikeHitStopTicks: 2,
  passiveImpactDamageThreshold: 250,
  passiveImpactDamageScale: 0.024,
  spikeContactCooldownTicks: 10,

  // Spawn geometry
  duelSpawnDistance: 220,
  ffaSpawnDistance: 275,
  testDriveArenaRadius: 245,
  testDriveWallRestitution: 0.72,

  // Arena Toys (Drifting Spore Mines & Bouncy Coral Pillars)
  sporeMineCount: 3,
  sporeMineRadius: 17,
  sporeMineMass: 5.5,
  sporeMineRestitution: 0.95,
  sporeMineTriggerSpeed: 185,
  sporeMineExplosionRadius: 190,
  sporeMineExplosionImpulse: 9400,
  sporeMineExplosionDamage: 24,
  sporeMineRespawnTicks: 8 * 60,
  coralPillarRadius: 26,
  coralPillarRestitution: 1.25,
  coralPillarOffsetX: 165,
  coralPillarOffsetY: 165,

  // Synergy tuning constants
  synergyBombExplosionRadius: 130,
  synergyBombExplosionImpulse: 5600,
  synergyBombExplosionDamage: 18,
  synergyBombRecoilMult: 1.4,
  synergySuperheatedSpeedThreshold: 320,
  synergySuperheatedKnockbackMult: 1.55,
  synergySuperheatedBonusDamage: 9,
  synergySlingshotRange: 165,
  synergySlingshotCooldownTicks: 90, // 1.5s internal cooldown
  synergySlingshotImpulseMult: 1.38,
  synergyReactiveCarapaceCooldownTicks: 130, // ~2.2s reactive cooldown
  synergyReactiveCarapaceImpulse: 9600,
  synergyReactiveCarapaceDamage: 20,
  synergyMeatHookHealPerSec: 10,
  synergyMeatHookBonusShred: 3.5,
  synergyPinballTriggerSpeed: 120,
  synergyPinballSpinImpulse: 2200,
  synergyRipperSpinImpulse: 4200,
  synergyRipperBonusDamage: 5,
  synergySiegeSpeedMult: 1.28,
  synergySiegeKnockbackMult: 1.55,
  synergySiegeRecoilMult: 0.45, // Chitin braces 55% of self-recoil
  synergySiegeBonusDamage: 4,

  // Rule-Bender Core Mutation tuning constants
  mutationCentrifugeMaxMult: 3.0,
  mutationCentrifugeFullSpinRad: 9.0,
  mutationChainReactionCooldownTicks: 90, // Strict 1.5s ICD prevents infinite loops
  mutationDoubleTapDelayTicks: 10,
  mutationBouncyCoreRestitution: 1.15,
  mutationBouncySlamImpulse: 2800,
  mutationBouncySpinImpulse: 1800,
  mutationVampirismSpeedThreshold: 155,
  mutationVampirismHealFrac: 0.28,
  mutationVampirismSurgeTicks: 95, // ~1.6s thrust surge
  mutationVampirismThrustMult: 1.45,
  mutationGravityRadius: 220,
  mutationGravityForceCreatures: 2900,
  mutationGravityForceMines: 4200,
  mutationGravityForceProjectiles: 2400,
  mutationRimWalkerDamageMult: 0.35, // 65% less rim damage
  mutationRimWalkerThrustMult: 1.45, // +45% thrust in rim
  mutationMitosisCooldownTicks: 10 * 60, // 10s
  mutationMitosisHeavyHitThreshold: 20,
  mutationMitosisDurationTicks: 5 * 60, // 5s
  mutationMitosisCloneHp: 36,
  mutationMitosisCloneRadius: 18,
  mutationMitosisCloneMass: 4.8,
} as const;

export const ORGAN_SPECS: Record<OrganId, OrganSpec> = {
  JET_FLAGELLA: {
    id: "JET_FLAGELLA",
    name: "Jet Flagella",
    shortLabel: "Jet",
    role: "Propulsion & Torque",
    keybindHint: "WASD / Space",
    description:
      "Directional propulsion nozzle with real rotational leverage. Mount off-center or angled to whip into a high-RPM buzzsaw; press Space for a massive burst impulse.",
    accentColor: "#38bdf8",
    mass: 1.7,
    radius: 11,
    restitution: 0.45,
    socketDistance: 36,
    cooldownTicks: 0,
    continuousThrust: 3350,
    burstImpulse: 4400,
    burstCooldownTicks: 50,
  },
  BONE_SPIKE: {
    id: "BONE_SPIKE",
    name: "Bone Spike",
    shortLabel: "Spike",
    role: "Kinetic Puncture",
    keybindHint: "Passive Contact",
    description:
      "Serrated calcified lance. Deals closing-speed puncture damage and drives bonus directional knockback straight along the spike tip.",
    accentColor: "#f8fafc",
    mass: 3.2,
    radius: 12.5,
    restitution: 0.6,
    socketDistance: 39,
    cooldownTicks: 9,
    spikeBaseDamage: 9.2,
    spikeSpeedScale: 0.078,
    spikeBonusKnockback: 3250,
  },
  BUMPER_SAC: {
    id: "BUMPER_SAC",
    name: "Bumper Sac",
    shortLabel: "Bumper",
    role: "Elastic Ring-Out",
    keybindHint: "Passive / Space",
    description:
      "Pressurized elastic bladder (restitution 1.15). Passively pinballs colliding foes and mines; Space fires a huge radial shockwave blast.",
    accentColor: "#f59e0b",
    mass: 2.7,
    radius: 13.5,
    restitution: 1.15,
    socketDistance: 37,
    cooldownTicks: 106,
    bumperBlastRadius: 185,
    bumperBlastImpulse: 11200,
    bumperBlastDamage: 14,
  },
  HARPOON_TENDRIL: {
    id: "HARPOON_TENDRIL",
    name: "Harpoon Tendril",
    shortLabel: "Harpoon",
    role: "Tether & Whip",
    keybindHint: "J / Shift / K",
    description:
      "Launches a barbed bio-tether that latches onto enemies OR Spore Mines for 2.5s. Spin and boost to sling tethered targets straight into the corrosive rim.",
    accentColor: "#2dd4bf",
    mass: 2.5,
    radius: 11.5,
    restitution: 0.5,
    socketDistance: 37,
    cooldownTicks: 108,
    harpoonSpeed: 900,
    harpoonRangeTicks: 44,
    harpoonTetherTicks: 155,
    harpoonRestLength: 88,
    harpoonStiffness: 36,
    harpoonDamping: 3.6,
  },
  RECOIL_SPITTER: {
    id: "RECOIL_SPITTER",
    name: "Recoil Spitter",
    shortLabel: "Spitter",
    role: "Acid & Recoil Thrust",
    keybindHint: "J / Shift / K",
    description:
      "Fires heavy acid globs with violent Newton's 3rd Law recoil. Mount on rear sockets to rocket-boost forward while shredding pursuers.",
    accentColor: "#a3e635",
    mass: 2.8,
    radius: 12,
    restitution: 0.5,
    socketDistance: 37,
    cooldownTicks: 46,
    spitterGlobSpeed: 640,
    spitterGlobRadius: 9.5,
    spitterGlobDamage: 12.5,
    spitterGlobKnockback: 3400,
    spitterGlobTicks: 66,
    spitterRecoilImpulse: 4600,
  },
  GRINDER_MAW: {
    id: "GRINDER_MAW",
    name: "Grinder Maw",
    shortLabel: "Maw",
    role: "Shred & Snare",
    keybindHint: "Passive Contact",
    description:
      "Churning mandible cluster that rapidly shreds targets in contact while applying gripping snare impulses to hold them in place.",
    accentColor: "#fb7185",
    mass: 4.0,
    radius: 13.5,
    restitution: 0.3,
    socketDistance: 37,
    cooldownTicks: 7,
    grinderDamagePerHit: 6.4,
    grinderSnareImpulse: 1600,
    grinderTickCooldown: 7,
  },
  VOLATILE_BLISTER: {
    id: "VOLATILE_BLISTER",
    name: "Volatile Blister",
    shortLabel: "Blister",
    role: "Explosive Ring-Out",
    keybindHint: "Hard Hit / J / Shift",
    description:
      "Detonates on high-speed impact or manual Fire for massive radial blast launch + AoE damage across the dish. Regrows after 6 seconds.",
    accentColor: "#ef4444",
    mass: 2.2,
    radius: 13,
    restitution: 0.55,
    socketDistance: 37,
    cooldownTicks: 24,
    blisterTriggerSpeed: 180,
    blisterExplosionRadius: 195,
    blisterExplosionImpulse: 13200,
    blisterSelfRecoilImpulse: 3400,
    blisterExplosionDamage: 20,
    blisterRegrowTicks: 6 * 60,
  },
  CHITIN_PLATE: {
    id: "CHITIN_PLATE",
    name: "Chitin Plate",
    shortLabel: "Chitin",
    role: "Heavy Armor & Mass",
    keybindHint: "Passive Shield",
    description:
      "Dense calcified carapace that boosts mass and rotational inertia while cutting incoming impact and projectile damage on its arc by 75%.",
    accentColor: "#94a3b8",
    mass: 7.4,
    radius: 14,
    restitution: 0.2,
    socketDistance: 36,
    cooldownTicks: 0,
    chitinDamageReduction: 0.75,
  },
};

export const ALL_ORGAN_IDS: readonly OrganId[] = [
  "JET_FLAGELLA",
  "BONE_SPIKE",
  "BUMPER_SAC",
  "HARPOON_TENDRIL",
  "RECOIL_SPITTER",
  "GRINDER_MAW",
  "VOLATILE_BLISTER",
  "CHITIN_PLATE",
];

export const SYNERGY_SPECS: Record<SynergyId, SynergySpec> = {
  BOMB_LOBBER: {
    id: "BOMB_LOBBER",
    name: "Bomb Lobber",
    organA: "VOLATILE_BLISTER",
    organB: "RECOIL_SPITTER",
    color: "#f97316",
    shortRule: "Explosive AoE globs + 1.4x recoil",
    description:
      "Adjacent Blister infuses Recoil Spitter shots into glowing explosive bombs that detonate on hit or expiry for AoE knockback and 1.4x self-recoil.",
  },
  SUPERHEATED_LANCE: {
    id: "SUPERHEATED_LANCE",
    name: "Superheated Lance",
    organA: "JET_FLAGELLA",
    organB: "BONE_SPIKE",
    color: "#38bdf8",
    shortRule: "+55% lance knockback & scorch at high speed",
    description:
      "During Boost or above 320 px/s, the adjacent Bone Spike ignites with plasma, dealing +55% puncture knockback and a bonus scorch burst.",
  },
  SLINGSHOT_WHIP: {
    id: "SLINGSHOT_WHIP",
    name: "Slingshot Whip",
    organA: "HARPOON_TENDRIL",
    organB: "BUMPER_SAC",
    color: "#fbbf24",
    shortRule: "Auto-fires overcharged Bumper blast on reeled foes",
    description:
      "When a harpooned enemy is pulled within Bumper range, the adjacent Bumper Sac automatically fires a free overcharged shockwave blast (2s cooldown).",
  },
  REACTIVE_CARAPACE: {
    id: "REACTIVE_CARAPACE",
    name: "Reactive Carapace",
    organA: "CHITIN_PLATE",
    organB: "VOLATILE_BLISTER",
    color: "#f43f5e",
    shortRule: "Blocking on Chitin triggers zero-recoil directional blast",
    description:
      "Blocking an attack on Chitin Plate unleashes a directional outward blast from the adjacent Blister with zero self-recoil (3s reactive cooldown, no regrow loss).",
  },
  MEAT_HOOK: {
    id: "MEAT_HOOK",
    name: "Meat Hook",
    organA: "GRINDER_MAW",
    organB: "HARPOON_TENDRIL",
    color: "#fb7185",
    shortRule: "Bonus shred & +10 HP/s leech on tethered prey",
    description:
      "Tethered enemies contacting Grinder Maw suffer bonus shred bursts and heal you for 10 HP per second of contact.",
  },
  PINBALL_THRUSTER: {
    id: "PINBALL_THRUSTER",
    name: "Pinball Thruster",
    organA: "JET_FLAGELLA",
    organB: "BUMPER_SAC",
    color: "#fde047",
    shortRule: "Bumper bounces reset Jet Boost & add spin",
    description:
      "Any Bumper Sac bounce above 120 px/s instantly resets the adjacent Jet Flagella's Boost cooldown and injects bonus spin impulse.",
  },
  SERRATED_RIPPER: {
    id: "SERRATED_RIPPER",
    name: "Serrated Ripper",
    organA: "BONE_SPIKE",
    organB: "GRINDER_MAW",
    color: "#e879f9",
    shortRule: "Spike hits violently spin victims + extra shred",
    description:
      "High-speed Bone Spike impacts impart a strong tangential spin impulse that whips targets off-aim plus extra shred damage.",
  },
  SIEGE_MORTAR: {
    id: "SIEGE_MORTAR",
    name: "Siege Mortar",
    organA: "RECOIL_SPITTER",
    organB: "CHITIN_PLATE",
    color: "#a3e635",
    shortRule: "Piercing 1.8x KB slug; Chitin braces 55% recoil",
    description:
      "Spitter launches a heavier, faster piercing slug with 1.8x knockback while the adjacent Chitin Plate braces 55% of the self-recoil.",
  },
};

export const ALL_SYNERGY_IDS: readonly SynergyId[] = Object.keys(
  SYNERGY_SPECS
) as SynergyId[];

export const MUTATION_SPECS: Record<MutationId, MutationSpec> = {
  CENTRIFUGE_OVERCLOCK: {
    id: "CENTRIFUGE_OVERCLOCK",
    name: "Centrifuge Overclock",
    shortLabel: "Centrifuge",
    color: "#22d3ee",
    shortRule: "High spin accelerates ALL cooldowns up to 3x",
    description:
      "High angular velocity accelerates every organ cooldown up to 3x faster, turning high-RPM spinners into bullet-hell tornadoes.",
  },
  CHAIN_REACTION: {
    id: "CHAIN_REACTION",
    name: "Chain Reaction",
    shortLabel: "Chain React",
    color: "#f97316",
    shortRule: "Blister/Bumper blasts fire adjacent organs free",
    description:
      "Triggering a Volatile Blister or Bumper Sac blast immediately fires all adjacent active organs for free (1.5s internal cooldown).",
  },
  DOUBLE_TAP_REFLEX: {
    id: "DOUBLE_TAP_REFLEX",
    name: "Double-Tap Reflex",
    shortLabel: "Double-Tap",
    color: "#a3e635",
    shortRule: "Spitter & Harpoon fire a 2nd shot 10 ticks later",
    description:
      "Active Fire weapons (Recoil Spitter, Harpoon Tendril) fire a second follow-up shot 10 ticks later with full Newton's 3rd Law recoil.",
  },
  BOUNCY_MEMBRANE: {
    id: "BOUNCY_MEMBRANE",
    name: "Bouncy Membrane",
    shortLabel: "Bouncy Core",
    color: "#fbbf24",
    shortRule: "Core restitution 1.15 + spin sparks & slam KB",
    description:
      "Raises your core restitution to 1.15; every creature or pillar collision erupts with spin sparks and bonus slam knockback.",
  },
  KINETIC_VAMPIRISM: {
    id: "KINETIC_VAMPIRISM",
    name: "Kinetic Vampirism",
    shortLabel: "Vampirism",
    color: "#fb7185",
    shortRule: "Heavy hits heal 28% + 1.6s thrust surge",
    description:
      "Heavy impacts (>155 px/s) heal you for 28% of damage dealt and ignite a 1.6-second +45% thrust surge.",
  },
  GRAVITY_STOMACH: {
    id: "GRAVITY_STOMACH",
    name: "Gravity Stomach",
    shortLabel: "Grav Pull",
    color: "#c084fc",
    shortRule: "Holding Boost pulls mines, shots & nearby foes",
    description:
      "Holding Space emits a 220px gravitational vortex that slurps Spore Mines, projectiles, and enemies inward so you can whip them back out.",
  },
  RIM_WALKER: {
    id: "RIM_WALKER",
    name: "Rim Walker",
    shortLabel: "Rim Walker",
    color: "#f43f5e",
    shortRule: "-65% acid rim damage & +45% thrust in rim",
    description:
      "Take 65% less corrosive rim damage and gain +45% propulsion thrust while skimming outside the safe circle for daring edge-guards.",
  },
  MITOSIS_BUD: {
    id: "MITOSIS_BUD",
    name: "Mitosis Bud",
    shortLabel: "Mitosis",
    color: "#2dd4bf",
    shortRule: "Buds a fast mini-clone with your Front organ",
    description:
      "Once every 10s when taking a heavy hit or dropping below 50% HP, buds off a fast mini-clone carrying a copy of your Front organ for 5s.",
  },
};

export const ALL_MUTATION_IDS: readonly MutationId[] = Object.keys(
  MUTATION_SPECS
) as MutationId[];
