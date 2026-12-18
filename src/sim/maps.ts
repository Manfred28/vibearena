import { SIM_CONFIG } from "../config.ts";
import type { ArenaCurrentLane, ArenaMapId } from "./types.ts";

export interface ArenaMapSpec {
  id: ArenaMapId;
  name: string;
  tagline: string;
  accentColor: string;
  hasLavaRim: boolean;
  rocks: ReadonlyArray<{ x: number; y: number; radius: number }>;
  mines: ReadonlyArray<{ x: number; y: number }>;
  currents: ReadonlyArray<ArenaCurrentLane>;
}

export const ARENA_MAPS: Record<ArenaMapId, ArenaMapSpec> = {
  OPEN_ABYSS: {
    id: "OPEN_ABYSS",
    name: "Open Abyss",
    tagline: "Balanced pelagic basin with sparse Reef Rocks and soft Abyssal Current.",
    accentColor: "#38bdf8",
    hasLavaRim: false,
    rocks: [
      { x: -65, y: -175, radius: SIM_CONFIG.reefRockRadius },
      { x: 185, y: 175, radius: SIM_CONFIG.reefRockRadius * 1.12 },
      { x: -285, y: 220, radius: SIM_CONFIG.reefRockRadius * 0.94 },
    ],
    mines: [
      { x: 0, y: 215 },
      { x: 0, y: -215 },
    ],
    currents: [],
  },
  VOLCANIC_CALDERA: {
    id: "VOLCANIC_CALDERA",
    name: "Volcanic Caldera",
    tagline: "Searing magma rim burns outer edges; central basalt pillars anchor ring-control clashes.",
    accentColor: "#f97316",
    hasLavaRim: true,
    rocks: [
      { x: -165, y: -115, radius: SIM_CONFIG.reefRockRadius * 1.05 },
      { x: 165, y: 115, radius: SIM_CONFIG.reefRockRadius * 1.05 },
    ],
    mines: [
      { x: 0, y: 255 },
      { x: 0, y: -255 },
      { x: 240, y: -180 },
    ],
    currents: [],
  },
  THERMAL_TRENCH: {
    id: "THERMAL_TRENCH",
    name: "Thermal Trench",
    tagline: "Twin opposing jetstream lanes slingshot flankers, kiters, and batted Spore Mines.",
    accentColor: "#2dd4bf",
    hasLavaRim: false,
    rocks: [
      { x: 0, y: -440, radius: SIM_CONFIG.reefRockRadius * 1.08 },
      { x: 0, y: 440, radius: SIM_CONFIG.reefRockRadius * 1.08 },
    ],
    mines: [
      { x: -180, y: -260 },
      { x: 180, y: 260 },
    ],
    currents: [
      {
        x: 0,
        y: -260,
        halfLength: 430,
        halfWidth: 85,
        dirX: 1,
        dirY: 0,
        force: 6200,
      },
      {
        x: 0,
        y: 260,
        halfLength: 430,
        halfWidth: 85,
        dirX: -1,
        dirY: 0,
        force: 6200,
      },
    ],
  },
  REEF_CLUSTER: {
    id: "REEF_CLUSTER",
    name: "Reef Labyrinth",
    tagline: "Tighter mid-water coral cover rewarding ambush angles, whip flanks, and rock bank-shots.",
    accentColor: "#a78bfa",
    hasLavaRim: false,
    rocks: [
      { x: 0, y: -225, radius: 44 },
      { x: 0, y: 225, radius: 44 },
      { x: -245, y: 0, radius: 44 },
      { x: 245, y: 0, radius: 44 },
    ],
    mines: [
      { x: -190, y: -190 },
      { x: 190, y: 190 },
      { x: 190, y: -190 },
    ],
    currents: [],
  },
};

export const ALL_ARENA_MAP_IDS: readonly ArenaMapId[] = [
  "OPEN_ABYSS",
  "VOLCANIC_CALDERA",
  "THERMAL_TRENCH",
  "REEF_CLUSTER",
];

/**
 * Deterministically picks one of the hand-crafted maps from a match seed
 * so multiplayer host & guests always load the exact same arena.
 */
export function pickArenaMapForSeed(seed: number): ArenaMapId {
  const s = (Math.imul((seed >>> 0) ^ 0x9e3779b9, 0x85ebca6b) >>> 0);
  return ALL_ARENA_MAP_IDS[s % ALL_ARENA_MAP_IDS.length];
}
