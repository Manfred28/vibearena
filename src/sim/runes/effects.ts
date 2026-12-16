import { CONFIG } from '../../config.ts';
import type { SeededRng } from '../prng.ts';
import type { EffectId, HazardZone, UnitEntity, VisualEventKind } from '../types.ts';

export interface EffectApi {
  readonly tick: number;
  readonly arenaRadius: number;
  readonly rng: SeededRng;
  readonly units: readonly UnitEntity[];
  allocateId(): number;
  canSpawnUnit(): boolean;
  addUnit(unit: UnitEntity): void;
  addHazard(hazard: HazardZone): void;
  applyDamage(attacker: UnitEntity | null, target: UnitEntity, amount: number, isProjectile?: boolean): number;
  healUnit(target: UnitEntity, amount: number): void;
  emitVisual(
    kind: VisualEventKind,
    warbandId: string,
    x: number,
    y: number,
    radius: number,
    opts?: { tx?: number; ty?: number; angle?: number; ticks?: number },
  ): void;
  findNearestEnemy(caster: UnitEntity, maxRange?: number): UnitEntity | null;
  findNearestAlly(caster: UnitEntity, excludeSelf: boolean): UnitEntity | null;
}

export interface EffectContext {
  caster: UnitEntity;
  potency: number;
  durationMult: number;
  repeatable: boolean;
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

export const EFFECT_REGISTRY: Record<EffectId, EffectPlugin> = {
  SPAWN_MINIONS: {
    id: 'SPAWN_MINIONS',
    execute({ caster, potency, repeatable, api }) {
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

        const minion: UnitEntity = {
          id: api.allocateId(),
          warbandId: caster.warbandId,
          slotId: caster.slotId,
          row: 'FRONT',
          chassis: 'SKIRMISHER',
          rune: null,
          directive: caster.directive,
          isMinion: true,
          generation: caster.generation + 1,
          parentId: caster.id,
          x: pos.x,
          y: pos.y,
          vx: Math.cos(a) * 45,
          vy: Math.sin(a) * 45,
          angle: caster.angle,
          radius: CONFIG.minion.radius,
          mass: CONFIG.minion.mass,
          hp: minionMaxHp,
          maxHp: minionMaxHp,
          shieldHp: 0,
          shieldTicksRemaining: 0,
          attackCooldown: Math.floor(CONFIG.minion.attackCooldownTicks * 0.5),
          runeCooldown: 0,
          oneShotFired: true,
          tetherTargetId: null,
          tetherTicksRemaining: 0,
          tetherDrainPerTick: 0,
          tetherSlowFactor: 1,
          swiftStepTicks: 0,
          lastTargetId: null,
          lungeTicks: 0,
          shieldBlockFlashTicks: 0,
          hitFlashTicks: 0,
        };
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
    execute({ caster, potency, api }) {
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
          api.applyDamage(caster, target, damage * falloff, false);
        }
      }
    },
  },

  MIASMA_POOL: {
    id: 'MIASMA_POOL',
    execute({ caster, potency, durationMult, api }) {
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
        x: clamped.x,
        y: clamped.y,
        radius,
        damagePerPulse,
        ticksRemaining: totalTicks,
        maxTicks: totalTicks,
        pulseCountdown: cfg.pulseIntervalTicks,
      });
    },
  },

  SIPHON_TETHER: {
    id: 'SIPHON_TETHER',
    execute({ caster, potency, durationMult, api }) {
      const cfg = CONFIG.effects.SIPHON_TETHER;
      const maxAcquire = Math.min(cfg.maxBreakRange, cfg.baseRange * (0.85 + 0.15 * potency));
      const target = api.findNearestEnemy(caster, maxAcquire) ?? api.findNearestEnemy(caster, cfg.maxBreakRange);
      if (!target) return;

      if (caster.hp <= 0) {
        // ON_DEATH resolution: immediate siphon burst to target + heal nearest surviving ally
        const burstDamage = cfg.baseDrainPerSec * potency * cfg.onDeathBurstSeconds * durationMult;
        const dealt = api.applyDamage(caster, target, burstDamage, false);
        const ally = api.findNearestAlly(caster, true);
        if (ally && dealt > 0) {
          api.healUnit(ally, dealt * cfg.healRatio);
        }
        api.emitVisual('SIPHON_BURST', caster.warbandId, caster.x, caster.y, 12, {
          tx: target.x,
          ty: target.y,
          ticks: 22,
        });
        return;
      }

      caster.tetherTargetId = target.id;
      caster.tetherTicksRemaining = Math.round(cfg.baseDurationTicks * durationMult);
      caster.tetherDrainPerTick = (cfg.baseDrainPerSec * potency) / CONFIG.sim.tickRate;
      caster.tetherSlowFactor = cfg.slowFactor;
    },
  },

  WARD_PULSE: {
    id: 'WARD_PULSE',
    execute({ caster, potency, durationMult, api }) {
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
          const cap = shieldAmount * 1.45;
          ally.shieldHp = Math.min(cap, Math.max(ally.shieldHp, shieldAmount) + shieldAmount * 0.25);
          ally.shieldTicksRemaining = Math.max(ally.shieldTicksRemaining, durationTicks);
        }
      }
    },
  },
};

export function executeRuneEffect(effectId: EffectId, ctx: EffectContext): void {
  const plugin = EFFECT_REGISTRY[effectId];
  if (plugin) {
    plugin.execute(ctx);
  }
}
