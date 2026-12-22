import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ALL_MUTATION_IDS,
  ALL_ORGAN_IDS,
  SIM_CONFIG,
  getGauntletBiomassBudget,
} from "./config.ts";
import { soundEngine } from "./audio/soundEngine.ts";
import type { NetworkDiagnosticsSummary } from "./net/diagnostics.ts";
import {
  PLAYER_COLORS,
  P2PNetworkManager,
  clearInviteParamsFromUrl,
  computeDraftPlacementPoints,
  generatePeerId,
  parseInviteFromUrl,
  sanitizeBlueprintForBudget,
  slugifyRoomName,
  unpackControlInput,
  type DraftPlayerStanding,
  type DraftSeriesState,
  type LobbyBotSlot,
  type LobbyMember,
  type MatchHoldStatus,
  type MatchSpawnEntry,
  type NetMessage,
  type RoomConfig,
} from "./net/network.ts";
import { saveRejoinSeat, takeRejoinSeat } from "./net/rejoinSeat.ts";
import type { PackedSnapshot } from "./net/snapshotCodec.ts";
import {
  BOT_ARCHETYPES,
  PLAYER_STARTER_BLUEPRINT,
  createMultiplayerDraftStarterBlueprint,
  createStarterBlueprint,
} from "./sim/botAI.ts";
import type { CreatureSpawnSpec } from "./sim/engine.ts";
import {
  BOSS_TEAM_ID,
  HUNTER_TEAM_ID,
  createLarvaBlueprint,
  createLeviathanBossBlueprint,
  createLiveGraftBotLarvae,
  createRaidAllyBlueprints,
  getLeviathanBossMaxHp,
} from "./sim/gameModes.ts";
import {
  computeTotalBiomass,
  rescaleBlueprintForCorePlan,
  snapOrganToSurface,
} from "./sim/organs.ts";
import { SeededPRNG } from "./sim/prng.ts";
import type {
  ControlInput,
  ControlScheme,
  CoreBodyPlanId,
  CreatureBlueprint,
  GameMode,
  MutationId,
  OrganId,
  OrganNode,
} from "./sim/types.ts";
import { ArenaView, type PlayerDrop } from "./ui/ArenaView.tsx";
import { CreatureLab, type DraftBatch, type DraftOffer } from "./ui/CreatureLab.tsx";
import { LobbyOverlay } from "./ui/LobbyOverlay.tsx";
import { SettingsPopover } from "./ui/SettingsPopover.tsx";
import { CombatGuideModal } from "./ui/CombatGuideModal.tsx";
import { TitleScreen } from "./ui/TitleScreen.tsx";

type ScreenState =
  | "TITLE"
  | "LAB"
  | "ARENA"
  | "MP_LOBBY"
  | "MP_LAB"
  | "MP_DRAFT"
  | "MP_ARENA";

export interface NemesisHint {
  organId: OrganId;
  damage: number;
}

interface ActiveMpMatch {
  matchId: string;
  seed: number;
  spawns: MatchSpawnEntry[];
  peerToCreatureId: Record<string, number>;
}

const DEFAULT_ROOM_CONFIG: RoomConfig = {
  mode: "DUEL",
  maxSlots: 2,
  biomassBudget: 18,
  totalRounds: 5,
  enableArenaToys: true,
  enableBlooms: true,
};

const EMPTY_BLUEPRINTS: CreatureBlueprint[] = [];

const EMPTY_DIAGNOSTICS: NetworkDiagnosticsSummary = {
  localPeerId: "",
  isHost: false,
  roomSlug: "",
  bcActive: false,
  mqttConnected: false,
  mqttBrokerUrl: null,
  mqttRttMs: null,
  rtcPeerCount: 0,
  overallTransport: "NONE",
  overallPingMs: null,
  snapshotHz: 0,
  inputHz: 0,
  snapshotBytesAvg: 0,
  snapshotBytesLast: 0,
  seqGaps: 0,
  duplicateControlDropped: 0,
  outOfOrderStreamDropped: 0,
  peers: [],
};

/** Total time each player may spend disconnected per match (or draft round) before forfeiting. */
const RECONNECT_BUDGET_MS = 20_000;
/** A player silent for this long mid-match is treated as disconnected (pings arrive every 1.5s). */
const PEER_SILENT_MS = 5_000;

const CONTROL_SCHEME_KEY = "abyssal_hunter_control_scheme";

function loadControlScheme(): ControlScheme {
  try {
    const saved = window.localStorage.getItem(CONTROL_SCHEME_KEY);
    if (saved === "MOUSE_AIM" || saved === "KEYBOARD" || saved === "TANK") return saved;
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
      subtitle: "Choose 1 of 3 Modular Organs",
      offers: pickedOrgans.map((organId) => ({ kind: "ORGAN", organId })),
    };
  }

  const pickedOrgans = prng.shuffle(ALL_ORGAN_IDS).slice(0, 2);
  const pickedMut = prng.pick(availableMutations);
  return {
    title,
    subtitle: "2 Modular Organs · 1 Core Mutation",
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
    title: `Round ${nextRoundNum} Milestone (1/2)`,
    subtitle: "Step 1 — Draft a Modular Organ",
    offers: pickedOrgans.map((organId) => ({ kind: "ORGAN", organId })),
  };

  if (alreadyEquippedMutations.length >= 2) {
    return [organBatch];
  }

  const mutationBatch: DraftBatch = {
    title: `Round ${nextRoundNum} Milestone (2/2)`,
    subtitle: "Step 2 — Draft a Core Mutation",
    offers: pickedMuts.map((mutationId) => ({ kind: "MUTATION", mutationId })),
  };

  return [organBatch, mutationBatch];
}

function buildPeerToCreatureMap(spawns: readonly MatchSpawnEntry[]): Record<string, number> {
  const map: Record<string, number> = {};
  for (let i = 0; i < spawns.length; i++) {
    const s = spawns[i];
    if (s.peerId) {
      map[s.peerId] = s.creatureId;
    }
  }
  return map;
}

function hashPeerSeed(text: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h % 100000;
}

/**
 * Evolves a bot blueprint for one Multiplayer Draft Gauntlet round using the same
 * draft batches and Biomass budget scaling as human players.
 */
function applyBotDraftRound(
  bp: CreatureBlueprint,
  roundIndex: number,
  seed: number
): CreatureBlueprint {
  const corePlan: CoreBodyPlanId = bp.coreBodyPlan ?? "DRIFTER";
  const budget = getGauntletBiomassBudget(roundIndex, corePlan, 0);
  const prng = new SeededPRNG(seed);
  let nextBp = cloneBlueprint(bp);
  const batches: DraftBatch[] =
    roundIndex === 1 || roundIndex === 3
      ? generateMilestoneDualBatches(seed, nextBp.mutations ?? [], roundIndex + 1)
      : [
          generateMixedDraftBatch(
            seed,
            nextBp.mutations ?? [],
            roundIndex === 0 ? "Starter Evolution" : `Round ${roundIndex + 1} Evolution`
          ),
        ];

  for (const batch of batches) {
    const shuffled = prng.shuffle(batch.offers);
    for (const offer of shuffled) {
      if (offer.kind === "ORGAN") {
        const snapped = findAutoSnapNode(nextBp.organs, offer.organId, budget, corePlan);
        if (snapped) {
          nextBp = { ...nextBp, organs: [...nextBp.organs, snapped] };
          break;
        }
      } else {
        const curMuts = nextBp.mutations ?? [];
        if (!curMuts.includes(offer.mutationId)) {
          const nextMuts =
            curMuts.length < 2
              ? [...curMuts, offer.mutationId]
              : [curMuts[1], offer.mutationId];
          nextBp = { ...nextBp, mutations: nextMuts };
          break;
        }
      }
    }
  }
  return nextBp;
}

export function App() {
  const [screen, setScreen] = useState<ScreenState>("TITLE");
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
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  const [blueprint, setBlueprint] = useState<CreatureBlueprint>(() =>
    cloneBlueprint(PLAYER_STARTER_BLUEPRINT)
  );
  const [ownedBench, setOwnedBench] = useState<OrganId[]>([]);
  const [draftQueue, setDraftQueue] = useState<DraftBatch[]>(() => [
    generateMixedDraftBatch(4208, [], "Starter Evolution"),
  ]);

  const [muted, setMuted] = useState(() => soundEngine.isMuted());
  const [volume, setVolume] = useState(() => soundEngine.getVolume());

  // ============================================================================
  // Zero-Backend Multiplayer State
  // ============================================================================
  const [initialInvite, setInitialInvite] = useState<{ room: string; password: string } | null>(
    () => parseInviteFromUrl()
  );
  const [titleNotice, setTitleNotice] = useState<string | null>(null);

  const [mpRoomSlug, setMpRoomSlug] = useState<string>("");
  const [mpPassword, setMpPassword] = useState<string>("");
  const [mpIsHost, setMpIsHost] = useState<boolean>(false);
  const [mpLocalPeerId, setMpLocalPeerId] = useState<string>("");
  const [mpHostPeerId, setMpHostPeerId] = useState<string>("");
  const [mpHostConnected, setMpHostConnected] = useState<boolean>(false);
  const [mpRoomConfig, setMpRoomConfig] = useState<RoomConfig>(DEFAULT_ROOM_CONFIG);
  const [mpMembers, setMpMembers] = useState<LobbyMember[]>([]);
  const [mpBots, setMpBots] = useState<LobbyBotSlot[]>([]);
  const [mpLocalBlueprint, setMpLocalBlueprint] = useState<CreatureBlueprint>(() =>
    cloneBlueprint(PLAYER_STARTER_BLUEPRINT)
  );
  const [mpDraftBlueprint, setMpDraftBlueprint] = useState<CreatureBlueprint>(() =>
    cloneBlueprint(PLAYER_STARTER_BLUEPRINT)
  );
  const [mpLocalReady, setMpLocalReady] = useState<boolean>(false);
  const [mpActiveMatch, setMpActiveMatch] = useState<ActiveMpMatch | null>(null);
  const [mpDiagnostics, setMpDiagnostics] =
    useState<NetworkDiagnosticsSummary>(EMPTY_DIAGNOSTICS);

  // Multiplayer Draft Gauntlet local & series state
  const [mpDraftSeries, setMpDraftSeries] = useState<DraftSeriesState | null>(null);
  const [mpDraftCoreChosen, setMpDraftCoreChosen] = useState<boolean>(false);
  const [mpDraftBench, setMpDraftBench] = useState<OrganId[]>([]);
  const [mpDraftBonusBiomass, setMpDraftBonusBiomass] = useState<number>(0);
  const [mpDraftFreeRerolls, setMpDraftFreeRerolls] = useState<number>(0);
  const [mpDraftNemesisHint, setMpDraftNemesisHint] = useState<NemesisHint | null>(null);
  const [mpDraftQueue, setMpDraftQueue] = useState<DraftBatch[]>([]);
  const [mpDraftRerollNonce, setMpDraftRerollNonce] = useState<number>(1);
  const [mpDraftLockedIn, setMpDraftLockedIn] = useState<boolean>(false);
  const [mpDraftCountdownSec, setMpDraftCountdownSec] = useState<number | null>(null);
  const mpDraftInitKeyRef = useRef<string>("");
  const mpLastNemesisRef = useRef<NemesisHint | null>(null);

  // High-frequency refs (avoid React re-renders at 30-60 Hz)
  const netManagerRef = useRef<P2PNetworkManager | null>(null);
  const remoteInputsRef = useRef<Record<number, ControlInput>>({});
  const incomingSnapshotHandlerRef = useRef<
    ((matchId: string, packed: PackedSnapshot) => void) | null
  >(null);
  const incomingStatusHandlerRef = useRef<
    ((matchId: string, status: MatchHoldStatus) => void) | null
  >(null);

  // Host-side disconnect tracking
  const mpDropsRef = useRef(new Map<string, PlayerDrop>());
  const mpForfeitsRef = useRef(new Set<string>());
  const mpDowntimeRef = useRef(new Map<string, number>());
  const returnToLobbyRef = useRef<() => void>(() => {});
  const [mpToast, setMpToast] = useState<string | null>(null);
  useEffect(() => {
    if (!mpToast) return;
    const timer = setTimeout(() => setMpToast(null), 5000);
    return () => clearTimeout(timer);
  }, [mpToast]);

  const mpTimersRef = useRef<{
    watch: ReturnType<typeof setInterval> | null;
    heartbeat: ReturnType<typeof setInterval> | null;
    helloRetry: ReturnType<typeof setInterval> | null;
  }>({ watch: null, heartbeat: null, helloRetry: null });

  // Authoritative mutable mirror so P2P callbacks never suffer from stale closures
  const mpStateRef = useRef<{
    screen: ScreenState;
    isHost: boolean;
    localPeerId: string;
    localName: string;
    hostPeerId: string;
    hostConnected: boolean;
    roomSlug: string;
    password: string;
    roomConfig: RoomConfig;
    members: LobbyMember[];
    bots: LobbyBotSlot[];
    localBlueprint: CreatureBlueprint;
    localReady: boolean;
    phase: "LOBBY" | "DRAFT" | "MATCH";
    draftSeries: DraftSeriesState | null;
    activeMatch: ActiveMpMatch | null;
    nextBotSeq: number;
    nextMatchSeq: number;
    rejoining: boolean; // Guest is reclaiming its place after a refresh or dropped connection
  }>({
    screen: "TITLE",
    isHost: false,
    localPeerId: "",
    localName: "Hunter",
    hostPeerId: "",
    hostConnected: false,
    roomSlug: "",
    password: "",
    roomConfig: DEFAULT_ROOM_CONFIG,
    members: [],
    bots: [],
    localBlueprint: cloneBlueprint(PLAYER_STARTER_BLUEPRINT),
    localReady: false,
    phase: "LOBBY",
    draftSeries: null,
    activeMatch: null,
    nextBotSeq: 1,
    nextMatchSeq: 1,
    rejoining: false,
  });

  useEffect(() => {
    mpStateRef.current.screen = screen;
  }, [screen]);

  const stopMpTimers = useCallback(() => {
    if (mpTimersRef.current.watch) {
      clearInterval(mpTimersRef.current.watch);
      mpTimersRef.current.watch = null;
    }
    if (mpTimersRef.current.heartbeat) {
      clearInterval(mpTimersRef.current.heartbeat);
      mpTimersRef.current.heartbeat = null;
    }
    if (mpTimersRef.current.helloRetry) {
      clearInterval(mpTimersRef.current.helloRetry);
      mpTimersRef.current.helloRetry = null;
    }
  }, []);

  const leaveMultiplayer = useCallback(
    (noticeMessage?: string, mayReturn = false) => {
      stopMpTimers();
      netManagerRef.current?.close(mayReturn);
      netManagerRef.current = null;
      remoteInputsRef.current = {};
      incomingSnapshotHandlerRef.current = null;
      incomingStatusHandlerRef.current = null;
      mpDropsRef.current.clear();
      mpForfeitsRef.current.clear();
      mpDraftInitKeyRef.current = "";
      mpLastNemesisRef.current = null;

      mpStateRef.current.hostConnected = false;
      mpStateRef.current.phase = "LOBBY";
      mpStateRef.current.draftSeries = null;
      mpStateRef.current.activeMatch = null;
      mpStateRef.current.members = [];
      mpStateRef.current.bots = [];

      setMpHostConnected(false);
      setMpDraftSeries(null);
      setMpDraftQueue([]);
      setMpDraftBench([]);
      setMpDraftBonusBiomass(0);
      setMpDraftFreeRerolls(0);
      setMpDraftNemesisHint(null);
      setMpDraftCoreChosen(false);
      setMpDraftLockedIn(false);
      setMpDraftCountdownSec(null);
      setMpActiveMatch(null);
      setMpMembers([]);
      setMpBots([]);
      setMpDiagnostics(EMPTY_DIAGNOSTICS);
      if (noticeMessage) {
        setTitleNotice(noticeMessage);
      }
      setScreen("TITLE");
    },
    [stopMpTimers]
  );

  // Clean shutdown on unmount
  useEffect(() => {
    return () => {
      stopMpTimers();
      netManagerRef.current?.close();
      netManagerRef.current = null;
    };
  }, [stopMpTimers]);

  const broadcastLobbySync = useCallback(() => {
    const net = netManagerRef.current;
    const st = mpStateRef.current;
    if (!net || !st.isHost) return;
    net.sendControl({
      type: "lobbySync",
      hostPeerId: st.localPeerId,
      roomConfig: st.roomConfig,
      members: st.members,
      bots: st.bots,
      phase: st.phase,
      draftSeries: st.draftSeries ?? undefined,
      activeMatch: st.activeMatch
        ? {
            matchId: st.activeMatch.matchId,
            seed: st.activeMatch.seed,
            spawns: st.activeMatch.spawns,
          }
        : undefined,
    });
  }, []);

  const enterLocalDraftRound = useCallback((series: DraftSeriesState) => {
    const cur = mpStateRef.current;
    cur.phase = "DRAFT";
    cur.draftSeries = series;
    cur.activeMatch = null;
    setMpDraftSeries(series);
    setMpActiveMatch(null);

    const roundKey = `${series.seriesId}:${series.roundIndex}`;
    if (mpDraftInitKeyRef.current === roundKey) {
      setScreen("MP_DRAFT");
      return;
    }
    mpDraftInitKeyRef.current = roundKey;

    const selfMember = cur.members.find((m) => m.peerId === cur.localPeerId);
    const assignedColor = selfMember?.color ?? cur.localBlueprint.color ?? PLAYER_COLORS[0];
    const peerSeed =
      series.seriesSeed +
      series.roundIndex * 131 +
      hashPeerSeed(cur.localPeerId || cur.localName);

    setMpDraftLockedIn(false);
    setMpDraftCountdownSec(null);

    const ownStanding = series.standings.find((s) => s.slotId === cur.localPeerId);
    if (cur.rejoining && ownStanding?.roundReady) {
      // Already locked in before the refresh: keep that build rather than offering picks again
      setMpDraftBlueprint(cloneBlueprint(cur.localBlueprint));
      setMpDraftCoreChosen(true);
      setMpDraftQueue([]);
      setMpDraftLockedIn(true);
      setScreen("MP_DRAFT");
      return;
    }

    if (series.roundIndex === 0) {
      const starter: CreatureBlueprint = {
        ...cloneBlueprint(createMultiplayerDraftStarterBlueprint("DRIFTER")),
        id: `mp-${cur.localPeerId}`,
        name: `${cur.localName}'s Hunter`,
        color: assignedColor,
      };
      cur.localBlueprint = starter;
      setMpLocalBlueprint(starter);
      setMpDraftBlueprint(cloneBlueprint(starter));
      setMpDraftCoreChosen(false);
      setMpDraftBench([]);
      setMpDraftBonusBiomass(0);
      setMpDraftFreeRerolls(0);
      setMpDraftNemesisHint(null);
      setMpDraftRerollNonce(1);
      mpLastNemesisRef.current = null;
      setMpDraftQueue([]);
    } else {
      const evolved = cloneBlueprint(cur.localBlueprint);
      setMpDraftBlueprint(evolved);
      setMpDraftCoreChosen(true);
      const selfStanding = series.standings.find((s) => s.slotId === cur.localPeerId);
      const wonPrev =
        series.lastRoundWinnerSlotId === cur.localPeerId || selfStanding?.lastPlacement === 1;
      const isLastInLargeLobby =
        series.standings.length >= 4 &&
        selfStanding?.lastPlacement !== undefined &&
        selfStanding?.lastPlacement !== null &&
        selfStanding.lastPlacement >= series.standings.length;
      if (!wonPrev) {
        setMpDraftFreeRerolls((r) => r + (isLastInLargeLobby ? 2 : 1));
        setMpDraftNemesisHint(mpLastNemesisRef.current);
      } else {
        setMpDraftNemesisHint(null);
      }
      mpLastNemesisRef.current = null;

      const equippedMuts = evolved.mutations ?? [];
      if (series.roundIndex === 1 || series.roundIndex === 3) {
        setMpDraftQueue(
          generateMilestoneDualBatches(peerSeed, equippedMuts, series.roundIndex + 1)
        );
      } else {
        setMpDraftQueue([
          generateMixedDraftBatch(
            peerSeed,
            equippedMuts,
            `Round ${series.roundIndex + 1} Evolution`
          ),
        ]);
      }
    }

    setScreen("MP_DRAFT");
  }, []);

  /** Host: permanently removes a player, forfeiting any match or series they were in. */
  const removeMpPlayer = useCallback(
    (peerId: string) => {
      const cur = mpStateRef.current;
      mpDropsRef.current.delete(peerId);
      if (!cur.members.some((m) => m.peerId === peerId)) return;
      cur.members = cur.members.filter((m) => m.peerId !== peerId);
      setMpMembers(cur.members);

      const cid = cur.activeMatch?.peerToCreatureId[peerId];
      if (cid !== undefined) {
        delete remoteInputsRef.current[cid];
        mpForfeitsRef.current.add(peerId);
      }

      if (cur.draftSeries) {
        const standings = cur.draftSeries.standings.filter((s) => s.slotId !== peerId);
        const seriesOver = standings.length < 2 && !cur.draftSeries.seriesFinished;
        if (seriesOver && cur.phase === "DRAFT") {
          returnToLobbyRef.current();
          return;
        }
        // Mid-fight, the forfeit itself ends the round and handleMpMatchEnd closes the series
        const roundScored = cur.draftSeries.lastRoundMatchId === cur.activeMatch?.matchId;
        cur.draftSeries = {
          ...cur.draftSeries,
          standings,
          ...(seriesOver && roundScored
            ? {
                seriesFinished: true,
                championSlotId: standings[0]?.slotId ?? null,
                championName: standings[0]?.name ?? null,
              }
            : {}),
        };
        setMpDraftSeries(cur.draftSeries);
      }
      broadcastLobbySync();
    },
    [broadcastLobbySync]
  );

  const downtimeKey = (peerId: string): string => {
    const cur = mpStateRef.current;
    return `${cur.activeMatch?.matchId ?? `draft${cur.draftSeries?.roundIndex}`}:${peerId}`;
  };

  /** Host: a player's connection went away. Holds their place unless they left on purpose. */
  const handlePlayerGone = useCallback(
    (peerId: string, kind: PlayerDrop["kind"] | "left") => {
      const cur = mpStateRef.current;
      const member = cur.members.find((m) => m.peerId === peerId);
      if (!member) return;
      const remainingMs =
        RECONNECT_BUDGET_MS - (mpDowntimeRef.current.get(downtimeKey(peerId)) ?? 0);
      if (kind === "left" || cur.phase === "LOBBY" || remainingMs < 2000) {
        setMpToast(`${member.name} left.`);
        removeMpPlayer(peerId);
        return;
      }
      if (mpDropsRef.current.has(peerId)) return;
      const now = performance.now();
      mpDropsRef.current.set(peerId, {
        name: member.name,
        kind,
        since: now,
        deadline: now + remainingMs,
      });
      const cid = cur.activeMatch?.peerToCreatureId[peerId];
      if (cid !== undefined) delete remoteInputsRef.current[cid];
      cur.members = cur.members.map((m) =>
        m.peerId === peerId ? { ...m, connected: false } : m
      );
      setMpMembers(cur.members);
      setMpToast(
        `${member.name} disconnected. Holding their place for ${Math.round(remainingMs / 1000)}s.`
      );
      broadcastLobbySync();
    },
    [removeMpPlayer, broadcastLobbySync]
  );

  const handlePlayerReturned = useCallback(
    (peerId: string) => {
      const drop = mpDropsRef.current.get(peerId);
      if (!drop) return;
      mpDropsRef.current.delete(peerId);
      const key = downtimeKey(peerId);
      mpDowntimeRef.current.set(
        key,
        (mpDowntimeRef.current.get(key) ?? 0) + performance.now() - drop.since
      );
      const cur = mpStateRef.current;
      cur.members = cur.members.map((m) =>
        m.peerId === peerId ? { ...m, connected: true } : m
      );
      setMpMembers(cur.members);
      setMpToast(`${drop.name} reconnected.`);
      broadcastLobbySync();
    },
    [broadcastLobbySync]
  );

  const pickNextPlayerColor = useCallback((existing: readonly LobbyMember[]): string => {
    const used = new Set(existing.map((m) => m.color));
    for (const c of PLAYER_COLORS) {
      if (!used.has(c)) return c;
    }
    return PLAYER_COLORS[existing.length % PLAYER_COLORS.length];
  }, []);

  const handleJoinMultiplayer = useCallback(
    (params: {
      isHost: boolean;
      playerName: string;
      roomName: string;
      password: string;
      reclaimPeerId?: string;
    }) => {
      soundEngine.unlock();
      stopMpTimers();
      netManagerRef.current?.close();
      netManagerRef.current = null;
      remoteInputsRef.current = {};
      clearInviteParamsFromUrl();
      setInitialInvite(null);
      setTitleNotice(null);

      const slug = slugifyRoomName(params.roomName);
      const pwd = params.password.trim();
      // Joining the room we just dropped out of by hand also reclaims our place
      const seat = takeRejoinSeat();
      const reclaimPeerId = params.isHost
        ? undefined
        : params.reclaimPeerId ??
          (seat && seat.room === slug && seat.password === pwd ? seat.peerId : undefined);
      const localPeerId = reclaimPeerId ?? generatePeerId();
      mpDropsRef.current.clear();
      mpForfeitsRef.current.clear();
      mpDowntimeRef.current.clear();
      const assignedColor = PLAYER_COLORS[0];

      const starterBp = sanitizeBlueprintForBudget(
        {
          ...cloneBlueprint(PLAYER_STARTER_BLUEPRINT),
          id: `mp-${localPeerId}`,
          name: `${params.playerName}'s Hunter`,
          color: assignedColor,
        },
        DEFAULT_ROOM_CONFIG.biomassBudget,
        assignedColor
      );

      const initialConfig: RoomConfig = { ...DEFAULT_ROOM_CONFIG };
      const initialMembers: LobbyMember[] = params.isHost
        ? [
            {
              peerId: localPeerId,
              name: params.playerName,
              isHost: true,
              color: assignedColor,
              blueprint: starterBp,
              ready: true,
              connected: true,
            },
          ]
        : [
            {
              peerId: localPeerId,
              name: params.playerName,
              isHost: false,
              color: assignedColor,
              blueprint: starterBp,
              ready: false,
              connected: true,
            },
          ];

      const st = mpStateRef.current;
      st.isHost = params.isHost;
      st.localPeerId = localPeerId;
      st.localName = params.playerName;
      st.hostPeerId = params.isHost ? localPeerId : "";
      st.hostConnected = params.isHost;
      st.roomSlug = slug;
      st.password = pwd;
      st.roomConfig = initialConfig;
      st.members = initialMembers;
      st.bots = [];
      st.localBlueprint = starterBp;
      st.localReady = params.isHost;
      st.phase = "LOBBY";
      st.draftSeries = null;
      st.activeMatch = null;
      st.nextBotSeq = 1;
      st.nextMatchSeq = 1;
      st.rejoining = reclaimPeerId !== undefined;
      mpDraftInitKeyRef.current = "";
      mpLastNemesisRef.current = null;

      setMpRoomSlug(slug);
      setMpPassword(pwd);
      setMpIsHost(params.isHost);
      setMpLocalPeerId(localPeerId);
      setMpHostPeerId(params.isHost ? localPeerId : "");
      setMpHostConnected(params.isHost);
      setMpRoomConfig(initialConfig);
      setMpMembers(initialMembers);
      setMpBots([]);
      setMpLocalBlueprint(starterBp);
      setMpDraftBlueprint(cloneBlueprint(starterBp));
      setMpLocalReady(params.isHost);
      setMpDraftSeries(null);
      setMpDraftLockedIn(false);
      setMpDraftCountdownSec(null);
      setMpActiveMatch(null);

      const saveSeat = () =>
        saveRejoinSeat({
          room: slug,
          password: pwd,
          playerName: params.playerName,
          peerId: localPeerId,
        });

      const handleNetMessage = (msg: NetMessage, fromPeerId: string) => {
        const cur = mpStateRef.current;

        const drop = cur.isHost ? mpDropsRef.current.get(fromPeerId) : undefined;
        if (drop && msg.type !== "leave" && (drop.kind === "silent" || msg.type === "hello")) {
          handlePlayerReturned(fromPeerId);
        }

        // Fast-path high-frequency realtime streams (zero React state updates)
        if (msg.type === "input") {
          if (cur.isHost && cur.phase === "MATCH") {
            remoteInputsRef.current[msg.creatureId] = unpackControlInput(msg.input);
          }
          return;
        }

        if (msg.type === "snapshot") {
          if (!cur.isHost) {
            incomingSnapshotHandlerRef.current?.(msg.matchId, msg.packed);
          }
          return;
        }

        if (msg.type === "matchStatus") {
          if (!cur.isHost) incomingStatusHandlerRef.current?.(msg.matchId, msg.status);
          return;
        }

        // Control messages
        if (cur.isHost) {
          switch (msg.type) {
            case "hello": {
              const existingIdx = cur.members.findIndex((m) => m.peerId === fromPeerId);
              if (existingIdx >= 0) {
                const prev = cur.members[existingIdx];
                const sanitized =
                  cur.phase === "LOBBY"
                    ? sanitizeBlueprintForBudget(
                        { ...msg.blueprint, color: prev.color },
                        cur.roomConfig.biomassBudget,
                        prev.color
                      )
                    : prev.blueprint;
                const nextMembers = cur.members.slice();
                nextMembers[existingIdx] = {
                  ...prev,
                  name: msg.name.trim().slice(0, 20) || prev.name,
                  blueprint: sanitized,
                  ready: cur.phase === "LOBBY" ? msg.ready : prev.ready,
                  connected: true,
                };
                cur.members = nextMembers;
                setMpMembers(nextMembers);
                broadcastLobbySync();
                return;
              }

              if (cur.phase !== "LOBBY") {
                netManagerRef.current?.sendControl(
                  {
                    type: "kick",
                    targetPeerId: fromPeerId,
                    reason:
                      cur.phase === "DRAFT"
                        ? "A Draft Gauntlet series is already in progress in this room."
                        : "A match is already in progress in this room.",
                  },
                  fromPeerId
                );
                return;
              }

              if (cur.members.length + cur.bots.length >= cur.roomConfig.maxSlots) {
                netManagerRef.current?.sendControl(
                  {
                    type: "kick",
                    targetPeerId: fromPeerId,
                    reason: "This room is currently full.",
                  },
                  fromPeerId
                );
                return;
              }

              const color = pickNextPlayerColor(cur.members);
              const sanitized = sanitizeBlueprintForBudget(
                { ...msg.blueprint, color },
                cur.roomConfig.biomassBudget,
                color
              );
              const nextMembers: LobbyMember[] = [
                ...cur.members,
                {
                  peerId: fromPeerId,
                  name: msg.name.trim().slice(0, 20) || "Hunter",
                  isHost: false,
                  color,
                  blueprint: sanitized,
                  ready: msg.ready,
                  connected: true,
                },
              ];
              cur.members = nextMembers;
              setMpMembers(nextMembers);
              broadcastLobbySync();
              break;
            }

            case "blueprintSync": {
              const idx = cur.members.findIndex((m) => m.peerId === fromPeerId);
              if (idx < 0) return;
              const prev = cur.members[idx];
              const sanitized = sanitizeBlueprintForBudget(
                { ...msg.blueprint, color: prev.color },
                cur.roomConfig.biomassBudget,
                prev.color
              );
              const nextMembers = cur.members.slice();
              nextMembers[idx] = { ...prev, blueprint: sanitized };
              cur.members = nextMembers;
              setMpMembers(nextMembers);
              broadcastLobbySync();
              break;
            }

            case "readyState": {
              const idx = cur.members.findIndex((m) => m.peerId === fromPeerId);
              if (idx < 0) return;
              const nextMembers = cur.members.slice();
              nextMembers[idx] = { ...nextMembers[idx], ready: msg.ready };
              cur.members = nextMembers;
              setMpMembers(nextMembers);
              broadcastLobbySync();
              break;
            }

            case "draftLockIn": {
              if (cur.phase !== "DRAFT" || !cur.draftSeries) return;
              const idx = cur.members.findIndex((m) => m.peerId === fromPeerId);
              if (idx < 0) return;
              const prev = cur.members[idx];
              const clampedBonus = Math.max(
                0,
                Math.min(SIM_CONFIG.gauntletMaxBonusBiomass, Math.floor(msg.bonusBiomass || 0))
              );
              const corePlan = msg.blueprint.coreBodyPlan ?? "DRIFTER";
              const allowedBudget = getGauntletBiomassBudget(
                cur.draftSeries.roundIndex,
                corePlan,
                clampedBonus
              );
              const sanitized = sanitizeBlueprintForBudget(
                {
                  ...msg.blueprint,
                  id: `mp-${prev.peerId}`,
                  color: prev.color,
                },
                allowedBudget,
                prev.color
              );
              const nextMembers = cur.members.slice();
              nextMembers[idx] = { ...prev, blueprint: sanitized };
              cur.members = nextMembers;
              setMpMembers(nextMembers);

              const nextSeries: DraftSeriesState = {
                ...cur.draftSeries,
                standings: cur.draftSeries.standings.map((s) =>
                  s.slotId === fromPeerId
                    ? {
                        ...s,
                        roundReady: msg.ready,
                        bonusBiomass: clampedBonus,
                        coreBodyPlan: corePlan,
                      }
                    : s
                ),
              };
              cur.draftSeries = nextSeries;
              setMpDraftSeries(nextSeries);
              broadcastLobbySync();
              break;
            }

            case "leave": {
              handlePlayerGone(fromPeerId, msg.unload ? "unload" : "left");
              break;
            }
          }
        } else {
          // Guest control message handlers
          switch (msg.type) {
            case "lobbySync": {
              cur.hostPeerId = msg.hostPeerId;
              cur.hostConnected = true;
              cur.roomConfig = msg.roomConfig;
              cur.members = msg.members;
              cur.bots = msg.bots;

              setMpHostPeerId(msg.hostPeerId);
              setMpHostConnected(true);
              setMpRoomConfig(msg.roomConfig);
              setMpMembers(msg.members);
              setMpBots(msg.bots);

              // Stop hello retry once host has acknowledged us in members
              const selfEntry = msg.members.find((m) => m.peerId === cur.localPeerId);
              if (selfEntry) {
                if (cur.rejoining) {
                  cur.localBlueprint = selfEntry.blueprint;
                  setMpLocalBlueprint(selfEntry.blueprint);
                  setMpDraftBonusBiomass(
                    msg.draftSeries?.standings.find((s) => s.slotId === cur.localPeerId)
                      ?.bonusBiomass ?? 0
                  );
                }
                if (selfEntry.connected && mpTimersRef.current.helloRetry) {
                  clearInterval(mpTimersRef.current.helloRetry);
                  mpTimersRef.current.helloRetry = null;
                }
                // Only overwrite localBlueprint from lobbySync when not actively drafting locally
                if (msg.phase !== "DRAFT") {
                  const prevBpJson = JSON.stringify(cur.localBlueprint);
                  const nextBpJson = JSON.stringify(selfEntry.blueprint);
                  if (prevBpJson !== nextBpJson) {
                    cur.localBlueprint = selfEntry.blueprint;
                    setMpLocalBlueprint(selfEntry.blueprint);
                  }
                }
                if (cur.localReady !== selfEntry.ready) {
                  cur.localReady = selfEntry.ready;
                  setMpLocalReady(selfEntry.ready);
                }
              }

              if (msg.draftSeries) {
                cur.draftSeries = msg.draftSeries;
                setMpDraftSeries(msg.draftSeries);
                const selfStanding = msg.draftSeries.standings.find(
                  (s) => s.slotId === cur.localPeerId
                );
                if (selfStanding && msg.phase === "DRAFT") {
                  setMpDraftLockedIn(selfStanding.roundReady);
                }
              } else if (msg.phase === "LOBBY") {
                cur.draftSeries = null;
                setMpDraftSeries(null);
              }

              if (msg.phase === "DRAFT" && msg.draftSeries) {
                enterLocalDraftRound(msg.draftSeries);
              } else if (
                msg.phase === "MATCH" &&
                msg.activeMatch &&
                cur.screen !== "MP_ARENA"
              ) {
                const map = buildPeerToCreatureMap(msg.activeMatch.spawns);
                if (map[cur.localPeerId] !== undefined) {
                  const nextMatch: ActiveMpMatch = {
                    matchId: msg.activeMatch.matchId,
                    seed: msg.activeMatch.seed,
                    spawns: msg.activeMatch.spawns,
                    peerToCreatureId: map,
                  };
                  cur.phase = "MATCH";
                  cur.activeMatch = nextMatch;
                  setMpActiveMatch(nextMatch);
                  setScreen("MP_ARENA");
                }
              } else if (msg.phase === "LOBBY" && cur.screen === "MP_DRAFT") {
                cur.phase = "LOBBY";
                cur.activeMatch = null;
                setMpActiveMatch(null);
                setScreen("MP_LOBBY");
              }
              if (selfEntry) cur.rejoining = false;
              break;
            }

            case "startDraftRound": {
              cur.hostPeerId = fromPeerId;
              cur.hostConnected = true;
              cur.roomConfig = msg.roomConfig;
              setMpHostPeerId(fromPeerId);
              setMpHostConnected(true);
              setMpRoomConfig(msg.roomConfig);
              enterLocalDraftRound(msg.series);
              break;
            }

            case "roundComplete": {
              cur.draftSeries = msg.series;
              setMpDraftSeries(msg.series);
              break;
            }

            case "startMatch":
            case "rematch": {
              cur.hostPeerId = fromPeerId;
              cur.hostConnected = true;
              cur.roomConfig = msg.roomConfig;
              const nextMatch: ActiveMpMatch = {
                matchId: msg.matchId,
                seed: msg.seed,
                spawns: msg.spawns,
                peerToCreatureId: buildPeerToCreatureMap(msg.spawns),
              };
              cur.phase = "MATCH";
              cur.activeMatch = nextMatch;
              if (msg.draftSeries) {
                cur.draftSeries = msg.draftSeries;
                setMpDraftSeries(msg.draftSeries);
              } else {
                cur.draftSeries = null;
                setMpDraftSeries(null);
              }
              const selfSpawn = msg.spawns.find((s) => s.peerId === cur.localPeerId);
              if (selfSpawn) {
                cur.localBlueprint = selfSpawn.blueprint;
                setMpLocalBlueprint(selfSpawn.blueprint);
              }
              remoteInputsRef.current = {};
              setMpHostPeerId(fromPeerId);
              setMpHostConnected(true);
              setMpRoomConfig(msg.roomConfig);
              setMpActiveMatch(nextMatch);
              setScreen("MP_ARENA");
              break;
            }

            case "returnToLobby": {
              cur.phase = "LOBBY";
              cur.draftSeries = null;
              cur.activeMatch = null;
              mpDraftInitKeyRef.current = "";
              setMpDraftSeries(null);
              setMpDraftLockedIn(false);
              setMpDraftCountdownSec(null);
              setMpActiveMatch(null);
              setScreen("MP_LOBBY");
              break;
            }

            case "kick": {
              if (msg.targetPeerId === cur.localPeerId) {
                leaveMultiplayer(msg.reason ?? "You were removed from the room by the host.");
              }
              break;
            }

            case "leave": {
              if (fromPeerId === cur.hostPeerId) {
                leaveMultiplayer("The host left the room.");
              }
              break;
            }
          }
        }
      };

      const net = new P2PNetworkManager({
        roomName: slug,
        password: pwd,
        localPeerId,
        localName: params.playerName,
        isHost: params.isHost,
        onMessage: handleNetMessage,
        onPeerTimeout: (timedOutPeerId) => {
          const cur = mpStateRef.current;
          if (cur.isHost) {
            handlePlayerGone(timedOutPeerId, "silent");
          } else if (cur.hostConnected && timedOutPeerId === cur.hostPeerId) {
            const canReclaim = cur.phase !== "LOBBY";
            if (canReclaim) saveSeat();
            leaveMultiplayer(
              canReclaim
                ? "Lost connection to the room host. Join the same room again soon to get your place back."
                : "Lost connection to the room host.",
              canReclaim
            );
          }
        },
        onDiagnosticsUpdate: (summary) => {
          setMpDiagnostics(summary);
        },
      });

      netManagerRef.current = net;
      net.start();
      setScreen("MP_LOBBY");

      if (params.isHost) {
        // Host heartbeat keeps late-joining / recovering guests synced
        broadcastLobbySync();
        mpTimersRef.current.heartbeat = setInterval(() => {
          broadcastLobbySync();
        }, 2000);
        mpTimersRef.current.watch = setInterval(() => {
          const cur = mpStateRef.current;
          if (cur.phase === "LOBBY") return;
          for (const m of cur.members) {
            if (m.isHost) continue;
            const silentMs = net.msSinceSeen(m.peerId);
            const drop = mpDropsRef.current.get(m.peerId);
            if (!drop) {
              if (silentMs > PEER_SILENT_MS) handlePlayerGone(m.peerId, "silent");
            } else if (drop.kind === "silent" && silentMs < 1500) {
              handlePlayerReturned(m.peerId);
            } else if (performance.now() > drop.deadline) {
              setMpToast(`${drop.name} didn't reconnect in time.`);
              removeMpPlayer(m.peerId);
            }
          }
        }, 500);
      } else {
        const sendHello = () => {
          const cur = mpStateRef.current;
          netManagerRef.current?.sendControl({
            type: "hello",
            peerId: cur.localPeerId,
            name: cur.localName,
            isHost: false,
            blueprint: cur.localBlueprint,
            ready: cur.localReady,
          });
        };
        sendHello();
        mpTimersRef.current.helloRetry = setInterval(() => {
          const cur = mpStateRef.current;
          if (!cur.hostConnected || !cur.members.some((m) => m.peerId === cur.localPeerId && m.connected)) {
            sendHello();
          }
        }, 1200);
      }
    },
    [
      stopMpTimers,
      broadcastLobbySync,
      enterLocalDraftRound,
      pickNextPlayerColor,
      leaveMultiplayer,
      handlePlayerGone,
      handlePlayerReturned,
      removeMpPlayer,
    ]
  );

  // Guest: a refresh mid-match drops straight back into it
  useEffect(() => {
    const seat = takeRejoinSeat();
    if (seat) {
      handleJoinMultiplayer({
        isHost: false,
        playerName: seat.playerName,
        roomName: seat.room,
        password: seat.password,
        reclaimPeerId: seat.peerId,
      });
    }
    const onUnload = () => {
      const cur = mpStateRef.current;
      if (netManagerRef.current && !cur.isHost && cur.phase !== "LOBBY") {
        saveRejoinSeat({
          room: cur.roomSlug,
          password: cur.password,
          playerName: cur.localName,
          peerId: cur.localPeerId,
        });
      }
    };
    // Mobile browsers often skip beforeunload and only fire pagehide
    window.addEventListener("beforeunload", onUnload);
    window.addEventListener("pagehide", onUnload);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      window.removeEventListener("pagehide", onUnload);
    };
  }, [handleJoinMultiplayer]);

  // ============================================================================
  // Multiplayer Lobby & Lab Handlers
  // ============================================================================

  const handleMpUpdateRoomConfig = useCallback(
    (nextConfig: RoomConfig) => {
      const cur = mpStateRef.current;
      if (!cur.isHost) return;
      const safeMaxSlots = Math.max(cur.members.length, nextConfig.maxSlots);
      const safeConfig: RoomConfig = { ...nextConfig, maxSlots: safeMaxSlots };
      cur.roomConfig = safeConfig;

      // Trim bots if maxSlots decreased
      const maxBotsAllowed = Math.max(0, safeConfig.maxSlots - cur.members.length);
      const trimmedBots = cur.bots.slice(0, maxBotsAllowed).map((b) => {
        const sanitized = sanitizeBlueprintForBudget(
          b.blueprint,
          nextConfig.biomassBudget,
          b.blueprint.color
        );
        const finalBp =
          nextConfig.mode === "LIVE_GRAFT_PIT"
            ? createLarvaBlueprint(
                b.blueprint.coreBodyPlan ?? "DRIFTER",
                b.blueprint.color,
                b.blueprint.name
              )
            : sanitized;
        return {
          ...b,
          blueprint: { ...finalBp, id: b.blueprint.id },
        };
      });

      // Clamp all member blueprints to the new shared Biomass budget
      const clampedMembers = cur.members.map((m) => {
        const sanitized = sanitizeBlueprintForBudget(
          m.blueprint,
          nextConfig.biomassBudget,
          m.color
        );
        const finalBp =
          nextConfig.mode === "LIVE_GRAFT_PIT" && sanitized.organs.length === 0
            ? {
                ...createLarvaBlueprint(
                  m.blueprint.coreBodyPlan ?? "DRIFTER",
                  m.color,
                  m.blueprint.name
                ),
                id: m.blueprint.id,
              }
            : sanitized;
        return {
          ...m,
          blueprint: finalBp,
        };
      });

      cur.bots = trimmedBots;
      cur.members = clampedMembers;
      const self = clampedMembers.find((m) => m.peerId === cur.localPeerId);
      if (self) {
        cur.localBlueprint = self.blueprint;
        setMpLocalBlueprint(self.blueprint);
      }

      setMpRoomConfig(safeConfig);
      setMpBots(trimmedBots);
      setMpMembers(clampedMembers);
      broadcastLobbySync();
    },
    [broadcastLobbySync]
  );

  const handleMpAddBot = useCallback(() => {
    const cur = mpStateRef.current;
    if (!cur.isHost) return;
    if (cur.members.length + cur.bots.length >= cur.roomConfig.maxSlots) return;
    const seq = cur.nextBotSeq++;
    const archIdx = (seq - 1) % BOT_ARCHETYPES.length;
    const arch = BOT_ARCHETYPES[archIdx];
    const botId = `bot_${seq}`;
    const bp = sanitizeBlueprintForBudget(
      {
        ...cloneBlueprint(arch.blueprint),
        id: `mp-bot-${botId}`,
      },
      cur.roomConfig.biomassBudget,
      arch.blueprint.color
    );
    const nextBots: LobbyBotSlot[] = [
      ...cur.bots,
      { botId, archetypeIndex: archIdx, blueprint: bp },
    ];
    cur.bots = nextBots;
    setMpBots(nextBots);
    broadcastLobbySync();
  }, [broadcastLobbySync]);

  const handleMpFillBots = useCallback(() => {
    const cur = mpStateRef.current;
    if (!cur.isHost) return;
    const open = cur.roomConfig.maxSlots - (cur.members.length + cur.bots.length);
    if (open <= 0) return;
    const added: LobbyBotSlot[] = [];
    for (let i = 0; i < open; i++) {
      const seq = cur.nextBotSeq++;
      const archIdx = (seq - 1) % BOT_ARCHETYPES.length;
      const arch = BOT_ARCHETYPES[archIdx];
      const botId = `bot_${seq}`;
      const bp = sanitizeBlueprintForBudget(
        {
          ...cloneBlueprint(arch.blueprint),
          id: `mp-bot-${botId}`,
        },
        cur.roomConfig.biomassBudget,
        arch.blueprint.color
      );
      added.push({ botId, archetypeIndex: archIdx, blueprint: bp });
    }
    const nextBots = [...cur.bots, ...added];
    cur.bots = nextBots;
    setMpBots(nextBots);
    broadcastLobbySync();
  }, [broadcastLobbySync]);

  const handleMpRemoveBot = useCallback(
    (botId: string) => {
      const cur = mpStateRef.current;
      if (!cur.isHost) return;
      const nextBots = cur.bots.filter((b) => b.botId !== botId);
      cur.bots = nextBots;
      setMpBots(nextBots);
      broadcastLobbySync();
    },
    [broadcastLobbySync]
  );

  const handleMpKickMember = useCallback(
    (targetPeerId: string) => {
      const cur = mpStateRef.current;
      if (!cur.isHost || targetPeerId === cur.localPeerId) return;
      netManagerRef.current?.sendControl(
        {
          type: "kick",
          targetPeerId,
          reason: "You were kicked from the lobby by the host.",
        },
        targetPeerId
      );
      const nextMembers = cur.members.filter((m) => m.peerId !== targetPeerId);
      cur.members = nextMembers;
      setMpMembers(nextMembers);
      broadcastLobbySync();
    },
    [broadcastLobbySync]
  );

  const handleMpToggleReady = useCallback(() => {
    const cur = mpStateRef.current;
    const nextReady = !cur.localReady;
    cur.localReady = nextReady;
    setMpLocalReady(nextReady);

    if (cur.isHost) {
      const nextMembers = cur.members.map((m) =>
        m.peerId === cur.localPeerId ? { ...m, ready: nextReady } : m
      );
      cur.members = nextMembers;
      setMpMembers(nextMembers);
      broadcastLobbySync();
    } else {
      netManagerRef.current?.sendControl(
        { type: "readyState", peerId: cur.localPeerId, ready: nextReady },
        cur.hostPeerId || undefined
      );
    }
  }, [broadcastLobbySync]);

  const handleMpOpenLab = useCallback(() => {
    const cur = mpStateRef.current;
    setMpDraftBlueprint(cloneBlueprint(cur.localBlueprint));
    setScreen("MP_LAB");
  }, []);

  const handleMpSelectCorePlan = useCallback((plan: CoreBodyPlanId) => {
    soundEngine.unlock();
    const budget = mpStateRef.current.roomConfig.biomassBudget;
    setMpDraftBlueprint((prev) => {
      const rescaled = rescaleBlueprintForCorePlan(prev, plan);
      return sanitizeBlueprintForBudget(rescaled, budget, prev.color);
    });
  }, []);

  const handleMpSaveLabToLobby = useCallback(() => {
    const cur = mpStateRef.current;
    const selfMember = cur.members.find((m) => m.peerId === cur.localPeerId);
    const assignedColor = selfMember?.color ?? cur.localBlueprint.color;
    const sanitized = sanitizeBlueprintForBudget(
      {
        ...mpDraftBlueprint,
        id: `mp-${cur.localPeerId}`,
        color: assignedColor,
      },
      cur.roomConfig.biomassBudget,
      assignedColor
    );

    cur.localBlueprint = sanitized;
    setMpLocalBlueprint(sanitized);

    if (cur.isHost) {
      const nextMembers = cur.members.map((m) =>
        m.peerId === cur.localPeerId ? { ...m, blueprint: sanitized } : m
      );
      cur.members = nextMembers;
      setMpMembers(nextMembers);
      broadcastLobbySync();
    } else {
      netManagerRef.current?.sendControl(
        {
          type: "blueprintSync",
          peerId: cur.localPeerId,
          blueprint: sanitized,
        },
        cur.hostPeerId || undefined
      );
    }

    setScreen("MP_LOBBY");
  }, [mpDraftBlueprint, broadcastLobbySync]);

  const launchHostMatch = useCallback(
    (isRematch: boolean) => {
      const cur = mpStateRef.current;
      if (!cur.isHost) return;
      const totalSlots = cur.members.length + cur.bots.length;
      const isLeviathanRaid = cur.roomConfig.mode === "LEVIATHAN_HUNT";
      const isLiveGraft = cur.roomConfig.mode === "LIVE_GRAFT_PIT";
      if (isLeviathanRaid ? totalSlots < 1 : totalSlots < 2) {
        // Everyone else left: rematch has nobody to fight, so go back and wait for players
        if (cur.phase !== "LOBBY") returnToLobbyRef.current();
        return;
      }

      const activeSeries = cur.draftSeries;
      const isDraftSeries = Boolean(activeSeries && cur.roomConfig.mode === "DRAFT_GAUNTLET");

      const matchSeq = cur.nextMatchSeq++;
      const matchId = `m_${Date.now().toString(36)}_${matchSeq}`;
      const seed = Math.floor(1000 + Math.random() * 899_000);

      const spawns: MatchSpawnEntry[] = [];
      let creatureId = 1;

      for (let i = 0; i < cur.members.length; i++) {
        const m = cur.members[i];
        let allowedBudget = isLiveGraft
          ? SIM_CONFIG.liveGraftStartBiomass
          : cur.roomConfig.biomassBudget;
        if (isDraftSeries && activeSeries) {
          const standing = activeSeries.standings.find((s) => s.slotId === m.peerId);
          allowedBudget = getGauntletBiomassBudget(
            activeSeries.roundIndex,
            m.blueprint.coreBodyPlan ?? "DRIFTER",
            standing?.bonusBiomass ?? 0
          );
        }
        let bp = sanitizeBlueprintForBudget(
          {
            ...cloneBlueprint(m.blueprint),
            id: `mp-${m.peerId}`,
            color: m.color,
          },
          allowedBudget,
          m.color
        );
        if (isLiveGraft && bp.organs.length === 0) {
          bp = {
            ...createLarvaBlueprint(
              m.blueprint.coreBodyPlan ?? "DRIFTER",
              m.color,
              m.blueprint.name
            ),
            id: `mp-${m.peerId}`,
          };
        }
        spawns.push({
          slotId: m.peerId,
          creatureId: creatureId++,
          peerId: m.peerId,
          isHuman: true,
          name: m.name,
          blueprint: bp,
          teamId: isLeviathanRaid ? HUNTER_TEAM_ID : undefined,
        });
      }

      for (let i = 0; i < cur.bots.length; i++) {
        const b = cur.bots[i];
        const sourceBp = b.blueprint;
        const allowedBudget = isLiveGraft
          ? SIM_CONFIG.liveGraftStartBiomass
          : isDraftSeries && activeSeries
          ? getGauntletBiomassBudget(
              activeSeries.roundIndex,
              sourceBp.coreBodyPlan ?? "DRIFTER",
              0
            )
          : cur.roomConfig.biomassBudget;
        let bp = sanitizeBlueprintForBudget(
          {
            ...cloneBlueprint(sourceBp),
            id: `mp-bot-${b.botId}`,
          },
          allowedBudget,
          sourceBp.color
        );
        if (isLiveGraft && bp.organs.length === 0) {
          bp = {
            ...createLarvaBlueprint(
              sourceBp.coreBodyPlan ?? "DRIFTER",
              sourceBp.color,
              sourceBp.name
            ),
            id: `mp-bot-${b.botId}`,
          };
        }
        spawns.push({
          slotId: b.botId,
          creatureId: creatureId++,
          isHuman: false,
          name: bp.name,
          blueprint: bp,
          teamId: isLeviathanRaid ? HUNTER_TEAM_ID : undefined,
        });
      }

      if (isLeviathanRaid) {
        // Auto-fill up to 3 allied hunters if lobby has fewer than 3 hunters
        const neededAllies = Math.max(0, 3 - spawns.length);
        if (neededAllies > 0) {
          const autoAllies = createRaidAllyBlueprints(seed, neededAllies);
          for (let i = 0; i < autoAllies.length; i++) {
            const allyBp = autoAllies[i];
            spawns.push({
              slotId: `raid_ally_${i + 1}`,
              creatureId: creatureId++,
              isHuman: false,
              name: allyBp.name,
              blueprint: allyBp,
              teamId: HUNTER_TEAM_ID,
            });
          }
        }
        const hunterCount = spawns.length;
        const bossBp = createLeviathanBossBlueprint();
        spawns.push({
          slotId: "boss_sovereign",
          creatureId: creatureId++,
          isHuman: false,
          name: bossBp.name,
          blueprint: bossBp,
          teamId: BOSS_TEAM_ID,
          isBoss: true,
          bossScale: SIM_CONFIG.bossCoreScale,
          maxHpOverride: getLeviathanBossMaxHp(hunterCount),
          coreMassOverride: SIM_CONFIG.bossCoreMass,
        });
      }

      const nextMatch: ActiveMpMatch = {
        matchId,
        seed,
        spawns,
        peerToCreatureId: buildPeerToCreatureMap(spawns),
      };

      remoteInputsRef.current = {};
      mpForfeitsRef.current.clear();
      cur.phase = "MATCH";
      cur.activeMatch = nextMatch;
      setMpDraftCountdownSec(null);
      setMpActiveMatch(nextMatch);

      netManagerRef.current?.sendControl({
        type: isRematch ? "rematch" : "startMatch",
        matchId,
        seed,
        roomConfig: cur.roomConfig,
        spawns,
        draftSeries: isDraftSeries && activeSeries ? activeSeries : undefined,
      });
      broadcastLobbySync();
      setScreen("MP_ARENA");
    },
    [broadcastLobbySync]
  );

  const startHostDraftSeries = useCallback(() => {
    const cur = mpStateRef.current;
    if (!cur.isHost) return;
    if (cur.members.length + cur.bots.length < 2) {
      if (cur.phase !== "LOBBY") returnToLobbyRef.current();
      return;
    }

    const totalRounds = cur.roomConfig.totalRounds ?? 5;
    const seriesId = `ds_${Date.now().toString(36)}_${Math.floor(Math.random() * 999)}`;
    const seriesSeed = Math.floor(1000 + Math.random() * 899_000);

    // Reset all human members and bots to the uniform 1 Bone Spike + 2 Jet Flagella starting set
    const resetMembers = cur.members.map((m) => ({
      ...m,
      blueprint: {
        ...cloneBlueprint(createMultiplayerDraftStarterBlueprint("DRIFTER")),
        id: `mp-${m.peerId}`,
        name: `${m.name}'s Hunter`,
        color: m.color,
      },
    }));
    cur.members = resetMembers;
    setMpMembers(resetMembers);

    const resetBots: LobbyBotSlot[] = cur.bots.map((b) => {
      const arch = BOT_ARCHETYPES[b.archetypeIndex % BOT_ARCHETYPES.length];
      const botCore: CoreBodyPlanId = arch.blueprint.coreBodyPlan ?? "DRIFTER";
      const baseStarter: CreatureBlueprint = {
        ...cloneBlueprint(createMultiplayerDraftStarterBlueprint(botCore)),
        id: `mp-bot-${b.botId}`,
        name: arch.blueprint.name,
        color: arch.blueprint.color,
      };
      return {
        ...b,
        blueprint: baseStarter,
      };
    });
    cur.bots = resetBots;
    setMpBots(resetBots);

    const standings: DraftPlayerStanding[] = [
      ...resetMembers.map((m) => ({
        slotId: m.peerId,
        isHuman: true,
        name: m.name,
        color: m.color,
        wins: 0,
        points: 0,
        lastPlacement: null,
        lastPointsDelta: 0,
        roundReady: false,
        bonusBiomass: 0,
        coreBodyPlan: "DRIFTER" as CoreBodyPlanId,
      })),
      ...resetBots.map((b) => ({
        slotId: b.botId,
        isHuman: false,
        name: b.blueprint.name,
        color: b.blueprint.color,
        wins: 0,
        points: 0,
        lastPlacement: null,
        lastPointsDelta: 0,
        roundReady: true,
        bonusBiomass: 0,
        coreBodyPlan: b.blueprint.coreBodyPlan ?? "DRIFTER",
      })),
    ];

    const series: DraftSeriesState = {
      seriesId,
      roundIndex: 0,
      totalRounds,
      seriesSeed,
      standings,
      lastRoundWinnerSlotId: null,
      lastRoundWinnerName: null,
      lastRoundMatchId: null,
      seriesFinished: false,
      championSlotId: null,
      championName: null,
    };

    cur.phase = "DRAFT";
    cur.draftSeries = series;
    cur.activeMatch = null;
    netManagerRef.current?.sendControl({
      type: "startDraftRound",
      series,
      roomConfig: cur.roomConfig,
    });
    broadcastLobbySync();
    enterLocalDraftRound(series);
  }, [broadcastLobbySync, enterLocalDraftRound]);

  const handleHostStartFromLobby = useCallback(() => {
    const cur = mpStateRef.current;
    if (!cur.isHost) return;
    if (cur.roomConfig.mode === "DRAFT_GAUNTLET") {
      startHostDraftSeries();
    } else {
      cur.draftSeries = null;
      setMpDraftSeries(null);
      launchHostMatch(false);
    }
  }, [startHostDraftSeries, launchHostMatch]);

  const handleHostAdvanceDraftRound = useCallback(() => {
    const cur = mpStateRef.current;
    if (!cur.isHost || !cur.draftSeries || cur.draftSeries.seriesFinished) return;

    const nextRoundIndex = cur.draftSeries.roundIndex + 1;
    const evolvedBots: LobbyBotSlot[] = cur.bots.map((b, idx) => {
      const botSeed =
        cur.draftSeries!.seriesSeed +
        nextRoundIndex * 131 +
        hashPeerSeed(b.botId) +
        idx * 37;
      return {
        ...b,
        blueprint: applyBotDraftRound(b.blueprint, nextRoundIndex, botSeed),
      };
    });
    cur.bots = evolvedBots;
    setMpBots(evolvedBots);

    const nextSeries: DraftSeriesState = {
      ...cur.draftSeries,
      roundIndex: nextRoundIndex,
      standings: cur.draftSeries.standings.map((s) => ({
        ...s,
        roundReady: s.isHuman ? false : true,
      })),
    };

    cur.phase = "DRAFT";
    cur.draftSeries = nextSeries;
    cur.activeMatch = null;
    netManagerRef.current?.sendControl({
      type: "startDraftRound",
      series: nextSeries,
      roomConfig: cur.roomConfig,
    });
    broadcastLobbySync();
    enterLocalDraftRound(nextSeries);
  }, [broadcastLobbySync, enterLocalDraftRound]);

  const handleMpMatchEnd = useCallback(
    (result: {
      matchId: string;
      winnerBlueprintId: string | null;
      eliminationOrder?: string[];
      survivorHpFracByBlueprintId?: Record<string, number>;
      nemesisOrganId: OrganId | null;
      nemesisDamage: number;
    }) => {
      if (result.nemesisOrganId && result.nemesisDamage > 0) {
        mpLastNemesisRef.current = {
          organId: result.nemesisOrganId,
          damage: Math.round(result.nemesisDamage),
        };
      } else {
        mpLastNemesisRef.current = null;
      }

      const cur = mpStateRef.current;
      if (!cur.isHost || !cur.draftSeries || !cur.activeMatch) return;
      // Idempotent guard so each finished round is scored exactly once
      if (cur.draftSeries.lastRoundMatchId === result.matchId) return;

      const spawns = cur.activeMatch.spawns;
      const bpToSlotId = new Map<string, string>();
      for (const sp of spawns) {
        bpToSlotId.set(sp.blueprint.id, sp.slotId);
      }

      const winnerSpawn =
        result.winnerBlueprintId && result.winnerBlueprintId !== "DRAW"
          ? spawns.find((s) => s.blueprint.id === result.winnerBlueprintId)
          : undefined;
      const winnerSlotId = winnerSpawn?.slotId ?? null;
      const winnerName = winnerSpawn?.name ?? null;

      // Build ordered 1st..Nth placement list from survivors + reverse elimination order
      const elimOrder = (result.eliminationOrder ?? []).filter((bpId) =>
        bpToSlotId.has(bpId)
      );
      const elimSet = new Set(elimOrder);
      const survivors = spawns
        .filter((sp) => !elimSet.has(sp.blueprint.id))
        .sort((a, b) => {
          if (a.slotId === winnerSlotId) return -1;
          if (b.slotId === winnerSlotId) return 1;
          const hpA = result.survivorHpFracByBlueprintId?.[a.blueprint.id] ?? 0;
          const hpB = result.survivorHpFracByBlueprintId?.[b.blueprint.id] ?? 0;
          return hpB - hpA;
        });

      const orderedSlotIds: string[] = [
        ...survivors.map((sp) => sp.slotId),
        ...elimOrder
          .slice()
          .reverse()
          .map((bpId) => bpToSlotId.get(bpId)!)
          .filter(Boolean),
      ];
      // Ensure every standing slot has a placement even if missing from elimOrder
      for (const s of cur.draftSeries.standings) {
        if (!orderedSlotIds.includes(s.slotId)) {
          orderedSlotIds.push(s.slotId);
        }
      }

      const placementBySlot = new Map<string, number>();
      orderedSlotIds.forEach((slotId, idx) => {
        placementBySlot.set(slotId, idx + 1);
      });

      const playerCount = Math.max(2, cur.draftSeries.standings.length);
      const isDraw = result.winnerBlueprintId === "DRAW";

      const updatedStandings = cur.draftSeries.standings.map((s) => {
        const placement = placementBySlot.get(s.slotId) ?? playerCount;
        const ptsDelta = isDraw
          ? 0
          : computeDraftPlacementPoints(placement, playerCount);
        const wonRound = !isDraw && winnerSlotId === s.slotId;
        return {
          ...s,
          wins: s.wins + (wonRound ? 1 : 0),
          points: (s.points ?? s.wins) + ptsDelta,
          lastPlacement: isDraw ? null : placement,
          lastPointsDelta: ptsDelta,
        };
      });

      const isFinalRound =
        cur.draftSeries.roundIndex + 1 >= cur.draftSeries.totalRounds ||
        cur.draftSeries.standings.length < 2; // Opponent forfeited the series
      let championSlotId: string | null = null;
      let championName: string | null = null;
      if (isFinalRound && updatedStandings.length > 0) {
        const sorted = updatedStandings.slice().sort((a, b) => {
          if (b.points !== a.points) return b.points - a.points;
          if (b.wins !== a.wins) return b.wins - a.wins;
          if (a.slotId === winnerSlotId) return -1;
          if (b.slotId === winnerSlotId) return 1;
          return (a.lastPlacement ?? 99) - (b.lastPlacement ?? 99);
        });
        if (sorted[0].points > 0 || sorted[0].wins > 0) {
          championSlotId = sorted[0].slotId;
          championName = sorted[0].name;
        }
      }

      const nextSeries: DraftSeriesState = {
        ...cur.draftSeries,
        standings: updatedStandings,
        lastRoundWinnerSlotId: winnerSlotId,
        lastRoundWinnerName: winnerName,
        lastRoundMatchId: result.matchId,
        seriesFinished: isFinalRound,
        championSlotId,
        championName,
      };

      cur.draftSeries = nextSeries;
      setMpDraftSeries(nextSeries);
      netManagerRef.current?.sendControl({
        type: "roundComplete",
        matchId: result.matchId,
        series: nextSeries,
      });
      broadcastLobbySync();
    },
    [broadcastLobbySync]
  );

  const syncLocalDraftState = useCallback(
    (bp: CreatureBlueprint, bonusBio: number, ready: boolean) => {
      const cur = mpStateRef.current;
      const series = cur.draftSeries;
      if (!series) return;
      const selfMember = cur.members.find((m) => m.peerId === cur.localPeerId);
      const assignedColor = selfMember?.color ?? bp.color;
      const corePlan = bp.coreBodyPlan ?? "DRIFTER";
      const clampedBonus = Math.max(
        0,
        Math.min(SIM_CONFIG.gauntletMaxBonusBiomass, bonusBio)
      );
      const allowedBudget = getGauntletBiomassBudget(
        series.roundIndex,
        corePlan,
        clampedBonus
      );
      const sanitized = sanitizeBlueprintForBudget(
        {
          ...bp,
          id: `mp-${cur.localPeerId}`,
          color: assignedColor,
        },
        allowedBudget,
        assignedColor
      );

      cur.localBlueprint = sanitized;
      setMpLocalBlueprint(sanitized);
      setMpDraftLockedIn(ready);

      if (cur.isHost) {
        const nextMembers = cur.members.map((m) =>
          m.peerId === cur.localPeerId ? { ...m, blueprint: sanitized } : m
        );
        cur.members = nextMembers;
        setMpMembers(nextMembers);

        const nextSeries: DraftSeriesState = {
          ...series,
          standings: series.standings.map((s) =>
            s.slotId === cur.localPeerId
              ? {
                  ...s,
                  roundReady: ready,
                  bonusBiomass: clampedBonus,
                  coreBodyPlan: corePlan,
                }
              : s
          ),
        };
        cur.draftSeries = nextSeries;
        setMpDraftSeries(nextSeries);
        broadcastLobbySync();
      } else {
        netManagerRef.current?.sendControl(
          {
            type: "draftLockIn",
            peerId: cur.localPeerId,
            blueprint: sanitized,
            bonusBiomass: clampedBonus,
            ready,
          },
          cur.hostPeerId || undefined
        );
      }
    },
    [broadcastLobbySync]
  );

  // Auto-launch countdown on Host when all connected human players have locked in their draft
  useEffect(() => {
    if (screen !== "MP_DRAFT" || !mpIsHost || !mpDraftSeries) {
      setMpDraftCountdownSec(null);
      return;
    }
    const humanStandings = mpDraftSeries.standings.filter((s) => s.isHuman);
    const allLocked =
      humanStandings.length > 0 && humanStandings.every((s) => s.roundReady);
    if (!allLocked) {
      setMpDraftCountdownSec(null);
      return;
    }

    let remaining = 3;
    setMpDraftCountdownSec(remaining);
    const timer = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearInterval(timer);
        setMpDraftCountdownSec(null);
        launchHostMatch(false);
      } else {
        setMpDraftCountdownSec(remaining);
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [screen, mpIsHost, mpDraftSeries, launchHostMatch]);

  const mpDraftCorePlan: CoreBodyPlanId = mpDraftBlueprint.coreBodyPlan ?? "DRIFTER";
  const mpDraftBiomassBudget = mpDraftSeries
    ? getGauntletBiomassBudget(
        mpDraftSeries.roundIndex,
        mpDraftCorePlan,
        mpDraftBonusBiomass
      )
    : mpRoomConfig.biomassBudget;

  const handleMpDraftSelectCorePlan = useCallback(
    (plan: CoreBodyPlanId) => {
      soundEngine.unlock();
      const cur = mpStateRef.current;
      const selfMember = cur.members.find((m) => m.peerId === cur.localPeerId);
      const assignedColor = selfMember?.color ?? cur.localBlueprint.color;
      const starter: CreatureBlueprint = {
        ...cloneBlueprint(createMultiplayerDraftStarterBlueprint(plan)),
        id: `mp-${cur.localPeerId}`,
        name: `${cur.localName}'s Hunter`,
        color: assignedColor,
      };
      cur.localBlueprint = starter;
      setMpLocalBlueprint(starter);
      setMpDraftBlueprint(starter);
      setMpDraftBench([]);
      setMpDraftCoreChosen(true);
      setMpDraftNemesisHint(null);
      setMpDraftLockedIn(false);
      setMpDraftQueue([]);
      syncLocalDraftState(starter, mpDraftBonusBiomass, false);
    },
    [mpDraftBonusBiomass, syncLocalDraftState]
  );

  const handleMpDraftUpdateBlueprint = useCallback(
    (nextBp: CreatureBlueprint) => {
      setMpDraftBlueprint(nextBp);
      if (mpDraftLockedIn) {
        syncLocalDraftState(nextBp, mpDraftBonusBiomass, false);
      }
    },
    [mpDraftLockedIn, mpDraftBonusBiomass, syncLocalDraftState]
  );

  const handleMpDraftUpdateBench = useCallback(
    (nextBench: OrganId[]) => {
      setMpDraftBench(nextBench);
      if (mpDraftLockedIn) {
        syncLocalDraftState(mpDraftBlueprint, mpDraftBonusBiomass, false);
      }
    },
    [mpDraftLockedIn, mpDraftBlueprint, mpDraftBonusBiomass, syncLocalDraftState]
  );

  const handleMpDraftClaimOffer = useCallback(
    (offer: DraftOffer) => {
      soundEngine.unlock();
      if (offer.kind === "ORGAN") {
        const autoNode = findAutoSnapNode(
          mpDraftBlueprint.organs,
          offer.organId,
          mpDraftBiomassBudget,
          mpDraftCorePlan
        );
        if (autoNode) {
          const next: CreatureBlueprint = {
            ...mpDraftBlueprint,
            organs: [...mpDraftBlueprint.organs, autoNode],
          };
          setMpDraftBlueprint(next);
          syncLocalDraftState(next, mpDraftBonusBiomass, false);
        } else {
          setMpDraftBench((prev) => [...prev, offer.organId]);
        }
      } else {
        const curMuts = mpDraftBlueprint.mutations ?? [];
        if (!curMuts.includes(offer.mutationId)) {
          const nextMuts =
            curMuts.length < 2
              ? [...curMuts, offer.mutationId]
              : [curMuts[1], offer.mutationId];
          const next: CreatureBlueprint = {
            ...mpDraftBlueprint,
            mutations: nextMuts,
          };
          setMpDraftBlueprint(next);
          syncLocalDraftState(next, mpDraftBonusBiomass, false);
        }
      }
      setMpDraftQueue((prev) => prev.slice(1));
    },
    [
      mpDraftBlueprint,
      mpDraftBiomassBudget,
      mpDraftCorePlan,
      mpDraftBonusBiomass,
      syncLocalDraftState,
    ]
  );

  const handleMpDraftReroll = useCallback(() => {
    if (mpDraftFreeRerolls <= 0) return;
    soundEngine.unlock();
    const nextNonce = mpDraftRerollNonce + 1;
    setMpDraftRerollNonce(nextNonce);
    setMpDraftFreeRerolls((r) => Math.max(0, r - 1));
    const cur = mpStateRef.current;
    const roundIdx = cur.draftSeries?.roundIndex ?? 0;
    const seed =
      (cur.draftSeries?.seriesSeed ?? 4201) +
      nextNonce * 173 +
      roundIdx * 31 +
      hashPeerSeed(cur.localPeerId || cur.localName);
    const equippedMuts = mpDraftBlueprint.mutations ?? [];

    setMpDraftQueue((prev) => {
      if (prev.length === 0) {
        return [
          generateMixedDraftBatch(
            seed,
            equippedMuts,
            `Counter-Draft · Round ${roundIdx + 1}`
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
  }, [mpDraftFreeRerolls, mpDraftRerollNonce, mpDraftBlueprint.mutations]);

  const handleMpDraftDigestBench = useCallback(
    (benchIndex: number, reward: "BIOMASS" | "REROLL") => {
      if (benchIndex < 0 || benchIndex >= mpDraftBench.length) return;
      if (
        reward === "BIOMASS" &&
        mpDraftBonusBiomass >= SIM_CONFIG.gauntletMaxBonusBiomass
      ) {
        return;
      }
      soundEngine.unlock();
      setMpDraftBench((prev) => prev.filter((_, i) => i !== benchIndex));
      if (reward === "BIOMASS") {
        const nextBonus = Math.min(
          SIM_CONFIG.gauntletMaxBonusBiomass,
          mpDraftBonusBiomass + 1
        );
        setMpDraftBonusBiomass(nextBonus);
        if (mpDraftLockedIn) {
          syncLocalDraftState(mpDraftBlueprint, nextBonus, false);
        }
      } else {
        setMpDraftFreeRerolls((r) => r + 1);
      }
    },
    [
      mpDraftBench.length,
      mpDraftBonusBiomass,
      mpDraftLockedIn,
      mpDraftBlueprint,
      syncLocalDraftState,
    ]
  );

  const handleMpDraftToggleLockIn = useCallback(() => {
    soundEngine.unlock();
    syncLocalDraftState(mpDraftBlueprint, mpDraftBonusBiomass, !mpDraftLockedIn);
  }, [mpDraftBlueprint, mpDraftBonusBiomass, mpDraftLockedIn, syncLocalDraftState]);

  const handleHostLaunchDraftRound = useCallback(() => {
    const cur = mpStateRef.current;
    if (!cur.isHost) return;
    // Ensure host's latest edited blueprint is synced before spawning
    syncLocalDraftState(mpDraftBlueprint, mpDraftBonusBiomass, true);
    launchHostMatch(false);
  }, [mpDraftBlueprint, mpDraftBonusBiomass, syncLocalDraftState, launchHostMatch]);

  const handleHostReturnToLobby = useCallback(() => {
    const cur = mpStateRef.current;
    if (!cur.isHost) return;
    cur.phase = "LOBBY";
    cur.draftSeries = null;
    cur.activeMatch = null;
    mpDraftInitKeyRef.current = "";
    const nextMembers = cur.members
      .filter((m) => !mpDropsRef.current.has(m.peerId))
      .map((m) => ({
        ...m,
        ready: m.isHost ? true : false,
      }));
    mpDropsRef.current.clear();
    mpForfeitsRef.current.clear();
    const restoredBots = cur.bots.map((b) => {
      const arch = BOT_ARCHETYPES[b.archetypeIndex % BOT_ARCHETYPES.length];
      return {
        ...b,
        blueprint: sanitizeBlueprintForBudget(
          {
            ...cloneBlueprint(arch.blueprint),
            id: `mp-bot-${b.botId}`,
          },
          cur.roomConfig.biomassBudget,
          arch.blueprint.color
        ),
      };
    });
    cur.members = nextMembers;
    cur.bots = restoredBots;
    setMpMembers(nextMembers);
    setMpBots(restoredBots);
    setMpDraftSeries(null);
    setMpDraftLockedIn(false);
    setMpDraftCountdownSec(null);
    setMpActiveMatch(null);
    netManagerRef.current?.sendControl({ type: "returnToLobby" });
    broadcastLobbySync();
    setScreen("MP_LOBBY");
  }, [broadcastLobbySync]);

  returnToLobbyRef.current = handleHostReturnToLobby;

  // ============================================================================
  // Single-Player State & Handlers (Preserved 100%)
  // ============================================================================

  const coreBodyPlan: CoreBodyPlanId = blueprint.coreBodyPlan ?? "DRIFTER";
  const biomassBudget =
    mode === "GAUNTLET"
      ? getGauntletBiomassBudget(roundIndex, coreBodyPlan, bonusBiomass)
      : mode === "LIVE_GRAFT_PIT"
      ? SIM_CONFIG.liveGraftStartBiomass
      : mode === "LEVIATHAN_HUNT"
      ? SIM_CONFIG.bossRaidHunterBudget
      : SIM_CONFIG.sandboxBiomassCap;

  const adaptBlueprintForSoloMode = useCallback((nextMode: GameMode) => {
    if (nextMode === "LIVE_GRAFT_PIT") {
      setBlueprint((prev) => {
        if (computeTotalBiomass(prev.organs) <= SIM_CONFIG.liveGraftStartBiomass && prev.organs.length > 0) {
          return prev;
        }
        return {
          ...createLarvaBlueprint(prev.coreBodyPlan ?? "DRIFTER", prev.color, prev.name),
          id: prev.id,
        };
      });
    } else if (nextMode === "LEVIATHAN_HUNT") {
      setBlueprint((prev) => {
        if (computeTotalBiomass(prev.organs) <= SIM_CONFIG.bossRaidHunterBudget) {
          return prev;
        }
        return sanitizeBlueprintForBudget(prev, SIM_CONFIG.bossRaidHunterBudget, prev.color);
      });
    }
  }, []);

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
    setDraftQueue([generateMixedDraftBatch(seedOffset, [], "Starter Evolution")]);
  }, []);

  const handleChangeControlScheme = useCallback((next: ControlScheme) => {
    setControlScheme(next);
    try {
      window.localStorage.setItem(CONTROL_SCHEME_KEY, next);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const handleToggleMute = useCallback(() => {
    soundEngine.unlock();
    setMuted((prev) => {
      const next = !prev;
      soundEngine.setMuted(next);
      return next;
    });
  }, []);

  const handleVolumeChange = useCallback((next: number) => {
    soundEngine.unlock();
    soundEngine.setVolume(next);
    setVolume(next);
    if (next > 0) {
      soundEngine.setMuted(false);
      setMuted(false);
    }
  }, []);

  const handleStartFromTitle = useCallback(
    (selectedMode: GameMode) => {
      soundEngine.unlock();
      setMode(selectedMode);
      if (selectedMode === "GAUNTLET") {
        resetGauntletRun(matchSeed + 23);
      } else {
        setDraftQueue([]);
        setNemesisHint(null);
        adaptBlueprintForSoloMode(selectedMode);
      }
      setScreen("LAB");
    },
    [matchSeed, resetGauntletRun, adaptBlueprintForSoloMode]
  );

  const handleModeChange = useCallback(
    (nextMode: GameMode) => {
      soundEngine.unlock();
      setMode(nextMode);
      setScreen("LAB");
      if (nextMode === "GAUNTLET") {
        resetGauntletRun(matchSeed + 23);
      } else {
        setDraftQueue([]);
        setNemesisHint(null);
        adaptBlueprintForSoloMode(nextMode);
      }
    },
    [matchSeed, resetGauntletRun, adaptBlueprintForSoloMode]
  );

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
            "Starter Evolution"
          ),
        ]);
      } else if (mode === "LIVE_GRAFT_PIT") {
        setBlueprint((prev) => ({
          ...createLarvaBlueprint(plan, prev.color, prev.name),
          id: prev.id,
        }));
      } else if (mode === "LEVIATHAN_HUNT") {
        setBlueprint((prev) =>
          sanitizeBlueprintForBudget(
            rescaleBlueprintForCorePlan(prev, plan),
            SIM_CONFIG.bossRaidHunterBudget,
            prev.color
          )
        );
      } else {
        setBlueprint((prev) => rescaleBlueprintForCorePlan(prev, plan));
      }
    },
    [mode, matchSeed]
  );

  const handleClaimDraft = useCallback(
    (offer: DraftOffer) => {
      soundEngine.unlock();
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
            `Counter-Draft · Round ${roundIndex + 1}`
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
                  `Round ${nextRound + 1} Evolution`
                ),
              ]);
            }
            setScreen("LAB");
          }
        } else {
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
    if (mode === "LIVE_GRAFT_PIT") {
      return createLiveGraftBotLarvae(matchSeed, 4);
    }
    if (mode === "LEVIATHAN_HUNT") {
      return [createLeviathanBossBlueprint()];
    }
    return [BOT_ARCHETYPES[opponentIndex % BOT_ARCHETYPES.length].blueprint];
  }, [mode, roundIndex, opponentIndex, matchSeed]);

  const soloSpawns = useMemo<CreatureSpawnSpec[] | undefined>(() => {
    if (mode === "LIVE_GRAFT_PIT") {
      let playerLarva = sanitizeBlueprintForBudget(
        blueprint,
        SIM_CONFIG.liveGraftStartBiomass,
        blueprint.color
      );
      if (playerLarva.organs.length === 0) {
        playerLarva = {
          ...createLarvaBlueprint(
            blueprint.coreBodyPlan ?? "DRIFTER",
            blueprint.color,
            blueprint.name
          ),
          id: blueprint.id,
        };
      }
      const rivalLarvae = createLiveGraftBotLarvae(matchSeed, 4);
      return [
        { blueprint: playerLarva, isPlayer: true, isHuman: true },
        ...rivalLarvae.map((bp) => ({ blueprint: bp, isPlayer: false, isHuman: false })),
      ];
    }
    if (mode === "LEVIATHAN_HUNT") {
      const playerHunter = sanitizeBlueprintForBudget(
        blueprint,
        SIM_CONFIG.bossRaidHunterBudget,
        blueprint.color
      );
      const allies = createRaidAllyBlueprints(matchSeed, 2);
      const bossBp = createLeviathanBossBlueprint();
      return [
        {
          blueprint: playerHunter,
          isPlayer: true,
          isHuman: true,
          teamId: HUNTER_TEAM_ID,
        },
        ...allies.map((allyBp) => ({
          blueprint: allyBp,
          isPlayer: false,
          isHuman: false,
          teamId: HUNTER_TEAM_ID,
        })),
        {
          blueprint: bossBp,
          isPlayer: false,
          isHuman: false,
          teamId: BOSS_TEAM_ID,
          isBoss: true,
          bossScale: SIM_CONFIG.bossCoreScale,
          maxHpOverride: getLeviathanBossMaxHp(3),
          coreMassOverride: SIM_CONFIG.bossCoreMass,
        },
      ];
    }
    return undefined;
  }, [mode, blueprint, matchSeed]);

  const activeDraftBatch = draftQueue[0] ?? null;

  const mpSelfColor =
    mpMembers.find((m) => m.peerId === mpLocalPeerId)?.color ?? mpLocalBlueprint.color;

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#040b12] text-slate-100">
      {screen === "TITLE" ? (
        <TitleScreen
          mode={mode}
          controlScheme={controlScheme}
          muted={muted}
          initialInvite={initialInvite}
          notice={titleNotice}
          onDismissNotice={() => setTitleNotice(null)}
          onSelectMode={setMode}
          onChangeControlScheme={handleChangeControlScheme}
          onToggleMute={handleToggleMute}
          onStartGame={handleStartFromTitle}
          onOpenGuide={() => setGuideOpen(true)}
          onJoinMultiplayer={handleJoinMultiplayer}
        />
      ) : screen === "LAB" ? (
        <CreatureLab
          mode={mode}
          controlScheme={controlScheme}
          muted={muted}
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
          onChangeMode={handleModeChange}
          onSelectCorePlan={handleSelectCorePlan}
          onUpdateBlueprint={setBlueprint}
          onUpdateBench={setOwnedBench}
          onClaimDraft={handleClaimDraft}
          onRerollDraft={handleRerollDraft}
          onDigestBenchOrgan={handleDigestBenchOrgan}
          onOpenSettings={() => setSettingsOpen(true)}
          onBackToTitle={() => setScreen("TITLE")}
          onEnterArena={handleEnterArena}
        />
      ) : screen === "ARENA" ? (
        <ArenaView
          mode={mode}
          controlScheme={controlScheme}
          muted={muted}
          volume={volume}
          onToggleMute={handleToggleMute}
          onChangeVolume={handleVolumeChange}
          onChangeControlScheme={handleChangeControlScheme}
          roundIndex={roundIndex}
          gauntletHearts={hearts}
          seed={matchSeed}
          playerBlueprint={blueprint}
          opponentBlueprints={opponentBlueprints}
          soloSpawns={soloSpawns}
          onMatchComplete={handleMatchComplete}
          onRematch={handleRematch}
          onBackToLab={() => setScreen("LAB")}
          onBackToTitle={() => setScreen("TITLE")}
        />
      ) : screen === "MP_LOBBY" ? (
        <LobbyOverlay
          roomSlug={mpRoomSlug}
          password={mpPassword}
          isHost={mpIsHost}
          localPeerId={mpLocalPeerId}
          hostConnected={mpHostConnected}
          roomConfig={mpRoomConfig}
          members={mpMembers}
          bots={mpBots}
          localBlueprint={mpLocalBlueprint}
          localReady={mpLocalReady}
          diagnostics={mpDiagnostics}
          muted={muted}
          onUpdateRoomConfig={handleMpUpdateRoomConfig}
          onAddBot={handleMpAddBot}
          onFillBots={handleMpFillBots}
          onRemoveBot={handleMpRemoveBot}
          onKickMember={handleMpKickMember}
          onToggleReady={handleMpToggleReady}
          onOpenLab={handleMpOpenLab}
          onStartMatch={handleHostStartFromLobby}
          onOpenSettings={() => setSettingsOpen(true)}
          onLeaveRoom={() => leaveMultiplayer()}
        />
      ) : screen === "MP_LAB" ? (
        <CreatureLab
          mode={
            mpRoomConfig.mode === "LIVE_GRAFT_PIT"
              ? "LIVE_GRAFT_PIT"
              : mpRoomConfig.mode === "LEVIATHAN_HUNT"
              ? "LEVIATHAN_HUNT"
              : "SANDBOX"
          }
          controlScheme={controlScheme}
          muted={muted}
          roundIndex={0}
          hearts={3}
          bonusBiomass={0}
          freeRerolls={0}
          coreChosenForRun={true}
          nemesisHint={null}
          onDismissNemesisHint={() => {}}
          biomassBudget={mpRoomConfig.biomassBudget}
          blueprint={mpDraftBlueprint}
          ownedBench={[]}
          draftBatch={null}
          opponentIndex={0}
          onChangeOpponentIndex={() => {}}
          onChangeMode={() => {}}
          onSelectCorePlan={handleMpSelectCorePlan}
          onUpdateBlueprint={setMpDraftBlueprint}
          onUpdateBench={() => {}}
          onClaimDraft={() => {}}
          onRerollDraft={() => {}}
          onDigestBenchOrgan={() => {}}
          onOpenSettings={() => setSettingsOpen(true)}
          onBackToTitle={() => setScreen("MP_LOBBY")}
          onEnterArena={handleMpSaveLabToLobby}
          multiplayerContext={{
            roomName: mpRoomSlug,
            playerColor: mpSelfColor,
            onSaveToLobby: handleMpSaveLabToLobby,
            onBackToLobby: () => setScreen("MP_LOBBY"),
          }}
        />
      ) : screen === "MP_DRAFT" && mpDraftSeries ? (
        <CreatureLab
          mode="GAUNTLET"
          controlScheme={controlScheme}
          muted={muted}
          roundIndex={mpDraftSeries.roundIndex}
          hearts={SIM_CONFIG.gauntletMaxHearts}
          bonusBiomass={mpDraftBonusBiomass}
          freeRerolls={mpDraftFreeRerolls}
          coreChosenForRun={mpDraftCoreChosen}
          nemesisHint={mpDraftNemesisHint}
          onDismissNemesisHint={() => setMpDraftNemesisHint(null)}
          biomassBudget={mpDraftBiomassBudget}
          blueprint={mpDraftBlueprint}
          ownedBench={mpDraftBench}
          draftBatch={mpDraftQueue[0] ?? null}
          opponentIndex={0}
          onChangeOpponentIndex={() => {}}
          onChangeMode={() => {}}
          onSelectCorePlan={handleMpDraftSelectCorePlan}
          onUpdateBlueprint={handleMpDraftUpdateBlueprint}
          onUpdateBench={handleMpDraftUpdateBench}
          onClaimDraft={handleMpDraftClaimOffer}
          onRerollDraft={handleMpDraftReroll}
          onDigestBenchOrgan={handleMpDraftDigestBench}
          onOpenSettings={() => setSettingsOpen(true)}
          onBackToTitle={() =>
            mpIsHost ? handleHostReturnToLobby() : leaveMultiplayer()
          }
          onEnterArena={handleMpDraftToggleLockIn}
          multiplayerContext={{
            roomName: mpRoomSlug,
            playerColor: mpSelfColor,
            onSaveToLobby: handleMpDraftToggleLockIn,
            onBackToLobby: () =>
              mpIsHost ? handleHostReturnToLobby() : leaveMultiplayer(),
            draft: {
              isHost: mpIsHost,
              localPeerId: mpLocalPeerId,
              series: mpDraftSeries,
              localLockedIn: mpDraftLockedIn,
              autoLaunchCountdownSec: mpDraftCountdownSec,
              onToggleLockIn: handleMpDraftToggleLockIn,
              onHostLaunchRound: handleHostLaunchDraftRound,
            },
          }}
        />
      ) : mpActiveMatch ? (
        <ArenaView
          key={mpActiveMatch.matchId}
          mode={
            mpRoomConfig.mode === "DRAFT_GAUNTLET"
              ? "GAUNTLET"
              : mpRoomConfig.mode === "LIVE_GRAFT_PIT"
              ? "LIVE_GRAFT_PIT"
              : mpRoomConfig.mode === "LEVIATHAN_HUNT"
              ? "LEVIATHAN_HUNT"
              : mpRoomConfig.mode === "CHAOS_PIT"
              ? "CHAOS_PIT"
              : "SANDBOX"
          }
          controlScheme={controlScheme}
          muted={muted}
          volume={volume}
          onToggleMute={handleToggleMute}
          onChangeVolume={handleVolumeChange}
          onChangeControlScheme={handleChangeControlScheme}
          roundIndex={mpDraftSeries?.roundIndex ?? 0}
          seed={mpActiveMatch.seed}
          playerBlueprint={mpLocalBlueprint}
          opponentBlueprints={EMPTY_BLUEPRINTS}
          onMatchComplete={() => {}}
          onRematch={() => launchHostMatch(true)}
          onBackToLab={handleHostReturnToLobby}
          onBackToTitle={() => leaveMultiplayer()}
          netManager={netManagerRef.current}
          isHost={mpIsHost}
          localPeerId={mpLocalPeerId}
          hostPeerId={mpHostPeerId}
          peerToCreatureId={mpActiveMatch.peerToCreatureId}
          matchId={mpActiveMatch.matchId}
          multiplayerSpawns={mpActiveMatch.spawns}
          enableArenaToys={mpRoomConfig.enableArenaToys}
          enableBlooms={mpRoomConfig.enableBlooms}
          netDiagnostics={mpDiagnostics}
          remoteInputsRef={remoteInputsRef}
          incomingSnapshotHandlerRef={incomingSnapshotHandlerRef}
          incomingStatusHandlerRef={incomingStatusHandlerRef}
          dropsRef={mpDropsRef}
          forfeitsRef={mpForfeitsRef}
          onReturnToLobby={handleHostReturnToLobby}
          onHostRematch={() => launchHostMatch(true)}
          onLeaveMultiplayer={() => leaveMultiplayer()}
          draftSeries={mpDraftSeries}
          onMpMatchEnd={handleMpMatchEnd}
          onHostNextDraftRound={handleHostAdvanceDraftRound}
          onHostNewDraftSeries={startHostDraftSeries}
        />
      ) : null}

      {/* Duels already show this on the pause overlay and result panel */}
      {mpToast && !(screen === "MP_ARENA" && mpActiveMatch?.spawns.length === 2) && (
        <div
          role="status"
          className="fixed bottom-14 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl bg-[#0b1c2c] border border-cyan-500/40 text-sm text-slate-100 shadow-lg pointer-events-none"
        >
          {mpToast}
        </div>
      )}

      {settingsOpen && (
        <SettingsPopover
          muted={muted}
          volume={volume}
          controlScheme={controlScheme}
          onToggleMute={handleToggleMute}
          onChangeVolume={handleVolumeChange}
          onChangeControlScheme={handleChangeControlScheme}
          onOpenGuide={() => setGuideOpen(true)}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {guideOpen && <CombatGuideModal onClose={() => setGuideOpen(false)} />}
    </div>
  );
}

export default App;
