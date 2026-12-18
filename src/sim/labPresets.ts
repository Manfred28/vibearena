import { BOT_ARCHETYPES, PLAYER_STARTER_BLUEPRINT } from "./botAI.ts";
import { buildAttachedNode } from "./organs.ts";
import type { CoreBodyPlanId, CreatureBlueprint, OrganNode } from "./types.ts";

const DEG = Math.PI / 180;

export interface LabPreset {
  label: string;
  description: string;
  bp: CreatureBlueprint;
}

function buildSpinBladeOrgans(): OrganNode[] {
  const core: CoreBodyPlanId = "DART";
  const n1 = buildAttachedNode({
    nodeId: "n1",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: 0,
    mountAngleRad: 90 * DEG,
    coreBodyPlan: core,
  });
  const n2 = buildAttachedNode({
    nodeId: "n2",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: 120 * DEG,
    mountAngleRad: 210 * DEG,
    coreBodyPlan: core,
  });
  const n3 = buildAttachedNode({
    nodeId: "n3",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: -120 * DEG,
    mountAngleRad: -30 * DEG,
    coreBodyPlan: core,
  });
  const n4 = buildAttachedNode({
    nodeId: "n4",
    parent: "CORE",
    organId: "BONE_SPIKE",
    attachAngleRad: 60 * DEG,
    coreBodyPlan: core,
  });
  const n5 = buildAttachedNode({
    nodeId: "n5",
    parent: "CORE",
    organId: "BONE_SPIKE",
    attachAngleRad: 180 * DEG,
    coreBodyPlan: core,
  });
  const n6 = buildAttachedNode({
    nodeId: "n6",
    parent: "CORE",
    organId: "BUMPER_SAC",
    attachAngleRad: -60 * DEG,
    coreBodyPlan: core,
  });
  const n7 = buildAttachedNode({
    nodeId: "n7",
    parent: n4,
    organId: "BONE_SPIKE",
    attachAngleRad: 60 * DEG,
    coreBodyPlan: core,
  });
  const n8 = buildAttachedNode({
    nodeId: "n8",
    parent: n5,
    organId: "BONE_SPIKE",
    attachAngleRad: 180 * DEG,
    coreBodyPlan: core,
  });
  return [n1, n2, n3, n4, n5, n6, n7, n8]; // 17 Biomass
}

function buildSiegeMortarOrgans(): OrganNode[] {
  const core: CoreBodyPlanId = "DRIFTER";
  const n1 = buildAttachedNode({
    nodeId: "n1",
    parent: "CORE",
    organId: "CHITIN_PLATE",
    attachAngleRad: 44 * DEG,
    coreBodyPlan: core,
  });
  const n2 = buildAttachedNode({
    nodeId: "n2",
    parent: "CORE",
    organId: "RECOIL_SPITTER",
    attachAngleRad: -8 * DEG,
    mountAngleRad: 0,
    coreBodyPlan: core,
  });
  const n3 = buildAttachedNode({
    nodeId: "n3",
    parent: "CORE",
    organId: "CALCIFIED_SPINE",
    attachAngleRad: -42 * DEG,
    coreBodyPlan: core,
  });
  const n4 = buildAttachedNode({
    nodeId: "n4",
    parent: "CORE",
    organId: "BONE_SPIKE",
    attachAngleRad: -78 * DEG,
    coreBodyPlan: core,
  });
  const n5 = buildAttachedNode({
    nodeId: "n5",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: -138 * DEG,
    coreBodyPlan: core,
  });
  const n6 = buildAttachedNode({
    nodeId: "n6",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: 142 * DEG,
    coreBodyPlan: core,
  });
  return [n1, n2, n3, n4, n5, n6]; // 16 Biomass
}

function buildPlasmaLanceOrgans(): OrganNode[] {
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
    attachAngleRad: 0,
    coreBodyPlan: core,
  });
  const n3 = buildAttachedNode({
    nodeId: "n3",
    parent: n1,
    organId: "JET_FLAGELLA",
    attachAngleRad: 85 * DEG,
    mountAngleRad: 180 * DEG,
    coreBodyPlan: core,
  });
  const n4 = buildAttachedNode({
    nodeId: "n4",
    parent: n1,
    organId: "JET_FLAGELLA",
    attachAngleRad: -85 * DEG,
    mountAngleRad: 180 * DEG,
    coreBodyPlan: core,
  });
  const n5 = buildAttachedNode({
    nodeId: "n5",
    parent: "CORE",
    organId: "BONE_SPIKE",
    attachAngleRad: 68 * DEG,
    coreBodyPlan: core,
  });
  const n6 = buildAttachedNode({
    nodeId: "n6",
    parent: "CORE",
    organId: "BONE_SPIKE",
    attachAngleRad: -68 * DEG,
    coreBodyPlan: core,
  });
  const n7 = buildAttachedNode({
    nodeId: "n7",
    parent: "CORE",
    organId: "BUMPER_SAC",
    attachAngleRad: 142 * DEG,
    coreBodyPlan: core,
  });
  const n8 = buildAttachedNode({
    nodeId: "n8",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: -142 * DEG,
    coreBodyPlan: core,
  });
  return [n1, n2, n3, n4, n5, n6, n7, n8]; // 16 Biomass
}

function buildAbyssalMawOrgans(): OrganNode[] {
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
    organId: "HARPOON_TENDRIL",
    attachAngleRad: 48 * DEG,
    mountAngleRad: 8 * DEG,
    coreBodyPlan: core,
  });
  const n3 = buildAttachedNode({
    nodeId: "n3",
    parent: "CORE",
    organId: "CALCIFIED_SPINE",
    attachAngleRad: -52 * DEG,
    coreBodyPlan: core,
  });
  const n4 = buildAttachedNode({
    nodeId: "n4",
    parent: n1,
    organId: "BONE_SPIKE",
    attachAngleRad: 0,
    coreBodyPlan: core,
  });
  const n5 = buildAttachedNode({
    nodeId: "n5",
    parent: "CORE",
    organId: "BUMPER_SAC",
    attachAngleRad: 102 * DEG,
    coreBodyPlan: core,
  });
  const n6 = buildAttachedNode({
    nodeId: "n6",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: 150 * DEG,
    coreBodyPlan: core,
  });
  const n7 = buildAttachedNode({
    nodeId: "n7",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: -146 * DEG,
    coreBodyPlan: core,
  });
  return [n1, n2, n3, n4, n5, n6, n7]; // 19 Biomass
}

function buildPinballRamOrgans(): OrganNode[] {
  const core: CoreBodyPlanId = "DRIFTER";
  const n1 = buildAttachedNode({
    nodeId: "n1",
    parent: "CORE",
    organId: "BUMPER_SAC",
    attachAngleRad: 40 * DEG,
    coreBodyPlan: core,
  });
  const n2 = buildAttachedNode({
    nodeId: "n2",
    parent: "CORE",
    organId: "BUMPER_SAC",
    attachAngleRad: -40 * DEG,
    coreBodyPlan: core,
  });
  const n3 = buildAttachedNode({
    nodeId: "n3",
    parent: n1,
    organId: "BONE_SPIKE",
    attachAngleRad: 14 * DEG,
    coreBodyPlan: core,
  });
  const n4 = buildAttachedNode({
    nodeId: "n4",
    parent: n2,
    organId: "BONE_SPIKE",
    attachAngleRad: -14 * DEG,
    coreBodyPlan: core,
  });
  const n5 = buildAttachedNode({
    nodeId: "n5",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: 96 * DEG,
    coreBodyPlan: core,
  });
  const n6 = buildAttachedNode({
    nodeId: "n6",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: -96 * DEG,
    coreBodyPlan: core,
  });
  const n7 = buildAttachedNode({
    nodeId: "n7",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: 180 * DEG,
    coreBodyPlan: core,
  });
  const n8 = buildAttachedNode({
    nodeId: "n8",
    parent: n5,
    organId: "BONE_SPIKE",
    attachAngleRad: 68 * DEG,
    coreBodyPlan: core,
  });
  const n9 = buildAttachedNode({
    nodeId: "n9",
    parent: n6,
    organId: "BONE_SPIKE",
    attachAngleRad: -68 * DEG,
    coreBodyPlan: core,
  });
  return [n1, n2, n3, n4, n5, n6, n7, n8, n9]; // 20 Biomass
}

function buildHydraFlailOrgans(): OrganNode[] {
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
    parent: "CORE",
    organId: "CALCIFIED_SPINE",
    attachAngleRad: 76 * DEG,
    coreBodyPlan: core,
  });
  const n3 = buildAttachedNode({
    nodeId: "n3",
    parent: n2,
    organId: "CALCIFIED_SPINE",
    attachAngleRad: 64 * DEG,
    coreBodyPlan: core,
  });
  const n4 = buildAttachedNode({
    nodeId: "n4",
    parent: n3,
    organId: "BONE_SPIKE",
    attachAngleRad: 48 * DEG,
    coreBodyPlan: core,
  });
  const n5 = buildAttachedNode({
    nodeId: "n5",
    parent: "CORE",
    organId: "CALCIFIED_SPINE",
    attachAngleRad: -76 * DEG,
    coreBodyPlan: core,
  });
  const n6 = buildAttachedNode({
    nodeId: "n6",
    parent: n5,
    organId: "CALCIFIED_SPINE",
    attachAngleRad: -64 * DEG,
    coreBodyPlan: core,
  });
  const n7 = buildAttachedNode({
    nodeId: "n7",
    parent: n6,
    organId: "BONE_SPIKE",
    attachAngleRad: -48 * DEG,
    coreBodyPlan: core,
  });
  const n8 = buildAttachedNode({
    nodeId: "n8",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: 148 * DEG,
    coreBodyPlan: core,
  });
  const n9 = buildAttachedNode({
    nodeId: "n9",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: -148 * DEG,
    coreBodyPlan: core,
  });
  const n10 = buildAttachedNode({
    nodeId: "n10",
    parent: n1,
    organId: "BONE_SPIKE",
    attachAngleRad: 0,
    coreBodyPlan: core,
  });
  return [n1, n2, n3, n4, n5, n6, n7, n8, n9, n10]; // 18 Biomass
}

function buildVortexTurretOrgans(): OrganNode[] {
  const core: CoreBodyPlanId = "DRIFTER";
  const n1 = buildAttachedNode({
    nodeId: "n1",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: 0,
    mountAngleRad: 90 * DEG,
    coreBodyPlan: core,
  });
  const n2 = buildAttachedNode({
    nodeId: "n2",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: 120 * DEG,
    mountAngleRad: 210 * DEG,
    coreBodyPlan: core,
  });
  const n3 = buildAttachedNode({
    nodeId: "n3",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: -120 * DEG,
    mountAngleRad: -30 * DEG,
    coreBodyPlan: core,
  });
  const n4 = buildAttachedNode({
    nodeId: "n4",
    parent: "CORE",
    organId: "RECOIL_SPITTER",
    attachAngleRad: 60 * DEG,
    mountAngleRad: 60 * DEG,
    coreBodyPlan: core,
  });
  const n5 = buildAttachedNode({
    nodeId: "n5",
    parent: "CORE",
    organId: "RECOIL_SPITTER",
    attachAngleRad: 180 * DEG,
    mountAngleRad: 180 * DEG,
    coreBodyPlan: core,
  });
  const n6 = buildAttachedNode({
    nodeId: "n6",
    parent: "CORE",
    organId: "BUMPER_SAC",
    attachAngleRad: -60 * DEG,
    coreBodyPlan: core,
  });
  const n7 = buildAttachedNode({
    nodeId: "n7",
    parent: n4,
    organId: "VOLATILE_BLISTER",
    attachAngleRad: 60 * DEG,
    coreBodyPlan: core,
  });
  const n8 = buildAttachedNode({
    nodeId: "n8",
    parent: n5,
    organId: "VOLATILE_BLISTER",
    attachAngleRad: 180 * DEG,
    coreBodyPlan: core,
  });
  const n9 = buildAttachedNode({
    nodeId: "n9",
    parent: n6,
    organId: "BONE_SPIKE",
    attachAngleRad: -60 * DEG,
    coreBodyPlan: core,
  });
  return [n1, n2, n3, n4, n5, n6, n7, n8, n9]; // 21 Biomass
}

function buildReefSwingerOrgans(): OrganNode[] {
  // DART core: Whipfoil Depth-4 Spine whip + Bio-Anchor Pendulum Scythe + Voltaic Node + twin Jets
  const core: CoreBodyPlanId = "DART";
  const n1 = buildAttachedNode({
    nodeId: "n1",
    parent: "CORE",
    organId: "BIO_ANCHOR",
    attachAngleRad: 12 * DEG,
    coreBodyPlan: core,
  });
  const n2 = buildAttachedNode({
    nodeId: "n2",
    parent: n1,
    organId: "BONE_SPIKE",
    attachAngleRad: -18 * DEG, // PENDULUM_SCYTHE!
    coreBodyPlan: core,
  });
  const n3 = buildAttachedNode({
    nodeId: "n3",
    parent: "CORE",
    organId: "CALCIFIED_SPINE",
    attachAngleRad: 82 * DEG, // Depth 1
    coreBodyPlan: core,
  });
  const n4 = buildAttachedNode({
    nodeId: "n4",
    parent: n3,
    organId: "CALCIFIED_SPINE",
    attachAngleRad: 74 * DEG, // Depth 2
    coreBodyPlan: core,
  });
  const n5 = buildAttachedNode({
    nodeId: "n5",
    parent: n4,
    organId: "CALCIFIED_SPINE",
    attachAngleRad: 64 * DEG, // Depth 3
    coreBodyPlan: core,
  });
  const n6 = buildAttachedNode({
    nodeId: "n6",
    parent: n5,
    organId: "BONE_SPIKE",
    attachAngleRad: 50 * DEG, // Depth 4 — Dart Whipfoil!
    coreBodyPlan: core,
  });
  const n7 = buildAttachedNode({
    nodeId: "n7",
    parent: "CORE",
    organId: "VOLTAIC_NODE",
    attachAngleRad: -70 * DEG,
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
    attachAngleRad: -142 * DEG,
    coreBodyPlan: core,
  });
  const n10 = buildAttachedNode({
    nodeId: "n10",
    parent: n7,
    organId: "BONE_SPIKE",
    attachAngleRad: -48 * DEG,
    coreBodyPlan: core,
  });
  return [n1, n2, n3, n4, n5, n6, n7, n8, n9, n10]; // 18 Biomass
}

function buildDepthCuttleOrgans(): OrganNode[] {
  // NAUTILUS core: Ink Vent + Volatile Blister (DEPTH_CHARGE_PLUME) + Maw (WHIRLPOOL_GULLET) + Faraday Bulwark + Twin Voltaic tripwire
  const core: CoreBodyPlanId = "NAUTILUS";
  const n1 = buildAttachedNode({
    nodeId: "n1",
    parent: "CORE",
    organId: "INK_VENT",
    attachAngleRad: 64 * DEG,
    mountAngleRad: 135 * DEG,
    coreBodyPlan: core,
  });
  const n2 = buildAttachedNode({
    nodeId: "n2",
    parent: n1,
    organId: "VOLATILE_BLISTER",
    attachAngleRad: 74 * DEG, // DEPTH_CHARGE_PLUME!
    coreBodyPlan: core,
  });
  const n3 = buildAttachedNode({
    nodeId: "n3",
    parent: "CORE",
    organId: "CHITIN_PLATE",
    attachAngleRad: -48 * DEG,
    coreBodyPlan: core,
  });
  const n4 = buildAttachedNode({
    nodeId: "n4",
    parent: n3,
    organId: "VOLTAIC_NODE",
    attachAngleRad: -18 * DEG, // FARADAY_SHELL!
    coreBodyPlan: core,
  });
  const n5 = buildAttachedNode({
    nodeId: "n5",
    parent: "CORE",
    organId: "GRINDER_MAW",
    attachAngleRad: 8 * DEG, // Adjacent to n1 -> WHIRLPOOL_GULLET!
    coreBodyPlan: core,
  });
  const n6 = buildAttachedNode({
    nodeId: "n6",
    parent: n5,
    organId: "VOLTAIC_NODE",
    attachAngleRad: 24 * DEG, // Live tripwire with n4!
    coreBodyPlan: core,
  });
  const n7 = buildAttachedNode({
    nodeId: "n7",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: 98 * DEG,
    mountAngleRad: 180 * DEG,
    coreBodyPlan: core,
  });
  const n8 = buildAttachedNode({
    nodeId: "n8",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: -98 * DEG,
    mountAngleRad: 180 * DEG,
    coreBodyPlan: core,
  });
  const n9 = buildAttachedNode({
    nodeId: "n9",
    parent: n3,
    organId: "BONE_SPIKE",
    attachAngleRad: -70 * DEG,
    coreBodyPlan: core,
  });
  return [n1, n2, n3, n4, n5, n6, n7, n8, n9]; // 23 Biomass
}

function buildLabPresets(): LabPreset[] {
  const whip = BOT_ARCHETYPES[0].blueprint;
  const manta = BOT_ARCHETYPES[1].blueprint;
  const squid = BOT_ARCHETYPES[3].blueprint;
  const nautilus = BOT_ARCHETYPES[5].blueprint;
  const siphon = BOT_ARCHETYPES[6].blueprint;
  const inkmaw = BOT_ARCHETYPES[7].blueprint;

  return [
    {
      label: "Hunter",
      description: "Drifter (12 Bio) · Balanced starter with Spine beak, flank Bumper, and dual Jets",
      bp: PLAYER_STARTER_BLUEPRINT,
    },
    {
      label: "Scorpion Whip",
      description: "Dart (15 Bio) · Depth-3 Spine whip tail, Pinball Thruster, and Centrifuge Overclock",
      bp: {
        ...whip,
        id: "player-whip",
        name: "Scorpion Hunter",
        color: "#22d3ee",
      },
    },
    {
      label: "Spin Blade",
      description: "Dart (17 Bio) · Tri-jet Beyblade with Superheated Lance, Pinball Thruster, and Centrifuge Overclock",
      bp: {
        id: "player-spin",
        name: "Abyssal Cyclone",
        color: "#22d3ee",
        coreBodyPlan: "DART",
        organs: buildSpinBladeOrgans(),
        mutations: ["CENTRIFUGE_OVERCLOCK"],
      },
    },
    {
      label: "Manta Ram",
      description: "Leviathan (22 Bio) · Twin Bulwarks, Reactive Carapace, central Maw, and Kinetic Vampirism",
      bp: {
        ...manta,
        id: "player-manta",
        name: "Manta Hunter",
        color: "#22d3ee",
      },
    },
    {
      label: "Rocket Squid",
      description: "Dart (15 Bio) · Rear Bomb-Lobber rocket propulsion, Pinball Thruster, and Mitosis Bud",
      bp: {
        ...squid,
        id: "player-squid",
        name: "Rocket Hunter",
        color: "#22d3ee",
      },
    },
    {
      label: "Siege Mortar",
      description: "Drifter (14 Bio) · Bulwark-braced piercing Siege Mortar artillery with Double-Tap Reflex",
      bp: {
        id: "player-siege-mortar",
        name: "Siege Nautilus",
        color: "#22d3ee",
        coreBodyPlan: "DRIFTER",
        organs: buildSiegeMortarOrgans(),
        mutations: ["DOUBLE_TAP_REFLEX"],
      },
    },
    {
      label: "Plasma Lance",
      description: "Dart (16 Bio) · 1-hop Spine Conduit Superheated Lance jouster with Kinetic Vampirism",
      bp: {
        id: "player-plasma-lance",
        name: "Plasma Lancer",
        color: "#22d3ee",
        coreBodyPlan: "DART",
        organs: buildPlasmaLanceOrgans(),
        mutations: ["KINETIC_VAMPIRISM"],
      },
    },
    {
      label: "Abyssal Maw",
      description: "Leviathan (17 Bio) · Harpoon Meat Hook + Serrated Ripper shredder with Gravity Stomach",
      bp: {
        id: "player-abyssal-maw",
        name: "Abyssal Maw",
        color: "#22d3ee",
        coreBodyPlan: "LEVIATHAN",
        organs: buildAbyssalMawOrgans(),
        mutations: ["GRAVITY_STOMACH"],
      },
    },
    {
      label: "Pinball Ram",
      description: "Drifter (20 Bio) · Twin Bumpers + Pinball Thruster + Superheated Lance with Bouncy Membrane",
      bp: {
        id: "player-pinball-ram",
        name: "Pinball Ram",
        color: "#22d3ee",
        coreBodyPlan: "DRIFTER",
        organs: buildPinballRamOrgans(),
        mutations: ["BOUNCY_MEMBRANE"],
      },
    },
    {
      label: "Hydra Flail",
      description: "Drifter (18 Bio) · Twin depth-3 Spine whip arms + Serrated Maw prow with Kinetic Vampirism",
      bp: {
        id: "player-hydra-flail",
        name: "Hydra Flail",
        color: "#22d3ee",
        coreBodyPlan: "DRIFTER",
        organs: buildHydraFlailOrgans(),
        mutations: ["KINETIC_VAMPIRISM"],
      },
    },
    {
      label: "Vortex Turret",
      description: "Drifter (21 Bio) · High-RPM Spin-Jet Bomb Lobber turret with Centrifuge Overclock",
      bp: {
        id: "player-vortex-turret",
        name: "Vortex Turret",
        color: "#22d3ee",
        coreBodyPlan: "DRIFTER",
        organs: buildVortexTurretOrgans(),
        mutations: ["CENTRIFUGE_OVERCLOCK"],
      },
    },
    {
      label: "Nautilus Bastion",
      description: "Nautilus (20 Bio) · Rear 150° Pearl Shell, Faraday Bulwark, and Bio-Anchor braced Howitzer",
      bp: {
        ...nautilus,
        id: "player-nautilus-bastion",
        name: "Nautilus Bastion",
        color: "#22d3ee",
      },
    },
    {
      label: "Volt Siphon",
      description: "Siphonophore (19 Bio) · Articulated tail whip, Tesla Tether harpoon, and live Voltaic tripwire",
      bp: {
        ...siphon,
        id: "player-volt-siphon",
        name: "Volt Siphon",
        color: "#22d3ee",
      },
    },
    {
      label: "Abyssal Inkmaw",
      description: "Drifter (20 Bio) · Neural Membrane links Ink Vent Whirlpool Gullet, Depth-Charge Plume, and Maw",
      bp: {
        ...inkmaw,
        id: "player-abyssal-inkmaw",
        name: "Abyssal Inkmaw",
        color: "#22d3ee",
      },
    },
    {
      label: "Reef Swinger",
      description: "Dart (18 Bio) · Depth-4 Whipfoil spine tail + Bio-Anchor Pendulum Scythe rock slingshot",
      bp: {
        id: "player-reef-swinger",
        name: "Reef Swinger",
        color: "#22d3ee",
        coreBodyPlan: "DART",
        organs: buildReefSwingerOrgans(),
        mutations: ["RIM_WALKER"],
      },
    },
    {
      label: "Depth Cuttle",
      description: "Nautilus (23 Bio) · Whirlpool Maw, Depth-Charge Ink Plume, Faraday Shell, and Chain Reaction",
      bp: {
        id: "player-depth-cuttle",
        name: "Depth Cuttle",
        color: "#22d3ee",
        coreBodyPlan: "NAUTILUS",
        organs: buildDepthCuttleOrgans(),
        mutations: ["CHAIN_REACTION"],
      },
    },
  ];
}

export const LAB_PRESETS: readonly LabPreset[] = buildLabPresets();
