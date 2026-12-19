import { ALL_ORGAN_IDS, CORE_BODY_PLANS, ORGAN_SPECS, SIM_CONFIG } from "../config.ts";
import { wrapAngleRad } from "../sim/physics.ts";
import type {
  ActiveSynergy,
  ArenaMapId,
  ArenaToyEntity,
  ArenaToyKind,
  BiomassBloomEntity,
  CoreBodyPlanId,
  CreatureEntity,
  CreatureMatchStats,
  EdibleScrapEntity,
  ElectricArcVisual,
  InkCloudEntity,
  MountedOrganState,
  MutationId,
  OrganId,
  OrganNode,
  ProjectileEntity,
  ProjectileKind,
  SimEventCue,
  SimEventCueKind,
  SimSnapshot,
  TetherConstraint,
} from "../sim/types.ts";

function r1(n: number): number {
  return Math.round(n * 10) / 10;
}

function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

const TOY_KINDS: readonly ArenaToyKind[] = ["SPORE_MINE", "REEF_ROCK"];
const PROJ_KINDS: readonly ProjectileKind[] = [
  "ACID_GLOB",
  "HARPOON",
  "BOMB_GLOB",
  "SIEGE_SLUG",
  "ANCHOR_HOOK",
];
const ARC_KINDS: readonly ElectricArcVisual["kind"][] = [
  "TRIPWIRE",
  "DISCHARGE",
  "TETHER",
];
const CUE_KINDS: readonly SimEventCueKind[] = [
  "COLLISION_THUD",
  "SPIKE_HIT",
  "SUPERHEATED_HIT",
  "MELEE_CRIT",
  "BUMPER_BOING",
  "BUMPER_BLAST",
  "SLINGSHOT_BLAST",
  "JET_BURST",
  "WEAPON_CHARGE",
  "SPITTER_FIRE",
  "ACID_HIT",
  "BOMB_EXPLODE",
  "SIEGE_HIT",
  "HARPOON_FIRE",
  "HARPOON_LATCH",
  "GRINDER_SHRED",
  "BLISTER_EXPLODE",
  "REACTIVE_BLAST",
  "MINE_EXPLODE",
  "REEF_BOUNCE",
  "CHITIN_BLOCK",
  "ARMOR_CRACK",
  "FLESH_HIT",
  "GRAVITY_PULL",
  "CHAIN_TRIGGER",
  "MITOSIS_SPAWN",
  "VAMPIRISM_HEAL",
  "LIMB_SEVER",
  "LIMB_REGROW",
  "LIMB_GRAFT",
  "BOSS_PHASE",
  "SCRAP_EAT",
  "BLOOM_SPAWN",
  "BLOOM_CONSUME",
  "SHELL_DEFLECT",
  "ANCHOR_FIRE",
  "ANCHOR_LATCH",
  "VOLTAIC_ZAP",
  "INK_VENT",
  "INK_IGNITE",
  "CREATURE_KO",
  "CALLOUT",
];

const ORGAN_ID_TO_IDX = new Map<OrganId, number>(
  ALL_ORGAN_IDS.map((id, idx) => [id, idx])
);
const TOY_KIND_TO_IDX = new Map<ArenaToyKind, number>(
  TOY_KINDS.map((k, idx) => [k, idx])
);
const PROJ_KIND_TO_IDX = new Map<ProjectileKind, number>(
  PROJ_KINDS.map((k, idx) => [k, idx])
);
const ARC_KIND_TO_IDX = new Map<ElectricArcVisual["kind"], number>(
  ARC_KINDS.map((k, idx) => [k, idx])
);
const CUE_KIND_TO_IDX = new Map<SimEventCueKind, number>(
  CUE_KINDS.map((k, idx) => [k, idx])
);

// Bitmask flags for creature state tuple
const FLAG_ALIVE = 1 << 0;
const FLAG_IN_CURRENT = 1 << 1;
const FLAG_LAST_BOOST = 1 << 2;
const FLAG_IS_PLAYER = 1 << 3;
const FLAG_IS_HUMAN = 1 << 4;
const FLAG_TURN_STAGGER = 1 << 5;
const FLAG_SLIPSTREAM = 1 << 6;
const FLAG_HYDRO_DISRUPT = 1 << 7;

export interface PackedCreatureMeta {
  id: number;
  blueprintId: string;
  name: string;
  color: string;
  coreBodyPlan: CoreBodyPlanId;
  organs: OrganNode[];
  mutations: MutationId[];
  activeSynergies: ActiveSynergy[];
  maxHp: number;
  coreRadius: number;
  boundingRadius: number;
  isClone: boolean;
  ownerCreatureId: number | null;
  peerId?: string;
  teamId?: number;
  isBoss?: boolean;
  bossScale?: number;
}

export interface SnapshotMeta {
  seed: number;
  mapId: ArenaMapId;
  hasLavaRim: boolean;
  arenaRadius: number;
  currentStartRadius: number;
  liveGraftEnabled?: boolean;
  liveGraftBiomassCap?: number;
  bossCreatureId?: number | null;
  creatures: PackedCreatureMeta[];
}

// [hp, severedFlag, cooldownTicks, maxCooldownTicks, disabledTicks, flashTicks, superheatedFlag, tipSpeed, telegraphTicks, voltaicCharge]
export type PackedOrganTuple = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number?,
];

// [id, x, y, vx, vy, angle, angularVelocity, hp, flagsBitmask, superchargeTicks, apexSurgeTicks, hitFlashTicks, wobblePhase, wobbleAmp, organsCompact, tailAngleOffset, bossPhase, graftCount]
export type PackedCreatureTuple = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  PackedOrganTuple[],
  number?,
  number?,
  number?,
];

// [id, kindIdx, x, y, vx, vy, angle, radius, disabledTicks, flashTicks, pulsePhase, armedTicks]
export type PackedToyTuple = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

// [id, organIdx, sourceCreatureId, x, y, vx, vy, angle, ticksRemaining, pickupImmunityTicks]
export type PackedScrapTuple = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

// [id, x, y, radius, isApexFlag, pulsePhase]
export type PackedBloomTuple = [number, number, number, number, number, number];

// [id, ownerCreatureId, kindIdx, x, y, vx, vy, radius, ticksRemaining]
export type PackedProjectileTuple = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

// [id, sourceCreatureId, sourceNodeId, targetCreatureId, targetToyId, restLength, ticksRemaining, hasAnchorFlag, anchorX, anchorY, electrifiedFlag]
export type PackedTetherTuple = [
  number,
  number,
  string,
  number,
  number,
  number,
  number,
  number?,
  number?,
  number?,
  number?,
];

// [id, ownerCreatureId, x, y, radius, ticksRemaining, maxTicks, ignitedTicks, hasWhirlpoolFlag]
export type PackedInkCloudTuple = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

// [id, sourceCreatureId, x1, y1, x2, y2, kindIdx, ticksRemaining, color]
export type PackedElectricArcTuple = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  string,
];

// [id, tick, kindIdx, x, y, intensity, radius, color, label, sourceCreatureId?, targetCreatureId?, organIdx?]
export type PackedCueTuple = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  string,
  string,
  number?,
  number?,
  number?,
];

export interface PackedSnapshot {
  t: number;
  w: string | null;
  wt?: number | null;
  hs: number;
  cr?: number;
  sd?: 0 | 1;
  m?: SnapshotMeta;
  eo?: string[];
  nb?: Record<number, [number, number]>; // creatureId -> [organIdx, damage]
  ms?: Record<number, CreatureMatchStats>;
  c: PackedCreatureTuple[];
  ty: PackedToyTuple[];
  sc: PackedScrapTuple[];
  bl: PackedBloomTuple[];
  ic?: PackedInkCloudTuple[];
  ea?: PackedElectricArcTuple[];
  pr: PackedProjectileTuple[];
  te: PackedTetherTuple[];
  ev: PackedCueTuple[];
}

function computeMetaSignature(snapshot: SimSnapshot): string {
  const parts: string[] = [
    String(snapshot.seed),
    snapshot.mapId,
    String(snapshot.arenaRadius),
  ];
  for (let i = 0; i < snapshot.creatures.length; i++) {
    const c = snapshot.creatures[i];
    parts.push(
      `${c.id}:${c.blueprintId}:${c.organs.length}:${c.activeSynergies.length}:${Math.round(
        c.boundingRadius
      )}:${c.isClone ? 1 : 0}`
    );
  }
  return parts.join("|");
}

function buildSnapshotMeta(snapshot: SimSnapshot): SnapshotMeta {
  return {
    seed: snapshot.seed,
    mapId: snapshot.mapId,
    hasLavaRim: snapshot.hasLavaRim,
    arenaRadius: snapshot.arenaRadius,
    currentStartRadius: snapshot.currentStartRadius,
    liveGraftEnabled: snapshot.liveGraftEnabled,
    liveGraftBiomassCap: snapshot.liveGraftBiomassCap,
    bossCreatureId: snapshot.bossCreatureId,
    creatures: snapshot.creatures.map((c) => ({
      id: c.id,
      blueprintId: c.blueprintId,
      name: c.name,
      color: c.color,
      coreBodyPlan: c.coreBodyPlan,
      organs: c.organs.map((o) => ({
        nodeId: o.node.nodeId,
        parentId: o.node.parentId,
        organId: o.node.organId,
        localX: r1(o.node.localX),
        localY: r1(o.node.localY),
        mountAngleRad: r2(o.node.mountAngleRad),
        depth: o.node.depth,
        ...(o.node.mountSegment ? { mountSegment: o.node.mountSegment } : {}),
      })),
      mutations: c.mutations.slice(),
      activeSynergies: c.activeSynergies.map((s) => ({ ...s })),
      maxHp: c.maxHp,
      coreRadius: c.coreRadius,
      boundingRadius: r1(c.boundingRadius),
      isClone: c.isClone,
      ownerCreatureId: c.ownerCreatureId,
      peerId: c.peerId,
      teamId: c.teamId,
      isBoss: c.isBoss,
      bossScale: c.bossScale,
    })),
  };
}

export class SnapshotPacker {
  private packCount = 0;
  private lastMetaSig = "";

  reset(): void {
    this.packCount = 0;
    this.lastMetaSig = "";
  }

  pack(
    snapshot: SimSnapshot,
    accumulatedCues: readonly SimEventCue[],
    forceMeta = false
  ): PackedSnapshot {
    const sig = computeMetaSignature(snapshot);
    const shouldIncludeMeta =
      forceMeta ||
      this.packCount === 0 ||
      (this.packCount <= 15 && this.packCount % 5 === 0) ||
      sig !== this.lastMetaSig ||
      this.packCount % 45 === 0 ||
      snapshot.winnerId !== null;

    let meta: SnapshotMeta | undefined;
    if (shouldIncludeMeta) {
      meta = buildSnapshotMeta(snapshot);
      this.lastMetaSig = sig;
    }
    this.packCount++;

    const creatures: PackedCreatureTuple[] = snapshot.creatures.map((c) => {
      let flags = 0;
      if (c.alive) flags |= FLAG_ALIVE;
      if (c.inAbyssalCurrent) flags |= FLAG_IN_CURRENT;
      if (c.lastBoost) flags |= FLAG_LAST_BOOST;
      if (c.isPlayer) flags |= FLAG_IS_PLAYER;
      if (c.isHuman) flags |= FLAG_IS_HUMAN;
      if (c.turnStaggerTicks > 0) flags |= FLAG_TURN_STAGGER;
      if (c.slipstreamTicks > 0) flags |= FLAG_SLIPSTREAM;
      if (c.hydroDisruptTicks > 0) flags |= FLAG_HYDRO_DISRUPT;

      const organsCompact: PackedOrganTuple[] = c.organs.map((o) => [
        r1(o.hp),
        o.severed ? 1 : 0,
        o.cooldownTicks,
        o.maxCooldownTicks,
        o.disabledTicks,
        o.flashTicks,
        o.superheated ? 1 : 0,
        Math.round(o.tipSpeed),
        o.telegraphTicks ?? 0,
        o.voltaicCharge ? Math.round(o.voltaicCharge) : 0,
      ]);

      return [
        c.id,
        r1(c.x),
        r1(c.y),
        r1(c.vx),
        r1(c.vy),
        r2(c.angle),
        r2(c.angularVelocity),
        r1(c.hp),
        flags,
        c.superchargeTicks,
        c.apexSurgeTicks,
        c.hitFlashTicks,
        r2(c.wobblePhase),
        r2(c.wobbleAmp),
        organsCompact,
        r2(c.tailAngleOffset ?? 0),
        c.bossPhase ?? 0,
        c.graftCount ?? 0,
      ];
    });

    const arenaToys: PackedToyTuple[] = snapshot.arenaToys.map((t) => [
      t.id,
      TOY_KIND_TO_IDX.get(t.kind) ?? 0,
      r1(t.x),
      r1(t.y),
      r1(t.vx),
      r1(t.vy),
      r2(t.angle),
      r1(t.radius),
      t.disabledTicks,
      t.flashTicks,
      r2(t.pulsePhase),
      t.armedTicks ?? 0,
    ]);

    const edibleScrap: PackedScrapTuple[] = snapshot.edibleScrap.map((s) => [
      s.id,
      ORGAN_ID_TO_IDX.get(s.organId) ?? 0,
      s.sourceCreatureId,
      r1(s.x),
      r1(s.y),
      r1(s.vx),
      r1(s.vy),
      r2(s.angle),
      s.ticksRemaining,
      s.pickupImmunityTicks,
    ]);

    const biomassBlooms: PackedBloomTuple[] = snapshot.biomassBlooms.map((b) => [
      b.id,
      r1(b.x),
      r1(b.y),
      r1(b.radius),
      b.isApex ? 1 : 0,
      r2(b.pulsePhase),
    ]);

    const projectiles: PackedProjectileTuple[] = snapshot.projectiles.map((p) => [
      p.id,
      p.ownerCreatureId,
      PROJ_KIND_TO_IDX.get(p.kind) ?? 0,
      r1(p.x),
      r1(p.y),
      r1(p.vx),
      r1(p.vy),
      r1(p.radius),
      p.ticksRemaining,
    ]);

    const tethers: PackedTetherTuple[] = snapshot.tethers.map((t) => [
      t.id,
      t.sourceCreatureId,
      t.sourceNodeId,
      t.targetCreatureId,
      t.targetToyId ?? 0,
      r1(t.restLength),
      t.ticksRemaining,
      t.anchorWorldX !== undefined ? 1 : 0,
      t.anchorWorldX !== undefined ? r1(t.anchorWorldX) : 0,
      t.anchorWorldY !== undefined ? r1(t.anchorWorldY) : 0,
      t.electrified ? 1 : 0,
    ]);

    const inkClouds: PackedInkCloudTuple[] = (snapshot.inkClouds ?? []).map((ic) => [
      ic.id,
      ic.ownerCreatureId,
      r1(ic.x),
      r1(ic.y),
      r1(ic.radius),
      ic.ticksRemaining,
      ic.maxTicks,
      ic.ignitedTicks,
      ic.hasWhirlpool ? 1 : 0,
    ]);

    const electricArcs: PackedElectricArcTuple[] = (snapshot.electricArcs ?? []).map((ea) => [
      ea.id,
      ea.sourceCreatureId,
      r1(ea.x1),
      r1(ea.y1),
      r1(ea.x2),
      r1(ea.y2),
      ARC_KIND_TO_IDX.get(ea.kind) ?? 0,
      ea.ticksRemaining,
      ea.color ?? "",
    ]);

    const cues: PackedCueTuple[] = accumulatedCues.map((ev) => [
      ev.id,
      ev.tick,
      CUE_KIND_TO_IDX.get(ev.kind) ?? 0,
      r1(ev.x),
      r1(ev.y),
      r2(ev.intensity),
      ev.radius ? r1(ev.radius) : 0,
      ev.color ?? "",
      ev.label ?? "",
      ev.sourceCreatureId ?? 0,
      ev.targetCreatureId ?? 0,
      ev.organId !== undefined ? (ORGAN_ID_TO_IDX.get(ev.organId) ?? -1) : -1,
    ]);

    const packed: PackedSnapshot = {
      t: snapshot.tick,
      w: snapshot.winnerId,
      ...(snapshot.winnerTeamId !== undefined ? { wt: snapshot.winnerTeamId } : {}),
      hs: snapshot.hitStopTicks,
      cr: r1(snapshot.currentStartRadius),
      sd: snapshot.suddenDeathActive ? 1 : 0,
      c: creatures,
      ty: arenaToys,
      sc: edibleScrap,
      bl: biomassBlooms,
      ...(inkClouds.length > 0 ? { ic: inkClouds } : {}),
      ...(electricArcs.length > 0 ? { ea: electricArcs } : {}),
      pr: projectiles,
      te: tethers,
      ev: cues,
    };
    if (meta) packed.m = meta;
    if (snapshot.winnerId !== null) {
      if (snapshot.eliminationOrder && snapshot.eliminationOrder.length > 0) {
        packed.eo = snapshot.eliminationOrder;
      }
      if (snapshot.nemesisByCreatureId) {
        const nb: Record<number, [number, number]> = {};
        let hasAny = false;
        for (const [cidStr, info] of Object.entries(snapshot.nemesisByCreatureId)) {
          const idx = ORGAN_ID_TO_IDX.get(info.organId);
          if (idx !== undefined && info.damage > 0) {
            nb[Number(cidStr)] = [idx, Math.round(info.damage)];
            hasAny = true;
          }
        }
        if (hasAny) packed.nb = nb;
      }
      if (snapshot.matchStatsByCreatureId) {
        packed.ms = snapshot.matchStatsByCreatureId;
      }
    }
    return packed;
  }
}

export class SnapshotUnpacker {
  private meta: SnapshotMeta | null = null;
  private metaByCreatureId = new Map<number, PackedCreatureMeta>();
  private prevCooldowns = new Map<string, number>();
  private readyPulses = new Map<string, number>();

  reset(): void {
    this.meta = null;
    this.metaByCreatureId.clear();
    this.prevCooldowns.clear();
    this.readyPulses.clear();
  }

  hasMeta(): boolean {
    return this.meta !== null;
  }

  seedMetaFromSnapshot(snapshot: SimSnapshot): void {
    const seeded = buildSnapshotMeta(snapshot);
    this.meta = seeded;
    this.metaByCreatureId.clear();
    for (let i = 0; i < seeded.creatures.length; i++) {
      const cm = seeded.creatures[i];
      this.metaByCreatureId.set(cm.id, cm);
    }
  }

  unpack(packed: PackedSnapshot): SimSnapshot | null {
    if (packed.m) {
      this.meta = packed.m;
      this.metaByCreatureId.clear();
      for (let i = 0; i < packed.m.creatures.length; i++) {
        const cm = packed.m.creatures[i];
        this.metaByCreatureId.set(cm.id, cm);
      }
    }

    if (!this.meta) return null;

    const creatures: CreatureEntity[] = [];
    for (let i = 0; i < packed.c.length; i++) {
      const tuple = packed.c[i];
      const [
        id,
        x,
        y,
        vx,
        vy,
        angle,
        angularVelocity,
        hp,
        flags,
        superchargeTicks,
        apexSurgeTicks,
        hitFlashTicks,
        wobblePhase,
        wobbleAmp,
        organsCompact,
        tailAngleOffsetRaw,
        bossPhaseRaw,
        graftCountRaw,
      ] = tuple;

      const cm = this.metaByCreatureId.get(id);
      if (!cm) continue;

      const plan = CORE_BODY_PLANS[cm.coreBodyPlan] ?? CORE_BODY_PLANS.DRIFTER;
      const distScale = cm.isClone ? 0.65 : 1;
      const tailAngleOffset = tailAngleOffsetRaw ?? 0;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const tailAng = angle + tailAngleOffset;
      const cosT = Math.cos(tailAng);
      const sinT = Math.sin(tailAng);
      const tailWorldX = plan.hasArticulatedTail && !cm.isClone ? x - cosT * plan.tailOffset : x;
      const tailWorldY = plan.hasArticulatedTail && !cm.isClone ? y - sinT * plan.tailOffset : y;

      const organs: MountedOrganState[] = cm.organs.map((node, idx) => {
        const spec = ORGAN_SPECS[node.organId];
        const oTuple = organsCompact[idx];
        const limbMaxHp = cm.isClone
          ? Math.round(spec.limbMaxHp * 0.5)
          : cm.isBoss
            ? Math.round(spec.limbMaxHp * 1.35)
            : spec.limbMaxHp;
        const localX = node.localX * distScale;
        const localY = node.localY * distScale;
        const isTail = plan.hasArticulatedTail && !cm.isClone && node.mountSegment === "TAIL";
        const useCos = isTail ? cosT : cos;
        const useSin = isTail ? sinT : sin;
        const rx = localX * useCos - localY * useSin;
        const ry = localX * useSin + localY * useCos;

        const oHp = oTuple ? oTuple[0] : limbMaxHp;
        const severed = oTuple ? oTuple[1] === 1 : false;
        const cooldownTicks = oTuple ? oTuple[2] : 0;
        const maxCooldownTicks = oTuple ? oTuple[3] : 0;
        const disabledTicks = oTuple ? oTuple[4] : 0;
        const flashTicks = oTuple ? oTuple[5] : 0;
        const superheated = oTuple ? oTuple[6] === 1 : false;
        const tipSpeed = oTuple ? oTuple[7] : 0;
        const telegraphTicks = oTuple ? (oTuple[8] ?? 0) : 0;
        const voltaicCharge = oTuple ? (oTuple[9] ?? 0) : 0;

        const cdKey = `${id}:${node.nodeId}`;
        const prevCd = this.prevCooldowns.get(cdKey) ?? 0;
        this.prevCooldowns.set(cdKey, cooldownTicks);
        let readyPulse = Math.max(0, (this.readyPulses.get(cdKey) ?? 0) - 2);
        if (prevCd > 0 && cooldownTicks === 0 && maxCooldownTicks >= 20) {
          readyPulse = 18;
        }
        this.readyPulses.set(cdKey, readyPulse);

        return {
          node: { ...node },
          localX,
          localY,
          worldX: x + rx,
          worldY: y + ry,
          worldAngle: (isTail ? tailAng : angle) + node.mountAngleRad,
          radius: cm.isClone ? spec.radius * 0.8 : spec.radius,
          mass: cm.isClone ? spec.mass * 0.5 : spec.mass,
          restitution: spec.restitution,
          hp: oHp,
          maxHp: limbMaxHp,
          severed,
          cooldownTicks,
          maxCooldownTicks,
          readyPulseTicks: readyPulse,
          disabledTicks,
          flashTicks,
          synergyCooldownTicks: 0,
          superheated,
          tipSpeed,
          telegraphTicks,
          telegraphMaxTicks: SIM_CONFIG.heavyWeaponTelegraphTicks,
          voltaicCharge,
        };
      });

      const alive = (flags & FLAG_ALIVE) !== 0;
      const inAbyssalCurrent = (flags & FLAG_IN_CURRENT) !== 0;
      const lastBoost = (flags & FLAG_LAST_BOOST) !== 0;
      const isPlayer = (flags & FLAG_IS_PLAYER) !== 0;
      const isHuman = (flags & FLAG_IS_HUMAN) !== 0;

      creatures.push({
        id,
        blueprintId: cm.blueprintId,
        name: cm.name,
        color: cm.color,
        coreBodyPlan: cm.coreBodyPlan,
        coreMass: cm.isClone ? SIM_CONFIG.mutationMitosisCloneMass : plan.mass,
        turnTorqueMult: cm.isClone ? 1.1 : plan.turnTorqueMult,
        cruiseMult: cm.isClone ? 1.15 : plan.cruiseMult,
        isPlayer,
        isHuman,
        peerId: cm.peerId,
        teamId: cm.teamId,
        isBoss: cm.isBoss,
        bossPhase:
          bossPhaseRaw === 1 || bossPhaseRaw === 2 || bossPhaseRaw === 3
            ? bossPhaseRaw
            : cm.isBoss
              ? 1
              : undefined,
        bossScale: cm.bossScale,
        graftCount: graftCountRaw ?? 0,
        isClone: cm.isClone,
        ownerCreatureId: cm.ownerCreatureId,
        cloneTicksRemaining: 0,
        x,
        y,
        vx,
        vy,
        angle,
        angularVelocity,
        forceX: 0,
        forceY: 0,
        torque: 0,
        coreRadius: cm.coreRadius,
        boundingRadius: cm.boundingRadius,
        coreRestitution: SIM_CONFIG.coreRestitution,
        totalMass: plan.mass,
        invMass: 1 / plan.mass,
        momentOfInertia: 1000,
        invInertia: 1 / 1000,
        hp,
        maxHp: cm.maxHp,
        organs,
        mutations: cm.mutations.slice(),
        activeSynergies: cm.activeSynergies.map((s) => ({ ...s })),
        chainReactionCooldownTicks: 0,
        mitosisCooldownTicks: 0,
        vampirismSurgeTicks: 0,
        superchargeTicks,
        apexSurgeTicks,
        recentBlastHitTicks: 0,
        turnStaggerTicks: (flags & FLAG_TURN_STAGGER) !== 0 ? 1 : 0,
        slipstreamTicks: (flags & FLAG_SLIPSTREAM) !== 0 ? 1 : 0,
        hydroDisruptTicks: (flags & FLAG_HYDRO_DISRUPT) !== 0 ? 1 : 0,
        drifterRegrowTimerTicks: 0,
        tailAngleOffset,
        tailAngularVelocity: 0,
        tailWorldX,
        tailWorldY,
        hitFlashTicks,
        wobblePhase,
        wobbleAmp,
        alive,
        inAbyssalCurrent,
        lastThrottle: Math.min(1, Math.hypot(vx, vy) / 260),
        lastBoost,
      });
    }

    const arenaToys: ArenaToyEntity[] = packed.ty.map((t) => {
      const kind = TOY_KINDS[t[1]] ?? "SPORE_MINE";
      const isStatic = kind === "REEF_ROCK";
      return {
        id: t[0],
        kind,
        x: t[2],
        y: t[3],
        vx: t[4],
        vy: t[5],
        angle: t[6],
        angularVelocity: 0,
        forceX: 0,
        forceY: 0,
        torque: 0,
        radius: t[7],
        mass: isStatic ? 0 : SIM_CONFIG.sporeMineMass,
        invMass: isStatic ? 0 : 1 / SIM_CONFIG.sporeMineMass,
        momentOfInertia: 0,
        invInertia: 0,
        restitution: isStatic ? SIM_CONFIG.reefRockRestitution : SIM_CONFIG.sporeMineRestitution,
        isStatic,
        disabledTicks: t[8],
        flashTicks: t[9],
        pulsePhase: t[10],
        homeX: t[2],
        homeY: t[3],
        armedTicks: t[11] ?? 0,
      };
    });

    const edibleScrap: EdibleScrapEntity[] = packed.sc.map((s) => {
      const organId = ALL_ORGAN_IDS[s[1]] ?? "BONE_SPIKE";
      return {
        id: s[0],
        organId,
        sourceCreatureId: s[2],
        color: ORGAN_SPECS[organId].accentColor,
        x: s[3],
        y: s[4],
        vx: s[5],
        vy: s[6],
        angle: s[7],
        angularVelocity: 0,
        forceX: 0,
        forceY: 0,
        radius: SIM_CONFIG.scrapRadius,
        ticksRemaining: s[8],
        pickupImmunityTicks: s[9],
      };
    });

    const biomassBlooms: BiomassBloomEntity[] = packed.bl.map((b) => ({
      id: b[0],
      x: b[1],
      y: b[2],
      radius: b[3],
      isApex: b[4] === 1,
      pulsePhase: b[5],
    }));

    const projectiles: ProjectileEntity[] = packed.pr.map((p) => ({
      id: p[0],
      ownerCreatureId: p[1],
      kind: PROJ_KINDS[p[2]] ?? "ACID_GLOB",
      x: p[3],
      y: p[4],
      vx: p[5],
      vy: p[6],
      radius: p[7],
      damage: 0,
      knockback: 0,
      ticksRemaining: p[8],
    }));

    const tethers: TetherConstraint[] = packed.te.map((t) => ({
      id: t[0],
      sourceCreatureId: t[1],
      sourceNodeId: t[2],
      targetCreatureId: t[3],
      targetToyId: t[4] > 0 ? t[4] : undefined,
      anchorWorldX: t[7] === 1 ? t[8] : undefined,
      anchorWorldY: t[7] === 1 ? t[9] : undefined,
      electrified: t[10] === 1,
      restLength: t[5],
      stiffness: 92,
      damping: 7.5,
      ticksRemaining: t[6],
    }));

    const inkClouds: InkCloudEntity[] = (packed.ic ?? []).map((ic) => ({
      id: ic[0],
      ownerCreatureId: ic[1],
      x: ic[2],
      y: ic[3],
      radius: ic[4],
      ticksRemaining: ic[5],
      maxTicks: ic[6],
      ignitedTicks: ic[7],
      hasWhirlpool: ic[8] === 1,
    }));

    const electricArcs: ElectricArcVisual[] = (packed.ea ?? []).map((ea) => ({
      id: ea[0],
      sourceCreatureId: ea[1],
      x1: ea[2],
      y1: ea[3],
      x2: ea[4],
      y2: ea[5],
      kind: ARC_KINDS[ea[6]] ?? "DISCHARGE",
      ticksRemaining: ea[7],
      color: ea[8] || undefined,
    }));

    const cues: SimEventCue[] = packed.ev.map((ev) => {
      const orgIdx = ev[11];
      return {
        id: ev[0],
        tick: ev[1],
        kind: CUE_KINDS[ev[2]] ?? "COLLISION_THUD",
        x: ev[3],
        y: ev[4],
        intensity: ev[5],
        radius: ev[6] > 0 ? ev[6] : undefined,
        color: ev[7] || undefined,
        label: ev[8] || undefined,
        sourceCreatureId: ev[9] && ev[9] > 0 ? ev[9] : undefined,
        targetCreatureId: ev[10] && ev[10] > 0 ? ev[10] : undefined,
        organId:
          orgIdx !== undefined && orgIdx >= 0 ? ALL_ORGAN_IDS[orgIdx] : undefined,
      };
    });

    let nemesisByCreatureId:
      | Record<number, { organId: OrganId; damage: number }>
      | undefined;
    if (packed.nb) {
      nemesisByCreatureId = {};
      for (const [cidStr, tuple] of Object.entries(packed.nb)) {
        const orgId = ALL_ORGAN_IDS[tuple[0]];
        if (orgId && tuple[1] > 0) {
          nemesisByCreatureId[Number(cidStr)] = { organId: orgId, damage: tuple[1] };
        }
      }
    }

    return {
      tick: packed.t,
      seed: this.meta.seed,
      mapId: this.meta.mapId ?? "OPEN_ABYSS",
      hasLavaRim: Boolean(this.meta.hasLavaRim),
      suddenDeathActive: packed.sd === 1,
      arenaRadius: this.meta.arenaRadius,
      currentStartRadius: packed.cr ?? this.meta.currentStartRadius,
      creatures,
      arenaToys,
      edibleScrap,
      biomassBlooms,
      inkClouds,
      electricArcs,
      projectiles,
      tethers,
      winnerId: packed.w,
      winnerTeamId: packed.wt ?? null,
      liveGraftEnabled: this.meta.liveGraftEnabled,
      liveGraftBiomassCap: this.meta.liveGraftBiomassCap,
      bossCreatureId: this.meta.bossCreatureId ?? null,
      eliminationOrder: packed.eo,
      playerNemesisOrganId: null,
      playerNemesisDamage: 0,
      nemesisByCreatureId,
      matchStatsByCreatureId: packed.ms,
      hitStopTicks: packed.hs,
      cues,
      maxPenetrationSeen: 0,
    };
  }
}

/**
 * Interpolates between two unpacked snapshots (`alpha` in 0..1) or applies capped velocity
 * extrapolation (`extrapSec` up to ~0.065s) during brief packet gaps, recomputing organ
 * world transforms cleanly so limbs stay rigidly attached to their parent core.
 */
export function interpolateSnapshots(
  prev: SimSnapshot,
  next: SimSnapshot,
  alpha: number,
  extrapSec = 0
): SimSnapshot {
  const t = Math.max(0, Math.min(1, alpha));
  const ext = Math.max(0, Math.min(0.065, extrapSec));

  const prevCreatures = new Map<number, CreatureEntity>();
  for (let i = 0; i < prev.creatures.length; i++) {
    prevCreatures.set(prev.creatures[i].id, prev.creatures[i]);
  }

  const creatures: CreatureEntity[] = next.creatures.map((nc) => {
    const pc = prevCreatures.get(nc.id);
    let x = nc.x;
    let y = nc.y;
    let angle = nc.angle;
    let tailAngleOffset = nc.tailAngleOffset ?? 0;

    if (pc && pc.alive && nc.alive && ext === 0) {
      x = pc.x + (nc.x - pc.x) * t;
      y = pc.y + (nc.y - pc.y) * t;
      const dAng = wrapAngleRad(nc.angle - pc.angle);
      angle = pc.angle + dAng * t;
      tailAngleOffset =
        (pc.tailAngleOffset ?? 0) +
        ((nc.tailAngleOffset ?? 0) - (pc.tailAngleOffset ?? 0)) * t;
    } else if (ext > 0 && nc.alive) {
      x = nc.x + nc.vx * ext;
      y = nc.y + nc.vy * ext;
      angle = nc.angle + nc.angularVelocity * ext;
    }

    const plan = CORE_BODY_PLANS[nc.coreBodyPlan] ?? CORE_BODY_PLANS.DRIFTER;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const tailAng = angle + tailAngleOffset;
    const cosT = Math.cos(tailAng);
    const sinT = Math.sin(tailAng);
    const tailWorldX = plan.hasArticulatedTail && !nc.isClone ? x - cosT * plan.tailOffset : x;
    const tailWorldY = plan.hasArticulatedTail && !nc.isClone ? y - sinT * plan.tailOffset : y;

    const organs = nc.organs.map((o) => {
      const isTail = plan.hasArticulatedTail && !nc.isClone && o.node.mountSegment === "TAIL";
      const useCos = isTail ? cosT : cos;
      const useSin = isTail ? sinT : sin;
      const rx = o.localX * useCos - o.localY * useSin;
      const ry = o.localX * useSin + o.localY * useCos;
      return {
        ...o,
        worldX: x + rx,
        worldY: y + ry,
        worldAngle: (isTail ? tailAng : angle) + o.node.mountAngleRad,
      };
    });

    return {
      ...nc,
      x,
      y,
      angle,
      tailAngleOffset,
      tailWorldX,
      tailWorldY,
      organs,
    };
  });

  const prevToys = new Map<number, ArenaToyEntity>();
  for (let i = 0; i < prev.arenaToys.length; i++) {
    prevToys.set(prev.arenaToys[i].id, prev.arenaToys[i]);
  }
  const arenaToys = next.arenaToys.map((nt) => {
    if (nt.isStatic || nt.disabledTicks > 0) return nt;
    const pt = prevToys.get(nt.id);
    if (pt && pt.disabledTicks === 0 && ext === 0) {
      return {
        ...nt,
        x: pt.x + (nt.x - pt.x) * t,
        y: pt.y + (nt.y - pt.y) * t,
        angle: pt.angle + wrapAngleRad(nt.angle - pt.angle) * t,
      };
    }
    if (ext > 0) {
      return {
        ...nt,
        x: nt.x + nt.vx * ext,
        y: nt.y + nt.vy * ext,
      };
    }
    return nt;
  });

  const prevScrap = new Map<number, EdibleScrapEntity>();
  for (let i = 0; i < prev.edibleScrap.length; i++) {
    prevScrap.set(prev.edibleScrap[i].id, prev.edibleScrap[i]);
  }
  const edibleScrap = next.edibleScrap.map((ns) => {
    const ps = prevScrap.get(ns.id);
    if (ps && ext === 0) {
      return {
        ...ns,
        x: ps.x + (ns.x - ps.x) * t,
        y: ps.y + (ns.y - ps.y) * t,
        angle: ps.angle + wrapAngleRad(ns.angle - ps.angle) * t,
      };
    }
    if (ext > 0) {
      return {
        ...ns,
        x: ns.x + ns.vx * ext,
        y: ns.y + ns.vy * ext,
      };
    }
    return ns;
  });

  const prevProjs = new Map<number, ProjectileEntity>();
  for (let i = 0; i < prev.projectiles.length; i++) {
    prevProjs.set(prev.projectiles[i].id, prev.projectiles[i]);
  }
  const projectiles = next.projectiles.map((np) => {
    const pp = prevProjs.get(np.id);
    if (pp && ext === 0) {
      return {
        ...np,
        x: pp.x + (np.x - pp.x) * t,
        y: pp.y + (np.y - pp.y) * t,
      };
    }
    if (ext > 0) {
      return {
        ...np,
        x: np.x + np.vx * ext,
        y: np.y + np.vy * ext,
      };
    }
    return np;
  });

  return {
    ...next,
    creatures,
    arenaToys,
    edibleScrap,
    projectiles,
    cues: [], // Cues are ingested once on arrival, never re-emitted on interpolated frames
  };
}
