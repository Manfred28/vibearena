import { CONFIG } from '../../config.ts';
import type { SeededRng } from '../prng.ts';
import type {
  DelayedEffect,
  EffectId,
  HazardZone,
  ProjectileEntity,
  RuneTier,
  UnitEntity,
  VisualEventKind,
} from '../types.ts';

export interface DamageOptions {
  isProjectile?: boolean;
  isMelee?: boolean;
  isReflected?: boolean;
  ignoreTowerShield?: boolean;
  shieldDamageMult?: number;
  projectileOriginX?: number;
  projectileOriginY?: number;
  sourceWarbandId?: string | null;
  sourceSlotId?: string | null;
}

export interface EffectApi {
  readonly tick: number;
  readonly arenaRadius: number;
  readonly rng: SeededRng;
  readonly units: readonly UnitEntity[];
  allocateId(): number;
  canSpawnUnit(): boolean;
  addUnit(unit: UnitEntity): void;
  addProjectile(projectile: ProjectileEntity): void;
  addHazard(hazard: HazardZone): void;
  addDelayedEffect(effect: DelayedEffect): void;
  applyDamage(attacker: UnitEntity | null, target: UnitEntity, amount: number, opts?: DamageOptions): number;
  grantShield(target: UnitEntity, amount: number, durationTicks: number, aegisTier2?: boolean): void;
  healUnit(target: UnitEntity, amount: number): void;
  emitVisual(
    kind: VisualEventKind,
    warbandId: string,
    x: number,
    y: number,
    radius: number,
    opts?: {
      tx?: number;
      ty?: number;
      points?: Array<{ x: number; y: number }>;
      angle?: number;
      ticks?: number;
    },
  ): void;
  findNearestEnemy(caster: UnitEntity, maxRange?: number): UnitEntity | null;
  findNearestEnemies(caster: UnitEntity, maxRange: number, limit: number): UnitEntity[];
  findNearestAlly(caster: UnitEntity, excludeSelf: boolean): UnitEntity | null;
}

export interface EffectContext {
  caster: UnitEntity;
  potency: number;
  durationMult: number;
  repeatable: boolean;
  tier: RuneTier;
  api: EffectApi;
}

export interface EffectPlugin {
  readonly id: EffectId;
  execute(ctx: EffectContext): void;
}

function clampToArena(x: number, y: number, arenaRadius: number, margin: number): { x: number; y: number } {
  const maxR = Math.max(20, arenaRadius - margin);
  const d = Math.hypot(x, y);
  if (d <= maxR || d === 0) return { x, y };
  const s = maxR / d;
  return { x: x * s, y: y * s };
}

export function createMinionEntity(
  api: EffectApi,
  warbandId: string,
  faction: UnitEntity['faction'],
  slotId: string,
  parentId: number | null,
  generation: number,
  directive: UnitEntity['directive'],
  x: number,
  y: number,
  angle: number,
  maxHp: number,
  volatileExplosionPotency: number,
): UnitEntity {
  return {
    id: api.allocateId(),
    warbandId,
    faction,
    slotId,
    row: 'FRONT',
    chassis: 'SKIRMISHER',
    rune: null,
    runes: [],
    directive,
    isMinion: true,
    isRisen: false,
    generation,
    parentId,
    x,
    y,
    vx: Math.cos(angle) * 45,
    vy: Math.sin(angle) * 45,
    angle,
    radius: CONFIG.minion.radius,
    mass: CONFIG.minion.mass,
    hp: maxHp,
    maxHp,
    shieldHp: 0,
    shieldTicksRemaining: 0,
    shieldAegisTier2: false,
    attackCooldown: Math.floor(CONFIG.minion.attackCooldownTicks * 0.5),
    runeCooldown: 0,
    runeCooldowns: [],
    oneShotFired: true,
    runeOneShotFired: [],
    tetherTargetId: null,
    tetherTicksRemaining: 0,
    tetherDrainPerTick: 0,
    tetherSlowFactor: 1,
    tethers: [],
    swiftStepTicks: 0,
    overclockTicks: 0,
    armorBreakTicks: 0,
    soulShackleTicks: 0,
    soulShackleCasterWarbandId: null,
    soulShackleTier2: false,
    teslaSlowTicks: 0,
    volatileExplosionPotency,
    lastTargetId: null,
    lungeTicks: 0,
    recoilTicks: 0,
    recoilAngle: angle,
    shieldBlockFlashTicks: 0,
    hitFlashTicks: 0,
  };
}

export const EFFECT_REGISTRY: Record<EffectId, EffectPlugin> = {
  SPAWN_MINIONS: {
    id: 'SPAWN_MINIONS',
    execute({ caster, potency, repeatable, tier, api }) {
      if (caster.generation >= CONFIG.minion.maxGeneration) return;
      const cfg = CONFIG.effects.SPAWN_MINIONS;
      const rawCount = Math.round(cfg.baseCount * potency);
      let count = Math.max(cfg.minCount, Math.min(cfg.maxCount, rawCount));

      if (repeatable) {
        const cap = CONFIG.triggers.ON_EVERY_5S.maxActiveMinionsPerCaster ?? 2;
        let activeOwned = 0;
        for (const u of api.units) {
          if (u.hp > 0 && u.isMinion && u.parentId === caster.id) {
            activeOwned++;
          }
        }
        count = Math.min(count, Math.max(0, cap - activeOwned));
      }

      if (count <= 0) return;

      const minionMaxHp = Math.max(
        16,
        Math.round(CONFIG.minion.hp * (1 + cfg.potencyHpScale * Math.max(0, potency - 1))),
      );
      const volatilePotency = tier === 2 ? cfg.tier2VolatileShockwavePotency : 0;
      let spawned = 0;
      const baseAngle = api.rng.range(0, Math.PI * 2);

      for (let i = 0; i < count; i++) {
        if (!api.canSpawnUnit()) break;
        const a = baseAngle + (i * Math.PI * 2) / count + api.rng.range(-0.2, 0.2);
        const dist = cfg.spawnSpreadRadius + api.rng.range(-4, 6);
        const pos = clampToArena(
          caster.x + Math.cos(a) * dist,
          caster.y + Math.sin(a) * dist,
          api.arenaRadius,
          CONFIG.minion.radius + 8,
        );

        const minion = createMinionEntity(
          api,
          caster.warbandId,
          caster.faction,
          caster.slotId,
          caster.id,
          caster.generation + 1,
          caster.directive,
          pos.x,
          pos.y,
          caster.angle,
          minionMaxHp,
          volatilePotency,
        );
        api.addUnit(minion);
        spawned++;
      }

      if (spawned > 0) {
        api.emitVisual('SPAWN_MINIONS', caster.warbandId, caster.x, caster.y, cfg.spawnSpreadRadius + 14, {
          ticks: 18,
        });
      }
    },
  },

  SHOCKWAVE: {
    id: 'SHOCKWAVE',
    execute({ caster, potency, tier, api }) {
      const cfg = CONFIG.effects.SHOCKWAVE;
      const radius = Math.min(cfg.maxRadius, cfg.baseRadius * (0.72 + 0.28 * potency));
      const damage = cfg.baseDamage * potency;
      const impulse = cfg.baseImpulse * (0.75 + 0.25 * potency);

      api.emitVisual('SHOCKWAVE', caster.warbandId, caster.x, caster.y, radius, {
        ticks: 22,
      });

      const snapshotTargets = [...api.units];
      for (const target of snapshotTargets) {
        if (target.hp <= 0 || target.warbandId === caster.warbandId) continue;
        const dx = target.x - caster.x;
        const dy = target.y - caster.y;
        const dist = Math.hypot(dx, dy);
        if (dist <= radius + target.radius) {
          const nx = dist > 0.001 ? dx / dist : Math.cos(caster.angle);
          const ny = dist > 0.001 ? dy / dist : Math.sin(caster.angle);
          const falloff = 1 - Math.min(0.65, dist / (radius + target.radius + 1)) * 0.45;
          const knock = (impulse * falloff) / Math.sqrt(Math.max(0.5, target.mass));
          target.vx += nx * knock;
          target.vy += ny * knock;
          target.recoilTicks = 10;
          target.recoilAngle = Math.atan2(ny, nx);
          api.applyDamage(caster, target, damage * falloff, {
            sourceWarbandId: caster.warbandId,
            sourceSlotId: caster.slotId,
          });
        }
      }

      // Tier II Twist (Aftershock): schedule a second pulse 60 ticks later pulling inward then blasting outward
      if (tier === 2) {
        api.addDelayedEffect({
          id: api.allocateId(),
          kind: 'SHOCKWAVE_AFTERSHOCK',
          warbandId: caster.warbandId,
          casterId: caster.id,
          sourceSlotId: caster.slotId,
          x: caster.x,
          y: caster.y,
          radius: radius * 1.05,
          damage: damage * cfg.tier2SecondBlastScale,
          impulse: impulse * cfg.tier2SecondBlastScale,
          ticksRemaining: cfg.tier2AftershockDelayTicks,
        });
      }
    },
  },

  MIASMA_POOL: {
    id: 'MIASMA_POOL',
    execute({ caster, potency, durationMult, tier, api }) {
      const cfg = CONFIG.effects.MIASMA_POOL;
      const radius = Math.min(cfg.maxRadius, cfg.baseRadius * (0.76 + 0.24 * potency));
      const damagePerPulse = cfg.baseDamagePerPulse * potency;
      const totalTicks = Math.round(cfg.baseDurationTicks * durationMult * (0.85 + 0.15 * potency));

      let px = caster.x;
      let py = caster.y;
      const nearest = api.findNearestEnemy(caster, 280);
      if (nearest) {
        const dx = nearest.x - caster.x;
        const dy = nearest.y - caster.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 1) {
          const castDist = Math.min(dist, caster.chassis === 'ARCANIST' ? 165 : 70);
          px = caster.x + (dx / dist) * castDist;
          py = caster.y + (dy / dist) * castDist;
        }
      }
      const clamped = clampToArena(px, py, api.arenaRadius, radius * 0.4);

      api.addHazard({
        id: api.allocateId(),
        warbandId: caster.warbandId,
        sourceSlotId: caster.slotId,
        x: clamped.x,
        y: clamped.y,
        radius,
        damagePerPulse,
        ticksRemaining: totalTicks,
        maxTicks: totalTicks,
        pulseCountdown: cfg.pulseIntervalTicks,
        isTier2: tier === 2,
      });
    },
  },

  SIPHON_TETHER: {
    id: 'SIPHON_TETHER',
    execute({ caster, potency, durationMult, tier, api }) {
      const cfg = CONFIG.effects.SIPHON_TETHER;
      const maxAcquire = Math.min(cfg.maxBreakRange, cfg.baseRange * (0.85 + 0.15 * potency));
      const maxTargets = tier === 2 ? cfg.tier2MaxTargets : 1;
      let targets = api.findNearestEnemies(caster, maxAcquire, maxTargets);
      if (targets.length === 0) {
        targets = api.findNearestEnemies(caster, cfg.maxBreakRange, maxTargets);
      }
      if (targets.length === 0) return;

      if (caster.hp <= 0) {
        // ON_DEATH resolution: immediate siphon burst across target(s) + heal nearest surviving ally
        for (const target of targets) {
          const burstDamage =
            (cfg.baseDrainPerSec * potency * cfg.onDeathBurstSeconds * durationMult) /
            (targets.length > 1 ? 1.25 : 1);
          const dealt = api.applyDamage(caster, target, burstDamage, {
            sourceWarbandId: caster.warbandId,
            sourceSlotId: caster.slotId,
          });
          const ally = api.findNearestAlly(caster, true);
          if (ally && dealt > 0) {
            const healAmt = dealt * cfg.healRatio;
            if (tier === 2 && ally.hp >= ally.maxHp) {
              api.grantShield(ally, healAmt, 180, false);
            } else {
              api.healUnit(ally, healAmt);
            }
          }
          api.emitVisual('SIPHON_BURST', caster.warbandId, caster.x, caster.y, 12, {
            tx: target.x,
            ty: target.y,
            ticks: 22,
          });
        }
        return;
      }

      const durationTicks = Math.round(cfg.baseDurationTicks * durationMult);
      const drainPerTick = (cfg.baseDrainPerSec * potency) / CONFIG.sim.tickRate;

      caster.tethers = targets.map((t) => ({
        targetId: t.id,
        ticksRemaining: durationTicks,
        drainPerTick,
        slowFactor: cfg.slowFactor,
        convertOverhealToShield: tier === 2,
      }));
      caster.tetherTargetId = caster.tethers[0]?.targetId ?? null;
      caster.tetherTicksRemaining = caster.tethers[0]?.ticksRemaining ?? 0;
      caster.tetherDrainPerTick = drainPerTick;
      caster.tetherSlowFactor = cfg.slowFactor;
    },
  },

  WARD_PULSE: {
    id: 'WARD_PULSE',
    execute({ caster, potency, durationMult, tier, api }) {
      const cfg = CONFIG.effects.WARD_PULSE;
      const radius = Math.min(cfg.maxRadius, cfg.baseRadius * (0.82 + 0.18 * potency));
      const shieldAmount = cfg.baseShieldHp * potency;
      const durationTicks = Math.round(cfg.baseDurationTicks * durationMult);

      api.emitVisual('WARD_PULSE', caster.warbandId, caster.x, caster.y, radius, {
        ticks: 24,
      });

      for (const ally of api.units) {
        if (ally.hp <= 0 || ally.warbandId !== caster.warbandId) continue;
        const dist = Math.hypot(ally.x - caster.x, ally.y - caster.y);
        if (dist <= radius + ally.radius) {
          api.grantShield(ally, shieldAmount, durationTicks, tier === 2);
        }
      }
    },
  },

  // -------------------------------------------------------------------------
  // PHASE 2 FACTION-EXCLUSIVE RUNE EFFECTS
  // -------------------------------------------------------------------------
  ACID_BILE: {
    id: 'ACID_BILE',
    execute({ caster, potency, durationMult, tier, api }) {
      const cfg = CONFIG.effects.ACID_BILE;
      const target = api.findNearestEnemy(caster, cfg.baseRange * 1.25) ?? api.findNearestEnemy(caster);
      if (!target) return;

      const dx = target.x - caster.x;
      const dy = target.y - caster.y;
      const dist = Math.hypot(dx, dy) || 1;
      const nx = dx / dist;
      const ny = dy / dist;

      const damage = cfg.baseDamage * potency;
      const armorBreakTicks = Math.round(
        (tier === 2 ? cfg.tier2ArmorBreakDurationTicks : cfg.armorBreakDurationTicks) * durationMult,
      );

      api.addProjectile({
        id: api.allocateId(),
        warbandId: caster.warbandId,
        sourceUnitId: caster.id,
        sourceSlotId: caster.slotId,
        kind: 'ACID_BILE',
        x: caster.x + nx * (caster.radius + 5),
        y: caster.y + ny * (caster.radius + 5),
        vx: nx * cfg.projectileSpeed,
        vy: ny * cfg.projectileSpeed,
        radius: cfg.projectileRadius,
        damage,
        ticksRemaining: cfg.projectileLifetimeTicks,
        ignoreTowerShield: true,
        shieldDamageMult: cfg.shieldDamageMult,
        armorBreakTicks,
        splashRadius: tier === 2 ? cfg.tier2SplashRadius : 0,
      });
    },
  },

  SOUL_SHACKLE: {
    id: 'SOUL_SHACKLE',
    execute({ caster, potency, durationMult, tier, api }) {
      const cfg = CONFIG.effects.SOUL_SHACKLE;
      const maxTargets = tier === 2 ? cfg.tier2MaxTargets : 1;
      const targets = api.findNearestEnemies(caster, cfg.baseRange * (0.85 + 0.15 * potency), maxTargets);
      if (targets.length === 0) return;

      const durationTicks = Math.round(cfg.baseDurationTicks * durationMult);
      const initialDmg = cfg.baseInitialDamage * potency;

      for (const target of targets) {
        target.soulShackleTicks = Math.max(target.soulShackleTicks, durationTicks);
        target.soulShackleCasterWarbandId = caster.warbandId;
        target.soulShackleTier2 = target.soulShackleTier2 || tier === 2;

        api.emitVisual('SOUL_SHACKLE', caster.warbandId, caster.x, caster.y, target.radius + 8, {
          tx: target.x,
          ty: target.y,
          ticks: 22,
        });

        api.applyDamage(caster, target, initialDmg, {
          sourceWarbandId: caster.warbandId,
          sourceSlotId: caster.slotId,
        });
      }
    },
  },

  ARC_TESLA: {
    id: 'ARC_TESLA',
    execute({ caster, potency, tier, api }) {
      const cfg = CONFIG.effects.ARC_TESLA;
      const first = api.findNearestEnemy(caster, cfg.baseRange);
      if (!first) return;

      const maxChains = tier === 2 ? cfg.tier2MaxChains : cfg.maxChains;
      const baseDmg = cfg.baseDamage * potency * (tier === 2 ? cfg.tier2DamageBonus : 1);

      const visited = new Set<number>();
      const chainPoints: Array<{ x: number; y: number }> = [{ x: caster.x, y: caster.y }];
      let current: UnitEntity | null = first;
      let curDmg = baseDmg;

      for (let hop = 0; hop < maxChains && current; hop++) {
        visited.add(current.id);
        chainPoints.push({ x: current.x, y: current.y });

        // Interrupt: reset target's attackCooldown to full cooldown
        const targetStats = current.isMinion ? CONFIG.minion : CONFIG.chassis[current.chassis];
        current.attackCooldown = Math.max(current.attackCooldown, targetStats.attackCooldownTicks);
        if (tier === 2) {
          current.teslaSlowTicks = Math.max(current.teslaSlowTicks, cfg.tier2SlowTicks);
        }

        const hopX = current.x;
        const hopY = current.y;
        api.applyDamage(caster, current, curDmg, {
          sourceWarbandId: caster.warbandId,
          sourceSlotId: caster.slotId,
        });
        curDmg *= cfg.chainDamageDecay;

        // Jump to nearest unvisited enemy within chainJumpRange
        let nextTarget: UnitEntity | null = null;
        let nextDist = cfg.chainJumpRange;
        for (const cand of api.units) {
          if (cand.hp <= 0 || cand.warbandId === caster.warbandId || visited.has(cand.id)) continue;
          const d = Math.hypot(cand.x - hopX, cand.y - hopY);
          if (d < nextDist || (d === nextDist && nextTarget !== null && cand.id < nextTarget.id)) {
            nextDist = d;
            nextTarget = cand;
          }
        }
        current = nextTarget;
      }

      api.emitVisual('ARC_TESLA', caster.warbandId, caster.x, caster.y, 16, {
        points: chainPoints,
        ticks: 18,
      });
    },
  },
};

export function executeRuneEffect(effectId: EffectId, ctx: EffectContext): void {
  const plugin = EFFECT_REGISTRY[effectId];
  if (plugin) {
    plugin.execute(ctx);
  }
}
