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
  color: "#38bdf8",
  organs: [
    { socket: 0, organId: "BONE_SPIKE", mountAngleOffsetRad: 0 },
    { socket: 3, organId: "JET_FLAGELLA", mountAngleOffsetRad: -30 * DEG },
    { socket: 5, organId: "JET_FLAGELLA", mountAngleOffsetRad: 30 * DEG },
  ],
};

export const BOT_ARCHETYPES: readonly BotArchetypeMeta[] = [
  {
    title: "Spin-Saw Beyblade",
    tagline: "Offset tangential jets whip 3 serrated bone spikes into a lethal vortex.",
    difficulty: 1,
    style: "SPINNER",
    blueprint: {
      id: "bot-spin-saw",
      name: "Spin-Saw Beyblade",
      color: "#22d3ee",
      organs: [
        { socket: 0, organId: "BONE_SPIKE", mountAngleOffsetRad: 0 },
        { socket: 2, organId: "BONE_SPIKE", mountAngleOffsetRad: 0 },
        { socket: 6, organId: "BONE_SPIKE", mountAngleOffsetRad: 0 },
        // Offset tangential jets: both angled +60° for fierce spin torque + forward surge
        { socket: 3, organId: "JET_FLAGELLA", mountAngleOffsetRad: 60 * DEG },
        { socket: 4, organId: "JET_FLAGELLA", mountAngleOffsetRad: 60 * DEG },
      ],
    },
  },
  {
    title: "Armored Juggernaut",
    tagline: "Twin calcified chitin shields guard a churning grinder maw and twin rear jets.",
    difficulty: 2,
    style: "JUGGERNAUT",
    blueprint: {
      id: "bot-juggernaut",
      name: "Armored Juggernaut",
      color: "#94a3b8",
      organs: [
        { socket: 0, organId: "GRINDER_MAW", mountAngleOffsetRad: 0 },
        { socket: 1, organId: "CHITIN_PLATE", mountAngleOffsetRad: 0 },
        { socket: 7, organId: "CHITIN_PLATE", mountAngleOffsetRad: 0 },
        { socket: 3, organId: "JET_FLAGELLA", mountAngleOffsetRad: -30 * DEG },
        { socket: 5, organId: "JET_FLAGELLA", mountAngleOffsetRad: 30 * DEG },
      ],
    },
  },
  {
    title: "Wrecking Ball",
    tagline: "Harpoons prey onto an elastic tether, then whips them off dual bumper sacs.",
    difficulty: 3,
    style: "WHIP",
    blueprint: {
      id: "bot-wrecking-ball",
      name: "Wrecking Ball",
      color: "#2dd4bf",
      organs: [
        { socket: 0, organId: "HARPOON_TENDRIL", mountAngleOffsetRad: 0 },
        { socket: 2, organId: "BUMPER_SAC", mountAngleOffsetRad: 0 },
        { socket: 6, organId: "BUMPER_SAC", mountAngleOffsetRad: 0 },
        { socket: 4, organId: "CHITIN_PLATE", mountAngleOffsetRad: 0 },
        { socket: 3, organId: "JET_FLAGELLA", mountAngleOffsetRad: -30 * DEG },
      ],
    },
  },
  {
    title: "Recoil Kiter",
    tagline: "Twin rear acid spitters rocket it forward while volatile blisters punish pursuers.",
    difficulty: 4,
    style: "KITER",
    blueprint: {
      id: "bot-recoil-kiter",
      name: "Recoil Kiter",
      color: "#a3e635",
      organs: [
        { socket: 3, organId: "RECOIL_SPITTER", mountAngleOffsetRad: 30 * DEG },
        { socket: 5, organId: "RECOIL_SPITTER", mountAngleOffsetRad: -30 * DEG },
        { socket: 2, organId: "VOLATILE_BLISTER", mountAngleOffsetRad: 0 },
        { socket: 6, organId: "VOLATILE_BLISTER", mountAngleOffsetRad: 0 },
        { socket: 0, organId: "BONE_SPIKE", mountAngleOffsetRad: 0 },
      ],
    },
  },
  {
    title: "Pinball Bomber",
    tagline: "Triple elastic bumpers and dual plasma blisters built for sudden ring-out blasts.",
    difficulty: 5,
    style: "BOMBER",
    blueprint: {
      id: "bot-pinball-bomber",
      name: "Pinball Bomber",
      color: "#f59e0b",
      organs: [
        { socket: 0, organId: "BUMPER_SAC", mountAngleOffsetRad: 0 },
        { socket: 2, organId: "BUMPER_SAC", mountAngleOffsetRad: 0 },
        { socket: 6, organId: "BUMPER_SAC", mountAngleOffsetRad: 0 },
        { socket: 1, organId: "VOLATILE_BLISTER", mountAngleOffsetRad: 0 },
        { socket: 7, organId: "VOLATILE_BLISTER", mountAngleOffsetRad: 0 },
        { socket: 4, organId: "JET_FLAGELLA", mountAngleOffsetRad: 0 },
      ],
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
 * Pure deterministic Bot AI — emits the exact same `ControlInput` struct as a human keyboard.
 */
export function computeBotInput(
  self: CreatureEntity,
  snapshot: Pick<SimSnapshot, "tick" | "safeRadius" | "creatures" | "tethers">
): ControlInput {
  if (!self.alive) {
    return { throttle: 0, turn: 0, boost: false, firePrimary: false };
  }

  // Find nearest living opponent
  let target: CreatureEntity | null = null;
  let targetDist = Infinity;
  for (let i = 0; i < snapshot.creatures.length; i++) {
    const other = snapshot.creatures[i];
    if (!other.alive || other.id === self.id) continue;
    const d = Math.hypot(other.x - self.x, other.y - self.y);
    if (d < targetDist) {
      targetDist = d;
      target = other;
    }
  }

  if (!target) {
    return { throttle: 0, turn: 0, boost: false, firePrimary: false };
  }

  const distFromCenter = Math.hypot(self.x, self.y);
  const dangerMargin = Math.max(70, snapshot.safeRadius * 0.16);
  const style = getStyleForBlueprint(self.blueprintId);

  // Emergency rim avoidance: steer back into safe zone if close to or outside corrosive rim
  if (distFromCenter > snapshot.safeRadius - dangerMargin) {
    const angleToCenter = Math.atan2(-self.y, -self.x);
    const diff = wrapAngle(angleToCenter - self.angle);
    const turn = Math.abs(diff) < 0.14 ? 0 : diff > 0 ? 1 : -1;
    const facingCenter = Math.abs(diff) < 1.05;
    return {
      throttle: facingCenter ? 1 : 0.35,
      turn,
      boost: facingCenter && distFromCenter > snapshot.safeRadius - 35,
      firePrimary: style === "KITER" && facingCenter,
    };
  }

  // Lead target slightly for crisp pursuit
  const leadTime = Math.min(0.35, targetDist / 650);
  const aimX = target.x + target.vx * leadTime;
  const aimY = target.y + target.vy * leadTime;
  const angleToTarget = Math.atan2(aimY - self.y, aimX - self.x);
  const angleDiff = wrapAngle(angleToTarget - self.angle);

  let throttle = 1;
  let turn = 0;
  let boost = false;
  let firePrimary = false;

  const isTetheredToTarget = snapshot.tethers.some(
    (t) =>
      (t.sourceCreatureId === self.id && t.targetCreatureId === target!.id) ||
      (t.targetCreatureId === self.id && t.sourceCreatureId === target!.id)
  );

  switch (style) {
    case "SPINNER": {
      // Spin-Saw Beyblade charges straight in while letting tangential jets whip up huge spin
      turn = Math.abs(angleDiff) < 0.25 ? 0.5 : angleDiff > 0 ? 1 : -1;
      throttle = 1;
      boost = targetDist < 230 || (snapshot.tick + self.id * 17) % 90 < 8;
      break;
    }
    case "JUGGERNAUT": {
      // Align front chitin & grinder directly at prey and ram relentlessly
      turn = Math.abs(angleDiff) < 0.12 ? 0 : angleDiff > 0 ? 1 : -1;
      throttle = Math.abs(angleDiff) < 1.25 ? 1 : 0.3;
      boost = Math.abs(angleDiff) < 0.4 && targetDist < 280;
      break;
    }
    case "WHIP": {
      if (isTetheredToTarget) {
        // Once latched, spin hard & boost sideways/inward to whip enemy toward the rim!
        const angleToCenter = Math.atan2(-self.y, -self.x);
        const centerDiff = wrapAngle(angleToCenter - self.angle);
        turn = centerDiff >= 0 ? 1 : -1;
        throttle = 1;
        boost = targetDist < 170;
      } else {
        turn = Math.abs(angleDiff) < 0.12 ? 0 : angleDiff > 0 ? 1 : -1;
        throttle = Math.abs(angleDiff) < 1.1 ? 1 : 0.4;
        firePrimary = Math.abs(angleDiff) < 0.35 && targetDist < 340;
        boost = targetDist < 135;
      }
      break;
    }
    case "KITER": {
      // Recoil Kiter prefers showing its rear spitters toward the target so shots hit enemy & rocket self forward
      const rearAngleToTarget = wrapAngle(angleToTarget - (self.angle + Math.PI));
      if (targetDist > 210) {
        // Turn rear toward target to pepper with acid & zoom tangentially
        const desiredAngle = wrapAngle(angleToTarget + Math.PI + 0.35);
        const diff = wrapAngle(desiredAngle - self.angle);
        turn = Math.abs(diff) < 0.16 ? 0 : diff > 0 ? 1 : -1;
        throttle = 0.7;
        firePrimary = Math.abs(rearAngleToTarget) < 0.75;
      } else {
        // Close quarters: turn hard & detonate blister / fire spitters
        turn = rearAngleToTarget >= 0 ? 1 : -1;
        throttle = 1;
        firePrimary = targetDist < 145 || Math.abs(rearAngleToTarget) < 0.85;
      }
      break;
    }
    case "BOMBER": {
      // Pinball Bomber rushes straight into close range to trigger bumper blast & blisters
      turn = Math.abs(angleDiff) < 0.15 ? 0 : angleDiff > 0 ? 1 : -1;
      throttle = 1;
      boost = targetDist < 155;
      firePrimary = targetDist < 140;
      break;
    }
  }

  // Generic firing check if any active organ is aimed cleanly at enemy
  for (let i = 0; i < self.organs.length; i++) {
    const org = self.organs[i];
    if (org.disabledTicks > 0 || org.cooldownTicks > 0) continue;
    if (org.mount.organId === "RECOIL_SPITTER" || org.mount.organId === "HARPOON_TENDRIL") {
      const aimDiff = Math.abs(wrapAngle(angleToTarget - org.worldAngle));
      if (aimDiff < 0.28 && targetDist < 340) {
        firePrimary = true;
      }
    }
  }

  return { throttle, turn, boost, firePrimary };
}
