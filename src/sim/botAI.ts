import { SIM_CONFIG } from "../config.ts";
import { buildAttachedNode } from "./organs.ts";
import { isSpinJetNode, wrapAngleRad } from "./physics.ts";
import type {
  ControlInput,
  CoreBodyPlanId,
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

/**
 * Builds a tailored Round-1 starter blueprint for the chosen Core Body-Plan
 * (fits cleanly within Dart: 12, Drifter: 14, or Leviathan: 17 starting Biomass).
 */
export function createStarterBlueprint(
  coreBodyPlan: CoreBodyPlanId = "DRIFTER"
): CreatureBlueprint {
  if (coreBodyPlan === "DART") {
    const n1 = buildAttachedNode({
      nodeId: "n1",
      parent: "CORE",
      organId: "CALCIFIED_SPINE",
      attachAngleRad: 0,
      coreBodyPlan: "DART",
    });
    const n2 = buildAttachedNode({
      nodeId: "n2",
      parent: n1,
      organId: "BONE_SPIKE",
      attachAngleRad: 0,
      coreBodyPlan: "DART",
    });
    const n3 = buildAttachedNode({
      nodeId: "n3",
      parent: "CORE",
      organId: "JET_FLAGELLA",
      attachAngleRad: 140 * DEG,
      coreBodyPlan: "DART",
    });
    const n4 = buildAttachedNode({
      nodeId: "n4",
      parent: "CORE",
      organId: "JET_FLAGELLA",
      attachAngleRad: -140 * DEG,
      coreBodyPlan: "DART",
    });
    const n5 = buildAttachedNode({
      nodeId: "n5",
      parent: "CORE",
      organId: "BONE_SPIKE",
      attachAngleRad: 72 * DEG,
      coreBodyPlan: "DART",
    });
    const n6 = buildAttachedNode({
      nodeId: "n6",
      parent: n5,
      organId: "BONE_SPIKE",
      attachAngleRad: 56 * DEG,
      coreBodyPlan: "DART",
    });
    return {
      id: "player-starter-dart",
      name: "Abyssal Dart",
      color: "#22d3ee",
      coreBodyPlan: "DART",
      organs: [n1, n2, n3, n4, n5, n6], // 11 / 12 Biomass
      mutations: [],
    };
  }

  if (coreBodyPlan === "LEVIATHAN") {
    const n1 = buildAttachedNode({
      nodeId: "n1",
      parent: "CORE",
      organId: "CHITIN_PLATE",
      attachAngleRad: 48 * DEG,
      coreBodyPlan: "LEVIATHAN",
    });
    const n2 = buildAttachedNode({
      nodeId: "n2",
      parent: "CORE",
      organId: "GRINDER_MAW",
      attachAngleRad: -18 * DEG,
      coreBodyPlan: "LEVIATHAN",
    });
    const n3 = buildAttachedNode({
      nodeId: "n3",
      parent: n2,
      organId: "BONE_SPIKE",
      attachAngleRad: -12 * DEG,
      coreBodyPlan: "LEVIATHAN",
    });
    const n4 = buildAttachedNode({
      nodeId: "n4",
      parent: "CORE",
      organId: "JET_FLAGELLA",
      attachAngleRad: 148 * DEG,
      coreBodyPlan: "LEVIATHAN",
    });
    const n5 = buildAttachedNode({
      nodeId: "n5",
      parent: "CORE",
      organId: "JET_FLAGELLA",
      attachAngleRad: -148 * DEG,
      coreBodyPlan: "LEVIATHAN",
    });
    return {
      id: "player-starter-leviathan",
      name: "Abyssal Leviathan",
      color: "#22d3ee",
      coreBodyPlan: "LEVIATHAN",
      organs: [n1, n2, n3, n4, n5], // 14 / 17 Biomass
      mutations: [],
    };
  }

  // Default DRIFTER starter (11 / 14 Biomass)
  const n1 = buildAttachedNode({
    nodeId: "n1",
    parent: "CORE",
    organId: "CALCIFIED_SPINE",
    attachAngleRad: 0,
    coreBodyPlan: "DRIFTER",
  });
  const n2 = buildAttachedNode({
    nodeId: "n2",
    parent: n1,
    organId: "BONE_SPIKE",
    attachAngleRad: 0,
    coreBodyPlan: "DRIFTER",
  });
  const n3 = buildAttachedNode({
    nodeId: "n3",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: 145 * DEG,
    coreBodyPlan: "DRIFTER",
  });
  const n4 = buildAttachedNode({
    nodeId: "n4",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: -145 * DEG,
    coreBodyPlan: "DRIFTER",
  });
  const n5 = buildAttachedNode({
    nodeId: "n5",
    parent: "CORE",
    organId: "BUMPER_SAC",
    attachAngleRad: 72 * DEG,
    coreBodyPlan: "DRIFTER",
  });
  const n6 = buildAttachedNode({
    nodeId: "n6",
    parent: "CORE",
    organId: "BONE_SPIKE",
    attachAngleRad: -58 * DEG,
    coreBodyPlan: "DRIFTER",
  });
  return {
    id: "player-starter",
    name: "Abyssal Hunter",
    color: "#22d3ee",
    coreBodyPlan: "DRIFTER",
    organs: [n1, n2, n3, n4, n5, n6], // 12 / 14 Biomass
    mutations: [],
  };
}

export const PLAYER_STARTER_BLUEPRINT: CreatureBlueprint = createStarterBlueprint("DRIFTER");

/**
 * Uniform starting set for Multiplayer Draft Gauntlet (both humans and bots):
 * 1 front Bone Spike (horn) + 2 symmetric rear Jet Flagella (6 Biomass total).
 */
export function createMultiplayerDraftStarterBlueprint(
  coreBodyPlan: CoreBodyPlanId = "DRIFTER"
): CreatureBlueprint {
  const horn = buildAttachedNode({
    nodeId: "n1",
    parent: "CORE",
    organId: "BONE_SPIKE",
    attachAngleRad: 0,
    coreBodyPlan,
  });
  const jetLeft = buildAttachedNode({
    nodeId: "n2",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: 145 * DEG,
    coreBodyPlan,
  });
  const jetRight = buildAttachedNode({
    nodeId: "n3",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: -145 * DEG,
    coreBodyPlan,
  });
  return {
    id: `mp-draft-starter-${coreBodyPlan.toLowerCase()}`,
    name: "Abyssal Hunter",
    color: "#22d3ee",
    coreBodyPlan,
    organs: [horn, jetLeft, jetRight],
    mutations: [],
  };
}

function buildScorpionWhipOrgans(): OrganNode[] {
  // True lean DART silhouette: sleek nose lance + depth-3 Spine->Spine->Spike scorpion whip + Pinball Jets
  const core: CoreBodyPlanId = "DART";
  const n1 = buildAttachedNode({
    nodeId: "n1",
    parent: "CORE",
    organId: "BONE_SPIKE",
    attachAngleRad: 0,
    coreBodyPlan: core,
  });
  const n2 = buildAttachedNode({
    nodeId: "n2",
    parent: "CORE",
    organId: "CALCIFIED_SPINE",
    attachAngleRad: 86 * DEG, // Durable 95-HP Depth-1 whip base
    coreBodyPlan: core,
  });
  const n3 = buildAttachedNode({
    nodeId: "n3",
    parent: n2,
    organId: "CALCIFIED_SPINE",
    attachAngleRad: 76 * DEG, // Depth 2 long whip reach
    coreBodyPlan: core,
  });
  const n4 = buildAttachedNode({
    nodeId: "n4",
    parent: n3,
    organId: "BONE_SPIKE",
    attachAngleRad: 62 * DEG, // Depth 3 high-velocity stinger tip!
    coreBodyPlan: core,
  });
  const n5 = buildAttachedNode({
    nodeId: "n5",
    parent: "CORE",
    organId: "BUMPER_SAC",
    attachAngleRad: -78 * DEG, // Port flank bumper for rebound jousts
    coreBodyPlan: core,
  });
  const n6 = buildAttachedNode({
    nodeId: "n6",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: -136 * DEG, // Adjacent to n5 Bumper -> PINBALL_THRUSTER!
    coreBodyPlan: core,
  });
  const n7 = buildAttachedNode({
    nodeId: "n7",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: 144 * DEG,
    coreBodyPlan: core,
  });
  const n8 = buildAttachedNode({
    nodeId: "n8",
    parent: n5,
    organId: "VOLATILE_BLISTER",
    attachAngleRad: -102 * DEG,
    coreBodyPlan: core,
  });
  const n9 = buildAttachedNode({
    nodeId: "n9",
    parent: n1,
    organId: "BONE_SPIKE",
    attachAngleRad: -18 * DEG, // Twin sleek Dart nose fang
    coreBodyPlan: core,
  });
  return [n1, n2, n3, n4, n5, n6, n7, n8, n9]; // 17 Biomass, zero Large organs
}

function buildMantaJuggernautOrgans(): OrganNode[] {
  // LEVIATHAN core: Twin Large Chitin Bulwarks shielding central Leviathan Maw + Reactive Blister & wingtip Spikes
  const core: CoreBodyPlanId = "LEVIATHAN";
  const n1 = buildAttachedNode({
    nodeId: "n1",
    parent: "CORE",
    organId: "GRINDER_MAW",
    attachAngleRad: 0,
    coreBodyPlan: core,
  });
  const n2 = buildAttachedNode({
    nodeId: "n2",
    parent: "CORE",
    organId: "CHITIN_PLATE",
    attachAngleRad: 64 * DEG,
    coreBodyPlan: core,
  });
  const n3 = buildAttachedNode({
    nodeId: "n3",
    parent: "CORE",
    organId: "CHITIN_PLATE",
    attachAngleRad: -64 * DEG,
    coreBodyPlan: core,
  });
  const n4 = buildAttachedNode({
    nodeId: "n4",
    parent: n2,
    organId: "VOLATILE_BLISTER",
    attachAngleRad: 102 * DEG, // REACTIVE_CARAPACE! (Depth 2 Medium)
    coreBodyPlan: core,
  });
  const n5 = buildAttachedNode({
    nodeId: "n5",
    parent: n2,
    organId: "BONE_SPIKE",
    attachAngleRad: 32 * DEG, // Wingtip blade
    coreBodyPlan: core,
  });
  const n6 = buildAttachedNode({
    nodeId: "n6",
    parent: n3,
    organId: "BONE_SPIKE",
    attachAngleRad: -32 * DEG, // Wingtip blade
    coreBodyPlan: core,
  });
  const n7 = buildAttachedNode({
    nodeId: "n7",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: 150 * DEG,
    coreBodyPlan: core,
  });
  const n8 = buildAttachedNode({
    nodeId: "n8",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: -150 * DEG,
    coreBodyPlan: core,
  });
  return [n1, n2, n3, n4, n5, n6, n7, n8]; // 22 Biomass
}

function buildAbyssalAnglerOrgans(): OrganNode[] {
  // DRIFTER core: Forward Harpoon lure + Bumper pincer (SLINGSHOT_WHIP) + Leviathan Maw (MEAT_HOOK!) + Bulwark flanks
  const core: CoreBodyPlanId = "DRIFTER";
  const n1 = buildAttachedNode({
    nodeId: "n1",
    parent: "CORE",
    organId: "HARPOON_TENDRIL",
    attachAngleRad: 0,
    coreBodyPlan: core,
  });
  const n2 = buildAttachedNode({
    nodeId: "n2",
    parent: "CORE",
    organId: "BUMPER_SAC",
    attachAngleRad: 52 * DEG, // Adjacent to n1 -> SLINGSHOT_WHIP!
    coreBodyPlan: core,
  });
  const n3 = buildAttachedNode({
    nodeId: "n3",
    parent: "CORE",
    organId: "GRINDER_MAW",
    attachAngleRad: -58 * DEG, // Adjacent to n1 -> MEAT_HOOK!
    coreBodyPlan: core,
  });
  const n4 = buildAttachedNode({
    nodeId: "n4",
    parent: n2,
    organId: "BONE_SPIKE",
    attachAngleRad: 20 * DEG, // Right pincer claw
    coreBodyPlan: core,
  });
  const n5 = buildAttachedNode({
    nodeId: "n5",
    parent: n3,
    organId: "BONE_SPIKE",
    attachAngleRad: -20 * DEG, // Left pincer claw (SERRATED_RIPPER!)
    coreBodyPlan: core,
  });
  const n6 = buildAttachedNode({
    nodeId: "n6",
    parent: "CORE",
    organId: "CHITIN_PLATE",
    attachAngleRad: 112 * DEG, // Armored starboard flank
    coreBodyPlan: core,
  });
  const n7 = buildAttachedNode({
    nodeId: "n7",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: 158 * DEG,
    coreBodyPlan: core,
  });
  const n8 = buildAttachedNode({
    nodeId: "n8",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: -148 * DEG,
    coreBodyPlan: core,
  });
  return [n1, n2, n3, n4, n5, n6, n7, n8]; // 22 Biomass
}

function buildRocketSquidOrgans(): OrganNode[] {
  // DART core: Streamlined Calcified Spine beak + Spike, Bomb-Lobber Spitter + rear Bumper Sac + twin side Jets
  const core: CoreBodyPlanId = "DART";
  const n1 = buildAttachedNode({
    nodeId: "n1",
    parent: "CORE",
    organId: "CALCIFIED_SPINE",
    attachAngleRad: 0,
    coreBodyPlan: core,
  });
  const n2 = buildAttachedNode({
    nodeId: "n2",
    parent: n1,
    organId: "BONE_SPIKE",
    attachAngleRad: 0, // Streamlined beak
    coreBodyPlan: core,
  });
  const n3 = buildAttachedNode({
    nodeId: "n3",
    parent: "CORE",
    organId: "RECOIL_SPITTER",
    attachAngleRad: 146 * DEG,
    mountAngleRad: 180 * DEG, // Fires rearward to rocket forward!
    coreBodyPlan: core,
  });
  const n4 = buildAttachedNode({
    nodeId: "n4",
    parent: "CORE",
    organId: "BUMPER_SAC",
    attachAngleRad: -146 * DEG, // Rear pulse-deflector + PINBALL_THRUSTER with n7!
    coreBodyPlan: core,
  });
  const n5 = buildAttachedNode({
    nodeId: "n5",
    parent: n3,
    organId: "VOLATILE_BLISTER",
    attachAngleRad: 168 * DEG, // BOMB_LOBBER! (Depth 2 Medium)
    coreBodyPlan: core,
  });
  const n6 = buildAttachedNode({
    nodeId: "n6",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: 82 * DEG,
    coreBodyPlan: core,
  });
  const n7 = buildAttachedNode({
    nodeId: "n7",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: -82 * DEG,
    coreBodyPlan: core,
  });
  return [n1, n2, n3, n4, n5, n6, n7]; // 15 Biomass
}

function buildSeaMineTrawlerOrgans(): OrganNode[] {
  // LEVIATHAN core: Heavy Leviathan Maw prow + Trawling Harpoon + Bumper/Bulwark arms + Reactive Blisters + twin Jets
  const core: CoreBodyPlanId = "LEVIATHAN";
  const n1 = buildAttachedNode({
    nodeId: "n1",
    parent: "CORE",
    organId: "GRINDER_MAW",
    attachAngleRad: 0,
    coreBodyPlan: core,
  });
  const n2 = buildAttachedNode({
    nodeId: "n2",
    parent: n1,
    organId: "BONE_SPIKE",
    attachAngleRad: 0, // SERRATED_RIPPER prow!
    coreBodyPlan: core,
  });
  const n3 = buildAttachedNode({
    nodeId: "n3",
    parent: "CORE",
    organId: "HARPOON_TENDRIL",
    attachAngleRad: 54 * DEG,
    mountAngleRad: 14 * DEG, // MEAT_HOOK trawling winch into Maw!
    coreBodyPlan: core,
  });
  const n4 = buildAttachedNode({
    nodeId: "n4",
    parent: "CORE",
    organId: "CHITIN_PLATE",
    attachAngleRad: -64 * DEG, // Armored port prow
    coreBodyPlan: core,
  });
  const n5 = buildAttachedNode({
    nodeId: "n5",
    parent: "CORE",
    organId: "BUMPER_SAC",
    attachAngleRad: 100 * DEG, // SLINGSHOT_WHIP with n3 + PINBALL_THRUSTER with n8!
    coreBodyPlan: core,
  });
  const n6 = buildAttachedNode({
    nodeId: "n6",
    parent: n4,
    organId: "VOLATILE_BLISTER",
    attachAngleRad: -48 * DEG, // REACTIVE_CARAPACE!
    coreBodyPlan: core,
  });
  const n7 = buildAttachedNode({
    nodeId: "n7",
    parent: n5,
    organId: "BONE_SPIKE",
    attachAngleRad: 76 * DEG, // Starboard trawling barb
    coreBodyPlan: core,
  });
  const n8 = buildAttachedNode({
    nodeId: "n8",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: 146 * DEG,
    coreBodyPlan: core,
  });
  const n9 = buildAttachedNode({
    nodeId: "n9",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: -140 * DEG,
    coreBodyPlan: core,
  });
  return [n1, n2, n3, n4, n5, n6, n7, n8, n9]; // 24 Biomass
}

/**
 * 5 Core-Matched Multi-Depth Branching Bot Archetypes.
 * Each matches its Core Body-Plan (DART / DRIFTER / LEVIATHAN), obeys S/M/L depth rules,
 * carries active proximity/graph/conduit synergies + 1 Core Mutation.
 */
export const BOT_ARCHETYPES: readonly BotArchetypeMeta[] = [
  {
    title: "Scorpion Whip",
    tagline:
      "Dart hull with a Calcified Spine depth-3 scorpion whip, angled pursuit Jets, and Centrifuge Overclock.",
    difficulty: 1,
    style: "SCORPION",
    blueprint: {
      id: "bot-scorpion-whip",
      name: "Scorpion Whip",
      color: "#e879f9",
      coreBodyPlan: "DART",
      organs: buildScorpionWhipOrgans(),
      mutations: ["CENTRIFUGE_OVERCLOCK"],
    },
  },
  {
    title: "Manta Juggernaut",
    tagline:
      "Colossal Leviathan hull with twin Chitin Bulwarks shielding a Leviathan Maw and Kinetic Vampirism.",
    difficulty: 2,
    style: "MANTA",
    blueprint: {
      id: "bot-manta-juggernaut",
      name: "Manta Juggernaut",
      color: "#94a3b8",
      coreBodyPlan: "LEVIATHAN",
      organs: buildMantaJuggernautOrgans(),
      mutations: ["KINETIC_VAMPIRISM"],
    },
  },
  {
    title: "Abyssal Angler",
    tagline:
      "Balanced Drifter hull with Harpoon lure, Meat Hook Leviathan Maw, Slingshot Bumper, and Gravity Stomach.",
    difficulty: 3,
    style: "ANGLER",
    blueprint: {
      id: "bot-abyssal-angler",
      name: "Abyssal Angler",
      color: "#34d399",
      coreBodyPlan: "DRIFTER",
      organs: buildAbyssalAnglerOrgans(),
      mutations: ["GRAVITY_STOMACH"],
    },
  },
  {
    title: "Rocket Squid",
    tagline:
      "Agile Dart hull with streamlined Bulwark mantle, rear Bomb Lobber tentacles, and Mitosis Bud decoys.",
    difficulty: 4,
    style: "SQUID",
    blueprint: {
      id: "bot-rocket-squid",
      name: "Rocket Squid",
      color: "#a3e635",
      coreBodyPlan: "DART",
      organs: buildRocketSquidOrgans(),
      mutations: ["MITOSIS_BUD"],
    },
  },
  {
    title: "Sea-Mine Trawler",
    tagline:
      "Heavy Leviathan hull with Serrated Maw prow, Reactive Bulwark, Pinball Thruster, and Chain Reaction.",
    difficulty: 5,
    style: "TRAWLER",
    blueprint: {
      id: "bot-mine-trawler",
      name: "Sea-Mine Trawler",
      color: "#f59e0b",
      coreBodyPlan: "LEVIATHAN",
      organs: buildSeaMineTrawlerOrgans(),
      mutations: ["CHAIN_REACTION"],
    },
  },
];

type PilotStyle = BotArchetypeMeta["style"] | "ARTILLERY" | "CYCLONE" | "JOUSTER";

function inferPilotStyle(self: CreatureEntity): PilotStyle {
  for (let i = 0; i < BOT_ARCHETYPES.length; i++) {
    if (BOT_ARCHETYPES[i].blueprint.id === self.blueprintId) {
      return BOT_ARCHETYPES[i].style;
    }
  }

  let spinJets = 0;
  let totalJets = 0;
  let hasRearSpitter = false;
  let hasForwardSpitter = false;
  let hasHarpoon = false;
  let hasDepth3Whip = false;
  let hasForwardSpike = false;

  for (let i = 0; i < self.organs.length; i++) {
    const org = self.organs[i];
    if (org.severed) continue;
    const { organId, mountAngleRad, depth } = org.node;
    if (organId === "JET_FLAGELLA") {
      totalJets++;
      if (isSpinJetNode(org.node)) spinJets++;
    } else if (organId === "RECOIL_SPITTER") {
      const rearDiff = Math.abs(wrapAngleRad(mountAngleRad - Math.PI));
      const fwdDiff = Math.abs(wrapAngleRad(mountAngleRad));
      if (rearDiff < 65 * DEG) hasRearSpitter = true;
      else if (fwdDiff < 75 * DEG) hasForwardSpitter = true;
    } else if (organId === "HARPOON_TENDRIL") {
      hasHarpoon = true;
    } else if (organId === "BONE_SPIKE") {
      if (depth >= 3) hasDepth3Whip = true;
      if (Math.abs(wrapAngleRad(mountAngleRad)) < 60 * DEG) hasForwardSpike = true;
    }
  }

  if (spinJets >= 2) return "CYCLONE";
  if (hasRearSpitter) return "SQUID";
  if (hasForwardSpitter) return "ARTILLERY";
  if (hasHarpoon) return "ANGLER";
  const hasSuperheated = self.activeSynergies.some((s) => s.id === "SUPERHEATED_LANCE");
  if (hasSuperheated || (self.coreBodyPlan === "DART" && totalJets >= 3 && hasForwardSpike)) {
    return "JOUSTER";
  }
  if (hasDepth3Whip) return "SCORPION";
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

  const style = inferPilotStyle(self);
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
    const orbitSign = (self.id + Math.floor(snapshot.tick / 240)) % 2 === 0 ? 1 : -1;
    const tangX = -dirToTargetY * orbitSign;
    const tangY = dirToTargetX * orbitSign;
    const cycleTick = (snapshot.tick + self.id * 37) % 115;

    switch (style) {
      case "SCORPION": {
        // Agile Dart Whip-Hunter: 1.3s fierce tail-whip pass, then 0.6s crisp peel-out flank!
        const isWhipPass = cycleTick < 78;
        if (isWhipPass) {
          moveX = dirToTargetX * 0.9 + tangX * 0.35;
          moveY = dirToTargetY * 0.9 + tangY * 0.35;
          if (targetDist < 235) {
            const flickPhase = Math.floor((snapshot.tick + self.id * 9) / 16) % 2 === 0 ? -1.55 : 0.85;
            const whipAng = angleToTarget + flickPhase;
            aimWorldX = self.x + Math.cos(whipAng) * 260;
            aimWorldY = self.y + Math.sin(whipAng) * 260;
          }
          boost = !immediateMineThreat && targetDist < 300 && targetDist > 115;
        } else {
          const radial = targetDist < 190 ? -0.55 : targetDist > 270 ? 0.65 : 0.08;
          moveX = dirToTargetX * radial + tangX * 0.9;
          moveY = dirToTargetY * radial + tangY * 0.9;
          boost = false;
        }
        firePrimary = targetDist < 145;
        break;
      }
      case "MANTA": {
        // Leviathan Juggernaut: Telegraphed Bull-Charge (1.2s), then wide Bulwark-angled swing recovery (0.72s)
        const isCharging = cycleTick < 72;
        const peelDist = self.boundingRadius + target.boundingRadius + 95;
        if (isCharging) {
          moveX = dirToTargetX * 0.94 + tangX * 0.2;
          moveY = dirToTargetY * 0.94 + tangY * 0.2;
          boost =
            !immediateMineThreat &&
            Math.abs(angleDiff) < 0.75 &&
            targetDist < 420 &&
            targetDist > 120;
        } else {
          const radial = targetDist < peelDist ? -0.68 : targetDist > peelDist + 110 ? 0.6 : 0.06;
          moveX = dirToTargetX * radial + tangX * 0.9;
          moveY = dirToTargetY * radial + tangY * 0.9;
          boost = false;
        }
        firePrimary = targetDist < 155;
        break;
      }
      case "ANGLER": {
        if (isTetheredToTarget) {
          moveX = dirToTargetX * 0.92 + tangX * 0.22;
          moveY = dirToTargetY * 0.92 + tangY * 0.22;
          boost = !immediateMineThreat && targetDist < 245;
          firePrimary = false;
        } else {
          const radial = targetDist < 215 ? -0.55 : targetDist > 325 ? 0.75 : 0.08;
          moveX = dirToTargetX * radial + tangX * 0.88;
          moveY = dirToTargetY * radial + tangY * 0.88;
          firePrimary = Math.abs(angleDiff) < 0.38 && targetDist < 480;
          boost = !immediateMineThreat && targetDist < 155;
        }
        break;
      }
      case "SQUID": {
        if (targetDist < 240) {
          moveX = -dirToTargetX * 0.58 + tangX * 0.72;
          moveY = -dirToTargetY * 0.58 + tangY * 0.72;
        } else if (targetDist > 420) {
          moveX = dirToTargetX * 0.78 + tangX * 0.45;
          moveY = dirToTargetY * 0.78 + tangY * 0.45;
        } else {
          moveX = dirToTargetX * 0.22 + tangX * 0.85;
          moveY = dirToTargetY * 0.22 + tangY * 0.85;
        }
        aimWorldX = self.x - dirToTargetX * 260;
        aimWorldY = self.y - dirToTargetY * 260;
        const rearAngleToTarget = wrapAngleRad(angleToTarget - (self.angle + Math.PI));
        firePrimary = Math.abs(rearAngleToTarget) < 0.72 && targetDist < 540;
        boost = !immediateMineThreat && targetDist < 175;
        break;
      }
      case "TRAWLER": {
        const isDiving = cycleTick < 68;
        const peelDist = self.boundingRadius + target.boundingRadius + 95;
        if (isDiving) {
          moveX = dirToTargetX * 0.9 + tangX * 0.28;
          moveY = dirToTargetY * 0.9 + tangY * 0.28;
          if (targetDist < 185) {
            const sweep = angleToTarget + Math.sin(snapshot.tick * 0.14) * 0.95;
            aimWorldX = self.x + Math.cos(sweep) * 220;
            aimWorldY = self.y + Math.sin(sweep) * 220;
          }
          boost = !immediateMineThreat && targetDist < 210;
        } else {
          const radial = targetDist < peelDist ? -0.68 : targetDist > peelDist + 110 ? 0.6 : 0.06;
          moveX = dirToTargetX * radial + tangX * 0.9;
          moveY = dirToTargetY * radial + tangY * 0.9;
          boost = false;
        }
        firePrimary = targetDist < 160;
        break;
      }
      case "ARTILLERY": {
        // Forward ranged artillery: hold 250-400px spacing, lead-aim, fire on cooldown, boost away if rushed
        const radial = targetDist < 245 ? -0.72 : targetDist > 400 ? 0.68 : 0.04;
        moveX = dirToTargetX * radial + tangX * 0.76;
        moveY = dirToTargetY * radial + tangY * 0.76;
        firePrimary = Math.abs(angleDiff) < 0.44 && targetDist < 560;
        boost = !immediateMineThreat && targetDist < 185;
        break;
      }
      case "CYCLONE": {
        // Spin-Jet Beyblade / Vortex Turret: hold boost to sustain high RPM & Centrifuge Overclock while pressuring
        const radial = targetDist < 120 ? 0.45 : 0.85;
        moveX = dirToTargetX * radial + tangX * 0.48;
        moveY = dirToTargetY * radial + tangY * 0.48;
        boost = !immediateMineThreat && targetDist < 380;
        firePrimary = targetDist < 180;
        break;
      }
      case "JOUSTER": {
        // High-speed Superheated Lance / Dart pursuit: hold boost on attack runs (>310 px/s) with crisp re-entry
        const isJousting = cycleTick < 88;
        if (isJousting) {
          moveX = dirToTargetX * 0.95 + tangX * 0.18;
          moveY = dirToTargetY * 0.95 + tangY * 0.18;
          boost = !immediateMineThreat && Math.abs(angleDiff) < 0.75 && targetDist < 480;
        } else {
          const radial = targetDist < 175 ? -0.55 : 0.55;
          moveX = dirToTargetX * radial + tangX * 0.88;
          moveY = dirToTargetY * radial + tangY * 0.88;
          boost = !immediateMineThreat && targetDist > 260;
        }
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
