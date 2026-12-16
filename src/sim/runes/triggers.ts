import { CONFIG } from '../../config.ts';
import type { TriggerId, UnitEntity } from '../types.ts';

export type TriggerPhase = 'TICK' | 'DAMAGE_DEALT' | 'DAMAGE_TAKEN' | 'DEATH';

export interface TriggerContext {
  unit: UnitEntity;
  tick: number;
  phase: TriggerPhase;
  nearestEnemyDist: number;
  damageAmount?: number;
  prevHp?: number;
}

export interface TriggerPlugin {
  readonly id: TriggerId;
  readonly phases: readonly TriggerPhase[];
  readonly repeatable: boolean;
  shouldFire(ctx: TriggerContext): boolean;
  onFired(unit: UnitEntity): void;
  getPotency(unit: UnitEntity): number;
  getDurationMult(): number;
}

export interface TriggerEvaluation {
  fired: boolean;
  potency: number;
  durationMult: number;
  repeatable: boolean;
}

function scaledPotency(triggerId: TriggerId, unit: UnitEntity): number {
  const basePotency = CONFIG.triggers[triggerId].potency;
  const chassisScale = unit.isMinion ? 0.5 : CONFIG.chassis[unit.chassis].runePotencyScale;
  return basePotency * chassisScale;
}

export const TRIGGER_REGISTRY: Record<TriggerId, TriggerPlugin> = {
  ON_ENGAGE: {
    id: 'ON_ENGAGE',
    phases: ['TICK'],
    repeatable: CONFIG.triggers.ON_ENGAGE.repeatable,
    shouldFire(ctx) {
      if (ctx.unit.oneShotFired || ctx.unit.hp <= 0) return false;
      const baseRange = CONFIG.triggers.ON_ENGAGE.engageRange ?? 180;
      const chassisRange = ctx.unit.isMinion
        ? CONFIG.minion.attackRange
        : CONFIG.chassis[ctx.unit.chassis].attackRange;
      const effectiveRange = Math.max(baseRange, chassisRange * 0.88);
      return ctx.nearestEnemyDist <= effectiveRange;
    },
    onFired(unit) {
      unit.oneShotFired = true;
    },
    getPotency(unit) {
      return scaledPotency('ON_ENGAGE', unit);
    },
    getDurationMult() {
      return CONFIG.triggers.ON_ENGAGE.durationMult;
    },
  },

  ON_FIRST_HIT: {
    id: 'ON_FIRST_HIT',
    phases: ['DAMAGE_DEALT', 'DAMAGE_TAKEN'],
    repeatable: CONFIG.triggers.ON_FIRST_HIT.repeatable,
    shouldFire(ctx) {
      if (ctx.unit.oneShotFired) return false;
      return (ctx.damageAmount ?? 0) > 0;
    },
    onFired(unit) {
      unit.oneShotFired = true;
    },
    getPotency(unit) {
      return scaledPotency('ON_FIRST_HIT', unit);
    },
    getDurationMult() {
      return CONFIG.triggers.ON_FIRST_HIT.durationMult;
    },
  },

  ON_LOW_HP: {
    id: 'ON_LOW_HP',
    phases: ['DAMAGE_TAKEN'],
    repeatable: CONFIG.triggers.ON_LOW_HP.repeatable,
    shouldFire(ctx) {
      if (ctx.unit.oneShotFired || ctx.unit.hp <= 0) return false;
      const threshold = CONFIG.triggers.ON_LOW_HP.hpThreshold ?? 0.4;
      return ctx.unit.hp / ctx.unit.maxHp < threshold;
    },
    onFired(unit) {
      unit.oneShotFired = true;
    },
    getPotency(unit) {
      return scaledPotency('ON_LOW_HP', unit);
    },
    getDurationMult() {
      return CONFIG.triggers.ON_LOW_HP.durationMult;
    },
  },

  ON_DEATH: {
    id: 'ON_DEATH',
    phases: ['DEATH'],
    repeatable: CONFIG.triggers.ON_DEATH.repeatable,
    shouldFire(ctx) {
      if (ctx.unit.oneShotFired) return false;
      return ctx.unit.hp <= 0;
    },
    onFired(unit) {
      unit.oneShotFired = true;
    },
    getPotency(unit) {
      return scaledPotency('ON_DEATH', unit);
    },
    getDurationMult() {
      return CONFIG.triggers.ON_DEATH.durationMult;
    },
  },

  ON_EVERY_5S: {
    id: 'ON_EVERY_5S',
    phases: ['TICK'],
    repeatable: CONFIG.triggers.ON_EVERY_5S.repeatable,
    shouldFire(ctx) {
      if (ctx.unit.hp <= 0) return false;
      if (ctx.tick <= 0) return false;
      return ctx.unit.runeCooldown <= 0;
    },
    onFired(unit) {
      unit.runeCooldown = CONFIG.triggers.ON_EVERY_5S.intervalTicks ?? 300;
    },
    getPotency(unit) {
      return scaledPotency('ON_EVERY_5S', unit);
    },
    getDurationMult() {
      return CONFIG.triggers.ON_EVERY_5S.durationMult;
    },
  },
};

export function evaluateUnitTrigger(ctx: TriggerContext): TriggerEvaluation {
  const rune = ctx.unit.rune;
  if (!rune) {
    return { fired: false, potency: 0, durationMult: 1, repeatable: false };
  }
  const plugin = TRIGGER_REGISTRY[rune.trigger];
  if (!plugin || !plugin.phases.includes(ctx.phase)) {
    return { fired: false, potency: 0, durationMult: 1, repeatable: false };
  }
  if (!plugin.shouldFire(ctx)) {
    return { fired: false, potency: 0, durationMult: 1, repeatable: plugin.repeatable };
  }
  plugin.onFired(ctx.unit);
  return {
    fired: true,
    potency: plugin.getPotency(ctx.unit),
    durationMult: plugin.getDurationMult(),
    repeatable: plugin.repeatable,
  };
}
