import { CONFIG } from '../config.ts';
import { getFactionHook, type FactionHook } from './factions/hooks.ts';
import { createRng, type SeededRng } from './prng.ts';
import {
  createMinionEntity,
  executeRuneEffect,
  type DamageOptions,
  type EffectApi,
} from './runes/effects.ts';
import { evaluateUnitTrigger, type TriggerPhase } from './runes/triggers.ts';
import { CombatTelemetry } from './telemetry.ts';
import type {
  CombatCue,
  CombatCueKind,
  DelayedEffect,
  FactionId,
  FormationCol,
  FormationRow,
  HazardZone,
  ProjectileEntity,
  RoundAutopsy,
  RuneSocket,
  SimSnapshot,
  UnitEntity,
  VisualEvent,
  VisualEventKind,
  WarbandBlueprint,
  WarbandMeta,
} from './types.ts';

const ROW_ORDER: Record<FormationRow, number> = { FRONT: 0, MID: 1, BACK: 2 };
const COL_ORDER: Record<FormationCol, number> = { LEFT: 0, CENTER: 1, RIGHT: 2 };

function normalizeAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function turnToward(current: number, target: number, maxDelta: number): number {
  const diff = normalizeAngle(target - current);
  if (Math.abs(diff) <= maxDelta) return target;
  return normalizeAngle(current + Math.sign(diff) * maxDelta);
}

export class WarbandSimulation {
  private readonly seed: number;
  private readonly rng: SeededRng;
  private readonly warbands: WarbandMeta[];
  private readonly factionHooksByWarband = new Map<string, FactionHook>();
  private readonly telemetry: CombatTelemetry;

  private tick = 0;
  private nextEntityId = 1;
  private nextCueId = 1;
  private safeZoneRadius: number = CONFIG.arena.radius;
  private units: UnitEntity[] = [];
  private projectiles: ProjectileEntity[] = [];
  private hazards: HazardZone[] = [];
  private delayedEffects: DelayedEffect[] = [];
  private visualEvents: VisualEvent[] = [];
  private combatCues: CombatCue[] = [];
  private winnerWarbandId: string | null = null;
  private finished = false;
  private peakUnitCount = 0;

  private tetheredSlowMap = new Map<number, number>();
  private damageDealtByWarband: Record<string, number> = {};

  constructor(blueprints: readonly WarbandBlueprint[], seed: number) {
    this.seed = (seed >>> 0) || 1;
    this.rng = createRng(this.seed);
    this.warbands = blueprints.map((bp) => {
      const faction: FactionId = bp.faction ?? 'NEUTRAL';
      const hook = getFactionHook(faction);
      this.factionHooksByWarband.set(bp.id, hook);
      this.damageDealtByWarband[bp.id] = 0;
      return {
        id: bp.id,
        name: bp.name,
        color: bp.color,
        faction,
      };
    });

    this.deployWarbands(blueprints);
    this.telemetry = new CombatTelemetry(blueprints, this.units);
    this.peakUnitCount = this.units.length;
    this.updateOutcome();
  }

  private allocateId(): number {
    const id = this.nextEntityId;
    this.nextEntityId += 1;
    return id;
  }

  private getHookForWarband(warbandId: string): FactionHook {
    return this.factionHooksByWarband.get(warbandId) ?? getFactionHook('NEUTRAL');
  }

  private deployWarbands(blueprints: readonly WarbandBlueprint[]): void {
    const count = blueprints.length;
    if (count === 0) return;

    const baseR = CONFIG.arena.deploymentBaseRadius;

    for (let wIdx = 0; wIdx < count; wIdx++) {
      const bp = blueprints[wIdx];
      const faction: FactionId = bp.faction ?? 'NEUTRAL';
      const hook = this.getHookForWarband(bp.id);

      const wedgeAngle = (2 * Math.PI * wIdx) / count - Math.PI / 2;
      const radX = Math.cos(wedgeAngle);
      const radY = Math.sin(wedgeAngle);
      const tanX = -radY;
      const tanY = radX;
      const facingCenter = normalizeAngle(wedgeAngle + Math.PI);

      const sortedSlots = [...bp.slots].sort((a, b) => {
        const rDiff = ROW_ORDER[a.row] - ROW_ORDER[b.row];
        if (rDiff !== 0) return rDiff;
        const cDiff = COL_ORDER[a.col] - COL_ORDER[b.col];
        if (cDiff !== 0) return cDiff;
        return a.slotId.localeCompare(b.slotId);
      });

      const spawnedForWarband: UnitEntity[] = [];

      for (const slot of sortedSlots) {
        const chassisCfg = CONFIG.chassis[slot.chassis];
        const rowOffset = CONFIG.arena.deploymentRowOffsets[slot.row];
        const colOffset = CONFIG.arena.deploymentColOffsets[slot.col];
        const radialDist = baseR + rowOffset;

        const baseX = radX * radialDist + tanX * colOffset;
        const baseY = radY * radialDist + tanY * colOffset;

        const bolster = slot.bolsterLevel ?? 0;
        const spawnCount =
          slot.chassis === 'SKIRMISHER' ? chassisCfg.spawnCount + bolster : chassisCfg.spawnCount;

        // Normalize 0, 1, or 2 (Splice) runes
        const runes: RuneSocket[] = [];
        if (slot.rune) {
          runes.push({
            trigger: slot.rune.trigger,
            effect: slot.rune.effect,
            tier: slot.rune.tier === 2 ? 2 : 1,
          });
        }
        if (slot.secondaryRune) {
          runes.push({
            trigger: slot.secondaryRune.trigger,
            effect: slot.secondaryRune.effect,
            tier: slot.secondaryRune.tier === 2 ? 2 : 1,
          });
        }

        const baseInterval = CONFIG.triggers.ON_EVERY_5S.intervalTicks ?? 300;

        for (let s = 0; s < spawnCount; s++) {
          if (this.units.length >= CONFIG.sim.maxUnits) break;
          let sx = baseX;
          let sy = baseY;
          if (spawnCount > 1) {
            const spreadIdx = s - (spawnCount - 1) * 0.5;
            const lat = spreadIdx * CONFIG.arena.skirmisherPairLateralOffset * 2;
            const dep = (s % 2 === 0 ? -1 : 1) * CONFIG.arena.skirmisherPairDepthOffset;
            sx += tanX * lat + radX * dep;
            sy += tanY * lat + radY * dep;
          }

          let maxHp = chassisCfg.hp;
          let mass = chassisCfg.mass;
          let radius = chassisCfg.radius;

          // Bolster Slot (+30% HP & mass for Vanguard / Arcanist per bolster)
          if (bolster > 0 && slot.chassis !== 'SKIRMISHER') {
            const mult = 1 + CONFIG.match.bolsterHpMassBonus * bolster;
            maxHp = Math.round(maxHp * mult);
            mass = Number((mass * mult).toFixed(3));
            radius = Number((radius * (1 + 0.06 * bolster)).toFixed(2));
          }

          // Barrow Court Risen Copy spawns at 75% HP
          const isRisen = Boolean(slot.isRisen);
          if (isRisen) {
            maxHp = Math.max(20, Math.round(maxHp * CONFIG.factions.BARROW_COURT.risenHpRatio));
          }

          const maxDeploy = CONFIG.arena.radius - radius - 20;
          const d = Math.hypot(sx, sy);
          if (d > maxDeploy && d > 0) {
            sx = (sx / d) * maxDeploy;
            sy = (sy / d) * maxDeploy;
          }

          const runeCooldowns = runes.map((r) => {
            if (r.trigger === 'ON_EVERY_5S' && hook.modifyTriggerInterval) {
              return hook.modifyTriggerInterval(
                { faction, chassis: slot.chassis } as UnitEntity,
                'ON_EVERY_5S',
                baseInterval,
              );
            }
            return baseInterval;
          });

          const unit: UnitEntity = {
            id: this.allocateId(),
            warbandId: bp.id,
            faction,
            slotId: slot.slotId,
            row: slot.row,
            chassis: slot.chassis,
            rune: runes[0] ? { ...runes[0] } : null,
            runes: runes.map((r) => ({ ...r })),
            directive: slot.directive,
            isMinion: false,
            isRisen,
            generation: 0,
            parentId: null,
            x: sx,
            y: sy,
            vx: 0,
            vy: 0,
            angle: facingCenter,
            radius,
            mass,
            hp: maxHp,
            maxHp,
            shieldHp: 0,
            shieldTicksRemaining: 0,
            shieldAegisTier2: false,
            attackCooldown: this.rng.int(4, Math.max(5, Math.floor(chassisCfg.attackCooldownTicks * 0.35))),
            runeCooldown: runeCooldowns[0] ?? baseInterval,
            runeCooldowns,
            oneShotFired: false,
            runeOneShotFired: runes.map(() => false),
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
            volatileExplosionPotency: 0,
            lastTargetId: null,
            lungeTicks: 0,
            recoilTicks: 0,
            recoilAngle: facingCenter,
            shieldBlockFlashTicks: 0,
            hitFlashTicks: 0,
          };

          this.units.push(unit);
          spawnedForWarband.push(unit);
        }
      }

      // Invoke FactionHook onBattleStart (e.g. Flesh-Weavers +25% HP & mass)
      hook.onBattleStart?.(bp, spawnedForWarband);
    }
  }

  private isInsideEnemyTier2Miasma(unit: UnitEntity): boolean {
    for (const h of this.hazards) {
      if (!h.isTier2 || h.warbandId === unit.warbandId) continue;
      if (Math.hypot(unit.x - h.x, unit.y - h.y) <= h.radius + unit.radius * 0.5) {
        return true;
      }
    }
    return false;
  }

  private grantShield(
    target: UnitEntity,
    rawAmount: number,
    durationTicks: number,
    aegisTier2 = false,
  ): void {
    if (target.hp <= 0 || rawAmount <= 0) return;
    let amount = rawAmount;
    if (this.isInsideEnemyTier2Miasma(target)) {
      amount *= 1 - CONFIG.effects.MIASMA_POOL.tier2ShieldReduction;
    }
    const maxCap = Math.min(target.maxHp * CONFIG.sim.maxShieldHpRatio, amount * 1.45);
    target.shieldHp = Math.min(maxCap, Math.max(target.shieldHp, amount) + amount * 0.25);
    target.shieldTicksRemaining = Math.max(target.shieldTicksRemaining, durationTicks);
    if (aegisTier2) {
      target.shieldAegisTier2 = true;
    }
  }

  private createEffectApi(): EffectApi {
    return {
      tick: this.tick,
      arenaRadius: CONFIG.arena.radius,
      rng: this.rng,
      units: this.units,
      allocateId: () => this.allocateId(),
      canSpawnUnit: () => this.units.length < CONFIG.sim.maxUnits,
      addUnit: (unit) => {
        if (this.units.length < CONFIG.sim.maxUnits) {
          this.units.push(unit);
          if (this.units.length > this.peakUnitCount) {
            this.peakUnitCount = this.units.length;
          }
        }
      },
      addProjectile: (projectile) => {
        this.projectiles.push(projectile);
        this.emitCombatCue('PROJECTILE_LAUNCH', projectile.warbandId, projectile.x, projectile.y, {
          vx: projectile.vx,
          vy: projectile.vy,
          angle: Math.atan2(projectile.vy, projectile.vx),
          projectileKind: projectile.kind,
        });
      },
      addHazard: (hazard) => {
        this.hazards.push(hazard);
      },
      addDelayedEffect: (effect) => {
        this.delayedEffects.push(effect);
      },
      applyDamage: (attacker, target, amount, opts) =>
        this.applyDamage(attacker, target, amount, opts),
      grantShield: (target, amount, durationTicks, aegisTier2 = false) =>
        this.grantShield(target, amount, durationTicks, aegisTier2),
      healUnit: (target, amount) => {
        if (target.hp > 0 && amount > 0) {
          target.hp = Math.min(target.maxHp, target.hp + amount);
        }
      },
      emitVisual: (kind, warbandId, x, y, radius, opts) => {
        this.emitVisual(kind, warbandId, x, y, radius, opts);
      },
      findNearestEnemy: (caster, maxRange) => this.findNearestEnemy(caster, maxRange),
      findNearestEnemies: (caster, maxRange, limit) => this.findNearestEnemies(caster, maxRange, limit),
      findNearestAlly: (caster, excludeSelf) => this.findNearestAlly(caster, excludeSelf),
    };
  }

  private emitVisual(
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
  ): void {
    const maxTicks = opts?.ticks ?? CONFIG.sim.visualEventLifetimeTicks;
    this.visualEvents.push({
      id: this.allocateId(),
      kind,
      warbandId,
      x,
      y,
      tx: opts?.tx,
      ty: opts?.ty,
      points: opts?.points,
      radius,
      angle: opts?.angle,
      ticksRemaining: maxTicks,
      maxTicks,
    });

    if (kind === 'ARC_TESLA' && opts?.points && opts.points.length >= 2) {
      const targetPt = opts.points[1];
      this.emitCombatCue('TESLA_STUN', warbandId, targetPt.x, targetPt.y, {
        radius: 16,
      });
    } else if (kind === 'SOUL_SHACKLE' && opts?.tx !== undefined && opts?.ty !== undefined) {
      this.emitCombatCue('SOUL_SHACKLE', warbandId, opts.tx, opts.ty, {
        radius,
      });
    }
  }

  private emitCombatCue(
    kind: CombatCueKind,
    warbandId: string,
    x: number,
    y: number,
    extra?: Omit<CombatCue, 'id' | 'tick' | 'kind' | 'warbandId' | 'x' | 'y'>,
  ): void {
    this.combatCues.push({
      id: this.nextCueId++,
      tick: this.tick,
      kind,
      warbandId,
      x,
      y,
      ...extra,
    });
  }

  private runTriggerPhase(
    unit: UnitEntity,
    phase: TriggerPhase,
    nearestEnemyDist: number,
    damageAmount?: number,
    prevHp?: number,
  ): void {
    if (unit.runes.length === 0) return;
    const hook = this.getHookForWarband(unit.warbandId);

    for (let socketIdx = 0; socketIdx < unit.runes.length; socketIdx++) {
      const rune = unit.runes[socketIdx];
      const result = evaluateUnitTrigger({
        unit,
        socketIndex: socketIdx,
        rune,
        factionHook: hook,
        tick: this.tick,
        phase,
        nearestEnemyDist,
        damageAmount,
        prevHp,
      });
      if (result.fired) {
        this.telemetry.recordRuneActivation(unit);
        hook.onRuneTriggered?.(unit, rune);
        this.emitCombatCue('RUNE_FIRE', unit.warbandId, unit.x, unit.y, {
          effect: rune.effect,
          tier: result.tier,
          radius: unit.radius,
        });
        executeRuneEffect(rune.effect, {
          caster: unit,
          potency: result.potency,
          durationMult: result.durationMult,
          repeatable: result.repeatable,
          tier: result.tier,
          api: this.createEffectApi(),
        });
      }
    }
  }

  private applyDamage(
    attacker: UnitEntity | null,
    target: UnitEntity,
    rawAmount: number,
    opts: DamageOptions = {},
  ): number {
    if (target.hp <= 0 || rawAmount <= 0) return 0;

    let amount = rawAmount;
    let mitigated = 0;

    // Flesh-Weavers ACID_BILE armor-break amplification (+20% damage taken)
    if (target.armorBreakTicks > 0) {
      amount *= 1 + CONFIG.effects.ACID_BILE.armorBreakBonus;
    }

    // Built-in VANGUARD Tower Shield trait (unless ignored by ACID_BILE)
    if (
      opts.isProjectile &&
      !opts.ignoreTowerShield &&
      !target.isMinion &&
      target.chassis === 'VANGUARD'
    ) {
      const cfg = CONFIG.chassis.VANGUARD;
      const incomingX = opts.projectileOriginX ?? attacker?.x ?? target.x;
      const incomingY = opts.projectileOriginY ?? attacker?.y ?? target.y;
      const angleToThreat = Math.atan2(incomingY - target.y, incomingX - target.x);
      const relAngle = Math.abs(normalizeAngle(angleToThreat - target.angle));
      if (relAngle <= cfg.frontShieldArcRad * 0.5) {
        const reduced = amount * cfg.frontProjectileReduction;
        mitigated += reduced;
        amount -= reduced;
        target.shieldBlockFlashTicks = CONFIG.sim.shieldFlashTicks;
        this.emitVisual('SHIELD_BLOCK', target.warbandId, target.x, target.y, target.radius + 5, {
          angle: target.angle,
          ticks: 12,
        });
        this.emitCombatCue('SHIELD_BLOCK', target.warbandId, target.x, target.y, {
          angle: target.angle,
          radius: target.radius,
        });
      }
    }

    if (amount <= 0) return 0;

    let remaining = amount;
    const hadAegisShield = target.shieldHp > 0 && target.shieldAegisTier2;

    if (target.shieldHp > 0) {
      const shieldMult = opts.shieldDamageMult ?? 1.0;
      const effectiveShieldDamage = remaining * shieldMult;
      if (target.shieldHp >= effectiveShieldDamage) {
        target.shieldHp -= effectiveShieldDamage;
        mitigated += remaining;
        remaining = 0;
      } else {
        const absorbedRaw = target.shieldHp / shieldMult;
        mitigated += absorbedRaw;
        remaining -= absorbedRaw;
        target.shieldHp = 0;
        target.shieldAegisTier2 = false;
      }
    }

    const prevHp = target.hp;
    if (remaining > 0) {
      target.hp = Math.max(0, target.hp - remaining);
      target.hitFlashTicks = CONFIG.sim.hitFlashTicks;
    }

    const attackerWbId = opts.sourceWarbandId ?? attacker?.warbandId ?? null;
    const attackerSlotId = opts.sourceSlotId ?? attacker?.slotId ?? null;

    this.telemetry.recordDamage(attackerWbId, attackerSlotId, target, amount, mitigated);

    if (attackerWbId && attackerWbId !== target.warbandId) {
      this.damageDealtByWarband[attackerWbId] =
        (this.damageDealtByWarband[attackerWbId] ?? 0) + amount;
    }

    // WARD_PULSE II (Aegis Surge): reflect 25% of incoming melee damage while shield holds
    if (
      hadAegisShield &&
      opts.isMelee &&
      !opts.isReflected &&
      attacker &&
      attacker.hp > 0 &&
      attacker.warbandId !== target.warbandId
    ) {
      const reflectAmt = rawAmount * CONFIG.effects.WARD_PULSE.tier2MeleeReflectRatio;
      this.applyDamage(target, attacker, reflectAmt, {
        isReflected: true,
        sourceWarbandId: target.warbandId,
        sourceSlotId: target.slotId,
      });
    }

    const dist = attacker ? Math.hypot(attacker.x - target.x, attacker.y - target.y) : Infinity;

    if (attacker && attacker.hp > 0 && !opts.isReflected) {
      this.runTriggerPhase(attacker, 'DAMAGE_DEALT', dist, amount, attacker.hp);
    }

    this.runTriggerPhase(target, 'DAMAGE_TAKEN', dist, amount, prevHp);

    if (prevHp > 0 && target.hp <= 0) {
      this.handleUnitDeath(target, attacker, attackerWbId, attackerSlotId, dist, amount, prevHp);
    }

    return amount;
  }

  private handleUnitDeath(
    victim: UnitEntity,
    killer: UnitEntity | null,
    killerWarbandId: string | null,
    killerSlotId: string | null,
    dist: number,
    amount: number,
    prevHp: number,
  ): void {
    this.telemetry.recordUnitDeath(victim, killerWarbandId, killerSlotId, this.tick);
    this.emitCombatCue('UNIT_DEATH', victim.warbandId, victim.x, victim.y, {
      vx: victim.vx,
      vy: victim.vy,
      radius: victim.radius,
      isMinion: victim.isMinion,
    });
    this.runTriggerPhase(victim, 'DEATH', dist, amount, prevHp);

    const victimHook = this.getHookForWarband(victim.warbandId);
    victimHook.onUnitDeath?.(victim, killer);

    // SPAWN_MINIONS II (Volatile Brood): swarmlings explode on death for 0.5x Shockwave
    if (victim.isMinion && victim.volatileExplosionPotency > 0) {
      executeRuneEffect('SHOCKWAVE', {
        caster: victim,
        potency: victim.volatileExplosionPotency,
        durationMult: 1,
        repeatable: false,
        tier: 1,
        api: this.createEffectApi(),
      });
    }

    // Barrow Court SOUL_SHACKLE: dying while shackled raises a friendly skeleton swarmling (gen 1)
    if (
      victim.soulShackleTicks > 0 &&
      victim.soulShackleCasterWarbandId &&
      victim.soulShackleCasterWarbandId !== victim.warbandId &&
      this.units.length < CONFIG.sim.maxUnits
    ) {
      const api = this.createEffectApi();
      const casterWb = this.warbands.find((w) => w.id === victim.soulShackleCasterWarbandId);
      const hpScale = victim.soulShackleTier2
        ? CONFIG.effects.SOUL_SHACKLE.tier2SkeletonHpScale
        : CONFIG.effects.SOUL_SHACKLE.skeletonHpScale;
      const skeleton = createMinionEntity(
        api,
        victim.soulShackleCasterWarbandId,
        casterWb?.faction ?? 'BARROW_COURT',
        'SOUL_SHACKLE',
        null,
        1,
        'NEAREST',
        victim.x,
        victim.y,
        victim.angle,
        Math.round(CONFIG.minion.hp * hpScale),
        0,
      );
      api.addUnit(skeleton);
      this.emitVisual('SPAWN_MINIONS', skeleton.warbandId, victim.x, victim.y, 26, { ticks: 18 });
    }
  }

  private findNearestEnemy(caster: UnitEntity, maxRange = Infinity): UnitEntity | null {
    let best: UnitEntity | null = null;
    let bestDist = maxRange;
    for (const u of this.units) {
      if (u.hp <= 0 || u.warbandId === caster.warbandId) continue;
      const d = Math.hypot(u.x - caster.x, u.y - caster.y);
      if (d < bestDist || (d === bestDist && best !== null && u.id < best.id)) {
        bestDist = d;
        best = u;
      }
    }
    return best;
  }

  private findNearestEnemies(caster: UnitEntity, maxRange: number, limit: number): UnitEntity[] {
    const candidates: Array<{ u: UnitEntity; d: number }> = [];
    for (const u of this.units) {
      if (u.hp <= 0 || u.warbandId === caster.warbandId) continue;
      const d = Math.hypot(u.x - caster.x, u.y - caster.y);
      if (d <= maxRange) {
        candidates.push({ u, d });
      }
    }
    candidates.sort((a, b) => (a.d !== b.d ? a.d - b.d : a.u.id - b.u.id));
    return candidates.slice(0, limit).map((c) => c.u);
  }

  private findNearestAlly(caster: UnitEntity, excludeSelf: boolean): UnitEntity | null {
    let best: UnitEntity | null = null;
    let bestDist = Infinity;
    for (const u of this.units) {
      if (u.hp <= 0 || u.warbandId !== caster.warbandId) continue;
      if (excludeSelf && u.id === caster.id) continue;
      const d = Math.hypot(u.x - caster.x, u.y - caster.y);
      if (d < bestDist || (d === bestDist && best !== null && u.id < best.id)) {
        bestDist = d;
        best = u;
      }
    }
    return best;
  }

  private selectTarget(unit: UnitEntity): { target: UnitEntity | null; nearestEnemyDist: number } {
    let nearestAny: UnitEntity | null = null;
    let nearestAnyDist = Infinity;
    const enemies: UnitEntity[] = [];

    for (const other of this.units) {
      if (other.hp <= 0 || other.warbandId === unit.warbandId) continue;
      enemies.push(other);
      const d = Math.hypot(other.x - unit.x, other.y - unit.y);
      if (d < nearestAnyDist || (d === nearestAnyDist && nearestAny !== null && other.id < nearestAny.id)) {
        nearestAnyDist = d;
        nearestAny = other;
      }
    }

    if (enemies.length === 0) {
      return { target: null, nearestEnemyDist: Infinity };
    }

    if (unit.directive === 'NEAREST') {
      return { target: nearestAny, nearestEnemyDist: nearestAnyDist };
    }

    if (unit.directive === 'HIGHEST_MASS') {
      let best = enemies[0];
      let bestDist = Math.hypot(best.x - unit.x, best.y - unit.y);
      for (let i = 1; i < enemies.length; i++) {
        const cand = enemies[i];
        const dist = Math.hypot(cand.x - unit.x, cand.y - unit.y);
        if (
          cand.mass > best.mass ||
          (cand.mass === best.mass && (dist < bestDist || (dist === bestDist && cand.id < best.id)))
        ) {
          best = cand;
          bestDist = dist;
        }
      }
      return { target: best, nearestEnemyDist: nearestAnyDist };
    }

    if (unit.directive === 'LOWEST_HP') {
      let best = enemies[0];
      let bestDist = Math.hypot(best.x - unit.x, best.y - unit.y);
      for (let i = 1; i < enemies.length; i++) {
        const cand = enemies[i];
        const dist = Math.hypot(cand.x - unit.x, cand.y - unit.y);
        if (
          cand.hp < best.hp ||
          (cand.hp === best.hp && (dist < bestDist || (dist === bestDist && cand.id < best.id)))
        ) {
          best = cand;
          bestDist = dist;
        }
      }
      return { target: best, nearestEnemyDist: nearestAnyDist };
    }

    // BACKLINE
    const backlineCandidates = enemies.filter(
      (e) => !e.isMinion && (e.row === 'BACK' || e.chassis === 'ARCANIST'),
    );
    const pool =
      backlineCandidates.length > 0
        ? backlineCandidates
        : enemies.filter((e) => !e.isMinion && e.row === 'MID');

    if (pool.length === 0) {
      return { target: nearestAny, nearestEnemyDist: nearestAnyDist };
    }

    let best = pool[0];
    let bestDist = Math.hypot(best.x - unit.x, best.y - unit.y);
    for (let i = 1; i < pool.length; i++) {
      const cand = pool[i];
      const dist = Math.hypot(cand.x - unit.x, cand.y - unit.y);
      if (dist < bestDist || (dist === bestDist && cand.id < best.id)) {
        best = cand;
        bestDist = dist;
      }
    }
    return { target: best, nearestEnemyDist: nearestAnyDist };
  }

  public isFinished(): boolean {
    return this.finished;
  }

  public getTick(): number {
    return this.tick;
  }

  public step(): void {
    if (this.finished) return;

    this.tick += 1;
    const dt = CONFIG.sim.dt;

    // 1. Sudden Death safe zone shrink
    if (this.tick >= CONFIG.suddenDeath.startTick) {
      const elapsed = this.tick - CONFIG.suddenDeath.startTick;
      const frac = Math.min(1, elapsed / CONFIG.suddenDeath.shrinkDurationTicks);
      this.safeZoneRadius =
        CONFIG.arena.radius - frac * (CONFIG.arena.radius - CONFIG.suddenDeath.minSafeRadius);
    }

    // 2. Tick visual events & prune aged combat cues (keep recent 16 ticks for multi-step frames)
    for (let i = this.visualEvents.length - 1; i >= 0; i--) {
      this.visualEvents[i].ticksRemaining -= 1;
      if (this.visualEvents[i].ticksRemaining <= 0) {
        this.visualEvents.splice(i, 1);
      }
    }
    if (this.combatCues.length > 0) {
      const minTick = this.tick - 16;
      let keepIdx = 0;
      while (keepIdx < this.combatCues.length && this.combatCues[keepIdx].tick < minTick) {
        keepIdx += 1;
      }
      if (keepIdx > 0) {
        this.combatCues.splice(0, keepIdx);
      }
    }

    this.units.sort((a, b) => a.id - b.id);
    const unitById = new Map<number, UnitEntity>();
    for (const u of this.units) {
      if (u.hp > 0) unitById.set(u.id, u);
    }

    // 3. Process delayed effects (SHOCKWAVE II Aftershock)
    for (let i = this.delayedEffects.length - 1; i >= 0; i--) {
      const de = this.delayedEffects[i];
      const liveCaster = unitById.get(de.casterId);
      if (liveCaster && liveCaster.hp > 0) {
        de.x = liveCaster.x;
        de.y = liveCaster.y;
      }
      de.ticksRemaining -= 1;

      // Brief inward pull 12 ticks before the aftershock detonation
      if (de.ticksRemaining === 12) {
        for (const target of this.units) {
          if (target.hp <= 0 || target.warbandId === de.warbandId) continue;
          const dx = de.x - target.x;
          const dy = de.y - target.y;
          const dist = Math.hypot(dx, dy);
          if (dist > 4 && dist <= de.radius + target.radius + 35) {
            const pull = CONFIG.effects.SHOCKWAVE.tier2PullImpulse / Math.sqrt(Math.max(0.5, target.mass));
            target.vx += (dx / dist) * pull;
            target.vy += (dy / dist) * pull;
          }
        }
      }

      if (de.ticksRemaining <= 0) {
        this.emitVisual('SHOCKWAVE_AFTERSHOCK', de.warbandId, de.x, de.y, de.radius, { ticks: 24 });
        const snapTargets = [...this.units];
        for (const target of snapTargets) {
          if (target.hp <= 0 || target.warbandId === de.warbandId) continue;
          const dx = target.x - de.x;
          const dy = target.y - de.y;
          const dist = Math.hypot(dx, dy);
          if (dist <= de.radius + target.radius) {
            const nx = dist > 0.001 ? dx / dist : 1;
            const ny = dist > 0.001 ? dy / dist : 0;
            const falloff = 1 - Math.min(0.6, dist / (de.radius + target.radius + 1)) * 0.4;
            const knock = (de.impulse * falloff) / Math.sqrt(Math.max(0.5, target.mass));
            target.vx += nx * knock;
            target.vy += ny * knock;
            target.recoilTicks = 12;
            target.recoilAngle = Math.atan2(ny, nx);
            this.applyDamage(liveCaster ?? null, target, de.damage * falloff, {
              sourceWarbandId: de.warbandId,
              sourceSlotId: de.sourceSlotId,
            });
          }
        }
        this.delayedEffects.splice(i, 1);
      }
    }

    // 4. Tick status timers, Risen decay, and active SIPHON_TETHER beams (Tier I & Tier II)
    this.tetheredSlowMap.clear();

    for (const u of this.units) {
      if (u.hp <= 0) continue;

      if (u.shieldTicksRemaining > 0) {
        u.shieldTicksRemaining -= 1;
        if (u.shieldTicksRemaining === 0) {
          u.shieldHp = 0;
          u.shieldAegisTier2 = false;
        }
      }

      // Clockwork Overclock speeds up attack cooldown decay
      if (u.attackCooldown > 0) {
        const cdStep =
          u.overclockTicks > 0 ? 1 + CONFIG.factions.CLOCKWORK_GUILD.overclockAttackSpeedBonus : 1;
        u.attackCooldown = Math.max(0, u.attackCooldown - cdStep);
      }

      for (let s = 0; s < u.runeCooldowns.length; s++) {
        if (u.runeCooldowns[s] > 0) u.runeCooldowns[s] -= 1;
      }
      u.runeCooldown = u.runeCooldowns[0] ?? 0;

      if (u.swiftStepTicks > 0) u.swiftStepTicks -= 1;
      if (u.overclockTicks > 0) u.overclockTicks -= 1;
      if (u.armorBreakTicks > 0) u.armorBreakTicks -= 1;
      if (u.teslaSlowTicks > 0) u.teslaSlowTicks -= 1;
      if (u.soulShackleTicks > 0) {
        u.soulShackleTicks -= 1;
        if (u.soulShackleTicks === 0) {
          u.soulShackleCasterWarbandId = null;
          u.soulShackleTier2 = false;
        }
      }
      if (u.lungeTicks > 0) u.lungeTicks -= 1;
      if (u.recoilTicks > 0) u.recoilTicks -= 1;
      if (u.shieldBlockFlashTicks > 0) u.shieldBlockFlashTicks -= 1;
      if (u.hitFlashTicks > 0) u.hitFlashTicks -= 1;

      // Barrow Court Risen decay (-2% maxHP/sec)
      if (u.isRisen && u.hp > 0) {
        const decayPerTick = (u.maxHp * CONFIG.factions.BARROW_COURT.risenDecayPctPerSec) / CONFIG.sim.tickRate;
        this.applyDamage(null, u, decayPerTick);
        if (u.hp <= 0) continue;
      }

      // Active Siphon Tethers (1 for Tier I, up to 2 for Tier II Twin Conduit)
      if (u.tethers.length > 0) {
        const nextTethers = [];
        for (const tether of u.tethers) {
          const target = unitById.get(tether.targetId);
          if (!target || target.hp <= 0) continue;
          const dist = Math.hypot(target.x - u.x, target.y - u.y);
          if (dist > CONFIG.effects.SIPHON_TETHER.maxBreakRange) continue;

          tether.ticksRemaining -= 1;
          const prevSlow = this.tetheredSlowMap.get(target.id) ?? 1;
          this.tetheredSlowMap.set(target.id, Math.min(prevSlow, tether.slowFactor));

          const dealt = this.applyDamage(u, target, tether.drainPerTick, {
            sourceWarbandId: u.warbandId,
            sourceSlotId: u.slotId,
          });
          if (dealt > 0 && u.hp > 0) {
            const healAmount = dealt * CONFIG.effects.SIPHON_TETHER.healRatio;
            if (tether.convertOverhealToShield && u.hp >= u.maxHp - 0.1) {
              this.grantShield(u, healAmount, 120, false);
            } else {
              const missing = u.maxHp - u.hp;
              const appliedHeal = Math.min(missing, healAmount);
              u.hp += appliedHeal;
              const overflow = healAmount - appliedHeal;
              if (tether.convertOverhealToShield && overflow > 0.05) {
                this.grantShield(u, overflow, 120, false);
              }
            }
          }

          if (tether.ticksRemaining > 0) {
            nextTethers.push(tether);
          }
        }
        u.tethers = nextTethers;
        u.tetherTargetId = u.tethers[0]?.targetId ?? null;
        u.tetherTicksRemaining = u.tethers[0]?.ticksRemaining ?? 0;
      }
    }

    // 5. Unit AI steering, TICK triggers, and attacks
    const currentUnits = [...this.units];
    for (const u of currentUnits) {
      if (u.hp <= 0) continue;

      const { target, nearestEnemyDist } = this.selectTarget(u);

      // TICK-phase triggers (ON_ENGAGE, ON_EVERY_5S)
      this.runTriggerPhase(u, 'TICK', nearestEnemyDist);
      if (u.hp <= 0) continue;

      const stats = u.isMinion ? CONFIG.minion : CONFIG.chassis[u.chassis];
      const retreatRange = u.isMinion ? 0 : CONFIG.chassis[u.chassis].retreatRange;

      const targetId = target ? target.id : null;
      if (
        !u.isMinion &&
        u.chassis === 'SKIRMISHER' &&
        targetId !== null &&
        targetId !== u.lastTargetId
      ) {
        u.swiftStepTicks = CONFIG.chassis.SKIRMISHER.swiftStepDurationTicks;
      }
      u.lastTargetId = targetId;

      let speedMult = this.tetheredSlowMap.get(u.id) ?? 1;
      if (u.teslaSlowTicks > 0) {
        speedMult *= CONFIG.effects.ARC_TESLA.tier2SlowFactor;
      }
      if (u.swiftStepTicks > 0 && !u.isMinion && u.chassis === 'SKIRMISHER') {
        speedMult *= CONFIG.chassis.SKIRMISHER.swiftStepSpeedMult;
      }
      if (u.overclockTicks > 0) {
        speedMult *= 1 + CONFIG.factions.CLOCKWORK_GUILD.overclockSpeedBonus;
      }
      if (u.shieldHp > 0 && u.shieldAegisTier2) {
        speedMult *= 1 + CONFIG.effects.WARD_PULSE.tier2SpeedBonus;
      }

      const maxSpeed = stats.speed * speedMult;

      let desireX = 0;
      let desireY = 0;

      if (target) {
        const dx = target.x - u.x;
        const dy = target.y - u.y;
        const dist = Math.hypot(dx, dy);
        const nx = dist > 0.001 ? dx / dist : Math.cos(u.angle);
        const ny = dist > 0.001 ? dy / dist : Math.sin(u.angle);

        const desiredAngle = Math.atan2(ny, nx);
        u.angle = turnToward(u.angle, desiredAngle, stats.turnRate * dt);

        const surfaceDist = dist - u.radius - target.radius;

        if (retreatRange > 0 && nearestEnemyDist < retreatRange) {
          const threat = this.findNearestEnemy(u) ?? target;
          const tdx = u.x - threat.x;
          const tdy = u.y - threat.y;
          const td = Math.hypot(tdx, tdy) || 1;
          const centerPullX = -u.x / Math.max(1, CONFIG.arena.radius);
          const centerPullY = -u.y / Math.max(1, CONFIG.arena.radius);
          const rx = tdx / td + centerPullX * 0.45;
          const ry = tdy / td + centerPullY * 0.45;
          const rLen = Math.hypot(rx, ry) || 1;
          desireX = (rx / rLen) * maxSpeed;
          desireY = (ry / rLen) * maxSpeed;
        } else if (surfaceDist > stats.preferredRange) {
          desireX = nx * maxSpeed;
          desireY = ny * maxSpeed;
        } else if (retreatRange > 0) {
          const side = u.id % 2 === 0 ? 1 : -1;
          desireX = -ny * maxSpeed * 0.25 * side;
          desireY = nx * maxSpeed * 0.25 * side;
        }

        const effectiveAttackRange =
          !u.isMinion && u.chassis === 'ARCANIST' ? stats.attackRange : stats.attackRange + u.radius + target.radius;

        if (u.attackCooldown <= 0 && dist <= effectiveAttackRange) {
          if (!u.isMinion && u.chassis === 'ARCANIST') {
            const arcCfg = CONFIG.chassis.ARCANIST;
            const proj: ProjectileEntity = {
              id: this.allocateId(),
              warbandId: u.warbandId,
              sourceUnitId: u.id,
              sourceSlotId: u.slotId,
              kind: 'ARCANE_BOLT',
              x: u.x + nx * (u.radius + 4),
              y: u.y + ny * (u.radius + 4),
              vx: nx * arcCfg.projectileSpeed,
              vy: ny * arcCfg.projectileSpeed,
              radius: arcCfg.projectileRadius,
              damage: arcCfg.attackDamage,
              ticksRemaining: arcCfg.projectileLifetimeTicks,
            };
            this.projectiles.push(proj);
            this.emitCombatCue('PROJECTILE_LAUNCH', u.warbandId, proj.x, proj.y, {
              vx: proj.vx,
              vy: proj.vy,
              angle: desiredAngle,
              projectileKind: 'ARCANE_BOLT',
            });
            u.attackCooldown = arcCfg.attackCooldownTicks;
            u.lungeTicks = Math.floor(CONFIG.sim.meleeLungeTicks * 0.6);
          } else {
            this.applyDamage(u, target, stats.attackDamage, {
              isMelee: true,
              sourceWarbandId: u.warbandId,
              sourceSlotId: u.slotId,
            });
            if (target.hp > 0) {
              target.recoilTicks = Math.max(target.recoilTicks, 7);
              target.recoilAngle = desiredAngle;
            }
            u.attackCooldown = stats.attackCooldownTicks;
            u.lungeTicks = CONFIG.sim.meleeLungeTicks;
            this.emitVisual('MELEE_SLASH', u.warbandId, u.x + nx * (u.radius + 6), u.y + ny * (u.radius + 6), 14, {
              angle: desiredAngle,
              ticks: 8,
            });
            this.emitCombatCue('MELEE_HIT', u.warbandId, target.x, target.y, {
              angle: desiredAngle,
              radius: target.radius,
            });
          }
        }
      }

      // Smooth inward steering near perimeter / shrinking safe zone
      const distFromCenter = Math.hypot(u.x, u.y);
      const steerBoundary = Math.min(
        CONFIG.arena.radius - CONFIG.arena.wallSteerMargin,
        this.safeZoneRadius - 18,
      );
      if (distFromCenter > steerBoundary && distFromCenter > 0.001) {
        const pen = Math.min(1.5, (distFromCenter - steerBoundary) / CONFIG.arena.wallSteerMargin);
        const inwardX = -u.x / distFromCenter;
        const inwardY = -u.y / distFromCenter;
        desireX += inwardX * CONFIG.arena.wallSteerStrength * pen;
        desireY += inwardY * CONFIG.arena.wallSteerStrength * pen;
      }

      const accel = CONFIG.sim.steeringAccel * dt;
      const dvx = desireX - u.vx;
      const dvy = desireY - u.vy;
      const dvLen = Math.hypot(dvx, dvy);
      if (dvLen > 0.001) {
        const stepLen = Math.min(dvLen, accel);
        u.vx += (dvx / dvLen) * stepLen;
        u.vy += (dvy / dvLen) * stepLen;
      }

      u.vx *= CONFIG.sim.velocityDamping + (1 - CONFIG.sim.velocityDamping) * 0.55;
      u.vy *= CONFIG.sim.velocityDamping + (1 - CONFIG.sim.velocityDamping) * 0.55;
      u.x += u.vx * dt;
      u.y += u.vy * dt;
    }

    // 6. Inverse-mass-weighted soft separation
    const aliveUnits = this.units.filter((u) => u.hp > 0);
    for (let iter = 0; iter < CONFIG.sim.separationIterations; iter++) {
      for (let i = 0; i < aliveUnits.length; i++) {
        const a = aliveUnits[i];
        for (let j = i + 1; j < aliveUnits.length; j++) {
          const b = aliveUnits[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const minDist = a.radius + b.radius;
          const distSq = dx * dx + dy * dy;
          if (distSq < minDist * minDist) {
            const dist = Math.sqrt(distSq);
            let nx: number;
            let ny: number;
            if (dist > 0.0001) {
              nx = dx / dist;
              ny = dy / dist;
            } else {
              const tieAngle = ((a.id * 2654435761 + b.id) % 360) * (Math.PI / 180);
              nx = Math.cos(tieAngle);
              ny = Math.sin(tieAngle);
            }
            const overlap = minDist - dist;
            const invMassA = 1 / a.mass;
            const invMassB = 1 / b.mass;
            const invSum = invMassA + invMassB;
            const push = overlap * CONFIG.sim.separationStiffness;

            a.x -= nx * push * (invMassA / invSum);
            a.y -= ny * push * (invMassA / invSum);
            b.x += nx * push * (invMassB / invSum);
            b.y += ny * push * (invMassB / invSum);
          }
        }
      }
    }

    // Perimeter containment fallback
    for (const u of aliveUnits) {
      const maxR = CONFIG.arena.radius - u.radius;
      const d = Math.hypot(u.x, u.y);
      if (d > maxR && d > 0) {
        const nx = u.x / d;
        const ny = u.y / d;
        u.x = nx * maxR;
        u.y = ny * maxR;
        const outwardVel = u.vx * nx + u.vy * ny;
        if (outwardVel > 0) {
          u.vx -= nx * outwardVel;
          u.vy -= ny * outwardVel;
        }
      }
    }

    // 7. Update projectiles (ARCANE_BOLT and ACID_BILE)
    const sourceLookup = new Map<number, UnitEntity>();
    for (const u of this.units) sourceLookup.set(u.id, u);

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      const prevX = p.x;
      const prevY = p.y;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.ticksRemaining -= 1;

      if (p.ticksRemaining <= 0 || Math.hypot(p.x, p.y) > CONFIG.arena.radius + 20) {
        this.projectiles.splice(i, 1);
        continue;
      }

      let hitTarget: UnitEntity | null = null;
      let hitDist = Infinity;
      for (const u of this.units) {
        if (u.hp <= 0 || u.warbandId === p.warbandId) continue;
        const d = Math.hypot(u.x - p.x, u.y - p.y);
        if (d <= u.radius + p.radius) {
          if (d < hitDist || (d === hitDist && hitTarget !== null && u.id < hitTarget.id)) {
            hitDist = d;
            hitTarget = u;
          }
        }
      }

      if (hitTarget) {
        const attacker = sourceLookup.get(p.sourceUnitId) ?? null;
        if (p.armorBreakTicks && p.armorBreakTicks > 0) {
          hitTarget.armorBreakTicks = Math.max(hitTarget.armorBreakTicks, p.armorBreakTicks);
        }
        this.applyDamage(attacker, hitTarget, p.damage, {
          isProjectile: true,
          ignoreTowerShield: p.ignoreTowerShield,
          shieldDamageMult: p.shieldDamageMult,
          projectileOriginX: prevX,
          projectileOriginY: prevY,
          sourceWarbandId: p.warbandId,
          sourceSlotId: p.sourceSlotId,
        });

        if (p.kind === 'ACID_BILE') {
          this.emitVisual('ACID_SPLASH', p.warbandId, hitTarget.x, hitTarget.y, p.splashRadius || 24, {
            ticks: 18,
          });
          // Acid Bile Tier II splash corrosion
          if (p.splashRadius && p.splashRadius > 0) {
            for (const other of this.units) {
              if (other.hp <= 0 || other.warbandId === p.warbandId || other.id === hitTarget.id) continue;
              if (Math.hypot(other.x - hitTarget.x, other.y - hitTarget.y) <= p.splashRadius + other.radius) {
                if (p.armorBreakTicks) {
                  other.armorBreakTicks = Math.max(other.armorBreakTicks, p.armorBreakTicks);
                }
                this.applyDamage(attacker, other, p.damage * 0.5, {
                  isProjectile: true,
                  ignoreTowerShield: true,
                  shieldDamageMult: p.shieldDamageMult,
                  sourceWarbandId: p.warbandId,
                  sourceSlotId: p.sourceSlotId,
                });
              }
            }
          }
        }
        this.projectiles.splice(i, 1);
      }
    }

    // 8. Update hazard zones (MIASMA_POOL I & Tier II Creeping Blight)
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i];
      h.ticksRemaining -= 1;
      h.pulseCountdown -= 1;

      // Tier II Creeping Blight drifts slowly toward nearest enemy
      if (h.isTier2) {
        let nearestEnemy: UnitEntity | null = null;
        let bestDist = Infinity;
        for (const u of this.units) {
          if (u.hp <= 0 || u.warbandId === h.warbandId) continue;
          const d = Math.hypot(u.x - h.x, u.y - h.y);
          if (d < bestDist || (d === bestDist && nearestEnemy !== null && u.id < nearestEnemy.id)) {
            bestDist = d;
            nearestEnemy = u;
          }
        }
        if (nearestEnemy && bestDist > 6) {
          const stepDist = CONFIG.effects.MIASMA_POOL.tier2DriftSpeed * dt;
          h.x += ((nearestEnemy.x - h.x) / bestDist) * stepDist;
          h.y += ((nearestEnemy.y - h.y) / bestDist) * stepDist;
        }
      }

      if (h.pulseCountdown <= 0) {
        h.pulseCountdown = CONFIG.effects.MIASMA_POOL.pulseIntervalTicks;
        for (const u of this.units) {
          if (u.hp <= 0 || u.warbandId === h.warbandId) continue;
          const d = Math.hypot(u.x - h.x, u.y - h.y);
          if (d <= h.radius + u.radius * 0.5) {
            this.applyDamage(null, u, h.damagePerPulse, {
              sourceWarbandId: h.warbandId,
              sourceSlotId: h.sourceSlotId,
            });
          }
        }
      }

      if (h.ticksRemaining <= 0) {
        this.hazards.splice(i, 1);
      }
    }

    // 9. Sudden Death Miasma damage every 15 ticks
    if (
      this.tick >= CONFIG.suddenDeath.startTick &&
      (this.tick - CONFIG.suddenDeath.startTick) % CONFIG.suddenDeath.damageIntervalTicks === 0
    ) {
      const elapsedSec = (this.tick - CONFIG.suddenDeath.startTick) / CONFIG.sim.tickRate;
      const pctDamage =
        CONFIG.suddenDeath.baseDamagePct + elapsedSec * CONFIG.suddenDeath.escalatingDamagePctPerSec;

      for (const u of this.units) {
        if (u.hp <= 0) continue;
        const d = Math.hypot(u.x, u.y);
        if (d > this.safeZoneRadius) {
          this.applyDamage(null, u, u.maxHp * pctDamage);
        }
      }
    }

    // 10. Remove dead units and update telemetry survival tracking
    this.units = this.units.filter((u) => u.hp > 0);
    if (this.units.length > this.peakUnitCount) {
      this.peakUnitCount = this.units.length;
    }
    this.telemetry.recordTickSurvival(this.units, this.tick);

    // 11. Check win / timeout resolution
    this.updateOutcome();
  }

  private updateOutcome(): void {
    const aliveCounts: Record<string, number> = {};
    for (const w of this.warbands) {
      aliveCounts[w.id] = 0;
    }
    for (const u of this.units) {
      if (u.hp > 0) {
        aliveCounts[u.warbandId] = (aliveCounts[u.warbandId] ?? 0) + 1;
      }
    }

    const aliveWarbands = this.warbands.filter((w) => aliveCounts[w.id] > 0);

    if (aliveWarbands.length <= 1) {
      this.finished = true;
      if (aliveWarbands.length === 1) {
        this.winnerWarbandId = aliveWarbands[0].id;
      } else {
        let bestId = this.warbands[0]?.id ?? null;
        let bestDmg = -1;
        for (const w of this.warbands) {
          const dmg = this.damageDealtByWarband[w.id] ?? 0;
          if (dmg > bestDmg || (dmg === bestDmg && bestId !== null && w.id < bestId)) {
            bestDmg = dmg;
            bestId = w.id;
          }
        }
        this.winnerWarbandId = bestId;
      }
      return;
    }

    if (this.tick >= CONFIG.sim.maxTicks) {
      this.finished = true;
      let bestId = aliveWarbands[0].id;
      let bestHp = -1;
      let bestDmg = -1;
      for (const w of aliveWarbands) {
        let totalHp = 0;
        for (const u of this.units) {
          if (u.warbandId === w.id && u.hp > 0) totalHp += u.hp;
        }
        const dmg = this.damageDealtByWarband[w.id] ?? 0;
        if (
          totalHp > bestHp ||
          (totalHp === bestHp && (dmg > bestDmg || (dmg === bestDmg && w.id < bestId)))
        ) {
          bestHp = totalHp;
          bestDmg = dmg;
          bestId = w.id;
        }
      }
      this.winnerWarbandId = bestId;
    }
  }

  public runToCompletion(): SimSnapshot {
    while (!this.finished) {
      this.step();
    }
    return this.getSnapshot();
  }

  public getRoundAutopsy(roundNumber = 1): RoundAutopsy {
    return this.telemetry.finalize(
      roundNumber,
      this.seed,
      this.tick,
      this.units,
      this.winnerWarbandId,
    );
  }

  public getSnapshot(): SimSnapshot {
    const aliveByWarband: Record<string, number> = {};
    for (const w of this.warbands) {
      aliveByWarband[w.id] = 0;
    }
    for (const u of this.units) {
      if (u.hp > 0) {
        aliveByWarband[u.warbandId] = (aliveByWarband[u.warbandId] ?? 0) + 1;
      }
    }

    return {
      tick: this.tick,
      seed: this.seed,
      arenaRadius: CONFIG.arena.radius,
      safeZoneRadius: this.safeZoneRadius,
      warbands: this.warbands.map((w) => ({ ...w })),
      units: this.units.map((u) => ({
        ...u,
        rune: u.rune ? { ...u.rune } : null,
        runes: u.runes.map((r) => ({ ...r })),
        runeCooldowns: [...u.runeCooldowns],
        runeOneShotFired: [...u.runeOneShotFired],
        tethers: u.tethers.map((t) => ({ ...t })),
      })),
      projectiles: this.projectiles.map((p) => ({ ...p })),
      hazards: this.hazards.map((h) => ({ ...h })),
      delayedEffects: this.delayedEffects.map((d) => ({ ...d })),
      visualEvents: this.visualEvents.map((v) => ({
        ...v,
        points: v.points ? v.points.map((pt) => ({ ...pt })) : undefined,
      })),
      combatCues: this.combatCues.map((c) => ({ ...c })),
      aliveByWarband,
      winnerWarbandId: this.winnerWarbandId,
      peakUnitCount: this.peakUnitCount,
    };
  }
}

/**
 * Deterministic canonical FNV-1a hex hash of a SimSnapshot.
 */
export function hashSnapshot(snapshot: SimSnapshot): string {
  const canonical = JSON.stringify(snapshot);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < canonical.length; i++) {
    const c = canonical.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= c + ((i & 0xff) << 3);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}
