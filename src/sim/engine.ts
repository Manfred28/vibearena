import { ORGAN_SPECS, SIM_CONFIG } from "../config.ts";
import {
  getCentrifugeCooldownMultiplier,
  getLowHpKnockbackMultiplier,
  hasMutation,
} from "./mutations.ts";
import {
  ORGAN_PLUGINS,
  findFacingPart,
  fireBumperBlast,
  getAdjacentOrganIndices,
  type OrganHookContext,
} from "./organs.ts";
import {
  advanceProjectilePositions,
  applyCoreControlForces,
  applyForceAtWorldPoint,
  applyForceToProjectile,
  applyForceToToy,
  applyImpulseAtWorldPoint,
  applyImpulseToToy,
  bounceProjectileOffToy,
  createArenaToyEntity,
  createCreatureEntity,
  recomputeMassProperties,
  respawnArenaToy,
  stepPhysicsSubsteps,
} from "./physics.ts";
import { SeededPRNG } from "./prng.ts";
import { getSynergyPartnerSocket, socketHasSynergy } from "./synergies.ts";
import type {
  ArenaToyEntity,
  ContactEvent,
  ContactPartRef,
  ControlInput,
  CreatureBlueprint,
  CreatureEntity,
  PhysicsStepOptions,
  ProjectileEntity,
  SimEventCue,
  SimEventCueKind,
  SimSnapshot,
  SocketIndex,
  TetherConstraint,
} from "./types.ts";

export interface CreatureSpawnSpec {
  blueprint: CreatureBlueprint;
  isPlayer: boolean;
  x?: number;
  y?: number;
  angle?: number;
  vx?: number;
  vy?: number;
  angularVelocity?: number;
}

export interface ArenaInitOptions {
  seed: number;
  arenaRadius?: number;
  safeRadiusStart?: number;
  enableShrink?: boolean;
  enableArenaToys?: boolean;
  physicsOptions?: PhysicsStepOptions;
  testDriveMode?: boolean;
}

interface PendingDelayedFire {
  creatureId: number;
  organIndex: number;
  fireAtTick: number;
}

export const EMPTY_INPUT: ControlInput = {
  moveX: 0,
  moveY: 0,
  throttle: 0,
  turn: 0,
  boost: false,
  firePrimary: false,
  scheme: "DIRECTIONAL",
};

/**
 * Pure deterministic fixed-timestep Arena Simulation (60 Hz ticks, 240 Hz physics substeps).
 * Zero DOM, Canvas, Audio, Math.random(), or Date.now() imports.
 */
export class ArenaSimulation {
  readonly seed: number;
  readonly prng: SeededPRNG;
  readonly arenaRadius: number;
  readonly safeRadiusStart: number;
  readonly enableShrink: boolean;
  readonly enableArenaToys: boolean;
  readonly testDriveMode: boolean;
  physicsOptions: PhysicsStepOptions;

  tick = 0;
  safeRadius: number;
  creatures: CreatureEntity[] = [];
  arenaToys: ArenaToyEntity[] = [];
  projectiles: ProjectileEntity[] = [];
  tethers: TetherConstraint[] = [];
  winnerId: string | null = null;
  hitStopTicks = 0;
  maxPenetrationSeen = 0;

  private nextEntityId = 1;
  private nextCueId = 1;
  private tickCues: SimEventCue[] = [];
  private lastContacts: ContactEvent[] = [];
  private pendingDelayedFires: PendingDelayedFire[] = [];
  private chainDepth = 0;
  private cooldownFractions = new Map<string, number>();

  constructor(spawns: CreatureSpawnSpec[], options: ArenaInitOptions) {
    this.seed = (options.seed >>> 0) || 1;
    this.prng = new SeededPRNG(this.seed);
    this.arenaRadius = options.arenaRadius ?? SIM_CONFIG.arenaRadius;
    this.safeRadiusStart =
      options.safeRadiusStart ??
      Math.min(this.arenaRadius - 30, SIM_CONFIG.safeRadiusStart);
    this.safeRadius = this.safeRadiusStart;
    this.enableShrink = options.enableShrink ?? true;
    this.testDriveMode = options.testDriveMode ?? false;
    this.enableArenaToys = options.enableArenaToys ?? !this.testDriveMode;
    this.physicsOptions = { ...options.physicsOptions };
    if (
      this.testDriveMode &&
      this.physicsOptions.testDriveContainmentRadius === undefined
    ) {
      this.physicsOptions.testDriveContainmentRadius = this.safeRadiusStart;
    }

    const count = spawns.length;
    const spawnDist =
      count <= 2 ? SIM_CONFIG.duelSpawnDistance : SIM_CONFIG.ffaSpawnDistance;

    for (let i = 0; i < count; i++) {
      const s = spawns[i];
      let x = s.x;
      let y = s.y;
      let angle = s.angle;

      if (x === undefined || y === undefined || angle === undefined) {
        if (count === 1) {
          x = 0;
          y = 0;
          angle = 0;
        } else if (count === 2) {
          const side = i === 0 ? -1 : 1;
          x = side * spawnDist;
          y = 0;
          angle = i === 0 ? 0 : Math.PI;
        } else {
          const theta = (i / count) * Math.PI * 2 + Math.PI / 4;
          x = Math.cos(theta) * spawnDist;
          y = Math.sin(theta) * spawnDist;
          angle = Math.atan2(-y, -x);
        }
      }

      const entity = createCreatureEntity({
        id: this.nextEntityId++,
        blueprint: s.blueprint,
        isPlayer: s.isPlayer,
        x,
        y,
        angle,
        vx: s.vx,
        vy: s.vy,
        angularVelocity: s.angularVelocity,
      });
      this.creatures.push(entity);
    }

    if (this.enableArenaToys) {
      this.spawnDefaultArenaToys();
    }
  }

  private spawnDefaultArenaToys(): void {
    // 2 symmetrical high-restitution Bouncy Coral Pillars
    const px = SIM_CONFIG.coralPillarOffsetX;
    const py = SIM_CONFIG.coralPillarOffsetY;
    this.arenaToys.push(
      createArenaToyEntity({
        id: this.nextEntityId++,
        kind: "CORAL_PILLAR",
        x: 0,
        y: -py,
      }),
      createArenaToyEntity({
        id: this.nextEntityId++,
        kind: "CORAL_PILLAR",
        x: 0,
        y: py,
      })
    );

    // 3 Drifting Explosive Spore Mines placed symmetrically off spawn axis
    const minePositions: Array<[number, number]> = [
      [0, 0],
      [-px, -py * 0.72],
      [px, py * 0.72],
    ];
    for (let i = 0; i < SIM_CONFIG.sporeMineCount; i++) {
      const [mx, my] = minePositions[i % minePositions.length];
      this.arenaToys.push(
        createArenaToyEntity({
          id: this.nextEntityId++,
          kind: "SPORE_MINE",
          x: mx,
          y: my,
          vx: this.prng.range(-18, 18),
          vy: this.prng.range(-18, 18),
        })
      );
    }
  }

  /**
   * Utility for Test-Drive or unit proofs to spawn a custom Arena Toy.
   */
  addArenaToy(kind: "SPORE_MINE" | "CORAL_PILLAR", x: number, y: number): ArenaToyEntity {
    const toy = createArenaToyEntity({
      id: this.nextEntityId++,
      kind,
      x,
      y,
    });
    this.arenaToys.push(toy);
    return toy;
  }

  getLastContacts(): readonly ContactEvent[] {
    return this.lastContacts;
  }

  private emitCue(
    kind: SimEventCueKind,
    x: number,
    y: number,
    intensity: number,
    radius?: number,
    color?: string,
    label?: string
  ): void {
    this.tickCues.push({
      id: this.nextCueId++,
      tick: this.tick,
      kind,
      x,
      y,
      intensity,
      radius,
      color,
      label,
    });
  }

  private applyScaledKnockback(
    target: CreatureEntity,
    ix: number,
    iy: number,
    wx: number,
    wy: number
  ): void {
    const enabled = this.physicsOptions.knockbackScalingEnabled ?? true;
    const mult = getLowHpKnockbackMultiplier(target, enabled);
    const sx = ix * mult;
    const sy = iy * mult;
    applyImpulseAtWorldPoint(target, sx, sy, wx, wy);

    const totalMag = Math.hypot(sx, sy);
    if (totalMag >= SIM_CONFIG.megaLaunchImpulseThreshold && mult >= 1.35) {
      this.emitCue(
        "CALLOUT",
        target.x,
        target.y - 26,
        1.1,
        0,
        "#fbbf24",
        "MEGA LAUNCH!"
      );
    }
  }

  private healCreature(target: CreatureEntity, amount: number): void {
    if (!target.alive || amount <= 0) return;
    target.hp = Math.min(target.maxHp, target.hp + amount);
  }

  private spawnMitosisClone(owner: CreatureEntity): void {
    if (!owner.alive || owner.isClone) return;
    const alreadyHasClone = this.creatures.some(
      (c) => c.alive && c.isClone && c.ownerCreatureId === owner.id
    );
    if (alreadyHasClone) return;

    const frontMount =
      owner.organs.find((o) => o.mount.socket === 0)?.mount ??
      owner.organs[0]?.mount ?? {
        socket: 0 as SocketIndex,
        organId: "BONE_SPIKE" as const,
        mountAngleOffsetRad: 0,
      };

    const spawnOffset = owner.coreRadius + SIM_CONFIG.mutationMitosisCloneRadius + 14;
    const angle = owner.angle + 0.6;
    const cloneBp: CreatureBlueprint = {
      id: `${owner.blueprintId}-clone`,
      name: `${owner.name} Bud`,
      color: owner.color,
      organs: [{ ...frontMount, socket: 0 }],
      mutations: [],
    };

    const clone = createCreatureEntity({
      id: this.nextEntityId++,
      blueprint: cloneBp,
      isPlayer: false,
      isClone: true,
      ownerCreatureId: owner.id,
      cloneTicksRemaining: SIM_CONFIG.mutationMitosisDurationTicks,
      x: owner.x + Math.cos(angle) * spawnOffset,
      y: owner.y + Math.sin(angle) * spawnOffset,
      angle: owner.angle,
      vx: owner.vx + Math.cos(angle) * 140,
      vy: owner.vy + Math.sin(angle) * 140,
    });

    this.creatures.push(clone);
    owner.mitosisCooldownTicks = SIM_CONFIG.mutationMitosisCooldownTicks;
    this.emitCue(
      "MITOSIS_SPAWN",
      clone.x,
      clone.y,
      1.0,
      36,
      "#2dd4bf",
      "MITOSIS!"
    );
  }

  private applyDamage(
    target: CreatureEntity,
    rawDamage: number,
    hitPart: ContactPartRef,
    sourceX: number,
    sourceY: number,
    attacker?: CreatureEntity,
    isAoEBlast = false
  ): number {
    if (!target.alive || rawDamage <= 0 || this.testDriveMode) return 0;

    const hookCtx = this.createHookContext();
    let finalDamage = rawDamage;
    if (isAoEBlast) {
      if (target.recentBlastHitTicks > 0) {
        finalDamage *= SIM_CONFIG.aoeBlastDampenFactor;
      }
      target.recentBlastHitTicks = SIM_CONFIG.aoeBlastDampenWindowTicks;
    }
    if (hitPart.kind === "ORGAN" && hitPart.organIndex !== null && hitPart.organId !== null) {
      const organ = target.organs[hitPart.organIndex];
      const plugin = ORGAN_PLUGINS[hitPart.organId];
      if (organ && organ.disabledTicks === 0 && plugin.modifyIncomingDamage) {
        const reduced = plugin.modifyIncomingDamage(
          hookCtx,
          target,
          organ,
          finalDamage,
          sourceX,
          sourceY
        );
        if (reduced < finalDamage) {
          this.emitCue(
            "CHITIN_BLOCK",
            organ.worldX,
            organ.worldY,
            Math.min(1, finalDamage / 25),
            24,
            ORGAN_SPECS.CHITIN_PLATE.accentColor,
            finalDamage >= 10 ? "BLOCKED" : undefined
          );
        }
        finalDamage = reduced;
      }
    }

    const prevHpFrac = target.hp / target.maxHp;
    target.hp = Math.max(0, target.hp - finalDamage);
    target.hitFlashTicks = Math.max(target.hitFlashTicks, 7);
    target.wobbleAmp = Math.min(0.26, target.wobbleAmp + Math.min(0.14, finalDamage * 0.0045));

    if (finalDamage >= 8) {
      this.emitCue(
        "CALLOUT",
        target.x,
        target.y - target.coreRadius - 10,
        Math.min(1.2, finalDamage / 25),
        0,
        finalDamage >= 22 ? "#f97316" : "#f8fafc",
        `-${Math.round(finalDamage)}`
      );
    }

    // MITOSIS_BUD trigger: heavy hit (>=20 dmg) or crossing below 50% HP
    if (
      target.alive &&
      !target.isClone &&
      hasMutation(target, "MITOSIS_BUD") &&
      target.mitosisCooldownTicks === 0 &&
      (finalDamage >= SIM_CONFIG.mutationMitosisHeavyHitThreshold ||
        (prevHpFrac >= 0.5 && target.hp / target.maxHp < 0.5))
    ) {
      this.spawnMitosisClone(target);
    }

    if (target.hp <= 0 && target.alive) {
      target.alive = false;
      this.emitCue("CREATURE_KO", target.x, target.y, 1.35, 85, target.color, "KO!");
      if (!target.isClone) {
        this.hitStopTicks = Math.max(this.hitStopTicks, 5);
      }
    }

    void attacker;
    return finalDamage;
  }

  private triggerChainReaction(
    creature: CreatureEntity,
    originSocket: SocketIndex
  ): void {
    // Strict guard against infinite recursion (depth 0 + 90-tick / 1.5s internal cooldown)
    if (
      this.chainDepth > 0 ||
      !hasMutation(creature, "CHAIN_REACTION") ||
      creature.chainReactionCooldownTicks > 0
    ) {
      return;
    }

    creature.chainReactionCooldownTicks =
      SIM_CONFIG.mutationChainReactionCooldownTicks;
    this.chainDepth++;

    try {
      const hookCtx = this.createHookContext();
      const adjIndices = getAdjacentOrganIndices(creature, originSocket);
      let triggeredAny = false;

      for (let i = 0; i < adjIndices.length; i++) {
        const idx = adjIndices[i];
        const org = creature.organs[idx];
        if (!org || org.disabledTicks > 0) continue;
        const plugin = ORGAN_PLUGINS[org.mount.organId];
        if (plugin.onTickActive) {
          plugin.onTickActive(hookCtx, creature, org, idx, EMPTY_INPUT, true);
          triggeredAny = true;
        }
      }

      if (triggeredAny) {
        this.emitCue(
          "CHAIN_TRIGGER",
          creature.x,
          creature.y,
          1.15,
          56,
          "#f97316",
          "CHAIN!"
        );
      }
    } finally {
      this.chainDepth--;
    }
  }

  private detonateSporeMine(mine: ArenaToyEntity): void {
    if (mine.kind !== "SPORE_MINE" || mine.disabledTicks > 0) return;

    mine.disabledTicks = SIM_CONFIG.sporeMineRespawnTicks;
    mine.flashTicks = 16;

    const radius = SIM_CONFIG.sporeMineExplosionRadius;
    const impulse = SIM_CONFIG.sporeMineExplosionImpulse;
    const damage = SIM_CONFIG.sporeMineExplosionDamage;

    // Blast all nearby creatures
    for (let i = 0; i < this.creatures.length; i++) {
      const target = this.creatures[i];
      if (!target.alive) continue;
      const dx = target.x - mine.x;
      const dy = target.y - mine.y;
      const dist = Math.hypot(dx, dy);
      const effDist = Math.max(0, dist - target.coreRadius);
      if (effDist > radius) continue;

      const falloff = Math.max(0.35, 1 - effDist / (radius * 1.12));
      const nx = dist > 1e-5 ? dx / dist : 1;
      const ny = dist > 1e-5 ? dy / dist : 0;

      this.applyScaledKnockback(
        target,
        nx * impulse * falloff,
        ny * impulse * falloff,
        target.x - nx * target.coreRadius * 0.35,
        target.y - ny * target.coreRadius * 0.35
      );

      const part = findFacingPart(target, mine.x, mine.y);
      this.applyDamage(target, damage * falloff, part, mine.x, mine.y, undefined, true);
    }

    // Pinball impulse onto other nearby Spore Mines!
    for (let i = 0; i < this.arenaToys.length; i++) {
      const other = this.arenaToys[i];
      if (other.id === mine.id || other.isStatic || other.disabledTicks > 0) continue;
      const dx = other.x - mine.x;
      const dy = other.y - mine.y;
      const dist = Math.hypot(dx, dy);
      if (dist > radius * 1.15) continue;
      const nx = dist > 1e-5 ? dx / dist : 1;
      const ny = dist > 1e-5 ? dy / dist : 0;
      applyImpulseToToy(other, nx * impulse * 0.55, ny * impulse * 0.55);
    }

    this.emitCue("MINE_EXPLODE", mine.x, mine.y, 1.35, radius, "#fb923c", "BOOM!");
    if (!this.testDriveMode) {
      this.hitStopTicks = Math.max(this.hitStopTicks, 3);
    }
  }

  private detonateBombGlob(proj: ProjectileEntity): void {
    const radius = proj.explosionRadius ?? SIM_CONFIG.synergyBombExplosionRadius;
    const impulse = SIM_CONFIG.synergyBombExplosionImpulse;
    const damage = SIM_CONFIG.synergyBombExplosionDamage;
    const owner = this.creatures.find((c) => c.id === proj.ownerCreatureId);

    for (let i = 0; i < this.creatures.length; i++) {
      const target = this.creatures[i];
      if (!target.alive || target.id === proj.ownerCreatureId) continue;
      if (target.isClone && target.ownerCreatureId === proj.ownerCreatureId) continue;

      const dx = target.x - proj.x;
      const dy = target.y - proj.y;
      const dist = Math.hypot(dx, dy);
      const effDist = Math.max(0, dist - target.coreRadius);
      if (effDist > radius) continue;

      const falloff = Math.max(0.35, 1 - effDist / (radius * 1.15));
      const nx = dist > 1e-5 ? dx / dist : 1;
      const ny = dist > 1e-5 ? dy / dist : 0;

      this.applyScaledKnockback(
        target,
        nx * impulse * falloff,
        ny * impulse * falloff,
        proj.x,
        proj.y
      );
      const part = findFacingPart(target, proj.x, proj.y);
      this.applyDamage(target, damage * falloff, part, proj.x, proj.y, owner, true);
    }

    // Trigger Spore Mines caught in bomb AoE!
    for (let i = 0; i < this.arenaToys.length; i++) {
      const toy = this.arenaToys[i];
      if (toy.isStatic || toy.disabledTicks > 0) continue;
      const d = Math.hypot(toy.x - proj.x, toy.y - proj.y);
      if (d - toy.radius <= radius) {
        this.detonateSporeMine(toy);
      }
    }

    this.emitCue("BOMB_EXPLODE", proj.x, proj.y, 1.15, radius, "#f97316");
  }

  private createHookContext(): OrganHookContext {
    return {
      creatures: this.creatures,
      arenaToys: this.arenaToys,
      tethers: this.tethers,
      knockbackScalingEnabled: this.physicsOptions.knockbackScalingEnabled ?? true,
      applyDamage: (target, rawDamage, hitPart, sx, sy, attacker, isAoEBlast) =>
        this.applyDamage(target, rawDamage, hitPart, sx, sy, attacker, isAoEBlast),
      applyScaledKnockback: (target, ix, iy, wx, wy) =>
        this.applyScaledKnockback(target, ix, iy, wx, wy),
      healCreature: (target, amount) => this.healCreature(target, amount),
      spawnProjectile: (params) => {
        this.projectiles.push({
          id: this.nextEntityId++,
          hitCreatureIds: [],
          ...params,
        });
      },
      scheduleDelayedFire: (creatureId, organIndex, delayTicks) => {
        this.pendingDelayedFires.push({
          creatureId,
          organIndex,
          fireAtTick: this.tick + delayTicks,
        });
      },
      triggerChainReaction: (creature, originSocket) =>
        this.triggerChainReaction(creature, originSocket),
      emitCue: (kind, x, y, intensity, radius, color, label) =>
        this.emitCue(kind, x, y, intensity, radius, color, label),
      requestHitStop: (ticks) => {
        if (!this.testDriveMode) {
          this.hitStopTicks = Math.max(this.hitStopTicks, ticks);
        }
      },
    };
  }

  addTetherConstraint(params: {
    sourceCreatureId: number;
    sourceSocket: SocketIndex;
    targetCreatureId: number;
    targetToyId?: number;
    restLength?: number;
    stiffness?: number;
    damping?: number;
    ticksRemaining?: number;
  }): TetherConstraint {
    this.tethers = this.tethers.filter(
      (t) =>
        !(
          t.sourceCreatureId === params.sourceCreatureId &&
          t.sourceSocket === params.sourceSocket
        )
    );
    const spec = ORGAN_SPECS.HARPOON_TENDRIL;
    const tether: TetherConstraint = {
      id: this.nextEntityId++,
      sourceCreatureId: params.sourceCreatureId,
      sourceSocket: params.sourceSocket,
      targetCreatureId: params.targetCreatureId,
      targetToyId: params.targetToyId,
      restLength: params.restLength ?? spec.harpoonRestLength ?? 92,
      stiffness: params.stiffness ?? spec.harpoonStiffness ?? 24,
      damping: params.damping ?? spec.harpoonDamping ?? 3.1,
      ticksRemaining: params.ticksRemaining ?? spec.harpoonTetherTicks ?? 150,
    };
    this.tethers.push(tether);
    return tether;
  }

  /**
   * Advances simulation by exactly 1 fixed tick (1/60s, internally 4 substeps at 240Hz).
   */
  step(inputsByCreatureId: Record<number, ControlInput>): SimSnapshot {
    this.tickCues = [];
    this.lastContacts = [];

    if (this.hitStopTicks > 0) {
      this.hitStopTicks--;
      return this.getSnapshot();
    }

    this.tick++;

    // 1. Update shrinking corrosive safe radius
    if (this.enableShrink && !this.testDriveMode) {
      if (this.tick > SIM_CONFIG.shrinkDelayTicks) {
        const elapsed = this.tick - SIM_CONFIG.shrinkDelayTicks;
        const progress = Math.min(1, elapsed / SIM_CONFIG.shrinkDurationTicks);
        this.safeRadius =
          this.safeRadiusStart -
          progress * (this.safeRadiusStart - SIM_CONFIG.safeRadiusMin);
      }
    }

    // 2. Tick Arena Toy respawn timers & pulse animations
    for (let i = 0; i < this.arenaToys.length; i++) {
      const toy = this.arenaToys[i];
      toy.pulsePhase += 0.08;
      if (toy.flashTicks > 0) toy.flashTicks--;
      if (toy.disabledTicks > 0) {
        toy.disabledTicks--;
        if (toy.disabledTicks === 0 && toy.kind === "SPORE_MINE") {
          const maxR = Math.max(45, this.safeRadius - 55);
          const ang = this.prng.range(0, Math.PI * 2);
          const dist = this.prng.range(30, maxR * 0.78);
          respawnArenaToy(toy, Math.cos(ang) * dist, Math.sin(ang) * dist);
        }
      }
    }

    // 3. Tick creature timers, Mitosis clones, Centrifuge Overclock, & active organ triggers
    const hookCtx = this.createHookContext();

    for (let i = 0; i < this.creatures.length; i++) {
      const c = this.creatures[i];
      if (!c.alive) continue;

      if (c.isClone) {
        c.cloneTicksRemaining--;
        const owner = this.creatures.find((o) => o.id === c.ownerCreatureId);
        if (c.cloneTicksRemaining <= 0 || !owner || !owner.alive) {
          c.alive = false;
          continue;
        }
      }

      if (c.hitFlashTicks > 0) c.hitFlashTicks--;
      if (c.chainReactionCooldownTicks > 0) c.chainReactionCooldownTicks--;
      if (c.mitosisCooldownTicks > 0) c.mitosisCooldownTicks--;
      if (c.vampirismSurgeTicks > 0) c.vampirismSurgeTicks--;
      if (c.recentBlastHitTicks > 0) c.recentBlastHitTicks--;

      const speed = Math.hypot(c.vx, c.vy);
      c.wobblePhase += 0.14 + Math.min(0.28, speed * 0.0005);
      c.wobbleAmp = Math.max(0.035, c.wobbleAmp * 0.92);

      // Compute clone homing input automatically if not supplied
      let input = inputsByCreatureId[c.id];
      if (!input) {
        input = c.isClone ? this.computeCloneInput(c) : EMPTY_INPUT;
      }
      c.lastThrottle = Math.max(
        Math.abs(input.throttle),
        Math.hypot(input.moveX, input.moveY)
      );
      c.lastBoost = input.boost;

      // CENTRIFUGE_OVERCLOCK accelerates ALL organ cooldown ticks up to 3x at high spin!
      const cdRate = getCentrifugeCooldownMultiplier(c);

      for (let o = 0; o < c.organs.length; o++) {
        const organ = c.organs[o];
        if (organ.flashTicks > 0) organ.flashTicks--;
        if (organ.synergyCooldownTicks > 0) organ.synergyCooldownTicks--;

        if (organ.cooldownTicks > 0) {
          const fracKey = `${c.id}:${o}`;
          const prevFrac = this.cooldownFractions.get(fracKey) ?? 0;
          const totalDec = prevFrac + cdRate;
          const whole = Math.floor(totalDec);
          this.cooldownFractions.set(fracKey, totalDec - whole);
          organ.cooldownTicks = Math.max(0, organ.cooldownTicks - whole);
        }

        if (organ.disabledTicks > 0) {
          organ.disabledTicks--;
          if (organ.disabledTicks === 0) {
            recomputeMassProperties(c);
          }
          continue;
        }

        // SUPERHEATED_LANCE visual + combat state
        if (organ.mount.organId === "BONE_SPIKE") {
          const hasSuperheat = socketHasSynergy(
            c.activeSynergies,
            organ.mount.socket,
            "SUPERHEATED_LANCE"
          );
          organ.superheated =
            hasSuperheat &&
            (input.boost || speed > SIM_CONFIG.synergySuperheatedSpeedThreshold);
        } else {
          organ.superheated = false;
        }

        const plugin = ORGAN_PLUGINS[organ.mount.organId];
        if (plugin.onTickActive) {
          plugin.onTickActive(hookCtx, c, organ, o, input, false);
        }
      }

      // GRAVITY_STOMACH visual cue when holding Boost
      if (input.boost && hasMutation(c, "GRAVITY_STOMACH") && this.tick % 8 === 0) {
        this.emitCue(
          "GRAVITY_PULL",
          c.x,
          c.y,
          0.75,
          SIM_CONFIG.mutationGravityRadius,
          "#c084fc"
        );
      }
    }

    // 3b. Process deterministic DOUBLE_TAP_REFLEX delayed follow-up shots
    const remainingDelayed: PendingDelayedFire[] = [];
    for (let i = 0; i < this.pendingDelayedFires.length; i++) {
      const df = this.pendingDelayedFires[i];
      if (this.tick >= df.fireAtTick) {
        const c = this.creatures.find((cr) => cr.id === df.creatureId);
        const org = c?.organs[df.organIndex];
        if (c && c.alive && org && org.disabledTicks === 0) {
          const plugin = ORGAN_PLUGINS[org.mount.organId];
          if (plugin.onTickActive) {
            plugin.onTickActive(hookCtx, c, org, df.organIndex, EMPTY_INPUT, true);
          }
        }
      } else {
        remainingDelayed.push(df);
      }
    }
    this.pendingDelayedFires = remainingDelayed;

    // 3c. SLINGSHOT_WHIP check: tethered enemy pulled within Bumper Sac range auto-fires overcharged blast!
    for (let i = 0; i < this.tethers.length; i++) {
      const t = this.tethers[i];
      if (t.ticksRemaining <= 0 || t.targetToyId) continue;
      const src = this.creatures.find((c) => c.id === t.sourceCreatureId);
      const tgt = this.creatures.find((c) => c.id === t.targetCreatureId);
      if (!src || !tgt || !src.alive || !tgt.alive) continue;

      const bumperSocket = getSynergyPartnerSocket(
        src.activeSynergies,
        t.sourceSocket,
        "SLINGSHOT_WHIP"
      );
      if (bumperSocket === null) continue;
      const bumper = src.organs.find((o) => o.mount.socket === bumperSocket);
      if (!bumper || bumper.disabledTicks > 0 || bumper.synergyCooldownTicks > 0) continue;

      const dist = Math.hypot(tgt.x - bumper.worldX, tgt.y - bumper.worldY) - tgt.coreRadius;
      if (dist <= SIM_CONFIG.synergySlingshotRange) {
        bumper.synergyCooldownTicks = SIM_CONFIG.synergySlingshotCooldownTicks;
        fireBumperBlast(hookCtx, src, bumper, {
          overcharged: true,
          freeTrigger: true,
        });
      }
    }

    // 4. Step 240 Hz rigid-body physics substeps (Creatures + Arena Toys + Gravity Stomach + Tethers)
    const physicsResult = stepPhysicsSubsteps(
      this.creatures,
      this.arenaToys,
      this.tethers,
      this.arenaRadius,
      (creature, subDt) => {
        const input =
          inputsByCreatureId[creature.id] ??
          (creature.isClone ? this.computeCloneInput(creature) : EMPTY_INPUT);
        let autoAimAngle: number | undefined;
        if (creature.isPlayer && (input.scheme ?? "DIRECTIONAL") === "DIRECTIONAL") {
          let bestDist: number = SIM_CONFIG.directionalTargetAimMaxDist;
          let bestTarget: CreatureEntity | null = null;
          for (let c = 0; c < this.creatures.length; c++) {
            const other = this.creatures[c];
            if (!other.alive || other.id === creature.id) continue;
            if (other.isClone && other.ownerCreatureId === creature.id) continue;
            const d = Math.hypot(other.x - creature.x, other.y - creature.y);
            if (d < bestDist) {
              bestDist = d;
              bestTarget = other;
            }
          }
          if (bestTarget) {
            autoAimAngle = Math.atan2(bestTarget.y - creature.y, bestTarget.x - creature.x);
          }
        }
        applyCoreControlForces(
          creature,
          input,
          autoAimAngle,
          this.physicsOptions.dragEnabled ?? true
        );
        for (let o = 0; o < creature.organs.length; o++) {
          const organ = creature.organs[o];
          if (organ.disabledTicks > 0) continue;
          const plugin = ORGAN_PLUGINS[organ.mount.organId];
          if (plugin.onSubstepForce) {
            plugin.onSubstepForce(creature, organ, input);
          }
        }

        // GRAVITY_STOMACH: holding Boost emits 220px pull on mines, projectiles, and nearby foes!
        if (input.boost && hasMutation(creature, "GRAVITY_STOMACH")) {
          this.applyGravityStomachForces(creature, subDt);
        }
      },
      this.physicsOptions
    );

    if (physicsResult.maxPenetration > this.maxPenetrationSeen) {
      this.maxPenetrationSeen = physicsResult.maxPenetration;
    }
    this.lastContacts = physicsResult.contacts;

    // 5. Dispatch typed Creature-vs-Creature ContactEvents
    const creatureById = new Map<number, CreatureEntity>();
    for (let i = 0; i < this.creatures.length; i++) {
      creatureById.set(this.creatures[i].id, this.creatures[i]);
    }

    for (let i = 0; i < physicsResult.contacts.length; i++) {
      const ev = physicsResult.contacts[i];
      const bodyA = creatureById.get(ev.bodyAId);
      const bodyB = creatureById.get(ev.bodyBId);
      if (!bodyA || !bodyB || !bodyA.alive || !bodyB.alive) continue;

      const impactWobble = Math.min(0.18, ev.closingSpeed * 0.0005);
      bodyA.wobbleAmp = Math.min(0.26, bodyA.wobbleAmp + impactWobble);
      bodyB.wobbleAmp = Math.min(0.26, bodyB.wobbleAmp + impactWobble);

      if (ev.closingSpeed >= 75) {
        this.emitCue(
          "COLLISION_THUD",
          ev.worldX,
          ev.worldY,
          Math.min(1.25, ev.closingSpeed / 300),
          18
        );
      }

      // BOUNCY_MEMBRANE bonus slam knockback & spin sparks on creature collisions
      if (ev.closingSpeed >= 100) {
        if (hasMutation(bodyA, "BOUNCY_MEMBRANE")) {
          this.applyScaledKnockback(
            bodyB,
            ev.normalX * SIM_CONFIG.mutationBouncySlamImpulse,
            ev.normalY * SIM_CONFIG.mutationBouncySlamImpulse,
            ev.worldX,
            ev.worldY
          );
          this.emitCue("BUMPER_BOING", ev.worldX, ev.worldY, 0.85, 36, "#fbbf24");
        }
        if (hasMutation(bodyB, "BOUNCY_MEMBRANE")) {
          this.applyScaledKnockback(
            bodyA,
            -ev.normalX * SIM_CONFIG.mutationBouncySlamImpulse,
            -ev.normalY * SIM_CONFIG.mutationBouncySlamImpulse,
            ev.worldX,
            ev.worldY
          );
          this.emitCue("BUMPER_BOING", ev.worldX, ev.worldY, 0.85, 36, "#fbbf24");
        }
      }

      // Passive high-speed ramming damage + KINETIC_VAMPIRISM
      if (ev.closingSpeed >= SIM_CONFIG.passiveImpactDamageThreshold) {
        const excess = ev.closingSpeed - SIM_CONFIG.passiveImpactDamageThreshold;
        const baseDmg = excess * SIM_CONFIG.passiveImpactDamageScale;
        const massRatioAtoB = bodyA.totalMass / (bodyA.totalMass + bodyB.totalMass);
        const dmgToB = this.applyDamage(
          bodyB,
          baseDmg * massRatioAtoB * 1.45,
          ev.partB,
          ev.worldX,
          ev.worldY,
          bodyA
        );
        const dmgToA = this.applyDamage(
          bodyA,
          baseDmg * (1 - massRatioAtoB) * 1.45,
          ev.partA,
          ev.worldX,
          ev.worldY,
          bodyB
        );
        if (dmgToB > 0) this.applyKineticVampirism(bodyA, ev.closingSpeed, dmgToB);
        if (dmgToA > 0) this.applyKineticVampirism(bodyB, ev.closingSpeed, dmgToA);
      }

      // Organ A hook
      if (ev.partA.kind === "ORGAN" && ev.partA.organIndex !== null && ev.partA.organId !== null) {
        const organA = bodyA.organs[ev.partA.organIndex];
        const pluginA = ORGAN_PLUGINS[ev.partA.organId];
        if (organA && organA.disabledTicks === 0 && pluginA.onContact) {
          const prevHp = bodyB.hp;
          pluginA.onContact(hookCtx, bodyA, organA, bodyB, ev.partB, ev, ev.normalX, ev.normalY);
          const dealt = Math.max(0, prevHp - bodyB.hp);
          if (dealt > 0) this.applyKineticVampirism(bodyA, ev.closingSpeed, dealt);
        }
      }

      // Organ B hook
      if (
        bodyA.alive &&
        bodyB.alive &&
        ev.partB.kind === "ORGAN" &&
        ev.partB.organIndex !== null &&
        ev.partB.organId !== null
      ) {
        const organB = bodyB.organs[ev.partB.organIndex];
        const pluginB = ORGAN_PLUGINS[ev.partB.organId];
        if (organB && organB.disabledTicks === 0 && pluginB.onContact) {
          const prevHp = bodyA.hp;
          pluginB.onContact(
            hookCtx,
            bodyB,
            organB,
            bodyA,
            ev.partA,
            ev,
            -ev.normalX,
            -ev.normalY
          );
          const dealt = Math.max(0, prevHp - bodyA.hp);
          if (dealt > 0) this.applyKineticVampirism(bodyB, ev.closingSpeed, dealt);
        }
      }
    }

    // 5b. Dispatch Arena Toy Contact Events (Spore Mine detonation & Coral Pillar pinball bounce)
    for (let i = 0; i < physicsResult.toyContacts.length; i++) {
      const tc = physicsResult.toyContacts[i];
      const toy = this.arenaToys.find((t) => t.id === tc.toyId);
      if (!toy || toy.disabledTicks > 0) continue;

      if (toy.kind === "CORAL_PILLAR") {
        toy.flashTicks = 10;
        if (tc.closingSpeed > 65) {
          this.emitCue(
            "CORAL_BOUNCE",
            tc.worldX,
            tc.worldY,
            Math.min(1.2, tc.closingSpeed / 240),
            44,
            "#f472b6"
          );
        }
      } else if (toy.kind === "SPORE_MINE") {
        toy.flashTicks = 8;
        if (tc.closingSpeed >= SIM_CONFIG.sporeMineTriggerSpeed) {
          this.detonateSporeMine(toy);
        } else if (tc.closingSpeed > 55) {
          this.emitCue("BUMPER_BOING", tc.worldX, tc.worldY, 0.65, 24, "#fb923c");
        }
      }
    }

    // 6. Update & collide projectiles (vs Creatures AND Arena Toys)
    this.stepProjectilesAndCollisions();

    // 7. Tick tether lifetimes
    const activeTethers: TetherConstraint[] = [];
    for (let i = 0; i < this.tethers.length; i++) {
      const t = this.tethers[i];
      t.ticksRemaining--;
      const src = creatureById.get(t.sourceCreatureId);
      if (t.ticksRemaining <= 0 || !src || !src.alive) continue;

      if (t.targetToyId && t.targetToyId > 0) {
        const toy = this.arenaToys.find((at) => at.id === t.targetToyId);
        if (toy && toy.disabledTicks === 0) activeTethers.push(t);
      } else {
        const tgt = creatureById.get(t.targetCreatureId);
        if (tgt && tgt.alive) activeTethers.push(t);
      }
    }
    this.tethers = activeTethers;

    // 8. Corrosive Abyss Rim damage (respecting RIM_WALKER -65% damage!)
    const corrosiveEnabled = this.physicsOptions.corrosiveRimEnabled ?? !this.testDriveMode;
    for (let i = 0; i < this.creatures.length; i++) {
      const c = this.creatures[i];
      if (!c.alive) continue;
      const distFromCenter = Math.hypot(c.x, c.y);
      c.inCorrosiveRim = distFromCenter > this.safeRadius;
      if (corrosiveEnabled && c.inCorrosiveRim) {
        const depthFactor = 1 + Math.min(1.5, (distFromCenter - this.safeRadius) / 140);
        const rimMult = hasMutation(c, "RIM_WALKER")
          ? SIM_CONFIG.mutationRimWalkerDamageMult
          : 1;
        const dmg = SIM_CONFIG.corrosiveDps * SIM_CONFIG.dt * depthFactor * rimMult;
        this.applyDamage(
          c,
          dmg,
          { kind: "CORE", organIndex: null, organId: null },
          c.x,
          c.y
        );
        if (this.tick % 10 === 0) {
          this.emitCue("CORROSIVE_TICK", c.x, c.y, 0.55, c.coreRadius, "#f43f5e");
        }
      }
    }

    // 9. Check match victory condition (ignoring temporary Mitosis clones!)
    const nonClones = this.creatures.filter((c) => !c.isClone);
    if (!this.testDriveMode && this.winnerId === null && nonClones.length > 1) {
      const aliveList = nonClones.filter((c) => c.alive);
      if (aliveList.length === 1) {
        this.winnerId = aliveList[0].blueprintId;
      } else if (aliveList.length === 0) {
        this.winnerId = "DRAW";
      } else if (this.tick >= SIM_CONFIG.maxMatchTicks) {
        aliveList.sort((a, b) => {
          if (Math.abs(b.hp - a.hp) > 0.01) return b.hp - a.hp;
          return Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y);
        });
        this.winnerId = aliveList[0].blueprintId;
      }
    }

    return this.getSnapshot();
  }

  private applyKineticVampirism(
    attacker: CreatureEntity,
    closingSpeed: number,
    damageDealt: number
  ): void {
    if (
      !attacker.alive ||
      !hasMutation(attacker, "KINETIC_VAMPIRISM") ||
      closingSpeed <= SIM_CONFIG.mutationVampirismSpeedThreshold
    ) {
      return;
    }
    const heal = damageDealt * SIM_CONFIG.mutationVampirismHealFrac;
    this.healCreature(attacker, heal);
    attacker.vampirismSurgeTicks = SIM_CONFIG.mutationVampirismSurgeTicks;
    if (heal >= 2) {
      this.emitCue(
        "VAMPIRISM_HEAL",
        attacker.x,
        attacker.y,
        0.75,
        28,
        "#fb7185",
        `+${Math.round(heal)} HP`
      );
    }
  }

  private applyGravityStomachForces(creature: CreatureEntity, subDt: number): void {
    const rMax = SIM_CONFIG.mutationGravityRadius;

    // Pull nearby enemy creatures subtly inward
    for (let i = 0; i < this.creatures.length; i++) {
      const other = this.creatures[i];
      if (!other.alive || other.id === creature.id) continue;
      if (other.isClone && other.ownerCreatureId === creature.id) continue;
      const dx = creature.x - other.x;
      const dy = creature.y - other.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 36 && dist <= rMax) {
        const pull = SIM_CONFIG.mutationGravityForceCreatures * (1 - dist / (rMax * 1.15));
        applyForceAtWorldPoint(other, (dx / dist) * pull, (dy / dist) * pull, other.x, other.y);
      }
    }

    // Slurp Spore Mines strongly inward so you can whip them back out!
    for (let i = 0; i < this.arenaToys.length; i++) {
      const toy = this.arenaToys[i];
      if (toy.isStatic || toy.disabledTicks > 0) continue;
      const dx = creature.x - toy.x;
      const dy = creature.y - toy.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 28 && dist <= rMax * 1.15) {
        const pull = SIM_CONFIG.mutationGravityForceMines * (1 - dist / (rMax * 1.25));
        applyForceToToy(toy, (dx / dist) * pull, (dy / dist) * pull);
      }
    }

    // Bend nearby enemy projectiles into orbit/pull
    for (let i = 0; i < this.projectiles.length; i++) {
      const p = this.projectiles[i];
      if (p.ownerCreatureId === creature.id) continue;
      const dx = creature.x - p.x;
      const dy = creature.y - p.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 20 && dist <= rMax) {
        const accel = SIM_CONFIG.mutationGravityForceProjectiles;
        applyForceToProjectile(p, (dx / dist) * accel, (dy / dist) * accel, subDt);
      }
    }
  }

  private computeCloneInput(clone: CreatureEntity): ControlInput {
    let target: CreatureEntity | null = null;
    let bestD = Infinity;
    for (let i = 0; i < this.creatures.length; i++) {
      const c = this.creatures[i];
      if (!c.alive || c.id === clone.id || c.id === clone.ownerCreatureId || c.isClone) {
        continue;
      }
      const d = Math.hypot(c.x - clone.x, c.y - clone.y);
      if (d < bestD) {
        bestD = d;
        target = c;
      }
    }
    if (!target) return EMPTY_INPUT;
    const dx = target.x - clone.x;
    const dy = target.y - clone.y;
    const dist = Math.hypot(dx, dy) || 1;
    let diff = Math.atan2(dy, dx) - clone.angle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    return {
      moveX: dx / dist,
      moveY: dy / dist,
      throttle: 1,
      turn: 0,
      boost: bestD < 160,
      firePrimary: Math.abs(diff) < 0.35 && bestD < 260,
      scheme: "DIRECTIONAL",
    };
  }

  private stepProjectilesAndCollisions(): void {
    advanceProjectilePositions(this.projectiles, SIM_CONFIG.dt);

    const surviving: ProjectileEntity[] = [];
    for (let i = 0; i < this.projectiles.length; i++) {
      const p = this.projectiles[i];
      p.ticksRemaining--;
      if (p.ticksRemaining <= 0) {
        if (p.kind === "BOMB_GLOB") {
          this.detonateBombGlob(p);
        }
        continue;
      }

      let consumed = false;

      // 1. Check collision against Arena Toys (Spore Mines & Bouncy Coral Pillars!)
      for (let t = 0; t < this.arenaToys.length; t++) {
        const toy = this.arenaToys[t];
        if (toy.disabledTicks > 0) continue;
        const dx = p.x - toy.x;
        const dy = p.y - toy.y;
        const minDist = p.radius + toy.radius;
        if (dx * dx + dy * dy <= minDist * minDist) {
          const dist = Math.hypot(dx, dy) || 1;
          const nx = dx / dist;
          const ny = dy / dist;

          if (toy.kind === "CORAL_PILLAR") {
            // Projectiles ricochet wildly off Bouncy Coral Pillars!
            bounceProjectileOffToy(p, toy, nx, ny);
            toy.flashTicks = 8;
            this.emitCue("CORAL_BOUNCE", p.x, p.y, 0.7, 28, "#f472b6");
          } else if (toy.kind === "SPORE_MINE") {
            if (p.kind === "HARPOON" && p.sourceSocket !== undefined) {
              // Harpoon latches onto Spore Mine so you can WHIP IT into enemies!
              this.addTetherConstraint({
                sourceCreatureId: p.ownerCreatureId,
                sourceSocket: p.sourceSocket,
                targetCreatureId: 0,
                targetToyId: toy.id,
              });
              this.emitCue(
                "HARPOON_LATCH",
                toy.x,
                toy.y,
                1.0,
                32,
                "#2dd4bf",
                "MINE LATCH!"
              );
              consumed = true;
            } else {
              // Acid / Bomb / Siege shots detonate Spore Mines immediately!
              this.detonateSporeMine(toy);
              if (p.kind === "BOMB_GLOB") this.detonateBombGlob(p);
              consumed = true;
            }
          }
          break;
        }
      }

      if (consumed) continue;

      // 2. Check collision against enemy Creatures
      const owner = this.creatures.find((c) => c.id === p.ownerCreatureId);
      for (let c = 0; c < this.creatures.length; c++) {
        const target = this.creatures[c];
        if (!target.alive || target.id === p.ownerCreatureId) continue;
        if (target.isClone && target.ownerCreatureId === p.ownerCreatureId) continue;
        if (p.hitCreatureIds?.includes(target.id)) continue;

        let hitPart: ContactPartRef | null = null;
        for (let o = 0; o < target.organs.length; o++) {
          const org = target.organs[o];
          if (org.disabledTicks > 0) continue;
          const d = Math.hypot(p.x - org.worldX, p.y - org.worldY);
          if (d <= p.radius + org.radius) {
            hitPart = {
              kind: "ORGAN",
              organIndex: o,
              organId: org.mount.organId,
            };
            break;
          }
        }
        if (!hitPart) {
          const dCore = Math.hypot(p.x - target.x, p.y - target.y);
          if (dCore <= p.radius + target.coreRadius) {
            hitPart = { kind: "CORE", organIndex: null, organId: null };
          }
        }

        if (hitPart) {
          const pSpeed = Math.hypot(p.vx, p.vy) || 1;
          const dirX = p.vx / pSpeed;
          const dirY = p.vy / pSpeed;

          this.applyScaledKnockback(
            target,
            dirX * p.knockback,
            dirY * p.knockback,
            p.x,
            p.y
          );
          this.applyDamage(target, p.damage, hitPart, p.x, p.y, owner);
          p.hitCreatureIds?.push(target.id);

          if (p.kind === "BOMB_GLOB") {
            this.detonateBombGlob(p);
            consumed = true;
          } else if (p.kind === "SIEGE_SLUG") {
            this.emitCue("SIEGE_HIT", p.x, p.y, 1.15, 34, "#a3e635");
            if (p.pierceRemaining && p.pierceRemaining > 1) {
              p.pierceRemaining--;
            } else {
              consumed = true;
            }
          } else if (p.kind === "ACID_GLOB") {
            this.emitCue(
              "ACID_HIT",
              p.x,
              p.y,
              0.9,
              24,
              ORGAN_SPECS.RECOIL_SPITTER.accentColor
            );
            consumed = true;
          } else if (p.kind === "HARPOON" && p.sourceSocket !== undefined) {
            this.addTetherConstraint({
              sourceCreatureId: p.ownerCreatureId,
              sourceSocket: p.sourceSocket,
              targetCreatureId: target.id,
            });
            this.emitCue(
              "HARPOON_LATCH",
              p.x,
              p.y,
              1.0,
              28,
              ORGAN_SPECS.HARPOON_TENDRIL.accentColor,
              "WHIP!"
            );
            consumed = true;
          }
          break;
        }
      }

      if (!consumed && Math.hypot(p.x, p.y) <= this.arenaRadius + 180) {
        surviving.push(p);
      }
    }

    this.projectiles = surviving;
  }

  /**
   * Returns a read-only deep-cloned snapshot for stateless renderer, audio, and determinism checks.
   */
  getSnapshot(): SimSnapshot {
    return {
      tick: this.tick,
      seed: this.seed,
      arenaRadius: this.arenaRadius,
      safeRadius: this.safeRadius,
      creatures: this.creatures.map((c) => ({
        ...c,
        mutations: c.mutations.slice(),
        activeSynergies: c.activeSynergies.map((s) => ({ ...s })),
        organs: c.organs.map((o) => ({ ...o, mount: { ...o.mount } })),
      })),
      arenaToys: this.arenaToys.map((t) => ({ ...t })),
      projectiles: this.projectiles.map((p) => ({
        ...p,
        hitCreatureIds: p.hitCreatureIds?.slice(),
      })),
      tethers: this.tethers.map((t) => ({ ...t })),
      winnerId: this.winnerId,
      hitStopTicks: this.hitStopTicks,
      cues: this.tickCues.map((cue) => ({ ...cue })),
      maxPenetrationSeen: this.maxPenetrationSeen,
    };
  }
}
