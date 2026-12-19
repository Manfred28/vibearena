import { CORE_BODY_PLANS, ORGAN_SPECS, SIM_CONFIG } from "../config.ts";
import { BOT_ARCHETYPES } from "./botAI.ts";
import { buildAttachedNode } from "./organs.ts";
import { SeededPRNG } from "./prng.ts";
import type {
  CoreBodyPlanId,
  CreatureBlueprint,
  CreatureEntity,
  OrganId,
  OrganNode,
} from "./types.ts";

const DEG = Math.PI / 180;

export const HUNTER_TEAM_ID = 1;
export const BOSS_TEAM_ID = 2;

export function areCreaturesAllied(
  a: Pick<CreatureEntity, "teamId"> | undefined | null,
  b: Pick<CreatureEntity, "teamId"> | undefined | null
): boolean {
  return Boolean(a && b && a.teamId !== undefined && a.teamId === b.teamId);
}

/**
 * Builds a lean 7-8 Biomass starter larva for Live-Graft Pit tailored to any Core Body Plan.
 */
export function createLarvaBlueprint(
  coreBodyPlan: CoreBodyPlanId = "DRIFTER",
  optsOrColor?: string | { id?: string; name?: string; color?: string },
  nameArg?: string
): CreatureBlueprint {
  const opts =
    typeof optsOrColor === "string"
      ? { color: optsOrColor, name: nameArg }
      : optsOrColor;
  const id = opts?.id ?? `larva-${coreBodyPlan.toLowerCase()}`;
  const color = opts?.color ?? "#22d3ee";

  if (coreBodyPlan === "NAUTILUS") {
    const n1 = buildAttachedNode({
      nodeId: "n1",
      parent: "CORE",
      organId: "BONE_SPIKE",
      attachAngleRad: 0,
      coreBodyPlan: "NAUTILUS",
    });
    const n2 = buildAttachedNode({
      nodeId: "n2",
      parent: "CORE",
      organId: "JET_FLAGELLA",
      attachAngleRad: 96 * DEG,
      mountAngleRad: 180 * DEG,
      coreBodyPlan: "NAUTILUS",
    });
    const n3 = buildAttachedNode({
      nodeId: "n3",
      parent: "CORE",
      organId: "JET_FLAGELLA",
      attachAngleRad: -96 * DEG,
      mountAngleRad: 180 * DEG,
      coreBodyPlan: "NAUTILUS",
    });
    const n4 = buildAttachedNode({
      nodeId: "n4",
      parent: "CORE",
      organId: "VOLTAIC_NODE",
      attachAngleRad: 52 * DEG,
      coreBodyPlan: "NAUTILUS",
    });
    return {
      id,
      name: opts?.name ?? "Shell Larva",
      color,
      coreBodyPlan: "NAUTILUS",
      organs: [n1, n2, n3, n4], // 8 Bio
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
      attachAngleRad: 118 * DEG,
      mountAngleRad: 180 * DEG,
      coreBodyPlan: "SIPHONOPHORE",
    });
    const n3 = buildAttachedNode({
      nodeId: "n3",
      parent: "CORE",
      organId: "JET_FLAGELLA",
      attachAngleRad: -118 * DEG,
      mountAngleRad: 180 * DEG,
      coreBodyPlan: "SIPHONOPHORE",
    });
    const n4 = buildAttachedNode({
      nodeId: "n4",
      parent: "CORE",
      organId: "BONE_SPIKE",
      attachAngleRad: 180 * DEG,
      coreBodyPlan: "SIPHONOPHORE",
      mountSegment: "TAIL",
    });
    return {
      id,
      name: opts?.name ?? "Siphon Larva",
      color,
      coreBodyPlan: "SIPHONOPHORE",
      organs: [n1, n2, n3, n4], // 8 Bio
      mutations: [],
    };
  }

  const n1 = buildAttachedNode({
    nodeId: "n1",
    parent: "CORE",
    organId: "CALCIFIED_SPINE",
    attachAngleRad: 0,
    coreBodyPlan,
  });
  const n2 = buildAttachedNode({
    nodeId: "n2",
    parent: n1,
    organId: "BONE_SPIKE",
    attachAngleRad: 0,
    coreBodyPlan,
  });
  const n3 = buildAttachedNode({
    nodeId: "n3",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: 142 * DEG,
    coreBodyPlan,
  });
  const n4 = buildAttachedNode({
    nodeId: "n4",
    parent: "CORE",
    organId: "JET_FLAGELLA",
    attachAngleRad: -142 * DEG,
    coreBodyPlan,
  });
  const n5 = buildAttachedNode({
    nodeId: "n5",
    parent: "CORE",
    organId: "CALCIFIED_SPINE",
    attachAngleRad: 180 * DEG,
    coreBodyPlan,
  });

  return {
    id,
    name: opts?.name ?? `${CORE_BODY_PLANS[coreBodyPlan].name} Larva`,
    color,
    coreBodyPlan,
    organs: [n1, n2, n3, n4, n5], // 8 Bio
    mutations: [],
  };
}

const PIT_BOT_PRESETS: Array<{
  name: string;
  color: string;
  core: CoreBodyPlanId;
}> = [
  { name: "Reef Scavenger", color: "#fb7185", core: "DART" },
  { name: "Pelagic Leech", color: "#fbbf24", core: "SIPHONOPHORE" },
  { name: "Trench Nibbler", color: "#a3e635", core: "DRIFTER" },
  { name: "Shell Drifter", color: "#c084fc", core: "NAUTILUS" },
  { name: "Abyssal Pup", color: "#fb923c", core: "LEVIATHAN" },
];

export function createLiveGraftBotLarvae(
  seed: number,
  count = 4
): CreatureBlueprint[] {
  const prng = new SeededPRNG(seed + 71);
  const picked = prng.shuffle(PIT_BOT_PRESETS).slice(0, count);
  return picked.map((entry, idx) =>
    createLarvaBlueprint(entry.core, {
      id: `pit-bot-${idx + 1}-${entry.core.toLowerCase()}`,
      name: entry.name,
      color: entry.color,
    })
  );
}

/**
 * Helper to place a Boss organ directly onto the enlarged Boss Leviathan core
 * with exact flush radial contact and zero overlaps.
 */
function buildBossCoreNode(
  nodeId: string,
  organId: OrganId,
  attachAngleDeg: number,
  bossCoreRadius: number,
  mountAngleDeg?: number
): OrganNode {
  const rad = attachAngleDeg * DEG;
  const spec = ORGAN_SPECS[organId];
  const dist = bossCoreRadius + spec.radius * 0.86;
  return {
    nodeId,
    parentId: "CORE",
    organId,
    localX: Math.cos(rad) * dist,
    localY: Math.sin(rad) * dist,
    mountAngleRad: (mountAngleDeg ?? attachAngleDeg) * DEG,
    depth: 1,
  };
}

function buildBossChildNode(
  nodeId: string,
  parent: OrganNode,
  organId: OrganId,
  branchAngleDeg: number,
  mountAngleDeg?: number
): OrganNode {
  const rad = branchAngleDeg * DEG;
  const pSpec = ORGAN_SPECS[parent.organId];
  const cSpec = ORGAN_SPECS[organId];
  const dist = (pSpec.radius + cSpec.radius) * 0.94;
  return {
    nodeId,
    parentId: parent.nodeId,
    organId,
    localX: parent.localX + Math.cos(rad) * dist,
    localY: parent.localY + Math.sin(rad) * dist,
    mountAngleRad: (mountAngleDeg ?? branchAngleDeg) * DEG,
    depth: (parent.depth + 1) as 2 | 3,
  };
}

/**
 * Builds the 50-Biomass multi-phase "Abyssal Sovereign" Boss for Leviathan Hunt:
 * - Armored Chitin Bulwarks + Siege Mortars + Grinder Maw
 * - Twin Voltaic Nodes (Tripwire + Faraday Shell) + Ink Vent + Volatile Blister
 * - Twin Bone Spike tusks + rear Jet Flagella thrusters
 */
export function createLeviathanBossBlueprint(): CreatureBlueprint {
  const baseRadius = CORE_BODY_PLANS.LEVIATHAN.radius;
  const bossCoreR = Math.round(baseRadius * SIM_CONFIG.bossCoreScale);

  const maw = buildBossCoreNode("b1", "GRINDER_MAW", 0, bossCoreR, 0);
  const shieldL = buildBossCoreNode("b2", "CHITIN_PLATE", 52, bossCoreR, 52);
  const shieldR = buildBossCoreNode("b3", "CHITIN_PLATE", -52, bossCoreR, -52);
  const mortarL = buildBossCoreNode("b4", "RECOIL_SPITTER", 24, bossCoreR, 14);
  const mortarR = buildBossCoreNode("b5", "RECOIL_SPITTER", -24, bossCoreR, -14);
  const voltL = buildBossCoreNode("b6", "VOLTAIC_NODE", 84, bossCoreR, 84);
  const voltR = buildBossCoreNode("b7", "VOLTAIC_NODE", -84, bossCoreR, -84);
  const inkVent = buildBossCoreNode("b8", "INK_VENT", 118, bossCoreR, 118);
  const blister = buildBossCoreNode("b9", "VOLATILE_BLISTER", -118, bossCoreR, -118);
  const jetL = buildBossCoreNode("b10", "JET_FLAGELLA", 150, bossCoreR, 180);
  const jetR = buildBossCoreNode("b11", "JET_FLAGELLA", -150, bossCoreR, 180);
  const tailSpine = buildBossCoreNode("b12", "CALCIFIED_SPINE", 180, bossCoreR, 180);
  const tuskL = buildBossChildNode("b13", shieldL, "BONE_SPIKE", 38, 28);
  const tuskR = buildBossChildNode("b14", shieldR, "BONE_SPIKE", -38, -28);
  const tailSpike = buildBossChildNode("b15", tailSpine, "BONE_SPIKE", 180, 180);

  return {
    id: "boss-abyssal-sovereign",
    name: "Abyssal Sovereign",
    color: "#f43f5e",
    coreBodyPlan: "LEVIATHAN",
    organs: [
      maw,
      shieldL,
      shieldR,
      mortarL,
      mortarR,
      voltL,
      voltR,
      inkVent,
      blister,
      jetL,
      jetR,
      tailSpine,
      tuskL,
      tuskR,
      tailSpike,
    ],
    mutations: ["CHAIN_REACTION", "BOUNCY_MEMBRANE"],
  };
}

export function getLeviathanBossMaxHp(hunterCount: number): number {
  const safeHunters = Math.max(1, hunterCount);
  return SIM_CONFIG.bossBaseHp + SIM_CONFIG.bossHpPerHunter * safeHunters;
}

const ALLY_COLORS = ["#38bdf8", "#2dd4bf", "#60a5fa"] as const;

/**
 * Picks complementary AI Hunter Pack allies for Solo Leviathan Hunt.
 */
export function createRaidAllyBlueprints(
  seed: number,
  count = 2
): CreatureBlueprint[] {
  const prng = new SeededPRNG(seed + 193);
  const picked = prng.shuffle(BOT_ARCHETYPES).slice(0, count);
  return picked.map((arch, idx) => ({
    ...arch.blueprint,
    id: `raid-ally-${idx + 1}-${arch.blueprint.id}`,
    name: `Ally ${arch.blueprint.name.split(" ")[0]}`,
    color: ALLY_COLORS[idx % ALLY_COLORS.length],
    organs: arch.blueprint.organs.map((o) => ({ ...o })),
    mutations: (arch.blueprint.mutations ?? []).slice(),
  }));
}
