import React, { useCallback, useMemo, useState } from "react";
import { Volume2, VolumeX, ArrowLeft, Play } from "lucide-react";
import { ALL_MUTATION_IDS, ALL_ORGAN_IDS, SOCKET_INDICES } from "./config.ts";
import { soundEngine } from "./audio/soundEngine.ts";
import { BOT_ARCHETYPES, PLAYER_STARTER_BLUEPRINT } from "./sim/botAI.ts";
import { SeededPRNG } from "./sim/prng.ts";
import type { CreatureBlueprint, GameMode, MutationId, OrganId } from "./sim/types.ts";
import { ArenaView } from "./ui/ArenaView.tsx";
import { CreatureLab, type DraftOffer } from "./ui/CreatureLab.tsx";

type ScreenState = "LAB" | "ARENA";

function cloneBlueprint(bp: CreatureBlueprint): CreatureBlueprint {
  return {
    ...bp,
    organs: bp.organs.map((o) => ({ ...o })),
    mutations: (bp.mutations ?? []).slice(),
  };
}

/**
 * Generates 2 Modular Organs + 1 Rule-Bender Core Mutation for exciting Gauntlet drafts!
 */
function generateDraftOffers(
  seed: number,
  alreadyEquippedMutations: readonly MutationId[]
): DraftOffer[] {
  const prng = new SeededPRNG(seed);
  const pickedOrgans = prng.shuffle(ALL_ORGAN_IDS).slice(0, 2);
  const availableMutations = ALL_MUTATION_IDS.filter(
    (m) => !alreadyEquippedMutations.includes(m)
  );
  const pickedMut =
    availableMutations.length > 0
      ? prng.pick(availableMutations)
      : prng.pick(ALL_MUTATION_IDS);

  return [
    { kind: "ORGAN", organId: pickedOrgans[0] },
    { kind: "ORGAN", organId: pickedOrgans[1] },
    { kind: "MUTATION", mutationId: pickedMut },
  ];
}

export function App() {
  const [screen, setScreen] = useState<ScreenState>("LAB");
  const [mode, setMode] = useState<GameMode>("GAUNTLET");
  const [roundIndex, setRoundIndex] = useState(0);
  const [matchSeed, setMatchSeed] = useState(4201);
  const [opponentIndex, setOpponentIndex] = useState(0);

  const [blueprint, setBlueprint] = useState<CreatureBlueprint>(() =>
    cloneBlueprint(PLAYER_STARTER_BLUEPRINT)
  );
  const [ownedBench, setOwnedBench] = useState<OrganId[]>([]);
  const [draftOffers, setDraftOffers] = useState<DraftOffer[] | null>(null);

  const [muted, setMuted] = useState(() => soundEngine.isMuted());
  const [volume, setVolume] = useState(() => soundEngine.getVolume());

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
      setRoundIndex(0);
      setOpponentIndex(0);
      setBlueprint(cloneBlueprint(PLAYER_STARTER_BLUEPRINT));
      setOwnedBench([]);
      setDraftOffers(null);
    }
  };

  const handleClaimDraft = useCallback(
    (offer: DraftOffer) => {
      if (offer.kind === "ORGAN") {
        const emptySocket = SOCKET_INDICES.find(
          (s) => !blueprint.organs.some((o) => o.socket === s)
        );
        if (emptySocket !== undefined) {
          setBlueprint((prev) => ({
            ...prev,
            organs: [
              ...prev.organs,
              { socket: emptySocket, organId: offer.organId, mountAngleOffsetRad: 0 },
            ],
          }));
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
      setDraftOffers(null);
    },
    [blueprint.organs]
  );

  const handleEnterArena = useCallback(() => {
    soundEngine.unlock();
    setMatchSeed((s) => s + 17);
    setScreen("ARENA");
  }, []);

  const handleRematch = useCallback(() => {
    soundEngine.unlock();
    setMatchSeed((s) => s + 31);
  }, []);

  const handleMatchComplete = useCallback(
    (playerWon: boolean) => {
      if (mode === "GAUNTLET" && playerWon) {
        if (roundIndex >= 4) {
          setRoundIndex(0);
          setOpponentIndex(0);
          setBlueprint(cloneBlueprint(PLAYER_STARTER_BLUEPRINT));
          setOwnedBench([]);
          setDraftOffers(null);
          setScreen("LAB");
        } else {
          const nextRound = roundIndex + 1;
          setRoundIndex(nextRound);
          setOpponentIndex(nextRound);
          setDraftOffers(
            generateDraftOffers(matchSeed + nextRound * 97, blueprint.mutations ?? [])
          );
          setScreen("LAB");
        }
      } else {
        setScreen("LAB");
      }
    },
    [mode, roundIndex, matchSeed, blueprint.mutations]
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

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#071018] text-slate-100">
      <header className="h-13 shrink-0 px-4 border-b border-slate-800/80 bg-[#09141e]/95 flex items-center justify-between gap-6">
        <div className="flex items-center gap-3 shrink-0">
          <span className="font-display text-lg font-bold tracking-tight text-slate-50 whitespace-nowrap">
            Abyssal Brawler
          </span>
        </div>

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
          roundIndex={roundIndex}
          blueprint={blueprint}
          ownedBench={ownedBench}
          draftOffers={draftOffers}
          opponentIndex={opponentIndex}
          onChangeOpponentIndex={setOpponentIndex}
          onUpdateBlueprint={setBlueprint}
          onUpdateBench={setOwnedBench}
          onClaimDraft={handleClaimDraft}
          onEnterArena={handleEnterArena}
        />
      ) : (
        <ArenaView
          mode={mode}
          roundIndex={roundIndex}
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
