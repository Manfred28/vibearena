import { SIM_CONFIG } from "../config.ts";
import { buildAttachedNode } from "./organs.ts";
import { wrapAngleRad } from "./physics.ts";
import type {
  ControlInput,
  CreatureBlueprint,
  CreatureEntity,
  OrganNode,
  SimSnapshot,
} from "./types.ts";

const DEG = Math.PI / 180;

export interface BotArchetypeMeta {
  blueprint: CreatureBlueprint;
  title: string;
  tagline: string;
  difficulty: number; // 1..5
  style: "SCORPION" | "MANTA" | "ANGLER" | "SQUID" | "TRAWLER";
}

function buildStarterOrgans(): OrganNode[] {
  const n1 = buildAttachedNode({
    nodeId: "n1",
    parent: "CORE",
    organId: "BONE_SPIKE",
    attachAngleRad: 0,
  });
  const n2 = buildAttachedNode({
    nodeId: "n2",
    parent: n1,
    organId: "BONE_SPIKE",
    attachAngleRad: 0,
  });
  const n3 = buildAttachedNode({
    nodeId: "n3",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: 145 * DEG,
  });
  const n4 = buildAttachedNode({
    nodeId: "n4",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: -145 * DEG,
  });
  const n5 = buildAttachedNode({
    nodeId: "n5",
    parent: "CORE",
    organId: "BUMPER_SAC",
    attachAngleRad: 68 * DEG,
  });
  return [n1, n2, n3, n4, n5]; // 11 / 14 Biomass
}

export const PLAYER_STARTER_BLUEPRINT: CreatureBlueprint = {
  id: "player-starter",
  name: "Abyssal Hunter",
  color: "#22d3ee", // High-contrast electric cyan reserved exclusively for Player
  organs: buildStarterOrgans(),
  mutations: [],
};

function buildScorpionWhipOrgans(): OrganNode[] {
  // Iconic depth-3 spiked scorpion whip + armored Grinder pincers + twin pursuit Jets
  const n1 = buildAttachedNode({
    nodeId: "n1",
    parent: "CORE",
    organId: "GRINDER_MAW",
    attachAngleRad: 0,
  });
  const n2 = buildAttachedNode({
    nodeId: "n2",
    parent: "CORE",
    organId: "BONE_SPIKE",
    attachAngleRad: 44 * DEG, // SERRATED_RIPPER with n1!
  });
  const n3 = buildAttachedNode({
    nodeId: "n3",
    parent: "CORE",
    organId: "CHITIN_PLATE",
    attachAngleRad: -48 * DEG, // Armored left pincer guard
  });
  const n4 = buildAttachedNode({
    nodeId: "n4",
    parent: n3,
    organId: "VOLATILE_BLISTER",
    attachAngleRad: -82 * DEG, // REACTIVE_CARAPACE!
  });
  const n5 = buildAttachedNode({
    nodeId: "n5",
    parent: "CORE",
    organId: "BUMPER_SAC",
    attachAngleRad: 96 * DEG, // Depth 1 whip base
  });
  const n6 = buildAttachedNode({
    nodeId: "n6",
    parent: n5,
    organId: "BONE_SPIKE",
    attachAngleRad: 86 * DEG, // Depth 2 whip arm
  });
  const n7 = buildAttachedNode({
    nodeId: "n7",
    parent: n6,
    organId: "BONE_SPIKE",
    attachAngleRad: 72 * DEG, // Depth 3 scorpion whip stinger!
  });
  const n8 = buildAttachedNode({
    nodeId: "n8",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: 148 * DEG, // PINBALL_THRUSTER with n5!
  });
  const n9 = buildAttachedNode({
    nodeId: "n9",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: -148 * DEG,
  });
  return [n1, n2, n3, n4, n5, n6, n7, n8, n9]; // 22 Biomass
}

function buildMantaJuggernautOrgans(): OrganNode[] {
  // Wide twin Chitin wings shielding central Grinder Maw + single Reactive Blister & twin wingtip Spikes
  const n1 = buildAttachedNode({
    nodeId: "n1",
    parent: "CORE",
    organId: "GRINDER_MAW",
    attachAngleRad: 0,
  });
  const n2 = buildAttachedNode({
    nodeId: "n2",
    parent: "CORE",
    organId: "CHITIN_PLATE",
    attachAngleRad: 56 * DEG,
  });
  const n3 = buildAttachedNode({
    nodeId: "n3",
    parent: "CORE",
    organId: "CHITIN_PLATE",
    attachAngleRad: -56 * DEG,
  });
  const n4 = buildAttachedNode({
    nodeId: "n4",
    parent: n2,
    organId: "VOLATILE_BLISTER",
    attachAngleRad: 92 * DEG, // REACTIVE_CARAPACE!
  });
  const n5 = buildAttachedNode({
    nodeId: "n5",
    parent: n2,
    organId: "BONE_SPIKE",
    attachAngleRad: 26 * DEG, // Wingtip blade
  });
  const n6 = buildAttachedNode({
    nodeId: "n6",
    parent: n3,
    organId: "BONE_SPIKE",
    attachAngleRad: -26 * DEG, // Wingtip blade
  });
  const n7 = buildAttachedNode({
    nodeId: "n7",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: 150 * DEG,
  });
  const n8 = buildAttachedNode({
    nodeId: "n8",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: -150 * DEG,
  });
  return [n1, n2, n3, n4, n5, n6, n7, n8]; // 20 Biomass
}

function buildAbyssalAnglerOrgans(): OrganNode[] {
  // Forward Harpoon lure + Bumper pincer (SLINGSHOT_WHIP) + Grinder jaw (MEAT_HOOK!) + rear propulsion
  const n1 = buildAttachedNode({
    nodeId: "n1",
    parent: "CORE",
    organId: "HARPOON_TENDRIL",
    attachAngleRad: 0,
  });
  const n2 = buildAttachedNode({
    nodeId: "n2",
    parent: "CORE",
    organId: "BUMPER_SAC",
    attachAngleRad: 48 * DEG, // Adjacent to n1 -> SLINGSHOT_WHIP!
  });
  const n3 = buildAttachedNode({
    nodeId: "n3",
    parent: "CORE",
    organId: "GRINDER_MAW",
    attachAngleRad: -48 * DEG, // Adjacent to n1 -> MEAT_HOOK!
  });
  const n4 = buildAttachedNode({
    nodeId: "n4",
    parent: n2,
    organId: "BONE_SPIKE",
    attachAngleRad: 18 * DEG, // Right pincer claw
  });
  const n5 = buildAttachedNode({
    nodeId: "n5",
    parent: n3,
    organId: "BONE_SPIKE",
    attachAngleRad: -18 * DEG, // Left pincer claw (SERRATED_RIPPER!)
  });
  const n6 = buildAttachedNode({
    nodeId: "n6",
    parent: "CORE",
    organId: "CHITIN_PLATE",
    attachAngleRad: 102 * DEG, // Armored starboard flank
  });
  const n7 = buildAttachedNode({
    nodeId: "n7",
    parent: "CORE",
    organId: "CHITIN_PLATE",
    attachAngleRad: -102 * DEG, // Armored port flank
  });
  const n8 = buildAttachedNode({
    nodeId: "n8",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: 152 * DEG,
  });
  const n9 = buildAttachedNode({
    nodeId: "n9",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: -152 * DEG,
  });
  return [n1, n2, n3, n4, n5, n6, n7, n8, n9]; // 24 Biomass
}

function buildRocketSquidOrgans(): OrganNode[] {
  // Streamlined Chitin mantle + beak, twin rear Recoil Spitters (1 Bomb Lobber cluster) + side Jets
  const n1 = buildAttachedNode({
    nodeId: "n1",
    parent: "CORE",
    organId: "CHITIN_PLATE",
    attachAngleRad: 0,
  });
  const n2 = buildAttachedNode({
    nodeId: "n2",
    parent: n1,
    organId: "BONE_SPIKE",
    attachAngleRad: 0, // Streamlined beak
  });
  const n3 = buildAttachedNode({
    nodeId: "n3",
    parent: "CORE",
    organId: "RECOIL_SPITTER",
    attachAngleRad: 142 * DEG,
    mountAngleRad: 180 * DEG, // Fires rearward to rocket forward!
  });
  const n4 = buildAttachedNode({
    nodeId: "n4",
    parent: "CORE",
    organId: "RECOIL_SPITTER",
    attachAngleRad: -142 * DEG,
    mountAngleRad: 180 * DEG,
  });
  const n5 = buildAttachedNode({
    nodeId: "n5",
    parent: n3,
    organId: "VOLATILE_BLISTER",
    attachAngleRad: 162 * DEG, // BOMB_LOBBER!
  });
  const n6 = buildAttachedNode({
    nodeId: "n6",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: 92 * DEG,
  });
  const n7 = buildAttachedNode({
    nodeId: "n7",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: -92 * DEG,
  });
  return [n1, n2, n3, n4, n5, n6, n7]; // 17 Biomass
}

function buildSeaMineTrawlerOrgans(): OrganNode[] {
  // Heavy Grinder prow + twin Bumper/Blister trawling arms + Chitin armor + twin Jets
  const n1 = buildAttachedNode({
    nodeId: "n1",
    parent: "CORE",
    organId: "GRINDER_MAW",
    attachAngleRad: 0,
  });
  const n2 = buildAttachedNode({
    nodeId: "n2",
    parent: n1,
    organId: "BONE_SPIKE",
    attachAngleRad: 0, // SERRATED_RIPPER prow!
  });
  const n3 = buildAttachedNode({
    nodeId: "n3",
    parent: "CORE",
    organId: "BUMPER_SAC",
    attachAngleRad: 64 * DEG,
  });
  const n4 = buildAttachedNode({
    nodeId: "n4",
    parent: "CORE",
    organId: "CHITIN_PLATE",
    attachAngleRad: -64 * DEG, // Armored port prow
  });
  const n5 = buildAttachedNode({
    nodeId: "n5",
    parent: n3,
    organId: "VOLATILE_BLISTER",
    attachAngleRad: 48 * DEG,
  });
  const n6 = buildAttachedNode({
    nodeId: "n6",
    parent: n4,
    organId: "VOLATILE_BLISTER",
    attachAngleRad: -48 * DEG, // REACTIVE_CARAPACE!
  });
  const n7 = buildAttachedNode({
    nodeId: "n7",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: 128 * DEG, // PINBALL_THRUSTER with n3!
  });
  const n8 = buildAttachedNode({
    nodeId: "n8",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: -128 * DEG,
  });
  return [n1, n2, n3, n4, n5, n6, n7, n8]; // 20 Biomass
}

/**
 * 5 Upgraded Multi-Depth Branching Bot Archetypes.
 * Each respects Biomass Budget, carries active proximity/graph synergies + 1 Core Mutation.
 */
export const BOT_ARCHETYPES: readonly BotArchetypeMeta[] = [
  {
    title: "Scorpion Whip",
    tagline:
      "Depth-3 spiked scorpion tail + angled Spin Jets and Centrifuge Overclock shear limbs in wide arcs.",
    difficulty: 1,
    style: "SCORPION",
    blueprint: {
      id: "bot-scorpion-whip",
      name: "Scorpion Whip",
      color: "#e879f9",
      organs: buildScorpionWhipOrgans(),
      mutations: ["CENTRIFUGE_OVERCLOCK"],
    },
  },
  {
    title: "Manta Juggernaut",
    tagline:
      "Twin Chitin wings shielding a central Grinder Maw with Reactive Carapace and Kinetic Vampirism.",
    difficulty: 2,
    style: "MANTA",
    blueprint: {
      id: "bot-manta-juggernaut",
      name: "Manta Juggernaut",
      color: "#94a3b8",
      organs: buildMantaJuggernautOrgans(),
      mutations: ["KINETIC_VAMPIRISM"],
    },
  },
  {
    title: "Abyssal Angler",
    tagline:
      "Forward Harpoon lure + twin Bumper pincers and Gravity Stomach reel prey straight into shockwaves.",
    difficulty: 3,
    style: "ANGLER",
    blueprint: {
      id: "bot-abyssal-angler",
      name: "Abyssal Angler",
      color: "#34d399",
      organs: buildAbyssalAnglerOrgans(),
      mutations: ["GRAVITY_STOMACH"],
    },
  },
  {
    title: "Rocket Squid",
    tagline:
      "Streamlined Chitin mantle and rear Bomb Lobber tentacles backed by Mitosis Bud decoy swarms.",
    difficulty: 4,
    style: "SQUID",
    blueprint: {
      id: "bot-rocket-squid",
      name: "Rocket Squid",
      color: "#a3e635",
      organs: buildRocketSquidOrgans(),
      mutations: ["MITOSIS_BUD"],
    },
  },
  {
    title: "Sea-Mine Trawler",
    tagline:
      "Broad Bumper & Blister trawling arms with Pinball Thruster and Chain Reaction shockwaves.",
    difficulty: 5,
    style: "TRAWLER",
    blueprint: {
      id: "bot-mine-trawler",
      name: "Sea-Mine Trawler",
      color: "#f59e0b",
      organs: buildSeaMineTrawlerOrgans(),
      mutations: ["CHAIN_REACTION"],
    },
  },
];

function getStyleForBlueprint(blueprintId: string): BotArchetypeMeta["style"] {
  for (let i = 0; i < BOT_ARCHETYPES.length; i++) {
    if (BOT_ARCHETYPES[i].blueprint.id === blueprintId) {
      return BOT_ARCHETYPES[i].style;
    }
  }
  return "MANTA";
}

/**
 * Pure deterministic Open-Water Bot AI using MOUSE_AIM world coordinates:
 * - Pursues Biomass Blooms (especially Golden Apex Bloom) & nearby Edible Scrap when injured/missing limbs
 * - Smoothly steers around Reef Rocks and avoids Spore Mines
 * - Whips tails, reels prey, or rear-rockets using realistic aimWorldX/aimWorldY
 */
export function computeBotInput(
  self: CreatureEntity,
  snapshot: Pick<
    SimSnapshot,
    | "tick"
    | "arenaRadius"
    | "currentStartRadius"
    | "creatures"
    | "tethers"
    | "arenaToys"
    | "biomassBlooms"
    | "edibleScrap"
  >
): ControlInput {
  if (!self.alive) {
    return {
      moveX: 0,
      moveY: 0,
      throttle: 0,
      turn: 0,
      boost: false,
      firePrimary: false,
      scheme: "MOUSE_AIM",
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

  // Obstacle avoidance (Reef Rocks & Spore Mines)
  let avoidX = 0;
  let avoidY = 0;
  let immediateMineThreat = false;
  const toys = snapshot.arenaToys ?? [];

  for (let i = 0; i < toys.length; i++) {
    const toy = toys[i];
    if (toy.disabledTicks > 0) continue;

    if (toy.kind === "REEF_ROCK") {
      const dx = self.x - toy.x;
      const dy = self.y - toy.y;
      const dist = Math.hypot(dx, dy);
      const avoidR = toy.radius + self.boundingRadius + 46;
      if (dist < avoidR && dist > 1e-4) {
        const w = Math.pow(1 - dist / avoidR, 1.2) * 1.9;
        // Add tangential slide so bots smoothly skirt around rocks instead of stalling
        const nx = dx / dist;
        const ny = dy / dist;
        const tangSign = self.id % 2 === 0 ? 1 : -1;
        avoidX += (nx * 0.8 + -ny * tangSign * 0.6) * w;
        avoidY += (ny * 0.8 + nx * tangSign * 0.6) * w;
      }
    } else if (toy.kind === "SPORE_MINE") {
      const dx = self.x - toy.x;
      const dy = self.y - toy.y;
      const dist = Math.hypot(dx, dy);
      const pDx = self.x + self.vx * 0.28 - (toy.x + toy.vx * 0.28);
      const pDy = self.y + self.vy * 0.28 - (toy.y + toy.vy * 0.28);
      const effDist = Math.min(dist, Math.hypot(pDx, pDy));
      if (effDist < SIM_CONFIG.botMineAvoidRadius) {
        const w = Math.pow(1 - effDist / SIM_CONFIG.botMineAvoidRadius, 1.3) * 2.1;
        const ux = dist > 1e-4 ? dx / dist : 1;
        const uy = dist > 1e-4 ? dy / dist : 0;
        avoidX += ux * w;
        avoidY += uy * w;
        if (effDist < 84) immediateMineThreat = true;
      }
    }
  }

  // Soft outer current awareness: gently bias inward when approaching the Abyssal Current
  if (distFromCenter > snapshot.currentStartRadius - 110) {
    const push = Math.min(2.0, (distFromCenter - (snapshot.currentStartRadius - 110)) / 120);
    avoidX += -outX * push;
    avoidY += -outY * push;
  }

  // Check if injured or missing limbs -> high priority to forage Blooms / Edible Scrap!
  const missingLimb = self.organs.some((o) => o.severed);
  const injured = self.hp < self.maxHp * 0.78;

  let forageX: number | null = null;
  let forageY: number | null = null;
  let forageScore = 0;

  const blooms = snapshot.biomassBlooms ?? [];
  for (let i = 0; i < blooms.length; i++) {
    const b = blooms[i];
    const d = Math.hypot(b.x - self.x, b.y - self.y);
    // Apex Bloom is always contested; regular blooms strongly desired if within 620px or injured
    const maxRange = b.isApex ? 1100 : injured || missingLimb ? 780 : 480;
    if (d < maxRange) {
      const score = (b.isApex ? 1400 : injured || missingLimb ? 820 : 520) - d;
      if (score > forageScore) {
        forageScore = score;
        forageX = b.x;
        forageY = b.y;
      }
    }
  }

  if (injured || missingLimb) {
    const scraps = snapshot.edibleScrap ?? [];
    for (let i = 0; i < scraps.length; i++) {
      const s = scraps[i];
      if (s.pickupImmunityTicks > 0 && s.sourceCreatureId === self.id) continue;
      const d = Math.hypot(s.x - self.x, s.y - self.y);
      if (d < 360) {
        const score = (missingLimb ? 740 : 560) - d;
        if (score > forageScore) {
          forageScore = score;
          forageX = s.x;
          forageY = s.y;
        }
      }
    }
  }

  // Solo / no-target patrol
  if (!target) {
    let mx = avoidX;
    let my = avoidY;
    if (forageX !== null && forageY !== null) {
      const dx = forageX - self.x;
      const dy = forageY - self.y;
      const d = Math.hypot(dx, dy) || 1;
      mx += dx / d;
      my += dy / d;
    } else if (distFromCenter > 420) {
      mx += -outX;
      my += -outY;
    }
    const len = Math.hypot(mx, my);
    return {
      moveX: len > 0.05 ? mx / len : 0,
      moveY: len > 0.05 ? my / len : 0,
      throttle: 0,
      turn: 0,
      boost: false,
      firePrimary: false,
      aimWorldX: self.x + (len > 0.05 ? mx * 160 : 160),
      aimWorldY: self.y + (len > 0.05 ? my * 160 : 0),
      hasAimTarget: true,
      scheme: "MOUSE_AIM",
    };
  }

  const style = getStyleForBlueprint(self.blueprintId);
  const leadTime = Math.min(0.32, targetDist / 700);
  const predTargetX = target.x + target.vx * leadTime;
  const predTargetY = target.y + target.vy * leadTime;
  const toTargetX = predTargetX - self.x;
  const toTargetY = predTargetY - self.y;
  const toTargetLen = Math.hypot(toTargetX, toTargetY) || 1;
  const dirToTargetX = toTargetX / toTargetLen;
  const dirToTargetY = toTargetY / toTargetLen;
  const angleToTarget = Math.atan2(toTargetY, toTargetX);
  const angleDiff = wrapAngleRad(angleToTarget - self.angle);

  let moveX = dirToTargetX;
  let moveY = dirToTargetY;
  let aimWorldX = predTargetX;
  let aimWorldY = predTargetY;
  let turn = 0;
  let boost = false;
  let firePrimary = false;

  const isTetheredToTarget = snapshot.tethers.some(
    (t) =>
      (t.sourceCreatureId === self.id && t.targetCreatureId === target!.id) ||
      (t.targetCreatureId === self.id && t.sourceCreatureId === target!.id)
  );

  // If high-priority Bloom/Scrap is nearby and we aren't locked in point-blank melee, steer to grab it
  const pursuingForage =
    forageX !== null &&
    forageY !== null &&
    (targetDist > 185 || forageScore > 650);

  if (pursuingForage && forageX !== null && forageY !== null) {
    const fdx = forageX - self.x;
    const fdy = forageY - self.y;
    const fd = Math.hypot(fdx, fdy) || 1;
    moveX = fdx / fd;
    moveY = fdy / fd;
    boost = !immediateMineThreat && fd > 140 && (snapshot.tick + self.id * 11) % 65 < 6;
  } else {
    switch (style) {
      case "SCORPION": {
        moveX = dirToTargetX;
        moveY = dirToTargetY;
        // Rhythmic Hammerfight mouse-flick whipping to lash the depth-3 scorpion stinger into targets!
        if (targetDist < 210) {
          const flickPhase = Math.floor((snapshot.tick + self.id * 9) / 22) % 2 === 0 ? -1.45 : 0.75;
          const whipAng = angleToTarget + flickPhase;
          aimWorldX = self.x + Math.cos(whipAng) * 260;
          aimWorldY = self.y + Math.sin(whipAng) * 260;
        }
        boost = !immediateMineThreat && targetDist < 260;
        firePrimary = targetDist < 155;
        break;
      }
      case "MANTA": {
        moveX = dirToTargetX;
        moveY = dirToTargetY;
        boost =
          !immediateMineThreat &&
          Math.abs(angleDiff) < 0.85 &&
          targetDist < 420;
        firePrimary = targetDist < 155;
        break;
      }
      case "ANGLER": {
        moveX = dirToTargetX;
        moveY = dirToTargetY;
        if (isTetheredToTarget) {
          // Reel prey straight into the Meat Hook Grinder Maw + Slingshot Bumper!
          boost = !immediateMineThreat && targetDist < 245;
          firePrimary = false;
        } else {
          firePrimary = Math.abs(angleDiff) < 0.42 && targetDist < 480;
          boost = !immediateMineThreat && targetDist < 230;
        }
        break;
      }
      case "SQUID": {
        // Point rear Bomb Lobber tentacles toward enemy (aim away from target!) while kiting/orbiting
        const orbitSign = self.id % 2 === 0 ? 1 : -1;
        const tangX = -dirToTargetY * orbitSign;
        const tangY = dirToTargetX * orbitSign;
        if (targetDist < 240) {
          moveX = -dirToTargetX * 0.55 + tangX * 0.7;
          moveY = -dirToTargetY * 0.55 + tangY * 0.7;
        } else if (targetDist > 420) {
          moveX = dirToTargetX * 0.75 + tangX * 0.45;
          moveY = dirToTargetY * 0.75 + tangY * 0.45;
        } else {
          moveX = dirToTargetX * 0.2 + tangX * 0.85;
          moveY = dirToTargetY * 0.2 + tangY * 0.85;
        }
        // Aim nose opposite the target so rear Spitters line up cleanly!
        aimWorldX = self.x - dirToTargetX * 260;
        aimWorldY = self.y - dirToTargetY * 260;
        const rearAngleToTarget = wrapAngleRad(angleToTarget - (self.angle + Math.PI));
        firePrimary = Math.abs(rearAngleToTarget) < 0.72 && targetDist < 540;
        boost = !immediateMineThreat && targetDist < 170;
        break;
      }
      case "TRAWLER": {
        moveX = dirToTargetX;
        moveY = dirToTargetY;
        // Swing wide arms slightly on approach to sweep target with Blister/Bumper arms
        if (targetDist < 175) {
          const sweep = angleToTarget + Math.sin(snapshot.tick * 0.14) * 0.95;
          aimWorldX = self.x + Math.cos(sweep) * 220;
          aimWorldY = self.y + Math.sin(sweep) * 220;
        }
        boost = !immediateMineThreat && targetDist < 200;
        firePrimary = targetDist < 165;
        break;
      }
    }
  }

  // Opportunistic aimed weapon fire for Harpoons & Spitters
  for (let i = 0; i < self.organs.length; i++) {
    const org = self.organs[i];
    if (org.severed || org.disabledTicks > 0 || org.cooldownTicks > 0) continue;
    if (org.node.organId === "RECOIL_SPITTER" || org.node.organId === "HARPOON_TENDRIL") {
      const aimDiff = Math.abs(wrapAngleRad(angleToTarget - org.worldAngle));
      if (aimDiff < 0.34 && targetDist < 480) {
        firePrimary = true;
      }
    }
  }

  // Blend in Rock / Mine / Current avoidance
  if (Math.hypot(avoidX, avoidY) > 0.05) {
    moveX += avoidX;
    moveY += avoidY;
    if (immediateMineThreat) {
      boost = false;
    }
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
    aimWorldX,
    aimWorldY,
    hasAimTarget: true,
    scheme: "MOUSE_AIM",
  };
}
