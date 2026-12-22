import { ALL_ORGAN_IDS, CORE_BODY_PLANS, ORGAN_SPECS, SIM_CONFIG, SYNERGY_SPECS } from "../config.ts";
import { areCreaturesAllied } from "./gameModes.ts";
import {
  getCooldownSpeedMultiplier,
  getCreatureDamageMultiplier,
  getLowHpKnockbackMultiplier,
  hasMutation,
} from "./mutations.ts";
import {
  ORGAN_PLUGINS,
  buildAttachedNode,
  computeTotalBiomass,
  findFacingPart,
  fireBumperBlast,
  generateNextNodeId,
  getAdjacentOrganIndices,
  getDescendantNodeIds,
  isAngleInNautilusRearArc,
  snapOrganToSurface,
  type OrganHookContext,
} from "./organs.ts";
import {
  advanceProjectilePositions,
  applyCoreControlForces,
  applyFluidDragToProjectile,
  applyForceAtWorldPoint,
  applyForceToProjectile,
  applyForceToScrap,
  applyForceToToy,
  applyImpulseAtWorldPoint,
  applyImpulseToToy,
  bounceProjectileOffToy,
  createArenaToyEntity,
  createCreatureEntity,
  createEdibleScrapEntity,
  recomputeCreatureSynergies,
  recomputeMassProperties,
  respawnArenaToy,
  stepPhysicsSubsteps,
  syncOrganWorldTransforms,
  wrapAngleRad,
} from "./physics.ts";
import { ARENA_MAPS, type ArenaMapSpec } from "./maps.ts";
import { SeededPRNG } from "./prng.ts";
import { getSynergyPartnerNodeId, nodeHasSynergy } from "./synergies.ts";
import type {
  ArenaMapId,
  ArenaToyEntity,
  BiomassBloomEntity,
  ContactEvent,
  ContactPartRef,
  ControlInput,
  CreatureBlueprint,
  CreatureEntity,
  CreatureMatchStats,
  EdibleScrapEntity,
  ElectricArcVisual,
  InkCloudEntity,
  MountedOrganState,
  OrganId,
  PhysicsStepOptions,
  ProjectileEntity,
  SimEventCue,
  SimEventCueKind,
  SimSnapshot,
  SynergyId,
  TetherConstraint,
} from "./types.ts";

export interface CreatureSpawnSpec {
  blueprint: CreatureBlueprint;
  isPlayer: boolean;
  isHuman?: boolean;
  peerId?: string;
  teamId?: number;
  isBoss?: boolean;
  bossScale?: number;
  maxHpOverride?: number;
  coreMassOverride?: number;
  x?: number;
  y?: number;
  angle?: number;
  vx?: number;
  vy?: number;
  angularVelocity?: number;
}

export interface ArenaInitOptions {
  seed: number;
  mapId?: ArenaMapId;
  arenaRadius?: number;
  currentStartRadius?: number;
  enableArenaToys?: boolean;
  enableBlooms?: boolean;
  liveGraftEnabled?: boolean;
  liveGraftBiomassCap?: number;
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
  scheme: "MOUSE_AIM",
};

/**
 * Pure deterministic fixed-timestep Open-Water Arena Simulation (60 Hz ticks, 240 Hz substeps).
 * Zero DOM, Canvas, Audio, Math.random(), or Date.now() imports.
 */
export class ArenaSimulation {
  readonly seed: number;
  readonly prng: SeededPRNG;
  readonly mapId: ArenaMapId;
  readonly mapSpec: ArenaMapSpec;
  readonly arenaRadius: number;
  currentStartRadius: number;
  suddenDeathActive = false;
  readonly enableArenaToys: boolean;
  readonly enableBlooms: boolean;
  readonly liveGraftEnabled: boolean;
  readonly liveGraftBiomassCap: number;
  readonly testDriveMode: boolean;
  physicsOptions: PhysicsStepOptions;

  tick = 0;
  creatures: CreatureEntity[] = [];
  arenaToys: ArenaToyEntity[] = [];
  edibleScrap: EdibleScrapEntity[] = [];
  biomassBlooms: BiomassBloomEntity[] = [];
  inkClouds: InkCloudEntity[] = [];
  electricArcs: ElectricArcVisual[] = [];
  projectiles: ProjectileEntity[] = [];
  tethers: TetherConstraint[] = [];
  winnerId: string | null = null;
  winnerTeamId: number | null = null;
  hitStopTicks = 0;
  maxPenetrationSeen = 0;

  private nextEntityId = 1;
  private nextCueId = 1;
  private bossVoltaicTimerTicks = 0;
  private tickCues: SimEventCue[] = [];
  private lastContacts: ContactEvent[] = [];
  private pendingDelayedFires: PendingDelayedFire[] = [];
  private chainDepth = 0;
  private cooldownFractions = new Map<string, number>();
  private apexBloomSpawned = false;
  private eliminationOrder: string[] = [];
  private pendingForfeits: number[] = [];
  private playerDamageByEnemyOrgan: Partial<Record<OrganId, number>> = {};
  private damageByEnemyOrganByCreature: Record<number, Partial<Record<OrganId, number>>> = {};
  private matchStatsByCreatureId: Record<number, CreatureMatchStats> = {};
  private wakeNodes: Array<{
    ownerId: number;
    x: number;
    y: number;
    vx: number;
    vy: number;
    ticksRemaining: number;
  }> = [];

  constructor(spawns: CreatureSpawnSpec[], options: ArenaInitOptions) {
    this.seed = (options.seed >>> 0) || 1;
    this.prng = new SeededPRNG(this.seed);
    this.mapId = options.mapId ?? "OPEN_ABYSS";
    this.mapSpec = ARENA_MAPS[this.mapId] ?? ARENA_MAPS.OPEN_ABYSS;
    this.arenaRadius = options.arenaRadius ?? SIM_CONFIG.arenaRadius;
    this.currentStartRadius =
      options.currentStartRadius ??
      Math.max(
        40,
        this.arenaRadius - (SIM_CONFIG.arenaRadius - SIM_CONFIG.abyssalCurrentStart)
      );
    this.testDriveMode = options.testDriveMode ?? false;
    this.enableArenaToys = options.enableArenaToys ?? !this.testDriveMode;
    this.enableBlooms = options.enableBlooms ?? !this.testDriveMode;
    this.liveGraftEnabled = options.liveGraftEnabled ?? false;
    this.liveGraftBiomassCap = options.liveGraftBiomassCap ?? SIM_CONFIG.liveGraftBiomassCap;
    this.physicsOptions = {
      ...options.physicsOptions,
      currentLanes:
        options.physicsOptions?.currentLanes ??
        (this.testDriveMode ? [] : this.mapSpec.currents),
    };
    if (
      this.testDriveMode &&
      this.physicsOptions.testDriveContainmentRadius === undefined
    ) {
      this.physicsOptions.testDriveContainmentRadius = this.arenaRadius - 12;
    }

    const count = spawns.length;
    const hasBossSpawn = spawns.some((s) => s.isBoss);
    const nonBossSpawns = spawns.filter((s) => !s.isBoss);
    const spawnDist =
      count <= 2
        ? SIM_CONFIG.duelSpawnDistance
        : Math.min(this.currentStartRadius - 180, SIM_CONFIG.ffaSpawnDistance * (this.arenaRadius / SIM_CONFIG.arenaRadius));

    let hunterIdx = 0;
    for (let i = 0; i < count; i++) {
      const s = spawns[i];
      let x = s.x;
      let y = s.y;
      let angle = s.angle;

      if (x === undefined || y === undefined || angle === undefined) {
        if (hasBossSpawn) {
          if (s.isBoss) {
            x = 0;
            y = 0;
            angle = Math.PI;
          } else {
            const hCount = Math.max(1, nonBossSpawns.length);
            const theta = (hunterIdx / hCount) * Math.PI * 2 + Math.PI;
            hunterIdx++;
            const raidDist = Math.min(460, this.currentStartRadius - 190);
            x = Math.cos(theta) * raidDist;
            y = Math.sin(theta) * raidDist;
            angle = Math.atan2(-y, -x);
          }
        } else if (count === 1) {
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
        isHuman: s.isHuman ?? s.isPlayer,
        peerId: s.peerId,
        teamId: s.teamId,
        isBoss: s.isBoss,
        bossScale: s.bossScale,
        maxHpOverride: s.maxHpOverride,
        coreMassOverride: s.coreMassOverride,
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
    for (let i = 0; i < this.mapSpec.rocks.length; i++) {
      const rock = this.mapSpec.rocks[i];
      this.arenaToys.push(
        createArenaToyEntity({
          id: this.nextEntityId++,
          kind: "REEF_ROCK",
          x: rock.x,
          y: rock.y,
          radius: rock.radius,
        })
      );
    }

    for (let i = 0; i < this.mapSpec.mines.length; i++) {
      const mine = this.mapSpec.mines[i];
      this.arenaToys.push(
        createArenaToyEntity({
          id: this.nextEntityId++,
          kind: "SPORE_MINE",
          x: mine.x,
          y: mine.y,
          vx: this.prng.range(-22, 22),
          vy: this.prng.range(-22, 22),
        })
      );
    }
  }

  /**
   * Utility for Test-Drive or unit proofs to spawn a custom Arena Toy.
   */
  addArenaToy(kind: "SPORE_MINE" | "REEF_ROCK", x: number, y: number): ArenaToyEntity {
    const toy = createArenaToyEntity({
      id: this.nextEntityId++,
      kind,
      x,
      y,
    });
    this.arenaToys.push(toy);
    return toy;
  }

  /**
   * Utility for unit proofs to place a Biomass Bloom deterministically.
   */
  addBiomassBloom(x: number, y: number, isApex = false): BiomassBloomEntity {
    const bloom: BiomassBloomEntity = {
      id: this.nextEntityId++,
      x,
      y,
      radius: isApex ? SIM_CONFIG.apexBloomRadius : SIM_CONFIG.bloomRadius,
      isApex,
      pulsePhase: (this.nextEntityId * 1.3) % (Math.PI * 2),
    };
    this.biomassBlooms.push(bloom);
    return bloom;
  }

  /**
   * Utility for unit proofs to spawn an Edible Scrap entity deterministically.
   */
  addEdibleScrap(params: {
    organId: OrganId;
    x: number;
    y: number;
    vx?: number;
    vy?: number;
    sourceCreatureId?: number;
    pickupImmunityTicks?: number;
  }): EdibleScrapEntity {
    const scrap = createEdibleScrapEntity({
      id: this.nextEntityId++,
      organId: params.organId,
      sourceCreatureId: params.sourceCreatureId ?? 0,
      color: ORGAN_SPECS[params.organId].accentColor,
      x: params.x,
      y: params.y,
      vx: params.vx ?? 0,
      vy: params.vy ?? 0,
      angle: 0,
      pickupImmunityTicks: params.pickupImmunityTicks ?? 0,
    });
    this.edibleScrap.push(scrap);
    return scrap;
  }

  /**
   * Public deterministic damage helper (used by unit proofs for limb severing).
   */
  dealDirectOrganDamage(
    creatureId: number,
    nodeId: string,
    rawDamage: number
  ): number {
    const target = this.creatures.find((c) => c.id === creatureId);
    if (!target || !target.alive) return 0;
    const idx = target.organs.findIndex((o) => o.node.nodeId === nodeId);
    if (idx === -1) return 0;
    const org = target.organs[idx];
    return this.applyDamage(
      target,
      rawDamage,
      {
        kind: "ORGAN",
        organIndex: idx,
        organId: org.node.organId,
        nodeId: org.node.nodeId,
      },
      org.worldX,
      org.worldY
    );
  }

  getLastContacts(): readonly ContactEvent[] {
    return this.lastContacts;
  }

  private getOrInitMatchStats(creatureId: number): CreatureMatchStats {
    let stats = this.matchStatsByCreatureId[creatureId];
    if (!stats) {
      stats = {
        damageDealt: 0,
        damageTaken: 0,
        healingDone: 0,
        biggestHit: 0,
        limbsSeveredDealt: 0,
        limbsLost: 0,
        damageByOrgan: {},
        synergyProcs: {},
      };
      this.matchStatsByCreatureId[creatureId] = stats;
    }
    return stats;
  }

  private recordSynergyProc(creatureId: number, synergyId: SynergyId): void {
    if (this.testDriveMode) return;
    const stats = this.getOrInitMatchStats(creatureId);
    stats.synergyProcs[synergyId] = (stats.synergyProcs[synergyId] ?? 0) + 1;
  }

  private emitCue(
    kind: SimEventCueKind,
    x: number,
    y: number,
    intensity: number,
    radius?: number,
    color?: string,
    label?: string,
    sourceCreatureId?: number,
    targetCreatureId?: number,
    organId?: OrganId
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
      sourceCreatureId,
      targetCreatureId,
      organId,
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
        "MEGA LAUNCH!",
        undefined,
        target.id
      );
    }
  }

  private healCreature(target: CreatureEntity, amount: number): void {
    if (!target.alive || amount <= 0) return;
    const before = target.hp;
    target.hp = Math.min(target.maxHp, target.hp + amount);
    const healed = target.hp - before;
    if (!this.testDriveMode && !target.isClone && healed > 0) {
      this.getOrInitMatchStats(target.id).healingDone += healed;
    }
  }

  /**
   * Regrows 1 severed organ on `target`: picks the lowest-depth severed node whose
   * parent is CORE or currently alive (non-severed), restores to 70% limb HP, and updates mass/synergies.
   */
  private regrowOneSeveredLimb(target: CreatureEntity, nonLargeOnly = false): boolean {
    let bestOrgan: MountedOrganState | null = null;
    for (let i = 0; i < target.organs.length; i++) {
      const org = target.organs[i];
      if (!org.severed) continue;
      if (nonLargeOnly && ORGAN_SPECS[org.node.organId].sizeClass === "LARGE") continue;

      let parentAlive = org.node.parentId === "CORE";
      if (!parentAlive) {
        const parent = target.organs.find((p) => p.node.nodeId === org.node.parentId);
        parentAlive = Boolean(parent && !parent.severed);
      }
      if (!parentAlive) continue;

      if (!bestOrgan || org.node.depth < bestOrgan.node.depth) {
        bestOrgan = org;
      }
    }

    if (!bestOrgan) return false;

    bestOrgan.severed = false;
    bestOrgan.hp = bestOrgan.maxHp * SIM_CONFIG.limbRegrowHpFraction;
    bestOrgan.disabledTicks = 0;
    bestOrgan.cooldownTicks = 0;
    bestOrgan.flashTicks = 16;

    recomputeMassProperties(target);
    recomputeCreatureSynergies(target);

    this.emitCue(
      "LIMB_REGROW",
      bestOrgan.worldX,
      bestOrgan.worldY,
      0.95,
      34,
      "#34d399",
      "REGROW!",
      target.id,
      target.id,
      bestOrgan.node.organId
    );
    return true;
  }

  /**
   * Cascade-severs `rootOrgan` AND all living descendant nodes attached to it:
   * - Marks all severed
   * - Breaks tethers anchored on severed harpoons
   * - Spawns drifting EdibleScrapEntity for each severed organ
   * - Applies 10 HP structural shock to the Core
   * - Recomputes mass, inertia, boundingRadius, and proximity synergies
   */
  private severLimbCascade(
    target: CreatureEntity,
    rootOrgan: MountedOrganState,
    attacker?: CreatureEntity
  ): void {
    if (rootOrgan.severed) return;

    const allNodes = target.organs.map((o) => o.node);
    const descendants = getDescendantNodeIds(allNodes, rootOrgan.node.nodeId);
    const severedIds = new Set<string>([rootOrgan.node.nodeId, ...descendants]);

    const newlySevered: MountedOrganState[] = [];
    for (let i = 0; i < target.organs.length; i++) {
      const org = target.organs[i];
      if (!org.severed && severedIds.has(org.node.nodeId)) {
        org.severed = true;
        org.hp = 0;
        org.disabledTicks = 0;
        org.superheated = false;
        newlySevered.push(org);
      }
    }

    if (newlySevered.length === 0) return;

    // Sever any active harpoon tethers anchored on severed nodes
    this.tethers = this.tethers.filter(
      (t) => !(t.sourceCreatureId === target.id && severedIds.has(t.sourceNodeId))
    );

    // Spawn a drifting EdibleScrapEntity for each newly severed organ
    for (let i = 0; i < newlySevered.length; i++) {
      const org = newlySevered[i];
      const rx = org.worldX - target.x;
      const ry = org.worldY - target.y;
      const rDist = Math.hypot(rx, ry) || 1;
      const outX = rx / rDist;
      const outY = ry / rDist;
      // Inherit creature velocity + rotational tangential velocity + outward shear pop
      const vx =
        target.vx -
        target.angularVelocity * ry +
        outX * SIM_CONFIG.scrapPopSpeed +
        this.prng.range(-24, 24);
      const vy =
        target.vy +
        target.angularVelocity * rx +
        outY * SIM_CONFIG.scrapPopSpeed +
        this.prng.range(-24, 24);

      this.edibleScrap.push(
        createEdibleScrapEntity({
          id: this.nextEntityId++,
          organId: org.node.organId,
          sourceCreatureId: target.id,
          color: ORGAN_SPECS[org.node.organId].accentColor,
          x: org.worldX,
          y: org.worldY,
          vx,
          vy,
          angle: org.worldAngle,
          angularVelocity: this.prng.range(-4.5, 4.5),
          pickupImmunityTicks: SIM_CONFIG.scrapOwnerImmunityTicks,
        })
      );
    }

    recomputeMassProperties(target);
    recomputeCreatureSynergies(target);

    if (!this.testDriveMode && !target.isClone) {
      this.getOrInitMatchStats(target.id).limbsLost += newlySevered.length;
      if (attacker && attacker.id !== target.id) {
        const creditId = attacker.isClone && attacker.ownerCreatureId ? attacker.ownerCreatureId : attacker.id;
        this.getOrInitMatchStats(creditId).limbsSeveredDealt += newlySevered.length;
      }
    }

    const rootLabel = ORGAN_SPECS[rootOrgan.node.organId].shortLabel.toUpperCase();
    this.emitCue(
      "LIMB_SEVER",
      rootOrgan.worldX,
      rootOrgan.worldY,
      1.25,
      54,
      "#fb7185",
      newlySevered.length > 1
        ? `${rootLabel} +${newlySevered.length - 1} SEVERED!`
        : `${rootLabel} SEVERED!`,
      attacker?.id,
      target.id,
      rootOrgan.node.organId
    );

    if (!this.testDriveMode) {
      this.hitStopTicks = Math.max(this.hitStopTicks, SIM_CONFIG.limbSeverHitStopTicks);
    }

    // Apply 10 HP structural shock directly to the Core
    if (target.alive && !this.testDriveMode) {
      target.hp = Math.max(0, target.hp - SIM_CONFIG.limbSeverCoreShock);
      target.hitFlashTicks = Math.max(target.hitFlashTicks, 9);
      target.wobbleAmp = Math.min(0.28, target.wobbleAmp + 0.12);
      if (target.hp <= 0) {
        this.markCreatureEliminated(target);
      }
    }
  }

  private markCreatureEliminated(
    target: CreatureEntity,
    cueColor?: string,
    cueLabel = "KO!"
  ): void {
    if (!target.alive) return;
    target.alive = false;
    this.emitCue(
      "CREATURE_KO",
      target.x,
      target.y,
      1.35,
      85,
      cueColor ?? target.color,
      cueLabel,
      undefined,
      target.id
    );
    if (!target.isClone) {
      this.hitStopTicks = Math.max(this.hitStopTicks, 5);
      if (!this.eliminationOrder.includes(target.blueprintId)) {
        this.eliminationOrder.push(target.blueprintId);
      }

      // Live-Graft Pit: burst up to 3 intact organs from the defeated hunter as graftable scrap!
      if (this.liveGraftEnabled) {
        const intact = target.organs.filter((o) => !o.severed);
        const dropCount = Math.min(3, intact.length);
        for (let i = 0; i < dropCount; i++) {
          const org = intact[i];
          const ang = (i / Math.max(1, dropCount)) * Math.PI * 2 + this.prng.range(-0.35, 0.35);
          const pop = SIM_CONFIG.scrapPopSpeed * 1.15;
          this.edibleScrap.push(
            createEdibleScrapEntity({
              id: this.nextEntityId++,
              organId: org.node.organId,
              sourceCreatureId: target.id,
              color: ORGAN_SPECS[org.node.organId].accentColor,
              x: target.x + Math.cos(ang) * (target.coreRadius * 0.7),
              y: target.y + Math.sin(ang) * (target.coreRadius * 0.7),
              vx: target.vx * 0.35 + Math.cos(ang) * pop,
              vy: target.vy * 0.35 + Math.sin(ang) * pop,
              angle: org.worldAngle,
              angularVelocity: this.prng.range(-4, 4),
              pickupImmunityTicks: 10,
            })
          );
        }
      }
    }
  }

  private spawnMitosisClone(owner: CreatureEntity): void {
    if (!owner.alive || owner.isClone) return;
    const alreadyHasClone = this.creatures.some(
      (c) => c.alive && c.isClone && c.ownerCreatureId === owner.id
    );
    if (alreadyHasClone) return;

    // Pick the most forward-facing active organ
    let leadOrgan: MountedOrganState | null = null;
    let bestFrontAngle = Infinity;
    for (let i = 0; i < owner.organs.length; i++) {
      const o = owner.organs[i];
      if (o.severed) continue;
      const a = Math.abs(Math.atan2(o.localY, o.localX));
      if (a < bestFrontAngle) {
        bestFrontAngle = a;
        leadOrgan = o;
      }
    }
    const leadOrganId: OrganId = leadOrgan?.node.organId ?? "BONE_SPIKE";

    const spawnOffset = owner.boundingRadius + SIM_CONFIG.mutationMitosisCloneRadius + 14;
    const angle = owner.angle + 0.6;
    const cloneBp: CreatureBlueprint = {
      id: `${owner.blueprintId}-clone`,
      name: `${owner.name} Bud`,
      color: owner.color,
      organs: [
        buildAttachedNode({
          nodeId: "c1",
          parent: "CORE",
          organId: leadOrganId,
          attachAngleRad: 0,
        }),
      ],
      mutations: [],
    };

    const clone = createCreatureEntity({
      id: this.nextEntityId++,
      blueprint: cloneBp,
      isPlayer: false,
      teamId: owner.teamId,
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
      "#38bdf8",
      "MITOSIS!",
      owner.id,
      owner.id
    );
  }

  private applyDamage(
    target: CreatureEntity,
    rawDamage: number,
    hitPart: ContactPartRef,
    sourceX: number,
    sourceY: number,
    attacker?: CreatureEntity,
    isAoEBlast = false,
    sourceOrganId?: OrganId,
    organDamageMult = 1
  ): number {
    if (!target.alive || rawDamage <= 0 || this.testDriveMode) return 0;
    if (attacker && areCreaturesAllied(attacker, target)) return 0;

    const hookCtx = this.createHookContext();
    let finalDamage = rawDamage * getCreatureDamageMultiplier(attacker);

    if (isAoEBlast) {
      if (target.recentBlastHitTicks > 0) {
        finalDamage *= SIM_CONFIG.aoeBlastDampenFactor;
      }
      target.recentBlastHitTicks = SIM_CONFIG.aoeBlastDampenWindowTicks;
    }

    let hitOrgan: MountedOrganState | null = null;
    let blockedByChitin = false;
    let armorCracked = false;
    const preMitigationDamage = finalDamage;
    if (hitPart.kind === "ORGAN" && hitPart.organIndex !== null && hitPart.organId !== null) {
      const organ = target.organs[hitPart.organIndex];
      const plugin = ORGAN_PLUGINS[hitPart.organId];
      if (organ && !organ.severed && organ.disabledTicks === 0) {
        hitOrgan = organ;
        if (plugin.modifyIncomingDamage) {
          const reduced = plugin.modifyIncomingDamage(
            hookCtx,
            target,
            organ,
            finalDamage,
            sourceX,
            sourceY
          );
          if (reduced < finalDamage) {
            blockedByChitin = true;
            if (preMitigationDamage >= SIM_CONFIG.chitinCrackRawDamageThreshold) {
              armorCracked = true;
              const staggerDur = Math.round(
                SIM_CONFIG.chitinCrackTurnStaggerTicks *
                  (CORE_BODY_PLANS[target.coreBodyPlan]?.turnStaggerDurationMult ?? 1)
              );
              target.turnStaggerTicks = Math.max(target.turnStaggerTicks, staggerDur);
              // Wrench the struck Bulwark aside tangentially to physically pry open a flank window
              const rx = organ.worldX - target.x;
              const ry = organ.worldY - target.y;
              const rLen = Math.hypot(rx, ry) || 1;
              const inX = organ.worldX - sourceX;
              const inY = organ.worldY - sourceY;
              const inLen = Math.hypot(inX, inY) || 1;
              const cross = rx * (inY / inLen) - ry * (inX / inLen);
              const spinSign = cross >= 0 ? 1 : -1;
              const tangX = (-ry / rLen) * spinSign;
              const tangY = (rx / rLen) * spinSign;
              const wrenchMag =
                SIM_CONFIG.chitinCrackSpinImpulse *
                Math.min(1.4, preMitigationDamage / SIM_CONFIG.chitinCrackRawDamageThreshold);
              applyImpulseAtWorldPoint(
                target,
                tangX * wrenchMag,
                tangY * wrenchMag,
                organ.worldX,
                organ.worldY
              );
              this.hitStopTicks = Math.max(this.hitStopTicks, 2);
              this.emitCue(
                "ARMOR_CRACK",
                organ.worldX,
                organ.worldY,
                Math.min(1.25, preMitigationDamage / 20),
                32,
                "#f59e0b",
                "CRACK!",
                attacker?.id,
                target.id,
                "CHITIN_PLATE"
              );
            } else {
              this.emitCue(
                "CHITIN_BLOCK",
                organ.worldX,
                organ.worldY,
                Math.min(0.95, preMitigationDamage / 25),
                22,
                ORGAN_SPECS.CHITIN_PLATE.accentColor,
                preMitigationDamage >= 8 ? "BLOCKED" : undefined,
                attacker?.id,
                target.id,
                "CHITIN_PLATE"
              );
            }
          }
          finalDamage = reduced;
        }
      }
    } else if (hitPart.kind === "CORE") {
      // Nautilus innate rear 150° Pearl Carapace damage deflection
      const targetPlan = CORE_BODY_PLANS[target.coreBodyPlan];
      if (targetPlan && targetPlan.rearArmorArcRad > 0 && targetPlan.rearArmorDR > 0) {
        const worldInAng = Math.atan2(sourceY - target.y, sourceX - target.x);
        const localInAng = wrapAngleRad(worldInAng - target.angle);
        if (isAngleInNautilusRearArc(localInAng, target.coreBodyPlan)) {
          finalDamage *= 1 - targetPlan.rearArmorDR;
          blockedByChitin = true;
          const rimX = target.x + Math.cos(worldInAng) * target.coreRadius;
          const rimY = target.y + Math.sin(worldInAng) * target.coreRadius;
          this.emitCue(
            "SHELL_DEFLECT",
            rimX,
            rimY,
            Math.min(1.05, preMitigationDamage / 24),
            24,
            targetPlan.accentColor,
            preMitigationDamage >= 8 ? "SHELL!" : undefined,
            attacker?.id,
            target.id
          );
        }
      }
    }

    const prevHpFrac = target.hp / target.maxHp;
    let coreDamage = finalDamage;

    // Breakable Limbs Damage Split: 75% to limb HP (boosted by Spike whip / Maw 1.35x!), 25% bleed to core HP
    if (hitOrgan) {
      const armorShredMult =
        blockedByChitin && sourceOrganId === "GRINDER_MAW"
          ? SIM_CONFIG.chitinMawArmorShredMult
          : 1;
      const limbDmg = finalDamage * SIM_CONFIG.limbDamageShare * organDamageMult * armorShredMult;
      coreDamage = finalDamage * SIM_CONFIG.limbCoreBleedShare;
      hitOrgan.hp = Math.max(0, hitOrgan.hp - limbDmg);
      hitOrgan.flashTicks = Math.max(hitOrgan.flashTicks, armorCracked ? 14 : 8);
    }

    // Track enemy organ dealing damage & per-creature post-match breakdown stats
    if (!target.isClone && !this.testDriveMode) {
      const victimStats = this.getOrInitMatchStats(target.id);
      victimStats.damageTaken += finalDamage;
      if (attacker && attacker.id !== target.id) {
        const creditId =
          attacker.isClone && attacker.ownerCreatureId
            ? attacker.ownerCreatureId
            : attacker.id;
        const atkStats = this.getOrInitMatchStats(creditId);
        atkStats.damageDealt += finalDamage;
        if (finalDamage > atkStats.biggestHit) {
          atkStats.biggestHit = finalDamage;
        }
        if (sourceOrganId) {
          atkStats.damageByOrgan[sourceOrganId] =
            (atkStats.damageByOrgan[sourceOrganId] ?? 0) + finalDamage;
        }
      }
    }

    if (!target.isClone && sourceOrganId && attacker && attacker.id !== target.id) {
      if (target.isPlayer && !attacker.isPlayer) {
        this.playerDamageByEnemyOrgan[sourceOrganId] =
          (this.playerDamageByEnemyOrgan[sourceOrganId] ?? 0) + finalDamage;
      }
      const bucket =
        this.damageByEnemyOrganByCreature[target.id] ??
        (this.damageByEnemyOrganByCreature[target.id] = {});
      bucket[sourceOrganId] = (bucket[sourceOrganId] ?? 0) + finalDamage;
    }

    // Emit distinct fleshy ichor/amber hit burst on non-Chitin organ or Core strikes
    if (!blockedByChitin && finalDamage >= 6) {
      this.emitCue(
        "FLESH_HIT",
        hitOrgan ? hitOrgan.worldX : target.x,
        hitOrgan ? hitOrgan.worldY : target.y,
        Math.min(1.2, finalDamage / 22),
        18,
        hitOrgan ? ORGAN_SPECS[hitOrgan.node.organId].accentColor : target.color,
        undefined,
        attacker?.id,
        target.id,
        sourceOrganId
      );
    }

    target.hp = Math.max(0, target.hp - coreDamage);
    target.hitFlashTicks = Math.max(target.hitFlashTicks, 7);
    target.wobbleAmp = Math.min(0.26, target.wobbleAmp + Math.min(0.14, finalDamage * 0.0045));

    // 3-tier readable damage callout: muted slate on Chitin block, crisp white on clean hit, bright amber/gold on heavy hit
    const calloutMin = blockedByChitin ? 3 : 6;
    if (finalDamage >= calloutMin) {
      const isHeavyHit = !blockedByChitin && finalDamage >= 18;
      this.emitCue(
        "CALLOUT",
        hitOrgan ? hitOrgan.worldX : target.x,
        (hitOrgan ? hitOrgan.worldY : target.y) - 18,
        blockedByChitin ? 0.65 : Math.min(1.3, finalDamage / 22),
        0,
        blockedByChitin ? "#94a3b8" : isHeavyHit ? "#fbbf24" : "#f8fafc",
        isHeavyHit ? `-${Math.round(finalDamage)}!` : `-${Math.round(finalDamage)}`,
        attacker?.id,
        target.id,
        sourceOrganId
      );
    }

    // Check limb severing AFTER core bleed so structural shock stacks cleanly
    if (hitOrgan && hitOrgan.hp <= 0 && !hitOrgan.severed) {
      this.severLimbCascade(target, hitOrgan, attacker);
    }

    // MITOSIS_BUD trigger: heavy hit or crossing below 50% HP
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
      this.markCreatureEliminated(target);
    }

    return finalDamage;
  }

  private triggerChainReaction(
    creature: CreatureEntity,
    originNodeId: string
  ): void {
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
      const adjIndices = getAdjacentOrganIndices(creature, originNodeId);
      let triggeredAny = false;

      for (let i = 0; i < adjIndices.length; i++) {
        const idx = adjIndices[i];
        const org = creature.organs[idx];
        if (!org || org.severed || org.disabledTicks > 0) continue;
        const plugin = ORGAN_PLUGINS[org.node.organId];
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
          "CHAIN!",
          creature.id,
          creature.id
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
    mine.armedTicks = 0;
    mine.armedByCreatureId = undefined;
    mine.armGraceTicks = 0;

    const radius = SIM_CONFIG.sporeMineExplosionRadius;
    const impulse = SIM_CONFIG.sporeMineExplosionImpulse;
    const damage = SIM_CONFIG.sporeMineExplosionDamage;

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
      if (owner && areCreaturesAllied(owner, target)) continue;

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

  private spawnInkCloud(
    owner: CreatureEntity,
    x: number,
    y: number,
    radius: number,
    durationTicks: number,
    hasWhirlpool: boolean
  ): void {
    const owned = this.inkClouds.filter((c) => c.ownerCreatureId === owner.id);
    if (owned.length >= SIM_CONFIG.inkCloudMaxPerCreature) {
      const oldestId = owned[0].id;
      this.inkClouds = this.inkClouds.filter((c) => c.id !== oldestId);
    }
    this.inkClouds.push({
      id: this.nextEntityId++,
      ownerCreatureId: owner.id,
      x,
      y,
      radius,
      ticksRemaining: durationTicks,
      maxTicks: durationTicks,
      ignitedTicks: 0,
      hasWhirlpool,
    });
  }

  private igniteNearbyInkClouds(
    owner: CreatureEntity,
    x: number,
    y: number,
    searchRadius: number
  ): boolean {
    let ignitedAny = false;
    for (let i = 0; i < this.inkClouds.length; i++) {
      const cloud = this.inkClouds[i];
      if (cloud.ignitedTicks > 0) continue;
      if (cloud.ownerCreatureId !== owner.id) continue;
      const d = Math.hypot(cloud.x - x, cloud.y - y);
      if (d <= searchRadius + cloud.radius) {
        cloud.ignitedTicks = SIM_CONFIG.synergyDepthChargeFuseTicks;
        ignitedAny = true;
        this.emitCue(
          "INK_IGNITE",
          cloud.x,
          cloud.y,
          1.05,
          cloud.radius,
          "#e879f9",
          "IGNITED!",
          owner.id,
          undefined,
          "INK_VENT"
        );
      }
    }
    return ignitedAny;
  }

  private detonateInkCloud(cloud: InkCloudEntity): void {
    const owner = this.creatures.find((c) => c.id === cloud.ownerCreatureId);
    const radius = cloud.radius * 1.15;
    const damage = SIM_CONFIG.synergyDepthChargeDamage;
    const impulse = SIM_CONFIG.synergyDepthChargeImpulse;

    for (let i = 0; i < this.creatures.length; i++) {
      const target = this.creatures[i];
      if (!target.alive || target.id === cloud.ownerCreatureId) continue;
      if (target.isClone && target.ownerCreatureId === cloud.ownerCreatureId) continue;
      if (owner && areCreaturesAllied(owner, target)) continue;

      const dx = target.x - cloud.x;
      const dy = target.y - cloud.y;
      const dist = Math.hypot(dx, dy);
      const effDist = Math.max(0, dist - target.coreRadius);
      if (effDist > radius) continue;

      const falloff = Math.max(0.4, 1 - effDist / (radius * 1.15));
      const nx = dist > 1e-5 ? dx / dist : 1;
      const ny = dist > 1e-5 ? dy / dist : 0;

      this.applyScaledKnockback(
        target,
        nx * impulse * falloff,
        ny * impulse * falloff,
        cloud.x,
        cloud.y
      );
      const part = findFacingPart(target, cloud.x, cloud.y);
      this.applyDamage(
        target,
        damage * falloff,
        part,
        cloud.x,
        cloud.y,
        owner,
        true,
        "INK_VENT"
      );
    }

    for (let i = 0; i < this.arenaToys.length; i++) {
      const toy = this.arenaToys[i];
      if (toy.isStatic || toy.disabledTicks > 0) continue;
      const d = Math.hypot(toy.x - cloud.x, toy.y - cloud.y);
      if (d - toy.radius <= radius) {
        this.detonateSporeMine(toy);
      }
    }

    if (owner) {
      this.recordSynergyProc(owner.id, "DEPTH_CHARGE_PLUME");
    }
    this.emitCue(
      "BOMB_EXPLODE",
      cloud.x,
      cloud.y,
      1.25,
      radius,
      "#e879f9",
      "DEPTH CHARGE!",
      cloud.ownerCreatureId,
      undefined,
      "INK_VENT"
    );
    if (!this.testDriveMode) {
      this.hitStopTicks = Math.max(this.hitStopTicks, 2);
    }
  }

  private triggerVoltaicDischarge(
    owner: CreatureEntity,
    organ: MountedOrganState,
    opts?: {
      free?: boolean;
      targetX?: number;
      targetY?: number;
      fromFaraday?: boolean;
    }
  ): boolean {
    const spec = ORGAN_SPECS.VOLTAIC_NODE;
    const maxRange = (spec.voltaicZapRange ?? 175) * (opts?.fromFaraday ? 1.25 : 1);

    let bestTarget: CreatureEntity | null = null;
    let bestScore = Infinity;
    for (let i = 0; i < this.creatures.length; i++) {
      const c = this.creatures[i];
      if (!c.alive || c.id === owner.id) continue;
      if (c.isClone && c.ownerCreatureId === owner.id) continue;
      if (areCreaturesAllied(owner, c)) continue;
      const d = Math.hypot(c.x - organ.worldX, c.y - organ.worldY) - c.coreRadius;
      if (d > maxRange) continue;
      const aimBias =
        opts?.targetX !== undefined && opts?.targetY !== undefined
          ? Math.hypot(c.x - opts.targetX, c.y - opts.targetY) * 0.5
          : 0;
      const score = d + aimBias;
      if (score < bestScore) {
        bestScore = score;
        bestTarget = c;
      }
    }

    if (!bestTarget) return false;

    const chargeFrac = opts?.free
      ? 0.85
      : Math.min(1, Math.max(0.55, (organ.voltaicCharge ?? 55) / 100));
    const damage = (spec.voltaicZapDamage ?? 11.5) * (0.65 + 0.5 * chargeFrac);
    const kb = (spec.voltaicZapKnockback ?? 2200) * chargeFrac;

    const dx = bestTarget.x - organ.worldX;
    const dy = bestTarget.y - organ.worldY;
    const dist = Math.hypot(dx, dy) || 1;
    this.applyScaledKnockback(
      bestTarget,
      (dx / dist) * kb,
      (dy / dist) * kb,
      bestTarget.x,
      bestTarget.y
    );

    const part = findFacingPart(bestTarget, organ.worldX, organ.worldY);
    this.applyDamage(
      bestTarget,
      damage,
      part,
      organ.worldX,
      organ.worldY,
      owner,
      false,
      "VOLTAIC_NODE"
    );

    bestTarget.hydroDisruptTicks = Math.max(
      bestTarget.hydroDisruptTicks,
      spec.voltaicHydroDisruptTicks ?? 54
    );

    if (!opts?.free) {
      organ.voltaicCharge = Math.max(0, (organ.voltaicCharge ?? 0) - 65);
      organ.cooldownTicks = spec.cooldownTicks;
      organ.maxCooldownTicks = spec.cooldownTicks;
    }
    organ.flashTicks = 14;

    this.electricArcs.push({
      id: this.nextEntityId++,
      sourceCreatureId: owner.id,
      x1: organ.worldX,
      y1: organ.worldY,
      x2: bestTarget.x,
      y2: bestTarget.y,
      kind: "DISCHARGE",
      ticksRemaining: 11,
      color: opts?.fromFaraday ? "#60a5fa" : spec.accentColor,
    });

    if (opts?.fromFaraday) {
      this.recordSynergyProc(owner.id, "FARADAY_SHELL");
    }
    this.emitCue(
      "VOLTAIC_ZAP",
      bestTarget.x,
      bestTarget.y,
      0.95,
      36,
      opts?.fromFaraday ? "#60a5fa" : spec.accentColor,
      opts?.fromFaraday ? "FARADAY!" : "DISRUPT!",
      owner.id,
      bestTarget.id,
      "VOLTAIC_NODE"
    );
    return true;
  }

  private hasActiveTerrainAnchor(creatureId: number): boolean {
    return this.tethers.some(
      (t) =>
        t.sourceCreatureId === creatureId &&
        t.anchorWorldX !== undefined &&
        t.ticksRemaining > 0
    );
  }

  private releaseTerrainAnchors(creatureId: number): boolean {
    const before = this.tethers.length;
    this.tethers = this.tethers.filter(
      (t) => !(t.sourceCreatureId === creatureId && t.anchorWorldX !== undefined)
    );
    const released = this.tethers.length < before;
    if (released) {
      const owner = this.creatures.find((c) => c.id === creatureId && c.alive);
      if (owner) {
        const spd = Math.hypot(owner.vx, owner.vy);
        const ux = spd > 35 ? owner.vx / spd : Math.cos(owner.angle);
        const uy = spd > 35 ? owner.vy / spd : Math.sin(owner.angle);
        const sling = SIM_CONFIG.anchorReleaseSlingshotImpulse;
        applyImpulseAtWorldPoint(owner, ux * sling, uy * sling, owner.x, owner.y);
        this.emitCue(
          "JET_BURST",
          owner.x,
          owner.y,
          1.05,
          38,
          ORGAN_SPECS.BIO_ANCHOR.accentColor,
          "SLINGSHOT!",
          owner.id,
          owner.id,
          "BIO_ANCHOR"
        );
      }
    }
    return released;
  }

  private createHookContext(): OrganHookContext {
    return {
      creatures: this.creatures,
      arenaToys: this.arenaToys,
      tethers: this.tethers,
      knockbackScalingEnabled: this.physicsOptions.knockbackScalingEnabled ?? true,
      applyDamage: (
        target,
        rawDamage,
        hitPart,
        sx,
        sy,
        attacker,
        isAoEBlast,
        sourceOrganId,
        organDamageMult
      ) =>
        this.applyDamage(
          target,
          rawDamage,
          hitPart,
          sx,
          sy,
          attacker,
          isAoEBlast,
          sourceOrganId,
          organDamageMult
        ),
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
      triggerChainReaction: (creature, originNodeId) =>
        this.triggerChainReaction(creature, originNodeId),
      emitCue: (
        kind,
        x,
        y,
        intensity,
        radius,
        color,
        label,
        sourceCreatureId,
        targetCreatureId,
        organId
      ) =>
        this.emitCue(
          kind,
          x,
          y,
          intensity,
          radius,
          color,
          label,
          sourceCreatureId,
          targetCreatureId,
          organId
        ),
      recordSynergyProc: (creatureId, synergyId) =>
        this.recordSynergyProc(creatureId, synergyId),
      requestHitStop: (ticks) => {
        if (!this.testDriveMode) {
          this.hitStopTicks = Math.max(this.hitStopTicks, ticks);
        }
      },
      spawnInkCloud: (owner, x, y, radius, durationTicks, hasWhirlpool) =>
        this.spawnInkCloud(owner, x, y, radius, durationTicks, hasWhirlpool),
      igniteNearbyInkClouds: (owner, x, y, searchRadius) =>
        this.igniteNearbyInkClouds(owner, x, y, searchRadius),
      triggerVoltaicDischarge: (owner, organ, opts) =>
        this.triggerVoltaicDischarge(owner, organ, opts),
      hasActiveTerrainAnchor: (creatureId) => this.hasActiveTerrainAnchor(creatureId),
      releaseTerrainAnchors: (creatureId) => this.releaseTerrainAnchors(creatureId),
    };
  }

  addTetherConstraint(params: {
    sourceCreatureId: number;
    sourceNodeId: string;
    targetCreatureId: number;
    targetToyId?: number;
    anchorWorldX?: number;
    anchorWorldY?: number;
    anchorKind?: "ROCK" | "RIM";
    electrified?: boolean;
    restLength?: number;
    stiffness?: number;
    damping?: number;
    ticksRemaining?: number;
  }): TetherConstraint {
    this.tethers = this.tethers.filter(
      (t) =>
        !(
          t.sourceCreatureId === params.sourceCreatureId &&
          t.sourceNodeId === params.sourceNodeId
        )
    );
    const spec = ORGAN_SPECS.HARPOON_TENDRIL;
    const tether: TetherConstraint = {
      id: this.nextEntityId++,
      sourceCreatureId: params.sourceCreatureId,
      sourceNodeId: params.sourceNodeId,
      targetCreatureId: params.targetCreatureId,
      targetToyId: params.targetToyId,
      anchorWorldX: params.anchorWorldX,
      anchorWorldY: params.anchorWorldY,
      anchorKind: params.anchorKind,
      electrified: params.electrified,
      restLength: params.restLength ?? spec.harpoonRestLength ?? 92,
      stiffness: params.stiffness ?? spec.harpoonStiffness ?? 36,
      damping: params.damping ?? spec.harpoonDamping ?? 3.6,
      ticksRemaining: params.ticksRemaining ?? spec.harpoonTetherTicks ?? 155,
    };
    this.tethers.push(tether);
    return tether;
  }

  private maybeSpawnBiomassBlooms(): void {
    if (!this.enableBlooms || this.testDriveMode) return;

    // 40s Golden Apex Bloom at (0, 0)
    if (!this.apexBloomSpawned && this.tick >= SIM_CONFIG.apexBloomSpawnTick) {
      this.apexBloomSpawned = true;
      const apex = this.addBiomassBloom(0, 0, true);
      this.emitCue(
        "BLOOM_SPAWN",
        apex.x,
        apex.y,
        1.35,
        80,
        "#fbbf24",
        "APEX BLOOM!"
      );
    }

    // Regular Biomass Bloom every 12s starting at 6s (max 2 active)
    if (
      this.tick >= SIM_CONFIG.bloomFirstSpawnTick &&
      (this.tick - SIM_CONFIG.bloomFirstSpawnTick) % SIM_CONFIG.bloomSpawnIntervalTicks === 0
    ) {
      const regularCount = this.biomassBlooms.filter((b) => !b.isApex).length;
      if (regularCount < SIM_CONFIG.bloomMaxActiveRegular) {
        let bx = 0;
        let by = 0;
        for (let attempt = 0; attempt < 10; attempt++) {
          const ang = this.prng.range(0, Math.PI * 2);
          const dist = this.prng.range(
            SIM_CONFIG.bloomMinSpawnDist,
            Math.min(SIM_CONFIG.bloomMaxSpawnDist, this.currentStartRadius - 120)
          );
          const cx = Math.cos(ang) * dist;
          const cy = Math.sin(ang) * dist;
          const blockedByRock = this.arenaToys.some(
            (t) => t.kind === "REEF_ROCK" && Math.hypot(t.x - cx, t.y - cy) < t.radius + 70
          );
          const nearBloom = this.biomassBlooms.some(
            (b) => Math.hypot(b.x - cx, b.y - cy) < 160
          );
          bx = cx;
          by = cy;
          if (!blockedByRock && !nearBloom) break;
        }
        const bloom = this.addBiomassBloom(bx, by, false);
        this.emitCue(
          "BLOOM_SPAWN",
          bloom.x,
          bloom.y,
          1.0,
          56,
          "#34d399",
          "BIOMASS BLOOM!"
        );
      }
    }
  }

  private checkPickups(): void {
    // 1. Edible Scrap consumption (+18 HP + regrow 1 severed limb)
    const remainingScrap: EdibleScrapEntity[] = [];
    for (let i = 0; i < this.edibleScrap.length; i++) {
      const s = this.edibleScrap[i];
      s.ticksRemaining--;
      if (s.pickupImmunityTicks > 0) s.pickupImmunityTicks--;
      if (s.ticksRemaining <= 0) continue;

      if (s.pickupImmunityTicks > 0) {
        remainingScrap.push(s);
        continue;
      }

      let eaten = false;
      for (let c = 0; c < this.creatures.length; c++) {
        const cr = this.creatures[c];
        if (!cr.alive || cr.isClone) continue;

        const broad = cr.boundingRadius + s.radius + 6;
        if (Math.hypot(cr.x - s.x, cr.y - s.y) > broad) continue;

        let touched = Math.hypot(cr.x - s.x, cr.y - s.y) <= cr.coreRadius + s.radius + 4;
        if (!touched) {
          for (let o = 0; o < cr.organs.length; o++) {
            const org = cr.organs[o];
            if (org.severed || org.disabledTicks > 0) continue;
            if (Math.hypot(org.worldX - s.x, org.worldY - s.y) <= org.radius + s.radius + 4) {
              touched = true;
              break;
            }
          }
        }

        if (touched) {
          this.healCreature(cr, SIM_CONFIG.scrapHealAmount);
          const regrew = this.regrowOneSeveredLimb(cr);
          const grafted =
            this.liveGraftEnabled && !regrew
              ? this.tryLiveGraftOrgan(cr, s.organId)
              : false;
          this.emitCue(
            "SCRAP_EAT",
            s.x,
            s.y,
            0.85,
            28,
            "#34d399",
            regrew || grafted ? undefined : `+${SIM_CONFIG.scrapHealAmount} HP`,
            cr.id,
            cr.id,
            s.organId
          );
          eaten = true;
          break;
        }
      }

      if (!eaten) remainingScrap.push(s);
    }
    this.edibleScrap = remainingScrap;

    // 2. Biomass Bloom consumption (+45 HP + regrow + 5s Supercharge; Apex: +60 HP + 2 regrow + 10s Apex Surge)
    const remainingBlooms: BiomassBloomEntity[] = [];
    for (let i = 0; i < this.biomassBlooms.length; i++) {
      const b = this.biomassBlooms[i];
      b.pulsePhase += 0.08;

      let eaten = false;
      for (let c = 0; c < this.creatures.length; c++) {
        const cr = this.creatures[c];
        if (!cr.alive || cr.isClone) continue;

        const broad = cr.boundingRadius + b.radius;
        if (Math.hypot(cr.x - b.x, cr.y - b.y) > broad) continue;

        let touched = Math.hypot(cr.x - b.x, cr.y - b.y) <= cr.coreRadius + b.radius;
        if (!touched) {
          for (let o = 0; o < cr.organs.length; o++) {
            const org = cr.organs[o];
            if (org.severed || org.disabledTicks > 0) continue;
            if (Math.hypot(org.worldX - b.x, org.worldY - b.y) <= org.radius + b.radius) {
              touched = true;
              break;
            }
          }
        }

        if (touched) {
          if (b.isApex) {
            this.healCreature(cr, SIM_CONFIG.apexBloomHealAmount);
            this.regrowOneSeveredLimb(cr);
            this.regrowOneSeveredLimb(cr);
            cr.apexSurgeTicks = SIM_CONFIG.apexSurgeTicks;
            this.emitCue(
              "BLOOM_CONSUME",
              b.x,
              b.y,
              1.35,
              90,
              "#fbbf24",
              "APEX SURGE!",
              cr.id,
              cr.id
            );
          } else {
            this.healCreature(cr, SIM_CONFIG.bloomHealAmount);
            this.regrowOneSeveredLimb(cr);
            cr.superchargeTicks = SIM_CONFIG.bloomSuperchargeTicks;
            this.emitCue(
              "BLOOM_CONSUME",
              b.x,
              b.y,
              1.1,
              64,
              "#34d399",
              "SUPERCHARGE!",
              cr.id,
              cr.id
            );
          }
          eaten = true;
          break;
        }
      }

      if (!eaten) remainingBlooms.push(b);
    }
    this.biomassBlooms = remainingBlooms;
  }

  /**
   * Advances simulation by exactly 1 fixed tick (1/60s, internally 4 substeps at 240Hz).
   */
  /** Eliminates a creature on the next step (its player disconnected or left). */
  forfeitCreature(creatureId: number): void {
    this.pendingForfeits.push(creatureId);
  }

  step(inputsByCreatureId: Record<number, ControlInput>): SimSnapshot {
    this.tickCues = [];
    this.lastContacts = [];

    for (const id of this.pendingForfeits) {
      const c = this.creatures.find((cr) => cr.id === id);
      if (c) this.markCreatureEliminated(c, "#94a3b8", "FORFEIT!");
    }
    this.pendingForfeits.length = 0;

    if (this.hitStopTicks > 0) {
      this.hitStopTicks--;
      return this.getSnapshot();
    }

    this.tick++;

    // 1. Spawn Biomass Blooms & Golden Apex Bloom on schedule (plus Live-Graft wild organs & Boss phases)
    this.maybeSpawnBiomassBlooms();
    if (this.liveGraftEnabled) {
      this.maybeSpawnLiveGraftWildScrap();
    }
    this.stepBossPhases();

    // 2. Tick Arena Toy respawn timers & pulse animations
    for (let i = 0; i < this.arenaToys.length; i++) {
      const toy = this.arenaToys[i];
      toy.pulsePhase += 0.08;
      if (toy.flashTicks > 0) toy.flashTicks--;
      if (toy.disabledTicks > 0) {
        toy.disabledTicks--;
        if (toy.disabledTicks === 0 && toy.kind === "SPORE_MINE") {
          const maxR = Math.max(120, this.currentStartRadius - 220);
          const ang = this.prng.range(0, Math.PI * 2);
          const dist = this.prng.range(120, maxR * 0.72);
          respawnArenaToy(toy, Math.cos(ang) * dist, Math.sin(ang) * dist);
        }
      } else if (toy.kind === "SPORE_MINE" && toy.armedTicks && toy.armedTicks > 0) {
        toy.armedTicks--;
        if (toy.armGraceTicks && toy.armGraceTicks > 0) toy.armGraceTicks--;
        if (toy.armedTicks <= 0) {
          this.detonateSporeMine(toy);
        }
      }
    }

    // 2a. Closing Sudden Death ring (starts at 50s) + Lava / Sudden-Death rim burn
    if (!this.testDriveMode && this.tick >= SIM_CONFIG.suddenDeathStartTick) {
      if (!this.suddenDeathActive) {
        this.suddenDeathActive = true;
        this.emitCue("CALLOUT", 0, -40, 1.35, 0, "#f97316", "SUDDEN DEATH!");
      }
      this.currentStartRadius = Math.max(
        SIM_CONFIG.suddenDeathMinRadius,
        this.currentStartRadius - SIM_CONFIG.suddenDeathShrinkPerSec * SIM_CONFIG.dt
      );
    }

    if (!this.testDriveMode && (this.mapSpec.hasLavaRim || this.suddenDeathActive)) {
      const burnDps =
        this.mapSpec.hasLavaRim && this.suddenDeathActive
          ? SIM_CONFIG.lavaRimBurnDps + 10
          : this.mapSpec.hasLavaRim
            ? SIM_CONFIG.lavaRimBurnDps
            : SIM_CONFIG.suddenDeathBurnDps;
      const burnPerTick = burnDps * SIM_CONFIG.dt;
      for (let i = 0; i < this.creatures.length; i++) {
        const c = this.creatures[i];
        if (!c.alive) continue;
        if (Math.hypot(c.x, c.y) > this.currentStartRadius) {
          c.hp = Math.max(0, c.hp - burnPerTick);
          if (this.tick % 12 === 0) {
            c.hitFlashTicks = Math.max(c.hitFlashTicks, 5);
            this.emitCue("ACID_HIT", c.x, c.y, 0.75, 22, "#f97316");
          }
          if (c.hp <= 0 && c.alive) {
            this.markCreatureEliminated(c, "#f97316", "SCORCHED!");
          }
        }
      }
    }

    // 2b. Age and prune hydrodynamic wake nodes
    if (this.wakeNodes.length > 0) {
      let writeIdx = 0;
      for (let i = 0; i < this.wakeNodes.length; i++) {
        const wn = this.wakeNodes[i];
        wn.ticksRemaining--;
        if (wn.ticksRemaining > 0) {
          this.wakeNodes[writeIdx++] = wn;
        }
      }
      this.wakeNodes.length = writeIdx;
    }

    // 2c. Age & detonate ignited Ink Clouds, and decay transient Electric Arcs
    if (this.inkClouds.length > 0) {
      const nextClouds: InkCloudEntity[] = [];
      for (let i = 0; i < this.inkClouds.length; i++) {
        const cloud = this.inkClouds[i];
        cloud.ticksRemaining--;
        if (cloud.ignitedTicks > 0) {
          cloud.ignitedTicks--;
          if (cloud.ignitedTicks === 0) {
            this.detonateInkCloud(cloud);
            continue;
          }
        }
        if (cloud.ticksRemaining > 0) {
          nextClouds.push(cloud);
        }
      }
      this.inkClouds = nextClouds;
    }

    if (this.electricArcs.length > 0) {
      const nextArcs: ElectricArcVisual[] = [];
      for (let i = 0; i < this.electricArcs.length; i++) {
        const arc = this.electricArcs[i];
        arc.ticksRemaining--;
        if (arc.ticksRemaining > 0) nextArcs.push(arc);
      }
      this.electricArcs = nextArcs;
    }

    // 3. Tick creature timers, buffs, Mitosis clones, & active organ triggers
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
      if (c.superchargeTicks > 0) c.superchargeTicks--;
      if (c.apexSurgeTicks > 0) c.apexSurgeTicks--;
      if (c.recentBlastHitTicks > 0) c.recentBlastHitTicks--;
      if (c.turnStaggerTicks > 0) c.turnStaggerTicks--;
      if (c.slipstreamTicks > 0) c.slipstreamTicks--;
      if (c.hydroDisruptTicks > 0) c.hydroDisruptTicks--;

      // Drifter Core Neural Membrane passive severed-limb regrow (Small/Medium limbs)
      const passiveRegrowTicks = CORE_BODY_PLANS[c.coreBodyPlan]?.passiveLimbRegrowTicks ?? 0;
      if (!c.isClone && passiveRegrowTicks > 0) {
        const hasRegrowableLimb = c.organs.some(
          (o) => o.severed && ORGAN_SPECS[o.node.organId].sizeClass !== "LARGE"
        );
        if (hasRegrowableLimb) {
          c.drifterRegrowTimerTicks++;
          if (c.drifterRegrowTimerTicks >= passiveRegrowTicks) {
            c.drifterRegrowTimerTicks = 0;
            this.regrowOneSeveredLimb(c, true);
          }
        } else {
          c.drifterRegrowTimerTicks = 0;
        }
      }

      const speed = Math.hypot(c.vx, c.vy);
      if (
        !c.isClone &&
        speed >= SIM_CONFIG.wakeMinSpeed &&
        this.tick % SIM_CONFIG.wakeSampleIntervalTicks === 0
      ) {
        const ux = c.vx / speed;
        const uy = c.vy / speed;
        this.wakeNodes.push({
          ownerId: c.id,
          x: c.x - ux * c.coreRadius,
          y: c.y - uy * c.coreRadius,
          vx: ux,
          vy: uy,
          ticksRemaining: SIM_CONFIG.wakeLifetimeTicks,
        });
      }
      if (!c.isClone && speed >= 60 && this.wakeNodes.length > 0) {
        const ux = c.vx / speed;
        const uy = c.vy / speed;
        const capR = SIM_CONFIG.wakeCaptureRadius + c.coreRadius * 0.5;
        const capRSq = capR * capR;
        for (let w = 0; w < this.wakeNodes.length; w++) {
          const wn = this.wakeNodes[w];
          if (wn.ownerId === c.id) continue;
          const dx = c.x - wn.x;
          const dy = c.y - wn.y;
          if (dx * dx + dy * dy <= capRSq && ux * wn.vx + uy * wn.vy > 0.25) {
            c.slipstreamTicks = SIM_CONFIG.wakeSlipstreamHoldTicks;
            break;
          }
        }
      }
      c.wobblePhase += 0.14 + Math.min(0.28, speed * 0.0005);
      c.wobbleAmp = Math.max(0.035, c.wobbleAmp * 0.92);

      let input = inputsByCreatureId[c.id];
      if (!input) {
        input = c.isClone ? this.computeCloneInput(c) : EMPTY_INPUT;
      }
      c.lastThrottle = Math.max(
        Math.abs(input.throttle),
        Math.hypot(input.moveX, input.moveY)
      );
      c.lastBoost = input.boost;

      const bossCdMult = c.isBoss
        ? c.bossPhase === 3
          ? 1.45
          : c.bossPhase === 2
            ? 1.28
            : 1
        : 1;
      const cdRate = getCooldownSpeedMultiplier(c) * bossCdMult;

      for (let o = 0; o < c.organs.length; o++) {
        const organ = c.organs[o];
        if (organ.flashTicks > 0) organ.flashTicks--;
        if (organ.readyPulseTicks > 0) organ.readyPulseTicks--;
        if (organ.synergyCooldownTicks > 0) organ.synergyCooldownTicks--;

        if (organ.severed) {
          organ.telegraphTicks = 0;
          continue;
        }

        if (organ.cooldownTicks > 0) {
          const prevCd = organ.cooldownTicks;
          const fracKey = `${c.id}:${o}`;
          const prevFrac = this.cooldownFractions.get(fracKey) ?? 0;
          const totalDec = prevFrac + cdRate;
          const whole = Math.floor(totalDec);
          this.cooldownFractions.set(fracKey, totalDec - whole);
          organ.cooldownTicks = Math.max(0, organ.cooldownTicks - whole);
          if (prevCd > 0 && organ.cooldownTicks === 0 && organ.maxCooldownTicks >= 20) {
            organ.readyPulseTicks = 18;
          }
        }

        if (organ.disabledTicks > 0) {
          organ.telegraphTicks = 0;
          organ.disabledTicks--;
          if (organ.disabledTicks === 0) {
            recomputeMassProperties(c);
          }
          continue;
        }

        if (organ.node.organId === "BONE_SPIKE") {
          const hasSuperheat = nodeHasSynergy(
            c.activeSynergies,
            organ.node.nodeId,
            "SUPERHEATED_LANCE"
          );
          organ.superheated =
            hasSuperheat &&
            (input.boost || speed > SIM_CONFIG.synergySuperheatedSpeedThreshold);
        } else {
          organ.superheated = false;
        }

        let telegraphReleased = false;
        if (organ.telegraphTicks && organ.telegraphTicks > 0) {
          organ.telegraphTicks--;
          if (organ.telegraphTicks === 0) {
            telegraphReleased = true;
          }
        }

        if (organ.node.organId === "VOLTAIC_NODE") {
          const chargeGain =
            0.16 + Math.min(0.68, speed * 0.0014 + Math.abs(c.angularVelocity) * 0.085);
          organ.voltaicCharge = Math.min(100, (organ.voltaicCharge ?? 0) + chargeGain);
        }

        const plugin = ORGAN_PLUGINS[organ.node.organId];
        if (plugin.onTickActive) {
          plugin.onTickActive(hookCtx, c, organ, o, input, false, telegraphReleased);
        }
      }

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
        if (c && c.alive && org && !org.severed && org.disabledTicks === 0) {
          const plugin = ORGAN_PLUGINS[org.node.organId];
          if (plugin.onTickActive) {
            plugin.onTickActive(hookCtx, c, org, df.organIndex, EMPTY_INPUT, true);
          }
        }
      } else {
        remainingDelayed.push(df);
      }
    }
    this.pendingDelayedFires = remainingDelayed;

    // 3c. SLINGSHOT_WHIP check
    for (let i = 0; i < this.tethers.length; i++) {
      const t = this.tethers[i];
      if (t.ticksRemaining <= 0 || t.targetToyId) continue;
      const src = this.creatures.find((c) => c.id === t.sourceCreatureId);
      const tgt = this.creatures.find((c) => c.id === t.targetCreatureId);
      if (!src || !tgt || !src.alive || !tgt.alive) continue;

      const bumperNodeId = getSynergyPartnerNodeId(
        src.activeSynergies,
        t.sourceNodeId,
        "SLINGSHOT_WHIP"
      );
      if (bumperNodeId === null) continue;
      const bumper = src.organs.find(
        (o) => !o.severed && o.node.nodeId === bumperNodeId
      );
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

    // 3d. Voltaic Node twin-node Tripwire arcs & Tesla Tether periodic shock pulses
    this.stepVoltaicTripwiresAndTeslaTethers();

    // 4. Step 240 Hz rigid-body physics substeps
    const physicsResult = stepPhysicsSubsteps(
      this.creatures,
      this.arenaToys,
      this.edibleScrap,
      this.tethers,
      this.arenaRadius,
      this.currentStartRadius,
      (creature, subDt) => {
        const input =
          inputsByCreatureId[creature.id] ??
          (creature.isClone ? this.computeCloneInput(creature) : EMPTY_INPUT);
        let autoAimAngle: number | undefined;
        const scheme = input.scheme ?? "MOUSE_AIM";
        const isHumanControlled = creature.isHuman ?? creature.isPlayer;
        if (isHumanControlled && scheme === "KEYBOARD") {
          let bestDist: number = SIM_CONFIG.directionalTargetAimMaxDist;
          let bestTarget: CreatureEntity | null = null;
          for (let c = 0; c < this.creatures.length; c++) {
            const other = this.creatures[c];
            if (!other.alive || other.id === creature.id) continue;
            if (other.isClone && other.ownerCreatureId === creature.id) continue;
            if (areCreaturesAllied(creature, other)) continue;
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
          if (organ.severed || organ.disabledTicks > 0) continue;
          const plugin = ORGAN_PLUGINS[organ.node.organId];
          if (plugin.onSubstepForce) {
            plugin.onSubstepForce(creature, organ, input);
          }
        }

        if (input.boost && hasMutation(creature, "GRAVITY_STOMACH")) {
          this.applyGravityStomachForces(creature, subDt);
        }

        if (this.inkClouds.length > 0) {
          this.applyInkCloudSubstepForces(creature);
        }
      },
      this.physicsOptions
    );

    if (physicsResult.maxPenetration > this.maxPenetrationSeen) {
      this.maxPenetrationSeen = physicsResult.maxPenetration;
    }
    this.lastContacts = physicsResult.contacts;

    // 5. Dispatch Creature-vs-Creature ContactEvents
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

      if (areCreaturesAllied(bodyA, bodyB)) continue;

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

      if (ev.closingSpeed >= SIM_CONFIG.passiveImpactDamageThreshold) {
        const excess = ev.closingSpeed - SIM_CONFIG.passiveImpactDamageThreshold;
        const baseDmg = Math.min(
          SIM_CONFIG.passiveImpactMaxDamage,
          excess * SIM_CONFIG.passiveImpactDamageScale
        );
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

      // Both sides of a contact land simultaneously: capture B's organ state before A's hit
      // resolves, so A severing or killing B can't cancel B's half of the trade. Otherwise the
      // lower spawn slot (always the multiplayer host) wins most mutual clashes.
      const contactOrganB =
        ev.partB.kind === "ORGAN" && ev.partB.organIndex !== null
          ? bodyB.organs[ev.partB.organIndex]
          : undefined;
      const organBWasActive =
        contactOrganB !== undefined &&
        !contactOrganB.severed &&
        contactOrganB.disabledTicks === 0;

      if (ev.partA.kind === "ORGAN" && ev.partA.organIndex !== null && ev.partA.organId !== null) {
        const organA = bodyA.organs[ev.partA.organIndex];
        const pluginA = ORGAN_PLUGINS[ev.partA.organId];
        if (organA && !organA.severed && organA.disabledTicks === 0 && pluginA.onContact) {
          const prevHp = bodyB.hp;
          pluginA.onContact(hookCtx, bodyA, organA, bodyB, ev.partB, ev, ev.normalX, ev.normalY);
          const dealt = Math.max(0, prevHp - bodyB.hp);
          if (dealt > 0) this.applyKineticVampirism(bodyA, ev.closingSpeed, dealt);
        }
      }

      if (bodyA.alive && contactOrganB && organBWasActive && ev.partB.organId !== null) {
        const organB = contactOrganB;
        const pluginB = ORGAN_PLUGINS[ev.partB.organId];
        if (pluginB.onContact) {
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
          if (dealt > 0 && bodyB.alive) this.applyKineticVampirism(bodyB, ev.closingSpeed, dealt);
        }
      }
    }

    // 5b. Dispatch Arena Toy Contact Events (Spore Mines & Reef Rocks)
    for (let i = 0; i < physicsResult.toyContacts.length; i++) {
      const tc = physicsResult.toyContacts[i];
      const toy = this.arenaToys.find((t) => t.id === tc.toyId);
      if (!toy || toy.disabledTicks > 0) continue;

      if (toy.kind === "REEF_ROCK") {
        toy.flashTicks = 8;
        if (tc.closingSpeed > 75) {
          this.emitCue(
            "REEF_BOUNCE",
            tc.worldX,
            tc.worldY,
            Math.min(1.1, tc.closingSpeed / 260),
            36,
            "#64748b"
          );
        }
      } else if (toy.kind === "SPORE_MINE") {
        toy.flashTicks = 10;
        const isArmed = Boolean(toy.armedTicks && toy.armedTicks > 0);
        if (isArmed) {
          const isSelfGrace =
            toy.armedByCreatureId === tc.creatureId && (toy.armGraceTicks ?? 0) > 0;
          if (!isSelfGrace) {
            this.detonateSporeMine(toy);
          }
        } else {
          const isBatOrgan =
            tc.creaturePart.organId === "BUMPER_SAC" || tc.creaturePart.organId === "BONE_SPIKE";
          if (tc.closingSpeed >= SIM_CONFIG.sporeMineInstantTriggerSpeed) {
            this.detonateSporeMine(toy);
          } else if (tc.closingSpeed >= SIM_CONFIG.sporeMineBatMinSpeed) {
            // Bat the Spore Mine like a billiard depth-charge away from the hitter!
            const dx = toy.x - tc.worldX;
            const dy = toy.y - tc.worldY;
            const d = Math.hypot(dx, dy) || 1;
            const boost = SIM_CONFIG.sporeMineBatSpeedBoost * (isBatOrgan ? 1.18 : 0.92);
            applyImpulseToToy(toy, (dx / d) * toy.mass * boost, (dy / d) * toy.mass * boost);
            toy.armedTicks = SIM_CONFIG.sporeMineArmFuseTicks;
            toy.armedByCreatureId = tc.creatureId;
            toy.armGraceTicks = SIM_CONFIG.sporeMineArmGraceTicks;
            this.emitCue(
              "BUMPER_BOING",
              tc.worldX,
              tc.worldY,
              0.95,
              30,
              "#f97316",
              isBatOrgan ? "BATTED!" : "ARMED!",
              tc.creatureId
            );
          } else if (tc.closingSpeed > 55) {
            this.emitCue("BUMPER_BOING", tc.worldX, tc.worldY, 0.65, 24, "#fb923c");
          }
        }
      }
    }

    // 6. Update & collide projectiles (vs Creatures & Arena Toys)
    this.stepProjectilesAndCollisions();

    // 7. Check Edible Scrap & Biomass Bloom pickups
    this.checkPickups();

    // 8. Tick tether lifetimes
    const activeTethers: TetherConstraint[] = [];
    for (let i = 0; i < this.tethers.length; i++) {
      const t = this.tethers[i];
      t.ticksRemaining--;
      const src = creatureById.get(t.sourceCreatureId);
      if (t.ticksRemaining <= 0 || !src || !src.alive) continue;

      const srcOrgan = src.organs.find((o) => o.node.nodeId === t.sourceNodeId);
      if (!srcOrgan || srcOrgan.severed) continue;

      if (t.anchorWorldX !== undefined && t.anchorWorldY !== undefined) {
        if (t.targetToyId && t.targetToyId > 0) {
          const toy = this.arenaToys.find((at) => at.id === t.targetToyId);
          if (toy && toy.disabledTicks === 0) activeTethers.push(t);
        } else {
          activeTethers.push(t);
        }
      } else if (t.targetToyId && t.targetToyId > 0) {
        const toy = this.arenaToys.find((at) => at.id === t.targetToyId);
        if (toy && toy.disabledTicks === 0) activeTethers.push(t);
      } else {
        const tgt = creatureById.get(t.targetCreatureId);
        if (tgt && tgt.alive) activeTethers.push(t);
      }
    }
    this.tethers = activeTethers;

    // 9. Check match victory condition (team-aware for Leviathan Hunt; FFA/Duel otherwise)
    const nonClones = this.creatures.filter((c) => !c.isClone);
    if (!this.testDriveMode && this.winnerId === null && nonClones.length > 1) {
      const aliveList = nonClones.filter((c) => c.alive);
      const hasTeams = nonClones.some((c) => c.teamId !== undefined);
      const hasBoss = nonClones.some((c) => c.isBoss);
      const maxTicks = hasBoss ? 7200 : SIM_CONFIG.maxMatchTicks;

      if (hasTeams) {
        const aliveTeams = new Set<number>();
        for (let i = 0; i < aliveList.length; i++) {
          if (aliveList[i].teamId !== undefined) {
            aliveTeams.add(aliveList[i].teamId!);
          }
        }
        if (aliveTeams.size === 1) {
          const winTeam = Array.from(aliveTeams)[0];
          this.winnerTeamId = winTeam;
          const playerWin = nonClones.find((c) => c.isPlayer && c.teamId === winTeam);
          const survivor = aliveList.find((c) => c.teamId === winTeam) ?? aliveList[0];
          this.winnerId = (playerWin ?? survivor).blueprintId;
        } else if (aliveTeams.size === 0) {
          this.winnerTeamId = null;
          this.winnerId = "DRAW";
        } else if (this.tick >= maxTicks) {
          // Timeout: team with higher aggregate HP% wins
          const hpSumByTeam = new Map<number, { hp: number; maxHp: number }>();
          for (let i = 0; i < nonClones.length; i++) {
            const c = nonClones[i];
            if (c.teamId === undefined) continue;
            const entry = hpSumByTeam.get(c.teamId) ?? { hp: 0, maxHp: 0 };
            entry.hp += c.alive ? c.hp : 0;
            entry.maxHp += c.maxHp;
            hpSumByTeam.set(c.teamId, entry);
          }
          let bestTeam = Array.from(aliveTeams)[0];
          let bestFrac = -1;
          for (const [tid, agg] of hpSumByTeam.entries()) {
            const frac = agg.maxHp > 0 ? agg.hp / agg.maxHp : 0;
            if (frac > bestFrac) {
              bestFrac = frac;
              bestTeam = tid;
            }
          }
          this.winnerTeamId = bestTeam;
          const playerWin = nonClones.find((c) => c.isPlayer && c.teamId === bestTeam);
          const survivor = aliveList.find((c) => c.teamId === bestTeam) ?? aliveList[0];
          this.winnerId = (playerWin ?? survivor).blueprintId;
        }
      } else {
        if (aliveList.length === 1) {
          this.winnerId = aliveList[0].blueprintId;
        } else if (aliveList.length === 0) {
          this.winnerId = "DRAW";
        } else if (this.tick >= maxTicks) {
          aliveList.sort((a, b) => {
            if (Math.abs(b.hp - a.hp) > 0.01) return b.hp - a.hp;
            return Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y);
          });
          this.winnerId = aliveList[0].blueprintId;
        }
      }
    }

    return this.getSnapshot();
  }

  /**
   * Live-Graft Pit: attempts to attach a scavenged organ live onto `cr` while respecting
   * S/M/L branch depth, overlap clearance, and the Live-Graft biomass cap.
   */
  private tryLiveGraftOrgan(cr: CreatureEntity, organId: OrganId): boolean {
    if (cr.isBoss || cr.isClone) return false;
    if (cr.organs.length >= SIM_CONFIG.maxOrgansPerCreature) return false;

    const activeNodes = cr.organs.filter((o) => !o.severed).map((o) => o.node);
    const currentBiomass = computeTotalBiomass(activeNodes);
    const spec = ORGAN_SPECS[organId];
    if (currentBiomass + spec.biomassCost > this.liveGraftBiomassCap) {
      return false;
    }

    const nextNodeId = generateNextNodeId(cr.organs.map((o) => o.node));
    const baseAngle = this.prng.range(0, Math.PI * 2);
    const probeRadii = [cr.coreRadius + spec.radius + 4, cr.coreRadius + spec.radius + 46];

    let snappedNode: ReturnType<typeof snapOrganToSurface>["node"] | null = null;
    for (let rIdx = 0; rIdx < probeRadii.length && !snappedNode; rIdx++) {
      const probeR = probeRadii[rIdx];
      for (let step = 0; step < 12; step++) {
        const ang = baseAngle + (step / 12) * Math.PI * 2;
        const res = snapOrganToSurface({
          existingNodes: activeNodes,
          organId,
          cursorLocalX: Math.cos(ang) * probeR,
          cursorLocalY: Math.sin(ang) * probeR,
          biomassBudget: this.liveGraftBiomassCap,
          nodeId: nextNodeId,
          coreBodyPlan: cr.coreBodyPlan,
        });
        if (res.valid) {
          snappedNode = res.node;
          break;
        }
      }
    }

    if (!snappedNode) return false;

    const prevSynKeys = new Set(cr.activeSynergies.map((s) => `${s.id}:${s.nodeIdA},${s.nodeIdB}`));
    const mounted: MountedOrganState = {
      node: { ...snappedNode },
      localX: snappedNode.localX,
      localY: snappedNode.localY,
      worldX: cr.x,
      worldY: cr.y,
      worldAngle: cr.angle + snappedNode.mountAngleRad,
      radius: spec.radius,
      mass: spec.mass,
      restitution: spec.restitution,
      hp: spec.limbMaxHp,
      maxHp: spec.limbMaxHp,
      severed: false,
      cooldownTicks: 0,
      maxCooldownTicks: spec.burstCooldownTicks ?? spec.cooldownTicks ?? 0,
      readyPulseTicks: 18,
      disabledTicks: 0,
      flashTicks: 16,
      synergyCooldownTicks: 0,
      superheated: false,
      tipSpeed: 0,
      voltaicCharge: organId === "VOLTAIC_NODE" ? 45 : undefined,
    };

    cr.organs.push(mounted);
    cr.graftCount = (cr.graftCount ?? 0) + 1;
    recomputeCreatureSynergies(cr);
    recomputeMassProperties(cr);
    syncOrganWorldTransforms(cr);

    this.emitCue(
      "LIMB_GRAFT",
      mounted.worldX,
      mounted.worldY,
      1.15,
      44,
      "#34d399",
      `GRAFTED ${spec.shortLabel.toUpperCase()}!`,
      cr.id,
      cr.id,
      organId
    );

    // Announce newly discovered mid-match synergy!
    for (let i = 0; i < cr.activeSynergies.length; i++) {
      const syn = cr.activeSynergies[i];
      const key = `${syn.id}:${syn.nodeIdA},${syn.nodeIdB}`;
      if (!prevSynKeys.has(key)) {
        const synSpec = SYNERGY_SPECS[syn.id];
        this.emitCue(
          "CALLOUT",
          cr.x,
          cr.y - cr.coreRadius - 24,
          1.2,
          0,
          synSpec.color,
          `${synSpec.name.toUpperCase()}!`,
          cr.id,
          cr.id
        );
        break;
      }
    }

    return true;
  }

  /**
   * Live-Graft Pit: periodically drifts wild graftable organs into the basin so early skirmishes
   * have steady evolutionary fuel even before the first limb sever or KO.
   */
  private maybeSpawnLiveGraftWildScrap(): void {
    if (this.testDriveMode) return;
    const isInitialWave = this.tick === 120;
    const isPeriodicWave =
      this.tick > 120 &&
      (this.tick - 120) % SIM_CONFIG.liveGraftWildScrapIntervalTicks === 0;
    if (!isInitialWave && !isPeriodicWave) return;

    const toSpawn = isInitialWave ? 2 : 1;
    for (let k = 0; k < toSpawn; k++) {
      if (this.edibleScrap.length >= SIM_CONFIG.liveGraftMaxWildScrap) break;
      let sx = 0;
      let sy = 0;
      for (let attempt = 0; attempt < 8; attempt++) {
        const ang = this.prng.range(0, Math.PI * 2);
        const maxR = Math.max(180, this.currentStartRadius - 170);
        const dist = this.prng.range(110, maxR);
        const cx = Math.cos(ang) * dist;
        const cy = Math.sin(ang) * dist;
        const blocked = this.arenaToys.some(
          (t) => t.kind === "REEF_ROCK" && Math.hypot(t.x - cx, t.y - cy) < t.radius + 60
        );
        sx = cx;
        sy = cy;
        if (!blocked) break;
      }

      const organId = ALL_ORGAN_IDS[this.prng.int(0, ALL_ORGAN_IDS.length - 1)];
      this.edibleScrap.push(
        createEdibleScrapEntity({
          id: this.nextEntityId++,
          organId,
          sourceCreatureId: 0,
          color: ORGAN_SPECS[organId].accentColor,
          x: sx,
          y: sy,
          vx: this.prng.range(-26, 26),
          vy: this.prng.range(-26, 26),
          angle: this.prng.range(0, Math.PI * 2),
          angularVelocity: this.prng.range(-2.2, 2.2),
          pickupImmunityTicks: 0,
        })
      );
    }
  }

  /**
   * Leviathan Hunt: drives deterministic 3-phase Boss transitions (65% -> Frenzy, 30% -> Voltaic Meltdown)
   * and periodic Phase 3 radial Voltaic overload arcs.
   */
  private stepBossPhases(): void {
    if (this.testDriveMode) return;
    const boss = this.creatures.find((c) => c.isBoss && c.alive);
    if (!boss) return;

    const hpFrac = boss.hp / Math.max(1, boss.maxHp);
    const currentPhase = boss.bossPhase ?? 1;

    if (currentPhase < 2 && hpFrac <= SIM_CONFIG.bossPhase2HpFrac) {
      boss.bossPhase = 2;
      this.emitCue(
        "BOSS_PHASE",
        boss.x,
        boss.y,
        1.4,
        290,
        "#f97316",
        "PHASE II: ABYSSAL FRENZY!",
        boss.id
      );
      this.hitStopTicks = Math.max(this.hitStopTicks, 4);

      // Shockwave pushes nearby hunters back and spawns an Ink Cloud shroud
      for (let i = 0; i < this.creatures.length; i++) {
        const other = this.creatures[i];
        if (!other.alive || other.id === boss.id || areCreaturesAllied(boss, other)) continue;
        const dx = other.x - boss.x;
        const dy = other.y - boss.y;
        const dist = Math.hypot(dx, dy) || 1;
        if (dist <= 340) {
          const falloff = Math.max(0.4, 1 - dist / 380);
          this.applyScaledKnockback(
            other,
            (dx / dist) * 9500 * falloff,
            (dy / dist) * 9500 * falloff,
            other.x,
            other.y
          );
        }
      }

      this.spawnInkCloud(boss, boss.x, boss.y, 170, 270, true);

      // Shed badly battered Chitin Plates into healing scrap for the hunters
      for (let o = 0; o < boss.organs.length; o++) {
        const org = boss.organs[o];
        if (!org.severed && org.node.organId === "CHITIN_PLATE" && org.hp < org.maxHp * 0.7) {
          this.severLimbCascade(boss, org);
        }
      }
    } else if (currentPhase < 3 && hpFrac <= SIM_CONFIG.bossPhase3HpFrac) {
      boss.bossPhase = 3;
      boss.apexSurgeTicks = Math.max(boss.apexSurgeTicks, 600);
      this.bossVoltaicTimerTicks = 75;
      this.currentStartRadius = Math.max(520, this.currentStartRadius - 120);
      this.emitCue(
        "BOSS_PHASE",
        boss.x,
        boss.y,
        1.5,
        340,
        "#f43f5e",
        "PHASE III: VOLTAIC MELTDOWN!",
        boss.id
      );
      this.hitStopTicks = Math.max(this.hitStopTicks, 5);

      for (let i = 0; i < this.creatures.length; i++) {
        const other = this.creatures[i];
        if (!other.alive || other.id === boss.id || areCreaturesAllied(boss, other)) continue;
        const dx = other.x - boss.x;
        const dy = other.y - boss.y;
        const dist = Math.hypot(dx, dy) || 1;
        if (dist <= 360) {
          const falloff = Math.max(0.45, 1 - dist / 400);
          this.applyScaledKnockback(
            other,
            (dx / dist) * 11200 * falloff,
            (dy / dist) * 11200 * falloff,
            other.x,
            other.y
          );
        }
      }
    }

    if ((boss.bossPhase ?? 1) >= 3) {
      if (this.bossVoltaicTimerTicks > 0) {
        this.bossVoltaicTimerTicks--;
      } else {
        this.bossVoltaicTimerTicks = SIM_CONFIG.bossPhase3VoltaicIntervalTicks;
        let hitAny = false;
        for (let i = 0; i < this.creatures.length; i++) {
          const target = this.creatures[i];
          if (!target.alive || target.id === boss.id || areCreaturesAllied(boss, target)) continue;
          const dx = target.x - boss.x;
          const dy = target.y - boss.y;
          const dist = Math.hypot(dx, dy);
          if (dist - target.coreRadius > SIM_CONFIG.bossPhase3VoltaicRange) continue;
          hitAny = true;
          const nx = dist > 1e-4 ? dx / dist : 1;
          const ny = dist > 1e-4 ? dy / dist : 0;
          this.applyScaledKnockback(target, nx * 4200, ny * 4200, target.x, target.y);
          const part = findFacingPart(target, boss.x, boss.y);
          this.applyDamage(
            target,
            SIM_CONFIG.bossPhase3VoltaicDamage,
            part,
            boss.x,
            boss.y,
            boss,
            true,
            "VOLTAIC_NODE"
          );
          target.hydroDisruptTicks = Math.max(target.hydroDisruptTicks, 36);
          this.electricArcs.push({
            id: this.nextEntityId++,
            sourceCreatureId: boss.id,
            x1: boss.x,
            y1: boss.y,
            x2: target.x,
            y2: target.y,
            kind: "DISCHARGE",
            ticksRemaining: 14,
            color: "#f43f5e",
          });
        }
        if (hitAny) {
          this.emitCue(
            "VOLTAIC_ZAP",
            boss.x,
            boss.y,
            1.25,
            SIM_CONFIG.bossPhase3VoltaicRange,
            "#f43f5e",
            "MELTDOWN ARC!",
            boss.id,
            undefined,
            "VOLTAIC_NODE"
          );
        }
      }
    }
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
        `+${Math.round(heal)} HP`,
        attacker.id,
        attacker.id
      );
    }
  }

  private applyGravityStomachForces(creature: CreatureEntity, subDt: number): void {
    const rMax = SIM_CONFIG.mutationGravityRadius;

    for (let i = 0; i < this.creatures.length; i++) {
      const other = this.creatures[i];
      if (!other.alive || other.id === creature.id) continue;
      if (other.isClone && other.ownerCreatureId === creature.id) continue;
      if (areCreaturesAllied(creature, other)) continue;
      const dx = creature.x - other.x;
      const dy = creature.y - other.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 36 && dist <= rMax) {
        const pull = SIM_CONFIG.mutationGravityForceCreatures * (1 - dist / (rMax * 1.15));
        applyForceAtWorldPoint(other, (dx / dist) * pull, (dy / dist) * pull, other.x, other.y);
      }
    }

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

    for (let i = 0; i < this.edibleScrap.length; i++) {
      const s = this.edibleScrap[i];
      const dx = creature.x - s.x;
      const dy = creature.y - s.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 16 && dist <= rMax * 1.2) {
        const pull = SIM_CONFIG.mutationGravityForceScrap * (1 - dist / (rMax * 1.3));
        applyForceToScrap(s, (dx / dist) * pull, (dy / dist) * pull);
      }
    }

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

  private applyInkCloudSubstepForces(creature: CreatureEntity): void {
    for (let i = 0; i < this.inkClouds.length; i++) {
      const cloud = this.inkClouds[i];
      if (cloud.ownerCreatureId === creature.id) continue;
      if (creature.isClone && creature.ownerCreatureId === cloud.ownerCreatureId) continue;
      const cloudOwner = this.creatures.find((c) => c.id === cloud.ownerCreatureId);
      if (cloudOwner && areCreaturesAllied(cloudOwner, creature)) continue;

      const dx = cloud.x - creature.x;
      const dy = cloud.y - creature.y;
      const dist = Math.hypot(dx, dy);
      if (dist > cloud.radius + creature.coreRadius * 0.55) continue;

      // Viscous fluid drag dampens enemy speed inside the ink plume
      const dragForceScale = (1 - SIM_CONFIG.inkCloudEnemyThrustMult) * 14.5 * creature.totalMass;
      applyForceAtWorldPoint(
        creature,
        -creature.vx * dragForceScale,
        -creature.vy * dragForceScale,
        creature.x,
        creature.y
      );

      // WHIRLPOOL_GULLET soft inward vortex pull toward cloud center / Maw
      if (cloud.hasWhirlpool && dist > 26) {
        const pull = SIM_CONFIG.synergyWhirlpoolPullForce * (1 - dist / (cloud.radius * 1.45));
        applyForceAtWorldPoint(
          creature,
          (dx / dist) * pull,
          (dy / dist) * pull,
          creature.x,
          creature.y
        );
      }
    }

    // Pull Edible Scrap gently into WHIRLPOOL_GULLET clouds (run once per creature pass only for cloud owner)
    for (let i = 0; i < this.inkClouds.length; i++) {
      const cloud = this.inkClouds[i];
      if (!cloud.hasWhirlpool || cloud.ownerCreatureId !== creature.id) continue;
      for (let s = 0; s < this.edibleScrap.length; s++) {
        const scrap = this.edibleScrap[s];
        const dx = cloud.x - scrap.x;
        const dy = cloud.y - scrap.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 14 && dist <= cloud.radius * 1.35) {
          applyForceToScrap(
            scrap,
            (dx / dist) * SIM_CONFIG.synergyWhirlpoolPullForce * 0.9,
            (dy / dist) * SIM_CONFIG.synergyWhirlpoolPullForce * 0.9
          );
        }
      }
    }
  }

  private stepVoltaicTripwiresAndTeslaTethers(): void {
    const voltSpec = ORGAN_SPECS.VOLTAIC_NODE;
    const maxTripDist = SIM_CONFIG.voltaicTripwireMaxDist;

    // 1. Twin Voltaic Node live Tripwires
    for (let c = 0; c < this.creatures.length; c++) {
      const owner = this.creatures[c];
      if (!owner.alive) continue;
      const volts: MountedOrganState[] = [];
      for (let o = 0; o < owner.organs.length; o++) {
        const org = owner.organs[o];
        if (!org.severed && org.disabledTicks === 0 && org.node.organId === "VOLTAIC_NODE") {
          volts.push(org);
        }
      }
      if (volts.length < 2) continue;

      for (let a = 0; a < volts.length; a++) {
        for (let b = a + 1; b < volts.length; b++) {
          const va = volts[a];
          const vb = volts[b];
          const wireLen = Math.hypot(vb.worldX - va.worldX, vb.worldY - va.worldY);
          if (wireLen < 18 || wireLen > maxTripDist) continue;

          this.electricArcs.push({
            id: this.nextEntityId++,
            sourceCreatureId: owner.id,
            x1: va.worldX,
            y1: va.worldY,
            x2: vb.worldX,
            y2: vb.worldY,
            kind: "TRIPWIRE",
            ticksRemaining: 2,
            color: voltSpec.accentColor,
          });

          if (va.synergyCooldownTicks > 0) continue;

          const segDx = vb.worldX - va.worldX;
          const segDy = vb.worldY - va.worldY;
          const segLenSq = segDx * segDx + segDy * segDy;

          for (let e = 0; e < this.creatures.length; e++) {
            const enemy = this.creatures[e];
            if (!enemy.alive || enemy.id === owner.id) continue;
            if (enemy.isClone && enemy.ownerCreatureId === owner.id) continue;
            if (areCreaturesAllied(owner, enemy)) continue;

            const tProj = Math.max(
              0,
              Math.min(
                1,
                ((enemy.x - va.worldX) * segDx + (enemy.y - va.worldY) * segDy) / segLenSq
              )
            );
            const closestX = va.worldX + segDx * tProj;
            const closestY = va.worldY + segDy * tProj;
            const dist = Math.hypot(enemy.x - closestX, enemy.y - closestY);
            if (dist <= enemy.coreRadius + 10) {
              va.synergyCooldownTicks = SIM_CONFIG.voltaicTripwireCooldownTicks;
              const part = findFacingPart(enemy, closestX, closestY);
              this.applyDamage(
                enemy,
                voltSpec.voltaicTripwireDamage ?? 8.5,
                part,
                closestX,
                closestY,
                owner,
                false,
                "VOLTAIC_NODE"
              );
              enemy.hydroDisruptTicks = Math.max(enemy.hydroDisruptTicks, 38);
              const nx = dist > 1e-4 ? (enemy.x - closestX) / dist : 0;
              const ny = dist > 1e-4 ? (enemy.y - closestY) / dist : -1;
              this.applyScaledKnockback(enemy, nx * 1600, ny * 1600, closestX, closestY);
              this.emitCue(
                "VOLTAIC_ZAP",
                closestX,
                closestY,
                0.85,
                28,
                voltSpec.accentColor,
                "TRIPWIRE!",
                owner.id,
                enemy.id,
                "VOLTAIC_NODE"
              );
              break;
            }
          }
        }
      }
    }

    // 2. Tesla Tether electrified Harpoon cables
    for (let i = 0; i < this.tethers.length; i++) {
      const t = this.tethers[i];
      if (!t.electrified || t.ticksRemaining <= 0) continue;
      const src = this.creatures.find((c) => c.id === t.sourceCreatureId);
      const tgt = this.creatures.find((c) => c.id === t.targetCreatureId);
      if (!src || !tgt || !src.alive || !tgt.alive) continue;
      const org = src.organs.find((o) => !o.severed && o.node.nodeId === t.sourceNodeId);
      if (!org) continue;

      this.electricArcs.push({
        id: this.nextEntityId++,
        sourceCreatureId: src.id,
        x1: org.worldX,
        y1: org.worldY,
        x2: tgt.x,
        y2: tgt.y,
        kind: "TETHER",
        ticksRemaining: 2,
        color: "#818cf8",
      });

      if (t.ticksRemaining % SIM_CONFIG.synergyTeslaTetherPulseTicks === 0) {
        const part = findFacingPart(tgt, org.worldX, org.worldY);
        this.applyDamage(
          tgt,
          SIM_CONFIG.synergyTeslaTetherDamage,
          part,
          org.worldX,
          org.worldY,
          src,
          false,
          "VOLTAIC_NODE"
        );
        tgt.hydroDisruptTicks = Math.max(tgt.hydroDisruptTicks, 32);
        this.recordSynergyProc(src.id, "TESLA_TETHER");
        this.emitCue(
          "VOLTAIC_ZAP",
          tgt.x,
          tgt.y,
          0.7,
          24,
          "#818cf8",
          "TESLA!",
          src.id,
          tgt.id,
          "VOLTAIC_NODE"
        );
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
      if (areCreaturesAllied(clone, c)) continue;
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
    const diff = wrapAngleRad(Math.atan2(dy, dx) - clone.angle);
    return {
      moveX: dx / dist,
      moveY: dy / dist,
      throttle: 1,
      turn: 0,
      boost: bestD < 160,
      firePrimary: Math.abs(diff) < 0.35 && bestD < 280,
      aimWorldX: target.x,
      aimWorldY: target.y,
      hasAimTarget: true,
      scheme: "MOUSE_AIM",
    };
  }

  private stepProjectilesAndCollisions(): void {
    // Apply Ink Cloud fluid drag & swirl deflection to enemy projectiles before advancing
    if (this.inkClouds.length > 0 && this.projectiles.length > 0) {
      for (let i = 0; i < this.projectiles.length; i++) {
        const p = this.projectiles[i];
        if (p.kind === "ANCHOR_HOOK") continue;
        const pOwner = this.creatures.find((cr) => cr.id === p.ownerCreatureId);
        for (let c = 0; c < this.inkClouds.length; c++) {
          const cloud = this.inkClouds[c];
          if (cloud.ownerCreatureId === p.ownerCreatureId) continue;
          const cOwner = this.creatures.find((cr) => cr.id === cloud.ownerCreatureId);
          if (pOwner && cOwner && areCreaturesAllied(pOwner, cOwner)) continue;
          const d = Math.hypot(p.x - cloud.x, p.y - cloud.y);
          if (d <= cloud.radius + p.radius) {
            applyFluidDragToProjectile(
              p,
              SIM_CONFIG.inkCloudProjectileDragRate,
              SIM_CONFIG.inkCloudProjectileDeflectAccel,
              cloud.x,
              cloud.y,
              SIM_CONFIG.dt
            );
            break;
          }
        }
      }
    }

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

      // 1. Check collision against Arena Toys (Spore Mines & Reef Rocks)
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

          if (toy.kind === "REEF_ROCK") {
            if (p.kind === "ANCHOR_HOOK" && p.sourceNodeId !== undefined) {
              const anchorSpec = ORGAN_SPECS.BIO_ANCHOR;
              const ax = toy.x + nx * toy.radius;
              const ay = toy.y + ny * toy.radius;
              const owner = this.creatures.find((c) => c.id === p.ownerCreatureId);
              const distToAnchor = owner ? Math.hypot(owner.x - ax, owner.y - ay) : 140;
              const latchDist = owner
                ? Math.max(66, Math.min(200, distToAnchor * 0.78))
                : anchorSpec.anchorRestLength ?? 140;
              this.addTetherConstraint({
                sourceCreatureId: p.ownerCreatureId,
                sourceNodeId: p.sourceNodeId,
                targetCreatureId: 0,
                targetToyId: toy.id,
                anchorWorldX: ax,
                anchorWorldY: ay,
                anchorKind: "ROCK",
                restLength: latchDist,
                stiffness: anchorSpec.anchorStiffness ?? 165,
                damping: anchorSpec.anchorDamping ?? 9.5,
                ticksRemaining: anchorSpec.anchorTetherTicks ?? 240,
              });
              if (owner && owner.alive && distToAnchor > 10) {
                const pullX = (ax - owner.x) / distToAnchor;
                const pullY = (ay - owner.y) / distToAnchor;
                const reel = SIM_CONFIG.anchorLatchReelImpulse;
                applyImpulseAtWorldPoint(owner, pullX * reel, pullY * reel, owner.x, owner.y);
              }
              toy.flashTicks = 10;
              this.emitCue(
                "ANCHOR_LATCH",
                ax,
                ay,
                1.0,
                30,
                anchorSpec.accentColor,
                "ANCHORED!",
                p.ownerCreatureId,
                p.ownerCreatureId,
                "BIO_ANCHOR"
              );
              consumed = true;
            } else if (p.kind === "BOMB_GLOB") {
              this.detonateBombGlob(p);
              consumed = true;
            } else {
              bounceProjectileOffToy(p, toy, nx, ny);
              toy.flashTicks = 8;
              this.emitCue("REEF_BOUNCE", p.x, p.y, 0.65, 24, "#94a3b8");
            }
          } else if (toy.kind === "SPORE_MINE") {
            if (p.kind === "HARPOON" && p.sourceNodeId !== undefined) {
              this.addTetherConstraint({
                sourceCreatureId: p.ownerCreatureId,
                sourceNodeId: p.sourceNodeId,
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
                "MINE LATCH!",
                p.ownerCreatureId,
                undefined,
                "HARPOON_TENDRIL"
              );
              consumed = true;
            } else {
              this.detonateSporeMine(toy);
              if (p.kind === "BOMB_GLOB") this.detonateBombGlob(p);
              consumed = true;
            }
          }
          break;
        }
      }

      if (consumed) continue;

      // 1b. Bio-Anchor Rim Latch when reaching outer current boundary
      if (p.kind === "ANCHOR_HOOK" && p.sourceNodeId !== undefined) {
        const distFromCenter = Math.hypot(p.x, p.y);
        if (distFromCenter >= this.currentStartRadius) {
          const anchorSpec = ORGAN_SPECS.BIO_ANCHOR;
          const ax = (p.x / distFromCenter) * this.currentStartRadius;
          const ay = (p.y / distFromCenter) * this.currentStartRadius;
          const owner = this.creatures.find((c) => c.id === p.ownerCreatureId);
          const distToAnchor = owner ? Math.hypot(owner.x - ax, owner.y - ay) : 140;
          const latchDist = owner
            ? Math.max(78, Math.min(220, distToAnchor * 0.78))
            : anchorSpec.anchorRestLength ?? 140;
          this.addTetherConstraint({
            sourceCreatureId: p.ownerCreatureId,
            sourceNodeId: p.sourceNodeId,
            targetCreatureId: 0,
            anchorWorldX: ax,
            anchorWorldY: ay,
            anchorKind: "RIM",
            restLength: latchDist,
            stiffness: anchorSpec.anchorStiffness ?? 165,
            damping: anchorSpec.anchorDamping ?? 9.5,
            ticksRemaining: anchorSpec.anchorTetherTicks ?? 240,
          });
          if (owner && owner.alive && distToAnchor > 10) {
            const pullX = (ax - owner.x) / distToAnchor;
            const pullY = (ay - owner.y) / distToAnchor;
            const reel = SIM_CONFIG.anchorLatchReelImpulse;
            applyImpulseAtWorldPoint(owner, pullX * reel, pullY * reel, owner.x, owner.y);
          }
          this.emitCue(
            "ANCHOR_LATCH",
            ax,
            ay,
            0.95,
            28,
            anchorSpec.accentColor,
            "RIM ANCHOR!",
            p.ownerCreatureId,
            p.ownerCreatureId,
            "BIO_ANCHOR"
          );
          continue;
        }
      }

      // 2. Check collision against enemy Creatures (with broad-phase boundingRadius!)
      const owner = this.creatures.find((c) => c.id === p.ownerCreatureId);
      for (let c = 0; c < this.creatures.length; c++) {
        const target = this.creatures[c];
        if (!target.alive || target.id === p.ownerCreatureId) continue;
        if (target.isClone && target.ownerCreatureId === p.ownerCreatureId) continue;
        if (owner && areCreaturesAllied(owner, target)) continue;
        if (p.hitCreatureIds?.includes(target.id)) continue;

        const broadP = target.boundingRadius + p.radius;
        const dxB = p.x - target.x;
        const dyB = p.y - target.y;
        if (dxB * dxB + dyB * dyB > broadP * broadP) continue;

        let hitPart: ContactPartRef | null = null;
        for (let o = 0; o < target.organs.length; o++) {
          const org = target.organs[o];
          if (org.severed || org.disabledTicks > 0) continue;
          const d = Math.hypot(p.x - org.worldX, p.y - org.worldY);
          if (d <= p.radius + org.radius) {
            hitPart = {
              kind: "ORGAN",
              organIndex: o,
              organId: org.node.organId,
              nodeId: org.node.nodeId,
            };
            break;
          }
        }
        if (!hitPart) {
          const dCore = Math.hypot(p.x - target.x, p.y - target.y);
          if (dCore <= p.radius + target.coreRadius) {
            hitPart = { kind: "CORE", organIndex: null, organId: null, nodeId: null };
          } else if (CORE_BODY_PLANS[target.coreBodyPlan]?.hasArticulatedTail) {
            const dTail = Math.hypot(p.x - target.tailWorldX, p.y - target.tailWorldY);
            if (dTail <= p.radius + CORE_BODY_PLANS[target.coreBodyPlan].tailRadius) {
              hitPart = { kind: "CORE", organIndex: null, organId: null, nodeId: null };
            }
          }
        }

        if (hitPart) {
          const pSpeed = Math.hypot(p.vx, p.vy) || 1;
          const dirX = p.vx / pSpeed;
          const dirY = p.vy / pSpeed;

          if (p.kind !== "BOMB_GLOB") {
            this.applyScaledKnockback(
              target,
              dirX * p.knockback,
              dirY * p.knockback,
              p.x,
              p.y
            );
          }
          const projSourceOrgan: OrganId =
            p.kind === "HARPOON"
              ? "HARPOON_TENDRIL"
              : p.kind === "ANCHOR_HOOK"
                ? "BIO_ANCHOR"
                : "RECOIL_SPITTER";
          this.applyDamage(
            target,
            p.damage,
            hitPart,
            p.x,
            p.y,
            owner,
            false,
            projSourceOrgan
          );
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
          } else if (p.kind === "ANCHOR_HOOK") {
            if (owner && owner.alive) {
              const dive = SIM_CONFIG.anchorEnemyDiveImpulse;
              applyImpulseAtWorldPoint(owner, dirX * dive, dirY * dive, owner.x, owner.y);
            }
            this.emitCue(
              "ANCHOR_LATCH",
              p.x,
              p.y,
              0.85,
              24,
              ORGAN_SPECS.BIO_ANCHOR.accentColor,
              "GRAPPLE!",
              p.ownerCreatureId,
              target.id,
              "BIO_ANCHOR"
            );
            consumed = true;
          } else if (p.kind === "HARPOON" && p.sourceNodeId !== undefined) {
            const electrified = Boolean(
              owner &&
                nodeHasSynergy(owner.activeSynergies, p.sourceNodeId, "TESLA_TETHER")
            );
            this.addTetherConstraint({
              sourceCreatureId: p.ownerCreatureId,
              sourceNodeId: p.sourceNodeId,
              targetCreatureId: target.id,
              electrified,
            });
            if (electrified && owner) {
              this.recordSynergyProc(owner.id, "TESLA_TETHER");
            }
            this.emitCue(
              "HARPOON_LATCH",
              p.x,
              p.y,
              1.0,
              28,
              electrified ? "#818cf8" : ORGAN_SPECS.HARPOON_TENDRIL.accentColor,
              electrified ? "TESLA HOOK!" : "WHIP!",
              p.ownerCreatureId,
              target.id,
              "HARPOON_TENDRIL"
            );
            consumed = true;
          }
          break;
        }
      }

      if (!consumed && Math.hypot(p.x, p.y) <= this.arenaRadius + 220) {
        surviving.push(p);
      }
    }

    this.projectiles = surviving;
  }

  /**
   * Returns a read-only deep-cloned snapshot for stateless renderer, audio, and determinism checks.
   */
  getSnapshot(): SimSnapshot {
    let playerNemesisOrganId: OrganId | null = null;
    let playerNemesisDamage = 0;
    const entries = Object.entries(this.playerDamageByEnemyOrgan) as Array<
      [OrganId, number]
    >;
    for (let i = 0; i < entries.length; i++) {
      const [orgId, dmg] = entries[i];
      if (dmg > playerNemesisDamage) {
        playerNemesisDamage = dmg;
        playerNemesisOrganId = orgId;
      }
    }

    let nemesisByCreatureId:
      | Record<number, { organId: OrganId; damage: number }>
      | undefined;
    if (this.winnerId !== null) {
      nemesisByCreatureId = {};
      for (const [cidStr, dmgMap] of Object.entries(this.damageByEnemyOrganByCreature)) {
        const cid = Number(cidStr);
        let topOrg: OrganId | null = null;
        let topDmg = 0;
        for (const [orgId, dmg] of Object.entries(dmgMap) as Array<[OrganId, number]>) {
          if (dmg > topDmg) {
            topDmg = dmg;
            topOrg = orgId;
          }
        }
        if (topOrg && topDmg > 0) {
          nemesisByCreatureId[cid] = { organId: topOrg, damage: Math.round(topDmg) };
        }
      }
    }

    let matchStatsByCreatureId: Record<number, CreatureMatchStats> | undefined;
    if (this.winnerId !== null) {
      matchStatsByCreatureId = {};
      for (const c of this.creatures) {
        if (c.isClone) continue;
        const raw = this.matchStatsByCreatureId[c.id];
        const damageByOrgan: Partial<Record<OrganId, number>> = {};
        if (raw) {
          for (const [orgId, dmg] of Object.entries(raw.damageByOrgan) as Array<
            [OrganId, number]
          >) {
            const rounded = Math.round(dmg);
            if (rounded > 0) damageByOrgan[orgId] = rounded;
          }
        }
        matchStatsByCreatureId[c.id] = {
          damageDealt: Math.round(raw?.damageDealt ?? 0),
          damageTaken: Math.round(raw?.damageTaken ?? 0),
          healingDone: Math.round(raw?.healingDone ?? 0),
          biggestHit: Math.round(raw?.biggestHit ?? 0),
          limbsSeveredDealt: raw?.limbsSeveredDealt ?? 0,
          limbsLost: raw?.limbsLost ?? 0,
          damageByOrgan,
          synergyProcs: raw ? { ...raw.synergyProcs } : {},
        };
      }
    }

    return {
      tick: this.tick,
      seed: this.seed,
      mapId: this.mapId,
      hasLavaRim: this.mapSpec.hasLavaRim,
      suddenDeathActive: this.suddenDeathActive,
      arenaRadius: this.arenaRadius,
      currentStartRadius: this.currentStartRadius,
      creatures: this.creatures.map((c) => ({
        ...c,
        mutations: c.mutations.slice(),
        activeSynergies: c.activeSynergies.map((s) => ({ ...s })),
        organs: c.organs.map((o) => ({ ...o, node: { ...o.node } })),
      })),
      arenaToys: this.arenaToys.map((t) => ({ ...t })),
      edibleScrap: this.edibleScrap.map((s) => ({ ...s })),
      biomassBlooms: this.biomassBlooms.map((b) => ({ ...b })),
      inkClouds: this.inkClouds.map((ic) => ({ ...ic })),
      electricArcs: this.electricArcs.map((ea) => ({ ...ea })),
      projectiles: this.projectiles.map((p) => ({
        ...p,
        hitCreatureIds: p.hitCreatureIds?.slice(),
      })),
      tethers: this.tethers.map((t) => ({ ...t })),
      winnerId: this.winnerId,
      winnerTeamId: this.winnerTeamId,
      liveGraftEnabled: this.liveGraftEnabled,
      liveGraftBiomassCap: this.liveGraftBiomassCap,
      bossCreatureId: this.creatures.find((c) => c.isBoss)?.id ?? null,
      eliminationOrder: this.eliminationOrder.slice(),
      playerNemesisOrganId,
      playerNemesisDamage,
      nemesisByCreatureId,
      matchStatsByCreatureId,
      hitStopTicks: this.hitStopTicks,
      cues: this.tickCues.map((cue) => ({ ...cue })),
      maxPenetrationSeen: this.maxPenetrationSeen,
    };
  }
}
