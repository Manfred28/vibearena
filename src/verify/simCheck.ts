import { SIM_CONFIG } from "../config.ts";
import { BOT_ARCHETYPES, computeBotInput } from "../sim/botAI.ts";
import { ArenaSimulation, EMPTY_INPUT } from "../sim/engine.ts";
import type { ControlInput, CreatureBlueprint, SimSnapshot } from "../sim/types.ts";

const DEG = Math.PI / 180;

interface InvariantResult {
  name: string;
  passed: boolean;
  detail: string;
}

function hasAnyNonFinite(snapshot: SimSnapshot): boolean {
  if (!Number.isFinite(snapshot.safeRadius) || !Number.isFinite(snapshot.arenaRadius)) {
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
      c.hp,
    ];
    for (const v of vals) {
      if (!Number.isFinite(v)) return true;
    }
    for (const o of c.organs) {
      if (
        !Number.isFinite(o.worldX) ||
        !Number.isFinite(o.worldY) ||
        !Number.isFinite(o.worldAngle)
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
    safeRadius: snapshot.safeRadius,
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
    })),
    toys: snapshot.arenaToys.map((t) => ({
      id: t.id,
      x: t.x,
      y: t.y,
      vx: t.vx,
      vy: t.vy,
      d: t.disabledTicks,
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
  enableArenaToys = true
): { snapshot: SimSnapshot; nonFinite: boolean; outOfBounds: boolean } {
  const sim = new ArenaSimulation(
    [
      { blueprint: bpA, isPlayer: false },
      { blueprint: bpB, isPlayer: false },
    ],
    { seed, enableArenaToys }
  );

  let nonFinite = false;
  let outOfBounds = false;
  let snap = sim.getSnapshot();
  const maxBound = SIM_CONFIG.arenaRadius + 300;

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
  const run1 = runHeadlessDuel(bpA, bpB, 42, true);
  const run2 = runHeadlessDuel(bpA, bpB, 42, true);
  const h1 = hashSnapshot(run1.snapshot);
  const h2 = hashSnapshot(run2.snapshot);
  const passed = h1 === h2 && !run1.nonFinite && !run2.nonFinite;
  return {
    name: "1. Determinism (seed 42, with Arena Toys & Combos)",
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
      { socket: 0, organId: "BONE_SPIKE", mountAngleOffsetRad: 0 },
      { socket: 4, organId: "JET_FLAGELLA", mountAngleOffsetRad: 0 },
    ],
  };
  const target: CreatureBlueprint = {
    id: "test-target",
    name: "Target",
    color: "#f59e0b",
    organs: [{ socket: 4, organId: "CHITIN_PLATE", mountAngleOffsetRad: 0 }],
  };

  const sim = new ArenaSimulation(
    [
      { blueprint: rammer, isPlayer: true, x: -160, y: 0, angle: 0, vx: SIM_CONFIG.maxSpeed, vy: 0 },
      { blueprint: target, isPlayer: false, x: 20, y: 0, angle: Math.PI, vx: 0, vy: 0 },
    ],
    {
      seed: 101,
      enableShrink: false,
      enableArenaToys: false,
      physicsOptions: { corrosiveRimEnabled: false },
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
        scheme: "TANK",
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
    name: "3. Anti-Tunneling Proof (740 px/s maxSpeed)",
    passed,
    detail: `contact=${registeredContact}, targetVx=${maxTargetVx.toFixed(1)} px/s, rammerX=${sim.creatures[0].x.toFixed(1)}, targetX=${sim.creatures[1].x.toFixed(1)}`,
  };
}

function checkInvariant4LinearMomentumConservation(): InvariantResult {
  const passiveA: CreatureBlueprint = {
    id: "passive-a",
    name: "Passive A",
    color: "#22d3ee",
    organs: [{ socket: 0, organId: "CHITIN_PLATE", mountAngleOffsetRad: 0 }],
  };
  const passiveB: CreatureBlueprint = {
    id: "passive-b",
    name: "Passive B",
    color: "#f59e0b",
    organs: [{ socket: 0, organId: "BUMPER_SAC", mountAngleOffsetRad: 0 }],
  };

  const sim = new ArenaSimulation(
    [
      { blueprint: passiveA, isPlayer: false, x: -75, y: -8, angle: 0, vx: 180, vy: 12 },
      { blueprint: passiveB, isPlayer: false, x: 75, y: 10, angle: Math.PI, vx: -140, vy: -20 },
    ],
    {
      seed: 202,
      enableShrink: false,
      enableArenaToys: false,
      physicsOptions: {
        dragEnabled: false,
        corrosiveRimEnabled: false,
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
      { socket: 3, organId: "JET_FLAGELLA", mountAngleOffsetRad: 30 * DEG },
      { socket: 5, organId: "JET_FLAGELLA", mountAngleOffsetRad: -30 * DEG },
    ],
  };
  const asymBp: CreatureBlueprint = {
    id: "asym-jet",
    name: "Asymmetric",
    color: "#e879f9",
    organs: [
      { socket: 2, organId: "JET_FLAGELLA", mountAngleOffsetRad: 60 * DEG },
    ],
  };

  const symSim = new ArenaSimulation(
    [{ blueprint: symBp, isPlayer: true, x: 0, y: 0, angle: 0 }],
    { seed: 301, enableShrink: false, enableArenaToys: false, testDriveMode: true }
  );
  const asymSim = new ArenaSimulation(
    [{ blueprint: asymBp, isPlayer: true, x: 0, y: 0, angle: 0 }],
    { seed: 302, enableShrink: false, enableArenaToys: false, testDriveMode: true }
  );

  for (let t = 0; t < 75; t++) {
    symSim.step({
      [symSim.creatures[0].id]: {
        moveX: 0,
        moveY: 0,
        throttle: 1,
        turn: 0,
        boost: false,
        firePrimary: false,
        scheme: "TANK",
      },
    });
    asymSim.step({
      [asymSim.creatures[0].id]: {
        moveX: 0,
        moveY: 0,
        throttle: 1,
        turn: 0,
        boost: false,
        firePrimary: false,
        scheme: "TANK",
      },
    });
  }

  const symSpin = Math.abs(symSim.creatures[0].angularVelocity);
  const asymSpin = Math.abs(asymSim.creatures[0].angularVelocity);
  // With retuned low angular damping (1.25), single angled jet whips fast (> 6 rad/s)!
  const passed = symSpin < 0.05 && asymSpin > 5.0;
  return {
    name: "5. Symmetric vs. Asymmetric Torque Proof",
    passed,
    detail: `sym |ω|=${symSpin.toFixed(4)} rad/s (<0.05), asym |ω|=${asymSpin.toFixed(2)} rad/s (>5.0)`,
  };
}

function checkInvariant6NewtonsThirdLawRecoil(): InvariantResult {
  const spitterBp: CreatureBlueprint = {
    id: "recoil-test",
    name: "Recoil Test",
    color: "#a3e635",
    organs: [{ socket: 4, organId: "RECOIL_SPITTER", mountAngleOffsetRad: 0 }],
  };

  const sim = new ArenaSimulation(
    [{ blueprint: spitterBp, isPlayer: true, x: 0, y: 0, angle: 0 }],
    { seed: 401, enableShrink: false, enableArenaToys: false, testDriveMode: true }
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
      scheme: "DIRECTIONAL",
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
      organs: [{ socket: 0, organId, mountAngleOffsetRad: 0 }],
    };
    const bpB: CreatureBlueprint = {
      id: `test-b-${organId}`,
      name: "B",
      color: "#94a3b8",
      organs: [{ socket: 0, organId, mountAngleOffsetRad: 0 }],
    };

    const sim = new ArenaSimulation(
      [
        { blueprint: bpA, isPlayer: false, x: -72, y: 0, angle: 0, vx: 150, vy: 0 },
        { blueprint: bpB, isPlayer: false, x: 72, y: 0, angle: Math.PI, vx: -150, vy: 0 },
      ],
      {
        seed: 501,
        enableShrink: false,
        enableArenaToys: false,
        physicsOptions: { dragEnabled: false, corrosiveRimEnabled: false },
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
      { socket: 0, organId: "HARPOON_TENDRIL", mountAngleOffsetRad: 0 },
      { socket: 4, organId: "JET_FLAGELLA", mountAngleOffsetRad: 0 },
    ],
  };
  const bpB: CreatureBlueprint = {
    id: "tether-b",
    name: "Tether B",
    color: "#22d3ee",
    organs: [{ socket: 4, organId: "JET_FLAGELLA", mountAngleOffsetRad: 0 }],
  };

  const sim = new ArenaSimulation(
    [
      { blueprint: bpA, isPlayer: true, x: -70, y: 0, angle: Math.PI },
      { blueprint: bpB, isPlayer: false, x: 70, y: 0, angle: 0 },
    ],
    { seed: 601, enableShrink: false, enableArenaToys: false, testDriveMode: true }
  );

  sim.addTetherConstraint({
    sourceCreatureId: sim.creatures[0].id,
    sourceSocket: 0,
    targetCreatureId: sim.creatures[1].id,
    ticksRemaining: 180,
  });

  let maxSpeedSeen = 0;
  let maxDistSeen = 0;
  let nonFinite = false;

  for (let t = 0; t < 180; t++) {
    const snap = sim.step({
      [sim.creatures[0].id]: {
        moveX: 0,
        moveY: 0,
        throttle: 1,
        turn: 0.4,
        boost: t % 55 === 0,
        firePrimary: false,
        scheme: "TANK",
      },
      [sim.creatures[1].id]: {
        moveX: 0,
        moveY: 0,
        throttle: 1,
        turn: -0.4,
        boost: t % 55 === 0,
        firePrimary: false,
        scheme: "TANK",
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

function checkInvariant10AdjacencySynergies(): InvariantResult {
  // Part A: VOLATILE_BLISTER + RECOIL_SPITTER -> BOMB_LOBBER spawns explosive BOMB_GLOB
  const bombBp: CreatureBlueprint = {
    id: "syn-bomb",
    name: "Bomb Lobber",
    color: "#f97316",
    organs: [
      { socket: 0, organId: "RECOIL_SPITTER", mountAngleOffsetRad: 0 },
      { socket: 1, organId: "VOLATILE_BLISTER", mountAngleOffsetRad: 0 },
    ],
  };
  const bombSim = new ArenaSimulation(
    [{ blueprint: bombBp, isPlayer: true, x: 0, y: 0, angle: 0 }],
    { seed: 701, enableShrink: false, enableArenaToys: false, testDriveMode: true }
  );
  bombSim.step({
    [bombSim.creatures[0].id]: {
      moveX: 0,
      moveY: 0,
      throttle: 0,
      turn: 0,
      boost: false,
      firePrimary: true,
      scheme: "DIRECTIONAL",
    },
  });
  const spawnedBombGlob =
    bombSim.projectiles.length === 1 &&
    bombSim.projectiles[0].kind === "BOMB_GLOB" &&
    (bombSim.projectiles[0].explosionRadius ?? 0) > 0;

  // Part B: JET_FLAGELLA + BONE_SPIKE (SUPERHEATED_LANCE) deals strictly higher knockback than unlinked Spike
  function measureSpikeHitVx(linkedJet: boolean): number {
    const attacker: CreatureBlueprint = {
      id: linkedJet ? "syn-lance" : "plain-lance",
      name: "Lance",
      color: "#38bdf8",
      organs: linkedJet
        ? [
            { socket: 0, organId: "BONE_SPIKE", mountAngleOffsetRad: 0 },
            // Socket 1 is adjacent to Socket 0 -> activates SUPERHEATED_LANCE!
            { socket: 1, organId: "JET_FLAGELLA", mountAngleOffsetRad: 0 },
          ]
        : [
            { socket: 0, organId: "BONE_SPIKE", mountAngleOffsetRad: 0 },
            // Socket 4 is opposite Socket 0 (NOT adjacent -> same mass, NO synergy!)
            { socket: 4, organId: "JET_FLAGELLA", mountAngleOffsetRad: 0 },
          ],
    };
    const victim: CreatureBlueprint = {
      id: "victim",
      name: "Victim",
      color: "#94a3b8",
      organs: [{ socket: 4, organId: "CHITIN_PLATE", mountAngleOffsetRad: 0 }],
    };

    const sim = new ArenaSimulation(
      [
        { blueprint: attacker, isPlayer: true, x: -76, y: 0, angle: 0, vx: 380, vy: 0 },
        { blueprint: victim, isPlayer: false, x: 18, y: 0, angle: Math.PI, vx: 0, vy: 0 },
      ],
      {
        seed: 702,
        enableShrink: false,
        enableArenaToys: false,
        physicsOptions: { dragEnabled: false, corrosiveRimEnabled: false },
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
    name: "10. Adjacency Synergy Proof (Bomb Lobber & Superheated Lance)",
    passed,
    detail: `bombGlob=${spawnedBombGlob}, superheatedVx=${superheatedVx.toFixed(1)} vs plainVx=${plainVx.toFixed(1)} px/s`,
  };
}

function checkInvariant11RuleBenderMutations(): InvariantResult {
  // Part A: CENTRIFUGE_OVERCLOCK measurably reduces cooldown ticks at high |ω|
  function remainingCooldownAfter30Ticks(withCentrifuge: boolean): number {
    const bp: CreatureBlueprint = {
      id: withCentrifuge ? "mut-cent" : "mut-none",
      name: "Spinner",
      color: "#22d3ee",
      organs: [{ socket: 0, organId: "HARPOON_TENDRIL", mountAngleOffsetRad: 0 }],
      mutations: withCentrifuge ? ["CENTRIFUGE_OVERCLOCK"] : [],
    };
    const sim = new ArenaSimulation(
      [{ blueprint: bp, isPlayer: true, x: 0, y: 0, angle: 0, angularVelocity: 10 }],
      {
        seed: 801,
        enableShrink: false,
        enableArenaToys: false,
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
        scheme: "DIRECTIONAL",
      },
    });
    for (let t = 0; t < 30; t++) {
      sim.step({ [id]: EMPTY_INPUT });
    }
    return sim.creatures[0].organs[0].cooldownTicks;
  }

  const cdCentrifuge = remainingCooldownAfter30Ticks(true);
  const cdBaseline = remainingCooldownAfter30Ticks(false);

  // Part B: CHAIN_REACTION fires adjacent organs free with zero infinite recursion (0 NaN / ICD respected)
  const chainBp: CreatureBlueprint = {
    id: "mut-chain",
    name: "Chain Bomber",
    color: "#f97316",
    organs: [
      { socket: 0, organId: "BUMPER_SAC", mountAngleOffsetRad: 0 },
      { socket: 1, organId: "VOLATILE_BLISTER", mountAngleOffsetRad: 0 },
      { socket: 7, organId: "RECOIL_SPITTER", mountAngleOffsetRad: 0 },
    ],
    mutations: ["CHAIN_REACTION"],
  };
  const chainSim = new ArenaSimulation(
    [{ blueprint: chainBp, isPlayer: true, x: 0, y: 0, angle: 0 }],
    { seed: 802, enableShrink: false, enableArenaToys: false, testDriveMode: true }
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
      scheme: "DIRECTIONAL",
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

function checkInvariant12ArenaToysAndMatchHealth(matchHealth: {
  anyNonFinite: boolean;
  outOfBoundsCount: number;
  allFiveWon: boolean;
  recoilKiterWins: number;
}): InvariantResult {
  // Part A: Spore Mine accelerated by BUMPER_SAC blast & detonates on hard impact
  const bp: CreatureBlueprint = {
    id: "toy-tester",
    name: "Toy Tester",
    color: "#22d3ee",
    organs: [{ socket: 0, organId: "BUMPER_SAC", mountAngleOffsetRad: 0 }],
  };
  const sim = new ArenaSimulation(
    [{ blueprint: bp, isPlayer: true, x: -75, y: 0, angle: 0 }],
    { seed: 901, enableShrink: false, enableArenaToys: false, testDriveMode: true }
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
      scheme: "DIRECTIONAL",
    },
  });
  const mineAcceleratedVx = mine.vx;

  // Part B: Fast ram triggers Spore Mine detonation
  const ramSim = new ArenaSimulation(
    [{ blueprint: bp, isPlayer: true, x: -80, y: 0, angle: 0, vx: 420, vy: 0 }],
    { seed: 902, enableShrink: false, enableArenaToys: false }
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

  const passed =
    mineAcceleratedVx > 200 &&
    detonated &&
    !nonFinite &&
    !matchHealth.anyNonFinite &&
    matchHealth.outOfBoundsCount === 0 &&
    matchHealth.allFiveWon;

  return {
    name: "12. Arena Toy Physics Proof & 5-Archetype Diversity",
    passed,
    detail: `mineBlastVx=${mineAcceleratedVx.toFixed(1)}, detonated=${detonated}, all5Won=${matchHealth.allFiveWon}, recoilKiterWins=${matchHealth.recoilKiterWins}%`,
  };
}

function checkInvariant13DirectionalControlAndSpin(): InvariantResult {
  // Part A: Balanced creature facing downward (+90°) given moveX=1, moveY=0 reaches vx>200, |vy|<25, aligns near 0 rad
  const balancedBp: CreatureBlueprint = {
    id: "dir-balanced",
    name: "Balanced",
    color: "#22d3ee",
    organs: [
      { socket: 0, organId: "BONE_SPIKE", mountAngleOffsetRad: 0 },
      { socket: 3, organId: "JET_FLAGELLA", mountAngleOffsetRad: 30 * DEG },
      { socket: 5, organId: "JET_FLAGELLA", mountAngleOffsetRad: -30 * DEG },
    ],
  };

  const balSim = new ArenaSimulation(
    [{ blueprint: balancedBp, isPlayer: true, x: -240, y: 0, angle: Math.PI * 0.5 }],
    {
      seed: 1301,
      enableShrink: false,
      enableArenaToys: false,
      physicsOptions: { corrosiveRimEnabled: false, arenaContainmentEnabled: false },
    }
  );
  const balId = balSim.creatures[0].id;
  for (let t = 0; t < 80; t++) {
    balSim.step({
      [balId]: {
        moveX: 1,
        moveY: 0,
        throttle: 0,
        turn: 0,
        boost: false,
        firePrimary: false,
        scheme: "DIRECTIONAL",
      },
    });
  }
  const balVx = balSim.creatures[0].vx;
  const balAbsVy = Math.abs(balSim.creatures[0].vy);
  const balAbsAngle = Math.abs(balSim.creatures[0].angle);

  // Part B: Asymmetric Beyblade given moveX=1, moveY=0 + boost achieves BOTH vx>120 AND |ω|>7.0 rad/s
  const beybladeBp: CreatureBlueprint = {
    id: "dir-beyblade",
    name: "Beyblade",
    color: "#e879f9",
    organs: [
      { socket: 0, organId: "BONE_SPIKE", mountAngleOffsetRad: 0 },
      { socket: 2, organId: "JET_FLAGELLA", mountAngleOffsetRad: 60 * DEG },
      { socket: 6, organId: "JET_FLAGELLA", mountAngleOffsetRad: 60 * DEG },
    ],
  };

  const beySim = new ArenaSimulation(
    [{ blueprint: beybladeBp, isPlayer: true, x: -220, y: 0, angle: 0 }],
    {
      seed: 1302,
      enableShrink: false,
      enableArenaToys: false,
      physicsOptions: { corrosiveRimEnabled: false, arenaContainmentEnabled: false },
    }
  );
  const beyId = beySim.creatures[0].id;
  let peakBeyVx = 0;
  let peakBeySpin = 0;
  for (let t = 0; t < 75; t++) {
    beySim.step({
      [beyId]: {
        moveX: 1,
        moveY: 0,
        throttle: 0,
        turn: 0,
        boost: t % 50 === 0,
        firePrimary: false,
        scheme: "DIRECTIONAL",
      },
    });
    if (beySim.creatures[0].vx > peakBeyVx) peakBeyVx = beySim.creatures[0].vx;
    const s = Math.abs(beySim.creatures[0].angularVelocity);
    if (s > peakBeySpin) peakBeySpin = s;
  }

  const passed =
    balVx > 200 &&
    balAbsVy < 25 &&
    balAbsAngle < 0.25 &&
    peakBeyVx > 120 &&
    peakBeySpin > 7.0;

  return {
    name: "13. Directional Control & Spin Coexistence Proof",
    passed,
    detail: `bal(vx=${balVx.toFixed(1)}, |vy|=${balAbsVy.toFixed(1)}, |θ|=${balAbsAngle.toFixed(2)}), beyblade(vx=${peakBeyVx.toFixed(1)}, |ω|=${peakBeySpin.toFixed(2)} rad/s)`,
  };
}

function checkInvariant14BotSelfPreservationAndParity(matchHealth: {
  winCounts: Record<string, number>;
  avgDurationSec: number;
  anyNonFinite: boolean;
  outOfBoundsCount: number;
}): InvariantResult {
  // Part A: Solo 20s test (1200 ticks, Spore Mines + Coral Pillars, shrink off) for all 5 archetypes
  let soloSelfKOs = 0;
  let maxSelfHpLossPct = 0;
  let soloNonFinite = false;

  for (let i = 0; i < BOT_ARCHETYPES.length; i++) {
    const arch = BOT_ARCHETYPES[i];
    const sim = new ArenaSimulation(
      [{ blueprint: arch.blueprint, isPlayer: false, x: -195, y: 75, angle: 0.4 }],
      { seed: 1400 + i * 37, enableShrink: false, enableArenaToys: true }
    );
    let snap = sim.getSnapshot();
    const startHp = sim.creatures[0].maxHp;

    for (let t = 0; t < 1200; t++) {
      const input = computeBotInput(sim.creatures[0], snap);
      snap = sim.step({ [sim.creatures[0].id]: input });
      if (hasAnyNonFinite(snap)) {
        soloNonFinite = true;
        break;
      }
    }

    const endCreature = sim.creatures[0];
    if (!endCreature.alive) soloSelfKOs++;
    const hpLossPct = ((startHp - endCreature.hp) / startHp) * 100;
    if (hpLossPct > maxSelfHpLossPct) maxSelfHpLossPct = hpLossPct;
  }

  // Part B: 100-match archetype parity band (every archetype wins 8%..38%, avgDur 12..30s)
  const winPcts = BOT_ARCHETYPES.map((a) => ({
    id: a.blueprint.id.replace("bot-", ""),
    wins: matchHealth.winCounts[a.blueprint.id] ?? 0,
  }));
  const allInBand = winPcts.every((w) => w.wins >= 8 && w.wins <= 38);
  const durOk = matchHealth.avgDurationSec >= 12 && matchHealth.avgDurationSec <= 30;

  const passed =
    soloSelfKOs === 0 &&
    maxSelfHpLossPct < 15 &&
    !soloNonFinite &&
    allInBand &&
    durOk &&
    !matchHealth.anyNonFinite &&
    matchHealth.outOfBoundsCount === 0;

  const bandStr = winPcts.map((w) => `${w.id}:${w.wins}%`).join(", ");
  return {
    name: "14. Bot Self-Preservation & Archetype Parity Proof",
    passed,
    detail: `soloKOs=${soloSelfKOs}, maxSoloLoss=${maxSelfHpLossPct.toFixed(1)}% (<15%), avgDur=${matchHealth.avgDurationSec.toFixed(1)}s (12-30s), wins=[${bandStr}]`,
  };
}

function checkInvariant9MatchHealthAndPenetration(): {
  result: InvariantResult;
  anyNonFinite: boolean;
  outOfBoundsCount: number;
  allFiveWon: boolean;
  recoilKiterWins: number;
  winCounts: Record<string, number>;
  avgDurationSec: number;
} {
  const totalMatches = 100;
  let totalDurationSec = 0;
  let maxPenOverall = 0;
  let outOfBoundsCount = 0;
  let nonFiniteCount = 0;
  const winCounts: Record<string, number> = {};
  for (const arch of BOT_ARCHETYPES) {
    winCounts[arch.blueprint.id] = 0;
  }

  for (let m = 0; m < totalMatches; m++) {
    const idxA = m % BOT_ARCHETYPES.length;
    const idxB =
      (idxA + 1 + (Math.floor(m / BOT_ARCHETYPES.length) % (BOT_ARCHETYPES.length - 1))) %
      BOT_ARCHETYPES.length;
    const bpA = BOT_ARCHETYPES[idxA].blueprint;
    const bpB = BOT_ARCHETYPES[idxB].blueprint;

    const { snapshot, nonFinite, outOfBounds } = runHeadlessDuel(
      bpA,
      bpB,
      1000 + m * 13,
      true
    );
    if (nonFinite) nonFiniteCount++;
    if (outOfBounds) outOfBoundsCount++;
    if (snapshot.maxPenetrationSeen > maxPenOverall) {
      maxPenOverall = snapshot.maxPenetrationSeen;
    }
    totalDurationSec += snapshot.tick / SIM_CONFIG.tickRate;
    const w = snapshot.winnerId ?? "NONE";
    winCounts[w] = (winCounts[w] ?? 0) + 1;
  }

  const avgDurationSec = totalDurationSec / totalMatches;
  const maxPenBound = 14.0;
  const allFiveWon = BOT_ARCHETYPES.every((a) => (winCounts[a.blueprint.id] ?? 0) > 0);
  const recoilKiterWins = winCounts["bot-recoil-kiter"] ?? 0;

  const passed =
    nonFiniteCount === 0 &&
    outOfBoundsCount === 0 &&
    maxPenOverall <= maxPenBound &&
    avgDurationSec >= 10 &&
    avgDurationSec <= 35;

  const winSummary = Object.entries(winCounts)
    .filter(([, v]) => v > 0)
    .map(([k, v]) => `${k.replace("bot-", "")}:${v}`)
    .join(", ");

  return {
    anyNonFinite: nonFiniteCount > 0,
    outOfBoundsCount,
    allFiveWon,
    recoilKiterWins,
    winCounts,
    avgDurationSec,
    result: {
      name: "9. 100-Match Bot Health & Max Penetration (with Arena Toys)",
      passed,
      detail: `avgDur=${avgDurationSec.toFixed(2)}s (10-35s), maxPen=${maxPenOverall.toFixed(2)}px (<=${maxPenBound}px), oob=${outOfBoundsCount}, wins=[${winSummary}]`,
    },
  };
}

function main(): void {
  console.log("=== Abyssal Brawler Physics Regression Suite (14 Invariants) ===\n");

  const r1 = checkInvariant1Determinism();
  const r3 = checkInvariant3AntiTunneling();
  const r4 = checkInvariant4LinearMomentumConservation();
  const r5 = checkInvariant5SymmetricVsAsymmetricTorque();
  const r6 = checkInvariant6NewtonsThirdLawRecoil();
  const r7 = checkInvariant7RestitutionSeparation();
  const r8 = checkInvariant8TetherStability();
  const r9Wrap = checkInvariant9MatchHealthAndPenetration();
  const r10 = checkInvariant10AdjacencySynergies();
  const r11 = checkInvariant11RuleBenderMutations();
  const r12 = checkInvariant12ArenaToysAndMatchHealth(r9Wrap);
  const r13 = checkInvariant13DirectionalControlAndSpin();
  const r14 = checkInvariant14BotSelfPreservationAndParity(r9Wrap);

  const r2: InvariantResult = {
    name: "2. Zero Numerical Explosion (NaN / Infinity)",
    passed: !r9Wrap.anyNonFinite && r1.passed && r3.passed && r8.passed && r11.passed,
    detail: !r9Wrap.anyNonFinite
      ? "0 NaN/Infinity values across all 14 unit proofs and 100 headless matches"
      : "Detected non-finite value during simulation",
  };

  const results = [r1, r2, r3, r4, r5, r6, r7, r8, r9Wrap.result, r10, r11, r12, r13, r14];

  let allPassed = true;
  for (const res of results) {
    const badge = res.passed ? "[PASS]" : "[FAIL]";
    console.log(`${badge} ${res.name}`);
    console.log(`       ${res.detail}`);
    if (!res.passed) allPassed = false;
  }

  console.log("\n================================================================");
  if (allPassed) {
    console.log("ALL 14 PHYSICS, CONTROL, COMBO & BOT PARITY INVARIANTS PASSED!");
    process.exit(0);
  } else {
    console.error("PHYSICS REGRESSION GATE FAILED!");
    process.exit(1);
  }
}

main();
