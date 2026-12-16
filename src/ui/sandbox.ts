import { WarbandSimulation } from '../sim/engine.ts';
import type {
  ChassisId,
  EffectId,
  FormationCol,
  FormationRow,
  RuneSocket,
  SimSnapshot,
  SquadSlot,
  TargetDirective,
  TriggerId,
  WarbandBlueprint,
} from '../sim/types.ts';

export const FACTION_PALETTE = [
  { name: 'Vermilion', hex: '#e05a47' },
  { name: 'Cobalt', hex: '#3b9eff' },
  { name: 'Emerald', hex: '#2ebd85' },
  { name: 'Ochre', hex: '#e5a93c' },
  { name: 'Violet', hex: '#a86bfa' },
  { name: 'Rose', hex: '#ec6ba8' },
] as const;

export interface PresetArchetype {
  id: string;
  name: string;
  summary: string;
  slots: Omit<SquadSlot, 'slotId'>[];
}

export const PRESET_ARCHETYPES: readonly PresetArchetype[] = [
  {
    id: 'phalanx-wardens',
    name: 'Phalanx Wardens',
    summary: 'Heavy Vanguard shield wall backed by warded Arcanists.',
    slots: [
      { row: 'FRONT', col: 'LEFT', chassis: 'VANGUARD', rune: { trigger: 'ON_FIRST_HIT', effect: 'WARD_PULSE' }, directive: 'NEAREST' },
      { row: 'FRONT', col: 'RIGHT', chassis: 'VANGUARD', rune: { trigger: 'ON_LOW_HP', effect: 'SHOCKWAVE' }, directive: 'NEAREST' },
      { row: 'BACK', col: 'LEFT', chassis: 'ARCANIST', rune: { trigger: 'ON_ENGAGE', effect: 'SIPHON_TETHER' }, directive: 'HIGHEST_MASS' },
      { row: 'BACK', col: 'RIGHT', chassis: 'ARCANIST', rune: { trigger: 'ON_EVERY_5S', effect: 'MIASMA_POOL' }, directive: 'LOWEST_HP' },
    ],
  },
  {
    id: 'backline-divers',
    name: 'Backline Divers',
    summary: 'Twin Skirmisher flankers plunging directly past frontlines.',
    slots: [
      { row: 'FRONT', col: 'CENTER', chassis: 'VANGUARD', rune: { trigger: 'ON_ENGAGE', effect: 'SHOCKWAVE' }, directive: 'NEAREST' },
      { row: 'MID', col: 'LEFT', chassis: 'SKIRMISHER', rune: { trigger: 'ON_FIRST_HIT', effect: 'SIPHON_TETHER' }, directive: 'BACKLINE' },
      { row: 'MID', col: 'RIGHT', chassis: 'SKIRMISHER', rune: { trigger: 'ON_LOW_HP', effect: 'WARD_PULSE' }, directive: 'BACKLINE' },
      { row: 'BACK', col: 'CENTER', chassis: 'SKIRMISHER', rune: { trigger: 'ON_DEATH', effect: 'SPAWN_MINIONS' }, directive: 'LOWEST_HP' },
    ],
  },
  {
    id: 'arcane-artillery',
    name: 'Arcane Artillery',
    summary: 'Triple Arcanist firing line with shockwave peel.',
    slots: [
      { row: 'FRONT', col: 'CENTER', chassis: 'VANGUARD', rune: { trigger: 'ON_LOW_HP', effect: 'WARD_PULSE' }, directive: 'HIGHEST_MASS' },
      { row: 'BACK', col: 'LEFT', chassis: 'ARCANIST', rune: { trigger: 'ON_FIRST_HIT', effect: 'SHOCKWAVE' }, directive: 'NEAREST' },
      { row: 'BACK', col: 'CENTER', chassis: 'ARCANIST', rune: { trigger: 'ON_EVERY_5S', effect: 'SIPHON_TETHER' }, directive: 'LOWEST_HP' },
      { row: 'BACK', col: 'RIGHT', chassis: 'ARCANIST', rune: { trigger: 'ON_ENGAGE', effect: 'MIASMA_POOL' }, directive: 'HIGHEST_MASS' },
    ],
  },
  {
    id: 'miasma-attrition',
    name: 'Miasma Attrition',
    summary: 'Layered hazard pools and death-triggered area denial.',
    slots: [
      { row: 'FRONT', col: 'LEFT', chassis: 'VANGUARD', rune: { trigger: 'ON_DEATH', effect: 'MIASMA_POOL' }, directive: 'NEAREST' },
      { row: 'FRONT', col: 'RIGHT', chassis: 'VANGUARD', rune: { trigger: 'ON_ENGAGE', effect: 'MIASMA_POOL' }, directive: 'HIGHEST_MASS' },
      { row: 'MID', col: 'CENTER', chassis: 'SKIRMISHER', rune: { trigger: 'ON_DEATH', effect: 'SHOCKWAVE' }, directive: 'NEAREST' },
      { row: 'BACK', col: 'CENTER', chassis: 'ARCANIST', rune: { trigger: 'ON_EVERY_5S', effect: 'WARD_PULSE' }, directive: 'LOWEST_HP' },
    ],
  },
  {
    id: 'swarm-brood',
    name: 'Swarm Brood',
    summary: 'Relentless swarmling spawns saturating single-target fire.',
    slots: [
      { row: 'FRONT', col: 'CENTER', chassis: 'VANGUARD', rune: { trigger: 'ON_FIRST_HIT', effect: 'SPAWN_MINIONS' }, directive: 'NEAREST' },
      { row: 'MID', col: 'LEFT', chassis: 'SKIRMISHER', rune: { trigger: 'ON_DEATH', effect: 'SPAWN_MINIONS' }, directive: 'BACKLINE' },
      { row: 'MID', col: 'RIGHT', chassis: 'ARCANIST', rune: { trigger: 'ON_EVERY_5S', effect: 'SPAWN_MINIONS' }, directive: 'LOWEST_HP' },
      { row: 'BACK', col: 'CENTER', chassis: 'ARCANIST', rune: { trigger: 'ON_LOW_HP', effect: 'WARD_PULSE' }, directive: 'NEAREST' },
    ],
  },
  {
    id: 'siphon-bruisers',
    name: 'Siphon Bruisers',
    summary: 'Self-sustaining frontline draining enemy mobility and health.',
    slots: [
      { row: 'FRONT', col: 'LEFT', chassis: 'VANGUARD', rune: { trigger: 'ON_ENGAGE', effect: 'SIPHON_TETHER' }, directive: 'HIGHEST_MASS' },
      { row: 'FRONT', col: 'CENTER', chassis: 'VANGUARD', rune: { trigger: 'ON_EVERY_5S', effect: 'WARD_PULSE' }, directive: 'NEAREST' },
      { row: 'FRONT', col: 'RIGHT', chassis: 'VANGUARD', rune: { trigger: 'ON_LOW_HP', effect: 'SIPHON_TETHER' }, directive: 'LOWEST_HP' },
      { row: 'MID', col: 'CENTER', chassis: 'SKIRMISHER', rune: { trigger: 'ON_FIRST_HIT', effect: 'MIASMA_POOL' }, directive: 'BACKLINE' },
    ],
  },
];

export function makeSlotId(row: FormationRow, col: FormationCol): string {
  return `${row}_${col}`;
}

export function createWarbandFromPreset(
  id: string,
  name: string,
  color: string,
  preset: PresetArchetype,
): WarbandBlueprint {
  return {
    id,
    name,
    color,
    slots: preset.slots.map((s) => ({
      ...s,
      slotId: makeSlotId(s.row, s.col),
      rune: s.rune ? { ...s.rune } : null,
    })),
  };
}

export function createInitialWarbands(): WarbandBlueprint[] {
  return [
    createWarbandFromPreset('wb-1', 'Iron Vanguard', FACTION_PALETTE[0].hex, PRESET_ARCHETYPES[0]),
    createWarbandFromPreset('wb-2', 'Azure Flanking', FACTION_PALETTE[1].hex, PRESET_ARCHETYPES[1]),
    createWarbandFromPreset('wb-3', 'Verdant Arcana', FACTION_PALETTE[2].hex, PRESET_ARCHETYPES[2]),
  ];
}

export function createDefaultSlot(row: FormationRow, col: FormationCol): SquadSlot {
  const defaultChassis: ChassisId =
    row === 'FRONT' ? 'VANGUARD' : row === 'MID' ? 'SKIRMISHER' : 'ARCANIST';
  return {
    slotId: makeSlotId(row, col),
    row,
    col,
    chassis: defaultChassis,
    rune: { trigger: 'ON_ENGAGE', effect: 'SHOCKWAVE' },
    directive: 'NEAREST',
  };
}

export function applySlotMutation(
  warband: WarbandBlueprint,
  row: FormationRow,
  col: FormationCol,
  patch: Partial<{
    chassis: ChassisId;
    rune: RuneSocket | null;
    directive: TargetDirective;
  }>,
): WarbandBlueprint {
  const slotId = makeSlotId(row, col);
  return {
    ...warband,
    slots: warband.slots.map((slot) =>
      slot.slotId === slotId
        ? {
            ...slot,
            ...patch,
          }
        : slot,
    ),
  };
}

export function toggleGridSlot(
  warband: WarbandBlueprint,
  row: FormationRow,
  col: FormationCol,
): { warband: WarbandBlueprint; activeSlotId: string | null } {
  const slotId = makeSlotId(row, col);
  const exists = warband.slots.some((s) => s.slotId === slotId);

  if (exists) {
    // Phase 1 rule: maintain 3 to 5 active slots
    if (warband.slots.length <= 3) {
      return { warband, activeSlotId: slotId };
    }
    const nextSlots = warband.slots.filter((s) => s.slotId !== slotId);
    return {
      warband: { ...warband, slots: nextSlots },
      activeSlotId: nextSlots[0]?.slotId ?? null,
    };
  }

  if (warband.slots.length >= 5) {
    return { warband, activeSlotId: warband.slots[0]?.slotId ?? null };
  }

  const created = createDefaultSlot(row, col);
  return {
    warband: { ...warband, slots: [...warband.slots, created] },
    activeSlotId: created.slotId,
  };
}

export const CHASSIS_LABELS: Record<ChassisId, string> = {
  VANGUARD: 'Vanguard',
  SKIRMISHER: 'Skirmisher (×2)',
  ARCANIST: 'Arcanist',
};

export const TRIGGER_LABELS: Record<TriggerId, string> = {
  ON_ENGAGE: 'On Engage (1.8×)',
  ON_FIRST_HIT: 'On First Hit (2.0×)',
  ON_LOW_HP: 'On Low HP <40% (2.5×)',
  ON_DEATH: 'On Death (2.5×)',
  ON_EVERY_5S: 'Every 5s (0.8×)',
};

export const EFFECT_LABELS: Record<EffectId, string> = {
  SPAWN_MINIONS: 'Spawn Minions',
  SHOCKWAVE: 'Shockwave',
  MIASMA_POOL: 'Miasma Pool',
  SIPHON_TETHER: 'Siphon Tether',
  WARD_PULSE: 'Ward Pulse',
  ACID_BILE: 'Acid Bile',
  SOUL_SHACKLE: 'Soul Shackle',
  ARC_TESLA: 'Arc Tesla',
};

export const DIRECTIVE_LABELS: Record<TargetDirective, string> = {
  NEAREST: 'Nearest',
  HIGHEST_MASS: 'Giant-Slayer',
  LOWEST_HP: 'Finisher',
  BACKLINE: 'Flanker',
};

export type PlaybackSpeed = 1 | 2 | 4;

/**
 * Stateful Sandbox Simulation Controller bridging WarbandSimulation to UI/Canvas.
 */
export class SandboxController {
  private sim: WarbandSimulation;
  private blueprints: WarbandBlueprint[];
  private seed: number;

  constructor(blueprints: WarbandBlueprint[], seed: number) {
    this.blueprints = blueprints;
    this.seed = seed;
    this.sim = new WarbandSimulation(this.blueprints, this.seed);
  }

  public reset(blueprints: WarbandBlueprint[], seed: number): SimSnapshot {
    this.blueprints = blueprints;
    this.seed = seed;
    this.sim = new WarbandSimulation(this.blueprints, this.seed);
    return this.sim.getSnapshot();
  }

  public step(count = 1): SimSnapshot {
    for (let i = 0; i < count; i++) {
      if (this.sim.isFinished()) break;
      this.sim.step();
    }
    return this.sim.getSnapshot();
  }

  public isFinished(): boolean {
    return this.sim.isFinished();
  }

  public getSnapshot(): SimSnapshot {
    return this.sim.getSnapshot();
  }
}
