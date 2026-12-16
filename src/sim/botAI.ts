import { SIM_CONFIG } from "../config.ts";
import type {
  ControlInput,
  CreatureBlueprint,
  CreatureEntity,
  SimSnapshot,
} from "./types.ts";

const DEG = Math.PI / 180;

export interface BotArchetypeMeta {
  blueprint: CreatureBlueprint;
  title: string;
  tagline: string;
  difficulty: number; // 1..5
  style: "SPINNER" | "JUGGERNAUT" | "WHIP" | "KITER" | "BOMBER";
}

export const PLAYER_STARTER_BLUEPRINT: CreatureBlueprint = {
  id: "player-starter",
  name: "Abyssal Drifter",
  color: "#22d3ee", // High-contrast electric cyan reserved exclusively for Player
  organs: [
    { socket: 0, organId: "BONE_SPIKE", mountAngleOffsetRad: 0 },
    { socket: 1, organId: "JET_FLAGELLA", mountAngleOffsetRad: 60 * DEG },
    { socket: 5, organId: "JET_FLAGELLA", mountAngleOffsetRad: 30 * DEG },
  ],
  mutations: [],
};

/**
 * 5 Distinct Bot Archetypes — each sports a distinct non-cyan palette,
 * 1 fitting Core Mutation, and at least 1 active Adjacency Synergy!
 */
export const BOT_ARCHETYPES: readonly BotArchetypeMeta[] = [
  {
    title: "Spin-Saw Beyblade",
    tagline:
      "Superheated Lance + Centrifuge Overclock whip 3 serrated bone spikes into a plasma vortex.",
    difficulty: 1,
    style: "SPINNER",
    blueprint: {
      id: "bot-spin-saw",
      name: "Spin-Saw Beyblade",
      color: "#e879f9", // Contrasting magenta-violet (never collides with player cyan!)
      organs: [
        { socket: 0, organId: "BONE_SPIKE", mountAngleOffsetRad: 0 },
        { socket: 2, organId: "BONE_SPIKE", mountAngleOffsetRad: 0 },
        { socket: 6, organId: "BONE_SPIKE", mountAngleOffsetRad: 0 },
        // Socket 7 Grinder adjacent to Socket 0 Spike -> SERRATED_RIPPER!
        { socket: 7, organId: "GRINDER_MAW", mountAngleOffsetRad: 0 },
        // Socket 3 Jet (+60°) adjacent to Socket 2 Spike -> SUPERHEATED_LANCE + fierce spin!
        { socket: 3, organId: "JET_FLAGELLA", mountAngleOffsetRad: 60 * DEG },
        // Socket 4 Rear Jet drives aggressive forward surge into prey!
        { socket: 4, organId: "JET_FLAGELLA", mountAngleOffsetRad: 0 },
      ],
      mutations: ["CENTRIFUGE_OVERCLOCK"],
    },
  },
  {
    title: "Armored Juggernaut",
    tagline:
      "Reactive Carapace + Kinetic Vampirism turn heavy chitin rams into self-healing blast waves.",
    difficulty: 2,
    style: "JUGGERNAUT",
    blueprint: {
      id: "bot-juggernaut",
      name: "Armored Juggernaut",
      color: "#94a3b8",
      organs: [
        { socket: 0, organId: "GRINDER_MAW", mountAngleOffsetRad: 0 },
        { socket: 1, organId: "CHITIN_PLATE", mountAngleOffsetRad: 0 },
        // Socket 2 Blister adjacent to Socket 1 Chitin -> REACTIVE_CARAPACE!
        { socket: 2, organId: "VOLATILE_BLISTER", mountAngleOffsetRad: 0 },
        { socket: 7, organId: "CHITIN_PLATE", mountAngleOffsetRad: 0 },
        { socket: 3, organId: "JET_FLAGELLA", mountAngleOffsetRad: -30 * DEG },
        { socket: 5, organId: "JET_FLAGELLA", mountAngleOffsetRad: 30 * DEG },
      ],
      mutations: ["KINETIC_VAMPIRISM"],
    },
  },
  {
    title: "Wrecking Ball",
    tagline:
      "Slingshot Whip + Gravity Stomach slurp mines and prey straight into overcharged bumper blasts.",
    difficulty: 3,
    style: "WHIP",
    blueprint: {
      id: "bot-wrecking-ball",
      name: "Wrecking Ball",
      color: "#34d399",
      organs: [
        { socket: 0, organId: "HARPOON_TENDRIL", mountAngleOffsetRad: 0 },
        // Socket 1 Bumper adjacent to Socket 0 Harpoon -> SLINGSHOT_WHIP!
        { socket: 1, organId: "BUMPER_SAC", mountAngleOffsetRad: 0 },
        { socket: 7, organId: "BUMPER_SAC", mountAngleOffsetRad: 0 },
        // Socket 2 Jet adjacent to Socket 1 Bumper -> PINBALL_THRUSTER!
        { socket: 2, organId: "JET_FLAGELLA", mountAngleOffsetRad: 60 * DEG },
        { socket: 4, organId: "CHITIN_PLATE", mountAngleOffsetRad: 0 },
      ],
      mutations: ["GRAVITY_STOMACH"],
    },
  },
  {
    title: "Recoil Kiter",
    tagline:
      "Twin Bomb Lobbers + Double-Tap Reflex launch double explosive volleys while rocketing away.",
    difficulty: 4,
    style: "KITER",
    blueprint: {
      id: "bot-recoil-kiter",
      name: "Recoil Kiter",
      color: "#a3e635",
      organs: [
        // Socket 3 & 5 Spitters adjacent to Socket 2 & 6 Blisters (BOMB_LOBBER) & Socket 4 Chitin (SIEGE_MORTAR)!
        { socket: 3, organId: "RECOIL_SPITTER", mountAngleOffsetRad: 30 * DEG },
        { socket: 4, organId: "CHITIN_PLATE", mountAngleOffsetRad: 0 },
        { socket: 5, organId: "RECOIL_SPITTER", mountAngleOffsetRad: -30 * DEG },
        { socket: 2, organId: "VOLATILE_BLISTER", mountAngleOffsetRad: 0 },
        { socket: 6, organId: "VOLATILE_BLISTER", mountAngleOffsetRad: 0 },
        { socket: 0, organId: "BONE_SPIKE", mountAngleOffsetRad: 0 },
      ],
      mutations: ["DOUBLE_TAP_REFLEX"],
    },
  },
  {
    title: "Pinball Bomber",
    tagline:
      "Pinball Thruster + Chain Reaction unleash cascading bumper and plasma shockwaves on contact.",
    difficulty: 5,
    style: "BOMBER",
    blueprint: {
      id: "bot-pinball-bomber",
      name: "Pinball Bomber",
      color: "#f59e0b",
      organs: [
        { socket: 0, organId: "BUMPER_SAC", mountAngleOffsetRad: 0 },
        { socket: 1, organId: "VOLATILE_BLISTER", mountAngleOffsetRad: 0 },
        { socket: 7, organId: "VOLATILE_BLISTER", mountAngleOffsetRad: 0 },
        { socket: 3, organId: "BUMPER_SAC", mountAngleOffsetRad: 0 },
        // Socket 4 Jet adjacent to Socket 3 Bumper -> PINBALL_THRUSTER!
        { socket: 4, organId: "JET_FLAGELLA", mountAngleOffsetRad: 0 },
        { socket: 5, organId: "BUMPER_SAC", mountAngleOffsetRad: 0 },
      ],
      mutations: ["CHAIN_REACTION"],
    },
  },
];

function wrapAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function getStyleForBlueprint(blueprintId: string): BotArchetypeMeta["style"] {
  for (let i = 0; i < BOT_ARCHETYPES.length; i++) {
    if (BOT_ARCHETYPES[i].blueprint.id === blueprintId) {
      return BOT_ARCHETYPES[i].style;
    }
  }
  return "JUGGERNAUT";
}

/**
 * Checks whether pressing Space (Boost) would whip the creature outward into the corrosive rim.
 */
function hasHazardousRimBoost(
  self: CreatureEntity,
  outwardX: number,
  outwardY: number
): boolean {
  for (let i = 0; i < self.organs.length; i++) {
    const org = self.organs[i];
    if (org.disabledTicks > 0 || org.mount.organId !== "JET_FLAGELLA") continue;
    const tx = -Math.cos(org.worldAngle);
    const ty = -Math.sin(org.worldAngle);
    const rx = org.worldX - self.x;
    const ry = org.worldY - self.y;
    const rLen = Math.hypot(rx, ry) || 1;
    const lever = Math.abs((rx * ty - ry * tx) / rLen);
    const outwardDot = tx * outwardX + ty * outwardY;
    if (lever >= 0.4 || outwardDot > 0.15) {
      return true;
    }
  }
  return false;
}

/**
 * Computes net recoil direction of all currently ready Recoil Spitters & Volatile Blisters.
 */
function computeNetReadyRecoilDir(self: CreatureEntity): { x: number; y: number; mag: number } {
  let rx = 0;
  let ry = 0;
  for (let i = 0; i < self.organs.length; i++) {
    const org = self.organs[i];
    if (org.disabledTicks > 0 || org.cooldownTicks > 0) continue;
    if (org.mount.organId === "RECOIL_SPITTER") {
      rx += -Math.cos(org.worldAngle) * 1.4;
      ry += -Math.sin(org.worldAngle) * 1.4;
    } else if (org.mount.organId === "VOLATILE_BLISTER") {
      const hasBombLobber = self.activeSynergies.some(
        (s) =>
          s.id === "BOMB_LOBBER" &&
          (s.socketA === org.mount.socket || s.socketB === org.mount.socket)
      );
      if (hasBombLobber) continue;
      const dx = self.x - org.worldX;
      const dy = self.y - org.worldY;
      const d = Math.hypot(dx, dy) || 1;
      rx += (dx / d) * 1.0;
      ry += (dy / d) * 1.0;
    }
  }
  const mag = Math.hypot(rx, ry);
  return mag > 1e-4 ? { x: rx / mag, y: ry / mag, mag } : { x: 0, y: 0, mag: 0 };
}

/**
 * Pure deterministic Bot AI — emits 8-way DIRECTIONAL `ControlInput` with:
 * 1. Velocity-predicted corrosive rim avoidance (0.45s lookahead + hazardous jet boost suppression)
 * 2. Recoil-safe firing checks near the rim
 * 3. Active Spore Mine awareness & avoidance (even when solo)
 */
export function computeBotInput(
  self: CreatureEntity,
  snapshot: Pick<SimSnapshot, "tick" | "safeRadius" | "creatures" | "tethers" | "arenaToys">
): ControlInput {
  if (!self.alive) {
    return {
      moveX: 0,
      moveY: 0,
      throttle: 0,
      turn: 0,
      boost: false,
      firePrimary: false,
      scheme: "DIRECTIONAL",
    };
  }

  let target: CreatureEntity | null = null;
  let targetDist = Infinity;
  for (let i = 0; i < snapshot.creatures.length; i++) {
    const other = snapshot.creatures[i];
    if (!other.alive || other.id === self.id || other.isClone) continue;
    const d = Math.hypot(other.x - self.x, other.y - self.y);
    if (d < targetDist) {
      targetDist = d;
      target = other;
    }
  }

  const distFromCenter = Math.hypot(self.x, self.y);
  const outX = distFromCenter > 1e-4 ? self.x / distFromCenter : 1;
  const outY = distFromCenter > 1e-4 ? self.y / distFromCenter : 0;

  // 1. Velocity-Predicted Rim Avoidance (0.45s ahead)
  const predX = self.x + self.vx * SIM_CONFIG.botPredictHorizonSec;
  const predY = self.y + self.vy * SIM_CONFIG.botPredictHorizonSec;
  const predDist = Math.hypot(predX, predY);
  const dangerMargin = Math.max(88, snapshot.safeRadius * 0.2);
  const nearRimDanger =
    predDist > snapshot.safeRadius - dangerMargin ||
    distFromCenter > snapshot.safeRadius - dangerMargin;

  // 2. Spore Mine Avoidance Vector (active both in combat and solo!)
  let mineAvoidX = 0;
  let mineAvoidY = 0;
  let immediateMineThreat = false;
  const avoidRadius = SIM_CONFIG.botMineAvoidRadius;
  const toys = snapshot.arenaToys ?? [];

  for (let i = 0; i < toys.length; i++) {
    const toy = toys[i];
    if (toy.kind !== "SPORE_MINE" || toy.disabledTicks > 0) continue;

    // Evaluate both current and short-lookahead separation
    const dx = self.x - toy.x;
    const dy = self.y - toy.y;
    const dist = Math.hypot(dx, dy);

    const pDx = self.x + self.vx * 0.28 - (toy.x + toy.vx * 0.28);
    const pDy = self.y + self.vy * 0.28 - (toy.y + toy.vy * 0.28);
    const predMineDist = Math.hypot(pDx, pDy);

    const effDist = Math.min(dist, predMineDist);
    if (effDist < avoidRadius) {
      // Check if an enemy is directly behind the mine (tactical mine-shot exception)
      let enemyBehindMine = false;
      if (target && targetDist < 260 && dist > 64) {
        const toMineX = -dx / (dist || 1);
        const toMineY = -dy / (dist || 1);
        const mineToTargetX = target.x - toy.x;
        const mineToTargetY = target.y - toy.y;
        const mtd = Math.hypot(mineToTargetX, mineToTargetY) || 1;
        const align = (toMineX * mineToTargetX + toMineY * mineToTargetY) / mtd;
        if (align > 0.78 && mtd < 155) {
          enemyBehindMine = true;
        }
      }

      if (!enemyBehindMine) {
        const weight = Math.pow(1 - effDist / avoidRadius, 1.35) * 2.2;
        const ux = dist > 1e-4 ? dx / dist : 1;
        const uy = dist > 1e-4 ? dy / dist : 0;
        mineAvoidX += ux * weight;
        mineAvoidY += uy * weight;
        if (effDist < 84) {
          immediateMineThreat = true;
        }
      }
    }
  }

  // Solo / no-target safe patrol & self-preservation
  if (!target) {
    let mx = mineAvoidX;
    let my = mineAvoidY;
    if (nearRimDanger || distFromCenter > snapshot.safeRadius * 0.55) {
      mx += -outX * 1.4;
      my += -outY * 1.4;
    }
    const len = Math.hypot(mx, my);
    return {
      moveX: len > 0.05 ? mx / len : 0,
      moveY: len > 0.05 ? my / len : 0,
      throttle: 0,
      turn: 0,
      boost: false,
      firePrimary: false,
      scheme: "DIRECTIONAL",
    };
  }

  // Emergency predicted rim escape
  if (nearRimDanger) {
    let mx = -outX * 1.65 + mineAvoidX * 0.9;
    let my = -outY * 1.65 + mineAvoidY * 0.9;
    const len = Math.hypot(mx, my) || 1;
    mx /= len;
    my /= len;

    // Suppress boost if off-center/outward jets would whip us deeper into the acid!
    const safeToBoostInward =
      !immediateMineThreat &&
      distFromCenter > snapshot.safeRadius - 42 &&
      !hasHazardousRimBoost(self, outX, outY);

    // If ready Recoil Spitters push strongly INWARD toward safety, use Newton's 3rd Law rocket escape!
    const rimRecoil = computeNetReadyRecoilDir(self);
    const inwardRecoilRocket =
      rimRecoil.mag > 0.1 && rimRecoil.x * outX + rimRecoil.y * outY < -0.45;

    return {
      moveX: mx,
      moveY: my,
      throttle: 0,
      turn: 0,
      boost: safeToBoostInward,
      firePrimary: inwardRecoilRocket,
      scheme: "DIRECTIONAL",
    };
  }

  const style = getStyleForBlueprint(self.blueprintId);
  const leadTime = Math.min(0.32, targetDist / 680);
  const aimX = target.x + target.vx * leadTime;
  const aimY = target.y + target.vy * leadTime;
  const toTargetX = aimX - self.x;
  const toTargetY = aimY - self.y;
  const toTargetLen = Math.hypot(toTargetX, toTargetY) || 1;
  const dirToTargetX = toTargetX / toTargetLen;
  const dirToTargetY = toTargetY / toTargetLen;
  const angleToTarget = Math.atan2(toTargetY, toTargetX);
  const angleDiff = wrapAngle(angleToTarget - self.angle);

  let moveX = dirToTargetX;
  let moveY = dirToTargetY;
  let turn = 0;
  let boost = false;
  let firePrimary = false;

  const isTetheredToTarget = snapshot.tethers.some(
    (t) =>
      (t.sourceCreatureId === self.id && t.targetCreatureId === target!.id) ||
      (t.targetCreatureId === self.id && t.sourceCreatureId === target!.id)
  );

  const safeInnerZone = predDist < snapshot.safeRadius * 0.7;

  switch (style) {
    case "SPINNER": {
      // Translate cleanly toward target in Directional mode while letting tangential Jet + gentle spin shred!
      moveX = dirToTargetX;
      moveY = dirToTargetY;
      turn = Math.abs(self.angularVelocity) < 6.5 ? 0.65 : 0;
      boost =
        safeInnerZone &&
        !immediateMineThreat &&
        targetDist < 240 &&
        (snapshot.tick + self.id * 17) % 70 < 10;
      break;
    }
    case "JUGGERNAUT": {
      moveX = dirToTargetX;
      moveY = dirToTargetY;
      turn = 0;
      boost =
        safeInnerZone &&
        !immediateMineThreat &&
        Math.abs(angleDiff) < 0.9 &&
        targetDist < 370;
      firePrimary = safeInnerZone && targetDist < 140;
      break;
    }
    case "WHIP": {
      if (isTetheredToTarget) {
        // Pull tethered enemy toward center/around while spinning to sling them out!
        moveX = -outX * 0.75 + -dirToTargetY * 0.65;
        moveY = -outY * 0.75 + dirToTargetX * 0.65;
        turn = 1;
        boost = safeInnerZone && !immediateMineThreat && targetDist < 195;
      } else {
        moveX = dirToTargetX;
        moveY = dirToTargetY;
        turn = 0;
        firePrimary = Math.abs(angleDiff) < 0.36 && targetDist < 360;
        boost = safeInnerZone && !immediateMineThreat && targetDist < 175;
      }
      break;
    }
    case "KITER": {
      // Hold inner-arena control & strafe so rear Bomb Lobbers fire toward enemy while recoil pushes inward!
      const orbitSign = self.id % 2 === 0 ? 1 : -1;
      const tangX = -dirToTargetY * orbitSign;
      const tangY = dirToTargetX * orbitSign;
      const centerPull = distFromCenter > snapshot.safeRadius * 0.42 ? 0.9 : 0.35;
      if (targetDist < 195) {
        moveX = -dirToTargetX * 0.45 + tangX * 0.65 - outX * centerPull;
        moveY = -dirToTargetY * 0.45 + tangY * 0.65 - outY * centerPull;
      } else {
        moveX = dirToTargetX * 0.35 + tangX * 0.7 - outX * centerPull;
        moveY = dirToTargetY * 0.35 + tangY * 0.7 - outY * centerPull;
      }
      const rearAngleToTarget = wrapAngle(angleToTarget - (self.angle + Math.PI));
      const desiredAngle = wrapAngle(angleToTarget + Math.PI);
      const diff = wrapAngle(desiredAngle - self.angle);
      // Smooth PD manual turn that stays >= 0.02 so directional auto-facing never flips Kiter away from rear-aim!
      const rawTurn = diff * 2.2 - self.angularVelocity * 0.22;
      const clampedTurn = Math.max(-1, Math.min(1, rawTurn));
      turn = Math.abs(clampedTurn) < 0.02 ? (diff >= 0 ? 0.02 : -0.02) : clampedTurn;
      firePrimary = Math.abs(rearAngleToTarget) < 0.85 && targetDist < 480;
      break;
    }
    case "BOMBER": {
      moveX = dirToTargetX;
      moveY = dirToTargetY;
      turn = 0;
      boost = safeInnerZone && !immediateMineThreat && targetDist < 165;
      firePrimary = targetDist < 150;
      break;
    }
  }

  // Opportunistic aimed weapon fire for Harpoons & Spitters
  for (let i = 0; i < self.organs.length; i++) {
    const org = self.organs[i];
    if (org.disabledTicks > 0 || org.cooldownTicks > 0) continue;
    if (org.mount.organId === "RECOIL_SPITTER" || org.mount.organId === "HARPOON_TENDRIL") {
      const aimDiff = Math.abs(wrapAngle(angleToTarget - org.worldAngle));
      if (aimDiff < 0.34 && targetDist < 390) {
        firePrimary = true;
      }
    }
  }

  // Blend in Spore Mine avoidance cleanly
  if (Math.hypot(mineAvoidX, mineAvoidY) > 0.05) {
    moveX += mineAvoidX;
    moveY += mineAvoidY;
    if (immediateMineThreat) {
      boost = false;
    }
  }

  // 3. Recoil-Safe Firing Guard (stops Recoil Kiter / Blisters from shooting themselves out of bounds!)
  if (firePrimary) {
    const recoil = computeNetReadyRecoilDir(self);
    if (recoil.mag > 0.1) {
      const nearRecoilRim =
        distFromCenter > snapshot.safeRadius * SIM_CONFIG.botRecoilRimFrac ||
        predDist > snapshot.safeRadius * (SIM_CONFIG.botRecoilRimFrac + 0.06);
      const outwardRecoilDot = recoil.x * outX + recoil.y * outY;
      if (nearRecoilRim && outwardRecoilDot > SIM_CONFIG.botRecoilOutwardDot) {
        firePrimary = false;
      }
    }
  }

  // Additional hazardous boost suppression whenever approaching the rim
  if (boost && predDist > snapshot.safeRadius * 0.72 && hasHazardousRimBoost(self, outX, outY)) {
    boost = false;
  }

  const finalLen = Math.hypot(moveX, moveY);
  if (finalLen > 1e-4) {
    moveX /= finalLen;
    moveY /= finalLen;
  } else {
    moveX = 0;
    moveY = 0;
  }

  return {
    moveX,
    moveY,
    throttle: 0,
    turn,
    boost,
    firePrimary,
    scheme: "DIRECTIONAL",
  };
}

