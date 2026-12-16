import { ORGAN_SPECS, SIM_CONFIG } from "../config.ts";
import { ORGAN_PLUGINS, type OrganHookContext } from "./organs.ts";
import {
  advanceProjectilePositions,
  applyCoreControlForces,
  applyImpulseAtWorldPoint,
  createCreatureEntity,
  recomputeMassProperties,
  stepPhysicsSubsteps,
} from "./physics.ts";
import { SeededPRNG } from "./prng.ts";
import type {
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
  physicsOptions?: PhysicsStepOptions;
  testDriveMode?: boolean;
}

export const EMPTY_INPUT: ControlInput = {
  throttle: 0,
  turn: 0,
  boost: false,
  firePrimary: false,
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
  readonly testDriveMode: boolean;
  physicsOptions: PhysicsStepOptions;

  tick = 0;
  safeRadius: number;
  creatures: CreatureEntity[] = [];
  projectiles: ProjectileEntity[] = [];
  tethers: TetherConstraint[] = [];
  winnerId: string | null = null;
  hitStopTicks = 0;
  maxPenetrationSeen = 0;

  private nextEntityId = 1;
  private nextCueId = 1;
  private tickCues: SimEventCue[] = [];
  private lastContacts: ContactEvent[] = [];

  constructor(spawns: CreatureSpawnSpec[], options: ArenaInitOptions) {
    this.seed = (options.seed >>> 0) || 1;
    this.prng = new SeededPRNG(this.seed);
    this.arenaRadius = options.arenaRadius ?? SIM_CONFIG.arenaRadius;
    this.safeRadiusStart =
      options.safeRadiusStart ?? Math.min(this.arenaRadius - 30, SIM_CONFIG.safeRadiusStart);
    this.safeRadius = this.safeRadiusStart;
    this.enableShrink = options.enableShrink ?? true;
    this.testDriveMode = options.testDriveMode ?? false;
    this.physicsOptions = { ...options.physicsOptions };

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
    color?: string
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
    });
  }

  private applyDamage(
    target: CreatureEntity,
    rawDamage: number,
    hitPart: ContactPartRef,
    sourceX: number,
    sourceY: number
  ): number {
    if (!target.alive || rawDamage <= 0 || this.testDriveMode) return 0;

    let finalDamage = rawDamage;
    if (hitPart.kind === "ORGAN" && hitPart.organIndex !== null && hitPart.organId !== null) {
      const organ = target.organs[hitPart.organIndex];
      const plugin = ORGAN_PLUGINS[hitPart.organId];
      if (organ && organ.disabledTicks === 0 && plugin.modifyIncomingDamage) {
        const reduced = plugin.modifyIncomingDamage(target, organ, finalDamage);
        if (reduced < finalDamage) {
          this.emitCue(
            "CHITIN_BLOCK",
            organ.worldX,
            organ.worldY,
            Math.min(1, finalDamage / 25),
            20,
            ORGAN_SPECS.CHITIN_PLATE.accentColor
          );
        }
        finalDamage = reduced;
      }
    }

    target.hp = Math.max(0, target.hp - finalDamage);
    target.hitFlashTicks = Math.max(target.hitFlashTicks, 7);
    target.wobbleAmp = Math.min(0.24, target.wobbleAmp + Math.min(0.12, finalDamage * 0.004));

    if (target.hp <= 0 && target.alive) {
      target.alive = false;
      this.emitCue("CREATURE_KO", target.x, target.y, 1.2, 65, target.color);
      this.hitStopTicks = Math.max(this.hitStopTicks, 5);
    }

    void sourceX;
    void sourceY;
    return finalDamage;
  }

  private createHookContext(): OrganHookContext {
    return {
      creatures: this.creatures,
      applyDamage: (target, rawDamage, hitPart, sx, sy) =>
        this.applyDamage(target, rawDamage, hitPart, sx, sy),
      spawnProjectile: (params) => {
        this.projectiles.push({
          id: this.nextEntityId++,
          ...params,
        });
      },
      emitCue: (kind, x, y, intensity, radius, color) =>
        this.emitCue(kind, x, y, intensity, radius, color),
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
    restLength?: number;
    stiffness?: number;
    damping?: number;
    ticksRemaining?: number;
  }): TetherConstraint {
    // Replace existing tether from the same socket so a single harpoon cannot stack infinite springs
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
      restLength: params.restLength ?? spec.harpoonRestLength ?? 92,
      stiffness: params.stiffness ?? spec.harpoonStiffness ?? 18,
      damping: params.damping ?? spec.harpoonDamping ?? 2.8,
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

    // Hit-stop freezes combat kinematics briefly for crisp tactile impact feel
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

    // 2. Tick timers & active organ triggers (60 Hz)
    const hookCtx = this.createHookContext();

    for (let i = 0; i < this.creatures.length; i++) {
      const c = this.creatures[i];
      if (!c.alive) continue;

      if (c.hitFlashTicks > 0) c.hitFlashTicks--;
      c.wobblePhase += 0.14 + Math.min(0.25, Math.hypot(c.vx, c.vy) * 0.0005);
      c.wobbleAmp = Math.max(0.035, c.wobbleAmp * 0.92);

      const input = inputsByCreatureId[c.id] ?? EMPTY_INPUT;
      c.lastThrottle = input.throttle;
      c.lastBoost = input.boost;

      for (let o = 0; o < c.organs.length; o++) {
        const organ = c.organs[o];
        if (organ.cooldownTicks > 0) organ.cooldownTicks--;
        if (organ.flashTicks > 0) organ.flashTicks--;
        if (organ.disabledTicks > 0) {
          organ.disabledTicks--;
          if (organ.disabledTicks === 0) {
            // Volatile Blister finished regrowing -> restore composite mass/inertia
            recomputeMassProperties(c);
          }
          continue;
        }

        const plugin = ORGAN_PLUGINS[organ.mount.organId];
        if (plugin.onTickActive) {
          plugin.onTickActive(hookCtx, c, organ, input);
        }
      }
    }

    // 3. Step 240 Hz rigid-body physics substeps
    const physicsResult = stepPhysicsSubsteps(
      this.creatures,
      this.tethers,
      this.arenaRadius,
      (creature) => {
        const input = inputsByCreatureId[creature.id] ?? EMPTY_INPUT;
        applyCoreControlForces(creature, input);
        for (let o = 0; o < creature.organs.length; o++) {
          const organ = creature.organs[o];
          if (organ.disabledTicks > 0) continue;
          const plugin = ORGAN_PLUGINS[organ.mount.organId];
          if (plugin.onSubstepForce) {
            plugin.onSubstepForce(creature, organ, input);
          }
        }
      },
      this.physicsOptions
    );

    if (physicsResult.maxPenetration > this.maxPenetrationSeen) {
      this.maxPenetrationSeen = physicsResult.maxPenetration;
    }
    this.lastContacts = physicsResult.contacts;

    // 4. Dispatch typed ContactEvents to organ onContact hooks (post-impulse resolution)
    const creatureById = new Map<number, CreatureEntity>();
    for (let i = 0; i < this.creatures.length; i++) {
      creatureById.set(this.creatures[i].id, this.creatures[i]);
    }

    for (let i = 0; i < physicsResult.contacts.length; i++) {
      const ev = physicsResult.contacts[i];
      const bodyA = creatureById.get(ev.bodyAId);
      const bodyB = creatureById.get(ev.bodyBId);
      if (!bodyA || !bodyB || !bodyA.alive || !bodyB.alive) continue;

      // Wobble membranes on impact
      const impactWobble = Math.min(0.16, ev.closingSpeed * 0.00045);
      bodyA.wobbleAmp = Math.min(0.24, bodyA.wobbleAmp + impactWobble);
      bodyB.wobbleAmp = Math.min(0.24, bodyB.wobbleAmp + impactWobble);

      if (ev.closingSpeed >= 75) {
        this.emitCue(
          "COLLISION_THUD",
          ev.worldX,
          ev.worldY,
          Math.min(1.2, ev.closingSpeed / 320),
          16
        );
      }

      // Passive high-speed ramming damage (mild, rewards heavy momentum)
      if (ev.closingSpeed >= SIM_CONFIG.passiveImpactDamageThreshold) {
        const excess = ev.closingSpeed - SIM_CONFIG.passiveImpactDamageThreshold;
        const baseDmg = excess * SIM_CONFIG.passiveImpactDamageScale;
        const massRatioAtoB = bodyA.totalMass / (bodyA.totalMass + bodyB.totalMass);
        this.applyDamage(bodyB, baseDmg * massRatioAtoB * 1.4, ev.partB, ev.worldX, ev.worldY);
        this.applyDamage(bodyA, baseDmg * (1 - massRatioAtoB) * 1.4, ev.partA, ev.worldX, ev.worldY);
      }

      // Organ A hook (normal points A -> B)
      if (ev.partA.kind === "ORGAN" && ev.partA.organIndex !== null && ev.partA.organId !== null) {
        const organA = bodyA.organs[ev.partA.organIndex];
        const pluginA = ORGAN_PLUGINS[ev.partA.organId];
        if (organA && organA.disabledTicks === 0 && pluginA.onContact) {
          pluginA.onContact(
            hookCtx,
            bodyA,
            organA,
            bodyB,
            ev.partB,
            ev,
            ev.normalX,
            ev.normalY
          );
        }
      }

      // Organ B hook (outward normal from B -> A is -ev.normal)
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
        }
      }
    }

    // 5. Update & collide projectiles
    this.stepProjectilesAndCollisions();

    // 6. Tick tether lifetimes
    const activeTethers: TetherConstraint[] = [];
    for (let i = 0; i < this.tethers.length; i++) {
      const t = this.tethers[i];
      t.ticksRemaining--;
      const src = creatureById.get(t.sourceCreatureId);
      const tgt = creatureById.get(t.targetCreatureId);
      if (t.ticksRemaining > 0 && src && tgt && src.alive && tgt.alive) {
        activeTethers.push(t);
      }
    }
    this.tethers = activeTethers;

    // 7. Corrosive Abyss Rim damage
    const corrosiveEnabled = this.physicsOptions.corrosiveRimEnabled ?? !this.testDriveMode;
    for (let i = 0; i < this.creatures.length; i++) {
      const c = this.creatures[i];
      if (!c.alive) continue;
      const distFromCenter = Math.hypot(c.x, c.y);
      c.inCorrosiveRim = distFromCenter > this.safeRadius;
      if (corrosiveEnabled && c.inCorrosiveRim) {
        const depthFactor = 1 + Math.min(1.5, (distFromCenter - this.safeRadius) / 140);
        const dmg = SIM_CONFIG.corrosiveDps * SIM_CONFIG.dt * depthFactor;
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

    // 8. Check match victory condition
    if (!this.testDriveMode && this.winnerId === null && this.creatures.length > 1) {
      const aliveList = this.creatures.filter((c) => c.alive);
      if (aliveList.length === 1) {
        this.winnerId = aliveList[0].blueprintId;
      } else if (aliveList.length === 0) {
        this.winnerId = "DRAW";
      } else if (this.tick >= SIM_CONFIG.maxMatchTicks) {
        // Tie-break by highest remaining HP, then closest to center
        aliveList.sort((a, b) => {
          if (Math.abs(b.hp - a.hp) > 0.01) return b.hp - a.hp;
          return Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y);
        });
        this.winnerId = aliveList[0].blueprintId;
      }
    }

    return this.getSnapshot();
  }

  private stepProjectilesAndCollisions(): void {
    advanceProjectilePositions(this.projectiles, SIM_CONFIG.dt);

    const surviving: ProjectileEntity[] = [];
    for (let i = 0; i < this.projectiles.length; i++) {
      const p = this.projectiles[i];
      p.ticksRemaining--;
      if (p.ticksRemaining <= 0) continue;

      let hit = false;
      for (let c = 0; c < this.creatures.length; c++) {
        const target = this.creatures[c];
        if (!target.alive || target.id === p.ownerCreatureId) continue;

        // Check organs first (so Chitin Plate intercepts hits cleanly!), then core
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
          hit = true;
          const pSpeed = Math.hypot(p.vx, p.vy) || 1;
          const dirX = p.vx / pSpeed;
          const dirY = p.vy / pSpeed;

          applyImpulseAtWorldPoint(
            target,
            dirX * p.knockback,
            dirY * p.knockback,
            p.x,
            p.y
          );
          this.applyDamage(target, p.damage, hitPart, p.x, p.y);

          if (p.kind === "ACID_GLOB") {
            this.emitCue(
              "ACID_HIT",
              p.x,
              p.y,
              0.85,
              22,
              ORGAN_SPECS.RECOIL_SPITTER.accentColor
            );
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
              0.95,
              24,
              ORGAN_SPECS.HARPOON_TENDRIL.accentColor
            );
          }
          break;
        }
      }

      if (!hit && Math.hypot(p.x, p.y) <= this.arenaRadius + 160) {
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
        organs: c.organs.map((o) => ({ ...o, mount: { ...o.mount } })),
      })),
      projectiles: this.projectiles.map((p) => ({ ...p })),
      tethers: this.tethers.map((t) => ({ ...t })),
      winnerId: this.winnerId,
      hitStopTicks: this.hitStopTicks,
      cues: this.tickCues.map((cue) => ({ ...cue })),
      maxPenetrationSeen: this.maxPenetrationSeen,
    };
  }
}
