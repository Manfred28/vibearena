import React, { useCallback, useMemo, useState } from "react";
import { Volume2, VolumeX, ArrowLeft, Play } from "lucide-react";
import {
  ALL_MUTATION_IDS,
  ALL_ORGAN_IDS,
  SIM_CONFIG,
  getGauntletBiomassBudget,
} from "./config.ts";
import { soundEngine } from "./audio/soundEngine.ts";
import {
  BOT_ARCHETYPES,
  PLAYER_STARTER_BLUEPRINT,
  createStarterBlueprint,
} from "./sim/botAI.ts";
import { rescaleBlueprintForCorePlan, snapOrganToSurface } from "./sim/organs.ts";
import { SeededPRNG } from "./sim/prng.ts";
import type {
  ControlScheme,
  CoreBodyPlanId,
  CreatureBlueprint,
  GameMode,
  MutationId,
  OrganId,
  OrganNode,
} from "./sim/types.ts";
import { ArenaView } from "./ui/ArenaView.tsx";
import { CreatureLab, type DraftBatch, type DraftOffer } from "./ui/CreatureLab.tsx";

type ScreenState = "LAB" | "ARENA";

export interface NemesisHint {
  organId: OrganId;
  damage: number;
}

const CONTROL_SCHEME_KEY = "abyssal_hunter_control_scheme";

function loadControlScheme(): ControlScheme {
  try {
    const saved = window.localStorage.getItem(CONTROL_SCHEME_KEY);
    if (saved === "MOUSE_AIM" || saved === "KEYBOARD") return saved;
  } catch {
    // Ignore storage unavailability
  }
  return "MOUSE_AIM";
}

function cloneBlueprint(bp: CreatureBlueprint): CreatureBlueprint {
  return {
    ...bp,
    coreBodyPlan: bp.coreBodyPlan ?? "DRIFTER",
    organs: bp.organs.map((o) => ({ ...o })),
    mutations: (bp.mutations ?? []).slice(),
  };
}

/**
 * Attempts to magnetically auto-attach a drafted organ onto the nearest open spot
 * around the creature's Core or branches within the active Biomass budget.
 */
function findAutoSnapNode(
  existingNodes: readonly OrganNode[],
  organId: OrganId,
  biomassBudget: number,
  coreBodyPlan: CoreBodyPlanId = "DRIFTER"
): OrganNode | null {
  const probeRadii = [52, 86, 118];
  const probeAngles = [
    0,
    Math.PI / 3,
    -Math.PI / 3,
    (2 * Math.PI) / 3,
    -(2 * Math.PI) / 3,
    Math.PI,
    Math.PI / 6,
    -Math.PI / 6,
    (5 * Math.PI) / 6,
    -(5 * Math.PI) / 6,
    Math.PI / 2,
    -Math.PI / 2,
  ];
  for (const r of probeRadii) {
    for (const a of probeAngles) {
      const res = snapOrganToSurface({
        existingNodes,
        organId,
        cursorLocalX: Math.cos(a) * r,
        cursorLocalY: Math.sin(a) * r,
        biomassBudget,
        coreBodyPlan,
      });
      if (res.valid) return res.node;
    }
  }
  return null;
}

function generateMixedDraftBatch(
  seed: number,
  alreadyEquippedMutations: readonly MutationId[],
  title: string
): DraftBatch {
  const prng = new SeededPRNG(seed);
  const availableMutations = ALL_MUTATION_IDS.filter(
    (m) => !alreadyEquippedMutations.includes(m)
  );

  // If already holding 2 Core Mutations, offer 3 distinct Organs so every draft grows the creature!
  if (alreadyEquippedMutations.length >= 2 || availableMutations.length === 0) {
    const pickedOrgans = prng.shuffle(ALL_ORGAN_IDS).slice(0, 3);
    return {
      title,
      subtitle: "3 Modular Organs",
      offers: pickedOrgans.map((organId) => ({ kind: "ORGAN", organId })),
    };
  }

  const pickedOrgans = prng.shuffle(ALL_ORGAN_IDS).slice(0, 2);
  const pickedMut = prng.pick(availableMutations);
  return {
    title,
    subtitle: "2 Organs · 1 Mutation",
    offers: [
      { kind: "ORGAN", organId: pickedOrgans[0] },
      { kind: "ORGAN", organId: pickedOrgans[1] },
      { kind: "MUTATION", mutationId: pickedMut },
    ],
  };
}

/**
 * Dual-Pick Milestone (After Rounds 1 & 3):
 * Player picks 1 Organ AND 1 Core Mutation sequentially so choosing a Mutation never stalls organ growth!
 */
function generateMilestoneDualBatches(
  seed: number,
  alreadyEquippedMutations: readonly MutationId[],
  nextRoundNum: number
): DraftBatch[] {
  const prng = new SeededPRNG(seed);
  const pickedOrgans = prng.shuffle(ALL_ORGAN_IDS).slice(0, 3);
  const availableMutations = ALL_MUTATION_IDS.filter(
    (m) => !alreadyEquippedMutations.includes(m)
  );
  const mutationPool =
    availableMutations.length >= 3 ? availableMutations : ALL_MUTATION_IDS;
  const pickedMuts = prng.shuffle(mutationPool).slice(0, 3);

  const organBatch: DraftBatch = {
    title: `Round ${nextRoundNum} Milestone (1/2) — Pick 1 Organ`,
    subtitle: "Step 1: Grow Anatomy",
    offers: pickedOrgans.map((organId) => ({ kind: "ORGAN", organId })),
  };

  if (alreadyEquippedMutations.length >= 2) {
    return [organBatch];
  }

  const mutationBatch: DraftBatch = {
    title: `Round ${nextRoundNum} Milestone (2/2) — Pick 1 Mutation`,
    subtitle: "Step 2: Core Rule-Bender",
    offers: pickedMuts.map((mutationId) => ({ kind: "MUTATION", mutationId })),
  };

  return [organBatch, mutationBatch];
}

export function App() {
  const [screen, setScreen] = useState<ScreenState>("LAB");
  const [mode, setMode] = useState<GameMode>("GAUNTLET");
  const [controlScheme, setControlScheme] = useState<ControlScheme>(loadControlScheme);
  const [roundIndex, setRoundIndex] = useState(0);
  const [matchSeed, setMatchSeed] = useState(4201);
  const [opponentIndex, setOpponentIndex] = useState(0);

  // 3-Heart Gauntlet & Bench Digest economy state
  const [hearts, setHearts] = useState<number>(SIM_CONFIG.gauntletMaxHearts);
  const [bonusBiomass, setBonusBiomass] = useState<number>(0);
  const [freeRerolls, setFreeRerolls] = useState<number>(0);
  const [coreChosenForRun, setCoreChosenForRun] = useState<boolean>(false);
  const [nemesisHint, setNemesisHint] = useState<NemesisHint | null>(null);
  const [rerollNonce, setRerollNonce] = useState<number>(1);

  const [blueprint, setBlueprint] = useState<CreatureBlueprint>(() =>
    cloneBlueprint(PLAYER_STARTER_BLUEPRINT)
  );
  const [ownedBench, setOwnedBench] = useState<OrganId[]>([]);
  // Gauntlet starts with an immediate Round 1 Starter Draft (Pick 1 of 3) once Core Body-Plan is chosen
  const [draftQueue, setDraftQueue] = useState<DraftBatch[]>(() => [
    generateMixedDraftBatch(4208, [], "Round 1 Starter Draft — Pick 1"),
  ]);

  const [muted, setMuted] = useState(() => soundEngine.isMuted());
  const [volume, setVolume] = useState(() => soundEngine.getVolume());

  const coreBodyPlan: CoreBodyPlanId = blueprint.coreBodyPlan ?? "DRIFTER";
  const biomassBudget =
    mode === "GAUNTLET"
      ? getGauntletBiomassBudget(roundIndex, coreBodyPlan, bonusBiomass)
      : SIM_CONFIG.sandboxBiomassCap;

  const resetGauntletRun = useCallback((seedOffset: number) => {
    setRoundIndex(0);
    setOpponentIndex(0);
    setHearts(SIM_CONFIG.gauntletMaxHearts);
    setBonusBiomass(0);
    setFreeRerolls(0);
    setCoreChosenForRun(false);
    setNemesisHint(null);
    setBlueprint(cloneBlueprint(PLAYER_STARTER_BLUEPRINT));
    setOwnedBench([]);
    setDraftQueue([
      generateMixedDraftBatch(seedOffset, [], "Round 1 Starter Draft — Pick 1"),
    ]);
  }, []);

  const handleChangeControlScheme = useCallback((next: ControlScheme) => {
    setControlScheme(next);
    try {
      window.localStorage.setItem(CONTROL_SCHEME_KEY, next);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const handleToggleMute = () => {
    soundEngine.unlock();
    const next = !muted;
    soundEngine.setMuted(next);
    setMuted(next);
  };

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    soundEngine.unlock();
    const next = Number(e.target.value);
    soundEngine.setVolume(next);
    setVolume(next);
    if (muted && next > 0) {
      soundEngine.setMuted(false);
      setMuted(false);
    }
  };

  const handleModeChange = (nextMode: GameMode) => {
    soundEngine.unlock();
    setMode(nextMode);
    setScreen("LAB");
    if (nextMode === "GAUNTLET") {
      resetGauntletRun(matchSeed + 23);
    } else {
      setDraftQueue([]);
      setNemesisHint(null);
    }
  };

  const handleSelectCorePlan = useCallback(
    (plan: CoreBodyPlanId) => {
      soundEngine.unlock();
      if (mode === "GAUNTLET") {
        setBlueprint(cloneBlueprint(createStarterBlueprint(plan)));
        setOwnedBench([]);
        setCoreChosenForRun(true);
        setNemesisHint(null);
        setDraftQueue([
          generateMixedDraftBatch(
            matchSeed + 41 + plan.length * 13,
            [],
            "Round 1 Starter Draft — Pick 1"
          ),
        ]);
      } else {
        setBlueprint((prev) => rescaleBlueprintForCorePlan(prev, plan));
      }
    },
    [mode, matchSeed]
  );

  const handleClaimDraft = useCallback(
    (offer: DraftOffer) => {
      if (offer.kind === "ORGAN") {
        const autoNode = findAutoSnapNode(
          blueprint.organs,
          offer.organId,
          biomassBudget,
          coreBodyPlan
        );
        if (autoNode) {
          setBlueprint((prev) => {
            const candidate = findAutoSnapNode(
              prev.organs,
              offer.organId,
              biomassBudget,
              prev.coreBodyPlan ?? "DRIFTER"
            );
            if (!candidate) return prev;
            return {
              ...prev,
              organs: [...prev.organs, candidate],
            };
          });
        } else {
          setOwnedBench((prev) => [...prev, offer.organId]);
        }
      } else {
        setBlueprint((prev) => {
          const cur = prev.mutations ?? [];
          if (cur.includes(offer.mutationId)) return prev;
          const next = cur.length < 2 ? [...cur, offer.mutationId] : [cur[1], offer.mutationId];
          return { ...prev, mutations: next };
        });
      }
      setDraftQueue((prev) => prev.slice(1));
    },
    [blueprint.organs, biomassBudget, coreBodyPlan]
  );

  const handleRerollDraft = useCallback(() => {
    if (freeRerolls <= 0) return;
    soundEngine.unlock();
    const nextNonce = rerollNonce + 1;
    setRerollNonce(nextNonce);
    setFreeRerolls((r) => Math.max(0, r - 1));
    const seed = matchSeed + nextNonce * 173 + roundIndex * 31;
    const equippedMuts = blueprint.mutations ?? [];

    setDraftQueue((prev) => {
      if (prev.length === 0) {
        return [
          generateMixedDraftBatch(
            seed,
            equippedMuts,
            `Counter-Draft (Round ${roundIndex + 1}) — Pick 1`
          ),
        ];
      }
      const head = prev[0];
      const isMutationOnly = head.offers.every((o) => o.kind === "MUTATION");
      if (isMutationOnly) {
        const prng = new SeededPRNG(seed);
        const available = ALL_MUTATION_IDS.filter((m) => !equippedMuts.includes(m));
        const pool = available.length >= 3 ? available : ALL_MUTATION_IDS;
        const picked = prng.shuffle(pool).slice(0, 3);
        const rerolled: DraftBatch = {
          ...head,
          offers: picked.map((mutationId) => ({ kind: "MUTATION", mutationId })),
        };
        return [rerolled, ...prev.slice(1)];
      }
      const rerolled = generateMixedDraftBatch(seed, equippedMuts, head.title);
      return [rerolled, ...prev.slice(1)];
    });
  }, [freeRerolls, rerollNonce, matchSeed, roundIndex, blueprint.mutations]);

  const handleDigestBenchOrgan = useCallback(
    (benchIndex: number, reward: "BIOMASS" | "REROLL") => {
      if (benchIndex < 0 || benchIndex >= ownedBench.length) return;
      if (reward === "BIOMASS" && bonusBiomass >= SIM_CONFIG.gauntletMaxBonusBiomass) {
        return;
      }
      soundEngine.unlock();
      setOwnedBench((prev) => prev.filter((_, i) => i !== benchIndex));
      if (reward === "BIOMASS") {
        setBonusBiomass((b) => Math.min(SIM_CONFIG.gauntletMaxBonusBiomass, b + 1));
      } else {
        setFreeRerolls((r) => r + 1);
      }
    },
    [ownedBench.length, bonusBiomass]
  );

  const handleEnterArena = useCallback(() => {
    soundEngine.unlock();
    if (mode === "GAUNTLET" && !coreChosenForRun) {
      setCoreChosenForRun(true);
    }
    setMatchSeed((s) => s + 17);
    setScreen("ARENA");
  }, [mode, coreChosenForRun]);

  const handleRematch = useCallback(() => {
    soundEngine.unlock();
    setMatchSeed((s) => s + 31);
  }, []);

  const handleMatchComplete = useCallback(
    (playerWon: boolean, nemesisOrganId?: OrganId | null, nemesisDamage?: number) => {
      if (mode === "GAUNTLET") {
        if (playerWon) {
          setNemesisHint(null);
          if (roundIndex >= 4) {
            resetGauntletRun(matchSeed + 109);
            setScreen("LAB");
          } else {
            const nextRound = roundIndex + 1;
            setRoundIndex(nextRound);
            setOpponentIndex(nextRound);
            const draftSeed = matchSeed + nextRound * 97;
            // Milestone Dual-Pick after Round 1 (roundIndex 0) and Round 3 (roundIndex 2)
            if (roundIndex === 0 || roundIndex === 2) {
              setDraftQueue(
                generateMilestoneDualBatches(
                  draftSeed,
                  blueprint.mutations ?? [],
                  nextRound + 1
                )
              );
            } else {
              setDraftQueue([
                generateMixedDraftBatch(
                  draftSeed,
                  blueprint.mutations ?? [],
                  `Round ${nextRound + 1} Draft — Pick 1`
                ),
              ]);
            }
            setScreen("LAB");
          }
        } else {
          // 3-Heart Gauntlet Defeat: -1 Heart, +1 Free Draft Reroll & Nemesis Organ Hint
          const remaining = Math.max(0, hearts - 1);
          if (remaining <= 0) {
            resetGauntletRun(matchSeed + 157);
            setScreen("LAB");
          } else {
            setHearts(remaining);
            setFreeRerolls((r) => r + 1);
            setNemesisHint(
              nemesisOrganId
                ? { organId: nemesisOrganId, damage: Math.round(nemesisDamage ?? 0) }
                : null
            );
            setScreen("LAB");
          }
        }
      } else {
        setScreen("LAB");
      }
    },
    [mode, roundIndex, matchSeed, blueprint.mutations, hearts, resetGauntletRun]
  );

  const opponentBlueprints = useMemo(() => {
    if (mode === "GAUNTLET") {
      return [BOT_ARCHETYPES[roundIndex % BOT_ARCHETYPES.length].blueprint];
    }
    if (mode === "CHAOS_PIT") {
      return [0, 1, 2].map(
        (offset) =>
          BOT_ARCHETYPES[(opponentIndex + offset) % BOT_ARCHETYPES.length].blueprint
      );
    }
    return [BOT_ARCHETYPES[opponentIndex % BOT_ARCHETYPES.length].blueprint];
  }, [mode, roundIndex, opponentIndex]);

  const activeDraftBatch = draftQueue[0] ?? null;

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#060e16] text-slate-100">
      <header className="h-13 shrink-0 px-4 border-b border-slate-800/80 bg-[#09141e]/95 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 shrink-0">
          <span className="font-display text-lg font-bold tracking-tight text-slate-50 whitespace-nowrap">
            Abyssal Hunter
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#071018] border border-slate-800/80">
            {(
              [
                { id: "GAUNTLET", label: "5-Round Gauntlet" },
                { id: "CHAOS_PIT", label: "Chaos Pit (FFA)" },
                { id: "SANDBOX", label: "Sandbox" },
              ] as const
            ).map((item) => {
              const active = mode === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => handleModeChange(item.id)}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? "bg-slate-800 text-cyan-200"
                      : "text-slate-400 hover:text-slate-100"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <div
            className="flex items-center gap-1 p-1 rounded-lg bg-[#071018] border border-slate-800/80"
            title="Switch between Mouse-Aim + WASD (Body-Whip) and Pure Keyboard controls"
          >
            {(
              [
                { id: "MOUSE_AIM", label: "Mouse-Aim" },
                { id: "KEYBOARD", label: "Keyboard" },
              ] as const
            ).map((item) => {
              const active = controlScheme === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => handleChangeControlScheme(item.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? "bg-cyan-500/20 text-cyan-200 border border-cyan-500/40"
                      : "text-slate-400 hover:text-slate-100 border border-transparent"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <button
              onClick={handleToggleMute}
              title={muted ? "Unmute Audio" : "Mute Audio"}
              className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white transition-colors cursor-pointer"
            >
              {muted ? (
                <VolumeX className="w-4 h-4 text-rose-400" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              onChange={handleVolumeChange}
              aria-label="Master Volume"
              className="w-16 accent-cyan-400 cursor-pointer"
            />
          </div>

          {screen === "LAB" ? (
            <button
              onClick={handleEnterArena}
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-display font-bold text-xs tracking-wide transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              Enter Arena
            </button>
          ) : (
            <button
              onClick={() => setScreen("LAB")}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 font-medium text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Creature Lab
            </button>
          )}
        </div>
      </header>

      {screen === "LAB" ? (
        <CreatureLab
          mode={mode}
          controlScheme={controlScheme}
          roundIndex={roundIndex}
          hearts={hearts}
          bonusBiomass={bonusBiomass}
          freeRerolls={freeRerolls}
          coreChosenForRun={coreChosenForRun}
          nemesisHint={nemesisHint}
          onDismissNemesisHint={() => setNemesisHint(null)}
          biomassBudget={biomassBudget}
          blueprint={blueprint}
          ownedBench={ownedBench}
          draftBatch={activeDraftBatch}
          opponentIndex={opponentIndex}
          onChangeOpponentIndex={setOpponentIndex}
          onSelectCorePlan={handleSelectCorePlan}
          onUpdateBlueprint={setBlueprint}
          onUpdateBench={setOwnedBench}
          onClaimDraft={handleClaimDraft}
          onRerollDraft={handleRerollDraft}
          onDigestBenchOrgan={handleDigestBenchOrgan}
          onEnterArena={handleEnterArena}
        />
      ) : (
        <ArenaView
          mode={mode}
          controlScheme={controlScheme}
          onChangeControlScheme={handleChangeControlScheme}
          roundIndex={roundIndex}
          gauntletHearts={hearts}
          seed={matchSeed}
          playerBlueprint={blueprint}
          opponentBlueprints={opponentBlueprints}
          onMatchComplete={handleMatchComplete}
          onRematch={handleRematch}
          onBackToLab={() => setScreen("LAB")}
        />
      )}
    </div>
  );
}

export default App;
