import {
  ALL_MUTATION_IDS,
  ALL_ORGAN_IDS,
  ALL_SYNERGY_IDS,
  CORE_BODY_PLANS,
  MUTATION_SPECS,
  ORGAN_SPECS,
  SIM_CONFIG,
  SYNERGY_SPECS,
} from "../config.ts";
import {
  BOT_ARCHETYPES,
  PLAYER_STARTER_BLUEPRINT,
  computeBotInput,
  createMultiplayerDraftStarterBlueprint,
  createStarterBlueprint,
} from "../sim/botAI.ts";
import { ArenaSimulation, EMPTY_INPUT } from "../sim/engine.ts";
import {
  BOSS_TEAM_ID,
  HUNTER_TEAM_ID,
  createLarvaBlueprint,
  createLeviathanBossBlueprint,
  createLiveGraftBotLarvae,
  createRaidAllyBlueprints,
  getLeviathanBossMaxHp,
} from "../sim/gameModes.ts";
import { LAB_PRESETS } from "../sim/labPresets.ts";
import { ALL_ARENA_MAP_IDS } from "../sim/maps.ts";
import {
  buildAttachedNode,
  computeTotalBiomass,
  ORGAN_PLUGINS,
  validateOrganPlacement,
} from "../sim/organs.ts";
import { computeActiveSynergies } from "../sim/synergies.ts";
import type { ControlInput, CoreBodyPlanId, CreatureBlueprint, SimSnapshot } from "../sim/types.ts";

const DEG = Math.PI / 180;

interface InvariantResult {
  name: string;
  passed: boolean;
  detail: string;
}

function hasAnyNonFinite(snapshot: SimSnapshot): boolean {
  if (
    !Number.isFinite(snapshot.arenaRadius) ||
    !Number.isFinite(snapshot.currentStartRadius)
  ) {
    return true;
  }
  for (const c of snapshot.creatures) {
    const vals = [
      c.x,
      c.y,
      c.vx,
      c.vy,
      c.angle,
      c.angularVelocity,
      c.forceX,
      c.forceY,
      c.torque,
      c.totalMass,
      c.invMass,
      c.momentOfInertia,
      c.invInertia,
      c.boundingRadius,
      c.hp,
    ];
    for (const v of vals) {
      if (!Number.isFinite(v)) return true;
    }
    for (const o of c.organs) {
      if (
        !Number.isFinite(o.worldX) ||
        !Number.isFinite(o.worldY) ||
        !Number.isFinite(o.worldAngle) ||
        !Number.isFinite(o.hp) ||
        !Number.isFinite(o.tipSpeed)
      ) {
        return true;
      }
    }
  }
  for (const t of snapshot.arenaToys) {
    if (
      !Number.isFinite(t.x) ||
      !Number.isFinite(t.y) ||
      !Number.isFinite(t.vx) ||
      !Number.isFinite(t.vy)
    ) {
      return true;
    }
  }
  for (const s of snapshot.edibleScrap) {
    if (
      !Number.isFinite(s.x) ||
      !Number.isFinite(s.y) ||
      !Number.isFinite(s.vx) ||
      !Number.isFinite(s.vy)
    ) {
      return true;
    }
  }
  for (const b of snapshot.biomassBlooms) {
    if (!Number.isFinite(b.x) || !Number.isFinite(b.y)) return true;
  }
  for (const p of snapshot.projectiles) {
    if (
      !Number.isFinite(p.x) ||
      !Number.isFinite(p.y) ||
      !Number.isFinite(p.vx) ||
      !Number.isFinite(p.vy)
    ) {
      return true;
    }
  }
  return false;
}

function hashSnapshot(snapshot: SimSnapshot): string {
  return JSON.stringify({
    tick: snapshot.tick,
    winnerId: snapshot.winnerId,
    creatures: snapshot.creatures.map((c) => ({
      id: c.id,
      x: c.x,
      y: c.y,
      vx: c.vx,
      vy: c.vy,
      angle: c.angle,
      av: c.angularVelocity,
      hp: c.hp,
      alive: c.alive,
      sev: c.organs.map((o) => (o.severed ? 1 : 0)),
    })),
    toys: snapshot.arenaToys.map((t) => ({
      id: t.id,
      x: t.x,
      y: t.y,
      vx: t.vx,
      vy: t.vy,
      d: t.disabledTicks,
    })),
    scrap: snapshot.edibleScrap.map((s) => ({
      id: s.id,
      x: s.x,
      y: s.y,
      r: s.ticksRemaining,
    })),
    blooms: snapshot.biomassBlooms.map((b) => ({
      id: b.id,
      x: b.x,
      y: b.y,
      a: b.isApex,
    })),
    projectiles: snapshot.projectiles.map((p) => ({
      id: p.id,
      k: p.kind,
      x: p.x,
      y: p.y,
      vx: p.vx,
      vy: p.vy,
    })),
    tethers: snapshot.tethers.map((t) => ({
      id: t.id,
      s: t.sourceCreatureId,
      sn: t.sourceNodeId,
      t: t.targetCreatureId,
      tt: t.targetToyId ?? 0,
      r: t.ticksRemaining,
    })),
  });
}

function runHeadlessDuel(
  bpA: CreatureBlueprint,
  bpB: CreatureBlueprint,
  seed: number,
  enableArenaToys = true,
  enableBlooms = true
): { snapshot: SimSnapshot; nonFinite: boolean; outOfBounds: boolean } {
  const sim = new ArenaSimulation(
    [
      { blueprint: bpA, isPlayer: false },
      { blueprint: bpB, isPlayer: false },
    ],
    { seed, enableArenaToys, enableBlooms }
  );

  let nonFinite = false;
  let outOfBounds = false;
  let snap = sim.getSnapshot();
  const maxBound = SIM_CONFIG.arenaRadius + 320;

  while (snap.winnerId === null && sim.tick < SIM_CONFIG.maxMatchTicks) {
    const inputs: Record<number, ControlInput> = {};
    for (const c of sim.creatures) {
      if (!c.isClone) {
        inputs[c.id] = computeBotInput(c, snap);
      }
    }
    snap = sim.step(inputs);
    if (hasAnyNonFinite(snap)) {
      nonFinite = true;
      break;
    }
    for (const c of snap.creatures) {
      if (Math.hypot(c.x, c.y) > maxBound) {
        outOfBounds = true;
      }
    }
    for (const t of snap.arenaToys) {
      if (Math.hypot(t.x, t.y) > maxBound) {
        outOfBounds = true;
      }
    }
  }

  return { snapshot: snap, nonFinite, outOfBounds };
}

function checkInvariant1Determinism(): InvariantResult {
  const bpA = BOT_ARCHETYPES[0].blueprint;
  const bpB = BOT_ARCHETYPES[2].blueprint;
  const run1 = runHeadlessDuel(bpA, bpB, 42, true, true);
  const run2 = runHeadlessDuel(bpA, bpB, 42, true, true);
  const h1 = hashSnapshot(run1.snapshot);
  const h2 = hashSnapshot(run2.snapshot);
  const passed = h1 === h2 && !run1.nonFinite && !run2.nonFinite;
  return {
    name: "1. Determinism (seed 42, Open-Water Toys, Blooms & Severing)",
    passed,
    detail: passed
      ? `Identical final snapshot hash at tick ${run1.snapshot.tick} (winner: ${run1.snapshot.winnerId})`
      : `Divergent snapshots between identical seed 42 runs`,
  };
}

function checkInvariant3AntiTunneling(): InvariantResult {
  const rammer: CreatureBlueprint = {
    id: "test-rammer",
    name: "Rammer",
    color: "#22d3ee",
    organs: [
      buildAttachedNode({ nodeId: "n1", parent: "CORE", organId: "BONE_SPIKE", attachAngleRad: 0 }),
      buildAttachedNode({ nodeId: "n2", parent: "CORE", organId: "JET_FLAGELLA", attachAngleRad: Math.PI }),
    ],
  };
  const target: CreatureBlueprint = {
    id: "test-target",
    name: "Target",
    color: "#f59e0b",
    organs: [
      buildAttachedNode({ nodeId: "n1", parent: "CORE", organId: "CHITIN_PLATE", attachAngleRad: Math.PI }),
    ],
  };

  const sim = new ArenaSimulation(
    [
      { blueprint: rammer, isPlayer: true, x: -160, y: 0, angle: 0, vx: SIM_CONFIG.maxSpeed, vy: 0 },
      { blueprint: target, isPlayer: false, x: 20, y: 0, angle: Math.PI, vx: 0, vy: 0 },
    ],
    {
      seed: 101,
      enableArenaToys: false,
      enableBlooms: false,
    }
  );

  let registeredContact = false;
  let maxTargetVx = 0;
  let nonFinite = false;

  for (let t = 0; t < 45; t++) {
    const snap = sim.step({
      [sim.creatures[0].id]: {
        moveX: 1,
        moveY: 0,
        throttle: 1,
        turn: 0,
        boost: t === 0,
        firePrimary: false,
        aimWorldX: 400,
        aimWorldY: 0,
        hasAimTarget: true,
        scheme: "MOUSE_AIM",
      },
      [sim.creatures[1].id]: EMPTY_INPUT,
    });
    if (hasAnyNonFinite(snap)) nonFinite = true;
    if (sim.getLastContacts().length > 0) registeredContact = true;
    if (sim.creatures[1].vx > maxTargetVx) maxTargetVx = sim.creatures[1].vx;
  }

  const rammerPassedThrough = sim.creatures[0].x > sim.creatures[1].x + 25;
  const passed = registeredContact && maxTargetVx > 150 && !rammerPassedThrough && !nonFinite;
  return {
    name: "3. Broad-Phase Anti-Tunneling Proof (740 px/s maxSpeed)",
    passed,
    detail: `contact=${registeredContact}, targetVx=${maxTargetVx.toFixed(1)} px/s, rammerX=${sim.creatures[0].x.toFixed(1)}, targetX=${sim.creatures[1].x.toFixed(1)}`,
  };
}

function checkInvariant4LinearMomentumConservation(): InvariantResult {
  const passiveA: CreatureBlueprint = {
    id: "passive-a",
    name: "Passive A",
    color: "#22d3ee",
    organs: [
      buildAttachedNode({ nodeId: "n1", parent: "CORE", organId: "CHITIN_PLATE", attachAngleRad: 0 }),
    ],
  };
  const passiveB: CreatureBlueprint = {
    id: "passive-b",
    name: "Passive B",
    color: "#f59e0b",
    organs: [
      buildAttachedNode({ nodeId: "n1", parent: "CORE", organId: "BUMPER_SAC", attachAngleRad: 0 }),
    ],
  };

  const sim = new ArenaSimulation(
    [
      { blueprint: passiveA, isPlayer: false, x: -75, y: -8, angle: 0, vx: 180, vy: 12 },
      { blueprint: passiveB, isPlayer: false, x: 75, y: 10, angle: Math.PI, vx: -140, vy: -20 },
    ],
    {
      seed: 202,
      enableArenaToys: false,
      enableBlooms: false,
      physicsOptions: {
        dragEnabled: false,
        arenaContainmentEnabled: false,
        knockbackScalingEnabled: false,
      },
    }
  );

  const a0 = sim.creatures[0];
  const b0 = sim.creatures[1];
  const initialPx = a0.totalMass * a0.vx + b0.totalMass * b0.vx;
  const initialPy = a0.totalMass * a0.vy + b0.totalMass * b0.vy;

  let contactHappened = false;
  let maxErr = 0;

  for (let t = 0; t < 40; t++) {
    sim.step({ [a0.id]: EMPTY_INPUT, [b0.id]: EMPTY_INPUT });
    if (sim.getLastContacts().length > 0) contactHappened = true;
    const px = a0.totalMass * a0.vx + b0.totalMass * b0.vx;
    const py = a0.totalMass * a0.vy + b0.totalMass * b0.vy;
    const err = Math.hypot(px - initialPx, py - initialPy);
    if (err > maxErr) maxErr = err;
  }

  const passed = contactHappened && maxErr < 1e-3;
  return {
    name: "4. Linear Momentum Conservation",
    passed,
    detail: `contact=${contactHappened}, maxMomentumError=${maxErr.toExponential(3)} (limit < 1e-3)`,
  };
}

function checkInvariant5SymmetricVsAsymmetricTorque(): InvariantResult {
  const symBp: CreatureBlueprint = {
    id: "sym-jets",
    name: "Symmetric",
    color: "#22d3ee",
    organs: [
      buildAttachedNode({
        nodeId: "n1",
        parent: "CORE",
        organId: "JET_FLAGELLA",
        attachAngleRad: 135 * DEG,
        mountAngleRad: 135 * DEG + 30 * DEG,
      }),
      buildAttachedNode({
        nodeId: "n2",
        parent: "CORE",
        organId: "JET_FLAGELLA",
        attachAngleRad: -135 * DEG,
        mountAngleRad: -135 * DEG - 30 * DEG,
      }),
    ],
  };
  const asymBp: CreatureBlueprint = {
    id: "asym-jet",
    name: "Asymmetric",
    color: "#e879f9",
    organs: [
      buildAttachedNode({
        nodeId: "n1",
        parent: "CORE",
        organId: "JET_FLAGELLA",
        attachAngleRad: 90 * DEG,
        mountAngleRad: 90 * DEG + 60 * DEG,
      }),
    ],
  };

  const symSim = new ArenaSimulation(
    [{ blueprint: symBp, isPlayer: true, x: 0, y: 0, angle: 0 }],
    { seed: 301, enableArenaToys: false, enableBlooms: false, testDriveMode: true }
  );
  const asymSim = new ArenaSimulation(
    [{ blueprint: asymBp, isPlayer: true, x: 0, y: 0, angle: 0 }],
    { seed: 302, enableArenaToys: false, enableBlooms: false, testDriveMode: true }
  );

  for (let t = 0; t < 75; t++) {
    symSim.step({
      [symSim.creatures[0].id]: {
        moveX: 1,
        moveY: 0,
        throttle: 1,
        turn: 0,
        boost: false,
        firePrimary: false,
        scheme: "KEYBOARD",
      },
    });
    asymSim.step({
      [asymSim.creatures[0].id]: {
        moveX: 1,
        moveY: 0,
        throttle: 1,
        turn: 0,
        boost: false,
        firePrimary: false,
        scheme: "KEYBOARD",
      },
    });
  }

  const symSpin = Math.abs(symSim.creatures[0].angularVelocity);
  const asymSpin = Math.abs(asymSim.creatures[0].angularVelocity);
  const passed = symSpin < 0.05 && asymSpin > 5.0;
  return {
    name: "5. Symmetric vs. Asymmetric Spin-Jet Torque Proof",
    passed,
    detail: `sym |ω|=${symSpin.toFixed(4)} rad/s (<0.05), asym |ω|=${asymSpin.toFixed(2)} rad/s (>5.0)`,
  };
}

function checkInvariant6NewtonsThirdLawRecoil(): InvariantResult {
  const spitterBp: CreatureBlueprint = {
    id: "recoil-test",
    name: "Recoil Test",
    color: "#a3e635",
    organs: [
      buildAttachedNode({ nodeId: "n1", parent: "CORE", organId: "RECOIL_SPITTER", attachAngleRad: Math.PI }),
    ],
  };

  const sim = new ArenaSimulation(
    [{ blueprint: spitterBp, isPlayer: true, x: 0, y: 0, angle: 0 }],
    { seed: 401, enableArenaToys: false, enableBlooms: false, testDriveMode: true }
  );

  const c = sim.creatures[0];
  sim.step({
    [c.id]: {
      moveX: 0,
      moveY: 0,
      throttle: 0,
      turn: 0,
      boost: false,
      firePrimary: true,
      scheme: "MOUSE_AIM",
    },
  });

  const forwardVx = c.vx;
  const firedProjectile = sim.projectiles.length === 1 && sim.projectiles[0].vx < -350;
  const passed = forwardVx > 200 && firedProjectile;
  return {
    name: "6. Newton's 3rd Law Recoil Proof",
    passed,
    detail: `shooter forward vx=${forwardVx.toFixed(1)} px/s, acid glob vx=${sim.projectiles[0]?.vx.toFixed(1) ?? "none"}`,
  };
}

function checkInvariant7RestitutionSeparation(): InvariantResult {
  function measureSeparation(organId: "BUMPER_SAC" | "CHITIN_PLATE"): number {
    const bpA: CreatureBlueprint = {
      id: `test-a-${organId}`,
      name: "A",
      color: "#f59e0b",
      organs: [
        buildAttachedNode({ nodeId: "n1", parent: "CORE", organId, attachAngleRad: 0 }),
      ],
    };
    const bpB: CreatureBlueprint = {
      id: `test-b-${organId}`,
      name: "B",
      color: "#94a3b8",
      organs: [
        buildAttachedNode({ nodeId: "n1", parent: "CORE", organId, attachAngleRad: 0 }),
      ],
    };

    const sim = new ArenaSimulation(
      [
        { blueprint: bpA, isPlayer: false, x: -72, y: 0, angle: 0, vx: 150, vy: 0 },
        { blueprint: bpB, isPlayer: false, x: 72, y: 0, angle: Math.PI, vx: -150, vy: 0 },
      ],
      {
        seed: 501,
        enableArenaToys: false,
        enableBlooms: false,
        physicsOptions: { dragEnabled: false },
      }
    );

    let sepSpeed = 0;
    for (let t = 0; t < 25; t++) {
      sim.step({
        [sim.creatures[0].id]: EMPTY_INPUT,
        [sim.creatures[1].id]: EMPTY_INPUT,
      });
      if (sim.getLastContacts().length > 0) {
        sepSpeed = sim.creatures[1].vx - sim.creatures[0].vx;
        break;
      }
    }
    return sepSpeed;
  }

  const bumperSep = measureSeparation("BUMPER_SAC");
  const chitinSep = measureSeparation("CHITIN_PLATE");
  const passed = bumperSep > chitinSep + 150 && bumperSep > 260;
  return {
    name: "7. Restitution Separation Proof",
    passed,
    detail: `BUMPER_SAC sep=${bumperSep.toFixed(1)} px/s vs CHITIN_PLATE sep=${chitinSep.toFixed(1)} px/s`,
  };
}

function checkInvariant8TetherStability(): InvariantResult {
  const bpA: CreatureBlueprint = {
    id: "tether-a",
    name: "Tether A",
    color: "#2dd4bf",
    organs: [
      buildAttachedNode({ nodeId: "n1", parent: "CORE", organId: "HARPOON_TENDRIL", attachAngleRad: 0 }),
      buildAttachedNode({ nodeId: "n2", parent: "CORE", organId: "JET_FLAGELLA", attachAngleRad: Math.PI }),
    ],
  };
  const bpB: CreatureBlueprint = {
    id: "tether-b",
    name: "Tether B",
    color: "#22d3ee",
    organs: [
      buildAttachedNode({ nodeId: "n1", parent: "CORE", organId: "JET_FLAGELLA", attachAngleRad: Math.PI }),
    ],
  };

  const sim = new ArenaSimulation(
    [
      { blueprint: bpA, isPlayer: true, x: -70, y: 0, angle: Math.PI },
      { blueprint: bpB, isPlayer: false, x: 70, y: 0, angle: 0 },
    ],
    { seed: 601, enableArenaToys: false, enableBlooms: false, testDriveMode: true }
  );

  sim.addTetherConstraint({
    sourceCreatureId: sim.creatures[0].id,
    sourceNodeId: "n1",
    targetCreatureId: sim.creatures[1].id,
    ticksRemaining: 180,
  });

  let maxSpeedSeen = 0;
  let maxDistSeen = 0;
  let nonFinite = false;

  for (let t = 0; t < 180; t++) {
    const snap = sim.step({
      [sim.creatures[0].id]: {
        moveX: -1,
        moveY: 0,
        throttle: 1,
        turn: 0.4,
        boost: t % 55 === 0,
        firePrimary: false,
        scheme: "KEYBOARD",
      },
      [sim.creatures[1].id]: {
        moveX: 1,
        moveY: 0,
        throttle: 1,
        turn: -0.4,
        boost: t % 55 === 0,
        firePrimary: false,
        scheme: "KEYBOARD",
      },
    });
    if (hasAnyNonFinite(snap)) {
      nonFinite = true;
      break;
    }
    for (const c of snap.creatures) {
      const s = Math.hypot(c.vx, c.vy);
      if (s > maxSpeedSeen) maxSpeedSeen = s;
    }
    const d = Math.hypot(
      snap.creatures[0].x - snap.creatures[1].x,
      snap.creatures[0].y - snap.creatures[1].y
    );
    if (d > maxDistSeen) maxDistSeen = d;
  }

  const passed =
    !nonFinite &&
    maxSpeedSeen <= SIM_CONFIG.maxSpeed + 1e-3 &&
    maxDistSeen < 820;

  return {
    name: "8. Tether Stability Under Opposite Boosts",
    passed,
    detail: `finite=${!nonFinite}, maxSpeed=${maxSpeedSeen.toFixed(1)}/${SIM_CONFIG.maxSpeed}, maxSep=${maxDistSeen.toFixed(1)}px`,
  };
}

function checkInvariant10ProximitySynergies(): InvariantResult {
  // Part A: Parent–child VOLATILE_BLISTER + RECOIL_SPITTER -> BOMB_LOBBER spawns BOMB_GLOB
  const spitter = buildAttachedNode({
    nodeId: "n1",
    parent: "CORE",
    organId: "RECOIL_SPITTER",
    attachAngleRad: 0,
  });
  const blister = buildAttachedNode({
    nodeId: "n2",
    parent: spitter,
    organId: "VOLATILE_BLISTER",
    attachAngleRad: 55 * DEG,
  });
  const bombBp: CreatureBlueprint = {
    id: "syn-bomb",
    name: "Bomb Lobber",
    color: "#f97316",
    organs: [spitter, blister],
  };
  const bombSim = new ArenaSimulation(
    [{ blueprint: bombBp, isPlayer: true, x: 0, y: 0, angle: 0 }],
    { seed: 701, enableArenaToys: false, enableBlooms: false, testDriveMode: true }
  );
  const fireInput = {
    [bombSim.creatures[0].id]: {
      moveX: 0,
      moveY: 0,
      throttle: 0,
      turn: 0,
      boost: false,
      firePrimary: true,
      scheme: "MOUSE_AIM" as const,
    },
  };
  bombSim.step(fireInput);
  const chargingOnTick1 = (bombSim.creatures[0].organs[0].telegraphTicks ?? 0) > 0 && bombSim.projectiles.length === 0;
  for (let t = 0; t < SIM_CONFIG.heavyWeaponTelegraphTicks; t++) {
    bombSim.step(fireInput);
  }
  const spawnedBombGlob =
    chargingOnTick1 &&
    bombSim.projectiles.length === 1 &&
    bombSim.projectiles[0].kind === "BOMB_GLOB" &&
    (bombSim.projectiles[0].explosionRadius ?? 0) > 0;

  // Part B: Proximity JET_FLAGELLA + BONE_SPIKE -> SUPERHEATED_LANCE deals strictly higher knockback than far-apart pair
  function measureSpikeHitVx(linkedJet: boolean): number {
    const spike = buildAttachedNode({
      nodeId: "n1",
      parent: "CORE",
      organId: "BONE_SPIKE",
      attachAngleRad: 0,
    });
    const jet = buildAttachedNode({
      nodeId: "n2",
      parent: "CORE",
      organId: "JET_FLAGELLA",
      attachAngleRad: linkedJet ? 48 * DEG : Math.PI,
    });

    const attacker: CreatureBlueprint = {
      id: linkedJet ? "syn-lance" : "plain-lance",
      name: "Lance",
      color: "#38bdf8",
      organs: [spike, jet],
    };
    const victim: CreatureBlueprint = {
      id: "victim",
      name: "Victim",
      color: "#94a3b8",
      organs: [
        buildAttachedNode({ nodeId: "n1", parent: "CORE", organId: "CHITIN_PLATE", attachAngleRad: Math.PI }),
      ],
    };

    const sim = new ArenaSimulation(
      [
        { blueprint: attacker, isPlayer: true, x: -76, y: 0, angle: 0, vx: 380, vy: 0 },
        { blueprint: victim, isPlayer: false, x: 18, y: 0, angle: Math.PI, vx: 0, vy: 0 },
      ],
      {
        seed: 702,
        enableArenaToys: false,
        enableBlooms: false,
        physicsOptions: { dragEnabled: false },
      }
    );

    let peakVx = 0;
    for (let t = 0; t < 20; t++) {
      sim.step({
        [sim.creatures[0].id]: EMPTY_INPUT,
        [sim.creatures[1].id]: EMPTY_INPUT,
      });
      if (sim.creatures[1].vx > peakVx) peakVx = sim.creatures[1].vx;
    }
    return peakVx;
  }

  const superheatedVx = measureSpikeHitVx(true);
  const plainVx = measureSpikeHitVx(false);
  const passed = spawnedBombGlob && superheatedVx > plainVx + 45;

  return {
    name: "10. Proximity & Graph Synergy Proof (Bomb Lobber & Superheated Lance)",
    passed,
    detail: `bombGlob=${spawnedBombGlob}, superheatedVx=${superheatedVx.toFixed(1)} vs plainVx=${plainVx.toFixed(1)} px/s`,
  };
}

function checkInvariant11RuleBenderMutations(): InvariantResult {
  function remainingCooldownAfter30Ticks(withCentrifuge: boolean): number {
    const bp: CreatureBlueprint = {
      id: withCentrifuge ? "mut-cent" : "mut-none",
      name: "Spinner",
      color: "#22d3ee",
      organs: [
        buildAttachedNode({ nodeId: "n1", parent: "CORE", organId: "HARPOON_TENDRIL", attachAngleRad: 0 }),
      ],
      mutations: withCentrifuge ? ["CENTRIFUGE_OVERCLOCK"] : [],
    };
    const sim = new ArenaSimulation(
      [{ blueprint: bp, isPlayer: true, x: 0, y: 0, angle: 0, angularVelocity: 10 }],
      {
        seed: 801,
        enableArenaToys: false,
        enableBlooms: false,
        testDriveMode: true,
        physicsOptions: { dragEnabled: false },
      }
    );
    const id = sim.creatures[0].id;
    sim.step({
      [id]: {
        moveX: 0,
        moveY: 0,
        throttle: 0,
        turn: 0,
        boost: false,
        firePrimary: true,
        scheme: "MOUSE_AIM",
      },
    });
    for (let t = 0; t < 30; t++) {
      sim.step({ [id]: EMPTY_INPUT });
    }
    return sim.creatures[0].organs[0].cooldownTicks;
  }

  const cdCentrifuge = remainingCooldownAfter30Ticks(true);
  const cdBaseline = remainingCooldownAfter30Ticks(false);

  const bumper = buildAttachedNode({
    nodeId: "n1",
    parent: "CORE",
    organId: "BUMPER_SAC",
    attachAngleRad: 0,
  });
  const blister = buildAttachedNode({
    nodeId: "n2",
    parent: "CORE",
    organId: "VOLATILE_BLISTER",
    attachAngleRad: 48 * DEG,
  });
  const spitter = buildAttachedNode({
    nodeId: "n3",
    parent: "CORE",
    organId: "RECOIL_SPITTER",
    attachAngleRad: -48 * DEG,
  });
  const chainBp: CreatureBlueprint = {
    id: "mut-chain",
    name: "Chain Bomber",
    color: "#f97316",
    organs: [bumper, blister, spitter],
    mutations: ["CHAIN_REACTION"],
  };
  const chainSim = new ArenaSimulation(
    [{ blueprint: chainBp, isPlayer: true, x: 0, y: 0, angle: 0 }],
    { seed: 802, enableArenaToys: false, enableBlooms: false, testDriveMode: true }
  );
  const cid = chainSim.creatures[0].id;
  const snap = chainSim.step({
    [cid]: {
      moveX: 0,
      moveY: 0,
      throttle: 0,
      turn: 0,
      boost: true,
      firePrimary: false,
      scheme: "MOUSE_AIM",
    },
  });
  const chainFiredSpitter = chainSim.projectiles.length >= 1;
  const chainFiredBlister = chainSim.creatures[0].organs[1].disabledTicks > 0;
  const chainIcdSet = chainSim.creatures[0].chainReactionCooldownTicks > 0;
  const chainFinite = !hasAnyNonFinite(snap);

  const passed =
    cdCentrifuge < cdBaseline - 30 &&
    chainFiredSpitter &&
    chainFiredBlister &&
    chainIcdSet &&
    chainFinite;

  return {
    name: "11. Rule-Bender Mutation Proof (Centrifuge & Chain Reaction)",
    passed,
    detail: `centrifugeCD=${cdCentrifuge} vs baseCD=${cdBaseline}, chainSpitter=${chainFiredSpitter}, chainBlister=${chainFiredBlister}, ICD=${chainIcdSet}, finite=${chainFinite}`,
  };
}

function checkInvariant12ArenaToys(): InvariantResult {
  const bp: CreatureBlueprint = {
    id: "toy-tester",
    name: "Toy Tester",
    color: "#22d3ee",
    organs: [
      buildAttachedNode({ nodeId: "n1", parent: "CORE", organId: "BUMPER_SAC", attachAngleRad: 0 }),
    ],
  };
  const sim = new ArenaSimulation(
    [{ blueprint: bp, isPlayer: true, x: -75, y: 0, angle: 0 }],
    { seed: 901, enableArenaToys: false, enableBlooms: false, testDriveMode: true }
  );
  const mine = sim.addArenaToy("SPORE_MINE", 10, 0);
  sim.step({
    [sim.creatures[0].id]: {
      moveX: 0,
      moveY: 0,
      throttle: 0,
      turn: 0,
      boost: true,
      firePrimary: false,
      scheme: "MOUSE_AIM",
    },
  });
  const mineAcceleratedVx = mine.vx;

  // Fast ram triggers Spore Mine detonation
  const ramSim = new ArenaSimulation(
    [{ blueprint: bp, isPlayer: true, x: -80, y: 0, angle: 0, vx: 420, vy: 0 }],
    { seed: 902, enableArenaToys: false, enableBlooms: false }
  );
  const ramMine = ramSim.addArenaToy("SPORE_MINE", 0, 0);
  let detonated = false;
  let nonFinite = false;
  for (let t = 0; t < 25; t++) {
    const snap = ramSim.step({ [ramSim.creatures[0].id]: EMPTY_INPUT });
    if (hasAnyNonFinite(snap)) nonFinite = true;
    if (ramMine.disabledTicks > 0) {
      detonated = true;
      break;
    }
  }

  // Reef Rock solid cover bounces creature gently without tunneling
  const rockSim = new ArenaSimulation(
    [{ blueprint: bp, isPlayer: true, x: -115, y: 0, angle: 0, vx: 260, vy: 0 }],
    { seed: 903, enableArenaToys: false, enableBlooms: false, physicsOptions: { dragEnabled: false } }
  );
  rockSim.addArenaToy("REEF_ROCK", 0, 0);
  let bouncedBack = false;
  for (let t = 0; t < 35; t++) {
    rockSim.step({ [rockSim.creatures[0].id]: EMPTY_INPUT });
    if (rockSim.creatures[0].vx < -60) {
      bouncedBack = true;
      break;
    }
  }

  const passed = mineAcceleratedVx > 200 && detonated && bouncedBack && !nonFinite;
  return {
    name: "12. Arena Toy Physics Proof (Spore Mine Blast & Reef Rock Cover)",
    passed,
    detail: `mineBlastVx=${mineAcceleratedVx.toFixed(1)}, detonated=${detonated}, reefBounce=${bouncedBack}`,
  };
}

function checkInvariant13BreakableLimbsAndCascadeSevering(): InvariantResult {
  // Depth-1 parent CHITIN_PLATE with Depth-2 BONE_SPIKE attached
  const parentNode = buildAttachedNode({
    nodeId: "p1",
    parent: "CORE",
    organId: "BUMPER_SAC",
    attachAngleRad: 0,
  });
  const childNode = buildAttachedNode({
    nodeId: "c1",
    parent: parentNode,
    organId: "BONE_SPIKE",
    attachAngleRad: 0,
  });
  const tailNode = buildAttachedNode({
    nodeId: "t1",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: Math.PI,
  });

  const bp: CreatureBlueprint = {
    id: "sever-test",
    name: "Sever Test",
    color: "#38bdf8",
    organs: [parentNode, childNode, tailNode],
  };

  const sim = new ArenaSimulation(
    [{ blueprint: bp, isPlayer: true, x: 0, y: 0, angle: 0 }],
    { seed: 1301, enableArenaToys: false, enableBlooms: false }
  );

  const c = sim.creatures[0];
  const massBefore = c.totalMass;
  const inertiaBefore = c.momentOfInertia;
  const hpBefore = c.hp;

  // Deal lethal damage to depth-1 parent organ (BUMPER_SAC maxHp = 68, 75% share -> 105 raw deals 78.75 >= 68)
  sim.dealDirectOrganDamage(c.id, "p1", 105);

  const parentState = c.organs.find((o) => o.node.nodeId === "p1")!;
  const childState = c.organs.find((o) => o.node.nodeId === "c1")!;
  const tailState = c.organs.find((o) => o.node.nodeId === "t1")!;

  const bothSevered = parentState.severed && childState.severed && !tailState.severed;
  const massDropped = c.totalMass < massBefore - 1;
  const inertiaDropped = c.momentOfInertia < inertiaBefore - 500;
  const twoScrapSpawned = sim.edibleScrap.length === 2;
  const coreShockApplied = hpBefore - c.hp >= SIM_CONFIG.limbSeverCoreShock + 15;

  const passed =
    bothSevered && massDropped && inertiaDropped && twoScrapSpawned && coreShockApplied;

  return {
    name: "13. Breakable Limbs & Cascade Severing Proof",
    passed,
    detail: `bothSevered=${bothSevered}, mass=${massBefore.toFixed(1)}->${c.totalMass.toFixed(1)}, I=${inertiaBefore.toFixed(0)}->${c.momentOfInertia.toFixed(0)}, scrap=${sim.edibleScrap.length}`,
  };
}

function checkInvariant14MouseWhipAndSpinCoexistence(): InvariantResult {
  // Part A: Swing a depth-2 BONE_SPIKE via rapid MOUSE_AIM flick into a stationary target
  const stalk = buildAttachedNode({
    nodeId: "n1",
    parent: "CORE",
    organId: "CHITIN_PLATE",
    attachAngleRad: 0,
  });
  const whipTip = buildAttachedNode({
    nodeId: "n2",
    parent: stalk,
    organId: "BONE_SPIKE",
    attachAngleRad: 0,
  });
  const whipBp: CreatureBlueprint = {
    id: "whip-attacker",
    name: "Whip Attacker",
    color: "#f43f5e",
    organs: [stalk, whipTip],
  };
  const dummyBp: CreatureBlueprint = {
    id: "whip-dummy",
    name: "Dummy",
    color: "#94a3b8",
    organs: [],
  };

  // Run 1: Mouse-whip flick from angle -1.25 rad toward target at (+102, 0)
  const whipSim = new ArenaSimulation(
    [
      { blueprint: whipBp, isPlayer: true, x: 0, y: 0, angle: -1.35 },
      { blueprint: dummyBp, isPlayer: false, x: 102, y: 12, angle: Math.PI },
    ],
    { seed: 1401, enableArenaToys: false, enableBlooms: false }
  );
  const whipId = whipSim.creatures[0].id;
  const dummyId = whipSim.creatures[1].id;
  let whipClosingSpeed = 0;
  let peakOmega = 0;
  const whipDummyStartHp = whipSim.creatures[1].hp;

  for (let t = 0; t < 45; t++) {
    whipSim.step({
      [whipId]: {
        moveX: 0,
        moveY: 0,
        throttle: 0,
        turn: 0,
        boost: false,
        firePrimary: false,
        aimWorldX: 0,
        aimWorldY: 450, // Flick 90° past target to swing the depth-2 tip hard through it
        hasAimTarget: true,
        scheme: "MOUSE_AIM",
      },
      [dummyId]: EMPTY_INPUT,
    });
    const w = Math.abs(whipSim.creatures[0].angularVelocity);
    if (w > peakOmega) peakOmega = w;
    for (const c of whipSim.getLastContacts()) {
      if (c.closingSpeed > whipClosingSpeed) whipClosingSpeed = c.closingSpeed;
    }
  }
  const whipDamage = whipDummyStartHp - whipSim.creatures[1].hp;

  // Run 2: Zero-spin slow graze at 85 px/s
  const grazeSim = new ArenaSimulation(
    [
      { blueprint: whipBp, isPlayer: true, x: 0, y: 0, angle: 0, vx: 85, vy: 0 },
      { blueprint: dummyBp, isPlayer: false, x: 112, y: 0, angle: Math.PI },
    ],
    { seed: 1402, enableArenaToys: false, enableBlooms: false }
  );
  const grazeStartHp = grazeSim.creatures[1].hp;
  let grazeClosingSpeed = 0;
  for (let t = 0; t < 45; t++) {
    grazeSim.step({
      [grazeSim.creatures[0].id]: EMPTY_INPUT,
      [grazeSim.creatures[1].id]: EMPTY_INPUT,
    });
    for (const c of grazeSim.getLastContacts()) {
      if (c.closingSpeed > grazeClosingSpeed) grazeClosingSpeed = c.closingSpeed;
    }
  }
  const grazeDamage = grazeStartHp - grazeSim.creatures[1].hp;

  // Part B: Asymmetric Spin-Jet Beyblade in MOUSE_AIM still spins freely (> 7 rad/s) while moving
  const beybladeBp: CreatureBlueprint = {
    id: "dir-beyblade",
    name: "Beyblade",
    color: "#e879f9",
    organs: [
      buildAttachedNode({ nodeId: "n1", parent: "CORE", organId: "BONE_SPIKE", attachAngleRad: 0 }),
      buildAttachedNode({
        nodeId: "n2",
        parent: "CORE",
        organId: "JET_FLAGELLA",
        attachAngleRad: 90 * DEG,
        mountAngleRad: 90 * DEG + 60 * DEG,
      }),
      buildAttachedNode({
        nodeId: "n3",
        parent: "CORE",
        organId: "JET_FLAGELLA",
        attachAngleRad: -90 * DEG,
        mountAngleRad: -90 * DEG + 60 * DEG,
      }),
    ],
  };
  const beySim = new ArenaSimulation(
    [{ blueprint: beybladeBp, isPlayer: true, x: -200, y: 0, angle: 0 }],
    { seed: 1403, enableArenaToys: false, enableBlooms: false }
  );
  const beyId = beySim.creatures[0].id;
  let peakBeySpin = 0;
  let peakBeyVx = 0;
  for (let t = 0; t < 75; t++) {
    beySim.step({
      [beyId]: {
        moveX: 1,
        moveY: 0,
        throttle: 0,
        turn: 0,
        boost: t % 50 === 0,
        firePrimary: false,
        aimWorldX: 500,
        aimWorldY: 0,
        hasAimTarget: true,
        scheme: "MOUSE_AIM",
      },
    });
    if (beySim.creatures[0].vx > peakBeyVx) peakBeyVx = beySim.creatures[0].vx;
    const s = Math.abs(beySim.creatures[0].angularVelocity);
    if (s > peakBeySpin) peakBeySpin = s;
  }

  const omegaBounded = peakOmega <= SIM_CONFIG.maxAngularSpeed + 0.01 && peakOmega > 2.5;
  const whipBeatGraze =
    whipClosingSpeed > grazeClosingSpeed + 120 && whipDamage > grazeDamage + 8;
  const spinCoexists = peakBeySpin > 7.0 && peakBeyVx > 120;

  const passed = whipBeatGraze && omegaBounded && spinCoexists;
  return {
    name: "14. Mouse-Whip Kinetic Scaling & Spin-Jet Coexistence Proof",
    passed,
    detail: `whip(${whipClosingSpeed.toFixed(0)}px/s, ${whipDamage.toFixed(1)}dmg) vs graze(${grazeClosingSpeed.toFixed(0)}px/s, ${grazeDamage.toFixed(1)}dmg), peak|ω|=${peakOmega.toFixed(2)}, beySpin=${peakBeySpin.toFixed(2)}`,
  };
}

function checkInvariant9MatchHealthAndPenetration(): {
  result: InvariantResult;
  anyNonFinite: boolean;
  outOfBoundsCount: number;
  allBotsWon: boolean;
  winCounts: Record<string, number>;
  gamesPlayed: Record<string, number>;
  winRates: Record<string, number>;
  avgDurationSec: number;
} {
  // Exact balanced round-robin: every ordered pair (A vs B) runs twice (8*7*2 = 112 matches, 28 games per bot)
  const pairs: Array<[number, number]> = [];
  for (let i = 0; i < BOT_ARCHETYPES.length; i++) {
    for (let j = 0; j < BOT_ARCHETYPES.length; j++) {
      if (i !== j) {
        pairs.push([i, j]);
        pairs.push([i, j]);
      }
    }
  }
  const totalMatches = pairs.length;
  let totalDurationSec = 0;
  let maxPenOverall = 0;
  let outOfBoundsCount = 0;
  let nonFiniteCount = 0;
  const winCounts: Record<string, number> = {};
  const gamesPlayed: Record<string, number> = {};
  for (const arch of BOT_ARCHETYPES) {
    winCounts[arch.blueprint.id] = 0;
    gamesPlayed[arch.blueprint.id] = 0;
  }

  for (let m = 0; m < totalMatches; m++) {
    const [idxA, idxB] = pairs[m];
    const bpA = BOT_ARCHETYPES[idxA].blueprint;
    const bpB = BOT_ARCHETYPES[idxB].blueprint;
    gamesPlayed[bpA.id] = (gamesPlayed[bpA.id] ?? 0) + 1;
    gamesPlayed[bpB.id] = (gamesPlayed[bpB.id] ?? 0) + 1;

    const { snapshot, nonFinite, outOfBounds } = runHeadlessDuel(
      bpA,
      bpB,
      1000 + m * 13,
      true,
      true
    );
    if (nonFinite) nonFiniteCount++;
    if (outOfBounds) outOfBoundsCount++;
    if (snapshot.maxPenetrationSeen > maxPenOverall) {
      maxPenOverall = snapshot.maxPenetrationSeen;
    }
    totalDurationSec += snapshot.tick / SIM_CONFIG.tickRate;
    const w = snapshot.winnerId ?? "NONE";
    if (w !== "NONE") {
      winCounts[w] = (winCounts[w] ?? 0) + 1;
    }
  }

  const winRates: Record<string, number> = {};
  for (const arch of BOT_ARCHETYPES) {
    const id = arch.blueprint.id;
    const g = Math.max(1, gamesPlayed[id] ?? 1);
    winRates[id] = Math.round(((winCounts[id] ?? 0) / g) * 100);
  }

  const avgDurationSec = totalDurationSec / totalMatches;
  const maxPenBound = 14.0;
  const allBotsWon = BOT_ARCHETYPES.every((a) => (winCounts[a.blueprint.id] ?? 0) > 0);

  const passed =
    nonFiniteCount === 0 &&
    outOfBoundsCount === 0 &&
    maxPenOverall <= maxPenBound &&
    avgDurationSec >= 12 &&
    avgDurationSec <= 40;

  const winSummary = BOT_ARCHETYPES.map(
    (a) => `${a.blueprint.id.replace("bot-", "")}:${winRates[a.blueprint.id]}%`
  ).join(", ");

  return {
    anyNonFinite: nonFiniteCount > 0,
    outOfBoundsCount,
    allBotsWon,
    winCounts,
    gamesPlayed,
    winRates,
    avgDurationSec,
    result: {
      name: `9. ${totalMatches}-Match Open-Water Health & Max Penetration`,
      passed,
      detail: `avgDur=${avgDurationSec.toFixed(2)}s (12-40s), maxPen=${maxPenOverall.toFixed(2)}px (<=${maxPenBound}px), oob=${outOfBoundsCount}, winRates=[${winSummary}]`,
    },
  };
}

function checkInvariant15BloomScrapRegrowAndBotParity(matchHealth: {
  winRates: Record<string, number>;
  avgDurationSec: number;
  anyNonFinite: boolean;
  outOfBoundsCount: number;
}): InvariantResult {
  // Part A: Biomass Bloom heals HP, regrows 1 severed limb, & grants Supercharge
  const bp: CreatureBlueprint = {
    id: "regrow-tester",
    name: "Regrow Tester",
    color: "#34d399",
    organs: [
      buildAttachedNode({ nodeId: "n1", parent: "CORE", organId: "BONE_SPIKE", attachAngleRad: 0 }),
      buildAttachedNode({ nodeId: "n2", parent: "CORE", organId: "JET_FLAGELLA", attachAngleRad: Math.PI }),
    ],
  };

  const bloomSim = new ArenaSimulation(
    [{ blueprint: bp, isPlayer: true, x: 0, y: 0, angle: 0 }],
    { seed: 1501, enableArenaToys: false, enableBlooms: false }
  );
  const bc = bloomSim.creatures[0];
  bc.hp = 90;
  bloomSim.dealDirectOrganDamage(bc.id, "n1", 100); // Sever n1
  const hpAfterSever = bc.hp;
  const severedBeforeBloom = bc.organs[0].severed;
  bloomSim.edibleScrap = []; // Clear self-scrap so only Bloom is tested here
  bloomSim.addBiomassBloom(10, 0, false);
  for (let t = 0; t < 6; t++) {
    bloomSim.step({ [bc.id]: EMPTY_INPUT });
  }
  const bloomHealed = bc.hp > hpAfterSever + 35;
  const bloomRegrew = severedBeforeBloom && !bc.organs[0].severed;
  const bloomSupercharged = bc.superchargeTicks > 0;

  // Part B: Edible Scrap heals HP & regrows 1 severed limb
  const scrapSim = new ArenaSimulation(
    [{ blueprint: bp, isPlayer: true, x: 0, y: 0, angle: 0 }],
    { seed: 1502, enableArenaToys: false, enableBlooms: false }
  );
  const sc = scrapSim.creatures[0];
  sc.hp = 100;
  scrapSim.dealDirectOrganDamage(sc.id, "n1", 100);
  const hpAfterScrapSever = sc.hp;
  scrapSim.edibleScrap = [];
  scrapSim.addEdibleScrap({
    organId: "BONE_SPIKE",
    x: 8,
    y: 0,
    pickupImmunityTicks: 0,
  });
  for (let t = 0; t < 6; t++) {
    scrapSim.step({ [sc.id]: EMPTY_INPUT });
  }
  const scrapHealed = sc.hp > hpAfterScrapSever + 12;
  const scrapRegrew = !sc.organs[0].severed;

  // Part C: Round-robin open-water bot parity across all 8 branching archetypes (20%..75%, avgDur 12..40s)
  const winPcts = BOT_ARCHETYPES.map((a) => ({
    id: a.blueprint.id.replace("bot-", ""),
    winRate: matchHealth.winRates[a.blueprint.id] ?? 0,
  }));
  const allInBand = winPcts.every((w) => w.winRate >= 20 && w.winRate <= 75);
  const durOk = matchHealth.avgDurationSec >= 12 && matchHealth.avgDurationSec <= 40;

  const passed =
    bloomHealed &&
    bloomRegrew &&
    bloomSupercharged &&
    scrapHealed &&
    scrapRegrew &&
    allInBand &&
    durOk &&
    !matchHealth.anyNonFinite &&
    matchHealth.outOfBoundsCount === 0;

  const bandStr = winPcts.map((w) => `${w.id}:${w.winRate}%`).join(", ");
  return {
    name: "15. Biomass Bloom, Scrap Regrow & Open-Water Bot Parity Proof",
    passed,
    detail: `bloom(heal=${bloomHealed}, regrow=${bloomRegrew}, super=${bloomSupercharged}), scrap(heal=${scrapHealed}, regrow=${scrapRegrew}), avgDur=${matchHealth.avgDurationSec.toFixed(1)}s, winRates=[${bandStr}]`,
  };
}

function checkInvariant16AnatomicalSizeDepthAndSpineConduit(): InvariantResult {
  // Part A: Large organ (CHITIN_PLATE, maxDepth: 1) at Depth 2 must be REJECTED; Small organ (BONE_SPIKE, maxDepth: 3) at Depth 3 must be ACCEPTED
  const corePlan: CoreBodyPlanId = "DRIFTER";
  const spine1 = buildAttachedNode({
    nodeId: "s1",
    parent: "CORE",
    organId: "CALCIFIED_SPINE",
    attachAngleRad: 0,
    coreBodyPlan: corePlan,
  });
  const spine2 = buildAttachedNode({
    nodeId: "s2",
    parent: spine1,
    organId: "CALCIFIED_SPINE",
    attachAngleRad: 0,
    coreBodyPlan: corePlan,
  });
  const badLargeDepth2 = buildAttachedNode({
    nodeId: "badL",
    parent: spine1,
    organId: "CHITIN_PLATE",
    attachAngleRad: 0,
    coreBodyPlan: corePlan,
  });
  const goodSmallDepth3 = buildAttachedNode({
    nodeId: "okS",
    parent: spine2,
    organId: "BONE_SPIKE",
    attachAngleRad: 0,
    coreBodyPlan: corePlan,
  });

  const largeCheck = validateOrganPlacement([spine1], badLargeDepth2, 40, undefined, corePlan);
  const smallCheck = validateOrganPlacement([spine1, spine2], goodSmallDepth3, 40, undefined, corePlan);

  // Part B: 1-hop Neural Conduit (Blister -> Spine -> Spitter) activates BOMB_LOBBER via Spine;
  // 2-hop chain (Blister -> Spine1 -> Spine2 -> Spitter) far enough apart does NOT activate BOMB_LOBBER.
  const cSpine1 = buildAttachedNode({
    nodeId: "sp1",
    parent: "CORE",
    organId: "CALCIFIED_SPINE",
    attachAngleRad: 0,
    coreBodyPlan: corePlan,
  });
  const blister1Hop = buildAttachedNode({
    nodeId: "bl1",
    parent: cSpine1,
    organId: "VOLATILE_BLISTER",
    attachAngleRad: 95 * DEG,
    coreBodyPlan: corePlan,
  });
  const spitter1Hop = buildAttachedNode({
    nodeId: "re1",
    parent: cSpine1,
    organId: "RECOIL_SPITTER",
    attachAngleRad: -95 * DEG,
    coreBodyPlan: corePlan,
  });
  const syn1Hop = computeActiveSynergies([cSpine1, blister1Hop, spitter1Hop]);
  const oneHopActivates = syn1Hop.some(
    (s) => s.id === "BOMB_LOBBER" && s.viaSpineNodeId === "sp1"
  );

  // 2-hop test: Blister on CORE at 0°, Spine1 attached to Blister at 0°, Spine2 attached to Spine1 at 0°, Spitter attached to Spine2 at 0°
  const b2Root = buildAttachedNode({
    nodeId: "b2r",
    parent: "CORE",
    organId: "VOLATILE_BLISTER",
    attachAngleRad: 0,
    coreBodyPlan: corePlan,
  });
  const b2SpineA = buildAttachedNode({
    nodeId: "b2sa",
    parent: b2Root,
    organId: "CALCIFIED_SPINE",
    attachAngleRad: 0,
    coreBodyPlan: corePlan,
  });
  const b2SpineB = buildAttachedNode({
    nodeId: "b2sb",
    parent: b2SpineA,
    organId: "CALCIFIED_SPINE",
    attachAngleRad: 0,
    coreBodyPlan: corePlan,
  });
  const b2Spitter = buildAttachedNode({
    nodeId: "b2sp",
    parent: b2SpineB,
    organId: "RECOIL_SPITTER",
    attachAngleRad: 0,
    coreBodyPlan: corePlan,
  });
  const syn2Hop = computeActiveSynergies([b2Root, b2SpineA, b2SpineB, b2Spitter]);
  const twoHopBlocked = !syn2Hop.some((s) => s.id === "BOMB_LOBBER");

  // Part C: DART achieves strictly higher angular acceleration than LEVIATHAN under identical mouse-aim torque
  function measurePeakAngularAccel(plan: CoreBodyPlanId): number {
    const bp: CreatureBlueprint = {
      id: `turn-${plan}`,
      name: plan,
      color: "#22d3ee",
      coreBodyPlan: plan,
      organs: [
        buildAttachedNode({
          nodeId: "n1",
          parent: "CORE",
          organId: "BONE_SPIKE",
          attachAngleRad: 0,
          coreBodyPlan: plan,
        }),
      ],
    };
    const sim = new ArenaSimulation(
      [{ blueprint: bp, isPlayer: true, x: 0, y: 0, angle: 0 }],
      { seed: 1601, enableArenaToys: false, enableBlooms: false, testDriveMode: true }
    );
    const id = sim.creatures[0].id;
    let prevOmega = 0;
    let peakAlpha = 0;
    for (let t = 0; t < 20; t++) {
      sim.step({
        [id]: {
          moveX: 0,
          moveY: 0,
          throttle: 0,
          turn: 0,
          boost: false,
          firePrimary: false,
          aimWorldX: 0,
          aimWorldY: 400, // 90 deg flick
          hasAimTarget: true,
          scheme: "MOUSE_AIM",
        },
      });
      const omega = sim.creatures[0].angularVelocity;
      const alpha = Math.abs(omega - prevOmega) * SIM_CONFIG.tickRate;
      if (alpha > peakAlpha) peakAlpha = alpha;
      prevOmega = omega;
    }
    return peakAlpha;
  }

  const dartAlpha = measurePeakAngularAccel("DART");
  const leviathanAlpha = measurePeakAngularAccel("LEVIATHAN");
  const agilityProof = dartAlpha > leviathanAlpha * 1.5;

  const passed =
    !largeCheck.valid &&
    smallCheck.valid &&
    oneHopActivates &&
    twoHopBlocked &&
    agilityProof;

  return {
    name: "16. Anatomical Size, Depth & Spine Conduit Proof",
    passed,
    detail: `largeD2Rejected=${!largeCheck.valid}, smallD3Ok=${smallCheck.valid}, spine1Hop=${oneHopActivates}, spine2HopBlocked=${twoHopBlocked}, dartα=${dartAlpha.toFixed(1)} vs leviathanα=${leviathanAlpha.toFixed(1)}`,
  };
}

function checkInvariant17CoreBodyPlanAndBotParity(matchHealth: {
  winRates: Record<string, number>;
  avgDurationSec: number;
  anyNonFinite: boolean;
  outOfBoundsCount: number;
}): InvariantResult {
  const expectedPlans: Record<string, CoreBodyPlanId> = {
    "bot-scorpion-whip": "DART",
    "bot-manta-juggernaut": "LEVIATHAN",
    "bot-abyssal-angler": "DRIFTER",
    "bot-rocket-squid": "DART",
    "bot-mine-trawler": "LEVIATHAN",
    "bot-nautilus-bastion": "NAUTILUS",
    "bot-volt-siphon": "SIPHONOPHORE",
    "bot-abyssal-inkmaw": "DRIFTER",
  };

  let allPlansMatch = true;
  let allOrgansValid = true;
  const invalidReasons: string[] = [];

  for (const arch of BOT_ARCHETYPES) {
    const bp = arch.blueprint;
    const plan = bp.coreBodyPlan ?? "DRIFTER";
    if (expectedPlans[bp.id] !== plan) {
      allPlansMatch = false;
      invalidReasons.push(`${bp.id}:plan=${plan}`);
    }
    const mounted: typeof bp.organs = [];
    for (const node of bp.organs) {
      const check = validateOrganPlacement(mounted, node, SIM_CONFIG.sandboxBiomassCap, undefined, plan);
      if (!check.valid) {
        allOrgansValid = false;
        invalidReasons.push(`${bp.id}/${node.nodeId}:${check.reason}`);
      }
      mounted.push(node);
    }
  }

  for (const preset of LAB_PRESETS) {
    const bp = preset.bp;
    const plan = bp.coreBodyPlan ?? "DRIFTER";
    const mounted: typeof bp.organs = [];
    for (const node of bp.organs) {
      const check = validateOrganPlacement(mounted, node, SIM_CONFIG.sandboxBiomassCap, undefined, plan);
      if (!check.valid) {
        allOrgansValid = false;
        invalidReasons.push(`preset:${preset.label}/${node.nodeId}:${check.reason}`);
      }
      mounted.push(node);
    }
  }

  // Validate starter & draft starter blueprints for all 5 core body plans
  for (const planId of Object.keys(CORE_BODY_PLANS) as CoreBodyPlanId[]) {
    for (const bp of [createStarterBlueprint(planId), createMultiplayerDraftStarterBlueprint(planId)]) {
      const mounted: typeof bp.organs = [];
      for (const node of bp.organs) {
        const check = validateOrganPlacement(
          mounted,
          node,
          CORE_BODY_PLANS[planId].startBiomass,
          undefined,
          planId
        );
        if (!check.valid) {
          allOrgansValid = false;
          invalidReasons.push(`starter:${bp.id}/${node.nodeId}:${check.reason}`);
        }
        mounted.push(node);
      }
    }
  }

  const winPcts = BOT_ARCHETYPES.map((a) => ({
    id: a.blueprint.id.replace("bot-", ""),
    plan: CORE_BODY_PLANS[a.blueprint.coreBodyPlan ?? "DRIFTER"].name,
    winRate: matchHealth.winRates[a.blueprint.id] ?? 0,
  }));
  const allInBand = winPcts.every((w) => w.winRate >= 20 && w.winRate <= 75);
  const noStalemates = matchHealth.avgDurationSec >= 12 && matchHealth.avgDurationSec <= 40;

  const passed =
    allPlansMatch &&
    allOrgansValid &&
    allInBand &&
    noStalemates &&
    !matchHealth.anyNonFinite &&
    matchHealth.outOfBoundsCount === 0;

  const summary = winPcts.map((w) => `${w.id}(${w.plan[0]}):${w.winRate}%`).join(", ");
  return {
    name: "17. Core Body-Plan & Gauntlet Parity Proof",
    passed,
    detail: `plansMatch=${allPlansMatch}, geometryValid=${allOrgansValid}${invalidReasons.length ? ` [${invalidReasons.join("; ")}]` : ""}, winRates=[${summary}]`,
  };
}

function checkInvariant18BombLobberMeleeCounterplay(): InvariantResult {
  const squid = BOT_ARCHETYPES[3].blueprint; // Rocket Squid (BOMB_LOBBER kiter)
  const heavyMelee = BOT_ARCHETYPES[1].blueprint; // Manta Juggernaut (slow heavy melee)

  // Purpose-built pure-melee pursuit counter: lightweight 3-Jet Dart + Current Rider (zero ranged/tether organs)
  const core: CoreBodyPlanId = "DART";
  const n1 = buildAttachedNode({ nodeId: "n1", parent: "CORE", organId: "CALCIFIED_SPINE", attachAngleRad: 0, coreBodyPlan: core });
  const n2 = buildAttachedNode({ nodeId: "n2", parent: n1, organId: "BONE_SPIKE", attachAngleRad: 0, coreBodyPlan: core });
  const n3 = buildAttachedNode({ nodeId: "n3", parent: "CORE", organId: "BONE_SPIKE", attachAngleRad: 55 * DEG, coreBodyPlan: core });
  const n4 = buildAttachedNode({ nodeId: "n4", parent: "CORE", organId: "BONE_SPIKE", attachAngleRad: -55 * DEG, coreBodyPlan: core });
  const n5 = buildAttachedNode({ nodeId: "n5", parent: "CORE", organId: "JET_FLAGELLA", attachAngleRad: 120 * DEG, coreBodyPlan: core });
  const n6 = buildAttachedNode({ nodeId: "n6", parent: "CORE", organId: "JET_FLAGELLA", attachAngleRad: -120 * DEG, coreBodyPlan: core });
  const n7 = buildAttachedNode({ nodeId: "n7", parent: "CORE", organId: "JET_FLAGELLA", attachAngleRad: 180 * DEG, coreBodyPlan: core });
  const meleeCounter: CreatureBlueprint = {
    id: "test-melee-pursuer",
    name: "Pursuit Dart",
    color: "#22d3ee",
    coreBodyPlan: core,
    organs: [n1, n2, n3, n4, n5, n6, n7],
    mutations: ["RIM_WALKER"],
  };

  let counterGeometryValid = true;
  const mounted: typeof meleeCounter.organs = [];
  for (const node of meleeCounter.organs) {
    if (!validateOrganPlacement(mounted, node, SIM_CONFIG.sandboxBiomassCap, undefined, core).valid) {
      counterGeometryValid = false;
    }
    mounted.push(node);
  }

  const seeds = [1000, 1017, 1034, 1051, 1068, 1085, 1102, 1119, 1136, 1153, 1170, 1187];
  let counterWins = 0;
  let counterKOs = 0;
  let heavyWins = 0;
  let anyNonFinite = false;
  let anyOob = false;

  for (const seed of seeds) {
    const rCounter = runHeadlessDuel(meleeCounter, squid, seed, true, true);
    if (rCounter.nonFinite) anyNonFinite = true;
    if (rCounter.outOfBounds) anyOob = true;
    const cCounter = rCounter.snapshot.creatures.find((c) => c.blueprintId === meleeCounter.id);
    const cSquidA = rCounter.snapshot.creatures.find((c) => c.blueprintId === squid.id);
    if (cCounter && cSquidA) {
      if (cCounter.alive && !cSquidA.alive) {
        counterWins++;
        counterKOs++;
      } else if (cCounter.alive && cSquidA.alive && cCounter.hp / cCounter.maxHp > cSquidA.hp / cSquidA.maxHp) {
        counterWins++;
      }
    }

    const rHeavy = runHeadlessDuel(heavyMelee, squid, seed, true, true);
    if (rHeavy.nonFinite) anyNonFinite = true;
    if (rHeavy.outOfBounds) anyOob = true;
    const cHeavy = rHeavy.snapshot.creatures.find((c) => c.blueprintId === heavyMelee.id);
    const cSquidB = rHeavy.snapshot.creatures.find((c) => c.blueprintId === squid.id);
    if (cHeavy && cSquidB) {
      if (cHeavy.alive && !cSquidB.alive) {
        heavyWins++;
      } else if (cHeavy.alive && cSquidB.alive && cHeavy.hp / cHeavy.maxHp > cSquidB.hp / cSquidB.maxHp) {
        heavyWins++;
      }
    }
  }

  const counterBeatsKiter = counterWins > seeds.length / 2 && counterKOs >= 3;
  const heavyStillDisadvantaged = heavyWins < seeds.length / 2;
  const passed =
    counterGeometryValid &&
    counterBeatsKiter &&
    heavyStillDisadvantaged &&
    !anyNonFinite &&
    !anyOob;

  return {
    name: "18. Bomb-Lobber Melee Counterplay & Matchup Asymmetry Proof",
    passed,
    detail: `pursuitCounter=${counterWins}/${seeds.length} (KOs=${counterKOs}, >50%), heavyMelee=${heavyWins}/${seeds.length} (<50%), geomValid=${counterGeometryValid}`,
  };
}

function checkInvariant19ModuleRegistryAndSmoke(): InvariantResult {
  const issues: string[] = [];
  const expectedDepthBySize = { LARGE: 1, MEDIUM: 2, SMALL: 3 } as const;

  for (const organId of ALL_ORGAN_IDS) {
    const spec = ORGAN_SPECS[organId];
    if (!spec) {
      issues.push(`missing ORGAN_SPECS[${organId}]`);
      continue;
    }
    if (
      !Number.isFinite(spec.biomassCost) ||
      spec.biomassCost <= 0 ||
      !Number.isFinite(spec.limbMaxHp) ||
      spec.limbMaxHp <= 0 ||
      !Number.isFinite(spec.mass) ||
      spec.mass <= 0 ||
      !Number.isFinite(spec.radius) ||
      spec.radius <= 0 ||
      !Number.isFinite(spec.restitution) ||
      spec.restitution < 0 ||
      !Number.isFinite(spec.cooldownTicks) ||
      spec.cooldownTicks < 0
    ) {
      issues.push(`invalid numeric spec on ${organId}`);
    }
    if (spec.maxDepth !== expectedDepthBySize[spec.sizeClass]) {
      issues.push(`${organId}:sizeClass=${spec.sizeClass}/maxDepth=${spec.maxDepth}`);
    }
    if (!ORGAN_PLUGINS[organId]) {
      issues.push(`missing ORGAN_PLUGINS[${organId}]`);
    }

    // Combat smoke test: mount organ on Drifter core + 2 rear Jets and run 180 ticks (3s) with active fire & boost
    const core: CoreBodyPlanId = "DRIFTER";
    const lead = buildAttachedNode({
      nodeId: "n1",
      parent: "CORE",
      organId,
      attachAngleRad: 0,
      coreBodyPlan: core,
    });
    const j1 = buildAttachedNode({
      nodeId: "n2",
      parent: "CORE",
      organId: "JET_FLAGELLA",
      attachAngleRad: 145 * DEG,
      coreBodyPlan: core,
    });
    const j2 = buildAttachedNode({
      nodeId: "n3",
      parent: "CORE",
      organId: "JET_FLAGELLA",
      attachAngleRad: -145 * DEG,
      coreBodyPlan: core,
    });
    const nodes = [lead, j1, j2];
    const mounted: typeof nodes = [];
    for (const node of nodes) {
      const check = validateOrganPlacement(mounted, node, SIM_CONFIG.sandboxBiomassCap, undefined, core);
      if (!check.valid) {
        issues.push(`smokePlacement(${organId}/${node.nodeId}):${check.reason}`);
      }
      mounted.push(node);
    }

    const smokeBp: CreatureBlueprint = {
      id: `smoke-${organId}`,
      name: `Smoke ${organId}`,
      color: "#22d3ee",
      coreBodyPlan: core,
      organs: nodes,
      mutations: [],
    };
    const sim = new ArenaSimulation(
      [
        { blueprint: smokeBp, isPlayer: false },
        { blueprint: PLAYER_STARTER_BLUEPRINT, isPlayer: false },
      ],
      { seed: 700 + ALL_ORGAN_IDS.indexOf(organId), enableArenaToys: true, enableBlooms: false }
    );
    const maxBound = SIM_CONFIG.arenaRadius + 320;
    let snap = sim.getSnapshot();
    for (let t = 0; t < 180 && snap.winnerId === null; t++) {
      const inputs: Record<number, ControlInput> = {};
      for (const c of sim.creatures) {
        if (c.isClone) continue;
        const base = computeBotInput(c, snap);
        inputs[c.id] =
          c.blueprintId === smokeBp.id
            ? { ...base, firePrimary: true, boost: t % 30 < 8 }
            : base;
      }
      snap = sim.step(inputs);
      if (hasAnyNonFinite(snap)) {
        issues.push(`nonFinite(${organId})`);
        break;
      }
      if (snap.creatures.some((c) => Math.hypot(c.x, c.y) > maxBound)) {
        issues.push(`oob(${organId})`);
        break;
      }
    }
  }

  for (const synId of ALL_SYNERGY_IDS) {
    const syn = SYNERGY_SPECS[synId];
    if (!syn || !ORGAN_SPECS[syn.organA] || !ORGAN_SPECS[syn.organB] || syn.organA === syn.organB) {
      issues.push(`invalid SYNERGY_SPECS[${synId}]`);
    }
  }

  for (const mutId of ALL_MUTATION_IDS) {
    if (!MUTATION_SPECS[mutId]) {
      issues.push(`missing MUTATION_SPECS[${mutId}]`);
    }
  }

  return {
    name: "19. Module, Synergy & Mutation Registry + Combat Smoke Proof",
    passed: issues.length === 0,
    detail:
      issues.length === 0
        ? `organs=${ALL_ORGAN_IDS.length}, synergies=${ALL_SYNERGY_IDS.length}, mutations=${ALL_MUTATION_IDS.length}, all valid & smoke-clean`
        : issues.slice(0, 6).join("; "),
  };
}

function checkInvariant20ArchetypeCounterplayCoverage(): InvariantResult {
  // Diverse counter roster: fast melee pursuer, harpoon grappler, braced artillery, heavy grinder
  const core: CoreBodyPlanId = "DART";
  const pursuitDart: CreatureBlueprint = {
    id: "counter-pursuit-dart",
    name: "Pursuit Dart",
    color: "#38bdf8",
    coreBodyPlan: core,
    organs: (() => {
      const n1 = buildAttachedNode({ nodeId: "n1", parent: "CORE", organId: "CALCIFIED_SPINE", attachAngleRad: 0, coreBodyPlan: core });
      const n2 = buildAttachedNode({ nodeId: "n2", parent: n1, organId: "BONE_SPIKE", attachAngleRad: 0, coreBodyPlan: core });
      const n3 = buildAttachedNode({ nodeId: "n3", parent: "CORE", organId: "BONE_SPIKE", attachAngleRad: 55 * DEG, coreBodyPlan: core });
      const n4 = buildAttachedNode({ nodeId: "n4", parent: "CORE", organId: "BONE_SPIKE", attachAngleRad: -55 * DEG, coreBodyPlan: core });
      const n5 = buildAttachedNode({ nodeId: "n5", parent: "CORE", organId: "JET_FLAGELLA", attachAngleRad: 120 * DEG, coreBodyPlan: core });
      const n6 = buildAttachedNode({ nodeId: "n6", parent: "CORE", organId: "JET_FLAGELLA", attachAngleRad: -120 * DEG, coreBodyPlan: core });
      const n7 = buildAttachedNode({ nodeId: "n7", parent: "CORE", organId: "JET_FLAGELLA", attachAngleRad: 180 * DEG, coreBodyPlan: core });
      return [n1, n2, n3, n4, n5, n6, n7];
    })(),
    mutations: ["RIM_WALKER"],
  };

  const siegeMortar = LAB_PRESETS.find((p) => p.label === "Siege Mortar")?.bp;
  const abyssalMaw = LAB_PRESETS.find((p) => p.label === "Abyssal Maw")?.bp;
  const counters: Array<{ name: string; bp: CreatureBlueprint }> = [
    { name: "PursuitDart", bp: pursuitDart },
    { name: "Angler", bp: BOT_ARCHETYPES[2].blueprint },
    ...(abyssalMaw ? [{ name: "AbyssalMaw", bp: abyssalMaw }] : []),
    ...(siegeMortar ? [{ name: "SiegeMortar", bp: siegeMortar }] : []),
  ];

  const targets: Array<{ name: string; bp: CreatureBlueprint }> = [
    ...BOT_ARCHETYPES.map((b) => ({ name: `BOT:${b.title}`, bp: b.blueprint })),
    ...LAB_PRESETS.map((p) => ({ name: `LAB:${p.label}`, bp: p.bp })),
  ];

  const seeds = [2001, 2017, 2033, 2049, 2065, 2081];
  const minCounterWins = Math.floor(seeds.length / 2) + 1; // >50% (4/6)
  const uncountered: string[] = [];
  let anyNonFinite = false;
  let anyOob = false;

  for (const target of targets) {
    let foundCounter = false;
    for (const counter of counters) {
      if (counter.bp.id === target.bp.id) continue;
      let wins = 0;
      for (let i = 0; i < seeds.length; i++) {
        const res = runHeadlessDuel(counter.bp, target.bp, seeds[i], true, true);
        if (res.nonFinite) anyNonFinite = true;
        if (res.outOfBounds) anyOob = true;
        const cA = res.snapshot.creatures.find((c) => c.blueprintId === counter.bp.id);
        const cB = res.snapshot.creatures.find((c) => c.blueprintId === target.bp.id);
        if (cA && cB) {
          if (cA.alive && !cB.alive) {
            wins++;
          } else if (cA.alive && cB.alive && cA.hp / cA.maxHp > cB.hp / cB.maxHp) {
            wins++;
          }
        }
        // Early-exit when mathematically impossible to reach >50% or already proven >50%
        const remaining = seeds.length - 1 - i;
        if (wins >= minCounterWins) {
          foundCounter = true;
          break;
        }
        if (wins + remaining < minCounterWins) {
          break;
        }
      }
      if (foundCounter) break;
    }
    if (!foundCounter) {
      uncountered.push(target.name);
    }
  }

  const passed = uncountered.length === 0 && !anyNonFinite && !anyOob;
  return {
    name: "20. Pre-Built Archetype Counterplay Coverage Proof",
    passed,
    detail: passed
      ? `all ${targets.length} pre-built archetypes (${BOT_ARCHETYPES.length} bots + ${LAB_PRESETS.length} lab presets) have >50% counterplay`
      : `uncountered=[${uncountered.join(", ")}], nonFinite=${anyNonFinite}, oob=${anyOob}`,
  };
}

function checkInvariant21ArmorCrackAndWakeSlipstream(): InvariantResult {
  // Part A: High-speed Bone Spike strike into Chitin Bulwark triggers ARMOR_CRACK, turnStaggerTicks, and angular wrench
  const attackerBp: CreatureBlueprint = {
    id: "crack-attacker",
    name: "Crack Attacker",
    color: "#22d3ee",
    coreBodyPlan: "DART",
    organs: [
      buildAttachedNode({ nodeId: "n1", parent: "CORE", organId: "BONE_SPIKE", attachAngleRad: 0, coreBodyPlan: "DART" }),
      buildAttachedNode({ nodeId: "n2", parent: "CORE", organId: "JET_FLAGELLA", attachAngleRad: 180 * DEG, coreBodyPlan: "DART" }),
    ],
    mutations: [],
  };
  const defenderBp: CreatureBlueprint = {
    id: "crack-defender",
    name: "Crack Defender",
    color: "#94a3b8",
    coreBodyPlan: "DRIFTER",
    organs: [
      buildAttachedNode({ nodeId: "n1", parent: "CORE", organId: "CHITIN_PLATE", attachAngleRad: 25 * DEG, coreBodyPlan: "DRIFTER" }),
    ],
    mutations: [],
  };

  const crackSim = new ArenaSimulation(
    [
      { blueprint: attackerBp, isPlayer: false, x: -72, y: 0, angle: 0 },
      { blueprint: defenderBp, isPlayer: false, x: 40, y: 0, angle: Math.PI },
    ],
    { seed: 2101, enableArenaToys: false, enableBlooms: false }
  );
  crackSim.creatures[0].vx = 360;
  let sawArmorCrack = false;
  let sawStagger = false;
  let peakDefenderOmega = 0;

  for (let t = 0; t < 25; t++) {
    const snap = crackSim.step({
      [crackSim.creatures[0].id]: { ...EMPTY_INPUT, moveX: 1, boost: true },
      [crackSim.creatures[1].id]: EMPTY_INPUT,
    });
    if (snap.cues.some((c) => c.kind === "ARMOR_CRACK")) sawArmorCrack = true;
    const def = snap.creatures[1];
    if (def.turnStaggerTicks > 0) sawStagger = true;
    peakDefenderOmega = Math.max(peakDefenderOmega, Math.abs(def.angularVelocity));
  }

  // Part B: Pursuer moving in a fast leader's wake catches slipstreamTicks and accelerates faster than solo baseline
  const runnerBp: CreatureBlueprint = {
    id: "wake-runner",
    name: "Wake Runner",
    color: "#38bdf8",
    coreBodyPlan: "DART",
    organs: [
      buildAttachedNode({ nodeId: "n1", parent: "CORE", organId: "JET_FLAGELLA", attachAngleRad: 180 * DEG, coreBodyPlan: "DART" }),
    ],
    mutations: [],
  };

  const draftSim = new ArenaSimulation(
    [
      { blueprint: { ...runnerBp, id: "wake-leader" }, isPlayer: false, x: 0, y: 0, angle: 0 },
      { blueprint: { ...runnerBp, id: "wake-pursuer" }, isPlayer: false, x: -75, y: 0, angle: 0 },
    ],
    { seed: 2102, enableArenaToys: false, enableBlooms: false }
  );
  draftSim.creatures[0].vx = 280;
  draftSim.creatures[1].vx = 180;

  const soloSim = new ArenaSimulation(
    [{ blueprint: { ...runnerBp, id: "wake-solo" }, isPlayer: false, x: -75, y: 0, angle: 0 }],
    { seed: 2102, enableArenaToys: false, enableBlooms: false }
  );
  soloSim.creatures[0].vx = 180;

  let sawSlipstream = false;
  for (let t = 0; t < 35; t++) {
    draftSim.step({
      [draftSim.creatures[0].id]: { ...EMPTY_INPUT, moveX: 1 },
      [draftSim.creatures[1].id]: { ...EMPTY_INPUT, moveX: 1 },
    });
    soloSim.step({
      [soloSim.creatures[0].id]: { ...EMPTY_INPUT, moveX: 1 },
    });
    if (draftSim.creatures[1].slipstreamTicks > 0) sawSlipstream = true;
  }

  const draftVx = draftSim.creatures[1].vx;
  const soloVx = soloSim.creatures[0].vx;
  const fasterInWake = draftVx > soloVx + 4;
  const passed = sawArmorCrack && sawStagger && peakDefenderOmega > 0.2 && sawSlipstream && fasterInWake;

  return {
    name: "21. Chitin Armor-Crack Turn-Stagger & Wake Slipstream Proof",
    passed,
    detail: `crack=${sawArmorCrack}, stagger=${sawStagger}, def|ω|=${peakDefenderOmega.toFixed(2)}, slipstream=${sawSlipstream}, draftVx=${draftVx.toFixed(1)} vs soloVx=${soloVx.toFixed(1)}`,
  };
}

function checkInvariant22MapsBilliardMinesAndSuddenDeath(): InvariantResult {
  const maxBound = SIM_CONFIG.arenaRadius + 320;
  let allMapsClean = true;

  // Part A: Smoke-test all 4 hand-crafted maps for zero NaN/OOB
  for (let i = 0; i < ALL_ARENA_MAP_IDS.length; i++) {
    const mapId = ALL_ARENA_MAP_IDS[i];
    const sim = new ArenaSimulation(
      [
        { blueprint: BOT_ARCHETYPES[0].blueprint, isPlayer: false },
        { blueprint: BOT_ARCHETYPES[1].blueprint, isPlayer: false },
      ],
      { seed: 2200 + i, mapId, enableArenaToys: true, enableBlooms: true }
    );
    for (let t = 0; t < 120 && sim.winnerId === null; t++) {
      const snap = sim.getSnapshot();
      const inputs: Record<number, ControlInput> = {};
      for (const c of sim.creatures) {
        if (!c.isClone) inputs[c.id] = computeBotInput(c, snap);
      }
      const next = sim.step(inputs);
      if (hasAnyNonFinite(next) || next.creatures.some((c) => Math.hypot(c.x, c.y) > maxBound)) {
        allMapsClean = false;
        break;
      }
    }
  }

  // Part B: Volcanic Caldera lava rim burns creatures outside currentStartRadius
  const lavaSim = new ArenaSimulation(
    [{ blueprint: PLAYER_STARTER_BLUEPRINT, isPlayer: false, x: SIM_CONFIG.abyssalCurrentStart + 45, y: 0, angle: 0 }],
    { seed: 2210, mapId: "VOLCANIC_CALDERA", enableArenaToys: false, enableBlooms: false }
  );
  const startHpLava = lavaSim.creatures[0].hp;
  for (let t = 0; t < 30; t++) lavaSim.step({});
  const lavaBurned = lavaSim.creatures[0].hp < startHpLava - 5;

  // Part C: Thermal Trench jetstream accelerates a creature along +X at y = -260
  const trenchSim = new ArenaSimulation(
    [{ blueprint: PLAYER_STARTER_BLUEPRINT, isPlayer: false, x: -120, y: -260, angle: 0 }],
    { seed: 2211, mapId: "THERMAL_TRENCH", enableArenaToys: false, enableBlooms: false }
  );
  for (let t = 0; t < 30; t++) trenchSim.step({});
  const trenchPushed = trenchSim.creatures[0].vx > 45;

  // Part D: Billiard Spore Mine batting — Bumper Sac bats mine into armed depth-charge without self-detonating
  const batterBp: CreatureBlueprint = {
    id: "mine-batter",
    name: "Mine Batter",
    color: "#f59e0b",
    coreBodyPlan: "DRIFTER",
    organs: [
      buildAttachedNode({ nodeId: "n1", parent: "CORE", organId: "BUMPER_SAC", attachAngleRad: 0, coreBodyPlan: "DRIFTER" }),
    ],
    mutations: [],
  };
  const mineSim = new ArenaSimulation(
    [{ blueprint: batterBp, isPlayer: false, x: -72, y: 0, angle: 0 }],
    { seed: 2212, mapId: "OPEN_ABYSS", enableArenaToys: false, enableBlooms: false }
  );
  const mine = mineSim.addArenaToy("SPORE_MINE", 0, 0);
  mineSim.creatures[0].vx = 230;
  let mineArmed = false;
  let mineLaunchedVx = 0;
  for (let t = 0; t < 25; t++) {
    mineSim.step({ [mineSim.creatures[0].id]: { ...EMPTY_INPUT, moveX: 1 } });
    if (mine.armedTicks && mine.armedTicks > 0) {
      mineArmed = true;
      mineLaunchedVx = Math.max(mineLaunchedVx, mine.vx);
    }
  }
  const billiardWorked = mineArmed && mineLaunchedVx > 180 && mine.disabledTicks === 0;

  // Part E: Closing Sudden Death activates at suddenDeathStartTick and shrinks currentStartRadius
  const sdSim = new ArenaSimulation(
    [
      { blueprint: PLAYER_STARTER_BLUEPRINT, isPlayer: false, x: -100, y: 0, angle: 0 },
      { blueprint: PLAYER_STARTER_BLUEPRINT, isPlayer: false, x: 100, y: 0, angle: Math.PI },
    ],
    { seed: 2213, mapId: "OPEN_ABYSS", enableArenaToys: false, enableBlooms: false }
  );
  const initialR = sdSim.currentStartRadius;
  sdSim.tick = SIM_CONFIG.suddenDeathStartTick - 1;
  for (let t = 0; t < 60; t++) sdSim.step({});
  const suddenDeathShrunk = sdSim.suddenDeathActive && sdSim.currentStartRadius < initialR - 20;

  const passed = allMapsClean && lavaBurned && trenchPushed && billiardWorked && suddenDeathShrunk;
  return {
    name: "22. Hand-Crafted Maps, Billiard Mines & Closing Sudden Death Proof",
    passed,
    detail: `maps(${ALL_ARENA_MAP_IDS.length})=${allMapsClean}, lavaBurn=${lavaBurned}, trenchVx=${trenchSim.creatures[0].vx.toFixed(1)}, billiard=(armed:${mineArmed},vx:${mineLaunchedVx.toFixed(0)}), sdShrink=${suddenDeathShrunk}(${Math.round(initialR)}->${Math.round(sdSim.currentStartRadius)})`,
  };
}

function checkInvariant23HeavyWeaponTelegraphs(): InvariantResult {
  const windup = SIM_CONFIG.heavyWeaponTelegraphTicks;

  function testTelegraphFire(bp: CreatureBlueprint, expectKind: string, seed: number): {
    chargedOnTick1: boolean;
    emittedCue: boolean;
    firedAfterWindup: boolean;
  } {
    const sim = new ArenaSimulation(
      [{ blueprint: bp, isPlayer: true, x: 0, y: 0, angle: 0 }],
      { seed, enableArenaToys: false, enableBlooms: false, testDriveMode: true }
    );
    const id = sim.creatures[0].id;
    const fireInput: Record<number, ControlInput> = {
      [id]: { moveX: 0, moveY: 0, throttle: 0, turn: 0, boost: false, firePrimary: true, scheme: "MOUSE_AIM" },
    };
    const snap1 = sim.step(fireInput);
    const organ = sim.creatures[0].organs[0];
    const chargedOnTick1 = (organ.telegraphTicks ?? 0) === windup && sim.projectiles.length === 0;
    const emittedCue = snap1.cues.some((ev) => ev.kind === "WEAPON_CHARGE");

    // Step windup - 1 ticks: still charging, not yet fired
    let firedTooEarly = false;
    for (let t = 0; t < windup - 1; t++) {
      sim.step({ [id]: { moveX: 0, moveY: 0, throttle: 0, turn: 0, boost: false, firePrimary: false, scheme: "MOUSE_AIM" } });
      if (sim.projectiles.length > 0) firedTooEarly = true;
    }
    // Final release tick (even if firePrimary is no longer held, committed shot releases)
    sim.step({ [id]: { moveX: 0, moveY: 0, throttle: 0, turn: 0, boost: false, firePrimary: false, scheme: "MOUSE_AIM" } });
    const firedAfterWindup =
      !firedTooEarly &&
      sim.projectiles.length === 1 &&
      sim.projectiles[0].kind === expectKind &&
      (organ.telegraphTicks ?? 0) === 0;
    return { chargedOnTick1, emittedCue, firedAfterWindup };
  }

  // Part A: HARPOON_TENDRIL telegraphs for windup ticks then fires HARPOON
  const harpoonBp: CreatureBlueprint = {
    id: "tel-harpoon",
    name: "Harpoon",
    color: "#38bdf8",
    organs: [buildAttachedNode({ nodeId: "n1", parent: "CORE", organId: "HARPOON_TENDRIL", attachAngleRad: 0 })],
  };
  const harpoonRes = testTelegraphFire(harpoonBp, "HARPOON", 2301);

  // Part B: SIEGE_MORTAR (RECOIL_SPITTER + CHITIN_PLATE) telegraphs then fires SIEGE_SLUG
  const mortarSpitter = buildAttachedNode({ nodeId: "n1", parent: "CORE", organId: "RECOIL_SPITTER", attachAngleRad: 0 });
  const mortarPlate = buildAttachedNode({ nodeId: "n2", parent: mortarSpitter, organId: "CHITIN_PLATE", attachAngleRad: 60 * DEG });
  const mortarBp: CreatureBlueprint = {
    id: "tel-mortar",
    name: "Mortar",
    color: "#f59e0b",
    organs: [mortarSpitter, mortarPlate],
  };
  const mortarRes = testTelegraphFire(mortarBp, "SIEGE_SLUG", 2302);

  // Part C: Plain un-synergized RECOIL_SPITTER fires immediately on tick 1 without telegraph delay
  const plainSpitterBp: CreatureBlueprint = {
    id: "tel-plain",
    name: "Plain Spitter",
    color: "#22c55e",
    organs: [buildAttachedNode({ nodeId: "n1", parent: "CORE", organId: "RECOIL_SPITTER", attachAngleRad: 0 })],
  };
  const plainSim = new ArenaSimulation(
    [{ blueprint: plainSpitterBp, isPlayer: true, x: 0, y: 0, angle: 0 }],
    { seed: 2303, enableArenaToys: false, enableBlooms: false, testDriveMode: true }
  );
  plainSim.step({
    [plainSim.creatures[0].id]: { moveX: 0, moveY: 0, throttle: 0, turn: 0, boost: false, firePrimary: true, scheme: "MOUSE_AIM" },
  });
  const plainFiredImmediately =
    plainSim.projectiles.length === 1 &&
    plainSim.projectiles[0].kind === "ACID_GLOB" &&
    (plainSim.creatures[0].organs[0].telegraphTicks ?? 0) === 0;

  // Part D: Severing a charging heavy weapon cancels its telegraph without firing
  const cancelSim = new ArenaSimulation(
    [{ blueprint: harpoonBp, isPlayer: true, x: 0, y: 0, angle: 0 }],
    { seed: 2304, enableArenaToys: false, enableBlooms: false, testDriveMode: true }
  );
  const cancelId = cancelSim.creatures[0].id;
  cancelSim.step({
    [cancelId]: { moveX: 0, moveY: 0, throttle: 0, turn: 0, boost: false, firePrimary: true, scheme: "MOUSE_AIM" },
  });
  const startedCharge = (cancelSim.creatures[0].organs[0].telegraphTicks ?? 0) > 0;
  cancelSim.creatures[0].organs[0].severed = true;
  for (let t = 0; t < windup + 2; t++) cancelSim.step({});
  const severCanceled =
    startedCharge &&
    (cancelSim.creatures[0].organs[0].telegraphTicks ?? 0) === 0 &&
    cancelSim.projectiles.length === 0;

  const passed =
    harpoonRes.chargedOnTick1 &&
    harpoonRes.emittedCue &&
    harpoonRes.firedAfterWindup &&
    mortarRes.chargedOnTick1 &&
    mortarRes.emittedCue &&
    mortarRes.firedAfterWindup &&
    plainFiredImmediately &&
    severCanceled;

  return {
    name: "23. Heavy Weapon Telegraphs (Harpoon, Bomb/Mortar Wind-Up, Plain Instant, Sever Cancel)",
    passed,
    detail: `harpoon=${harpoonRes.chargedOnTick1 && harpoonRes.emittedCue && harpoonRes.firedAfterWindup}, mortar=${mortarRes.chargedOnTick1 && mortarRes.emittedCue && mortarRes.firedAfterWindup}, plainInstant=${plainFiredImmediately}, severCancel=${severCanceled} (windup=${windup}t)`,
  };
}

function checkInvariant24AsymmetricCoreBodyPlans(): InvariantResult {
  // Part A: DART Whipfoil accepts Depth-4 Small organ; DRIFTER rejects Depth-4 Small organ
  const d1 = buildAttachedNode({ nodeId: "d1", parent: "CORE", organId: "CALCIFIED_SPINE", attachAngleRad: 0, coreBodyPlan: "DART" });
  const d2 = buildAttachedNode({ nodeId: "d2", parent: d1, organId: "CALCIFIED_SPINE", attachAngleRad: 0, coreBodyPlan: "DART" });
  const d3 = buildAttachedNode({ nodeId: "d3", parent: d2, organId: "CALCIFIED_SPINE", attachAngleRad: 0, coreBodyPlan: "DART" });
  const d4 = buildAttachedNode({ nodeId: "d4", parent: d3, organId: "BONE_SPIKE", attachAngleRad: 0, coreBodyPlan: "DART" });
  const dartDepth4Ok = validateOrganPlacement([d1, d2, d3], d4, 40, undefined, "DART").valid;
  const drifterDepth4Rejected = !validateOrganPlacement([d1, d2, d3], d4, 40, undefined, "DRIFTER").valid;

  // Part B: LEVIATHAN Fortress Sockets accepts Depth-3 Medium organ; DRIFTER rejects Depth-3 Medium organ
  const l1 = buildAttachedNode({ nodeId: "l1", parent: "CORE", organId: "CALCIFIED_SPINE", attachAngleRad: 0, coreBodyPlan: "LEVIATHAN" });
  const l2 = buildAttachedNode({ nodeId: "l2", parent: l1, organId: "CALCIFIED_SPINE", attachAngleRad: 0, coreBodyPlan: "LEVIATHAN" });
  const l3 = buildAttachedNode({ nodeId: "l3", parent: l2, organId: "VOLATILE_BLISTER", attachAngleRad: 0, coreBodyPlan: "LEVIATHAN" });
  const levDepth3MedOk = validateOrganPlacement([l1, l2], l3, 40, undefined, "LEVIATHAN").valid;
  const drifterDepth3MedRejected = !validateOrganPlacement([l1, l2], l3, 40, undefined, "DRIFTER").valid;

  // Part C: DRIFTER Neural Membrane core conduit links D1 organs within 95° (and NOT on LEVIATHAN) + passive limb regrow
  const maw = buildAttachedNode({ nodeId: "m1", parent: "CORE", organId: "GRINDER_MAW", attachAngleRad: 0, coreBodyPlan: "DRIFTER" });
  const ink = buildAttachedNode({ nodeId: "i1", parent: "CORE", organId: "INK_VENT", attachAngleRad: 74 * DEG, coreBodyPlan: "DRIFTER" });
  const drifterConduitOk = computeActiveSynergies([maw, ink], "DRIFTER").some(
    (s) => s.id === "WHIRLPOOL_GULLET" && s.viaCoreConduit
  );
  const nonDrifterNoConduit = !computeActiveSynergies([maw, ink], "LEVIATHAN").some(
    (s) => s.id === "WHIRLPOOL_GULLET"
  );

  // Part D: NAUTILUS Pearl Carapace rejects rear-arc mount & cuts rear core damage by 55% with SHELL_DEFLECT
  const badRearMount = buildAttachedNode({ nodeId: "bad", parent: "CORE", organId: "JET_FLAGELLA", attachAngleRad: Math.PI, coreBodyPlan: "NAUTILUS" });
  const nautilusRearLocked = !validateOrganPlacement([], badRearMount, 40, undefined, "NAUTILUS").valid;

  const nautBp: CreatureBlueprint = {
    id: "test-naut",
    name: "Nautilus",
    color: "#fbbf24",
    coreBodyPlan: "NAUTILUS",
    organs: [],
  };
  const spitterBp: CreatureBlueprint = {
    id: "test-shooter",
    name: "Shooter",
    color: "#22d3ee",
    coreBodyPlan: "DRIFTER",
    organs: [buildAttachedNode({ nodeId: "s1", parent: "CORE", organId: "RECOIL_SPITTER", attachAngleRad: 0 })],
  };

  function shootNautilus(nautAngle: number): { dmg: number; sawDeflect: boolean } {
    const sim = new ArenaSimulation(
      [
        { blueprint: spitterBp, isPlayer: false, x: -120, y: 0, angle: 0 },
        { blueprint: nautBp, isPlayer: false, x: 20, y: 0, angle: nautAngle },
      ],
      { seed: 2401, enableArenaToys: false, enableBlooms: false }
    );
    const startHp = sim.creatures[1].hp;
    let sawDeflect = false;
    for (let t = 0; t < 25; t++) {
      const snap = sim.step({
        [sim.creatures[0].id]: { ...EMPTY_INPUT, firePrimary: t === 0 },
        [sim.creatures[1].id]: EMPTY_INPUT,
      });
      if (snap.cues.some((c) => c.kind === "SHELL_DEFLECT")) sawDeflect = true;
    }
    return { dmg: startHp - sim.creatures[1].hp, sawDeflect };
  }
  const rearShot = shootNautilus(0); // Nautilus faces +X; shot comes from -X (rear shell!)
  const frontShot = shootNautilus(Math.PI); // Nautilus faces -X; shot hits exposed front!
  const nautilusShellDrWorks = rearShot.sawDeflect && frontShot.dmg > 5 && rearShot.dmg < frontShot.dmg * 0.6;

  // Part E: SIPHONOPHORE articulated rear tail swings dynamically under mouse turn
  const siphonBp = createStarterBlueprint("SIPHONOPHORE");
  const siphSim = new ArenaSimulation(
    [{ blueprint: siphonBp, isPlayer: true, x: 0, y: 0, angle: 0 }],
    { seed: 2402, enableArenaToys: false, enableBlooms: false, testDriveMode: true }
  );
  let peakTailOffset = 0;
  let peakTailOmega = 0;
  for (let t = 0; t < 35; t++) {
    siphSim.step({
      [siphSim.creatures[0].id]: {
        moveX: 0,
        moveY: 1,
        throttle: 0,
        turn: 0,
        boost: false,
        firePrimary: false,
        aimWorldX: 0,
        aimWorldY: 420,
        hasAimTarget: true,
        scheme: "MOUSE_AIM",
      },
    });
    const sc = siphSim.creatures[0];
    peakTailOffset = Math.max(peakTailOffset, Math.abs(sc.tailAngleOffset ?? 0));
    peakTailOmega = Math.max(peakTailOmega, Math.abs(sc.tailAngularVelocity ?? 0));
  }
  const siphonPendulumWorks = peakTailOffset > 0.14 && peakTailOmega > 0.8;

  const passed =
    dartDepth4Ok &&
    drifterDepth4Rejected &&
    levDepth3MedOk &&
    drifterDepth3MedRejected &&
    drifterConduitOk &&
    nonDrifterNoConduit &&
    nautilusRearLocked &&
    nautilusShellDrWorks &&
    siphonPendulumWorks;

  return {
    name: "24. Asymmetric Core Body Plans Proof (5 Hulls)",
    passed,
    detail: `dartD4=${dartDepth4Ok}/${drifterDepth4Rejected}, levMedD3=${levDepth3MedOk}/${drifterDepth3MedRejected}, drifterConduit=${drifterConduitOk}/${nonDrifterNoConduit}, nautLock=${nautilusRearLocked}, nautDR=${rearShot.dmg.toFixed(1)}vs${frontShot.dmg.toFixed(1)}(deflect=${rearShot.sawDeflect}), siphTail=(Δθ=${peakTailOffset.toFixed(2)}, ω=${peakTailOmega.toFixed(2)})`,
  };
}

function checkInvariant25NewOrgansAndSynergies(): InvariantResult {
  // Part A: BIO_ANCHOR latches onto a REEF_ROCK creating a terrain tether and releases on Boost
  const anchorBp: CreatureBlueprint = {
    id: "test-anchor",
    name: "Anchor",
    color: "#14b8a6",
    coreBodyPlan: "DRIFTER",
    organs: [
      buildAttachedNode({ nodeId: "n1", parent: "CORE", organId: "BIO_ANCHOR", attachAngleRad: 0 }),
    ],
  };
  const anchorSim = new ArenaSimulation(
    [{ blueprint: anchorBp, isPlayer: true, x: -160, y: 0, angle: 0 }],
    { seed: 2501, enableArenaToys: false, enableBlooms: false, testDriveMode: true }
  );
  anchorSim.addArenaToy("REEF_ROCK", 30, 0);
  let latchedRock = false;
  let releasedAnchor = false;
  for (let t = 0; t < 45; t++) {
    const snap = anchorSim.step({
      [anchorSim.creatures[0].id]: {
        ...EMPTY_INPUT,
        firePrimary: t === 0,
        boost: t === 32,
      },
    });
    if (snap.tethers.some((th) => th.anchorWorldX !== undefined)) {
      latchedRock = true;
    }
    if (latchedRock && t >= 33 && snap.tethers.length === 0) {
      releasedAnchor = true;
    }
  }

  // Part B: VOLTAIC_NODE charges kinetically, discharges VOLTAIC_ARC, and applies soft Hydro-Disrupt (never stun)
  const voltBp: CreatureBlueprint = {
    id: "test-volt",
    name: "Volt",
    color: "#818cf8",
    coreBodyPlan: "DART",
    organs: [
      buildAttachedNode({ nodeId: "n1", parent: "CORE", organId: "VOLTAIC_NODE", attachAngleRad: 0, coreBodyPlan: "DART" }),
      buildAttachedNode({ nodeId: "n2", parent: "CORE", organId: "JET_FLAGELLA", attachAngleRad: Math.PI, coreBodyPlan: "DART" }),
    ],
  };
  const voltSim = new ArenaSimulation(
    [
      { blueprint: voltBp, isPlayer: true, x: -195, y: 0, angle: 0, vx: 360, vy: 0 },
      { blueprint: PLAYER_STARTER_BLUEPRINT, isPlayer: false, x: 115, y: 0, angle: Math.PI },
    ],
    { seed: 2502, enableArenaToys: false, enableBlooms: false }
  );
  let peakCharge = 0;
  let sawArcCue = false;
  let sawDisrupt = false;
  let disruptedMoved = false;
  for (let t = 0; t < 85; t++) {
    const c0 = voltSim.creatures[0];
    const charge = c0.organs[0].voltaicCharge ?? 0;
    peakCharge = Math.max(peakCharge, charge);
    const snap = voltSim.step({
      [c0.id]: { ...EMPTY_INPUT, moveX: 1, boost: t % 20 === 0, firePrimary: charge >= 55 },
      [voltSim.creatures[1].id]: { ...EMPTY_INPUT, moveX: 0, moveY: 1 },
    });
    if (snap.cues.some((c) => c.kind === "VOLTAIC_ZAP")) sawArcCue = true;
    const foe = voltSim.creatures[1];
    if ((foe.hydroDisruptTicks ?? 0) > 0) {
      sawDisrupt = true;
      if (Math.hypot(foe.vx, foe.vy) > 10) disruptedMoved = true;
    }
  }
  const voltaicWorked = peakCharge >= 55 && sawArcCue && sawDisrupt && disruptedMoved;

  // Part C: INK_VENT spawns Ink Cloud slowing enemy projectiles + DEPTH_CHARGE_PLUME ignites & detonates
  const inkBp: CreatureBlueprint = {
    id: "test-ink",
    name: "Inker",
    color: "#a855f7",
    coreBodyPlan: "DRIFTER",
    organs: [
      buildAttachedNode({ nodeId: "n1", parent: "CORE", organId: "INK_VENT", attachAngleRad: 0 }),
      buildAttachedNode({ nodeId: "n2", parent: "CORE", organId: "VOLATILE_BLISTER", attachAngleRad: 48 * DEG }),
    ],
  };
  const shooterBp: CreatureBlueprint = {
    id: "test-ink-foe",
    name: "Shooter",
    color: "#38bdf8",
    coreBodyPlan: "DRIFTER",
    organs: [buildAttachedNode({ nodeId: "s1", parent: "CORE", organId: "RECOIL_SPITTER", attachAngleRad: 0 })],
  };
  const inkSim = new ArenaSimulation(
    [
      { blueprint: inkBp, isPlayer: true, x: -10, y: 0, angle: 0 },
      { blueprint: shooterBp, isPlayer: false, x: 185, y: 0, angle: Math.PI },
    ],
    { seed: 2503, enableArenaToys: false, enableBlooms: false }
  );
  let spawnedCloud = false;
  let initialProjSpeed = 0;
  let slowedProjSpeed = Infinity;
  let sawDepthCharge = false;
  for (let t = 0; t < 55; t++) {
    const snap = inkSim.step({
      [inkSim.creatures[0].id]: {
        ...EMPTY_INPUT,
        boost: t === 0,
        firePrimary: t === 16, // Detonate linked Volatile Blister to ignite the Ink Cloud!
      },
      [inkSim.creatures[1].id]: { ...EMPTY_INPUT, firePrimary: t === 2 },
    });
    if (snap.inkClouds.length > 0) spawnedCloud = true;
    if (snap.cues.some((c) => c.kind === "INK_IGNITE" || (c.kind === "BOMB_EXPLODE" && c.label === "DEPTH CHARGE!"))) sawDepthCharge = true;
    for (const p of snap.projectiles) {
      if (p.ownerCreatureId === inkSim.creatures[1].id) {
        const sp = Math.hypot(p.vx, p.vy);
        if (initialProjSpeed === 0) initialProjSpeed = sp;
        if (sp < slowedProjSpeed) slowedProjSpeed = sp;
      }
    }
  }
  const projSlowedInInk = initialProjSpeed > 100 && slowedProjSpeed < initialProjSpeed * 0.78;
  const inkWorked = spawnedCloud && projSlowedInInk && sawDepthCharge;

  const passed = latchedRock && releasedAnchor && voltaicWorked && inkWorked;
  return {
    name: "25. New Organ Wave & Synergies Proof (Bio-Anchor, Voltaic, Ink Vent)",
    passed,
    detail: `anchor=(latch:${latchedRock}, rel:${releasedAnchor}), voltaic=(chg:${Math.round(peakCharge)}, arc:${sawArcCue}, disrupt:${sawDisrupt}, movable:${disruptedMoved}), ink=(cloud:${spawnedCloud}, slow:${Math.round(initialProjSpeed)}->${Math.round(slowedProjSpeed)}, depthCharge:${sawDepthCharge})`,
  };
}

/** A disconnected player's forfeit must end a duel at once, but leave a larger match running. */
function checkInvariant28Forfeit(): InvariantResult {
  const forfeitFirst = (count: number) => {
    const sim = new ArenaSimulation(
      BOT_ARCHETYPES.slice(0, count).map((b) => ({ blueprint: b.blueprint, isPlayer: false })),
      { seed: 2801, enableArenaToys: false, enableBlooms: false }
    );
    sim.forfeitCreature(sim.creatures[0].id);
    let snap = sim.getSnapshot();
    for (let t = 0; t < 10; t++) snap = sim.step({});
    return snap;
  };
  const duel = forfeitFirst(2);
  const ffa = forfeitFirst(3);
  const duelOk = duel.winnerId === BOT_ARCHETYPES[1].blueprint.id;
  const ffaOk =
    ffa.winnerId === null &&
    !ffa.creatures[0].alive &&
    ffa.eliminationOrder?.[0] === BOT_ARCHETYPES[0].blueprint.id;
  return {
    name: "28. Disconnect Forfeit Proof",
    passed: duelOk && ffaOk,
    detail: `duelWinner=${duel.winnerId}, ffaContinues=${ffaOk}`,
  };
}

/** Mutual same-contact hits must trade evenly regardless of spawn slot (the MP host is always slot 1). */
function checkInvariant27SimultaneousClash(): InvariantResult {
  const spikeBp = (id: string): CreatureBlueprint => ({
    id,
    name: id,
    color: "#22d3ee",
    coreBodyPlan: "DRIFTER",
    organs: [
      buildAttachedNode({ nodeId: "n1", parent: "CORE", organId: "BONE_SPIKE", attachAngleRad: 0, coreBodyPlan: "DRIFTER" }),
    ],
    mutations: [],
  });
  const clash = (prepare: (sim: ArenaSimulation) => void) => {
    const sim = new ArenaSimulation(
      [
        { blueprint: spikeBp("clash-a"), isPlayer: false, x: -90, y: 0, angle: 0, vx: 200, vy: 0 },
        { blueprint: spikeBp("clash-b"), isPlayer: false, x: 90, y: 0, angle: Math.PI, vx: -200, vy: 0 },
      ],
      { seed: 2701, enableArenaToys: false, enableBlooms: false }
    );
    prepare(sim);
    let snap = sim.getSnapshot();
    for (let t = 0; t < 60 && snap.winnerId === null; t++) {
      snap = sim.step({});
      if (sim.creatures.some((c) => c.organs[0].severed)) break;
    }
    return { sim, snap };
  };

  // Part A: both spikes are one hit from breaking — both must land and both must sever
  const sever = clash((sim) => sim.creatures.forEach((c) => (c.organs[0].hp = 1)));
  const [a, b] = sever.sim.creatures;
  const bothSevered = a.organs[0].severed && b.organs[0].severed;
  const evenHp = a.hp < a.maxHp && Math.abs(a.hp - b.hp) < 1e-6;

  // Part B: both cores are one hit from death — a mutual kill is a draw, not a slot-1 win
  const lethal = clash((sim) => sim.creatures.forEach((c) => (c.hp = 1)));
  const mutualKo = lethal.snap.winnerId === "DRAW";

  return {
    name: "27. Simultaneous Clash Slot-Fairness Proof",
    passed: bothSevered && evenHp && mutualKo,
    detail: `bothSevered=${bothSevered}, hp=(${a.hp.toFixed(1)} vs ${b.hp.toFixed(1)}), mutualKo=${lethal.snap.winnerId}`,
  };
}

function checkInvariant26LiveGraftAndLeviathanHunt(): InvariantResult {
  // Part A: Live-Graft Pit — 5 larvae in 1450px arena, wild scrap + live grafting + cap + determinism
  const runLiveGraftSim = (seed: number) => {
    const playerLarva = createLarvaBlueprint("DRIFTER", "#22d3ee", "Player Larva");
    const bots = createLiveGraftBotLarvae(seed, 4);
    const sim = new ArenaSimulation(
      [
        { blueprint: playerLarva, isPlayer: true },
        ...bots.map((bp) => ({ blueprint: bp, isPlayer: false })),
      ],
      {
        seed,
        enableArenaToys: true,
        enableBlooms: true,
        arenaRadius: SIM_CONFIG.liveGraftArenaRadius,
        currentStartRadius: SIM_CONFIG.liveGraftCurrentStart,
        liveGraftEnabled: true,
        liveGraftBiomassCap: SIM_CONFIG.liveGraftBiomassCap,
      }
    );
    let sawWildScrap = false;
    let sawGraftCue = false;
    let maxGrafts = 0;
    let maxBiomassObserved = 0;
    let anyNonFinite = false;
    let anyOob = false;
    let lastSnap = sim.getSnapshot();
    for (let t = 0; t < 1200; t++) {
      if (lastSnap.winnerId !== null) break;
      const inputs: Record<number, ControlInput> = {};
      for (const c of sim.creatures) {
        if (!c.isClone) inputs[c.id] = computeBotInput(c, lastSnap);
      }
      lastSnap = sim.step(inputs);
      if (hasAnyNonFinite(lastSnap)) anyNonFinite = true;
      for (const sc of lastSnap.edibleScrap) {
        if (sc.sourceCreatureId === 0) sawWildScrap = true;
      }
      if (lastSnap.cues.some((c) => c.kind === "LIMB_GRAFT")) sawGraftCue = true;
      for (const c of lastSnap.creatures) {
        if (c.isClone) continue;
        if (Math.hypot(c.x, c.y) > lastSnap.arenaRadius + 40) anyOob = true;
        maxGrafts = Math.max(maxGrafts, c.graftCount ?? 0);
        const bio = computeTotalBiomass(c.organs.map((o) => o.node));
        maxBiomassObserved = Math.max(maxBiomassObserved, bio);
      }
    }
    const sig = lastSnap.creatures
      .map((c) => `${c.id}:${c.x.toFixed(4)}:${c.y.toFixed(4)}:${c.hp.toFixed(4)}:${c.organs.length}:${c.graftCount ?? 0}`)
      .join("|");
    return {
      sawWildScrap,
      sawGraftCue,
      maxGrafts,
      maxBiomassObserved,
      anyNonFinite,
      anyOob,
      sig,
    };
  };

  const lg1 = runLiveGraftSim(2601);
  const lg2 = runLiveGraftSim(2601);
  const liveGraftDeterministic = lg1.sig === lg2.sig;
  const liveGraftOk =
    lg1.sawWildScrap &&
    lg1.sawGraftCue &&
    lg1.maxGrafts >= 1 &&
    lg1.maxBiomassObserved <= SIM_CONFIG.liveGraftBiomassCap &&
    !lg1.anyNonFinite &&
    !lg1.anyOob &&
    liveGraftDeterministic;

  // Part B1: Leviathan Hunt — Zero friendly fire between Team 1 allies
  const allySpitterBp: CreatureBlueprint = {
    id: "ally-shooter",
    name: "Ally A",
    color: "#22d3ee",
    coreBodyPlan: "DRIFTER",
    organs: [
      buildAttachedNode({ nodeId: "a1", parent: "CORE", organId: "RECOIL_SPITTER", attachAngleRad: 0 }),
      buildAttachedNode({ nodeId: "a2", parent: "CORE", organId: "BUMPER_SAC", attachAngleRad: 40 * DEG }),
      buildAttachedNode({ nodeId: "a3", parent: "CORE", organId: "BONE_SPIKE", attachAngleRad: -40 * DEG }),
    ],
  };
  const allyTargetBp: CreatureBlueprint = {
    id: "ally-target",
    name: "Ally B",
    color: "#34d399",
    coreBodyPlan: "DRIFTER",
    organs: [
      buildAttachedNode({ nodeId: "b1", parent: "CORE", organId: "BONE_SPIKE", attachAngleRad: 0 }),
    ],
  };
  const ffSim = new ArenaSimulation(
    [
      { blueprint: allySpitterBp, isPlayer: true, x: -75, y: 0, angle: 0, teamId: HUNTER_TEAM_ID },
      { blueprint: allyTargetBp, isPlayer: false, x: 75, y: 0, angle: Math.PI, teamId: HUNTER_TEAM_ID },
      {
        blueprint: createLeviathanBossBlueprint(),
        isPlayer: false,
        x: 0,
        y: 520,
        angle: 0,
        teamId: BOSS_TEAM_ID,
        isBoss: true,
        bossScale: SIM_CONFIG.bossCoreScale,
        maxHpOverride: getLeviathanBossMaxHp(2),
        coreMassOverride: SIM_CONFIG.bossCoreMass,
      },
    ],
    { seed: 2602, enableArenaToys: false, enableBlooms: false }
  );
  const startHpA = ffSim.creatures[0].hp;
  const startHpB = ffSim.creatures[1].hp;
  for (let t = 0; t < 60; t++) {
    ffSim.step({
      [ffSim.creatures[0].id]: { ...EMPTY_INPUT, moveX: 1, firePrimary: true, boost: t % 15 === 0 },
      [ffSim.creatures[1].id]: { ...EMPTY_INPUT, moveX: -1, firePrimary: true, boost: false },
      [ffSim.creatures[2].id]: EMPTY_INPUT,
    });
  }
  const zeroFriendlyFire =
    ffSim.creatures[0].hp === startHpA && ffSim.creatures[1].hp === startHpB;

  // Part B2: Boss 3-Phase State Machine (Phase 1 -> 2 Ink Frenzy -> 3 Voltaic Meltdown) + Determinism
  const makeBossRaidSim = (seed: number) => {
    const allies = createRaidAllyBlueprints(seed, 2);
    const bossBp = createLeviathanBossBlueprint();
    return new ArenaSimulation(
      [
        { blueprint: BOT_ARCHETYPES[0].blueprint, isPlayer: true, teamId: HUNTER_TEAM_ID },
        ...allies.map((bp) => ({ blueprint: bp, isPlayer: false, teamId: HUNTER_TEAM_ID })),
        {
          blueprint: bossBp,
          isPlayer: false,
          teamId: BOSS_TEAM_ID,
          isBoss: true,
          bossScale: SIM_CONFIG.bossCoreScale,
          maxHpOverride: getLeviathanBossMaxHp(3),
          coreMassOverride: SIM_CONFIG.bossCoreMass,
        },
      ],
      { seed, enableArenaToys: true, enableBlooms: true }
    );
  };

  const phaseSim = makeBossRaidSim(2603);
  const boss = phaseSim.creatures.find((c) => c.isBoss)!;
  const hunter0 = phaseSim.creatures[0];
  const startsPhase1 = boss.bossPhase === 1;
  // Trigger Phase 2 (<= 65% HP)
  boss.hp = boss.maxHp * 0.6;
  const snapP2 = phaseSim.step({
    [phaseSim.creatures[0].id]: EMPTY_INPUT,
    [phaseSim.creatures[1].id]: EMPTY_INPUT,
    [phaseSim.creatures[2].id]: EMPTY_INPUT,
    [boss.id]: EMPTY_INPUT,
  });
  const enteredPhase2 =
    boss.bossPhase === 2 &&
    snapP2.cues.some((c) => c.kind === "BOSS_PHASE") &&
    snapP2.inkClouds.length > 0;

  // Trigger Phase 3 (<= 30% HP) and verify Voltaic Meltdown overload pulse damages nearby hunter
  boss.hp = boss.maxHp * 0.25;
  hunter0.x = boss.x + 150;
  hunter0.y = boss.y;
  const hunterHpBeforeOverload = hunter0.hp;
  let enteredPhase3 = false;
  let sawOverloadZap = false;
  for (let t = 0; t < SIM_CONFIG.bossPhase3VoltaicIntervalTicks + 12; t++) {
    // Keep hunter within overload range
    const s = phaseSim.step({
      [phaseSim.creatures[0].id]: EMPTY_INPUT,
      [phaseSim.creatures[1].id]: EMPTY_INPUT,
      [phaseSim.creatures[2].id]: EMPTY_INPUT,
      [boss.id]: EMPTY_INPUT,
    });
    if (boss.bossPhase === 3 && boss.apexSurgeTicks > 0) enteredPhase3 = true;
    if (s.cues.some((c) => c.kind === "VOLTAIC_ZAP" && c.sourceCreatureId === boss.id)) {
      sawOverloadZap = true;
    }
  }
  const overloadDamagedHunter = sawOverloadZap && hunter0.hp < hunterHpBeforeOverload;

  // Part B3: Full Raid determinism & numeric stability check
  const runBossAiSim = (seed: number) => {
    const sim = makeBossRaidSim(seed);
    let anyNonFinite = false;
    let anyOob = false;
    let lastSnap = sim.getSnapshot();
    for (let t = 0; t < 600; t++) {
      if (lastSnap.winnerId !== null) break;
      const inputs: Record<number, ControlInput> = {};
      for (const c of sim.creatures) {
        if (!c.isClone) inputs[c.id] = computeBotInput(c, lastSnap);
      }
      lastSnap = sim.step(inputs);
      if (hasAnyNonFinite(lastSnap)) anyNonFinite = true;
      for (const c of lastSnap.creatures) {
        if (!c.isClone && Math.hypot(c.x, c.y) > lastSnap.arenaRadius + 40) anyOob = true;
      }
    }
    const sig = lastSnap.creatures
      .map((c) => `${c.id}:${c.x.toFixed(4)}:${c.y.toFixed(4)}:${c.hp.toFixed(4)}:${c.bossPhase ?? 0}`)
      .join("|");
    return { anyNonFinite, anyOob, sig };
  };
  const br1 = runBossAiSim(2604);
  const br2 = runBossAiSim(2604);
  const bossRaidDeterministic = br1.sig === br2.sig && !br1.anyNonFinite && !br1.anyOob;

  const passed =
    liveGraftOk &&
    zeroFriendlyFire &&
    startsPhase1 &&
    enteredPhase2 &&
    enteredPhase3 &&
    overloadDamagedHunter &&
    bossRaidDeterministic;

  return {
    name: "26. Phase 3 Game Modes Proof (Live-Graft Pit & Leviathan Hunt Raid)",
    passed,
    detail: `liveGraft=(wild:${lg1.sawWildScrap}, cue:${lg1.sawGraftCue}, maxGrafts:${lg1.maxGrafts}, maxBio:${lg1.maxBiomassObserved}/${SIM_CONFIG.liveGraftBiomassCap}, det:${liveGraftDeterministic}), bossRaid=(zeroFF:${zeroFriendlyFire}, p1:${startsPhase1}, p2:${enteredPhase2}, p3:${enteredPhase3}, overload:${overloadDamagedHunter}, det:${bossRaidDeterministic})`,
  };
}

function main(): void {
  console.log("=== Abyssal Hunter Physics & Open-Water Regression Suite (28 Invariants) ===\n");

  const r1 = checkInvariant1Determinism();
  const r3 = checkInvariant3AntiTunneling();
  const r4 = checkInvariant4LinearMomentumConservation();
  const r5 = checkInvariant5SymmetricVsAsymmetricTorque();
  const r6 = checkInvariant6NewtonsThirdLawRecoil();
  const r7 = checkInvariant7RestitutionSeparation();
  const r8 = checkInvariant8TetherStability();
  const r9Wrap = checkInvariant9MatchHealthAndPenetration();
  const r10 = checkInvariant10ProximitySynergies();
  const r11 = checkInvariant11RuleBenderMutations();
  const r12 = checkInvariant12ArenaToys();
  const r13 = checkInvariant13BreakableLimbsAndCascadeSevering();
  const r14 = checkInvariant14MouseWhipAndSpinCoexistence();
  const r15 = checkInvariant15BloomScrapRegrowAndBotParity(r9Wrap);
  const r16 = checkInvariant16AnatomicalSizeDepthAndSpineConduit();
  const r17 = checkInvariant17CoreBodyPlanAndBotParity(r9Wrap);
  const r18 = checkInvariant18BombLobberMeleeCounterplay();
  const r19 = checkInvariant19ModuleRegistryAndSmoke();
  const r20 = checkInvariant20ArchetypeCounterplayCoverage();
  const r21 = checkInvariant21ArmorCrackAndWakeSlipstream();
  const r22 = checkInvariant22MapsBilliardMinesAndSuddenDeath();
  const r23 = checkInvariant23HeavyWeaponTelegraphs();
  const r24 = checkInvariant24AsymmetricCoreBodyPlans();
  const r25 = checkInvariant25NewOrgansAndSynergies();
  const r26 = checkInvariant26LiveGraftAndLeviathanHunt();
  const r27 = checkInvariant27SimultaneousClash();
  const r28 = checkInvariant28Forfeit();

  const r2: InvariantResult = {
    name: "2. Zero Numerical Explosion (NaN / Infinity)",
    passed:
      !r9Wrap.anyNonFinite &&
      r1.passed &&
      r3.passed &&
      r8.passed &&
      r11.passed &&
      r12.passed &&
      r18.passed &&
      r19.passed &&
      r20.passed &&
      r21.passed &&
      r22.passed &&
      r23.passed &&
      r24.passed &&
      r25.passed &&
      r26.passed &&
      r27.passed &&
      r28.passed,
    detail: !r9Wrap.anyNonFinite
      ? "0 NaN/Infinity values across all 28 unit proofs and 112+ open-water matches"
      : "Detected non-finite value during simulation",
  };

  const results = [
    r1,
    r2,
    r3,
    r4,
    r5,
    r6,
    r7,
    r8,
    r9Wrap.result,
    r10,
    r11,
    r12,
    r13,
    r14,
    r15,
    r16,
    r17,
    r18,
    r19,
    r20,
    r21,
    r22,
    r23,
    r24,
    r25,
    r26,
    r27,
    r28,
  ];

  let allPassed = true;
  for (const res of results) {
    const badge = res.passed ? "[PASS]" : "[FAIL]";
    console.log(`${badge} ${res.name}`);
    console.log(`       ${res.detail}`);
    if (!res.passed) allPassed = false;
  }

  console.log("\n================================================================");
  if (allPassed) {
    console.log("ALL 28 PHYSICS, CORE-HULL, ORGAN-WAVE, GAME-MODE, MAP, TELEGRAPH, COUNTERPLAY & BOT PARITY INVARIANTS PASSED!");
    process.exit(0);
  } else {
    console.error("PHYSICS REGRESSION GATE FAILED!");
    process.exit(1);
  }
}

main();
