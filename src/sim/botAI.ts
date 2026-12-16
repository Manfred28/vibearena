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
        // Socket 3 & 5 Spitters adjacent to Socket 2 & 6 Blisters -> dual BOMB_LOBBER!
        { socket: 3, organId: "RECOIL_SPITTER", mountAngleOffsetRad: 30 * DEG },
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
 * Pure deterministic Bot AI — emits the exact same `ControlInput` struct as a human keyboard.
 */
export function computeBotInput(
  self: CreatureEntity,
  snapshot: Pick<SimSnapshot, "tick" | "safeRadius" | "creatures" | "tethers">
): ControlInput {
  if (!self.alive) {
    return { throttle: 0, turn: 0, boost: false, firePrimary: false };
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

  if (!target) {
    return { throttle: 0, turn: 0, boost: false, firePrimary: false };
  }

  const distFromCenter = Math.hypot(self.x, self.y);
  const dangerMargin = Math.max(75, snapshot.safeRadius * 0.17);
  const style = getStyleForBlueprint(self.blueprintId);

  // Emergency rim avoidance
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

  const leadTime = Math.min(0.32, targetDist / 680);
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
      turn = Math.abs(angleDiff) < 0.25 ? 0.5 : angleDiff > 0 ? 1 : -1;
      throttle = 1;
      boost = targetDist < 250 || (snapshot.tick + self.id * 17) % 85 < 8;
      break;
    }
    case "JUGGERNAUT": {
      turn = Math.abs(angleDiff) < 0.12 ? 0 : angleDiff > 0 ? 1 : -1;
      throttle = Math.abs(angleDiff) < 1.25 ? 1 : 0.3;
      boost = Math.abs(angleDiff) < 0.45 && targetDist < 290;
      break;
    }
    case "WHIP": {
      if (isTetheredToTarget) {
        const angleToCenter = Math.atan2(-self.y, -self.x);
        const centerDiff = wrapAngle(angleToCenter - self.angle);
        turn = centerDiff >= 0 ? 1 : -1;
        throttle = 1;
        boost = targetDist < 190;
      } else {
        turn = Math.abs(angleDiff) < 0.12 ? 0 : angleDiff > 0 ? 1 : -1;
        throttle = Math.abs(angleDiff) < 1.1 ? 1 : 0.4;
        firePrimary = Math.abs(angleDiff) < 0.35 && targetDist < 360;
        boost = targetDist < 175;
      }
      break;
    }
    case "KITER": {
      // Turn rear Bomb Lobbers toward enemy so double explosive globs shred target & rocket self safely
      const rearAngleToTarget = wrapAngle(angleToTarget - (self.angle + Math.PI));
      const desiredAngle = wrapAngle(angleToTarget + Math.PI + (targetDist < 160 ? 0.2 : 0.15));
      const diff = wrapAngle(desiredAngle - self.angle);
      turn = Math.abs(diff) < 0.12 ? 0 : diff > 0 ? 1 : -1;
      throttle = targetDist < 160 ? 1 : 0.65;
      firePrimary = Math.abs(rearAngleToTarget) < 0.85 || targetDist < 155;
      break;
    }
    case "BOMBER": {
      turn = Math.abs(angleDiff) < 0.15 ? 0 : angleDiff > 0 ? 1 : -1;
      throttle = 1;
      boost = targetDist < 165;
      firePrimary = targetDist < 155;
      break;
    }
  }

  for (let i = 0; i < self.organs.length; i++) {
    const org = self.organs[i];
    if (org.disabledTicks > 0 || org.cooldownTicks > 0) continue;
    if (org.mount.organId === "RECOIL_SPITTER" || org.mount.organId === "HARPOON_TENDRIL") {
      const aimDiff = Math.abs(wrapAngle(angleToTarget - org.worldAngle));
      if (aimDiff < 0.34 && targetDist < 380) {
        firePrimary = true;
      }
    }
  }

  return { throttle, turn, boost, firePrimary };
}
