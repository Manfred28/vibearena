import { CONFIG } from '../config.ts';
import { hashSnapshot, WarbandSimulation } from '../sim/engine.ts';
import { createRng, type SeededRng } from '../sim/prng.ts';
import {
  ALL_CHASSIS,
  ALL_COLS,
  ALL_DIRECTIVES,
  ALL_EFFECTS,
  ALL_ROWS,
  ALL_TRIGGERS,
  type ChassisId,
  type EffectId,
  type FormationCol,
  type FormationRow,
  type SquadSlot,
  type TargetDirective,
  type TriggerId,
  type WarbandBlueprint,
} from '../sim/types.ts';

const COLORS = ['#e05a47', '#3b9eff', '#2ebd85', '#e5a93c'];

function cloneBlueprint(bp: WarbandBlueprint, id: string, color: string): WarbandBlueprint {
  return {
    id,
    name: bp.name,
    color,
    slots: bp.slots.map((s) => ({
      ...s,
      rune: s.rune ? { ...s.rune } : null,
    })),
  };
}

function makeSlot(
  row: FormationRow,
  col: FormationCol,
  chassis: ChassisId,
  trigger: TriggerId,
  effect: EffectId,
  directive: TargetDirective,
): SquadSlot {
  return {
    slotId: `${row}_${col}`,
    row,
    col,
    chassis,
    rune: { trigger, effect },
    directive,
  };
}

function createRandomWarband(rng: SeededRng, id: string, slotCount: number): WarbandBlueprint {
  const allCells: Array<{ row: FormationRow; col: FormationCol }> = [];
  for (const row of ALL_ROWS) {
    for (const col of ALL_COLS) {
      allCells.push({ row, col });
    }
  }
  // Fisher-Yates shuffle via seeded PRNG
  for (let i = allCells.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    const tmp = allCells[i];
    allCells[i] = allCells[j];
    allCells[j] = tmp;
  }

  const chosen = allCells.slice(0, slotCount);
  const slots: SquadSlot[] = chosen.map(({ row, col }) =>
    makeSlot(
      row,
      col,
      rng.pick(ALL_CHASSIS),
      rng.pick(ALL_TRIGGERS),
      rng.pick(ALL_EFFECTS),
      rng.pick(ALL_DIRECTIVES),
    ),
  );

  return {
    id,
    name: id,
    color: COLORS[0],
    slots,
  };
}

function buildArchetypeLibrary(): WarbandBlueprint[] {
  return [
    {
      id: 'arch-shield-wall',
      name: 'Shield Wall',
      color: COLORS[0],
      slots: [
        makeSlot('FRONT', 'LEFT', 'VANGUARD', 'ON_FIRST_HIT', 'WARD_PULSE', 'NEAREST'),
        makeSlot('FRONT', 'CENTER', 'VANGUARD', 'ON_LOW_HP', 'SHOCKWAVE', 'HIGHEST_MASS'),
        makeSlot('FRONT', 'RIGHT', 'VANGUARD', 'ON_ENGAGE', 'WARD_PULSE', 'NEAREST'),
        makeSlot('BACK', 'CENTER', 'ARCANIST', 'ON_EVERY_5S', 'SIPHON_TETHER', 'HIGHEST_MASS'),
      ],
    },
    {
      id: 'arch-arcane-volley',
      name: 'Arcane Volley',
      color: COLORS[1],
      slots: [
        makeSlot('FRONT', 'CENTER', 'VANGUARD', 'ON_LOW_HP', 'WARD_PULSE', 'NEAREST'),
        makeSlot('BACK', 'LEFT', 'ARCANIST', 'ON_ENGAGE', 'MIASMA_POOL', 'HIGHEST_MASS'),
        makeSlot('BACK', 'CENTER', 'ARCANIST', 'ON_EVERY_5S', 'SIPHON_TETHER', 'LOWEST_HP'),
        makeSlot('BACK', 'RIGHT', 'ARCANIST', 'ON_FIRST_HIT', 'SHOCKWAVE', 'NEAREST'),
      ],
    },
    {
      id: 'arch-pure-arcanists',
      name: 'Pure Arcanists',
      color: COLORS[2],
      slots: [
        makeSlot('MID', 'LEFT', 'ARCANIST', 'ON_FIRST_HIT', 'SHOCKWAVE', 'NEAREST'),
        makeSlot('MID', 'RIGHT', 'ARCANIST', 'ON_ENGAGE', 'WARD_PULSE', 'HIGHEST_MASS'),
        makeSlot('BACK', 'LEFT', 'ARCANIST', 'ON_EVERY_5S', 'MIASMA_POOL', 'LOWEST_HP'),
        makeSlot('BACK', 'RIGHT', 'ARCANIST', 'ON_LOW_HP', 'SIPHON_TETHER', 'BACKLINE'),
      ],
    },
    {
      id: 'arch-assassin-dive',
      name: 'Assassin Dive',
      color: COLORS[3],
      slots: [
        makeSlot('FRONT', 'LEFT', 'SKIRMISHER', 'ON_ENGAGE', 'SIPHON_TETHER', 'BACKLINE'),
        makeSlot('FRONT', 'RIGHT', 'SKIRMISHER', 'ON_FIRST_HIT', 'WARD_PULSE', 'BACKLINE'),
        makeSlot('MID', 'LEFT', 'SKIRMISHER', 'ON_LOW_HP', 'SHOCKWAVE', 'LOWEST_HP'),
        makeSlot('MID', 'RIGHT', 'SKIRMISHER', 'ON_DEATH', 'SPAWN_MINIONS', 'BACKLINE'),
      ],
    },
    {
      id: 'arch-vanguard-miasma',
      name: 'Vanguard Miasma',
      color: COLORS[0],
      slots: [
        makeSlot('FRONT', 'LEFT', 'VANGUARD', 'ON_ENGAGE', 'MIASMA_POOL', 'NEAREST'),
        makeSlot('FRONT', 'RIGHT', 'VANGUARD', 'ON_DEATH', 'MIASMA_POOL', 'NEAREST'),
        makeSlot('MID', 'LEFT', 'VANGUARD', 'ON_FIRST_HIT', 'SIPHON_TETHER', 'HIGHEST_MASS'),
        makeSlot('MID', 'RIGHT', 'VANGUARD', 'ON_LOW_HP', 'SHOCKWAVE', 'LOWEST_HP'),
      ],
    },
    {
      id: 'arch-shock-phalanx',
      name: 'Shock Phalanx',
      color: COLORS[1],
      slots: [
        makeSlot('FRONT', 'LEFT', 'VANGUARD', 'ON_FIRST_HIT', 'SHOCKWAVE', 'NEAREST'),
        makeSlot('FRONT', 'RIGHT', 'VANGUARD', 'ON_LOW_HP', 'SHOCKWAVE', 'NEAREST'),
        makeSlot('MID', 'CENTER', 'SKIRMISHER', 'ON_ENGAGE', 'MIASMA_POOL', 'LOWEST_HP'),
        makeSlot('BACK', 'CENTER', 'ARCANIST', 'ON_EVERY_5S', 'WARD_PULSE', 'HIGHEST_MASS'),
      ],
    },
    {
      id: 'arch-swarm-horde',
      name: 'Swarm Horde',
      color: COLORS[2],
      slots: [
        makeSlot('FRONT', 'CENTER', 'VANGUARD', 'ON_FIRST_HIT', 'SPAWN_MINIONS', 'NEAREST'),
        makeSlot('MID', 'LEFT', 'SKIRMISHER', 'ON_DEATH', 'SPAWN_MINIONS', 'NEAREST'),
        makeSlot('MID', 'RIGHT', 'ARCANIST', 'ON_EVERY_5S', 'SPAWN_MINIONS', 'LOWEST_HP'),
        makeSlot('BACK', 'CENTER', 'ARCANIST', 'ON_LOW_HP', 'WARD_PULSE', 'HIGHEST_MASS'),
      ],
    },
    {
      id: 'arch-siphon-drain',
      name: 'Siphon Drain',
      color: COLORS[3],
      slots: [
        makeSlot('FRONT', 'LEFT', 'VANGUARD', 'ON_ENGAGE', 'SIPHON_TETHER', 'HIGHEST_MASS'),
        makeSlot('FRONT', 'RIGHT', 'VANGUARD', 'ON_LOW_HP', 'SIPHON_TETHER', 'NEAREST'),
        makeSlot('MID', 'CENTER', 'ARCANIST', 'ON_EVERY_5S', 'SIPHON_TETHER', 'LOWEST_HP'),
        makeSlot('BACK', 'CENTER', 'ARCANIST', 'ON_FIRST_HIT', 'WARD_PULSE', 'HIGHEST_MASS'),
      ],
    },
    {
      id: 'arch-skirmish-miasma',
      name: 'Skirmish Miasma',
      color: COLORS[0],
      slots: [
        makeSlot('FRONT', 'LEFT', 'SKIRMISHER', 'ON_DEATH', 'MIASMA_POOL', 'NEAREST'),
        makeSlot('FRONT', 'RIGHT', 'SKIRMISHER', 'ON_ENGAGE', 'MIASMA_POOL', 'BACKLINE'),
        makeSlot('MID', 'LEFT', 'VANGUARD', 'ON_LOW_HP', 'WARD_PULSE', 'NEAREST'),
        makeSlot('BACK', 'RIGHT', 'ARCANIST', 'ON_FIRST_HIT', 'SHOCKWAVE', 'LOWEST_HP'),
      ],
    },
    {
      id: 'arch-warded-divers',
      name: 'Warded Divers',
      color: COLORS[1],
      slots: [
        makeSlot('FRONT', 'CENTER', 'VANGUARD', 'ON_ENGAGE', 'WARD_PULSE', 'NEAREST'),
        makeSlot('MID', 'LEFT', 'SKIRMISHER', 'ON_FIRST_HIT', 'WARD_PULSE', 'BACKLINE'),
        makeSlot('MID', 'RIGHT', 'SKIRMISHER', 'ON_LOW_HP', 'SIPHON_TETHER', 'BACKLINE'),
        makeSlot('BACK', 'CENTER', 'SKIRMISHER', 'ON_DEATH', 'SHOCKWAVE', 'LOWEST_HP'),
      ],
    },
    {
      id: 'arch-anti-swarm-aoe',
      name: 'Anti-Swarm AoE',
      color: COLORS[2],
      slots: [
        makeSlot('FRONT', 'LEFT', 'VANGUARD', 'ON_ENGAGE', 'SHOCKWAVE', 'NEAREST'),
        makeSlot('FRONT', 'RIGHT', 'VANGUARD', 'ON_FIRST_HIT', 'MIASMA_POOL', 'NEAREST'),
        makeSlot('MID', 'CENTER', 'ARCANIST', 'ON_LOW_HP', 'SHOCKWAVE', 'NEAREST'),
        makeSlot('BACK', 'CENTER', 'ARCANIST', 'ON_EVERY_5S', 'MIASMA_POOL', 'LOWEST_HP'),
      ],
    },
    {
      id: 'arch-anti-tank-kite',
      name: 'Anti-Tank Kite',
      color: COLORS[3],
      slots: [
        makeSlot('MID', 'LEFT', 'ARCANIST', 'ON_ENGAGE', 'SIPHON_TETHER', 'HIGHEST_MASS'),
        makeSlot('MID', 'RIGHT', 'ARCANIST', 'ON_FIRST_HIT', 'MIASMA_POOL', 'HIGHEST_MASS'),
        makeSlot('BACK', 'LEFT', 'ARCANIST', 'ON_EVERY_5S', 'MIASMA_POOL', 'HIGHEST_MASS'),
        makeSlot('BACK', 'RIGHT', 'SKIRMISHER', 'ON_LOW_HP', 'SHOCKWAVE', 'HIGHEST_MASS'),
      ],
    },
    {
      id: 'arch-death-bombers',
      name: 'Death Bombers',
      color: COLORS[0],
      slots: [
        makeSlot('FRONT', 'LEFT', 'SKIRMISHER', 'ON_DEATH', 'SHOCKWAVE', 'NEAREST'),
        makeSlot('FRONT', 'RIGHT', 'SKIRMISHER', 'ON_DEATH', 'MIASMA_POOL', 'NEAREST'),
        makeSlot('MID', 'LEFT', 'VANGUARD', 'ON_DEATH', 'WARD_PULSE', 'NEAREST'),
        makeSlot('BACK', 'RIGHT', 'ARCANIST', 'ON_LOW_HP', 'SPAWN_MINIONS', 'LOWEST_HP'),
      ],
    },
    {
      id: 'arch-iron-juggernauts',
      name: 'Iron Juggernauts',
      color: COLORS[1],
      slots: [
        makeSlot('FRONT', 'LEFT', 'VANGUARD', 'ON_FIRST_HIT', 'WARD_PULSE', 'NEAREST'),
        makeSlot('FRONT', 'CENTER', 'VANGUARD', 'ON_EVERY_5S', 'WARD_PULSE', 'HIGHEST_MASS'),
        makeSlot('FRONT', 'RIGHT', 'VANGUARD', 'ON_LOW_HP', 'SIPHON_TETHER', 'LOWEST_HP'),
        makeSlot('MID', 'CENTER', 'VANGUARD', 'ON_DEATH', 'SHOCKWAVE', 'NEAREST'),
      ],
    },
    {
      id: 'arch-flank-swarm',
      name: 'Flank Swarm',
      color: COLORS[2],
      slots: [
        makeSlot('FRONT', 'LEFT', 'SKIRMISHER', 'ON_FIRST_HIT', 'SPAWN_MINIONS', 'BACKLINE'),
        makeSlot('FRONT', 'RIGHT', 'SKIRMISHER', 'ON_ENGAGE', 'SPAWN_MINIONS', 'BACKLINE'),
        makeSlot('MID', 'LEFT', 'SKIRMISHER', 'ON_LOW_HP', 'WARD_PULSE', 'LOWEST_HP'),
        makeSlot('BACK', 'RIGHT', 'ARCANIST', 'ON_DEATH', 'SIPHON_TETHER', 'HIGHEST_MASS'),
      ],
    },
    {
      id: 'arch-sniper-bastion',
      name: 'Sniper Bastion',
      color: COLORS[3],
      slots: [
        makeSlot('FRONT', 'LEFT', 'VANGUARD', 'ON_ENGAGE', 'WARD_PULSE', 'NEAREST'),
        makeSlot('FRONT', 'RIGHT', 'VANGUARD', 'ON_FIRST_HIT', 'SHOCKWAVE', 'NEAREST'),
        makeSlot('BACK', 'LEFT', 'ARCANIST', 'ON_LOW_HP', 'SIPHON_TETHER', 'BACKLINE'),
        makeSlot('BACK', 'RIGHT', 'ARCANIST', 'ON_EVERY_5S', 'SPAWN_MINIONS', 'BACKLINE'),
      ],
    },
  ];
}

function eval1v1WinRate(a: WarbandBlueprint, b: WarbandBlueprint, seeds: number, baseSeed: number): number {
  let aWins = 0;
  for (let i = 0; i < seeds; i++) {
    const swap = i % 2 === 1;
    const wbA = cloneBlueprint(a, 'A', COLORS[0]);
    const wbB = cloneBlueprint(b, 'B', COLORS[1]);
    const pair = swap ? [wbB, wbA] : [wbA, wbB];
    const sim = new WarbandSimulation(pair, baseSeed + i * 31);
    const snap = sim.runToCompletion();
    if (snap.winnerWarbandId === 'A') {
      aWins += 1;
    }
  }
  return aWins / seeds;
}

function eval4WayScore(
  lobby: readonly WarbandBlueprint[],
  seeds: number,
  baseSeed: number,
): number[] {
  const wins = lobby.map(() => 0);
  for (let i = 0; i < seeds; i++) {
    // Rotate wedge slots deterministically per seed so position bias cancels out
    const rotated = lobby.map((bp, idx) =>
      cloneBlueprint(bp, `W${idx}`, COLORS[idx % COLORS.length]),
    );
    const shift = i % lobby.length;
    const ordered = [...rotated.slice(shift), ...rotated.slice(0, shift)];
    const sim = new WarbandSimulation(ordered, baseSeed + i * 97);
    const snap = sim.runToCompletion();
    if (snap.winnerWarbandId) {
      const winnerIdx = Number.parseInt(snap.winnerWarbandId.slice(1), 10);
      if (!Number.isNaN(winnerIdx)) {
        wins[winnerIdx] += 1;
      }
    }
  }
  return wins.map((w) => w / seeds);
}

function runBalanceSuite(): void {
  const bcfg = CONFIG.balance;
  const masterRng = createRng(202601);

  console.log('==============================================================');
  console.log('  WARBAND AUTO-BATTLER — PHASE 1 HEADLESS BALANCE SUITE');
  console.log('==============================================================\n');

  // -------------------------------------------------------------------------
  // GATE 1: Individual Rune Win Rate (400 Four-Way Random Sweep)
  // -------------------------------------------------------------------------
  const triggerApps: Record<TriggerId, number> = {
    ON_ENGAGE: 0,
    ON_FIRST_HIT: 0,
    ON_LOW_HP: 0,
    ON_DEATH: 0,
    ON_EVERY_5S: 0,
  };
  const triggerWins: Record<TriggerId, number> = {
    ON_ENGAGE: 0,
    ON_FIRST_HIT: 0,
    ON_LOW_HP: 0,
    ON_DEATH: 0,
    ON_EVERY_5S: 0,
  };
  const effectApps: Record<EffectId, number> = {
    SPAWN_MINIONS: 0,
    SHOCKWAVE: 0,
    MIASMA_POOL: 0,
    SIPHON_TETHER: 0,
    WARD_PULSE: 0,
  };
  const effectWins: Record<EffectId, number> = {
    SPAWN_MINIONS: 0,
    SHOCKWAVE: 0,
    MIASMA_POOL: 0,
    SIPHON_TETHER: 0,
    WARD_PULSE: 0,
  };
  const chassisApps: Record<ChassisId, number> = { VANGUARD: 0, SKIRMISHER: 0, ARCANIST: 0 };
  const chassisWins: Record<ChassisId, number> = { VANGUARD: 0, SKIRMISHER: 0, ARCANIST: 0 };

  let totalTicks = 0;
  let globalPeakUnits = 0;

  for (let m = 0; m < bcfg.sweepMatchCount; m++) {
    const warbands: WarbandBlueprint[] = [];
    for (let w = 0; w < bcfg.sweepWarbandCount; w++) {
      warbands.push(createRandomWarband(masterRng, `wb_${m}_${w}`, bcfg.sweepSlotCount));
    }
    const sim = new WarbandSimulation(warbands, 1000 + m * 17);
    const snap = sim.runToCompletion();
    totalTicks += snap.tick;
    if (snap.peakUnitCount > globalPeakUnits) {
      globalPeakUnits = snap.peakUnitCount;
    }

    for (const wb of warbands) {
      const won = snap.winnerWarbandId === wb.id ? 1 : 0;
      for (const slot of wb.slots) {
        chassisApps[slot.chassis] += 1;
        chassisWins[slot.chassis] += won;
        if (slot.rune) {
          triggerApps[slot.rune.trigger] += 1;
          triggerWins[slot.rune.trigger] += won;
          effectApps[slot.rune.effect] += 1;
          effectWins[slot.rune.effect] += won;
        }
      }
    }
  }

  let gate1Pass = true;
  console.log(`[Gate 1] 4-Way Random Sweep (${bcfg.sweepMatchCount} matches, 4 warbands × 4 slots)`);
  console.log('  Triggers (target 15.0% – 35.0%):');
  for (const tr of ALL_TRIGGERS) {
    const wr = triggerWins[tr] / Math.max(1, triggerApps[tr]);
    const ok = wr >= bcfg.minRuneWinRate && wr <= bcfg.maxRuneWinRate;
    if (!ok) gate1Pass = false;
    console.log(
      `    ${tr.padEnd(14)} ${(wr * 100).toFixed(1).padStart(5)}%  (n=${triggerApps[tr]})  ${ok ? 'OK' : 'FLAG'}`,
    );
  }
  console.log('  Effects (target 15.0% – 35.0%):');
  for (const ef of ALL_EFFECTS) {
    const wr = effectWins[ef] / Math.max(1, effectApps[ef]);
    const ok = wr >= bcfg.minRuneWinRate && wr <= bcfg.maxRuneWinRate;
    if (!ok) gate1Pass = false;
    console.log(
      `    ${ef.padEnd(14)} ${(wr * 100).toFixed(1).padStart(5)}%  (n=${effectApps[ef]})  ${ok ? 'OK' : 'FLAG'}`,
    );
  }
  console.log('  Chassis telemetry (reference):');
  for (const ch of ALL_CHASSIS) {
    const wr = chassisWins[ch] / Math.max(1, chassisApps[ch]);
    console.log(`    ${ch.padEnd(14)} ${(wr * 100).toFixed(1).padStart(5)}%  (n=${chassisApps[ch]})`);
  }
  console.log(`  => Gate 1: ${gate1Pass ? 'PASS' : 'FAIL'}\n`);

  // -------------------------------------------------------------------------
  // GATE 2: Predator Check (Top 10% builds each have >=2 counters beating >=65%)
  // -------------------------------------------------------------------------
  const archetypes = buildArchetypeLibrary();
  const nArch = archetypes.length;
  const pairwise: number[][] = Array.from({ length: nArch }, () => Array(nArch).fill(0.5));

  for (let i = 0; i < nArch; i++) {
    for (let j = i + 1; j < nArch; j++) {
      const wr = eval1v1WinRate(archetypes[i], archetypes[j], bcfg.predatorEvalSeeds, 5000 + i * 100 + j);
      pairwise[i][j] = wr;
      pairwise[j][i] = 1 - wr;
    }
  }

  const ranked = archetypes
    .map((bp, idx) => {
      const avgWr = pairwise[idx].reduce((acc, v, j) => (j === idx ? acc : acc + v), 0) / (nArch - 1);
      return { bp, idx, avgWr };
    })
    .sort((a, b) => b.avgWr - a.avgWr);

  const topCount = Math.max(2, Math.ceil(nArch * bcfg.predatorTopFraction));
  const topBuilds = ranked.slice(0, topCount);

  let gate2Pass = true;
  console.log(`[Gate 2] Predator Check (top ${topCount} of ${nArch} equal-slot builds, >=${bcfg.predatorRequiredCounters} counters @ >=65%)`);
  for (const top of topBuilds) {
    const counters: Array<{ name: string; wr: number }> = [];
    for (let j = 0; j < nArch; j++) {
      if (j === top.idx) continue;
      const counterWr = pairwise[j][top.idx];
      if (counterWr >= bcfg.predatorCounterWinRate) {
        counters.push({ name: archetypes[j].name, wr: counterWr });
      }
    }
    counters.sort((a, b) => b.wr - a.wr);
    const ok = counters.length >= bcfg.predatorRequiredCounters;
    if (!ok) gate2Pass = false;
    const summary = counters
      .slice(0, 3)
      .map((c) => `${c.name} (${(c.wr * 100).toFixed(0)}%)`)
      .join(', ');
    console.log(
      `    ${top.bp.name.padEnd(18)} avg=${(top.avgWr * 100).toFixed(1)}%  counters=${counters.length} [${summary || 'none'}]  ${ok ? 'OK' : 'FAIL'}`,
    );
  }
  console.log(`  => Gate 2: ${gate2Pass ? 'PASS' : 'FAIL'}\n`);

  // -------------------------------------------------------------------------
  // GATE 3: 1-Round Pivot Recovery (matchups < 25% recover to >= 45% via 1–2 rune/directive swaps)
  // -------------------------------------------------------------------------
  const badMatchups: Array<{ loserIdx: number; winnerIdx: number; baseWr: number }> = [];
  for (let i = 0; i < nArch; i++) {
    for (let j = 0; j < nArch; j++) {
      if (i === j) continue;
      if (pairwise[i][j] < bcfg.pivotBadMatchupThreshold) {
        badMatchups.push({ loserIdx: i, winnerIdx: j, baseWr: pairwise[i][j] });
      }
    }
  }
  // Deterministically inspect up to 12 worst lopsided matchups (including the most extreme ones)
  badMatchups.sort((a, b) => a.baseWr - b.baseWr);
  const inspectedMatchups = badMatchups.slice(0, 12);

  const pivotRng = createRng(99103);
  let gate3Pass = true;
  let recoveredCount = 0;

  console.log(`[Gate 3] 1-Round Pivot Recovery (${inspectedMatchups.length} lopsided matchups <25% inspected of ${badMatchups.length} found)`);
  for (const m of inspectedMatchups) {
    const loser = archetypes[m.loserIdx];
    const winner = archetypes[m.winnerIdx];
    let bestPivotWr = m.baseWr;
    let recovered = false;

    // Try targeted tactical pivots (swapping 1 or 2 slots' rune/directive)
    const candidateTactics: Array<{ trigger: TriggerId; effect: EffectId; directive: TargetDirective }> = [
      { trigger: 'ON_ENGAGE', effect: 'SHOCKWAVE', directive: 'NEAREST' },
      { trigger: 'ON_FIRST_HIT', effect: 'WARD_PULSE', directive: 'LOWEST_HP' },
      { trigger: 'ON_LOW_HP', effect: 'MIASMA_POOL', directive: 'NEAREST' },
      { trigger: 'ON_ENGAGE', effect: 'SIPHON_TETHER', directive: 'HIGHEST_MASS' },
      { trigger: 'ON_DEATH', effect: 'MIASMA_POOL', directive: 'BACKLINE' },
      { trigger: 'ON_FIRST_HIT', effect: 'SPAWN_MINIONS', directive: 'BACKLINE' },
      { trigger: 'ON_LOW_HP', effect: 'WARD_PULSE', directive: 'BACKLINE' },
      { trigger: 'ON_ENGAGE', effect: 'MIASMA_POOL', directive: 'LOWEST_HP' },
      { trigger: 'ON_FIRST_HIT', effect: 'SHOCKWAVE', directive: 'BACKLINE' },
      { trigger: 'ON_EVERY_5S', effect: 'WARD_PULSE', directive: 'LOWEST_HP' },
      { trigger: 'ON_DEATH', effect: 'SHOCKWAVE', directive: 'NEAREST' },
      { trigger: 'ON_LOW_HP', effect: 'SIPHON_TETHER', directive: 'HIGHEST_MASS' },
    ];

    const attempts: WarbandBlueprint[] = [];

    // 1-slot and 2-slot systematic tactical pivots
    for (let t = 0; t < candidateTactics.length; t++) {
      const tac = candidateTactics[t];
      const mod1 = cloneBlueprint(loser, loser.id, loser.color);
      const sA = t % mod1.slots.length;
      const sB = (t + 1) % mod1.slots.length;
      mod1.slots[sA].rune = { trigger: tac.trigger, effect: tac.effect };
      mod1.slots[sA].directive = tac.directive;
      mod1.slots[sB].rune = { trigger: tac.trigger, effect: tac.effect };
      mod1.slots[sB].directive = tac.directive;
      attempts.push(mod1);
    }
    // Plus 28 seeded random 2-slot rune+directive mutations
    for (let r = 0; r < 28; r++) {
      const mod = cloneBlueprint(loser, loser.id, loser.color);
      const s1 = pivotRng.int(0, mod.slots.length - 1);
      const s2 = (s1 + pivotRng.int(1, mod.slots.length - 1)) % mod.slots.length;
      for (const sIdx of [s1, s2]) {
        mod.slots[sIdx].rune = {
          trigger: pivotRng.pick(ALL_TRIGGERS),
          effect: pivotRng.pick(ALL_EFFECTS),
        };
        mod.slots[sIdx].directive = pivotRng.pick(ALL_DIRECTIVES);
      }
      attempts.push(mod);
    }

    for (let aIdx = 0; aIdx < attempts.length; aIdx++) {
      const wr = eval1v1WinRate(attempts[aIdx], winner, bcfg.pivotEvalSeeds, 12000 + m.loserIdx * 50 + aIdx);
      if (wr > bestPivotWr) bestPivotWr = wr;
      if (wr >= bcfg.pivotTargetRecoveryWinRate) {
        recovered = true;
        break;
      }
    }

    if (recovered) {
      recoveredCount += 1;
    } else {
      gate3Pass = false;
    }
    console.log(
      `    ${loser.name.padEnd(17)} vs ${winner.name.padEnd(17)} ${(m.baseWr * 100)
        .toFixed(0)
        .padStart(2)}% -> ${(bestPivotWr * 100).toFixed(0).padStart(2)}%  ${recovered ? 'OK' : 'FAIL'}`,
    );
  }
  console.log(
    `  => Gate 3: ${gate3Pass ? 'PASS' : 'FAIL'} (${recoveredCount}/${inspectedMatchups.length} recovered to >=45%)\n`,
  );

  // -------------------------------------------------------------------------
  // GATE 4: Best-Response Cycle Check (15-step evolutionary loop)
  // -------------------------------------------------------------------------
  const lobbyIndices = [0, 1, 3, 6];
  const leaderHistory: string[] = [];
  let maxStreak = 0;
  let curStreak = 0;
  let lastLeader = '';

  console.log(`[Gate 4] Best-Response Evolutionary Loop (${bcfg.evoSteps} steps, max streak <= ${bcfg.evoMaxConsecutiveDominance})`);
  for (let step = 0; step < bcfg.evoSteps; step++) {
    const lobby = lobbyIndices.map((idx) => archetypes[idx]);
    const scores = eval4WayScore(lobby, bcfg.evoEvalSeeds, 25000 + step * 500);

    let bestSlot = 0;
    let worstSlot = 0;
    for (let i = 1; i < scores.length; i++) {
      if (scores[i] > scores[bestSlot]) bestSlot = i;
      if (scores[i] < scores[worstSlot]) worstSlot = i;
    }

    const leaderName = lobby[bestSlot].name;
    leaderHistory.push(leaderName);
    if (leaderName === lastLeader) {
      curStreak += 1;
    } else {
      lastLeader = leaderName;
      curStreak = 1;
    }
    if (curStreak > maxStreak) maxStreak = curStreak;

    // Lowest-placing warband switches to the best counter build against the current lobby & leader
    const currentSet = new Set(lobbyIndices);
    const leaderArchIdx = lobbyIndices[bestSlot];
    const rankedCounters: Array<{ cand: number; prior: number }> = [];

    for (let cand = 0; cand < nArch; cand++) {
      if (currentSet.has(cand)) continue;
      let prior = pairwise[cand][leaderArchIdx] * 3.0;
      for (let slot = 0; slot < lobbyIndices.length; slot++) {
        if (slot === worstSlot || slot === bestSlot) continue;
        prior += pairwise[cand][lobbyIndices[slot]];
      }
      rankedCounters.push({ cand, prior });
    }
    rankedCounters.sort((a, b) => b.prior - a.prior);

    // Evaluate top 4 counter candidates directly in the actual 4-way lobby
    let bestCandIdx = rankedCounters[0]?.cand ?? lobbyIndices[worstSlot];
    let bestCandLobbyScore = -1;
    for (const { cand } of rankedCounters.slice(0, 4)) {
      const testIndices = [...lobbyIndices];
      testIndices[worstSlot] = cand;
      const testLobby = testIndices.map((idx) => archetypes[idx]);
      const testScores = eval4WayScore(testLobby, 6, 35000 + step * 200 + cand * 13);
      if (testScores[worstSlot] > bestCandLobbyScore) {
        bestCandLobbyScore = testScores[worstSlot];
        bestCandIdx = cand;
      }
    }

    console.log(
      `    Step ${String(step + 1).padStart(2)}: #1 ${leaderName.padEnd(17)} (${(
        scores[bestSlot] * 100
      )
        .toFixed(0)
        .padStart(3)}%) | out: ${lobby[worstSlot].name.padEnd(17)} -> in: ${archetypes[bestCandIdx].name}`,
    );
    lobbyIndices[worstSlot] = bestCandIdx;
  }

  const distinctLeaders = new Set(leaderHistory).size;
  const gate4Pass = maxStreak <= bcfg.evoMaxConsecutiveDominance && distinctLeaders >= 2;
  console.log(
    `  => Gate 4: ${gate4Pass ? 'PASS' : 'FAIL'} (max consecutive #1 = ${maxStreak}, distinct leaders = ${distinctLeaders})\n`,
  );

  // -------------------------------------------------------------------------
  // GATE 5: Determinism & Health Telemetry
  // -------------------------------------------------------------------------
  const detWarbands = [
    cloneBlueprint(archetypes[0], 'det-1', COLORS[0]),
    cloneBlueprint(archetypes[1], 'det-2', COLORS[1]),
    cloneBlueprint(archetypes[3], 'det-3', COLORS[2]),
    cloneBlueprint(archetypes[6], 'det-4', COLORS[3]),
  ];
  const runA = new WarbandSimulation(detWarbands, bcfg.determinismSeed).runToCompletion();
  const runB = new WarbandSimulation(detWarbands, bcfg.determinismSeed).runToCompletion();
  const hashA = hashSnapshot(runA);
  const hashB = hashSnapshot(runB);
  const detOk = hashA === hashB && JSON.stringify(runA) === JSON.stringify(runB);

  const avgDurationSec = totalTicks / bcfg.sweepMatchCount / CONFIG.sim.tickRate;
  const durationOk =
    avgDurationSec >= bcfg.minAvgDurationSec && avgDurationSec <= bcfg.maxAvgDurationSec;
  const capOk = globalPeakUnits <= CONFIG.sim.maxUnits;
  const gate5Pass = detOk && durationOk && capOk;

  console.log('[Gate 5] Determinism & Health Telemetry');
  console.log(`    Seed ${bcfg.determinismSeed} Hash A : ${hashA}`);
  console.log(`    Seed ${bcfg.determinismSeed} Hash B : ${hashB}  ${detOk ? 'IDENTICAL' : 'MISMATCH'}`);
  console.log(
    `    Avg Match Time: ${avgDurationSec.toFixed(2)}s  (target ${bcfg.minAvgDurationSec}s – ${bcfg.maxAvgDurationSec}s)  ${durationOk ? 'OK' : 'FAIL'}`,
  );
  console.log(
    `    Peak Units    : ${globalPeakUnits} / ${CONFIG.sim.maxUnits} cap  ${capOk ? 'OK' : 'FAIL'}`,
  );
  console.log(`  => Gate 5: ${gate5Pass ? 'PASS' : 'FAIL'}\n`);

  const allPass = gate1Pass && gate2Pass && gate3Pass && gate4Pass && gate5Pass;
  console.log('==============================================================');
  console.log(`  OVERALL RESULT: ${allPass ? 'ALL 5 BALANCE GATES PASSED' : 'TUNING REQUIRED'}`);
  console.log('==============================================================');

  if (!allPass) {
    process.exitCode = 1;
  }
}

runBalanceSuite();
