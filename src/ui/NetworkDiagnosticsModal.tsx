import React from "react";
import { Activity, Radio, Wifi, X } from "lucide-react";
import type { NetworkDiagnosticsSummary, PeerTransport } from "../net/diagnostics.ts";

interface NetworkDiagnosticsModalProps {
  diagnostics: NetworkDiagnosticsSummary;
  onClose: () => void;
}

export function getTransportLabel(transport: PeerTransport | "NONE"): string {
  switch (transport) {
    case "BC":
      return "Local Tab";
    case "RTC":
      return "Direct P2P";
    case "MQTT":
      return "Relay";
    default:
      return "Connecting";
  }
}

export function getTransportShort(transport: PeerTransport): string {
  return transport;
}

export const NetworkDiagnosticsModal: React.FC<NetworkDiagnosticsModalProps> = ({
  diagnostics,
  onClose,
}) => {
  return (
    <div
      className="fixed inset-0 z-50 bg-[#030910]/80 backdrop-blur-xs flex items-center justify-center p-4 animate-overlay-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-[#091622] border border-slate-700/90 rounded-2xl p-6 shadow-2xl flex flex-col gap-5 animate-game-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-cyan-300">
              <Activity className="w-4 h-4" />
              <h2 className="font-display font-bold text-lg text-slate-50">
                Network Diagnostics
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-400 font-mono">
              Room {diagnostics.roomSlug} · Role {diagnostics.isHost ? "Host" : "Guest"} · ID{" "}
              {diagnostics.localPeerId}
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close Network Diagnostics"
            className="w-8 h-8 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-slate-300 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Transport Stack Status */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-xl bg-[#06101a] border border-slate-800 p-3.5">
            <div className="text-[11px] text-slate-400">BroadcastChannel</div>
            <div className="mt-1 font-display font-semibold text-sm text-slate-100">
              {diagnostics.bcActive ? "Active (Same-Origin)" : "Unavailable"}
            </div>
          </div>

          <div className="rounded-xl bg-[#06101a] border border-slate-800 p-3.5">
            <div className="text-[11px] text-slate-400">WebRTC DataChannels</div>
            <div className="mt-1 font-display font-semibold text-sm text-slate-100 font-mono tabular-nums">
              {diagnostics.rtcPeerCount} direct peer{diagnostics.rtcPeerCount === 1 ? "" : "s"}
            </div>
          </div>

          <div className="rounded-xl bg-[#06101a] border border-slate-800 p-3.5">
            <div className="text-[11px] text-slate-400 flex items-center justify-between gap-2">
              <span>MQTT WSS Relay</span>
              {diagnostics.mqttRttMs !== null && (
                <span className="font-mono tabular-nums text-cyan-300">
                  {diagnostics.mqttRttMs}ms
                </span>
              )}
            </div>
            <div className="mt-1 font-mono text-xs text-slate-200 truncate">
              {diagnostics.mqttConnected && diagnostics.mqttBrokerUrl
                ? diagnostics.mqttBrokerUrl.replace("wss://", "")
                : "Connecting..."}
            </div>
          </div>
        </div>

        {/* Stream Metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 py-3 border-y border-slate-800/90 font-mono tabular-nums">
          <div>
            <div className="text-[11px] font-sans text-slate-400">Snapshot Rate</div>
            <div className="mt-0.5 text-base font-bold text-slate-100">
              {diagnostics.snapshotHz} Hz
            </div>
          </div>
          <div>
            <div className="text-[11px] font-sans text-slate-400">Input Rate</div>
            <div className="mt-0.5 text-base font-bold text-slate-100">
              {diagnostics.inputHz} Hz
            </div>
          </div>
          <div>
            <div className="text-[11px] font-sans text-slate-400">Avg Snap Size</div>
            <div className="mt-0.5 text-base font-bold text-slate-100">
              {diagnostics.snapshotBytesAvg > 0
                ? `${(diagnostics.snapshotBytesAvg / 1024).toFixed(2)} KB`
                : "0 B"}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-sans text-slate-400">Seq Gaps / Dupes</div>
            <div className="mt-0.5 text-base font-bold text-slate-100">
              {diagnostics.seqGaps} / {diagnostics.duplicateControlDropped}
            </div>
          </div>
        </div>

        {/* Per-Peer Table */}
        <div className="flex flex-col gap-2">
          <div className="text-xs font-medium text-slate-300 flex items-center gap-1.5">
            <Radio className="w-3.5 h-3.5 text-cyan-400" />
            Connected Peers ({diagnostics.peers.length})
          </div>

          {diagnostics.peers.length === 0 ? (
            <div className="rounded-xl bg-[#06101a] border border-slate-800 p-4 text-center text-xs text-slate-400">
              No remote peers connected yet. Share the invite link or open a second tab to test locally.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-800 bg-[#06101a]">
              <table className="w-full text-left text-xs font-mono tabular-nums">
                <thead className="text-[11px] font-sans text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="py-2.5 px-3 font-medium">Peer</th>
                    <th className="py-2.5 px-3 font-medium">Transport</th>
                    <th className="py-2.5 px-3 font-medium">RTT (avg / p50 / p95)</th>
                    <th className="py-2.5 px-3 font-medium">Jitter</th>
                    <th className="py-2.5 px-3 font-medium">ICE Candidate</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 text-slate-200">
                  {diagnostics.peers.map((p) => (
                    <tr key={p.peerId}>
                      <td className="py-2.5 px-3 font-sans font-medium text-slate-100">
                        {p.name}
                        <span className="ml-1.5 text-[10px] font-mono text-slate-500">
                          {p.peerId.slice(0, 6)}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={
                            p.activeTransport === "BC"
                              ? "text-emerald-300 font-semibold"
                              : p.activeTransport === "RTC"
                              ? "text-cyan-300 font-semibold"
                              : "text-amber-300 font-semibold"
                          }
                        >
                          {p.activeTransport}
                        </span>
                        <span className="ml-1.5 text-[10px] text-slate-500">
                          ({p.availableTransports.join("+")})
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        {p.rttAvgMs !== null
                          ? `${p.rttAvgMs} / ${p.rttP50Ms} / ${p.rttP95Ms} ms`
                          : "—"}
                      </td>
                      <td className="py-2.5 px-3">
                        {p.jitterMs !== null ? `${p.jitterMs} ms` : "—"}
                      </td>
                      <td className="py-2.5 px-3 text-slate-400">
                        {p.iceLocalType
                          ? `${p.iceLocalType}→${p.iceRemoteType ?? "?"} (${p.iceProtocol ?? "udp"})`
                          : p.rtcState ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between text-[11px] text-slate-500">
          <span className="flex items-center gap-1.5">
            <Wifi className="w-3.5 h-3.5 text-cyan-400" />
            Host runs 60 Hz deterministic physics; broadcasts at 30 Hz direct / 20 Hz relay.
          </span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-sans font-medium cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
