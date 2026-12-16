import type { MutationId, OrganId, SynergyId } from "./sim/types.ts";

export interface OrganSpec {
  id: OrganId;
  name: string;
  shortLabel: string;
  role: string;
  keybindHint: string;
  description: string;
  accentColor: string;
  biomassCost: number;
  limbMaxHp: number;
  mass: number;
  radius: number;
  restitution: number;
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

export function getGauntletBiomassBudget(roundIndex: number): number {
  return Math.min(
    SIM_CONFIG.gauntletBiomassMax,
    SIM_CONFIG.gauntletBiomassStart + Math.max(0, roundIndex) * SIM_CONFIG.gauntletBiomassPerRound
  );
}

export const SIM_CONFIG = {
  // Fixed timestep & 240Hz sub-stepping
  tickRate: 60,
  dt: 1 / 60,
  substeps: 4,
  subDt: 1 / 240,
  contactIterations: 2,

  // Freeform Branching Anatomy & Biomass Budget
  maxBranchDepth: 3,
  maxOrgansPerCreature: 16,
  organOverlapFactor: 0.85,        // Non-overlap threshold: dist >= (rA + rB) * 0.85
  organSnapEmbedFactor: 0.72,      // Organic surface snap distance: rParent + rChild * 0.72
  organProximitySynergyPad: 12,    // Proximity synergy triggers within rA + rB + 12px (or parent-child)
  gauntletBiomassStart: 14,
  gauntletBiomassPerRound: 5,
  gauntletBiomassMax: 34,
  sandboxBiomassCap: 40,

  // Body & Kinetic Drag Physics
  coreRadius: 30,
  coreMass: 10,
  coreRestitution: 0.55,
  coreMaxHp: 255,
  linearDampingRate: 0.85,
  angularDampingRate: 1.25,
  maxSpeed: 740,
  maxAngularSpeed: 18.0,

  // Breakable Limbs, Cascade Severing & Edible Scrap
  limbDamageShare: 0.75,           // 75% of organ hit damage goes to limb HP
  limbCoreBleedShare: 0.25,        // 25% bleeds to creature core HP
  limbSeverCoreShock: 10,          // Structural shock to core when a limb breaks off
  limbRegrowHpFraction: 0.7,       // Regrown limb returns at 70% max limb HP
  scrapRadius: 12,
  scrapHealAmount: 18,
  scrapLifetimeTicks: 22 * 60,     // 22s drift lifetime
  scrapOwnerImmunityTicks: 42,     // ~0.7s before severed owner can re-consume own scrap
  scrapPopSpeed: 105,              // Gentle outward drift velocity on sever

  // Smash-style Low-HP Knockback Scaling: 1 + (1 - hp/maxHp) * 1.35
  lowHpKnockbackScale: 1.35,
  megaLaunchImpulseThreshold: 5800,

  // AoE Blast Damage Dampening
  aoeBlastDampenWindowTicks: 20,
  aoeBlastDampenFactor: 0.35,

  // Positional slop correction (Baumgarte-style)
  positionSlop: 0.25,
  positionCorrectionPercent: 0.68,
  contactVelocityThreshold: 5,

  // Tether safety bounds
  maxTetherForce: 13500,
  maxTetherStretch: 440,

  // Core swim, steering & Mouse-Aim PD torque controller (real inertia-bounded!)
  coreForwardForce: 5600,
  coreReverseForce: 4100,
  coreSteerTorque: 165000,
  mouseAimNaturalFreq: 13.0,       // rad/s PD natural frequency for crisp Hammerfight whips
  mouseAimDampingRatio: 0.88,      // Critically-damped settle with minimal overshoot
  maxMouseTurnTorque: 760000,      // Real torque ceiling prevents infinite-RPM mouse-jiggle exploits
  mouseAimDeadzonePx: 10,          // Cursor deadzone right on core center
  whipTrailSpeedThreshold: 260,    // Organ tip speed (px/s) above which glowing whip arcs appear
  directionalCoreCruiseSpeed: 265,
  directionalTractionFullSpeed: 340,
  directionalTractionZeroSpeed: 400,
  directionalLateralTractionRate: 7.2,
  directionalSwimBrakeRate: 3.4,
  directionalReverseBrakeBoost: 1.6,
  directionalAutoFaceKp: 190000,
  directionalAutoFaceKd: 38000,
  directionalAutoFaceSpinFadeStart: 3.2,
  directionalAutoFaceSpinFadeEnd: 6.5,
  directionalTargetAimMaxDist: 740,
  spinJetAngleThresholdRad: (45 * Math.PI) / 180,
  spinJetNetTorqueThreshold: 26000, // Net spin jet torque above which mouse-aim yields for Beyblades

  // Open-Water Arena (No Lava Rim — Soft Inward Abyssal Current!)
  arenaRadius: 1150,               // 2300px diameter open water
  abyssalCurrentStart: 1040,       // Soft inward current starts at r = 1040
  abyssalCurrentStiffness: 58,     // Smooth inward pushback force
  abyssalHardWallStiffness: 185,   // Strong containment outside r = 1150 (zero OOB)
  maxMatchTicks: 70 * 60,          // 70s safety timeout

  // Decluttered Arena Toys (2 Spore Mines + 3 sparse Abyssal Reef Rocks)
  sporeMineCount: 2,
  sporeMineRadius: 18,
  sporeMineMass: 5.5,
  sporeMineRestitution: 0.95,
  sporeMineTriggerSpeed: 185,
  sporeMineExplosionRadius: 195,
  sporeMineExplosionImpulse: 9600,
  sporeMineExplosionDamage: 24,
  sporeMineRespawnTicks: 10 * 60,
  reefRockCount: 3,
  reefRockRadius: 50,
  reefRockRestitution: 0.7,

  // Biomass Blooms (Active Anti-Stalemate Objectives)
  bloomFirstSpawnTick: 6 * 60,     // First bloom at 6s
  bloomSpawnIntervalTicks: 12 * 60,// Every 12s thereafter
  bloomMaxActiveRegular: 2,
  bloomRadius: 26,
  bloomMinSpawnDist: 300,
  bloomMaxSpawnDist: 700,
  bloomHealAmount: 45,
  bloomSuperchargeTicks: 5 * 60,   // 5s Supercharge
  bloomSuperchargeThrustMult: 1.3,
  bloomSuperchargeCdMult: 1.3,
  apexBloomSpawnTick: 40 * 60,     // Golden Apex Bloom at 40s at (0,0)
  apexBloomRadius: 34,
  apexBloomHealAmount: 60,
  apexSurgeTicks: 10 * 60,         // 10s Apex Surge
  apexSurgeDamageMult: 1.45,
  apexSurgeThrustMult: 1.3,

  // Hit-stop & combat juice
  heavyImpactHitStopThreshold: 225,
  heavyImpactHitStopTicks: 3,
  blisterHitStopTicks: 4,
  spikeHitStopTicks: 2,
  limbSeverHitStopTicks: 3,
  passiveImpactDamageThreshold: 240,
  passiveImpactDamageScale: 0.025,
  spikeContactCooldownTicks: 10,

  // Spawn geometry
  duelSpawnDistance: 220,          // 440px apart near center for instant engagement
  ffaSpawnDistance: 320,
  testDriveArenaRadius: 290,
  testDriveWallRestitution: 0.72,

  // Bot AI tuning
  botMineAvoidRadius: 125,
  botRockAvoidRadius: 118,

  // Synergy tuning constants
  synergyBombExplosionRadius: 135,
  synergyBombExplosionImpulse: 5600,
  synergyBombExplosionDamage: 18,
  synergyBombRecoilMult: 1.4,
  synergySuperheatedSpeedThreshold: 310,
  synergySuperheatedKnockbackMult: 1.55,
  synergySuperheatedBonusDamage: 9,
  synergySlingshotRange: 175,
  synergySlingshotCooldownTicks: 90,
  synergySlingshotImpulseMult: 1.38,
  synergyReactiveCarapaceCooldownTicks: 130,
  synergyReactiveCarapaceImpulse: 9600,
  synergyReactiveCarapaceDamage: 20,
  synergyMeatHookHealPerSec: 12,
  synergyMeatHookBonusShred: 3.8,
  synergyPinballTriggerSpeed: 120,
  synergyPinballSpinImpulse: 2200,
  synergyRipperSpinImpulse: 4200,
  synergyRipperBonusDamage: 5,
  synergySiegeSpeedMult: 1.28,
  synergySiegeKnockbackMult: 1.55,
  synergySiegeRecoilMult: 0.45,
  synergySiegeBonusDamage: 4,

  // Rule-Bender Core Mutation tuning constants
  mutationCentrifugeMaxMult: 3.0,
  mutationCentrifugeFullSpinRad: 9.0,
  mutationChainReactionCooldownTicks: 90,
  mutationDoubleTapDelayTicks: 10,
  mutationBouncyCoreRestitution: 1.15,
  mutationBouncySlamImpulse: 2800,
  mutationBouncySpinImpulse: 1800,
  mutationVampirismSpeedThreshold: 155,
  mutationVampirismHealFrac: 0.28,
  mutationVampirismSurgeTicks: 95,
  mutationVampirismThrustMult: 1.45,
  mutationGravityRadius: 235,
  mutationGravityForceCreatures: 2900,
  mutationGravityForceMines: 4200,
  mutationGravityForceScrap: 5200,
  mutationGravityForceProjectiles: 2400,
  mutationRimWalkerOpenThrustMult: 1.14,
  mutationRimWalkerCurrentThrustMult: 1.5,
  mutationMitosisCooldownTicks: 10 * 60,
  mutationMitosisHeavyHitThreshold: 20,
  mutationMitosisDurationTicks: 5 * 60,
  mutationMitosisCloneHp: 42,
  mutationMitosisCloneRadius: 18,
  mutationMitosisCloneMass: 4.8,
} as const;

export const ORGAN_SPECS: Record<OrganId, OrganSpec> = {
  JET_FLAGELLA: {
    id: "JET_FLAGELLA",
    name: "Jet Flagella",
    shortLabel: "Jet",
    role: "Propulsion & Torque",
    keybindHint: "WASD / RMB / Space",
    description:
      "Directional propulsion nozzle with real rotational leverage. Mount radially for clean gimbal swim, or angled >=45° off-radial for high-RPM Beyblade spin.",
    accentColor: "#38bdf8",
    biomassCost: 2,
    limbMaxHp: 48,
    mass: 1.7,
    radius: 11,
    restitution: 0.45,
    cooldownTicks: 0,
    continuousThrust: 3450,
    burstImpulse: 4600,
    burstCooldownTicks: 50,
  },
  BONE_SPIKE: {
    id: "BONE_SPIKE",
    name: "Bone Spike",
    shortLabel: "Spike",
    role: "Kinetic Puncture & Whip",
    keybindHint: "Passive / Mouse-Whip",
    description:
      "Serrated calcified lance. Chain onto depth-2/3 tails and flick your mouse cursor to whip the tip past 500 px/s for massive limb-shearing damage.",
    accentColor: "#f8fafc",
    biomassCost: 2,
    limbMaxHp: 60,
    mass: 3.1,
    radius: 12.5,
    restitution: 0.6,
    cooldownTicks: 9,
    spikeBaseDamage: 10.5,
    spikeSpeedScale: 0.088,
    spikeBonusKnockback: 3400,
  },
  BUMPER_SAC: {
    id: "BUMPER_SAC",
    name: "Bumper Sac",
    shortLabel: "Bumper",
    role: "Elastic Shockwave",
    keybindHint: "Passive / RMB / Space",
    description:
      "Pressurized elastic bladder (restitution 1.15). Passively pinballs foes and Spore Mines; RMB/Space fires a radial shockwave blast.",
    accentColor: "#f59e0b",
    biomassCost: 3,
    limbMaxHp: 60,
    mass: 2.7,
    radius: 13.5,
    restitution: 1.15,
    cooldownTicks: 102,
    bumperBlastRadius: 190,
    bumperBlastImpulse: 11200,
    bumperBlastDamage: 15,
  },
  HARPOON_TENDRIL: {
    id: "HARPOON_TENDRIL",
    name: "Harpoon Tendril",
    shortLabel: "Harpoon",
    role: "Tether & Whip",
    keybindHint: "LMB / J / Shift",
    description:
      "Launches a barbed bio-tether that latches onto enemies OR Spore Mines for 2.5s. Flick your aim and boost to whip tethered prey into hazards or spikes.",
    accentColor: "#2dd4bf",
    biomassCost: 3,
    limbMaxHp: 48,
    mass: 2.5,
    radius: 11.5,
    restitution: 0.5,
    cooldownTicks: 104,
    harpoonSpeed: 940,
    harpoonRangeTicks: 48,
    harpoonTetherTicks: 155,
    harpoonRestLength: 92,
    harpoonStiffness: 92,
    harpoonDamping: 7.5,
  },
  RECOIL_SPITTER: {
    id: "RECOIL_SPITTER",
    name: "Recoil Spitter",
    shortLabel: "Spitter",
    role: "Acid & Recoil Thrust",
    keybindHint: "LMB / J / Shift",
    description:
      "Fires heavy acid globs with violent Newton's 3rd Law recoil. Mount on rear tentacles to rocket-boost forward while shredding pursuers.",
    accentColor: "#a3e635",
    biomassCost: 3,
    limbMaxHp: 48,
    mass: 2.8,
    radius: 12,
    restitution: 0.5,
    cooldownTicks: 44,
    spitterGlobSpeed: 680,
    spitterGlobRadius: 9.5,
    spitterGlobDamage: 14,
    spitterGlobKnockback: 3400,
    spitterGlobTicks: 72,
    spitterRecoilImpulse: 4600,
  },
  GRINDER_MAW: {
    id: "GRINDER_MAW",
    name: "Grinder Maw",
    shortLabel: "Maw",
    role: "Shred & Limb-Bite",
    keybindHint: "Passive Contact",
    description:
      "Churning mandible cluster that rapidly chews through enemy limbs and hulls on contact while applying gripping snare impulses.",
    accentColor: "#fb7185",
    biomassCost: 4,
    limbMaxHp: 70,
    mass: 3.9,
    radius: 13.5,
    restitution: 0.3,
    cooldownTicks: 7,
    grinderDamagePerHit: 7.2,
    grinderSnareImpulse: 1650,
    grinderTickCooldown: 7,
  },
  VOLATILE_BLISTER: {
    id: "VOLATILE_BLISTER",
    name: "Volatile Blister",
    shortLabel: "Blister",
    role: "Explosive Limbshear",
    keybindHint: "Hard Hit / LMB",
    description:
      "Detonates on high-speed impact or manual Fire for massive radial blast launch + AoE limb damage. Self-regrows after 6s unless severed off.",
    accentColor: "#ef4444",
    biomassCost: 2,
    limbMaxHp: 48,
    mass: 2.2,
    radius: 13,
    restitution: 0.55,
    cooldownTicks: 24,
    blisterTriggerSpeed: 180,
    blisterExplosionRadius: 195,
    blisterExplosionImpulse: 13200,
    blisterSelfRecoilImpulse: 3400,
    blisterExplosionDamage: 22,
    blisterRegrowTicks: 6 * 60,
  },
  CHITIN_PLATE: {
    id: "CHITIN_PLATE",
    name: "Chitin Plate",
    shortLabel: "Chitin",
    role: "Heavy Armor Shield",
    keybindHint: "Passive Shield",
    description:
      "Dense 115-HP calcified carapace that shields inner organs and cuts incoming impact and projectile damage on its arc by 75%.",
    accentColor: "#94a3b8",
    biomassCost: 3,
    limbMaxHp: 115,
    mass: 6.8,
    radius: 14,
    restitution: 0.25,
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
      "Linked Blister infuses Recoil Spitter shots into glowing explosive bombs that detonate on hit or expiry for AoE knockback and 1.4x self-recoil.",
  },
  SUPERHEATED_LANCE: {
    id: "SUPERHEATED_LANCE",
    name: "Superheated Lance",
    organA: "JET_FLAGELLA",
    organB: "BONE_SPIKE",
    color: "#38bdf8",
    shortRule: "+55% lance knockback & scorch at high speed",
    description:
      "During Boost or above 310 px/s, the linked Bone Spike ignites with plasma, dealing +55% puncture knockback and a bonus scorch burst.",
  },
  SLINGSHOT_WHIP: {
    id: "SLINGSHOT_WHIP",
    name: "Slingshot Whip",
    organA: "HARPOON_TENDRIL",
    organB: "BUMPER_SAC",
    color: "#fbbf24",
    shortRule: "Auto-fires overcharged Bumper blast on reeled foes",
    description:
      "When a harpooned enemy is pulled within Bumper range, the linked Bumper Sac automatically fires a free overcharged shockwave blast.",
  },
  REACTIVE_CARAPACE: {
    id: "REACTIVE_CARAPACE",
    name: "Reactive Carapace",
    organA: "CHITIN_PLATE",
    organB: "VOLATILE_BLISTER",
    color: "#f43f5e",
    shortRule: "Blocking on Chitin triggers zero-recoil directional blast",
    description:
      "Blocking an attack on Chitin Plate unleashes a directional outward blast from the linked Blister with zero self-recoil (2.2s cooldown, no regrow loss).",
  },
  MEAT_HOOK: {
    id: "MEAT_HOOK",
    name: "Meat Hook",
    organA: "GRINDER_MAW",
    organB: "HARPOON_TENDRIL",
    color: "#fb7185",
    shortRule: "Bonus shred & +12 HP/s leech on tethered prey",
    description:
      "Tethered enemies contacting Grinder Maw suffer bonus shred bursts and heal you for 12 HP per second of contact.",
  },
  PINBALL_THRUSTER: {
    id: "PINBALL_THRUSTER",
    name: "Pinball Thruster",
    organA: "JET_FLAGELLA",
    organB: "BUMPER_SAC",
    color: "#fde047",
    shortRule: "Bumper bounces reset Jet Boost & add spin",
    description:
      "Any Bumper Sac bounce above 120 px/s instantly resets the linked Jet Flagella's Boost cooldown and injects bonus spin impulse.",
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
    shortRule: "Piercing 1.55x KB slug; Chitin braces 55% recoil",
    description:
      "Spitter launches a heavier, faster piercing slug with 1.55x knockback while the linked Chitin Plate braces 55% of the self-recoil.",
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
      "High angular velocity accelerates every organ cooldown up to 3x faster, turning high-RPM spinners and whip builds into relentless engines.",
  },
  CHAIN_REACTION: {
    id: "CHAIN_REACTION",
    name: "Chain Reaction",
    shortLabel: "Chain React",
    color: "#f97316",
    shortRule: "Blister/Bumper blasts fire neighboring organs free",
    description:
      "Triggering a Volatile Blister or Bumper Sac blast immediately fires all connected or nearby active organs for free (1.5s internal cooldown).",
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
      "Raises your core restitution to 1.15; every creature or reef rock collision erupts with spin sparks and bonus slam knockback.",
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
    shortRule: "Holding Boost pulls scrap, mines, shots & foes",
    description:
      "Holding RMB/Space emits a 235px gravitational vortex that slurps Edible Scrap, Spore Mines, shots, and enemies inward.",
  },
  RIM_WALKER: {
    id: "RIM_WALKER",
    name: "Current Rider",
    shortLabel: "Current Rider",
    color: "#2dd4bf",
    shortRule: "+14% open-water thrust & +50% boost in outer Current",
    description:
      "Streamlined hydro-fins grant +14% open-water propulsion and +50% surge thrust when banking off the outer Abyssal Current.",
  },
  MITOSIS_BUD: {
    id: "MITOSIS_BUD",
    name: "Mitosis Bud",
    shortLabel: "Mitosis",
    color: "#38bdf8",
    shortRule: "Buds a fast mini-clone with your forward organ",
    description:
      "Once every 10s when taking a heavy hit or dropping below 50% HP, buds off a fast mini-clone carrying a copy of your lead organ for 5s.",
  },
};

export const ALL_MUTATION_IDS: readonly MutationId[] = Object.keys(
  MUTATION_SPECS
) as MutationId[];
