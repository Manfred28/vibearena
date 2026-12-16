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
  for (const p of snapshot.projectiles) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.vx) || !Number.isFinite(p.vy)) {
      return true;
    }
  }
  return false;
}

function hashSnapshot(snapshot: SimSnapshot): string {
  // Deterministic canonical JSON digest of all physics state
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
    projectiles: snapshot.projectiles.map((p) => ({
      id: p.id,
      x: p.x,
      y: p.y,
      vx: p.vx,
      vy: p.vy,
    })),
    tethers: snapshot.tethers.map((t) => ({
      id: t.id,
      s: t.sourceCreatureId,
      t: t.targetCreatureId,
      r: t.ticksRemaining,
    })),
  });
}

function runHeadlessDuel(
  bpA: CreatureBlueprint,
  bpB: CreatureBlueprint,
  seed: number
): { snapshot: SimSnapshot; nonFinite: boolean; outOfBounds: boolean } {
  const sim = new ArenaSimulation(
    [
      { blueprint: bpA, isPlayer: false },
      { blueprint: bpB, isPlayer: false },
    ],
    { seed }
  );

  let nonFinite = false;
  let outOfBounds = false;
  let snap = sim.getSnapshot();
  const maxBound = SIM_CONFIG.arenaRadius + 260;

  while (snap.winnerId === null && sim.tick < SIM_CONFIG.maxMatchTicks) {
    const inputs: Record<number, ControlInput> = {};
    for (const c of sim.creatures) {
      inputs[c.id] = computeBotInput(c, snap);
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
  }

  return { snapshot: snap, nonFinite, outOfBounds };
}

function checkInvariant1Determinism(): InvariantResult {
  const bpA = BOT_ARCHETYPES[0].blueprint;
  const bpB = BOT_ARCHETYPES[2].blueprint;
  const run1 = runHeadlessDuel(bpA, bpB, 42);
  const run2 = runHeadlessDuel(bpA, bpB, 42);
  const h1 = hashSnapshot(run1.snapshot);
  const h2 = hashSnapshot(run2.snapshot);
  const passed = h1 === h2 && !run1.nonFinite && !run2.nonFinite;
  return {
    name: "1. Determinism (seed 42)",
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
    color: "#38bdf8",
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
    { seed: 101, enableShrink: false, physicsOptions: { corrosiveRimEnabled: false } }
  );

  let registeredContact = false;
  let maxTargetVx = 0;
  let nonFinite = false;

  for (let t = 0; t < 45; t++) {
    const snap = sim.step({
      [sim.creatures[0].id]: { throttle: 1, turn: 0, boost: t === 0, firePrimary: false },
      [sim.creatures[1].id]: EMPTY_INPUT,
    });
    if (hasAnyNonFinite(snap)) nonFinite = true;
    if (sim.getLastContacts().length > 0) registeredContact = true;
    if (sim.creatures[1].vx > maxTargetVx) maxTargetVx = sim.creatures[1].vx;
  }

  const rammerPassedThrough = sim.creatures[0].x > sim.creatures[1].x + 25;
  const passed = registeredContact && maxTargetVx > 120 && !rammerPassedThrough && !nonFinite;
  return {
    name: "3. Anti-Tunneling Proof",
    passed,
    detail: `contact=${registeredContact}, targetVx=${maxTargetVx.toFixed(1)} px/s, rammerX=${sim.creatures[0].x.toFixed(1)}, targetX=${sim.creatures[1].x.toFixed(1)}`,
  };
}

function checkInvariant4LinearMomentumConservation(): InvariantResult {
  const passiveA: CreatureBlueprint = {
    id: "passive-a",
    name: "Passive A",
    color: "#38bdf8",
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
      physicsOptions: {
        dragEnabled: false,
        corrosiveRimEnabled: false,
        arenaContainmentEnabled: false,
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
    color: "#38bdf8",
    organs: [
      { socket: 3, organId: "JET_FLAGELLA", mountAngleOffsetRad: 30 * DEG },
      { socket: 5, organId: "JET_FLAGELLA", mountAngleOffsetRad: -30 * DEG },
    ],
  };
  const asymBp: CreatureBlueprint = {
    id: "asym-jet",
    name: "Asymmetric",
    color: "#22d3ee",
    organs: [
      // Socket 2 is Right (+90 deg); +60 deg rotates nozzle to +150 deg so thrust pushes tangentially
      { socket: 2, organId: "JET_FLAGELLA", mountAngleOffsetRad: 60 * DEG },
    ],
  };

  const symSim = new ArenaSimulation(
    [{ blueprint: symBp, isPlayer: true, x: 0, y: 0, angle: 0 }],
    { seed: 301, enableShrink: false, testDriveMode: true }
  );
  const asymSim = new ArenaSimulation(
    [{ blueprint: asymBp, isPlayer: true, x: 0, y: 0, angle: 0 }],
    { seed: 302, enableShrink: false, testDriveMode: true }
  );

  for (let t = 0; t < 75; t++) {
    symSim.step({
      [symSim.creatures[0].id]: { throttle: 1, turn: 0, boost: false, firePrimary: false },
    });
    asymSim.step({
      [asymSim.creatures[0].id]: { throttle: 1, turn: 0, boost: false, firePrimary: false },
    });
  }

  const symSpin = Math.abs(symSim.creatures[0].angularVelocity);
  const asymSpin = Math.abs(asymSim.creatures[0].angularVelocity);
  const passed = symSpin < 0.05 && asymSpin > 2.5;
  return {
    name: "5. Symmetric vs. Asymmetric Torque Proof",
    passed,
    detail: `sym |ω|=${symSpin.toFixed(4)} rad/s (<0.05), asym |ω|=${asymSpin.toFixed(2)} rad/s (>2.5)`,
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
    { seed: 401, enableShrink: false, testDriveMode: true }
  );

  const c = sim.creatures[0];
  sim.step({
    [c.id]: { throttle: 0, turn: 0, boost: false, firePrimary: true },
  });

  const forwardVx = c.vx;
  const firedProjectile = sim.projectiles.length === 1 && sim.projectiles[0].vx < -300;
  const passed = forwardVx > 80 && firedProjectile;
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
    color: "#38bdf8",
    organs: [{ socket: 4, organId: "JET_FLAGELLA", mountAngleOffsetRad: 0 }],
  };

  // Place them facing AWAY from each other while tethered and boosting in opposite directions!
  const sim = new ArenaSimulation(
    [
      { blueprint: bpA, isPlayer: true, x: -70, y: 0, angle: Math.PI },
      { blueprint: bpB, isPlayer: false, x: 70, y: 0, angle: 0 },
    ],
    { seed: 601, enableShrink: false, testDriveMode: true }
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
      [sim.creatures[0].id]: { throttle: 1, turn: 0.4, boost: t % 55 === 0, firePrimary: false },
      [sim.creatures[1].id]: { throttle: 1, turn: -0.4, boost: t % 55 === 0, firePrimary: false },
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
    maxDistSeen < 720;

  return {
    name: "8. Tether Stability Under Opposite Boosts",
    passed,
    detail: `finite=${!nonFinite}, maxSpeed=${maxSpeedSeen.toFixed(1)}/${SIM_CONFIG.maxSpeed}, maxSep=${maxDistSeen.toFixed(1)}px`,
  };
}

function checkInvariant9MatchHealthAndPenetration(): {
  result: InvariantResult;
  anyNonFinite: boolean;
} {
  const totalMatches = 100;
  let totalDurationSec = 0;
  let maxPenOverall = 0;
  let outOfBoundsCount = 0;
  let nonFiniteCount = 0;
  const winCounts: Record<string, number> = {};

  for (let m = 0; m < totalMatches; m++) {
    const idxA = m % BOT_ARCHETYPES.length;
    const idxB = (idxA + 1 + Math.floor(m / BOT_ARCHETYPES.length) % (BOT_ARCHETYPES.length - 1)) % BOT_ARCHETYPES.length;
    const bpA = BOT_ARCHETYPES[idxA].blueprint;
    const bpB = BOT_ARCHETYPES[idxB].blueprint;

    const { snapshot, nonFinite, outOfBounds } = runHeadlessDuel(bpA, bpB, 1000 + m * 13);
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
  const maxPenBound = 14.0; // Strictly bounded well below organ diameter (22px)
  const passed =
    nonFiniteCount === 0 &&
    outOfBoundsCount === 0 &&
    maxPenOverall <= maxPenBound &&
    avgDurationSec >= 10 &&
    avgDurationSec <= 35;

  const winSummary = Object.entries(winCounts)
    .map(([k, v]) => `${k.replace("bot-", "")}:${v}`)
    .join(", ");

  return {
    anyNonFinite: nonFiniteCount > 0,
    result: {
      name: "9. 100-Match Bot Health & Max Penetration",
      passed,
      detail: `avgDur=${avgDurationSec.toFixed(2)}s (10-35s), maxPen=${maxPenOverall.toFixed(2)}px (<=${maxPenBound}px), oob=${outOfBoundsCount}, wins=[${winSummary}]`,
    },
  };
}

function main(): void {
  console.log("=== Abyssal Brawler Physics Regression Suite (9 Invariants) ===\n");

  const r1 = checkInvariant1Determinism();
  const r3 = checkInvariant3AntiTunneling();
  const r4 = checkInvariant4LinearMomentumConservation();
  const r5 = checkInvariant5SymmetricVsAsymmetricTorque();
  const r6 = checkInvariant6NewtonsThirdLawRecoil();
  const r7 = checkInvariant7RestitutionSeparation();
  const r8 = checkInvariant8TetherStability();
  const r9Wrap = checkInvariant9MatchHealthAndPenetration();

  const r2: InvariantResult = {
    name: "2. Zero Numerical Explosion (NaN / Infinity)",
    passed: !r9Wrap.anyNonFinite && r1.passed && r3.passed && r8.passed,
    detail: !r9Wrap.anyNonFinite
      ? "0 NaN/Infinity values across all unit proofs and 100 headless matches"
      : "Detected non-finite value during simulation",
  };

  const results = [r1, r2, r3, r4, r5, r6, r7, r8, r9Wrap.result];

  let allPassed = true;
  for (const res of results) {
    const badge = res.passed ? "[PASS]" : "[FAIL]";
    console.log(`${badge} ${res.name}`);
    console.log(`       ${res.detail}`);
    if (!res.passed) allPassed = false;
  }

  console.log("\n===============================================================");
  if (allPassed) {
    console.log("ALL 9 PHYSICS & MATCH HEALTH INVARIANTS PASSED!");
    process.exit(0);
  } else {
    console.error("PHYSICS REGRESSION GATE FAILED!");
    process.exit(1);
  }
}

main();
