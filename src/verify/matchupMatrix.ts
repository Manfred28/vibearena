import { SIM_CONFIG } from "../config.ts";
import { BOT_ARCHETYPES, computeBotInput } from "../sim/botAI.ts";
import { ArenaSimulation } from "../sim/engine.ts";
import { LAB_PRESETS } from "../sim/labPresets.ts";
import { ALL_ARENA_MAP_IDS } from "../sim/maps.ts";
import { computeTotalBiomass } from "../sim/organs.ts";
import type { ArenaMapId, ControlInput, CreatureBlueprint } from "../sim/types.ts";

interface RosterEntry {
  name: string;
  shortName: string;
  bp: CreatureBlueprint;
}

function buildUniqueRoster(): RosterEntry[] {
  // Deduplicate shared archetypes using their BOT_ARCHETYPES blueprints,
  // plus the remaining unique BOT_ARCHETYPES and LAB_PRESETS.
  const entries: RosterEntry[] = [
    { name: "Hunter", shortName: "Hnt", bp: LAB_PRESETS.find((p) => p.label === "Hunter")!.bp },
    { name: "Scorpion Whip", shortName: "Sco", bp: BOT_ARCHETYPES[0].blueprint },
    { name: "Spin Blade", shortName: "Spn", bp: LAB_PRESETS.find((p) => p.label === "Spin Blade")!.bp },
    { name: "Manta Ram", shortName: "Mnt", bp: BOT_ARCHETYPES[1].blueprint },
    { name: "Abyssal Angler", shortName: "Ang", bp: BOT_ARCHETYPES[2].blueprint },
    { name: "Rocket Squid", shortName: "Squ", bp: BOT_ARCHETYPES[3].blueprint },
    { name: "Sea-Mine Trawler", shortName: "Trw", bp: BOT_ARCHETYPES[4].blueprint },
    { name: "Nautilus Bastion", shortName: "Nau", bp: BOT_ARCHETYPES[5].blueprint },
    { name: "Volt Siphon", shortName: "Vlt", bp: BOT_ARCHETYPES[6].blueprint },
    { name: "Abyssal Inkmaw", shortName: "Ink", bp: BOT_ARCHETYPES[7].blueprint },
  ];

  const coveredLabels = new Set([
    "Hunter",
    "Scorpion Whip",
    "Spin Blade",
    "Manta Ram",
    "Rocket Squid",
    "Nautilus Bastion",
    "Volt Siphon",
    "Abyssal Inkmaw",
  ]);
  for (const preset of LAB_PRESETS) {
    if (coveredLabels.has(preset.label)) continue;
    entries.push({
      name: preset.label,
      shortName: preset.label.replace(/[^A-Za-z]/g, "").slice(0, 3),
      bp: preset.bp,
    });
  }
  return entries;
}

function runDuel(
  bpA: CreatureBlueprint,
  bpB: CreatureBlueprint,
  seed: number,
  mapId: ArenaMapId
): { winner: "A" | "B" | "DRAW"; ticks: number; ko: boolean } {
  const sim = new ArenaSimulation(
    [
      { blueprint: bpA, isPlayer: false },
      { blueprint: bpB, isPlayer: false },
    ],
    { seed, mapId, enableArenaToys: true, enableBlooms: true }
  );
  const idA = sim.creatures[0].id;
  const idB = sim.creatures[1].id;
  let snap = sim.getSnapshot();
  while (snap.winnerId === null && sim.tick < SIM_CONFIG.maxMatchTicks) {
    const inputs: Record<number, ControlInput> = {};
    for (const c of sim.creatures) {
      if (!c.isClone) {
        inputs[c.id] = computeBotInput(c, snap);
      }
    }
    snap = sim.step(inputs);
  }
  const cA = snap.creatures.find((c) => c.id === idA)!;
  const cB = snap.creatures.find((c) => c.id === idB)!;
  const ko = !cA.alive || !cB.alive;
  let winner: "A" | "B" | "DRAW" = "DRAW";
  if (cA.alive && !cB.alive) winner = "A";
  else if (!cA.alive && cB.alive) winner = "B";
  else if (cA.hp / cA.maxHp > cB.hp / cB.maxHp + 0.01) winner = "A";
  else if (cB.hp / cB.maxHp > cA.hp / cA.maxHp + 0.01) winner = "B";
  return { winner, ticks: sim.tick, ko };
}

function main(): void {
  const seedsArg = Number(process.argv.find((a) => a.startsWith("--seeds="))?.split("=")[1] ?? "6");
  const numSeeds = Number.isFinite(seedsArg) && seedsArg >= 2 ? Math.floor(seedsArg) : 6;
  const seeds = Array.from({ length: numSeeds }, (_, i) => 501 + i * 19);

  const roster = buildUniqueRoster();
  const n = roster.length;
  const wins: number[][] = Array.from({ length: n }, () => Array(n).fill(0));
  const totalWins = Array(n).fill(0);
  const totalGames = Array(n).fill(0);
  const totalTicks = Array(n).fill(0);

  const startMs = Date.now();
  const totalPairs = (n * (n - 1)) / 2;
  console.log(
    `=== Abyssal Hunter All-Pairs Matchup Matrix (${n} archetypes, ${totalPairs} pairs x ${numSeeds} seeds across ${ALL_ARENA_MAP_IDS.length} maps = ${totalPairs * numSeeds} duels) ===\n`
  );

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      let wI = 0;
      let wJ = 0;
      for (let si = 0; si < seeds.length; si++) {
        const mapId = ALL_ARENA_MAP_IDS[(si + i + j) % ALL_ARENA_MAP_IDS.length];
        const r = runDuel(roster[i].bp, roster[j].bp, seeds[si], mapId);
        if (r.winner === "A") wI++;
        else if (r.winner === "B") wJ++;
        totalTicks[i] += r.ticks;
        totalTicks[j] += r.ticks;
      }
      wins[i][j] = wI;
      wins[j][i] = wJ;
      totalWins[i] += wI;
      totalWins[j] += wJ;
      totalGames[i] += numSeeds;
      totalGames[j] += numSeeds;
    }
  }

  // Standings table
  const standings = roster
    .map((r, idx) => {
      let sweepsFor = 0;
      let sweepsAgainst = 0;
      let countersFound = 0;
      for (let j = 0; j < n; j++) {
        if (j === idx) continue;
        if (wins[idx][j] === numSeeds) sweepsFor++;
        if (wins[j][idx] === numSeeds) sweepsAgainst++;
        if (wins[j][idx] > numSeeds / 2) countersFound++;
      }
      return {
        idx,
        name: r.name,
        shortName: r.shortName,
        bio: computeTotalBiomass(r.bp.organs),
        winPct: (totalWins[idx] / totalGames[idx]) * 100,
        w: totalWins[idx],
        g: totalGames[idx],
        avgSec: totalTicks[idx] / totalGames[idx] / 60,
        sweepsFor,
        sweepsAgainst,
        countersFound,
      };
    })
    .sort((a, b) => b.winPct - a.winPct);

  console.log("--- OVERALL STANDINGS ---");
  for (const s of standings) {
    const flag =
      s.countersFound === 0
        ? " [UNCOUNTERED!]"
        : s.winPct > 75
          ? " [HIGH OUTLIER]"
          : s.winPct < 22
            ? " [LOW OUTLIER]"
            : "";
    console.log(
      `${s.name.padEnd(18)} | ${String(s.bio).padStart(2)} Bio | ${String(Math.round(s.winPct)).padStart(3)}% (${String(s.w).padStart(2)}/${s.g}) | avg ${s.avgSec.toFixed(1).padStart(4)}s | ${numSeeds}-0: ${s.sweepsFor} | 0-${numSeeds}: ${s.sweepsAgainst} | counters: ${s.countersFound}${flag}`
    );
  }

  // Compact pairwise matrix (row beats col out of numSeeds)
  console.log(`\n--- PAIRWISE WINS (Row vs Col, out of ${numSeeds}) ---`);
  const header = " ".repeat(17) + standings.map((s) => s.shortName.padStart(4)).join("");
  console.log(header);
  for (const row of standings) {
    const cells = standings
      .map((col) => (row.idx === col.idx ? "   -" : String(wins[row.idx][col.idx]).padStart(4)))
      .join("");
    console.log(`${row.name.padEnd(17)}${cells}`);
  }

  const elapsedSec = ((Date.now() - startMs) / 1000).toFixed(1);
  console.log(`\nCompleted in ${elapsedSec}s.`);

  const uncountered = standings.filter((s) => s.countersFound === 0);
  const highOutliers = standings.filter((s) => s.winPct > 75);
  const lowOutliers = standings.filter((s) => s.winPct < 20);
  if (uncountered.length > 0 || highOutliers.length > 0 || lowOutliers.length > 0) {
    console.log("\n[WARN] Balance flags detected:");
    if (uncountered.length) console.log(`  Uncountered: ${uncountered.map((u) => u.name).join(", ")}`);
    if (highOutliers.length) console.log(`  >75% overall: ${highOutliers.map((u) => `${u.name}(${Math.round(u.winPct)}%)`).join(", ")}`);
    if (lowOutliers.length) console.log(`  <20% overall: ${lowOutliers.map((u) => `${u.name}(${Math.round(u.winPct)}%)`).join(", ")}`);
  } else {
    console.log("\n[OK] All archetypes sit inside healthy balance bounds (20%-75%) with >50% counters.");
  }
}

main();
