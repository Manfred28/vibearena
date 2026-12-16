import { CONFIG } from '../../config.ts';
import type { FactionHook } from '../factions/hooks.ts';
import type { RuneSocket, RuneTier, TriggerId, UnitEntity } from '../types.ts';

export type TriggerPhase = 'TICK' | 'DAMAGE_DEALT' | 'DAMAGE_TAKEN' | 'DEATH';

export interface TriggerContext {
  unit: UnitEntity;
  socketIndex: number;
  rune: RuneSocket;
  factionHook: FactionHook;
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
  onFired(ctx: TriggerContext): void;
  getPotency(ctx: TriggerContext): number;
  getDurationMult(): number;
}

export interface TriggerEvaluation {
  fired: boolean;
  potency: number;
  durationMult: number;
  repeatable: boolean;
  tier: RuneTier;
}

function scaledPotency(triggerId: TriggerId, unit: UnitEntity, factionHook: FactionHook): number {
  let basePotency: number = CONFIG.triggers[triggerId].potency;
  if (factionHook.modifyTriggerPotency) {
    basePotency = factionHook.modifyTriggerPotency(unit, triggerId, basePotency);
  }
  const chassisScale = unit.isMinion ? 0.5 : CONFIG.chassis[unit.chassis].runePotencyScale;
  return basePotency * chassisScale;
}

function syncPrimaryMirrors(unit: UnitEntity): void {
  unit.oneShotFired = unit.runeOneShotFired[0] ?? false;
  unit.runeCooldown = unit.runeCooldowns[0] ?? 0;
}

export const TRIGGER_REGISTRY: Record<TriggerId, TriggerPlugin> = {
  ON_ENGAGE: {
    id: 'ON_ENGAGE',
    phases: ['TICK'],
    repeatable: CONFIG.triggers.ON_ENGAGE.repeatable,
    shouldFire(ctx) {
      if (ctx.unit.runeOneShotFired[ctx.socketIndex] || ctx.unit.hp <= 0) return false;
      const baseRange = CONFIG.triggers.ON_ENGAGE.engageRange ?? 185;
      const chassisRange = ctx.unit.isMinion
        ? CONFIG.minion.attackRange
        : CONFIG.chassis[ctx.unit.chassis].attackRange;
      const effectiveRange = Math.max(baseRange, chassisRange * 0.88);
      return ctx.nearestEnemyDist <= effectiveRange;
    },
    onFired(ctx) {
      ctx.unit.runeOneShotFired[ctx.socketIndex] = true;
      syncPrimaryMirrors(ctx.unit);
    },
    getPotency(ctx) {
      return scaledPotency('ON_ENGAGE', ctx.unit, ctx.factionHook);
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
      if (ctx.unit.runeOneShotFired[ctx.socketIndex]) return false;
      return (ctx.damageAmount ?? 0) > 0;
    },
    onFired(ctx) {
      ctx.unit.runeOneShotFired[ctx.socketIndex] = true;
      syncPrimaryMirrors(ctx.unit);
    },
    getPotency(ctx) {
      return scaledPotency('ON_FIRST_HIT', ctx.unit, ctx.factionHook);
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
      if (ctx.unit.runeOneShotFired[ctx.socketIndex] || ctx.unit.hp <= 0) return false;
      const threshold = CONFIG.triggers.ON_LOW_HP.hpThreshold ?? 0.4;
      return ctx.unit.hp / ctx.unit.maxHp < threshold;
    },
    onFired(ctx) {
      ctx.unit.runeOneShotFired[ctx.socketIndex] = true;
      syncPrimaryMirrors(ctx.unit);
    },
    getPotency(ctx) {
      return scaledPotency('ON_LOW_HP', ctx.unit, ctx.factionHook);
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
      if (ctx.unit.runeOneShotFired[ctx.socketIndex]) return false;
      return ctx.unit.hp <= 0;
    },
    onFired(ctx) {
      ctx.unit.runeOneShotFired[ctx.socketIndex] = true;
      syncPrimaryMirrors(ctx.unit);
    },
    getPotency(ctx) {
      return scaledPotency('ON_DEATH', ctx.unit, ctx.factionHook);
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
      return (ctx.unit.runeCooldowns[ctx.socketIndex] ?? 0) <= 0;
    },
    onFired(ctx) {
      let interval = CONFIG.triggers.ON_EVERY_5S.intervalTicks ?? 300;
      if (ctx.factionHook.modifyTriggerInterval) {
        interval = ctx.factionHook.modifyTriggerInterval(ctx.unit, 'ON_EVERY_5S', interval);
      }
      ctx.unit.runeCooldowns[ctx.socketIndex] = interval;
      syncPrimaryMirrors(ctx.unit);
    },
    getPotency(ctx) {
      return scaledPotency('ON_EVERY_5S', ctx.unit, ctx.factionHook);
    },
    getDurationMult() {
      return CONFIG.triggers.ON_EVERY_5S.durationMult;
    },
  },
};

export function evaluateUnitTrigger(ctx: TriggerContext): TriggerEvaluation {
  const plugin = TRIGGER_REGISTRY[ctx.rune.trigger];
  const tier: RuneTier = ctx.rune.tier === 2 ? 2 : 1;
  if (!plugin || !plugin.phases.includes(ctx.phase)) {
    return { fired: false, potency: 0, durationMult: 1, repeatable: false, tier };
  }
  if (!plugin.shouldFire(ctx)) {
    return { fired: false, potency: 0, durationMult: 1, repeatable: plugin.repeatable, tier };
  }
  plugin.onFired(ctx);
  return {
    fired: true,
    potency: plugin.getPotency(ctx),
    durationMult: plugin.getDurationMult(),
    repeatable: plugin.repeatable,
    tier,
  };
}
