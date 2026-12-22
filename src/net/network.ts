import { joinRoom, type MessageAction, type Room } from "trystero";
import { ALL_MUTATION_IDS, ALL_ORGAN_IDS, CORE_BODY_PLANS, ORGAN_SPECS, SIM_CONFIG } from "../config.ts";
import { computeTotalBiomass, getDescendantNodeIds } from "../sim/organs.ts";
import type {
  ControlInput,
  ControlScheme,
  CoreBodyPlanId,
  CreatureBlueprint,
  MutationId,
  OrganNode,
} from "../sim/types.ts";
import {
  NetworkDiagnostics,
  type NetworkDiagnosticsSummary,
  type PeerTransport,
} from "./diagnostics.ts";
import { MqttRoomRelay, sha256Hex } from "./mqttRelay.ts";
import type { PackedSnapshot } from "./snapshotCodec.ts";

// 6 verified port-443 Nostr signaling relays for WebRTC DataChannels
export const NOSTR_RELAYS: string[] = [
  "wss://nos.lol",
  "wss://relay.primal.net",
  "wss://nostr.mom",
  "wss://relay.ditto.pub",
  "wss://relay.nostr.net",
  "wss://relay.wavlake.com",
];

export const MULTI_STUN_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun.cloudflare.com:3478" },
];

export const PLAYER_COLORS = [
  "#22d3ee", // Cyan
  "#fb7185", // Coral Rose
  "#a3e635", // Biolume Lime
  "#fbbf24", // Abyssal Amber
  "#c084fc", // Deep Violet
  "#2dd4bf", // Seafoam Teal
] as const;

export type MultiplayerMode =
  | "DUEL"
  | "CHAOS_PIT"
  | "DRAFT_GAUNTLET"
  | "LIVE_GRAFT_PIT"
  | "LEVIATHAN_HUNT";

export interface RoomConfig {
  mode: MultiplayerMode;
  maxSlots: number;
  biomassBudget: number;
  totalRounds?: number;
  enableArenaToys: boolean;
  enableBlooms: boolean;
}

export interface DraftPlayerStanding {
  slotId: string;        // peerId for humans, botId for bots
  isHuman: boolean;
  name: string;
  color: string;
  wins: number;
  points: number;
  lastPlacement?: number | null; // 1-based placement from the most recent round (1 = 1st)
  lastPointsDelta?: number;
  roundReady: boolean;
  bonusBiomass: number;
  coreBodyPlan?: CoreBodyPlanId;
}

export interface DraftSeriesState {
  seriesId: string;
  roundIndex: number;    // 0-based (0..totalRounds - 1)
  totalRounds: number;
  seriesSeed: number;
  standings: DraftPlayerStanding[];
  lastRoundWinnerSlotId?: string | null;
  lastRoundWinnerName?: string | null;
  lastRoundMatchId?: string | null;
  seriesFinished: boolean;
  championSlotId?: string | null;
  championName?: string | null;
}

export function computeDraftPlacementPoints(placement: number, playerCount: number): number {
  if (playerCount <= 2) {
    return placement === 1 ? 1 : 0;
  }
  if (playerCount === 3) {
    if (placement === 1) return 3;
    if (placement === 2) return 1;
    return 0;
  }
  if (playerCount === 4) {
    if (placement === 1) return 4;
    if (placement === 2) return 2;
    if (placement === 3) return 1;
    return 0;
  }
  // 5-6 players
  if (placement === 1) return 5;
  if (placement === 2) return 3;
  if (placement === 3) return 2;
  if (placement === 4) return 1;
  return 0;
}

export interface LobbyMember {
  peerId: string;
  name: string;
  isHost: boolean;
  color: string;
  blueprint: CreatureBlueprint;
  ready: boolean;
  connected: boolean;
}

export interface LobbyBotSlot {
  botId: string;
  archetypeIndex: number;
  blueprint: CreatureBlueprint;
}

export interface MatchSpawnEntry {
  slotId: string;
  creatureId: number; // Deterministic 1-based ID matching ArenaSimulation spawn order
  peerId?: string;
  isHuman: boolean;
  name: string;
  blueprint: CreatureBlueprint;
  teamId?: number;
  isBoss?: boolean;
  bossScale?: number;
  maxHpOverride?: number;
  coreMassOverride?: number;
}

export interface CompactControlInput {
  mx: number;
  my: number;
  th?: number;
  tn: number;
  b: 0 | 1;
  f: 0 | 1;
  ax?: number;
  ay?: number;
  ha?: 0 | 1;
  sc: "M" | "K" | "T";
}

export function packControlInput(input: ControlInput): CompactControlInput {
  const packed: CompactControlInput = {
    mx: Math.round(input.moveX * 100) / 100,
    my: Math.round(input.moveY * 100) / 100,
    tn: Math.round(input.turn * 100) / 100,
    b: input.boost ? 1 : 0,
    f: input.firePrimary ? 1 : 0,
    sc: input.scheme === "KEYBOARD" ? "K" : input.scheme === "TANK" ? "T" : "M",
  };
  if (input.throttle !== 0) {
    packed.th = Math.round(input.throttle * 100) / 100;
  }
  if (input.hasAimTarget && input.aimWorldX !== undefined && input.aimWorldY !== undefined) {
    packed.ax = Math.round(input.aimWorldX * 10) / 10;
    packed.ay = Math.round(input.aimWorldY * 10) / 10;
    packed.ha = 1;
  }
  return packed;
}

export function unpackControlInput(packed: CompactControlInput): ControlInput {
  const scheme: ControlScheme =
    packed.sc === "K" ? "KEYBOARD" : packed.sc === "T" ? "TANK" : "MOUSE_AIM";
  return {
    moveX: packed.mx,
    moveY: packed.my,
    throttle: packed.th ?? 0,
    turn: packed.tn,
    boost: packed.b === 1,
    firePrimary: packed.f === 1,
    aimWorldX: packed.ax,
    aimWorldY: packed.ay,
    hasAimTarget: packed.ha === 1,
    scheme,
  };
}

/** Host-authoritative "is the simulation running?" status, shown on every client. */
export interface MatchHoldStatus {
  n: number; // Increases with every status so late relay copies can be ignored
  kind: "COUNTDOWN" | "PAUSED" | "LIVE";
  tick: number; // Sim tick the match is held at
  remainingMs: number;
  resuming?: boolean; // Countdown after a pause rather than at match start
  waitingFor?: string; // Name of the disconnected player while PAUSED
}

export type NetMessage =
  | {
      type: "hello";
      peerId: string;
      name: string;
      isHost: boolean;
      blueprint: CreatureBlueprint;
      ready: boolean;
    }
  | {
      type: "lobbySync";
      hostPeerId: string;
      roomConfig: RoomConfig;
      members: LobbyMember[];
      bots: LobbyBotSlot[];
      phase: "LOBBY" | "DRAFT" | "MATCH";
      draftSeries?: DraftSeriesState;
      activeMatch?: {
        matchId: string;
        seed: number;
        spawns: MatchSpawnEntry[];
      };
    }
  | {
      type: "blueprintSync";
      peerId: string;
      blueprint: CreatureBlueprint;
    }
  | {
      type: "readyState";
      peerId: string;
      ready: boolean;
    }
  | {
      type: "startDraftRound";
      series: DraftSeriesState;
      roomConfig: RoomConfig;
    }
  | {
      type: "draftLockIn";
      peerId: string;
      blueprint: CreatureBlueprint;
      bonusBiomass: number;
      ready: boolean;
    }
  | {
      type: "roundComplete";
      matchId: string;
      series: DraftSeriesState;
    }
  | {
      type: "startMatch";
      matchId: string;
      seed: number;
      roomConfig: RoomConfig;
      spawns: MatchSpawnEntry[];
      draftSeries?: DraftSeriesState;
    }
  | {
      type: "rematch";
      matchId: string;
      seed: number;
      roomConfig: RoomConfig;
      spawns: MatchSpawnEntry[];
      draftSeries?: DraftSeriesState;
    }
  | {
      type: "returnToLobby";
    }
  | {
      type: "kick";
      targetPeerId: string;
      reason?: string;
    }
  | {
      type: "leave";
      peerId: string;
      /** True when the page is unloading (refresh / tab close), so the player may come back. */
      unload?: boolean;
    }
  | {
      type: "matchStatus";
      matchId: string;
      status: MatchHoldStatus;
    }
  | {
      type: "ping";
      id: number;
      sentAt: number;
    }
  | {
      type: "pong";
      id: number;
      sentAt: number;
      peerTime: number;
    }
  | {
      type: "input";
      peerId: string;
      creatureId: number;
      input: CompactControlInput;
    }
  | {
      type: "snapshot";
      matchId: string;
      packed: PackedSnapshot;
    };

interface WireEnvelope {
  v: 1;
  from: string;
  to?: string; // Optional target peerId
  seq: number;
  rt: 0 | 1; // 0 = control (seenControlSeqs), 1 = realtime stream (lastStreamSeq)
  msg: NetMessage;
}

// ============================================================================
// URL & Room Name Utilities
// ============================================================================

const ROOM_ADJECTIVES = [
  "abyssal",
  "pelagic",
  "crimson",
  "luminous",
  "trench",
  "coral",
  "benthic",
  "tidal",
  "sunken",
  "hadal",
];

const ROOM_NOUNS = [
  "reef",
  "kraken",
  "basin",
  "vortex",
  "spire",
  "chasm",
  "atoll",
  "current",
  "hydra",
  "vent",
];

export function generateRandomRoomName(): string {
  const adj = ROOM_ADJECTIVES[Math.floor(Math.random() * ROOM_ADJECTIVES.length)];
  const noun = ROOM_NOUNS[Math.floor(Math.random() * ROOM_NOUNS.length)];
  const num = 10 + Math.floor(Math.random() * 89);
  return `${adj}-${noun}-${num}`;
}

export function slugifyRoomName(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return cleaned || "abyssal-reef";
}

export function buildInviteUrl(roomSlug: string, password?: string): string {
  if (typeof window === "undefined") return "";
  const url = new URL(window.location.href);
  url.search = "";
  url.hash = "";
  url.searchParams.set("room", roomSlug);
  if (password && password.trim().length > 0) {
    url.searchParams.set("pwd", password.trim());
  }
  return url.toString();
}

export function parseInviteFromUrl(): { room: string; password: string } | null {
  if (typeof window === "undefined") return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const room = params.get("room");
    if (!room || !room.trim()) return null;
    const pwd = params.get("pwd") ?? "";
    return {
      room: slugifyRoomName(room),
      password: pwd.trim(),
    };
  } catch {
    return null;
  }
}

export function clearInviteParamsFromUrl(): void {
  if (typeof window === "undefined") return;
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has("room") || url.searchParams.has("pwd")) {
      url.searchParams.delete("room");
      url.searchParams.delete("pwd");
      window.history.replaceState({}, "", url.toString());
    }
  } catch {
    // Ignore history API restrictions
  }
}

export function generatePeerId(): string {
  const chars = "abcdefghjkmnpqrstuvwxyz23456789";
  let out = "p_";
  for (let i = 0; i < 10; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

/**
 * Host-side sanitization & budget enforcement for any synced CreatureBlueprint.
 * Ensures valid organ IDs, valid mutation IDs (<=2), max organ count, and Biomass <= roomBudget.
 */
export function sanitizeBlueprintForBudget(
  raw: CreatureBlueprint,
  biomassBudget: number,
  fallbackColor: string
): CreatureBlueprint {
  const validPlan: CoreBodyPlanId =
    raw.coreBodyPlan && raw.coreBodyPlan in CORE_BODY_PLANS
      ? raw.coreBodyPlan
      : "DRIFTER";
  const validOrganSet = new Set<string>(ALL_ORGAN_IDS);
  const validMutSet = new Set<string>(ALL_MUTATION_IDS);

  const sanitizedOrgans: OrganNode[] = [];
  for (let i = 0; i < (raw.organs ?? []).length; i++) {
    const n = raw.organs[i];
    if (!n || typeof n.nodeId !== "string" || !validOrganSet.has(n.organId)) continue;
    if (!Number.isFinite(n.localX) || !Number.isFinite(n.localY) || !Number.isFinite(n.mountAngleRad)) {
      continue;
    }
    const depth = n.depth === 1 || n.depth === 2 || n.depth === 3 ? n.depth : 1;
    sanitizedOrgans.push({
      nodeId: n.nodeId,
      parentId: typeof n.parentId === "string" ? n.parentId : "CORE",
      organId: n.organId,
      localX: n.localX,
      localY: n.localY,
      mountAngleRad: n.mountAngleRad,
      depth,
    });
    if (sanitizedOrgans.length >= SIM_CONFIG.maxOrgansPerCreature) break;
  }

  // Trim outermost organs (highest depth first) if total biomass exceeds roomBudget
  let kept = sanitizedOrgans;
  while (computeTotalBiomass(kept) > biomassBudget && kept.length > 0) {
    let worstIdx = kept.length - 1;
    for (let i = kept.length - 1; i >= 0; i--) {
      if (kept[i].depth > kept[worstIdx].depth) {
        worstIdx = i;
      }
    }
    const removeId = kept[worstIdx].nodeId;
    const desc = getDescendantNodeIds(kept, removeId);
    desc.add(removeId);
    kept = kept.filter((o) => !desc.has(o.nodeId));
  }

  const sanitizedMuts: MutationId[] = [];
  for (const m of raw.mutations ?? []) {
    if (validMutSet.has(m) && !sanitizedMuts.includes(m)) {
      sanitizedMuts.push(m);
      if (sanitizedMuts.length >= 2) break;
    }
  }

  // Ensure every organ has valid spec cost
  const finalOrgans = kept.filter((o) => Boolean(ORGAN_SPECS[o.organId]));

  return {
    id: typeof raw.id === "string" && raw.id.trim() ? raw.id.slice(0, 48) : "creature",
    name: typeof raw.name === "string" && raw.name.trim() ? raw.name.trim().slice(0, 28) : "Abyssal Hunter",
    color: typeof raw.color === "string" && /^#[0-9a-fA-F]{6}$/.test(raw.color) ? raw.color : fallbackColor,
    coreBodyPlan: validPlan,
    organs: finalOrgans,
    mutations: sanitizedMuts,
  };
}

// ============================================================================
// Triple-Transport P2PNetworkManager
// ============================================================================

export interface P2PNetworkOptions {
  roomName: string;
  password?: string;
  localPeerId: string;
  localName: string;
  isHost: boolean;
  onMessage: (msg: NetMessage, fromPeerId: string, transport: PeerTransport) => void;
  onPeerTimeout?: (peerId: string) => void;
  onDiagnosticsUpdate?: (summary: NetworkDiagnosticsSummary) => void;
}

const MAX_SEEN_CONTROL_SEQS = 500;
const PEER_TIMEOUT_MS = 12_000;
const PING_EVERY_MS = 1_500;
const RTC_STATS_EVERY_MS = 3_000;

export class P2PNetworkManager {
  readonly roomSlug: string;
  readonly password: string;
  readonly localPeerId: string;
  readonly localName: string;
  readonly isHost: boolean;
  readonly diagnostics = new NetworkDiagnostics();

  private readonly onMessage: P2PNetworkOptions["onMessage"];
  private readonly onPeerTimeout?: P2PNetworkOptions["onPeerTimeout"];
  private readonly onDiagnosticsUpdate?: P2PNetworkOptions["onDiagnosticsUpdate"];

  // Transport 1: BroadcastChannel
  private bc: BroadcastChannel | null = null;
  private bcPeers = new Set<string>();

  // Transport 2: Trystero WebRTC (Nostr)
  private rtcRoom: Room | null = null;
  private rtcCtrlAction: MessageAction<string> | null = null;
  private rtcRtAction: MessageAction<string> | null = null;
  private trysteroIdToPeerId = new Map<string, string>();
  private peerIdToTrysteroId = new Map<string, string>();

  // Transport 3: MQTT WSS Relay
  private mqtt: MqttRoomRelay | null = null;

  // Deduplication & ordering
  // Clock-based so a refreshed page reusing its peerId always continues above its old sequence
  private nextControlSeq = Date.now();
  private nextStreamSeq = Date.now();
  private lastHelloSeq = new Map<string, number>();
  private seenControlSeqs = new Map<string, Set<number>>();
  private seenControlOrder = new Map<string, number[]>();
  private lastStreamSeq = new Map<string, number>();

  // Liveness & telemetry timers
  private peerLastSeen = new Map<string, number>();
  private pendingPings = new Map<number, { sentAt: number; targetPeerId?: string }>();
  private nextPingId = 1;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private timeoutTimer: ReturnType<typeof setInterval> | null = null;
  private statsTimer: ReturnType<typeof setInterval> | null = null;
  private closed = false;
  private beforeUnloadHandler: (() => void) | null = null;

  constructor(opts: P2PNetworkOptions) {
    this.roomSlug = slugifyRoomName(opts.roomName);
    this.password = (opts.password ?? "").trim();
    this.localPeerId = opts.localPeerId;
    this.localName = opts.localName;
    this.isHost = opts.isHost;
    this.onMessage = opts.onMessage;
    this.onPeerTimeout = opts.onPeerTimeout;
    this.onDiagnosticsUpdate = opts.onDiagnosticsUpdate;
  }

  start(): void {
    if (this.closed) return;

    const roomHash = sha256Hex(`vibearena:room:v1:${this.roomSlug}:${this.password}`).slice(0, 16);

    // 1. Same-origin BroadcastChannel (instant local multi-tab transport)
    let bcActive = false;
    if (typeof BroadcastChannel !== "undefined") {
      try {
        this.bc = new BroadcastChannel(`vibearena-room:${this.roomSlug}:${roomHash}`);
        bcActive = true;
        this.bc.onmessage = (ev) => {
          if (this.closed || typeof ev.data !== "string") return;
          this.handleRawEnvelope(ev.data, "BC");
        };
      } catch {
        this.bc = null;
      }
    }

    this.diagnostics.configure({
      localPeerId: this.localPeerId,
      isHost: this.isHost,
      roomSlug: this.roomSlug,
      bcActive,
    });

    // 2. Direct WebRTC DataChannels via Trystero (6 verified port-443 Nostr relays + multi-STUN)
    try {
      this.rtcRoom = joinRoom(
        {
          appId: "vibearena-abyssal-p2p-v1",
          password: this.password || undefined,
          identity: "none",
          relayConfig: {
            urls: NOSTR_RELAYS,
            redundancy: 3,
            warnOnRelayFailure: false,
          },
          rtcConfig: {
            iceServers: MULTI_STUN_SERVERS,
          },
        },
        `${this.roomSlug}-${roomHash.slice(0, 8)}`
      );

      this.rtcCtrlAction = this.rtcRoom.makeAction<string>("va_ctrl");
      this.rtcRtAction = this.rtcRoom.makeAction<string>("va_rt");

      this.rtcCtrlAction.onMessage((data, ctx) => {
        if (this.closed || typeof data !== "string") return;
        this.handleRawEnvelope(data, "RTC", ctx.peerId);
      });

      this.rtcRtAction.onMessage((data, ctx) => {
        if (this.closed || typeof data !== "string") return;
        this.handleRawEnvelope(data, "RTC", ctx.peerId);
      });

      this.rtcRoom.onPeerJoin(({ peerId: trysteroPeerId }) => {
        if (this.closed) return;
        // Send a ping over RTC immediately so both sides bind trysteroPeerId <-> app peerId
        const env = this.makeEnvelope(
          { type: "ping", id: this.nextPingId++, sentAt: performance.now() },
          false
        );
        void this.rtcCtrlAction?.send(JSON.stringify(env), { target: trysteroPeerId }).catch(() => {});
      });

      this.rtcRoom.onPeerLeave(({ peerId: trysteroPeerId }) => {
        const appPeerId = this.trysteroIdToPeerId.get(trysteroPeerId);
        this.trysteroIdToPeerId.delete(trysteroPeerId);
        if (appPeerId) {
          if (this.peerIdToTrysteroId.get(appPeerId) === trysteroPeerId) {
            this.peerIdToTrysteroId.delete(appPeerId);
          }
          this.diagnostics.removePeerTransport(appPeerId, "RTC");
          this.emitDiag();
        }
      });

      this.rtcRoom.onError(() => {
        // Non-fatal: MQTT relay and BroadcastChannel keep working seamlessly
      });
    } catch {
      this.rtcRoom = null;
    }

    // 3. Zero-Dependency Encrypted MQTT WSS Relay
    this.mqtt = new MqttRoomRelay({
      roomSlug: this.roomSlug,
      password: this.password,
      localPeerId: this.localPeerId,
      shouldDropRealtimeFrom: (senderPeerId) => this.hasDirectLink(senderPeerId),
      onMessage: (jsonText) => {
        if (this.closed) return;
        this.handleRawEnvelope(jsonText, "MQTT");
      },
      onStatusChange: (connected, brokerUrl, rttMs) => {
        this.diagnostics.setMqttStatus(connected, brokerUrl, rttMs);
        this.emitDiag();
      },
    });
    this.mqtt.start();

    // Periodic Ping / RTT telemetry
    this.pingTimer = setInterval(() => {
      if (this.closed) return;
      const id = this.nextPingId++;
      const sentAt = performance.now();
      this.pendingPings.set(id, { sentAt });
      // Prune stale pings
      if (this.pendingPings.size > 40) {
        const oldestKey = this.pendingPings.keys().next().value;
        if (oldestKey !== undefined) this.pendingPings.delete(oldestKey);
      }
      this.sendControl({ type: "ping", id, sentAt });
    }, PING_EVERY_MS);

    // Peer timeout monitor
    this.timeoutTimer = setInterval(() => {
      if (this.closed) return;
      const now = Date.now();
      const timedOut: string[] = [];
      this.peerLastSeen.forEach((lastSeen, peerId) => {
        if (now - lastSeen > PEER_TIMEOUT_MS) {
          timedOut.push(peerId);
        }
      });
      for (let i = 0; i < timedOut.length; i++) {
        const pid = timedOut[i];
        this.forgetPeer(pid);
        this.onPeerTimeout?.(pid);
      }
      this.emitDiag();
    }, 2000);

    // WebRTC ICE candidate & stats poller
    this.statsTimer = setInterval(() => {
      if (this.closed || !this.rtcRoom) return;
      const peersMap = this.rtcRoom.getPeers();
      const pcByAppPeer = new Map<string, RTCPeerConnection>();
      for (const [trysteroId, info] of Object.entries(peersMap)) {
        const appPeerId = this.trysteroIdToPeerId.get(trysteroId);
        if (appPeerId && info.connection) {
          pcByAppPeer.set(appPeerId, info.connection);
        }
      }
      if (pcByAppPeer.size > 0) {
        void this.diagnostics.pollRtcStats(pcByAppPeer).then(() => this.emitDiag());
      }
    }, RTC_STATS_EVERY_MS);

    // Clean leave on tab close / reload
    if (typeof window !== "undefined") {
      this.beforeUnloadHandler = () => {
        this.sendLeaveBeacon(true);
      };
      window.addEventListener("beforeunload", this.beforeUnloadHandler);
    }

    this.emitDiag();
  }

  msSinceSeen(peerId: string): number {
    const seen = this.peerLastSeen.get(peerId);
    return seen === undefined ? Infinity : Date.now() - seen;
  }

  hasDirectLink(peerId: string): boolean {
    return this.bcPeers.has(peerId) || this.peerIdToTrysteroId.has(peerId);
  }

  /**
   * Returns true if every currently tracked remote peer has a direct BC or RTC link
   * (used by Host to choose 30 Hz direct snapshot rate vs 15-20 Hz MQTT relay rate).
   */
  areAllRemotePeersDirect(remotePeerIds: readonly string[]): boolean {
    if (remotePeerIds.length === 0) return true;
    for (let i = 0; i < remotePeerIds.length; i++) {
      if (!this.hasDirectLink(remotePeerIds[i])) return false;
    }
    return true;
  }

  getDiagnostics(): NetworkDiagnosticsSummary {
    return this.diagnostics.getSummary();
  }

  private emitDiag(): void {
    if (this.closed) return;
    this.onDiagnosticsUpdate?.(this.diagnostics.getSummary());
  }

  private makeEnvelope(msg: NetMessage, isRealtime: boolean, toPeerId?: string): WireEnvelope {
    const seq = isRealtime ? this.nextStreamSeq++ : this.nextControlSeq++;
    const env: WireEnvelope = {
      v: 1,
      from: this.localPeerId,
      seq,
      rt: isRealtime ? 1 : 0,
      msg,
    };
    if (toPeerId) env.to = toPeerId;
    return env;
  }

  /**
   * Sends a reliable control message across all active transports in parallel.
   * Receivers deduplicate cleanly via `seenControlSeqs`.
   */
  sendControl(msg: NetMessage, toPeerId?: string): void {
    if (this.closed) return;
    const env = this.makeEnvelope(msg, false, toPeerId);
    const json = JSON.stringify(env);

    // 1. BroadcastChannel
    if (this.bc) {
      try {
        this.bc.postMessage(json);
      } catch {
        // Ignore
      }
    }

    // 2. WebRTC DataChannel
    if (this.rtcCtrlAction) {
      if (toPeerId) {
        const tid = this.peerIdToTrysteroId.get(toPeerId);
        if (tid) {
          void this.rtcCtrlAction.send(json, { target: tid }).catch(() => {});
        }
      } else if (this.peerIdToTrysteroId.size > 0 || (this.rtcRoom && Object.keys(this.rtcRoom.getPeers()).length > 0)) {
        void this.rtcCtrlAction.send(json).catch(() => {});
      }
    }

    // 3. MQTT WSS Relay
    if (this.mqtt) {
      void this.mqtt.publish(json, false);
    }
  }

  /**
   * Sends a realtime stream message (guest input or host snapshot).
   * Routes directly over BC/RTC when available, and over MQTT only if at least one recipient needs relay fallback.
   */
  sendRealtime(
    msg: NetMessage,
    opts?: { toPeerId?: string; recipientPeerIds?: readonly string[] }
  ): number {
    if (this.closed) return 0;
    const env = this.makeEnvelope(msg, true, opts?.toPeerId);
    const json = JSON.stringify(env);
    const byteLen = json.length;

    if (msg.type === "snapshot") {
      this.diagnostics.recordSnapshot(byteLen);
    } else if (msg.type === "input") {
      this.diagnostics.recordInput();
    }

    const target = opts?.toPeerId;
    if (target) {
      if (this.bc && this.bcPeers.has(target)) {
        try {
          this.bc.postMessage(json);
        } catch {
          // Ignore
        }
        return byteLen;
      }
      const tid = this.peerIdToTrysteroId.get(target);
      if (this.rtcRtAction && tid) {
        void this.rtcRtAction.send(json, { target: tid }).catch(() => {
          if (!this.closed && this.mqtt) {
            void this.mqtt.publish(json, true);
          }
        });
        return byteLen;
      }
      if (this.mqtt) {
        void this.mqtt.publish(json, true);
      }
      return byteLen;
    }

    // Broadcast realtime snapshot to all remote peers
    let needBc = false;
    const rtcTargets: string[] = [];
    let needMqtt = false;

    const recipients = opts?.recipientPeerIds;
    if (recipients && recipients.length > 0) {
      for (let i = 0; i < recipients.length; i++) {
        const pid = recipients[i];
        if (pid === this.localPeerId) continue;
        if (this.bcPeers.has(pid)) {
          needBc = true;
        } else {
          const tid = this.peerIdToTrysteroId.get(pid);
          if (tid) {
            rtcTargets.push(tid);
          } else {
            needMqtt = true;
          }
        }
      }
    } else {
      needBc = this.bc !== null;
      needMqtt = true;
    }

    if (needBc && this.bc) {
      try {
        this.bc.postMessage(json);
      } catch {
        // Ignore
      }
    }

    if (this.rtcRtAction && rtcTargets.length > 0) {
      void this.rtcRtAction.send(json, { target: rtcTargets }).catch(() => {
        if (!this.closed && this.mqtt) {
          void this.mqtt.publish(json, true);
        }
      });
    }

    if (needMqtt && this.mqtt) {
      void this.mqtt.publish(json, true);
    }

    return byteLen;
  }

  sendInput(hostPeerId: string, creatureId: number, input: ControlInput): void {
    this.sendRealtime(
      {
        type: "input",
        peerId: this.localPeerId,
        creatureId,
        input: packControlInput(input),
      },
      { toPeerId: hostPeerId }
    );
  }

  sendSnapshot(
    matchId: string,
    packed: PackedSnapshot,
    recipientPeerIds: readonly string[]
  ): number {
    return this.sendRealtime(
      {
        type: "snapshot",
        matchId,
        packed,
      },
      { recipientPeerIds }
    );
  }

  private handleRawEnvelope(
    rawJson: string,
    transport: PeerTransport,
    trysteroPeerId?: string
  ): void {
    let env: WireEnvelope;
    try {
      env = JSON.parse(rawJson) as WireEnvelope;
    } catch {
      return;
    }

    if (!env || env.v !== 1 || !env.from || !env.msg) return;
    if (env.from === this.localPeerId) return;
    if (env.to && env.to !== this.localPeerId) return;

    const fromPeerId = env.from;
    // A slow relay can deliver a page-unload "leave" after the refreshed page already said hello
    if (env.msg.type === "leave" && env.seq < (this.lastHelloSeq.get(fromPeerId) ?? 0)) return;
    if (env.msg.type === "hello") this.lastHelloSeq.set(fromPeerId, env.seq);
    this.peerLastSeen.set(fromPeerId, Date.now());

    if (transport === "BC") {
      this.bcPeers.add(fromPeerId);
    } else if (transport === "RTC" && trysteroPeerId) {
      this.trysteroIdToPeerId.set(trysteroPeerId, fromPeerId);
      this.peerIdToTrysteroId.set(fromPeerId, trysteroPeerId);
    }

    const peerName = env.msg.type === "hello" ? env.msg.name : undefined;
    this.diagnostics.recordPeerSeen(fromPeerId, transport, peerName);

    // Handle internal ping/pong before dedup or right after dedup
    if (env.rt === 0) {
      let seen = this.seenControlSeqs.get(fromPeerId);
      let order = this.seenControlOrder.get(fromPeerId);
      if (!seen || !order) {
        seen = new Set<number>();
        order = [];
        this.seenControlSeqs.set(fromPeerId, seen);
        this.seenControlOrder.set(fromPeerId, order);
      }
      if (seen.has(env.seq)) {
        this.diagnostics.recordDuplicateControl();
        return;
      }
      seen.add(env.seq);
      order.push(env.seq);
      if (order.length > MAX_SEEN_CONTROL_SEQS) {
        const evicted = order.shift();
        if (evicted !== undefined) seen.delete(evicted);
      }
    } else {
      const last = this.lastStreamSeq.get(fromPeerId) ?? 0;
      const gap = env.seq - last - 1;
      if (env.seq <= last) {
        this.diagnostics.recordOutOfOrderStream();
        return;
      }
      // Larger jumps are a refreshed sender, not packet loss
      if (last > 0 && gap > 0 && gap < 1000) {
        this.diagnostics.recordSeqGap(gap);
      }
      this.lastStreamSeq.set(fromPeerId, env.seq);
      if (env.msg.type === "snapshot") {
        this.diagnostics.recordSnapshot(rawJson.length);
      } else if (env.msg.type === "input") {
        this.diagnostics.recordInput();
      }
    }

    if (env.msg.type === "ping") {
      this.sendControl(
        {
          type: "pong",
          id: env.msg.id,
          sentAt: env.msg.sentAt,
          peerTime: Date.now(),
        },
        fromPeerId
      );
      return;
    }

    if (env.msg.type === "pong") {
      const rec = this.pendingPings.get(env.msg.id);
      if (rec) {
        const rtt = Math.max(0, performance.now() - rec.sentAt);
        this.diagnostics.recordRtt(fromPeerId, rtt);
        this.emitDiag();
      }
      return;
    }

    if (env.msg.type === "leave") {
      this.forgetPeer(fromPeerId);
    }

    this.onMessage(env.msg, fromPeerId, transport);
  }

  private forgetPeer(peerId: string): void {
    this.peerLastSeen.delete(peerId);
    this.bcPeers.delete(peerId);
    const tid = this.peerIdToTrysteroId.get(peerId);
    if (tid) {
      this.peerIdToTrysteroId.delete(peerId);
      this.trysteroIdToPeerId.delete(tid);
    }
    // seenControlSeqs is kept: other transports may still deliver copies of this peer's last messages
    this.lastStreamSeq.delete(peerId);
    this.diagnostics.removePeer(peerId);
  }

  private sendLeaveBeacon(unload = false): void {
    if (this.closed) return;
    const env = this.makeEnvelope({ type: "leave", peerId: this.localPeerId, unload }, false);
    const json = JSON.stringify(env);
    try {
      this.bc?.postMessage(json);
    } catch {
      // Ignore
    }
    try {
      void this.rtcCtrlAction?.send(json).catch(() => {});
    } catch {
      // Ignore
    }
    try {
      void this.mqtt?.publish(json, false);
    } catch {
      // Ignore
    }
  }

  /** `mayReturn` tells the host to hold our place instead of treating this as leaving. */
  close(mayReturn = false): void {
    if (this.closed) return;
    this.sendLeaveBeacon(mayReturn);
    this.closed = true;

    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.timeoutTimer) {
      clearInterval(this.timeoutTimer);
      this.timeoutTimer = null;
    }
    if (this.statsTimer) {
      clearInterval(this.statsTimer);
      this.statsTimer = null;
    }
    if (this.beforeUnloadHandler && typeof window !== "undefined") {
      window.removeEventListener("beforeunload", this.beforeUnloadHandler);
      this.beforeUnloadHandler = null;
    }
    try {
      this.bc?.close();
    } catch {
      // Ignore
    }
    this.bc = null;

    // Sends are asynchronous: keep the links up briefly so the "leave" message actually gets out
    const { rtcRoom, mqtt } = this;
    setTimeout(() => {
      try {
        void rtcRoom?.leave().catch(() => {});
      } catch {
        // Ignore
      }
      mqtt?.close();
    }, 250);
    this.rtcRoom = null;
    this.rtcCtrlAction = null;
    this.rtcRtAction = null;
    this.mqtt = null;
    this.diagnostics.reset();
  }
}
