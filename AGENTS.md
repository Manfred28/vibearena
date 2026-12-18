---
description: Balance, counterplay, and verification rules for adding or modifying pre-built archetypes and modules (organs, synergies, mutations) in Abyssal Hunter.
---

# Abyssal Hunter — Extension & Balance Rules

Follow these guidelines whenever adding or modifying **pre-built archetypes** (`BOT_ARCHETYPES`, `LAB_PRESETS`) or **modules** (organs, synergies, mutations, core body plans).

## 1. Balance & Counterplay Philosophy

- **Do not flatten matchups to 50/50.** Build choices, silhouettes, and core body plans must matter. Heavy brawlers *should* struggle against kiters, glass cannons *should* be vulnerable to grapplers, etc.
- **No uncounterable lockouts.** No single organ, synergy, mutation, or pre-built archetype may completely shut out an entire playstyle with no viable build-around.
- **Purpose-built counters should win >50%.** If a player specifically counter-builds a dominant strategy (e.g., shedding mass and stacking Jets + `RIM_WALKER` to catch a `BOMB_LOBBER` kiter, or bringing `HARPOON_TENDRIL` / `SIEGE_MORTAR`), that counter should reliably win **>50%** of matches with decisive KOs rather than 70s timeouts.
- **No hidden double-dipping.** When a synergy upgrades a weapon or projectile (e.g., `BOMB_LOBBER` adding AoE detonation), do not stack full base knockback *plus* full AoE knockback on the same hit, and pair power upgrades with a meaningful physical or cadence trade-off (cooldown, recoil, mass, or depth limit).

## 2. Adding or Modifying Pre-Built Archetypes

Applies to `BOT_ARCHETYPES` (`src/sim/botAI.ts`) and `LAB_PRESETS` (`src/sim/labPresets.ts`).

1. **Valid Anatomy & Budget:**
   - Every node must be constructed via `buildAttachedNode` and pass `validateOrganPlacement` sequentially with zero overlaps and valid S/M/L depth rules (`LARGE`: depth 1, `MEDIUM`: depth 1–2, `SMALL`: depth 1–3).
   - Keep standard presets in the **12–24 Biomass** range (and strictly `<= SIM_CONFIG.sandboxBiomassCap`) so they play well in standard budgets and degrade gracefully under `clonePresetForPlayer`.
2. **Distinct Identity:**
   - Match the creature's silhouette and organ roles to its `coreBodyPlan` (`DART`, `DRIFTER`, `LEVIATHAN`).
   - Showcase at least one meaningful synergy or physical mechanic (e.g., 1-hop `CALCIFIED_SPINE` conduit, spin-jet torque, recoil propulsion, tether-grinder) and include a concise `description` tooltip for `LAB_PRESETS`.
3. **Counterplay & Parity Verification:**
   - Every pre-built archetype must be beatable (>50%) by at least one counter archetype (verified automatically by **Invariant 20** in `src/verify/simCheck.ts`).
   - If modifying `BOT_ARCHETYPES`, all 5 bots must remain within the parity band (`8%–38%` wins, `12–40s` avg duration) in **Invariants 9, 15, and 17**.

## 3. Adding or Modifying Modules (Organs, Synergies, Mutations)

Applies to `src/config.ts`, `src/sim/types.ts`, `src/sim/organs.ts`, `src/sim/synergies.ts`, and `src/sim/mutations.ts`.

1. **Registry & Spec Contract:**
   - Every `OrganId` in `ALL_ORGAN_IDS` must define a complete `ORGAN_SPECS[id]` entry with positive finite `biomassCost`, `limbMaxHp`, `mass`, and `radius`, non-negative `restitution` and `cooldownTicks`, and strict `sizeClass` ↔ `maxDepth` alignment (`LARGE => 1`, `MEDIUM => 2`, `SMALL => 3`).
   - Every `OrganId` must be registered in `ORGAN_PLUGINS` (unless explicitly passive-only like `CALCIFIED_SPINE`).
   - Every `SynergyId` in `ALL_SYNERGY_IDS` must pair two distinct valid `OrganId`s in `SYNERGY_SPECS`, and every `MutationId` in `ALL_MUTATION_IDS` must exist in `MUTATION_SPECS`.
   - Keep `ORGAN_SPECS` / `SYNERGY_SPECS` / `MUTATION_SPECS` UI descriptions (`shortRule`, `description`) in sync with actual simulation constants.
2. **Physics Safety Contract:**
   - Organ hooks (`onSubstepForce`, `onTickActive`, `onContact`, `modifyIncomingDamage`) must **only** act through `OrganHookContext` and force/impulse helpers (`applyForceAtWorldPoint`, `applyImpulseAtWorldPoint`). Never directly mutate `creature.x`, `y`, `vx`, `vy`, `angle`, or `angularVelocity`.
   - Every new module must survive headless active-fire + boost combat with zero `NaN`/`Infinity` and zero out-of-bounds escapes (verified automatically by **Invariant 19** in `src/verify/simCheck.ts`).
3. **Counterplay Check for New Mechanics:**
   - Before shipping a new organ, synergy, or mutation that adds knockback, mobility, hard crowd control, or damage mitigation, add or update a targeted regression test in `src/verify/simCheck.ts` proving:
     1. The mechanic activates and works as intended.
     2. A realistic counter-build beats a creature built around the new mechanic **>50%**.

## 4. Tutorial & Visual Readability Rule

Whenever adding or modifying a **combat mechanic, arena hazard, map feature, or visual telegraph**:

1. **In-Game Legibility:** Every tactical mechanic must have a clear, unmistakable in-game visual cue (never hidden behind organs or too brief for a human eye to read).
2. **Keep the Illustrated Combat Guide Updated:**
   - Update `src/ui/CombatGuideModal.tsx` so its entries and `SIM_CONFIG`-derived numbers accurately explain what to look for and how to use/counter the mechanic.
   - Update or add a deterministic scene in `src/ui/TutorialShotStage.tsx` and regenerate `public/tutorial/*.png` by running:
     ```bash
     python3 scripts/capture-tutorial-shots.py
     ```
   - Inspect the updated screenshot(s) to confirm the mechanic is clearly visible.

## 5. Mandatory Verification Gate

Before committing or opening a PR for any archetype or module change, run and pass all three checks:

```bash
npm run typecheck
npm run build
npm run sim:check
```
