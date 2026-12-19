import { SIM_CONFIG } from "../config.ts";
import { areCreaturesAllied } from "./gameModes.ts";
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
  style:
    | "SCORPION"
    | "MANTA"
    | "ANGLER"
    | "SQUID"
    | "TRAWLER"
    | "NAUTILUS"
    | "SIPHON"
    | "INKER";
}

/**
 * Builds a tailored Round-1 starter blueprint for the chosen Core Body-Plan
 * (fits cleanly within Dart: 12, Drifter: 14, Siphonophore: 14, Nautilus: 15, or Leviathan: 17 starting Biomass).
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

  if (coreBodyPlan === "NAUTILUS") {
    // All Depth-1 Core mounts strictly within |angle| <= 102 deg (outside rear 150 deg Pearl Carapace)
    const n1 = buildAttachedNode({
      nodeId: "n1",
      parent: "CORE",
      organId: "CHITIN_PLATE",
      attachAngleRad: 44 * DEG,
      coreBodyPlan: "NAUTILUS",
    });
    const n2 = buildAttachedNode({
      nodeId: "n2",
      parent: "CORE",
      organId: "RECOIL_SPITTER",
      attachAngleRad: -12 * DEG,
      mountAngleRad: 0,
      coreBodyPlan: "NAUTILUS",
    });
    const n3 = buildAttachedNode({
      nodeId: "n3",
      parent: n1,
      organId: "BONE_SPIKE",
      attachAngleRad: 16 * DEG,
      coreBodyPlan: "NAUTILUS",
    });
    const n4 = buildAttachedNode({
      nodeId: "n4",
      parent: "CORE",
      organId: "JET_FLAGELLA",
      attachAngleRad: 96 * DEG,
      mountAngleRad: 180 * DEG,
      coreBodyPlan: "NAUTILUS",
    });
    const n5 = buildAttachedNode({
      nodeId: "n5",
      parent: "CORE",
      organId: "JET_FLAGELLA",
      attachAngleRad: -96 * DEG,
      mountAngleRad: 180 * DEG,
      coreBodyPlan: "NAUTILUS",
    });
    return {
      id: "player-starter-nautilus",
      name: "Abyssal Nautilus",
      color: "#22d3ee",
      coreBodyPlan: "NAUTILUS",
      organs: [n1, n2, n3, n4, n5], // 13 / 15 Biomass
      mutations: [],
    };
  }

  if (coreBodyPlan === "SIPHONOPHORE") {
    const n1 = buildAttachedNode({
      nodeId: "n1",
      parent: "CORE",
      organId: "BONE_SPIKE",
      attachAngleRad: 0,
      coreBodyPlan: "SIPHONOPHORE",
    });
    const n2 = buildAttachedNode({
      nodeId: "n2",
      parent: "CORE",
      organId: "JET_FLAGELLA",
      attachAngleRad: 115 * DEG,
      mountAngleRad: 180 * DEG,
      coreBodyPlan: "SIPHONOPHORE",
    });
    const n3 = buildAttachedNode({
      nodeId: "n3",
      parent: "CORE",
      organId: "JET_FLAGELLA",
      attachAngleRad: -115 * DEG,
      mountAngleRad: 180 * DEG,
      coreBodyPlan: "SIPHONOPHORE",
    });
    const n4 = buildAttachedNode({
      nodeId: "n4",
      parent: "CORE",
      organId: "CALCIFIED_SPINE",
      attachAngleRad: 180 * DEG,
      coreBodyPlan: "SIPHONOPHORE",
      mountSegment: "TAIL",
    });
    const n5 = buildAttachedNode({
      nodeId: "n5",
      parent: n4,
      organId: "BONE_SPIKE",
      attachAngleRad: 180 * DEG,
      coreBodyPlan: "SIPHONOPHORE",
    });
    const n6 = buildAttachedNode({
      nodeId: "n6",
      parent: "CORE",
      organId: "VOLTAIC_NODE",
      attachAngleRad: 110 * DEG,
      coreBodyPlan: "SIPHONOPHORE",
      mountSegment: "TAIL",
    });
    const n7 = buildAttachedNode({
      nodeId: "n7",
      parent: "CORE",
      organId: "VOLTAIC_NODE",
      attachAngleRad: -110 * DEG,
      coreBodyPlan: "SIPHONOPHORE",
      mountSegment: "TAIL",
    });
    return {
      id: "player-starter-siphonophore",
      name: "Abyssal Siphon",
      color: "#22d3ee",
      coreBodyPlan: "SIPHONOPHORE",
      organs: [n1, n2, n3, n4, n5, n6, n7], // 13 / 14 Biomass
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

  // Default DRIFTER starter (12 / 14 Biomass)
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
 * 1 front Bone Spike (horn) + 2 symmetric Jet Flagella (6 Biomass total),
 * with safe flank angles for NAUTILUS (rear 150° shell lock) and SIPHONOPHORE (rear tail clearance).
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
  const jetAttachDeg =
    coreBodyPlan === "NAUTILUS" ? 96 : coreBodyPlan === "SIPHONOPHORE" ? 116 : 145;
  const jetMount =
    coreBodyPlan === "NAUTILUS" || coreBodyPlan === "SIPHONOPHORE" ? 180 * DEG : undefined;
  const jetLeft = buildAttachedNode({
    nodeId: "n2",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: jetAttachDeg * DEG,
    mountAngleRad: jetMount,
    coreBodyPlan,
  });
  const jetRight = buildAttachedNode({
    nodeId: "n3",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: -jetAttachDeg * DEG,
    mountAngleRad: jetMount,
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
  return [n1, n2, n3, n4, n5, n6, n7, n8]; // 15 Biomass, zero Large organs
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
    parent: "CORE",
    organId: "CHITIN_PLATE",
    attachAngleRad: 112 * DEG, // Armored starboard flank
    coreBodyPlan: core,
  });
  const n6 = buildAttachedNode({
    nodeId: "n6",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: 158 * DEG,
    coreBodyPlan: core,
  });
  const n7 = buildAttachedNode({
    nodeId: "n7",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: -148 * DEG,
    coreBodyPlan: core,
  });
  return [n1, n2, n3, n4, n5, n6, n7]; // 20 Biomass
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

function buildNautilusBastionOrgans(): OrganNode[] {
  // NAUTILUS core: Rear 150° Pearl Carapace + Faraday Chitin Bulwark + Anchored Howitzer (Bio-Anchor + Spitter) + Pendulum Scythe
  const core: CoreBodyPlanId = "NAUTILUS";
  const n1 = buildAttachedNode({
    nodeId: "n1",
    parent: "CORE",
    organId: "CHITIN_PLATE",
    attachAngleRad: 56 * DEG,
    coreBodyPlan: core,
  });
  const n2 = buildAttachedNode({
    nodeId: "n2",
    parent: n1,
    organId: "VOLTAIC_NODE",
    attachAngleRad: 22 * DEG, // FARADAY_SHELL!
    coreBodyPlan: core,
  });
  const n3 = buildAttachedNode({
    nodeId: "n3",
    parent: "CORE",
    organId: "RECOIL_SPITTER",
    attachAngleRad: -10 * DEG,
    mountAngleRad: 0,
    coreBodyPlan: core,
  });
  const n4 = buildAttachedNode({
    nodeId: "n4",
    parent: "CORE",
    organId: "BIO_ANCHOR",
    attachAngleRad: -52 * DEG,
    mountAngleRad: -28 * DEG, // Adjacent to n3 -> ANCHORED_HOWITZER!
    coreBodyPlan: core,
  });
  const n5 = buildAttachedNode({
    nodeId: "n5",
    parent: n4,
    organId: "BONE_SPIKE",
    attachAngleRad: -20 * DEG, // PENDULUM_SCYTHE!
    coreBodyPlan: core,
  });
  const n6 = buildAttachedNode({
    nodeId: "n6",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: 98 * DEG,
    mountAngleRad: 180 * DEG,
    coreBodyPlan: core,
  });
  const n7 = buildAttachedNode({
    nodeId: "n7",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: -96 * DEG,
    mountAngleRad: 180 * DEG,
    coreBodyPlan: core,
  });
  const n8 = buildAttachedNode({
    nodeId: "n8",
    parent: n1,
    organId: "BONE_SPIKE",
    attachAngleRad: 82 * DEG,
    coreBodyPlan: core,
  });
  return [n1, n2, n3, n4, n5, n6, n7, n8]; // 20 Biomass
}

function buildVoltSiphonOrgans(): OrganNode[] {
  // SIPHONOPHORE twin-lobe core: Harpoon + Voltaic Tesla Tether + Twin-node electric tripwire + articulated tail stinger
  const core: CoreBodyPlanId = "SIPHONOPHORE";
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
    organId: "VOLTAIC_NODE",
    attachAngleRad: 58 * DEG, // Adjacent to n1 -> TESLA_TETHER!
    coreBodyPlan: core,
  });
  const n3 = buildAttachedNode({
    nodeId: "n3",
    parent: "CORE",
    organId: "BONE_SPIKE",
    attachAngleRad: -58 * DEG,
    coreBodyPlan: core,
  });
  const n4 = buildAttachedNode({
    nodeId: "n4",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: 116 * DEG,
    mountAngleRad: 180 * DEG,
    coreBodyPlan: core,
  });
  const n5 = buildAttachedNode({
    nodeId: "n5",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: -116 * DEG,
    mountAngleRad: 180 * DEG, // Adjacent to n3 -> SUPERHEATED_LANCE!
    coreBodyPlan: core,
  });
  const n6 = buildAttachedNode({
    nodeId: "n6",
    parent: "CORE",
    organId: "CALCIFIED_SPINE",
    attachAngleRad: 180 * DEG,
    coreBodyPlan: core,
    mountSegment: "TAIL",
  });
  const n7 = buildAttachedNode({
    nodeId: "n7",
    parent: n6,
    organId: "BONE_SPIKE",
    attachAngleRad: 180 * DEG, // Articulated tail whip stinger!
    coreBodyPlan: core,
  });
  const n8 = buildAttachedNode({
    nodeId: "n8",
    parent: "CORE",
    organId: "VOLTAIC_NODE",
    attachAngleRad: 115 * DEG, // Live electric tripwire to n2 across the nerve bridge!
    coreBodyPlan: core,
    mountSegment: "TAIL",
  });
  const n9 = buildAttachedNode({
    nodeId: "n9",
    parent: "CORE",
    organId: "BUMPER_SAC",
    attachAngleRad: -118 * DEG, // Tail rebound bumper
    coreBodyPlan: core,
    mountSegment: "TAIL",
  });
  return [n1, n2, n3, n4, n5, n6, n7, n8, n9]; // 19 Biomass
}

function buildAbyssalInkmawOrgans(): OrganNode[] {
  // DRIFTER Neural Membrane core: Grinder Maw + Ink Vent (WHIRLPOOL_GULLET via core conduit) + Volatile Blister (DEPTH_CHARGE_PLUME)
  const core: CoreBodyPlanId = "DRIFTER";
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
    attachAngleRad: 0, // SERRATED_RIPPER!
    coreBodyPlan: core,
  });
  const n3 = buildAttachedNode({
    nodeId: "n3",
    parent: "CORE",
    organId: "INK_VENT",
    attachAngleRad: 74 * DEG,
    mountAngleRad: 155 * DEG, // Linked to n1 via Drifter Core Conduit -> WHIRLPOOL_GULLET!
    coreBodyPlan: core,
  });
  const n4 = buildAttachedNode({
    nodeId: "n4",
    parent: n3,
    organId: "VOLATILE_BLISTER",
    attachAngleRad: 110 * DEG, // DEPTH_CHARGE_PLUME!
    coreBodyPlan: core,
  });
  const n5 = buildAttachedNode({
    nodeId: "n5",
    parent: "CORE",
    organId: "BUMPER_SAC",
    attachAngleRad: -76 * DEG,
    coreBodyPlan: core,
  });
  const n6 = buildAttachedNode({
    nodeId: "n6",
    parent: n5,
    organId: "BONE_SPIKE",
    attachAngleRad: -42 * DEG,
    coreBodyPlan: core,
  });
  const n7 = buildAttachedNode({
    nodeId: "n7",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: 146 * DEG,
    coreBodyPlan: core,
  });
  const n8 = buildAttachedNode({
    nodeId: "n8",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: -146 * DEG, // Adjacent to n5 -> PINBALL_THRUSTER!
    coreBodyPlan: core,
  });
  return [n1, n2, n3, n4, n5, n6, n7, n8]; // 20 Biomass
}

/**
 * 8 Core-Matched Multi-Depth Branching Bot Archetypes spanning all 5 Core Body Plans.
 * Indices 0..4 preserve the original 5 Gauntlet rivals; indices 5..7 add Nautilus, Siphonophore & Inkmaw.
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
  {
    title: "Nautilus Bastion",
    tagline:
      "Armored Nautilus shell with Faraday Bulwark, Bio-Anchor braced Howitzer, and Double-Tap Reflex.",
    difficulty: 3,
    style: "NAUTILUS",
    blueprint: {
      id: "bot-nautilus-bastion",
      name: "Nautilus Bastion",
      color: "#fbbf24",
      coreBodyPlan: "NAUTILUS",
      organs: buildNautilusBastionOrgans(),
      mutations: ["DOUBLE_TAP_REFLEX"],
    },
  },
  {
    title: "Volt Siphon",
    tagline:
      "Articulated Siphonophore colony with Tesla Tether harpoon, live Voltaic tripwire, and tail whip stinger.",
    difficulty: 4,
    style: "SIPHON",
    blueprint: {
      id: "bot-volt-siphon",
      name: "Volt Siphon",
      color: "#c084fc",
      coreBodyPlan: "SIPHONOPHORE",
      organs: buildVoltSiphonOrgans(),
      mutations: ["CENTRIFUGE_OVERCLOCK"],
    },
  },
  {
    title: "Abyssal Inkmaw",
    tagline:
      "Drifter neural hull linking Ink Vent Whirlpool Gullet, Depth-Charge Plume, and Serrated Maw.",
    difficulty: 5,
    style: "INKER",
    blueprint: {
      id: "bot-abyssal-inkmaw",
      name: "Abyssal Inkmaw",
      color: "#a855f7",
      coreBodyPlan: "DRIFTER",
      organs: buildAbyssalInkmawOrgans(),
      mutations: ["KINETIC_VAMPIRISM"],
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
  let hasInkVent = false;
  let hasBioAnchor = false;
  let hasMaw = false;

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
    } else if (organId === "INK_VENT") {
      hasInkVent = true;
    } else if (organId === "BIO_ANCHOR") {
      hasBioAnchor = true;
    } else if (organId === "GRINDER_MAW") {
      hasMaw = true;
    } else if (organId === "BONE_SPIKE") {
      if (depth >= 3) hasDepth3Whip = true;
      if (Math.abs(wrapAngleRad(mountAngleRad)) < 60 * DEG) hasForwardSpike = true;
    }
  }

  if (spinJets >= 2) return "CYCLONE";
  if (hasRearSpitter) return "SQUID";
  if (self.coreBodyPlan === "NAUTILUS" && (hasForwardSpitter || hasBioAnchor)) return "NAUTILUS";
  if (self.coreBodyPlan === "SIPHONOPHORE") return "SIPHON";
  if (hasInkVent && (hasMaw || !hasForwardSpitter)) return "INKER";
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
 * - Whips tails, reels prey, slingshots off rocks with Bio-Anchor, zaps Voltaic arcs, and vents Ink Clouds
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
  > & { projectiles?: SimSnapshot["projectiles"]; liveGraftEnabled?: boolean }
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
    if (areCreaturesAllied(self, other)) continue;
    const d = Math.hypot(other.x - self.x, other.y - self.y);
    if (d < targetDist) {
      targetDist = d;
      target = other;
    }
  }

  const distFromCenter = Math.hypot(self.x, self.y);
  const outX = distFromCenter > 1e-4 ? self.x / distFromCenter : 1;
  const outY = distFromCenter > 1e-4 ? self.y / distFromCenter : 0;

  // Obstacle avoidance (Reef Rocks & Spore Mines) + nearest anchorable Reef Rock lookup
  let avoidX = 0;
  let avoidY = 0;
  let immediateMineThreat = false;
  const toys = snapshot.arenaToys ?? [];
  let bestAnchorRock: { x: number; y: number; dist: number } | null = null;

  for (let i = 0; i < toys.length; i++) {
    const toy = toys[i];
    if (toy.disabledTicks > 0) continue;

    if (toy.kind === "REEF_ROCK") {
      const dx = self.x - toy.x;
      const dy = self.y - toy.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 110 && dist < 430 && (!bestAnchorRock || dist < bestAnchorRock.dist)) {
        bestAnchorRock = { x: toy.x, y: toy.y, dist };
      }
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

  const wantsLiveGraft = Boolean(snapshot.liveGraftEnabled) && !self.isBoss && self.organs.length < SIM_CONFIG.maxOrgansPerCreature;
  if (injured || missingLimb || wantsLiveGraft) {
    const scraps = snapshot.edibleScrap ?? [];
    const maxScrapRange = wantsLiveGraft ? 640 : 360;
    for (let i = 0; i < scraps.length; i++) {
      const s = scraps[i];
      if (s.pickupImmunityTicks > 0 && s.sourceCreatureId === self.id) continue;
      const d = Math.hypot(s.x - self.x, s.y - self.y);
      if (d < maxScrapRange) {
        const baseWeight = wantsLiveGraft ? 880 : missingLimb ? 740 : 560;
        const score = baseWeight - d;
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
  const myTerrainAnchor = snapshot.tethers.find(
    (t) => t.sourceCreatureId === self.id && t.anchorWorldX !== undefined
  );
  const hasAnchoredHowitzer = self.activeSynergies.some((s) => s.id === "ANCHORED_HOWITZER");
  const hasPendulumScythe = self.activeSynergies.some((s) => s.id === "PENDULUM_SCYTHE");

  // If high-priority Bloom/Scrap is nearby and we aren't locked in point-blank melee, steer to grab it
  const pursuingForage =
    forageX !== null &&
    forageY !== null &&
    (targetDist > 185 || forageScore > 650);

  if (self.isBoss) {
    // Abyssal Sovereign Boss AI: relentless multi-phase apex predator
    const phase = self.bossPhase ?? 1;
    const orbitSign = (self.id + Math.floor(snapshot.tick / 180)) % 2 === 0 ? 1 : -1;
    const tangX = -dirToTargetY * orbitSign;
    const tangY = dirToTargetX * orbitSign;
    const cycleTick = (snapshot.tick + self.id * 17) % 100;
    const chargeWindow = phase >= 3 ? 82 : phase === 2 ? 72 : 58;

    if (cycleTick < chargeWindow) {
      moveX = dirToTargetX * 0.88 + tangX * 0.34;
      moveY = dirToTargetY * 0.88 + tangY * 0.34;
      boost = !immediateMineThreat && (phase >= 2 ? targetDist < 420 : targetDist < 310 && Math.abs(angleDiff) < 0.7);
    } else {
      const radial = targetDist < 200 ? -0.35 : 0.42;
      moveX = dirToTargetX * radial + tangX * 0.85;
      moveY = dirToTargetY * radial + tangY * 0.85;
      boost = phase >= 3 && !immediateMineThreat && targetDist < 260;
    }
    firePrimary = (Math.abs(angleDiff) < 0.6 && targetDist < 580) || targetDist < 210;
  } else if (pursuingForage && forageX !== null && forageY !== null) {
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
      case "NAUTILUS": {
        // Nautilus Bastion: hold mid-range 220-360px, brace on Reef Rocks for Anchored Howitzer volleys,
        // and briefly swing the 150° Pearl Carapace rear shell toward close rushers during recovery!
        const isBroadside = cycleTick < 80;
        if (myTerrainAnchor && hasAnchoredHowitzer && targetDist < 520 && targetDist > 130) {
          // Stay braced and bombard target
          moveX = tangX * 0.65;
          moveY = tangY * 0.65;
          firePrimary = Math.abs(angleDiff) < 0.45 && targetDist < 540;
          boost = false;
        } else if (isBroadside) {
          const radial = targetDist < 215 ? -0.58 : targetDist > 365 ? 0.7 : 0.08;
          moveX = dirToTargetX * radial + tangX * 0.8;
          moveY = dirToTargetY * radial + tangY * 0.8;
          firePrimary = Math.abs(angleDiff) < 0.44 && targetDist < 540;
          boost = !immediateMineThreat && targetDist < 145 && !myTerrainAnchor;
        } else {
          // Shell-guard peel: turn armored rear shell toward close enemy while sliding laterally
          const radial = targetDist < 220 ? -0.68 : 0.35;
          moveX = dirToTargetX * radial + tangX * 0.85;
          moveY = dirToTargetY * radial + tangY * 0.85;
          if (targetDist < 210) {
            aimWorldX = self.x - dirToTargetX * 260;
            aimWorldY = self.y - dirToTargetY * 260;
          }
          boost = false;
        }
        break;
      }
      case "SIPHON": {
        // Volt Siphon: fish with Tesla Harpoon at mid-range, then carve crisp S-turns to whip the rear tail lobe!
        if (isTetheredToTarget) {
          moveX = dirToTargetX * 0.72 + tangX * 0.7;
          moveY = dirToTargetY * 0.72 + tangY * 0.7;
          const whipAng = angleToTarget + Math.sin(snapshot.tick * 0.2) * 1.35;
          aimWorldX = self.x + Math.cos(whipAng) * 260;
          aimWorldY = self.y + Math.sin(whipAng) * 260;
          boost = !immediateMineThreat && targetDist < 260;
          firePrimary = targetDist < 175;
        } else if (cycleTick < 76) {
          const radial = targetDist < 175 ? -0.25 : targetDist > 330 ? 0.82 : 0.48;
          moveX = dirToTargetX * radial + tangX * 0.78;
          moveY = dirToTargetY * radial + tangY * 0.78;
          if (targetDist < 225) {
            const flick = Math.floor((snapshot.tick + self.id * 7) / 14) % 2 === 0 ? 1.45 : -1.45;
            const whipAng = angleToTarget + flick;
            aimWorldX = self.x + Math.cos(whipAng) * 260;
            aimWorldY = self.y + Math.sin(whipAng) * 260;
          }
          firePrimary = (Math.abs(angleDiff) < 0.36 && targetDist < 470) || targetDist < 170;
          boost = !immediateMineThreat && targetDist < 290 && targetDist > 110;
        } else {
          const radial = targetDist < 210 ? -0.5 : 0.45;
          moveX = dirToTargetX * radial + tangX * 0.9;
          moveY = dirToTargetY * radial + tangY * 0.9;
          firePrimary = Math.abs(angleDiff) < 0.34 && targetDist < 460;
          boost = false;
        }
        break;
      }
      case "INKER": {
        // Abyssal Inkmaw / Depth Cuttle: skirmish aggressively, vent Ink Clouds to slow shots & vortex prey, detonate Blister!
        const isDiving = cycleTick < 78;
        if (isDiving) {
          moveX = dirToTargetX * 0.92 + tangX * 0.32;
          moveY = dirToTargetY * 0.92 + tangY * 0.32;
          boost = !immediateMineThreat && targetDist < 260 && targetDist > 75;
          firePrimary = targetDist < 185;
        } else {
          const radial = targetDist < 180 ? -0.52 : 0.6;
          moveX = dirToTargetX * radial + tangX * 0.88;
          moveY = dirToTargetY * radial + tangY * 0.88;
          boost = !immediateMineThreat && targetDist < 175;
          firePrimary = targetDist < 170;
        }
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
        // Spin-Jet Beyblade / Vortex Turret: hold boost to sustain high RPM & Centrifuge Overclock.
        // Ranged Vortex Turrets (with Spitters) orbit mid-range and spray 360° bomb salvos; melee Spin Blades press in!
        const isRangedTurret = self.organs.some(
          (o) => !o.severed && o.node.organId === "RECOIL_SPITTER"
        );
        if (isRangedTurret) {
          const radial = targetDist < 220 ? -0.68 : targetDist > 380 ? 0.72 : 0.05;
          moveX = dirToTargetX * radial + tangX * 0.82;
          moveY = dirToTargetY * radial + tangY * 0.82;
          boost = !immediateMineThreat && targetDist < 540;
          // Lead own spin across the heavy-weapon telegraph window so spinning Bomb Lobbers fire toward target!
          const telegraphSec = SIM_CONFIG.heavyWeaponTelegraphTicks / SIM_CONFIG.tickRate;
          let alignedSpitter = false;
          for (let i = 0; i < self.organs.length; i++) {
            const org = self.organs[i];
            if (org.severed || org.disabledTicks > 0 || org.cooldownTicks > 0) continue;
            if (org.node.organId === "RECOIL_SPITTER") {
              const futureAngle = org.worldAngle + self.angularVelocity * telegraphSec;
              if (Math.abs(wrapAngleRad(angleToTarget - futureAngle)) < 0.52) {
                alignedSpitter = true;
                break;
              }
            }
          }
          firePrimary = targetDist < 540 && alignedSpitter;
        } else {
          const radial = targetDist < 120 ? 0.45 : 0.85;
          moveX = dirToTargetX * radial + tangX * 0.48;
          moveY = dirToTargetY * radial + tangY * 0.48;
          boost = !immediateMineThreat && targetDist < 380;
          firePrimary = targetDist < 180;
        }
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

  // Terrain-anchor pendulum slingshot behavior for non-artillery Bio-Anchor builds (e.g. Reef Swinger)
  if (myTerrainAnchor && !hasAnchoredHowitzer && myTerrainAnchor.anchorWorldX !== undefined && myTerrainAnchor.anchorWorldY !== undefined) {
    const rx = self.x - myTerrainAnchor.anchorWorldX;
    const ry = self.y - myTerrainAnchor.anchorWorldY;
    const rLen = Math.hypot(rx, ry) || 1;
    const orbitX = -ry / rLen;
    const orbitY = rx / rLen;
    // Pick tangential direction that swings toward target
    const dotTarget = orbitX * dirToTargetX + orbitY * dirToTargetY;
    const sign = dotTarget >= 0 ? 1 : -1;
    moveX = orbitX * sign * 0.9 + dirToTargetX * 0.25;
    moveY = orbitY * sign * 0.9 + dirToTargetY * 0.25;
    const speed = Math.hypot(self.vx, self.vy);
    const velTowardTarget =
      speed > 1 ? (self.vx * dirToTargetX + self.vy * dirToTargetY) / speed : 0;
    // Release cable for a tangent slingshot once moving briskly toward enemy or tether nearly done
    if (
      !immediateMineThreat &&
      ((hasPendulumScythe && speed > 210 && velTowardTarget > 0.65 && targetDist < 340) ||
        targetDist > 480)
    ) {
      boost = true;
    }
  }

  // Detect approaching enemy projectiles so Ink Vent bots can defensively shroud against artillery
  let incomingProjectileThreat = false;
  const projectiles = snapshot.projectiles ?? [];
  for (let i = 0; i < projectiles.length; i++) {
    const p = projectiles[i];
    if (p.ownerCreatureId === self.id) continue;
    const dx = self.x - p.x;
    const dy = self.y - p.y;
    const d = Math.hypot(dx, dy);
    if (d < 240 && d > 1) {
      const closing = (p.vx * dx + p.vy * dy) / d;
      if (closing > 140) {
        incomingProjectileThreat = true;
        break;
      }
    }
  }

  // Opportunistic organ triggers for Harpoons, Spitters, Bio-Anchor, Voltaic Node, and Ink Vent
  for (let i = 0; i < self.organs.length; i++) {
    const org = self.organs[i];
    if (org.severed || org.disabledTicks > 0 || org.cooldownTicks > 0) continue;
    const oid = org.node.organId;
    if (oid === "RECOIL_SPITTER" || oid === "HARPOON_TENDRIL") {
      if (style === "CYCLONE") continue;
      const aimDiff = Math.abs(wrapAngleRad(angleToTarget - org.worldAngle));
      if (aimDiff < 0.34 && targetDist < 480) {
        firePrimary = true;
      }
    } else if (oid === "VOLTAIC_NODE") {
      if ((org.voltaicCharge ?? 0) >= 55 && targetDist < 190) {
        firePrimary = true;
      }
    } else if (oid === "INK_VENT") {
      if (!immediateMineThreat && (incomingProjectileThreat || targetDist < 230)) {
        boost = true;
      }
    } else if (oid === "BIO_ANCHOR" && !myTerrainAnchor && bestAnchorRock) {
      const angToRock = Math.atan2(bestAnchorRock.y - org.worldY, bestAnchorRock.x - org.worldX);
      const aimDiff = Math.abs(wrapAngleRad(angToRock - org.worldAngle));
      if (aimDiff < 0.42 && targetDist < 540) {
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
