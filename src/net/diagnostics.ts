export type PeerTransport = "BC" | "RTC" | "MQTT";

export interface PeerDiagnostics {
  peerId: string;
  name: string;
  activeTransport: PeerTransport;
  availableTransports: PeerTransport[];
  rttMs: number | null;
  rttAvgMs: number | null;
  rttP50Ms: number | null;
  rttP95Ms: number | null;
  jitterMs: number | null;
  lastSeenAt: number;
  iceLocalType: string | null;
  iceRemoteType: string | null;
  iceProtocol: string | null;
  rtcState: string | null;
}

export interface NetworkDiagnosticsSummary {
  localPeerId: string;
  isHost: boolean;
  roomSlug: string;
  bcActive: boolean;
  rtcPeerCount: number;
  mqttConnected: boolean;
  mqttBrokerUrl: string | null;
  mqttRttMs: number | null;
  snapshotHz: number;
  inputHz: number;
  snapshotBytesAvg: number;
  snapshotBytesLast: number;
  seqGaps: number;
  duplicateControlDropped: number;
  outOfOrderStreamDropped: number;
  overallTransport: PeerTransport | "NONE";
  overallPingMs: number | null;
  peers: PeerDiagnostics[];
}

interface PeerInternalStats {
  peerId: string;
  name: string;
  availableTransports: Set<PeerTransport>;
  rttSamples: number[];
  lastSeenAt: number;
  iceLocalType: string | null;
  iceRemoteType: string | null;
  iceProtocol: string | null;
  rtcState: string | null;
}

const MAX_RTT_SAMPLES = 32;
const RATE_WINDOW_MS = 1000;
const MAX_BYTE_SAMPLES = 30;

function pickBestTransport(set: Set<PeerTransport>): PeerTransport {
  if (set.has("BC")) return "BC";
  if (set.has("RTC")) return "RTC";
  return "MQTT";
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)));
  return sorted[idx];
}

export class NetworkDiagnostics {
  private localPeerId = "";
  private isHost = false;
  private roomSlug = "";
  private bcActive = false;
  private mqttConnected = false;
  private mqttBrokerUrl: string | null = null;
  private mqttRttMs: number | null = null;

  private peers = new Map<string, PeerInternalStats>();
  private snapshotTimestamps: number[] = [];
  private inputTimestamps: number[] = [];
  private snapshotByteSamples: number[] = [];
  private snapshotBytesLast = 0;

  private seqGaps = 0;
  private duplicateControlDropped = 0;
  private outOfOrderStreamDropped = 0;

  configure(params: {
    localPeerId: string;
    isHost: boolean;
    roomSlug: string;
    bcActive: boolean;
  }): void {
    this.localPeerId = params.localPeerId;
    this.isHost = params.isHost;
    this.roomSlug = params.roomSlug;
    this.bcActive = params.bcActive;
  }

  reset(): void {
    this.peers.clear();
    this.snapshotTimestamps = [];
    this.inputTimestamps = [];
    this.snapshotByteSamples = [];
    this.snapshotBytesLast = 0;
    this.seqGaps = 0;
    this.duplicateControlDropped = 0;
    this.outOfOrderStreamDropped = 0;
    this.mqttConnected = false;
    this.mqttBrokerUrl = null;
    this.mqttRttMs = null;
  }

  setMqttStatus(connected: boolean, brokerUrl: string | null, rttMs: number | null): void {
    this.mqttConnected = connected;
    this.mqttBrokerUrl = brokerUrl;
    this.mqttRttMs = rttMs;
  }

  private ensurePeer(peerId: string): PeerInternalStats {
    let p = this.peers.get(peerId);
    if (!p) {
      p = {
        peerId,
        name: peerId.slice(0, 6),
        availableTransports: new Set<PeerTransport>(),
        rttSamples: [],
        lastSeenAt: Date.now(),
        iceLocalType: null,
        iceRemoteType: null,
        iceProtocol: null,
        rtcState: null,
      };
      this.peers.set(peerId, p);
    }
    return p;
  }

  recordPeerSeen(peerId: string, transport: PeerTransport, name?: string): void {
    const p = this.ensurePeer(peerId);
    p.availableTransports.add(transport);
    p.lastSeenAt = Date.now();
    if (name) p.name = name;
  }

  setPeerName(peerId: string, name: string): void {
    const p = this.ensurePeer(peerId);
    p.name = name;
  }

  removePeerTransport(peerId: string, transport: PeerTransport): void {
    const p = this.peers.get(peerId);
    if (!p) return;
    p.availableTransports.delete(transport);
    if (transport === "RTC") {
      p.iceLocalType = null;
      p.iceRemoteType = null;
      p.iceProtocol = null;
      p.rtcState = null;
    }
  }

  removePeer(peerId: string): void {
    this.peers.delete(peerId);
  }

  recordRtt(peerId: string, rttMs: number): void {
    if (!Number.isFinite(rttMs) || rttMs < 0 || rttMs > 15000) return;
    const p = this.ensurePeer(peerId);
    p.rttSamples.push(rttMs);
    if (p.rttSamples.length > MAX_RTT_SAMPLES) {
      p.rttSamples.shift();
    }
    p.lastSeenAt = Date.now();
  }

  recordSnapshot(byteLength: number): void {
    const now = performance.now();
    this.snapshotTimestamps.push(now);
    this.pruneWindow(this.snapshotTimestamps, now);
    this.snapshotBytesLast = byteLength;
    this.snapshotByteSamples.push(byteLength);
    if (this.snapshotByteSamples.length > MAX_BYTE_SAMPLES) {
      this.snapshotByteSamples.shift();
    }
  }

  recordInput(): void {
    const now = performance.now();
    this.inputTimestamps.push(now);
    this.pruneWindow(this.inputTimestamps, now);
  }

  recordSeqGap(gapSize = 1): void {
    this.seqGaps += Math.max(1, gapSize);
  }

  recordDuplicateControl(): void {
    this.duplicateControlDropped++;
  }

  recordOutOfOrderStream(): void {
    this.outOfOrderStreamDropped++;
  }

  async pollRtcStats(connections: Map<string, RTCPeerConnection>): Promise<void> {
    const tasks: Array<Promise<void>> = [];
    connections.forEach((pc, peerId) => {
      const p = this.peers.get(peerId);
      if (!p) return;
      p.rtcState = pc.connectionState || pc.iceConnectionState || null;
      if (typeof pc.getStats !== "function") return;
      tasks.push(
        pc
          .getStats()
          .then((report) => {
            let selectedPair: Record<string, unknown> | null = null;
            const localCandidates = new Map<string, Record<string, unknown>>();
            const remoteCandidates = new Map<string, Record<string, unknown>>();

            report.forEach((stat: Record<string, unknown>) => {
              const type = stat["type"];
              if (type === "local-candidate" && typeof stat["id"] === "string") {
                localCandidates.set(stat["id"], stat);
              } else if (type === "remote-candidate" && typeof stat["id"] === "string") {
                remoteCandidates.set(stat["id"], stat);
              } else if (type === "candidate-pair") {
                if (stat["selected"] === true || (stat["nominated"] === true && stat["state"] === "succeeded")) {
                  selectedPair = stat;
                } else if (!selectedPair && stat["state"] === "succeeded") {
                  selectedPair = stat;
                }
              }
            });

            if (selectedPair) {
              const pair = selectedPair as Record<string, unknown>;
              const localId = typeof pair["localCandidateId"] === "string" ? pair["localCandidateId"] : "";
              const remoteId = typeof pair["remoteCandidateId"] === "string" ? pair["remoteCandidateId"] : "";
              const lc = localCandidates.get(localId);
              const rc = remoteCandidates.get(remoteId);
              p.iceLocalType = typeof lc?.["candidateType"] === "string" ? lc["candidateType"] : null;
              p.iceRemoteType = typeof rc?.["candidateType"] === "string" ? rc["candidateType"] : null;
              p.iceProtocol = typeof lc?.["protocol"] === "string" ? lc["protocol"] : null;
            }
          })
          .catch(() => {
            // Ignore transient getStats errors on closing peer connections
          })
      );
    });
    await Promise.all(tasks);
  }

  private pruneWindow(arr: number[], now: number): void {
    const cutoff = now - RATE_WINDOW_MS;
    while (arr.length > 0 && arr[0] < cutoff) {
      arr.shift();
    }
  }

  getSummary(): NetworkDiagnosticsSummary {
    const now = performance.now();
    this.pruneWindow(this.snapshotTimestamps, now);
    this.pruneWindow(this.inputTimestamps, now);

    const peerList: PeerDiagnostics[] = [];
    let rtcPeerCount = 0;

    this.peers.forEach((p) => {
      if (p.availableTransports.has("RTC")) rtcPeerCount++;
      const activeTransport = pickBestTransport(p.availableTransports);
      const samples = p.rttSamples;
      let rttAvgMs: number | null = null;
      let rttP50Ms: number | null = null;
      let rttP95Ms: number | null = null;
      let jitterMs: number | null = null;

      if (samples.length > 0) {
        let sum = 0;
        for (let i = 0; i < samples.length; i++) sum += samples[i];
        rttAvgMs = Math.round(sum / samples.length);
        const sorted = samples.slice().sort((a, b) => a - b);
        rttP50Ms = Math.round(percentile(sorted, 0.5));
        rttP95Ms = Math.round(percentile(sorted, 0.95));
        if (samples.length >= 2) {
          let diffSum = 0;
          for (let i = 1; i < samples.length; i++) {
            diffSum += Math.abs(samples[i] - samples[i - 1]);
          }
          jitterMs = Math.round(diffSum / (samples.length - 1));
        } else {
          jitterMs = 0;
        }
      }

      peerList.push({
        peerId: p.peerId,
        name: p.name,
        activeTransport,
        availableTransports: Array.from(p.availableTransports),
        rttMs: samples.length > 0 ? Math.round(samples[samples.length - 1]) : null,
        rttAvgMs,
        rttP50Ms,
        rttP95Ms,
        jitterMs,
        lastSeenAt: p.lastSeenAt,
        iceLocalType: p.iceLocalType,
        iceRemoteType: p.iceRemoteType,
        iceProtocol: p.iceProtocol,
        rtcState: p.rtcState,
      });
    });

    let overallTransport: PeerTransport | "NONE" = "NONE";
    if (peerList.length > 0) {
      if (peerList.every((p) => p.activeTransport === "BC")) {
        overallTransport = "BC";
      } else if (peerList.every((p) => p.activeTransport === "BC" || p.activeTransport === "RTC")) {
        overallTransport = "RTC";
      } else {
        overallTransport = "MQTT";
      }
    } else if (this.mqttConnected) {
      overallTransport = "MQTT";
    } else if (this.bcActive) {
      overallTransport = "BC";
    }

    const rtts = peerList
      .map((p) => p.rttAvgMs)
      .filter((v): v is number => v !== null);
    const overallPingMs =
      rtts.length > 0
        ? Math.round(rtts.reduce((a, b) => a + b, 0) / rtts.length)
        : this.mqttRttMs !== null
        ? Math.round(this.mqttRttMs)
        : null;

    const snapshotBytesAvg =
      this.snapshotByteSamples.length > 0
        ? Math.round(
            this.snapshotByteSamples.reduce((a, b) => a + b, 0) /
              this.snapshotByteSamples.length
          )
        : 0;

    return {
      localPeerId: this.localPeerId,
      isHost: this.isHost,
      roomSlug: this.roomSlug,
      bcActive: this.bcActive,
      rtcPeerCount,
      mqttConnected: this.mqttConnected,
      mqttBrokerUrl: this.mqttBrokerUrl,
      mqttRttMs: this.mqttRttMs !== null ? Math.round(this.mqttRttMs) : null,
      snapshotHz: this.snapshotTimestamps.length,
      inputHz: this.inputTimestamps.length,
      snapshotBytesAvg,
      snapshotBytesLast: this.snapshotBytesLast,
      seqGaps: this.seqGaps,
      duplicateControlDropped: this.duplicateControlDropped,
      outOfOrderStreamDropped: this.outOfOrderStreamDropped,
      overallTransport,
      overallPingMs,
      peers: peerList,
    };
  }
}
