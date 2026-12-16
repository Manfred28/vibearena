import type { ChassisId, EffectId, TriggerId } from './sim/types.ts';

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
    },
    SHOCKWAVE: {
      baseRadius: 92,
      maxRadius: 195,
      baseDamage: 23.5,
      baseImpulse: 315,
    },
    MIASMA_POOL: {
      baseRadius: 56,
      maxRadius: 136,
      baseDamagePerPulse: 6.2,
      pulseIntervalTicks: 15,
      baseDurationTicks: 200,
    },
    SIPHON_TETHER: {
      baseRange: 210,
      maxBreakRange: 295,
      baseDurationTicks: 180, // 3.0s
      baseDrainPerSec: 17,
      healRatio: 0.65,
      slowFactor: 0.62,
      onDeathBurstSeconds: 1.25,
    },
    WARD_PULSE: {
      baseRadius: 118,
      maxRadius: 225,
      baseShieldHp: 31,
      baseDurationTicks: 230,
    },
  } satisfies Record<EffectId, Record<string, number>>,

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
    evoMaxConsecutiveDominance: 5, // Must not freeze for 6+ steps
    evoEvalSeeds: 12,
    determinismSeed: 42,
    minAvgDurationSec: 12,
    maxAvgDurationSec: 24,
  },
} as const;
