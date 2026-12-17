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
  generatePeerId,
  parseInviteFromUrl,
  sanitizeBlueprintForBudget,
  slugifyRoomName,
  unpackControlInput,
  type LobbyBotSlot,
  type LobbyMember,
  type MatchSpawnEntry,
  type NetMessage,
  type RoomConfig,
} from "./net/network.ts";
import type { PackedSnapshot } from "./net/snapshotCodec.ts";
import {
  BOT_ARCHETYPES,
  PLAYER_STARTER_BLUEPRINT,
  createStarterBlueprint,
} from "./sim/botAI.ts";
import { rescaleBlueprintForCorePlan, snapOrganToSurface } from "./sim/organs.ts";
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
import { ArenaView } from "./ui/ArenaView.tsx";
import { CreatureLab, type DraftBatch, type DraftOffer } from "./ui/CreatureLab.tsx";
import { LobbyOverlay } from "./ui/LobbyOverlay.tsx";
import { SettingsPopover } from "./ui/SettingsPopover.tsx";
import { TitleScreen } from "./ui/TitleScreen.tsx";

type ScreenState = "TITLE" | "LAB" | "ARENA" | "MP_LOBBY" | "MP_LAB" | "MP_ARENA";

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

  // High-frequency refs (avoid React re-renders at 30-60 Hz)
  const netManagerRef = useRef<P2PNetworkManager | null>(null);
  const remoteInputsRef = useRef<Record<number, ControlInput>>({});
  const incomingSnapshotHandlerRef = useRef<
    ((matchId: string, packed: PackedSnapshot) => void) | null
  >(null);
  const mpTimersRef = useRef<{
    heartbeat: ReturnType<typeof setInterval> | null;
    helloRetry: ReturnType<typeof setInterval> | null;
  }>({ heartbeat: null, helloRetry: null });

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
    phase: "LOBBY" | "MATCH";
    activeMatch: ActiveMpMatch | null;
    nextBotSeq: number;
    nextMatchSeq: number;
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
    activeMatch: null,
    nextBotSeq: 1,
    nextMatchSeq: 1,
  });

  useEffect(() => {
    mpStateRef.current.screen = screen;
  }, [screen]);

  const stopMpTimers = useCallback(() => {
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
    (noticeMessage?: string) => {
      stopMpTimers();
      netManagerRef.current?.close();
      netManagerRef.current = null;
      remoteInputsRef.current = {};
      incomingSnapshotHandlerRef.current = null;

      mpStateRef.current.hostConnected = false;
      mpStateRef.current.phase = "LOBBY";
      mpStateRef.current.activeMatch = null;
      mpStateRef.current.members = [];
      mpStateRef.current.bots = [];

      setMpHostConnected(false);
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
      activeMatch: st.activeMatch
        ? {
            matchId: st.activeMatch.matchId,
            seed: st.activeMatch.seed,
            spawns: st.activeMatch.spawns,
          }
        : undefined,
    });
  }, []);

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
    }) => {
      soundEngine.unlock();
      stopMpTimers();
      netManagerRef.current?.close();
      netManagerRef.current = null;
      remoteInputsRef.current = {};
      clearInviteParamsFromUrl();
      setInitialInvite(null);
      setTitleNotice(null);

      const localPeerId = generatePeerId();
      const slug = slugifyRoomName(params.roomName);
      const pwd = params.password.trim();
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
      st.activeMatch = null;
      st.nextBotSeq = 1;
      st.nextMatchSeq = 1;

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
      setMpActiveMatch(null);

      const handleNetMessage = (msg: NetMessage, fromPeerId: string) => {
        const cur = mpStateRef.current;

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

        // Control messages
        if (cur.isHost) {
          switch (msg.type) {
            case "hello": {
              const existingIdx = cur.members.findIndex((m) => m.peerId === fromPeerId);
              if (existingIdx >= 0) {
                const prev = cur.members[existingIdx];
                const sanitized = sanitizeBlueprintForBudget(
                  { ...msg.blueprint, color: prev.color },
                  cur.roomConfig.biomassBudget,
                  prev.color
                );
                const nextMembers = cur.members.slice();
                nextMembers[existingIdx] = {
                  ...prev,
                  name: msg.name.trim().slice(0, 20) || prev.name,
                  blueprint: sanitized,
                  ready: msg.ready,
                  connected: true,
                };
                cur.members = nextMembers;
                setMpMembers(nextMembers);
                broadcastLobbySync();
                return;
              }

              if (cur.phase === "MATCH") {
                netManagerRef.current?.sendControl(
                  {
                    type: "kick",
                    targetPeerId: fromPeerId,
                    reason: "A match is already in progress in this room.",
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

            case "leave": {
              const nextMembers = cur.members.filter((m) => m.peerId !== fromPeerId);
              if (nextMembers.length !== cur.members.length) {
                cur.members = nextMembers;
                setMpMembers(nextMembers);
                if (cur.activeMatch) {
                  const cid = cur.activeMatch.peerToCreatureId[fromPeerId];
                  if (cid !== undefined) delete remoteInputsRef.current[cid];
                }
                broadcastLobbySync();
              }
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
                if (mpTimersRef.current.helloRetry) {
                  clearInterval(mpTimersRef.current.helloRetry);
                  mpTimersRef.current.helloRetry = null;
                }
                const prevBpJson = JSON.stringify(cur.localBlueprint);
                const nextBpJson = JSON.stringify(selfEntry.blueprint);
                if (prevBpJson !== nextBpJson) {
                  cur.localBlueprint = selfEntry.blueprint;
                  setMpLocalBlueprint(selfEntry.blueprint);
                }
                if (cur.localReady !== selfEntry.ready) {
                  cur.localReady = selfEntry.ready;
                  setMpLocalReady(selfEntry.ready);
                }
              }

              if (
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
              }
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
              cur.activeMatch = null;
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
            const nextMembers = cur.members.filter((m) => m.peerId !== timedOutPeerId);
            if (nextMembers.length !== cur.members.length) {
              cur.members = nextMembers;
              setMpMembers(nextMembers);
              if (cur.activeMatch) {
                const cid = cur.activeMatch.peerToCreatureId[timedOutPeerId];
                if (cid !== undefined) delete remoteInputsRef.current[cid];
              }
              broadcastLobbySync();
            }
          } else if (cur.hostConnected && timedOutPeerId === cur.hostPeerId) {
            leaveMultiplayer("Lost connection to the room host.");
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
          if (!cur.hostConnected || !cur.members.some((m) => m.peerId === cur.localPeerId)) {
            sendHello();
          }
        }, 1200);
      }
    },
    [stopMpTimers, broadcastLobbySync, pickNextPlayerColor, leaveMultiplayer]
  );

  // ============================================================================
  // Multiplayer Lobby & Lab Handlers
  // ============================================================================

  const handleMpUpdateRoomConfig = useCallback(
    (nextConfig: RoomConfig) => {
      const cur = mpStateRef.current;
      if (!cur.isHost) return;
      cur.roomConfig = nextConfig;

      // Trim bots if maxSlots decreased
      const maxBotsAllowed = Math.max(0, nextConfig.maxSlots - cur.members.length);
      const trimmedBots = cur.bots.slice(0, maxBotsAllowed).map((b) => ({
        ...b,
        blueprint: sanitizeBlueprintForBudget(
          b.blueprint,
          nextConfig.biomassBudget,
          b.blueprint.color
        ),
      }));

      // Clamp all member blueprints to the new shared Biomass budget
      const clampedMembers = cur.members.map((m) => ({
        ...m,
        blueprint: sanitizeBlueprintForBudget(
          m.blueprint,
          nextConfig.biomassBudget,
          m.color
        ),
      }));

      cur.bots = trimmedBots;
      cur.members = clampedMembers;
      const self = clampedMembers.find((m) => m.peerId === cur.localPeerId);
      if (self) {
        cur.localBlueprint = self.blueprint;
        setMpLocalBlueprint(self.blueprint);
      }

      setMpRoomConfig(nextConfig);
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
      if (totalSlots < 2) return;

      const matchSeq = cur.nextMatchSeq++;
      const matchId = `m_${Date.now().toString(36)}_${matchSeq}`;
      const seed = Math.floor(1000 + Math.random() * 899_000);

      const spawns: MatchSpawnEntry[] = [];
      let creatureId = 1;

      for (let i = 0; i < cur.members.length; i++) {
        const m = cur.members[i];
        const bp = sanitizeBlueprintForBudget(
          {
            ...cloneBlueprint(m.blueprint),
            id: `mp-${m.peerId}`,
            color: m.color,
          },
          cur.roomConfig.biomassBudget,
          m.color
        );
        spawns.push({
          slotId: m.peerId,
          creatureId: creatureId++,
          peerId: m.peerId,
          isHuman: true,
          name: m.name,
          blueprint: bp,
        });
      }

      for (let i = 0; i < cur.bots.length; i++) {
        const b = cur.bots[i];
        const bp = sanitizeBlueprintForBudget(
          {
            ...cloneBlueprint(b.blueprint),
            id: `mp-bot-${b.botId}`,
          },
          cur.roomConfig.biomassBudget,
          b.blueprint.color
        );
        spawns.push({
          slotId: b.botId,
          creatureId: creatureId++,
          isHuman: false,
          name: bp.name,
          blueprint: bp,
        });
      }

      const nextMatch: ActiveMpMatch = {
        matchId,
        seed,
        spawns,
        peerToCreatureId: buildPeerToCreatureMap(spawns),
      };

      remoteInputsRef.current = {};
      cur.phase = "MATCH";
      cur.activeMatch = nextMatch;
      setMpActiveMatch(nextMatch);

      netManagerRef.current?.sendControl({
        type: isRematch ? "rematch" : "startMatch",
        matchId,
        seed,
        roomConfig: cur.roomConfig,
        spawns,
      });
      broadcastLobbySync();
      setScreen("MP_ARENA");
    },
    [broadcastLobbySync]
  );

  const handleHostReturnToLobby = useCallback(() => {
    const cur = mpStateRef.current;
    if (!cur.isHost) return;
    cur.phase = "LOBBY";
    cur.activeMatch = null;
    const nextMembers = cur.members.map((m) => ({
      ...m,
      ready: m.isHost ? true : false,
    }));
    cur.members = nextMembers;
    setMpMembers(nextMembers);
    setMpActiveMatch(null);
    netManagerRef.current?.sendControl({ type: "returnToLobby" });
    broadcastLobbySync();
    setScreen("MP_LOBBY");
  }, [broadcastLobbySync]);

  // ============================================================================
  // Single-Player State & Handlers (Preserved 100%)
  // ============================================================================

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
      }
      setScreen("LAB");
    },
    [matchSeed, resetGauntletRun]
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
      }
    },
    [matchSeed, resetGauntletRun]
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
    return [BOT_ARCHETYPES[opponentIndex % BOT_ARCHETYPES.length].blueprint];
  }, [mode, roundIndex, opponentIndex]);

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
          onStartMatch={() => launchHostMatch(false)}
          onOpenSettings={() => setSettingsOpen(true)}
          onLeaveRoom={() => leaveMultiplayer()}
        />
      ) : screen === "MP_LAB" ? (
        <CreatureLab
          mode="SANDBOX"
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
      ) : mpActiveMatch ? (
        <ArenaView
          key={mpActiveMatch.matchId}
          mode={mpRoomConfig.mode === "CHAOS_PIT" ? "CHAOS_PIT" : "SANDBOX"}
          controlScheme={controlScheme}
          muted={muted}
          volume={volume}
          onToggleMute={handleToggleMute}
          onChangeVolume={handleVolumeChange}
          onChangeControlScheme={handleChangeControlScheme}
          roundIndex={0}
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
          onReturnToLobby={handleHostReturnToLobby}
          onHostRematch={() => launchHostMatch(true)}
          onLeaveMultiplayer={() => leaveMultiplayer()}
        />
      ) : null}

      {settingsOpen && (
        <SettingsPopover
          muted={muted}
          volume={volume}
          controlScheme={controlScheme}
          onToggleMute={handleToggleMute}
          onChangeVolume={handleVolumeChange}
          onChangeControlScheme={handleChangeControlScheme}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
}

export default App;
