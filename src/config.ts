import type { ChassisId, EffectId, FactionId, TriggerId } from './sim/types.ts';

export interface ChassisConfig {
  hp: number;
  mass: number;
  radius: number;
  speed: number;
  turnRate: number;
  attackRange: number;
  preferredRange: number;
  retreatRange: number;
  attackDamage: number;
  attackCooldownTicks: number;
  spawnCount: number;
  runePotencyScale: number;
  frontShieldArcRad: number;
  frontProjectileReduction: number;
  swiftStepDurationTicks: number;
  swiftStepSpeedMult: number;
  projectileSpeed: number;
  projectileRadius: number;
  projectileLifetimeTicks: number;
}

export interface TriggerConfig {
  potency: number;
  durationMult: number;
  repeatable: boolean;
  engageRange?: number;
  hpThreshold?: number;
  intervalTicks?: number;
  maxActiveMinionsPerCaster?: number;
}

export const CONFIG = {
  sim: {
    tickRate: 60,
    dt: 1 / 60,
    maxTicks: 2400, // 40s absolute failsafe
    maxUnits: 120,
    separationStiffness: 0.48,
    separationIterations: 2,
    velocityDamping: 0.84,
    steeringAccel: 760,
    visualEventLifetimeTicks: 26,
    meleeLungeTicks: 10,
    shieldFlashTicks: 12,
    hitFlashTicks: 8,
    maxShieldHpRatio: 0.95,
  },

  arena: {
    radius: 600,
    wallSteerMargin: 60,
    wallSteerStrength: 340,
    deploymentBaseRadius: 340,
    deploymentRowOffsets: {
      FRONT: -64,
      MID: 0,
      BACK: 64,
    },
    deploymentColOffsets: {
      LEFT: -66,
      CENTER: 0,
      RIGHT: 66,
    },
    skirmisherPairLateralOffset: 15,
    skirmisherPairDepthOffset: 8,
  },

  suddenDeath: {
    startTick: 1200, // 20s
    shrinkDurationTicks: 900, // 15s linear shrink
    minSafeRadius: 80,
    damageIntervalTicks: 15, // 0.25s
    baseDamagePct: 0.04,
    escalatingDamagePctPerSec: 0.015,
  },

  chassis: {
    VANGUARD: {
      hp: 266,
      mass: 3.0,
      radius: 20,
      speed: 84,
      turnRate: 3.6,
      attackRange: 35,
      preferredRange: 26,
      retreatRange: 0,
      attackDamage: 25.5,
      attackCooldownTicks: 43,
      spawnCount: 1,
      runePotencyScale: 1.0,
      frontShieldArcRad: (120 * Math.PI) / 180,
      frontProjectileReduction: 0.4,
      swiftStepDurationTicks: 0,
      swiftStepSpeedMult: 1.0,
      projectileSpeed: 0,
      projectileRadius: 0,
      projectileLifetimeTicks: 0,
    },
    SKIRMISHER: {
      hp: 100,
      mass: 1.0,
      radius: 12.5,
      speed: 142,
      turnRate: 7.6,
      attackRange: 26,
      preferredRange: 19,
      retreatRange: 0,
      attackDamage: 14.5,
      attackCooldownTicks: 26,
      spawnCount: 2,
      runePotencyScale: 0.5,
      frontShieldArcRad: 0,
      frontProjectileReduction: 0,
      swiftStepDurationTicks: 90, // 1.5s
      swiftStepSpeedMult: 1.46,
      projectileSpeed: 0,
      projectileRadius: 0,
      projectileLifetimeTicks: 0,
    },
    ARCANIST: {
      hp: 112,
      mass: 1.0,
      radius: 14.5,
      speed: 88,
      turnRate: 5.5,
      attackRange: 258,
      preferredRange: 228,
      retreatRange: 135,
      attackDamage: 20.5,
      attackCooldownTicks: 46,
      spawnCount: 1,
      runePotencyScale: 1.0,
      frontShieldArcRad: 0,
      frontProjectileReduction: 0,
      swiftStepDurationTicks: 0,
      swiftStepSpeedMult: 1.0,
      projectileSpeed: 375,
      projectileRadius: 6,
      projectileLifetimeTicks: 62,
    },
  } satisfies Record<ChassisId, ChassisConfig>,

  minion: {
    hp: 31,
    mass: 0.55,
    radius: 8.5,
    speed: 148,
    turnRate: 8.5,
    attackRange: 20,
    preferredRange: 15,
    attackDamage: 7.2,
    attackCooldownTicks: 28,
    maxGeneration: 2,
  },

  triggers: {
    ON_ENGAGE: {
      potency: 1.8,
      durationMult: 1.0,
      repeatable: false,
      engageRange: 185,
    },
    ON_FIRST_HIT: {
      potency: 2.0,
      durationMult: 1.0,
      repeatable: false,
    },
    ON_LOW_HP: {
      potency: 2.5,
      durationMult: 1.0,
      repeatable: false,
      hpThreshold: 0.4,
    },
    ON_DEATH: {
      potency: 2.5,
      durationMult: 1.5,
      repeatable: false,
    },
    ON_EVERY_5S: {
      potency: 0.8,
      durationMult: 1.0,
      repeatable: true,
      intervalTicks: 300,
      maxActiveMinionsPerCaster: 2,
    },
  } satisfies Record<TriggerId, TriggerConfig>,

  effects: {
    SPAWN_MINIONS: {
      baseCount: 1.35,
      minCount: 1,
      maxCount: 4,
      spawnSpreadRadius: 28,
      potencyHpScale: 0.22,
      tier2VolatileShockwavePotency: 0.5,
    },
    SHOCKWAVE: {
      baseRadius: 92,
      maxRadius: 195,
      baseDamage: 23.5,
      baseImpulse: 315,
      tier2AftershockDelayTicks: 60,
      tier2PullImpulse: 120,
      tier2SecondBlastScale: 0.8,
    },
    MIASMA_POOL: {
      baseRadius: 56,
      maxRadius: 136,
      baseDamagePerPulse: 6.2,
      pulseIntervalTicks: 15,
      baseDurationTicks: 200,
      tier2DriftSpeed: 28,
      tier2ShieldReduction: 0.5,
    },
    SIPHON_TETHER: {
      baseRange: 210,
      maxBreakRange: 295,
      baseDurationTicks: 180, // 3.0s
      baseDrainPerSec: 17,
      healRatio: 0.65,
      slowFactor: 0.62,
      onDeathBurstSeconds: 1.25,
      tier2MaxTargets: 2,
    },
    WARD_PULSE: {
      baseRadius: 118,
      maxRadius: 225,
      baseShieldHp: 31,
      baseDurationTicks: 230,
      tier2SpeedBonus: 0.25,
      tier2MeleeReflectRatio: 0.25,
    },
    // Phase 2 Faction-exclusive Rune Effects
    ACID_BILE: {
      baseRange: 290,
      baseDamage: 20,
      shieldDamageMult: 2.5,
      armorBreakBonus: 0.2,
      armorBreakDurationTicks: 180, // 3.0s
      projectileSpeed: 350,
      projectileRadius: 8,
      projectileLifetimeTicks: 70,
      tier2SplashRadius: 52,
      tier2ArmorBreakDurationTicks: 270, // 4.5s
    },
    SOUL_SHACKLE: {
      baseRange: 260,
      baseDurationTicks: 240, // 4.0s
      baseInitialDamage: 12,
      skeletonHpScale: 1.15,
      tier2MaxTargets: 2,
      tier2SkeletonHpScale: 1.5,
    },
    ARC_TESLA: {
      baseRange: 270,
      chainJumpRange: 185,
      baseDamage: 24,
      maxChains: 3,
      chainDamageDecay: 0.9,
      tier2MaxChains: 4,
      tier2DamageBonus: 1.25,
      tier2SlowTicks: 42,
      tier2SlowFactor: 0.7,
    },
  } satisfies Record<EffectId, Record<string, number>>,

  // Phase 2 Match, Economy & Workshop constants
  match: {
    totalRounds: 6,
    startingEssence: 3,
    roundIncome: 3,
    essenceBankCap: 2, // Max 5 total at round start (2 banked + 3 income)
    mirroredDraftSize: 4,
    startingSlotCount: 3,
    maxGridSlots: 5,
    maxExpansionsPerMatch: 3,
    bolsterHpMassBonus: 0.3, // +30% HP & mass for Vanguard/Arcanist; +1 unit for Skirmisher
    costs: {
      draftNewRune: 2,
      swapRune: 1,
      empowerTier2: 3,
      expandWarband: 2,
      fleshSplice: 2,
      barrowHarvest: 1,
      clockworkRewire: 1,
    },
    placementPoints: {
      2: [3, 1],
      3: [4, 2, 0],
      4: [4, 2, 1, 0],
    } as Record<number, readonly number[]>,
  },

  factions: {
    NEUTRAL: {
      name: 'Free Company',
      subtitle: 'Balanced Baseline',
      maxSlots: 5,
      hpMult: 1.0,
      massMult: 1.0,
    },
    FLESH_WEAVERS: {
      name: 'Flesh-Weavers',
      subtitle: 'Chimera Cult',
      maxSlots: 3,
      hpMult: 1.25,
      massMult: 1.25,
      maxSplicedSlots: 2,
      maxRunesPerSlot: 2,
      exclusiveEffect: 'ACID_BILE' as EffectId,
    },
    BARROW_COURT: {
      name: 'Barrow Court',
      subtitle: 'Necromancers',
      maxSlots: 5,
      onDeathPotency: 3.2,
      maxHarvestsPerRound: 2,
      risenHpRatio: 0.75,
      risenDecayPctPerSec: 0.02,
      exclusiveEffect: 'SOUL_SHACKLE' as EffectId,
    },
    CLOCKWORK_GUILD: {
      name: 'Clockwork Guild',
      subtitle: 'Artificers',
      maxSlots: 5,
      overclockIntervalTicks: 210, // 3.5s
      overclockBurstTicks: 60, // 1.0s
      overclockSpeedBonus: 0.3,
      overclockAttackSpeedBonus: 0.3,
      exclusiveEffect: 'ARC_TESLA' as EffectId,
    },
  } satisfies Record<FactionId, Record<string, unknown>>,

  bots: {
    specialistSaveForTier2Prob: 0.45,
    tempoExpandPriority: 0.9,
    reactiveCounterWeight: 2.2,
  },

  balance: {
    sweepMatchCount: 400,
    sweepWarbandCount: 4,
    sweepSlotCount: 4,
    minRuneWinRate: 0.15,
    maxRuneWinRate: 0.35,
    predatorTopFraction: 0.1,
    predatorRequiredCounters: 2,
    predatorCounterWinRate: 0.65,
    predatorEvalSeeds: 20,
    pivotBadMatchupThreshold: 0.25,
    pivotTargetRecoveryWinRate: 0.45,
    pivotEvalSeeds: 20,
    evoSteps: 15,
    evoMaxConsecutiveDominance: 5,
    evoEvalSeeds: 12,
    determinismSeed: 42,
    minAvgDurationSec: 12,
    maxAvgDurationSec: 24,
    phase2FactionSweepSeeds: 200,
    phase2MaxFactionWinRate: 0.65,
  },
} as const;
