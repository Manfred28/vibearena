import type {
  CoreBodyPlanId,
  MutationId,
  OrganDepth,
  OrganId,
  OrganSizeClass,
  SynergyId,
} from "./sim/types.ts";

export interface CoreBodyPlanSpec {
  id: CoreBodyPlanId;
  name: string;
  roleTitle: string;
  traitName: string;
  traitShort: string;
  tagline: string;
  radius: number;
  mass: number;
  maxHp: number;
  turnTorqueMult: number;
  cruiseMult: number;
  startBiomass: number;
  accentColor: string;
  // Chassis-specific mechanical traits
  maxSmallDepth: OrganDepth;
  maxMediumDepth: OrganDepth;
  lateralGripMult: number;
  coreIsConduit: boolean;
  passiveLimbRegrowTicks: number;
  turnStaggerDurationMult: number;
  rearArmorArcRad: number;     // Total arc around Math.PI (rear) protected by built-in carapace (0 if none)
  rearArmorDR: number;         // Damage reduction fraction on rear core shell hits
  hasArticulatedTail: boolean; // True for Siphonophore coupled pendulum rear lobe
  tailRadius: number;
  tailOffset: number;          // Rest distance behind front core center
}

export interface OrganSpec {
  id: OrganId;
  name: string;
  shortLabel: string;
  sizeClass: OrganSizeClass;
  maxDepth: OrganDepth;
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
  limbDamageBonusMult?: number;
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
  // Bio-Anchor parameters
  anchorSpeed?: number;
  anchorRangeTicks?: number;
  anchorTetherTicks?: number;
  anchorRestLength?: number;
  anchorStiffness?: number;
  anchorDamping?: number;
  // Voltaic Node parameters
  voltaicZapRange?: number;
  voltaicZapDamage?: number;
  voltaicZapKnockback?: number;
  voltaicTripwireDamage?: number;
  voltaicMinChargeToFire?: number;
  voltaicHydroDisruptTicks?: number;
  // Ink Vent parameters
  inkCloudRadius?: number;
  inkCloudDurationTicks?: number;
  inkVentRecoilImpulse?: number;
}

export interface SynergySpec {
  id: SynergyId;
  name: string;
  organA: OrganId;
  organB: OrganId;
  color: string;
  plainEffect: string;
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

export const CORE_BODY_PLANS: Record<CoreBodyPlanId, CoreBodyPlanSpec> = {
  DART: {
    id: "DART",
    name: "Dart",
    roleTitle: "Agile Whip Hunter",
    traitName: "Whipfoil",
    traitShort: "Depth-4 Small tips · +18% turn grip",
    tagline:
      "Razor-fast whip hunter with high turn agility, tighter cornering grip, and Depth-4 Spine tips.",
    radius: 22,
    mass: 7,
    maxHp: 205,
    turnTorqueMult: 1.42,
    cruiseMult: 1.24,
    startBiomass: 12,
    accentColor: "#38bdf8",
    maxSmallDepth: 4,
    maxMediumDepth: 2,
    lateralGripMult: 1.12,
    coreIsConduit: false,
    passiveLimbRegrowTicks: 0,
    turnStaggerDurationMult: 1.0,
    rearArmorArcRad: 0,
    rearArmorDR: 0,
    hasArticulatedTail: false,
    tailRadius: 0,
    tailOffset: 0,
  },
  DRIFTER: {
    id: "DRIFTER",
    name: "Drifter",
    roleTitle: "Synergy Predator",
    traitName: "Neural Membrane",
    traitShort: "Core links nearby D1 organs · regrows 1 limb/20s",
    tagline:
      "Balanced abyssal hull whose core conducts synergies across adjacent D1 organs and slowly regrows broken limbs.",
    radius: 30,
    mass: 11,
    maxHp: 245,
    turnTorqueMult: 1.0,
    cruiseMult: 1.0,
    startBiomass: 14,
    accentColor: "#22d3ee",
    maxSmallDepth: 3,
    maxMediumDepth: 2,
    lateralGripMult: 1.0,
    coreIsConduit: true,
    passiveLimbRegrowTicks: 20 * 60,
    turnStaggerDurationMult: 1.0,
    rearArmorArcRad: 0,
    rearArmorDR: 0,
    hasArticulatedTail: false,
    tailRadius: 0,
    tailOffset: 0,
  },
  LEVIATHAN: {
    id: "LEVIATHAN",
    name: "Leviathan",
    roleTitle: "Armored Dreadnought",
    traitName: "Fortress Sockets",
    traitShort: "Depth-3 Mediums · -50% Turn-Stagger",
    tagline:
      "Colossal dreadnought that supports Medium organs out to Depth 3 and shrugs off half of armor-crack stagger.",
    radius: 42,
    mass: 19,
    maxHp: 350,
    turnTorqueMult: 0.68,
    cruiseMult: 0.78,
    startBiomass: 17,
    accentColor: "#f59e0b",
    maxSmallDepth: 3,
    maxMediumDepth: 3,
    lateralGripMult: 1.0,
    coreIsConduit: false,
    passiveLimbRegrowTicks: 0,
    turnStaggerDurationMult: 0.5,
    rearArmorArcRad: 0,
    rearArmorDR: 0,
    hasArticulatedTail: false,
    tailRadius: 0,
    tailOffset: 0,
  },
  NAUTILUS: {
    id: "NAUTILUS",
    name: "Nautilus",
    roleTitle: "Crescent Shell Bastion",
    traitName: "Pearl Carapace",
    traitShort: "Rear 150° shell (-55% dmg) · Front/flank mounts",
    tagline:
      "Spiral-shelled tactician with an innate armored rear carapace that deflects flank ambushes while focusing weapons forward.",
    radius: 34,
    mass: 15,
    maxHp: 305,
    turnTorqueMult: 0.86,
    cruiseMult: 0.9,
    startBiomass: 15,
    accentColor: "#fbbf24",
    maxSmallDepth: 3,
    maxMediumDepth: 2,
    lateralGripMult: 1.05,
    coreIsConduit: false,
    passiveLimbRegrowTicks: 0,
    turnStaggerDurationMult: 0.75,
    rearArmorArcRad: (150 * Math.PI) / 180,
    rearArmorDR: 0.55,
    hasArticulatedTail: false,
    tailRadius: 0,
    tailOffset: 0,
  },
  SIPHONOPHORE: {
    id: "SIPHONOPHORE",
    name: "Siphonophore",
    roleTitle: "Twin-Lobe Whip Colony",
    traitName: "Pendulum Colony",
    traitShort: "Articulated rear lobe adds real swing whip speed",
    tagline:
      "Segmented dual-core organism whose coupled rear lobe whips through turns like a live double-pendulum.",
    radius: 23,
    mass: 9.5,
    maxHp: 245,
    turnTorqueMult: 1.18,
    cruiseMult: 1.08,
    startBiomass: 14,
    accentColor: "#c084fc",
    maxSmallDepth: 3,
    maxMediumDepth: 2,
    lateralGripMult: 1.06,
    coreIsConduit: false,
    passiveLimbRegrowTicks: 0,
    turnStaggerDurationMult: 1.0,
    rearArmorArcRad: 0,
    rearArmorDR: 0,
    hasArticulatedTail: true,
    tailRadius: 17,
    tailOffset: 44,
  },
};

export const ALL_CORE_BODY_PLAN_IDS: readonly CoreBodyPlanId[] = [
  "DART",
  "DRIFTER",
  "LEVIATHAN",
  "NAUTILUS",
  "SIPHONOPHORE",
];

export function getGauntletBiomassBudget(
  roundIndex: number,
  coreBodyPlan: CoreBodyPlanId = "DRIFTER",
  bonusBiomass = 0
): number {
  const plan = CORE_BODY_PLANS[coreBodyPlan];
  const roundCap = Math.min(
    SIM_CONFIG.gauntletBiomassMax,
    plan.startBiomass + Math.max(0, roundIndex) * SIM_CONFIG.gauntletBiomassPerRound
  );
  return roundCap + Math.max(0, Math.min(SIM_CONFIG.gauntletMaxBonusBiomass, bonusBiomass));
}

export const SIM_CONFIG = {
  // Fixed timestep & 240Hz sub-stepping
  tickRate: 60,
  dt: 1 / 60,
  substeps: 4,
  subDt: 1 / 240,
  contactIterations: 3,

  // Freeform Branching Anatomy & Biomass Budget
  maxBranchDepth: 4,
  maxOrgansPerCreature: 16,
  organOverlapFactor: 0.85,        // Non-overlap threshold: dist >= (rA + rB) * 0.85
  organSnapEmbedFactor: 0.72,      // Organic surface snap distance: rParent + rChild * 0.72
  organProximitySynergyPad: 12,    // Proximity synergy triggers within rA + rB + 12px (or parent-child / 1-hop Spine)
  drifterCoreConduitMaxAngleRad: (95 * Math.PI) / 180, // Drifter Neural Membrane links D1 organs within 95° around Core
  siphonophoreTailMaxAngleRad: (58 * Math.PI) / 180,   // Max rear lobe hinge swing deflection
  siphonophoreTailSpringK: 42,     // Spring stiffness pulling Siphonophore tail toward alignment
  siphonophoreTailDamping: 6.4,    // Damping ratio preventing wild tail oscillation
  siphonophoreTailCoupling: 0.85,  // Coupling gain from core turn/lateral accel into tail whip
  gauntletBiomassStart: 14,
  gauntletBiomassPerRound: 5,
  gauntletBiomassMax: 34,
  gauntletMaxHearts: 3,
  gauntletMaxBonusBiomass: 4,
  sandboxBiomassCap: 44,

  // Body & Kinetic Drag Physics (DRIFTER default baseline)
  coreRadius: 30,
  coreMass: 11,
  coreRestitution: 0.78,           // Crisp rebound on hull clash so fights joust instead of gluing
  coreMaxHp: 260,
  linearDampingRate: 0.85,
  angularDampingRate: 1.25,
  maxSpeed: 740,
  maxAngularSpeed: 18.0,

  // Breakable Limbs, Cascade Severing & Edible Scrap
  limbDamageShare: 0.75,           // 75% of organ hit damage goes to limb HP
  limbCoreBleedShare: 0.25,        // 25% bleeds to creature core HP
  limbSeverCoreShock: 14,          // Structural shock to core when a limb breaks off
  limbRegrowHpFraction: 0.7,       // Regrown limb returns at 70% max limb HP
  limbDamagedVisualThreshold: 0.45,// Below 45% HP renders fractures & flicker
  scrapRadius: 16,                 // Larger unmistakable floating severed-organ pickup
  scrapHealAmount: 16,
  scrapLifetimeTicks: 24 * 60,     // 24s drift lifetime
  scrapOwnerImmunityTicks: 48,     // 0.8s universal fling grace so severed organs escape melee before pickup
  scrapPopSpeed: 265,              // Strong outward fling into open water so pickups are a visible race

  // Smash-style Low-HP Knockback Scaling: 1 + (1 - hp/maxHp) * 1.35
  lowHpKnockbackScale: 1.35,
  megaLaunchImpulseThreshold: 5800,

  // AoE Blast Damage Dampening
  aoeBlastDampenWindowTicks: 20,
  aoeBlastDampenFactor: 0.35,

  // Positional slop correction (Baumgarte-style)
  positionSlop: 0.2,
  positionCorrectionPercent: 0.82,
  contactVelocityThreshold: 5,

  // Tether safety bounds
  maxTetherForce: 13500,
  maxTetherStretch: 440,

  // Core swim, steering & Mouse-Aim PD torque controller (real inertia-bounded!)
  coreForwardForce: 5600,
  coreReverseForce: 4100,
  coreSteerTorque: 165000,
  manualWhipSteerMult: 2.45,       // Snappy Q/E whip-spin assist for touchpad & keyboard users
  mouseAimNaturalFreq: 14.4,       // rad/s PD natural frequency for crisp Hammerfight & touchpad whips
  mouseAimDampingRatio: 0.78,      // Lively settle so short touchpad flicks build clean whip speed
  maxMouseTurnTorque: 840000,      // Real torque ceiling prevents infinite-RPM mouse-jiggle exploits
  mouseAimDeadzonePx: 10,          // Cursor deadzone right on core center
  whipTrailSpeedThreshold: 220,    // Organ tip speed (px/s) above which glowing whip arcs appear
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
  suddenDeathStartTick: 58 * 60,   // At 58s, safe ring smoothly shrinks inward until KO
  suddenDeathMinRadius: 280,       // Tight 560px climax brawl pit
  suddenDeathShrinkPerSec: 28,     // Smooth 28 px/s inward shrink
  suddenDeathBurnDps: 24,          // Thermal crush damage/sec outside shrinking Sudden Death rim
  lavaRimBurnDps: 28,              // Volcanic Caldera magma rim burn damage/sec from t = 0
  maxMatchTicks: 85 * 60,          // 85s safety ceiling (Sudden Death forces KOs well before ceiling)

  // Decluttered Arena Toys (Billiard Depth-Charge Spore Mines + Hand-Crafted Reef Rocks)
  sporeMineCount: 2,
  sporeMineRadius: 18,
  sporeMineMass: 5.5,
  sporeMineRestitution: 0.95,
  sporeMineTriggerSpeed: 185,
  sporeMineInstantTriggerSpeed: 340, // Full-speed crash detonates immediately; controlled hits bat & arm!
  sporeMineBatMinSpeed: 72,          // Moderate hits / Bumpers / Spikes bat mine as live depth-charge
  sporeMineBatSpeedBoost: 310,       // Extra launch speed when batted like a billiard ball
  sporeMineArmFuseTicks: 78,         // 1.3s live fuse before auto-detonation
  sporeMineArmGraceTicks: 22,        // 0.36s immunity for the creature that batted the mine
  sporeMineExplosionRadius: 195,
  sporeMineExplosionImpulse: 9600,
  sporeMineExplosionDamage: 24,
  sporeMineRespawnTicks: 10 * 60,
  reefRockCount: 3,
  reefRockRadius: 50,
  reefRockRestitution: 0.7,

  // Biomass Blooms (Active Anti-Stalemate Objectives)
  bloomFirstSpawnTick: 12 * 60,    // First bloom at 12s (reduced frequency)
  bloomSpawnIntervalTicks: 24 * 60,// Every 24s thereafter
  bloomMaxActiveRegular: 1,
  bloomRadius: 26,
  bloomMinSpawnDist: 300,
  bloomMaxSpawnDist: 700,
  bloomHealAmount: 45,
  bloomSuperchargeTicks: 5 * 60,   // 5s Supercharge
  bloomSuperchargeThrustMult: 1.3,
  bloomSuperchargeCdMult: 1.3,
  apexBloomSpawnTick: 38 * 60,     // Golden Apex Bloom at 38s at (0,0) for decisive climax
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
  passiveImpactMaxDamage: 22,      // Reasonable cap on passive hull-ram collisions
  spikeSpinBonusMinOmega: 1.2,     // Easier touchpad/Q-E rotational whip onset (rad/s)
  spikeSpinBonusSlope: 0.1,        // Reaches full +42% whip bonus cleanly around 5.4 rad/s
  spikeSpinBonusMax: 0.42,
  spikeBaseRawDamageCap: 60,       // Caps extreme base + kinetic rotation hits before synergy bonuses
  spikeTotalRawDamageCap: 72,      // Hard single-hit raw cap even with stacked synergies (prevents 120+ freak spikes)
  spikeContactCooldownTicks: 10,

  // Melee Clarity: Chitin Armor-Crack & Turn-Stagger
  chitinCrackRawDamageThreshold: 15.5, // Heavy hit raw damage before 75% DR to crack & wrench a Bulwark
  chitinCrackTurnStaggerTicks: 18,     // 0.30s rotational stagger opening a flank window
  chitinCrackTurnTorqueMult: 0.22,     // 22% turn torque while staggered
  chitinCrackSpinImpulse: 1800,        // Tangential wrench impulse turning struck Bulwark aside
  chitinMawArmorShredMult: 1.5,        // Leviathan Maw chews 1.5x harder into Chitin Bulwark HP
  heavyWeaponTelegraphTicks: 7,        // 0.117s readable laser-sightline charge before Harpoon / Bomb Lobber / Siege Mortar fires

  // Open-Water Wake Slipstream Drafting
  wakeMinSpeed: 190,                 // Creatures faster than 190 px/s leave a hydrodynamic wake
  wakeSampleIntervalTicks: 3,        // Sample every 3 ticks (20 Hz)
  wakeLifetimeTicks: 90,             // 1.5s wake ribbon lifetime — clearly visible & draftable
  wakeCaptureRadius: 64,             // Generous slipstream corridor around wake ribbon
  wakeSlipstreamThrustMult: 1.15,    // +15% thrust while drafting an opponent's wake
  wakeSlipstreamHoldTicks: 24,       // Smooth 0.40s grace while riding a wake

  // Spawn geometry
  duelSpawnDistance: 275,          // 550px apart so mid-water Reef Rocks & flanking approaches matter immediately
  ffaSpawnDistance: 350,
  testDriveArenaRadius: 290,
  testDriveWallRestitution: 0.72,

  // Bot AI tuning
  botMineAvoidRadius: 125,
  botRockAvoidRadius: 118,

  // Synergy tuning constants
  synergyBombExplosionRadius: 125,
  synergyBombExplosionImpulse: 4200,
  synergyBombExplosionDamage: 16,
  synergyBombRecoilMult: 1.22,
  synergyBombCooldownMult: 1.25,
  synergySuperheatedSpeedThreshold: 310,
  synergySuperheatedKnockbackMult: 1.55,
  synergySuperheatedBonusDamage: 9,
  synergySlingshotRange: 175,
  synergySlingshotCooldownTicks: 90,
  synergySlingshotImpulseMult: 1.38,
  synergyReactiveCarapaceCooldownTicks: 130,
  synergyReactiveCarapaceImpulse: 9600,
  synergyReactiveCarapaceDamage: 20,
  synergyMeatHookHealPerSec: 7.5,
  synergyMeatHookBonusShred: 2.6,
  synergyPinballTriggerSpeed: 120,
  synergyPinballSpinImpulse: 2200,
  synergyRipperSpinImpulse: 4200,
  synergyRipperBonusDamage: 5,
  synergySiegeSpeedMult: 1.18,
  synergySiegeKnockbackMult: 1.22,
  synergySiegeRecoilMult: 0.45,
  synergySiegeBonusDamage: 2.5,
  synergySiegeCooldownMult: 1.3,
  // New Organ Wave & Synergy Constants
  voltaicHydroDisruptThrustMult: 0.7, // -30% thrust during soft Hydro-Disrupt (never a stun)
  voltaicHydroDisruptCdMult: 0.78,    // Slows cooldown recovery ~22% while disrupted
  voltaicTripwireMaxDist: 175,        // Max distance between two own Voltaic Nodes to form live arc wire
  voltaicTripwireCooldownTicks: 22,   // Per-node tick cadence for tripwire zaps
  inkCloudProjectileDragRate: 5.2,    // Strong fluid drag slowing enemy projectiles (~45% speed drop)
  inkCloudProjectileDeflectAccel: 260,// Subtle swirling cross-deflection on enemy projectiles
  inkCloudEnemyThrustMult: 0.82,      // -18% enemy thrust inside Ink Cloud
  inkCloudMaxPerCreature: 2,
  synergyPendulumDamageMult: 1.42,    // +42% spike whip dmg while Bio-Anchor is taut at speed
  synergyPendulumSpinImpulse: 2500,
  synergyPendulumMinSpeed: 155,
  synergyAnchoredRecoilMult: 0.28,    // -72% spitter recoil while anchored
  synergyAnchoredSpeedMult: 1.25,     // +25% projectile speed while anchored
  anchorLatchReelImpulse: 3200,       // Immediate inward reel-in kick on rock/rim latch
  anchorReleaseSlingshotImpulse: 4200,// Tangential slingshot launch when releasing with Boost
  anchorEnemyDiveImpulse: 2200,       // Grapple-dive pull when Bio-Anchor hits an enemy directly
  synergyTeslaTetherPulseTicks: 18,   // Periodic shock pulse every 0.3s along electrified Harpoon
  synergyTeslaTetherDamage: 4.5,
  synergyFaradayChargeGain: 45,       // Blocking on Bulwark adds +45% charge to linked Voltaic Node
  synergyFaradayCooldownTicks: 65,
  synergyDepthChargeFuseTicks: 22,    // 0.36s readable telegraph before ignited Ink Cloud detonates
  synergyDepthChargeDamage: 18,
  synergyDepthChargeImpulse: 6200,
  synergyWhirlpoolPullForce: 2600,    // Soft inward vortex pull on foes/scrap inside Maw-linked Ink Cloud

  // Rule-Bender Core Mutation tuning constants
  mutationCentrifugeMaxMult: 3.0,
  mutationCentrifugeFullSpinRad: 9.0,
  mutationChainReactionCooldownTicks: 90,
  mutationDoubleTapDelayTicks: 10,
  mutationDoubleTapCooldownMult: 1.45,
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

  // Phase 3 Game Modes: Live-Graft Pit & Leviathan Hunt
  liveGraftStartBiomass: 8,
  liveGraftBiomassCap: 28,
  liveGraftArenaRadius: 1450,
  liveGraftCurrentStart: 1200,
  liveGraftWildScrapIntervalTicks: 9 * 60, // Periodic drifting organ scrap in the Pit
  liveGraftMaxWildScrap: 7,
  bossBaseHp: 680,
  bossHpPerHunter: 150,
  bossCoreScale: 1.52,
  bossCoreMass: 25,
  bossPhase2HpFrac: 0.65,
  bossPhase3HpFrac: 0.30,
  bossPhase3VoltaicIntervalTicks: 210, // 3.5s Phase 3 radial Voltaic overload burst
  bossPhase3VoltaicRange: 250,
  bossPhase3VoltaicDamage: 16,
  bossRaidHunterBudget: 18,
} as const;

export const ORGAN_SPECS: Record<OrganId, OrganSpec> = {
  CALCIFIED_SPINE: {
    id: "CALCIFIED_SPINE",
    name: "Calcified Spine",
    shortLabel: "Spine",
    sizeClass: "SMALL",
    maxDepth: 3,
    role: "Bone Conduit (1-Hop)",
    keybindHint: "Passive Conduit",
    description:
      "Durable 95-HP structural bone segment for extending whip-tails. Acts as a 1-hop Neural Conduit so two organs attached to the same Spine trigger synergies.",
    accentColor: "#cbd5e1",
    biomassCost: 1,
    limbMaxHp: 95,
    mass: 1.4,
    radius: 10,
    restitution: 0.45,
    cooldownTicks: 0,
  },
  JET_FLAGELLA: {
    id: "JET_FLAGELLA",
    name: "Jet Flagella",
    shortLabel: "Jet",
    sizeClass: "SMALL",
    maxDepth: 3,
    role: "Propulsion & Torque",
    keybindHint: "WASD / RMB / Space",
    description:
      "Directional propulsion nozzle with real rotational leverage. Mount radially for clean gimbal swim, or angled >=45° off-radial for high-RPM Beyblade spin.",
    accentColor: "#38bdf8",
    biomassCost: 2,
    limbMaxHp: 42,
    mass: 1.7,
    radius: 10.5,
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
    sizeClass: "SMALL",
    maxDepth: 3,
    role: "Whip Puncture (1.35x Limb)",
    keybindHint: "Passive / Mouse-Whip",
    description:
      "Serrated calcified lance. Mount on depth-2/3 Spine tails and flick your mouse cursor to whip past 260 px/s for 1.35x limb-shearing damage.",
    accentColor: "#f8fafc",
    biomassCost: 2,
    limbMaxHp: 55,
    mass: 2.8,
    radius: 11,
    restitution: 0.6,
    cooldownTicks: 9,
    limbDamageBonusMult: 1.4,
    spikeBaseDamage: 8.2,
    spikeSpeedScale: 0.16,
    spikeBonusKnockback: 3400,
  },
  VOLATILE_BLISTER: {
    id: "VOLATILE_BLISTER",
    name: "Volatile Blister",
    shortLabel: "Blister",
    sizeClass: "MEDIUM",
    maxDepth: 2,
    role: "Explosive Limbshear",
    keybindHint: "Hard Hit / LMB",
    description:
      "Detonates on high-speed impact or manual Fire for massive radial blast launch + AoE limb damage. Self-regrows after 6s unless severed off.",
    accentColor: "#ef4444",
    biomassCost: 2,
    limbMaxHp: 45,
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
  RECOIL_SPITTER: {
    id: "RECOIL_SPITTER",
    name: "Recoil Spitter",
    shortLabel: "Spitter",
    sizeClass: "MEDIUM",
    maxDepth: 2,
    role: "Acid & Recoil Thrust",
    keybindHint: "LMB / J / Shift",
    description:
      "Fires heavy acid globs with violent Newton's 3rd Law recoil. Mount on rear tentacles to rocket-boost forward while shredding pursuers.",
    accentColor: "#a3e635",
    biomassCost: 3,
    limbMaxHp: 55,
    mass: 2.8,
    radius: 13.5,
    restitution: 0.5,
    cooldownTicks: 46,
    spitterGlobSpeed: 680,
    spitterGlobRadius: 9.5,
    spitterGlobDamage: 12.5,
    spitterGlobKnockback: 3400,
    spitterGlobTicks: 72,
    spitterRecoilImpulse: 4600,
  },
  HARPOON_TENDRIL: {
    id: "HARPOON_TENDRIL",
    name: "Harpoon Tendril",
    shortLabel: "Harpoon",
    sizeClass: "MEDIUM",
    maxDepth: 2,
    role: "Tether & Whip",
    keybindHint: "LMB / J / Shift",
    description:
      "Launches a barbed bio-tether that latches onto enemies OR Spore Mines for 2.5s. Flick your aim and boost to whip tethered prey into hazards or spikes.",
    accentColor: "#2dd4bf",
    biomassCost: 3,
    limbMaxHp: 55,
    mass: 2.5,
    radius: 13,
    restitution: 0.5,
    cooldownTicks: 104,
    harpoonSpeed: 940,
    harpoonRangeTicks: 48,
    harpoonTetherTicks: 155,
    harpoonRestLength: 92,
    harpoonStiffness: 92,
    harpoonDamping: 7.5,
  },
  BUMPER_SAC: {
    id: "BUMPER_SAC",
    name: "Bumper Sac",
    shortLabel: "Bumper",
    sizeClass: "MEDIUM",
    maxDepth: 2,
    role: "Elastic Shockwave",
    keybindHint: "Passive / RMB / Space",
    description:
      "Pressurized elastic bladder (restitution 1.15). Passively pinballs foes and Spore Mines; RMB/Space fires a radial shockwave blast.",
    accentColor: "#f59e0b",
    biomassCost: 3,
    limbMaxHp: 68,
    mass: 2.9,
    radius: 14.5,
    restitution: 1.15,
    cooldownTicks: 102,
    bumperBlastRadius: 190,
    bumperBlastImpulse: 11200,
    bumperBlastDamage: 15,
  },
  CHITIN_PLATE: {
    id: "CHITIN_PLATE",
    name: "Chitin Bulwark",
    shortLabel: "Bulwark",
    sizeClass: "LARGE",
    maxDepth: 1,
    role: "Large Armor Shield (D1)",
    keybindHint: "Passive Shield",
    description:
      "Massive 20px, 135-HP calcified carapace mounted directly on the Core. Physically shields smaller organs behind it and cuts incoming damage by 75%.",
    accentColor: "#94a3b8",
    biomassCost: 4,
    limbMaxHp: 135,
    mass: 8.5,
    radius: 24,
    restitution: 0.25,
    cooldownTicks: 0,
    chitinDamageReduction: 0.75,
  },
  GRINDER_MAW: {
    id: "GRINDER_MAW",
    name: "Leviathan Maw",
    shortLabel: "Maw",
    sizeClass: "LARGE",
    maxDepth: 1,
    role: "Large Shredder (1.35x Limb)",
    keybindHint: "Passive Contact",
    description:
      "Colossal Depth-1 mandible cluster that chews through enemy limbs for 1.35x Organ HP damage while applying gripping snare impulses.",
    accentColor: "#fb7185",
    biomassCost: 4,
    limbMaxHp: 105,
    mass: 6.4,
    radius: 22,
    restitution: 0.3,
    cooldownTicks: 11,
    limbDamageBonusMult: 1.4,
    grinderDamagePerHit: 11.8,
    grinderSnareImpulse: 920,
    grinderTickCooldown: 11,
  },
  BIO_ANCHOR: {
    id: "BIO_ANCHOR",
    name: "Bio-Anchor",
    shortLabel: "Anchor",
    sizeClass: "MEDIUM",
    maxDepth: 2,
    role: "Terrain Grapple & Slingshot",
    keybindHint: "LMB / Boost Slingshot",
    description:
      "Fast terrain hook that latches onto Reef Rocks or the Arena Rim with an instant reel-in tug. Tap Boost to snap-release for a high-speed slingshot burst, or hit foes directly to grapple-dive in.",
    accentColor: "#14b8a6",
    biomassCost: 3,
    limbMaxHp: 64,
    mass: 2.5,
    radius: 13,
    restitution: 0.5,
    cooldownTicks: 58,
    anchorSpeed: 1240,
    anchorRangeTicks: 56,
    anchorTetherTicks: 240,
    anchorRestLength: 140,
    anchorStiffness: 165,
    anchorDamping: 9.5,
  },
  VOLTAIC_NODE: {
    id: "VOLTAIC_NODE",
    name: "Voltaic Node",
    shortLabel: "Voltaic",
    sizeClass: "SMALL",
    maxDepth: 3,
    role: "Kinetic Arc & Disrupt",
    keybindHint: "Passive Wire / LMB",
    description:
      "Bio-capacitor that charges from speed, spin, and hits. Links twin nodes with a live electric tripwire or zaps nearby foes to briefly dampen enemy Jets.",
    accentColor: "#818cf8",
    biomassCost: 2,
    limbMaxHp: 48,
    mass: 1.8,
    radius: 10.5,
    restitution: 0.5,
    cooldownTicks: 54,
    voltaicZapRange: 175,
    voltaicZapDamage: 11.5,
    voltaicZapKnockback: 2200,
    voltaicTripwireDamage: 8.5,
    voltaicMinChargeToFire: 55,
    voltaicHydroDisruptTicks: 54,
  },
  INK_VENT: {
    id: "INK_VENT",
    name: "Ink Vent",
    shortLabel: "Ink Vent",
    sizeClass: "MEDIUM",
    maxDepth: 2,
    role: "Fluid Drag Cloud",
    keybindHint: "RMB / Space",
    description:
      "Pressurized siphon that vents a swirling 4.5s Ink Cloud with forward thrust kick. Enemy shots entering the cloud lose 45% speed and veer off-course.",
    accentColor: "#a855f7",
    biomassCost: 3,
    limbMaxHp: 54,
    mass: 2.3,
    radius: 13,
    restitution: 0.55,
    cooldownTicks: 118,
    inkCloudRadius: 128,
    inkCloudDurationTicks: 270,
    inkVentRecoilImpulse: 3800,
  },
};

export const ALL_ORGAN_IDS: readonly OrganId[] = [
  "CALCIFIED_SPINE",
  "JET_FLAGELLA",
  "BONE_SPIKE",
  "VOLATILE_BLISTER",
  "RECOIL_SPITTER",
  "HARPOON_TENDRIL",
  "BUMPER_SAC",
  "CHITIN_PLATE",
  "GRINDER_MAW",
  "BIO_ANCHOR",
  "VOLTAIC_NODE",
  "INK_VENT",
];

export const SYNERGY_SPECS: Record<SynergyId, SynergySpec> = {
  BOMB_LOBBER: {
    id: "BOMB_LOBBER",
    name: "Bomb Lobber",
    organA: "VOLATILE_BLISTER",
    organB: "RECOIL_SPITTER",
    color: "#f97316",
    plainEffect: "Acid shots explode into a knockback blast",
    shortRule: "Explosive AoE globs + 1.22x recoil (1.25x CD)",
    description:
      "Linked Blister infuses Recoil Spitter shots into glowing explosive bombs that detonate on hit or expiry for AoE knockback and 1.22x self-recoil (+25% cooldown).",
  },
  SUPERHEATED_LANCE: {
    id: "SUPERHEATED_LANCE",
    name: "Superheated Lance",
    organA: "JET_FLAGELLA",
    organB: "BONE_SPIKE",
    color: "#38bdf8",
    plainEffect: "High-speed spikes ignite with plasma bursts",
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
    plainEffect: "Reeling prey triggers a free shockwave blast",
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
    plainEffect: "Blocking fires an outward counter-blast",
    shortRule: "Blocking on Bulwark triggers zero-recoil blast",
    description:
      "Blocking an attack on Chitin Bulwark unleashes a directional outward blast from the linked Blister with zero self-recoil (2.2s cooldown, no regrow loss).",
  },
  MEAT_HOOK: {
    id: "MEAT_HOOK",
    name: "Meat Hook",
    organA: "GRINDER_MAW",
    organB: "HARPOON_TENDRIL",
    color: "#fb7185",
    plainEffect: "Harpooned prey shred faster and heal you",
    shortRule: "Bonus shred & +12 HP/s leech on tethered prey",
    description:
      "Tethered enemies contacting Leviathan Maw suffer bonus shred bursts and heal you for 12 HP per second of contact.",
  },
  PINBALL_THRUSTER: {
    id: "PINBALL_THRUSTER",
    name: "Pinball Thruster",
    organA: "JET_FLAGELLA",
    organB: "BUMPER_SAC",
    color: "#fde047",
    plainEffect: "Bumper bounces reset Jet Boost and add spin",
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
    plainEffect: "Spike hits spin foes off-aim and shred",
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
    plainEffect: "Launches a piercing slug with braced recoil",
    shortRule: "Piercing 1.22x KB slug (1.3x CD); Bulwark braces 55% recoil",
    description:
      "Spitter launches a faster piercing slug with 1.22x knockback (+30% cooldown) while the linked Chitin Bulwark braces 55% of the self-recoil.",
  },
  PENDULUM_SCYTHE: {
    id: "PENDULUM_SCYTHE",
    name: "Pendulum Scythe",
    organA: "BIO_ANCHOR",
    organB: "BONE_SPIKE",
    color: "#2dd4bf",
    plainEffect: "Swinging on an anchor supercharges spike hits",
    shortRule: "+42% whip dmg & spin while anchored at speed",
    description:
      "While your Bio-Anchor is latched to terrain and swinging past 155 px/s, the linked Bone Spike ignites for +42% damage and extra tangential whip spin.",
  },
  ANCHORED_HOWITZER: {
    id: "ANCHORED_HOWITZER",
    name: "Anchored Howitzer",
    organA: "BIO_ANCHOR",
    organB: "RECOIL_SPITTER",
    color: "#34d399",
    plainEffect: "Anchoring steadies recoil for faster shots",
    shortRule: "-72% recoil & +25% shot velocity while anchored",
    description:
      "While Bio-Anchor is braced on terrain, linked Recoil Spitters suffer 72% less recoil and fire 25% faster, longer-range projectiles.",
  },
  TESLA_TETHER: {
    id: "TESLA_TETHER",
    name: "Tesla Tether",
    organA: "VOLTAIC_NODE",
    organB: "HARPOON_TENDRIL",
    color: "#818cf8",
    plainEffect: "Electrifies your harpoon line with shock pulses",
    shortRule: "Electrifies Harpoon cable for periodic shock pulses",
    description:
      "Linked Voltaic Node energizes your Harpoon cable, pulsing shock damage into tethered foes and disrupting anyone crossing the line.",
  },
  FARADAY_SHELL: {
    id: "FARADAY_SHELL",
    name: "Faraday Shell",
    organA: "VOLTAIC_NODE",
    organB: "CHITIN_PLATE",
    color: "#60a5fa",
    plainEffect: "Blocks charge Voltaic and zap the attacker",
    shortRule: "Bulwark blocks charge Voltaic +45% & fire arc counter",
    description:
      "Blocking an attack on Chitin Bulwark supercharges the linked Voltaic Node by +45% and unleashes a directional arc bolt back at the attacker.",
  },
  DEPTH_CHARGE_PLUME: {
    id: "DEPTH_CHARGE_PLUME",
    name: "Depth-Charge Plume",
    organA: "INK_VENT",
    organB: "VOLATILE_BLISTER",
    color: "#e879f9",
    plainEffect: "Blister blasts ignite ink clouds into shockwaves",
    shortRule: "Blister blasts ignite Ink Clouds into delayed shockwaves",
    description:
      "Triggering a Volatile Blister blast near an Ink Cloud ignites the entire plume after a brief 0.36s glow for a wide secondary shockwave.",
  },
  WHIRLPOOL_GULLET: {
    id: "WHIRLPOOL_GULLET",
    name: "Whirlpool Gullet",
    organA: "INK_VENT",
    organB: "GRINDER_MAW",
    color: "#c084fc",
    plainEffect: "Ink clouds swirl scrap and prey into your jaws",
    shortRule: "Ink Clouds swirl inward, pulling scrap & prey toward Maw",
    description:
      "Ink Clouds vented near Leviathan Maw form a gentle hydrodynamic vortex that pulls Edible Scrap and nearby foes toward your jaws.",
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
    shortRule: "Spitter & Harpoon fire a 2-shot burst (+45% CD)",
    description:
      "Active Fire weapons (Recoil Spitter, Harpoon Tendril) fire a second follow-up shot 10 ticks later with full Newton's 3rd Law recoil, at +45% reload cooldown.",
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
