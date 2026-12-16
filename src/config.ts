import type { OrganId, SocketIndex } from "./sim/types.ts";

export interface OrganSpec {
  id: OrganId;
  name: string;
  shortLabel: string;
  role: string;
  description: string;
  accentColor: string;
  mass: number;
  radius: number;
  restitution: number;
  socketDistance: number; // Distance from core center
  cooldownTicks: number;
  // Optional organ-specific parameters
  continuousThrust?: number;
  burstImpulse?: number;
  burstCooldownTicks?: number;
  spikeBaseDamage?: number;
  spikeSpeedScale?: number;
  spikeBonusKnockback?: number;
  bumperBlastRadius?: number;
  bumperBlastImpulse?: number;
  bumperBlastDamage?: number;
  harpoonSpeed?: number;
  harpoonRangeTicks?: number;
  harpoonTetherTicks?: number;
  harpoonRestLength?: number;
  harpoonStiffness?: number;
  harpoonDamping?: number;
  spitterGlobSpeed?: number;
  spitterGlobRadius?: number;
  spitterGlobDamage?: number;
  spitterGlobKnockback?: number;
  spitterGlobTicks?: number;
  spitterRecoilImpulse?: number;
  grinderDamagePerHit?: number;
  grinderSnareImpulse?: number;
  grinderTickCooldown?: number;
  blisterTriggerSpeed?: number;
  blisterExplosionRadius?: number;
  blisterExplosionImpulse?: number;
  blisterSelfRecoilImpulse?: number;
  blisterExplosionDamage?: number;
  blisterRegrowTicks?: number;
  chitinDamageReduction?: number;
}

export const ALLOWED_MOUNT_ANGLES_DEG = [-60, -30, 0, 30, 60, 180] as const;
export const ALLOWED_MOUNT_ANGLES_RAD = ALLOWED_MOUNT_ANGLES_DEG.map(
  (deg) => (deg * Math.PI) / 180
);

export const SOCKET_INDICES: readonly SocketIndex[] = [0, 1, 2, 3, 4, 5, 6, 7];

export const SOCKET_LABELS: Record<SocketIndex, string> = {
  0: "Front",
  1: "Front-Right",
  2: "Right",
  3: "Rear-Right",
  4: "Rear",
  5: "Rear-Left",
  6: "Left",
  7: "Front-Left",
};

export function getSocketAngleRad(socket: SocketIndex): number {
  return (socket * Math.PI) / 4; // 0 = Front (+X), clockwise by 45 deg
}

export const SIM_CONFIG = {
  // Fixed timestep & 240Hz sub-stepping
  tickRate: 60,
  dt: 1 / 60,
  substeps: 4,
  subDt: 1 / 240,
  contactIterations: 2,

  // Body & drag physics
  coreRadius: 30,
  coreMass: 10,
  coreRestitution: 0.45,
  coreMaxHp: 185,
  linearDampingRate: 1.55,   // Exponential drag rate per second (smooth abyssal water feel)
  angularDampingRate: 3.1,   // Angular water resistance per second
  maxSpeed: 560,             // px/s hard safety cap
  maxAngularSpeed: 10.5,     // rad/s hard safety cap

  // Positional slop correction (Baumgarte-style)
  positionSlop: 0.25,
  positionCorrectionPercent: 0.65,
  contactVelocityThreshold: 5,

  // Tether safety bounds
  maxTetherForce: 1550,
  maxTetherStretch: 420,

  // Core keyboard swim/steer forces (forgiving & tactile so lopsided builds remain wrestle-able)
  coreForwardForce: 2950,
  coreReverseForce: 2150,
  coreSteerTorque: 128000,
  coreAssistAngularDamp: 1.2,

  // Arena & shrinking corrosive rim
  arenaRadius: 560,
  safeRadiusStart: 520,
  safeRadiusMin: 115,
  shrinkDelayTicks: 18 * 60,     // Starts shrinking at 18s
  shrinkDurationTicks: 20 * 60,  // Shrinks over 20s
  corrosiveDps: 30,              // Rapid corrosive damage outside safeRadius
  corrosiveRimSoftWallStart: 620, // Soft inward containment force far outside arena so nobody escapes to infinity
  corrosiveRimWallStiffness: 65,
  maxMatchTicks: 65 * 60,        // Safety hard timeout (65s)

  // Hit-stop & combat juice
  heavyImpactHitStopThreshold: 210,
  heavyImpactHitStopTicks: 3,
  blisterHitStopTicks: 4,
  spikeHitStopTicks: 2,
  passiveImpactDamageThreshold: 230,
  passiveImpactDamageScale: 0.025,
  spikeContactCooldownTicks: 10,

  // Spawn geometry
  duelSpawnDistance: 210,
  ffaSpawnDistance: 270,
  testDriveArenaRadius: 230,
} as const;

export const ORGAN_SPECS: Record<OrganId, OrganSpec> = {
  JET_FLAGELLA: {
    id: "JET_FLAGELLA",
    name: "Jet Flagella",
    shortLabel: "Jet",
    role: "Propulsion & Torque",
    description: "Directional thrust nozzle. Mount off-center or angled to whip into a spinning buzzsaw. Space fires a burst.",
    accentColor: "#38bdf8",
    mass: 1.8,
    radius: 11,
    restitution: 0.4,
    socketDistance: 36,
    cooldownTicks: 0,
    continuousThrust: 2600,
    burstImpulse: 2750,
    burstCooldownTicks: 54,
  },
  BONE_SPIKE: {
    id: "BONE_SPIKE",
    name: "Bone Spike",
    shortLabel: "Spike",
    role: "Kinetic Puncture",
    description: "Serrated calcified lance. Deals velocity-scaled puncture damage and drives extra knockback along the tip.",
    accentColor: "#f8fafc",
    mass: 3.4,
    radius: 12.5,
    restitution: 0.55,
    socketDistance: 39,
    cooldownTicks: 10,
    spikeBaseDamage: 7,
    spikeSpeedScale: 0.072,
    spikeBonusKnockback: 1850,
  },
  BUMPER_SAC: {
    id: "BUMPER_SAC",
    name: "Bumper Sac",
    shortLabel: "Bumper",
    role: "Elastic Ring-Out",
    description: "Pressurized elastic bladder (e = 1.15). Passively pinballs foes; Space triggers a radial shockwave blast.",
    accentColor: "#f59e0b",
    mass: 2.8,
    radius: 13.5,
    restitution: 1.15,
    socketDistance: 37,
    cooldownTicks: 105,
    bumperBlastRadius: 155,
    bumperBlastImpulse: 4400,
    bumperBlastDamage: 8,
  },
  HARPOON_TENDRIL: {
    id: "HARPOON_TENDRIL",
    name: "Harpoon Tendril",
    shortLabel: "Harpoon",
    role: "Tether & Whip",
    description: "Fires a barbed bio-tether (J/E/Shift). Latches for 2.5s to reel targets in or whip them out of the arena.",
    accentColor: "#2dd4bf",
    mass: 2.6,
    radius: 11.5,
    restitution: 0.45,
    socketDistance: 37,
    cooldownTicks: 150,
    harpoonSpeed: 740,
    harpoonRangeTicks: 42,
    harpoonTetherTicks: 150,
    harpoonRestLength: 92,
    harpoonStiffness: 18,
    harpoonDamping: 2.8,
  },
  RECOIL_SPITTER: {
    id: "RECOIL_SPITTER",
    name: "Recoil Spitter",
    shortLabel: "Spitter",
    role: "Acid & Recoil Thrust",
    description: "Launches heavy acid globs (J/E/Shift) with equal-and-opposite Newton's 3rd law recoil. Mount rear for rocket kiting.",
    accentColor: "#a3e635",
    mass: 3.0,
    radius: 12,
    restitution: 0.45,
    socketDistance: 37,
    cooldownTicks: 38,
    spitterGlobSpeed: 560,
    spitterGlobRadius: 9,
    spitterGlobDamage: 15,
    spitterGlobKnockback: 1800,
    spitterGlobTicks: 64,
    spitterRecoilImpulse: 2200,
  },
  GRINDER_MAW: {
    id: "GRINDER_MAW",
    name: "Grinder Maw",
    shortLabel: "Maw",
    role: "Shred & Snare",
    description: "Churning mandible cluster. Continuously shreds targets in contact while applying gripping snare impulse.",
    accentColor: "#fb7185",
    mass: 4.2,
    radius: 13.5,
    restitution: 0.25,
    socketDistance: 37,
    cooldownTicks: 7,
    grinderDamagePerHit: 4.2,
    grinderSnareImpulse: 880,
    grinderTickCooldown: 7,
  },
  VOLATILE_BLISTER: {
    id: "VOLATILE_BLISTER",
    name: "Volatile Blister",
    shortLabel: "Blister",
    role: "Explosive Ring-Out",
    description: "Detonates on hard impact or manual Fire (J/E/Shift) for massive radial blast + knockback. Regrows after 6s.",
    accentColor: "#ef4444",
    mass: 2.2,
    radius: 13,
    restitution: 0.5,
    socketDistance: 37,
    cooldownTicks: 24,
    blisterTriggerSpeed: 175,
    blisterExplosionRadius: 175,
    blisterExplosionImpulse: 6100,
    blisterSelfRecoilImpulse: 2100,
    blisterExplosionDamage: 26,
    blisterRegrowTicks: 6 * 60,
  },
  CHITIN_PLATE: {
    id: "CHITIN_PLATE",
    name: "Chitin Plate",
    shortLabel: "Chitin",
    role: "Heavy Armor & Mass",
    description: "Dense calcified carapace. Greatly boosts mass and inertia while cutting incoming hits on its arc by 75%.",
    accentColor: "#94a3b8",
    mass: 7.5,
    radius: 14,
    restitution: 0.18,
    socketDistance: 36,
    cooldownTicks: 0,
    chitinDamageReduction: 0.75,
  },
};

export const ALL_ORGAN_IDS: readonly OrganId[] = [
  "JET_FLAGELLA",
  "BONE_SPIKE",
  "BUMPER_SAC",
  "HARPOON_TENDRIL",
  "RECOIL_SPITTER",
  "GRINDER_MAW",
  "VOLATILE_BLISTER",
  "CHITIN_PLATE",
];
