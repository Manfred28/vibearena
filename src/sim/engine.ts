import { CONFIG } from '../config.ts';
import type { FactionHook } from './factions/hooks.ts';
import { createRng, type SeededRng } from './prng.ts';
import { executeRuneEffect, type EffectApi } from './runes/effects.ts';
import { evaluateUnitTrigger, type TriggerPhase } from './runes/triggers.ts';
import type {
  FormationCol,
  FormationRow,
  HazardZone,
  ProjectileEntity,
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
  private readonly factionHooks: readonly FactionHook[];

  private tick = 0;
  private nextEntityId = 1;
  private safeZoneRadius: number = CONFIG.arena.radius;
  private units: UnitEntity[] = [];
  private projectiles: ProjectileEntity[] = [];
  private hazards: HazardZone[] = [];
  private visualEvents: VisualEvent[] = [];
  private winnerWarbandId: string | null = null;
  private finished = false;
  private peakUnitCount = 0;

  // Per-tick cache of units currently slowed by an enemy tether
  private tetheredSlowMap = new Map<number, number>();
  // Damage accumulator per warband for tie-breaking if maxTicks reached
  private damageDealtByWarband: Record<string, number> = {};

  constructor(
    blueprints: readonly WarbandBlueprint[],
    seed: number,
    factionHooks: readonly FactionHook[] = [],
  ) {
    this.seed = (seed >>> 0) || 1;
    this.rng = createRng(this.seed);
    this.factionHooks = factionHooks;
    this.warbands = blueprints.map((bp) => ({
      id: bp.id,
      name: bp.name,
      color: bp.color,
    }));
    for (const bp of blueprints) {
      this.damageDealtByWarband[bp.id] = 0;
    }

    this.deployWarbands(blueprints);
    this.peakUnitCount = this.units.length;
    this.updateOutcome();
  }

  private allocateId(): number {
    const id = this.nextEntityId;
    this.nextEntityId += 1;
    return id;
  }

  private deployWarbands(blueprints: readonly WarbandBlueprint[]): void {
    const count = blueprints.length;
    if (count === 0) return;

    const baseR = CONFIG.arena.deploymentBaseRadius;

    for (let wIdx = 0; wIdx < count; wIdx++) {
      const bp = blueprints[wIdx];
      // Symmetrical perimeter wedges rotated by 2*PI/N
      const wedgeAngle = (2 * Math.PI * wIdx) / count - Math.PI / 2;
      // Radial unit vector outward from center, and tangent vector (right-hand)
      const radX = Math.cos(wedgeAngle);
      const radY = Math.sin(wedgeAngle);
      const tanX = -radY;
      const tanY = radX;
      const facingCenter = normalizeAngle(wedgeAngle + Math.PI);

      // Deterministic slot sorting so deployment never depends on input array order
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
        const spawnCount = chassisCfg.spawnCount;

        for (let s = 0; s < spawnCount; s++) {
          if (this.units.length >= CONFIG.sim.maxUnits) break;
          let sx = baseX;
          let sy = baseY;
          if (spawnCount > 1) {
            const side = s === 0 ? -1 : 1;
            const lat = side * CONFIG.arena.skirmisherPairLateralOffset;
            const dep = (s % 2 === 0 ? -1 : 1) * CONFIG.arena.skirmisherPairDepthOffset;
            sx += tanX * lat + radX * dep;
            sy += tanY * lat + radY * dep;
          }

          // Clamp within safe starting radius
          const maxDeploy = CONFIG.arena.radius - chassisCfg.radius - 20;
          const d = Math.hypot(sx, sy);
          if (d > maxDeploy && d > 0) {
            sx = (sx / d) * maxDeploy;
            sy = (sy / d) * maxDeploy;
          }

          const unit: UnitEntity = {
            id: this.allocateId(),
            warbandId: bp.id,
            slotId: slot.slotId,
            row: slot.row,
            chassis: slot.chassis,
            rune: slot.rune ? { trigger: slot.rune.trigger, effect: slot.rune.effect } : null,
            directive: slot.directive,
            isMinion: false,
            generation: 0,
            parentId: null,
            x: sx,
            y: sy,
            vx: 0,
            vy: 0,
            angle: facingCenter,
            radius: chassisCfg.radius,
            mass: chassisCfg.mass,
            hp: chassisCfg.hp,
            maxHp: chassisCfg.hp,
            shieldHp: 0,
            shieldTicksRemaining: 0,
            attackCooldown: this.rng.int(4, Math.max(5, Math.floor(chassisCfg.attackCooldownTicks * 0.35))),
            runeCooldown: CONFIG.triggers.ON_EVERY_5S.intervalTicks ?? 300,
            oneShotFired: false,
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

          this.units.push(unit);
          spawnedForWarband.push(unit);
        }
      }

      for (const hook of this.factionHooks) {
        hook.onWarbandDeploy?.(bp, spawnedForWarband);
      }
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
      addHazard: (hazard) => {
        this.hazards.push(hazard);
      },
      applyDamage: (attacker, target, amount, isProjectile = false) =>
        this.applyDamage(attacker, target, amount, isProjectile),
      healUnit: (target, amount) => {
        if (target.hp > 0 && amount > 0) {
          target.hp = Math.min(target.maxHp, target.hp + amount);
        }
      },
      emitVisual: (kind, warbandId, x, y, radius, opts) => {
        this.emitVisual(kind, warbandId, x, y, radius, opts);
      },
      findNearestEnemy: (caster, maxRange) => this.findNearestEnemy(caster, maxRange),
      findNearestAlly: (caster, excludeSelf) => this.findNearestAlly(caster, excludeSelf),
    };
  }

  private emitVisual(
    kind: VisualEventKind,
    warbandId: string,
    x: number,
    y: number,
    radius: number,
    opts?: { tx?: number; ty?: number; angle?: number; ticks?: number },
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
      radius,
      angle: opts?.angle,
      ticksRemaining: maxTicks,
      maxTicks,
    });
  }

  private runTriggerPhase(
    unit: UnitEntity,
    phase: TriggerPhase,
    nearestEnemyDist: number,
    damageAmount?: number,
    prevHp?: number,
  ): void {
    if (!unit.rune) return;
    const result = evaluateUnitTrigger({
      unit,
      tick: this.tick,
      phase,
      nearestEnemyDist,
      damageAmount,
      prevHp,
    });
    if (result.fired) {
      executeRuneEffect(unit.rune.effect, {
        caster: unit,
        potency: result.potency,
        durationMult: result.durationMult,
        repeatable: result.repeatable,
        api: this.createEffectApi(),
      });
    }
  }

  private applyDamage(
    attacker: UnitEntity | null,
    target: UnitEntity,
    rawAmount: number,
    isProjectile: boolean,
    projectileOriginX?: number,
    projectileOriginY?: number,
  ): number {
    if (target.hp <= 0 || rawAmount <= 0) return 0;

    let amount = rawAmount;

    // Built-in VANGUARD Tower Shield trait: 40% reduction on front 120° arc projectiles
    if (isProjectile && !target.isMinion && target.chassis === 'VANGUARD') {
      const cfg = CONFIG.chassis.VANGUARD;
      const incomingX = projectileOriginX ?? attacker?.x ?? target.x;
      const incomingY = projectileOriginY ?? attacker?.y ?? target.y;
      const angleToThreat = Math.atan2(incomingY - target.y, incomingX - target.x);
      const relAngle = Math.abs(normalizeAngle(angleToThreat - target.angle));
      if (relAngle <= cfg.frontShieldArcRad * 0.5) {
        amount *= 1 - cfg.frontProjectileReduction;
        target.shieldBlockFlashTicks = CONFIG.sim.shieldFlashTicks;
        this.emitVisual('SHIELD_BLOCK', target.warbandId, target.x, target.y, target.radius + 5, {
          angle: target.angle,
          ticks: 12,
        });
      }
    }

    for (const hook of this.factionHooks) {
      if (hook.onUnitDamaged) {
        amount = hook.onUnitDamaged(attacker, target, amount);
      }
    }

    if (amount <= 0) return 0;

    let remaining = amount;
    if (target.shieldHp > 0) {
      const absorbed = Math.min(target.shieldHp, remaining);
      target.shieldHp -= absorbed;
      remaining -= absorbed;
    }

    const prevHp = target.hp;
    if (remaining > 0) {
      target.hp = Math.max(0, target.hp - remaining);
      target.hitFlashTicks = CONFIG.sim.hitFlashTicks;
    }

    if (attacker && attacker.warbandId !== target.warbandId) {
      this.damageDealtByWarband[attacker.warbandId] =
        (this.damageDealtByWarband[attacker.warbandId] ?? 0) + amount;
    }

    const dist = attacker ? Math.hypot(attacker.x - target.x, attacker.y - target.y) : Infinity;

    if (attacker && attacker.hp > 0) {
      this.runTriggerPhase(attacker, 'DAMAGE_DEALT', dist, amount, attacker.hp);
    }

    this.runTriggerPhase(target, 'DAMAGE_TAKEN', dist, amount, prevHp);

    if (prevHp > 0 && target.hp <= 0) {
      this.runTriggerPhase(target, 'DEATH', dist, amount, prevHp);
      for (const hook of this.factionHooks) {
        hook.onUnitDeath?.(target);
      }
    }

    return amount;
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

    // BACKLINE: Ignores enemy frontliners until crossing enemy midline (or none remain)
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

    // 1. Update Sudden Death safe zone
    if (this.tick >= CONFIG.suddenDeath.startTick) {
      const elapsed = this.tick - CONFIG.suddenDeath.startTick;
      const frac = Math.min(1, elapsed / CONFIG.suddenDeath.shrinkDurationTicks);
      this.safeZoneRadius =
        CONFIG.arena.radius - frac * (CONFIG.arena.radius - CONFIG.suddenDeath.minSafeRadius);
    }

    // 2. Tick visual events
    for (let i = this.visualEvents.length - 1; i >= 0; i--) {
      this.visualEvents[i].ticksRemaining -= 1;
      if (this.visualEvents[i].ticksRemaining <= 0) {
        this.visualEvents.splice(i, 1);
      }
    }

    // Sort units in deterministic ascending ID order
    this.units.sort((a, b) => a.id - b.id);

    // 3. Process active SIPHON_TETHER beams and build per-tick slow map
    this.tetheredSlowMap.clear();
    const unitById = new Map<number, UnitEntity>();
    for (const u of this.units) {
      if (u.hp > 0) unitById.set(u.id, u);
    }

    for (const u of this.units) {
      if (u.hp <= 0) continue;
      if (u.shieldTicksRemaining > 0) {
        u.shieldTicksRemaining -= 1;
        if (u.shieldTicksRemaining === 0) {
          u.shieldHp = 0;
        }
      }
      if (u.attackCooldown > 0) u.attackCooldown -= 1;
      if (u.runeCooldown > 0) u.runeCooldown -= 1;
      if (u.swiftStepTicks > 0) u.swiftStepTicks -= 1;
      if (u.lungeTicks > 0) u.lungeTicks -= 1;
      if (u.shieldBlockFlashTicks > 0) u.shieldBlockFlashTicks -= 1;
      if (u.hitFlashTicks > 0) u.hitFlashTicks -= 1;

      if (u.tetherTicksRemaining > 0 && u.tetherTargetId !== null) {
        const target = unitById.get(u.tetherTargetId);
        if (!target || target.hp <= 0) {
          u.tetherTargetId = null;
          u.tetherTicksRemaining = 0;
        } else {
          const dist = Math.hypot(target.x - u.x, target.y - u.y);
          if (dist > CONFIG.effects.SIPHON_TETHER.maxBreakRange) {
            u.tetherTargetId = null;
            u.tetherTicksRemaining = 0;
          } else {
            u.tetherTicksRemaining -= 1;
            const prevSlow = this.tetheredSlowMap.get(target.id) ?? 1;
            this.tetheredSlowMap.set(target.id, Math.min(prevSlow, u.tetherSlowFactor));
            const dealt = this.applyDamage(u, target, u.tetherDrainPerTick, false);
            if (dealt > 0 && u.hp > 0) {
              u.hp = Math.min(u.maxHp, u.hp + dealt * CONFIG.effects.SIPHON_TETHER.healRatio);
            }
            if (u.tetherTicksRemaining <= 0) {
              u.tetherTargetId = null;
            }
          }
        }
      }
    }

    // 4. Unit AI steering, TICK triggers, and attacks
    const currentUnits = [...this.units];
    for (const u of currentUnits) {
      if (u.hp <= 0) continue;

      const { target, nearestEnemyDist } = this.selectTarget(u);

      // Evaluate TICK-phase triggers (ON_ENGAGE, ON_EVERY_5S)
      this.runTriggerPhase(u, 'TICK', nearestEnemyDist);
      if (u.hp <= 0) continue;

      const stats = u.isMinion ? CONFIG.minion : CONFIG.chassis[u.chassis];
      const retreatRange = u.isMinion ? 0 : CONFIG.chassis[u.chassis].retreatRange;

      // Built-in SKIRMISHER trait: Swift Step burst when acquiring a new target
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
      if (u.swiftStepTicks > 0 && !u.isMinion && u.chassis === 'SKIRMISHER') {
        speedMult *= CONFIG.chassis.SKIRMISHER.swiftStepSpeedMult;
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
          // Arcanist kiting retreat away from nearest threat, gently curving toward center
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
          // Mild lateral strafe at preferred range for Arcanists
          const side = u.id % 2 === 0 ? 1 : -1;
          desireX = -ny * maxSpeed * 0.25 * side;
          desireY = nx * maxSpeed * 0.25 * side;
        }

        // Attack execution
        const effectiveAttackRange =
          !u.isMinion && u.chassis === 'ARCANIST' ? stats.attackRange : stats.attackRange + u.radius + target.radius;

        if (u.attackCooldown <= 0 && dist <= effectiveAttackRange) {
          if (!u.isMinion && u.chassis === 'ARCANIST') {
            const arcCfg = CONFIG.chassis.ARCANIST;
            const proj: ProjectileEntity = {
              id: this.allocateId(),
              warbandId: u.warbandId,
              sourceUnitId: u.id,
              x: u.x + nx * (u.radius + 4),
              y: u.y + ny * (u.radius + 4),
              vx: nx * arcCfg.projectileSpeed,
              vy: ny * arcCfg.projectileSpeed,
              radius: arcCfg.projectileRadius,
              damage: arcCfg.attackDamage,
              ticksRemaining: arcCfg.projectileLifetimeTicks,
            };
            this.projectiles.push(proj);
            u.attackCooldown = arcCfg.attackCooldownTicks;
            u.lungeTicks = Math.floor(CONFIG.sim.meleeLungeTicks * 0.6);
          } else {
            // Melee attack
            this.applyDamage(u, target, stats.attackDamage, false);
            u.attackCooldown = stats.attackCooldownTicks;
            u.lungeTicks = CONFIG.sim.meleeLungeTicks;
            this.emitVisual('MELEE_SLASH', u.warbandId, u.x + nx * (u.radius + 6), u.y + ny * (u.radius + 6), 14, {
              angle: desiredAngle,
              ticks: 8,
            });
          }
        }
      }

      // Smooth inward steering within wallSteerMargin of perimeter (and outside shrinking safeZone)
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

      // Blend steering force into velocity with damping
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

    // 5. Inverse-mass-weighted soft separation so heavy VANGUARDs part lighter units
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

    // Hard perimeter containment fallback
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

    // 6. Update projectiles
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
        this.applyDamage(attacker, hitTarget, p.damage, true, prevX, prevY);
        this.projectiles.splice(i, 1);
      }
    }

    // 7. Update hazard zones (MIASMA_POOL)
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i];
      h.ticksRemaining -= 1;
      h.pulseCountdown -= 1;

      if (h.pulseCountdown <= 0) {
        h.pulseCountdown = CONFIG.effects.MIASMA_POOL.pulseIntervalTicks;
        for (const u of this.units) {
          if (u.hp <= 0 || u.warbandId === h.warbandId) continue;
          const d = Math.hypot(u.x - h.x, u.y - h.y);
          if (d <= h.radius + u.radius * 0.5) {
            this.applyDamage(null, u, h.damagePerPulse, false);
          }
        }
      }

      if (h.ticksRemaining <= 0) {
        this.hazards.splice(i, 1);
      }
    }

    // 8. Sudden Death Miasma damage every 15 ticks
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
          this.applyDamage(null, u, u.maxHp * pctDamage, false);
        }
      }
    }

    // 9. Remove dead units cleanly at end of tick
    this.units = this.units.filter((u) => u.hp > 0);
    if (this.units.length > this.peakUnitCount) {
      this.peakUnitCount = this.units.length;
    }

    // 10. Check win / timeout resolution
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
        // Simultaneous mutual annihilation: deterministic tiebreak by damage dealt, then warband id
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
      // Deterministic timeout tiebreak: highest remaining HP ratio, then damage dealt, then warband id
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
      })),
      projectiles: this.projectiles.map((p) => ({ ...p })),
      hazards: this.hazards.map((h) => ({ ...h })),
      visualEvents: this.visualEvents.map((v) => ({ ...v })),
      aliveByWarband,
      winnerWarbandId: this.winnerWarbandId,
      peakUnitCount: this.peakUnitCount,
    };
  }
}

/**
 * Deterministic canonical FNV-1a hex hash of a SimSnapshot.
 * Pure JS, zero Node/DOM crypto imports so it works identically in browser and Node.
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
