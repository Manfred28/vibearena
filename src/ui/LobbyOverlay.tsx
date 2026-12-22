import React, { useEffect, useRef, useState } from "react";
import {
  Bot,
  Check,
  Copy,
  Crown,
  Link2,
  Lock,
  LogOut,
  Play,
  Plus,
  Shield,
  SlidersHorizontal,
  Sparkles,
  UserMinus,
  Users,
  Volume2,
  VolumeX,
  Wifi,
  Wrench,
  X,
} from "lucide-react";
import { CORE_BODY_PLANS, SIM_CONFIG } from "../config.ts";
import type { NetworkDiagnosticsSummary, PeerTransport } from "../net/diagnostics.ts";
import {
  buildInviteUrl,
  type LobbyBotSlot,
  type LobbyMember,
  type MultiplayerMode,
  type RoomConfig,
} from "../net/network.ts";
import { renderBlueprintPreviewCanvas } from "../render/canvasRenderer.ts";
import { createMultiplayerDraftStarterBlueprint } from "../sim/botAI.ts";
import { computeTotalBiomass } from "../sim/organs.ts";
import { computeActiveSynergies } from "../sim/synergies.ts";
import type { CreatureBlueprint } from "../sim/types.ts";
import { NetworkDiagnosticsModal, getTransportLabel } from "./NetworkDiagnosticsModal.tsx";

interface LobbyOverlayProps {
  roomSlug: string;
  password: string;
  isHost: boolean;
  localPeerId: string;
  hostConnected: boolean;
  roomConfig: RoomConfig;
  members: LobbyMember[];
  bots: LobbyBotSlot[];
  localBlueprint: CreatureBlueprint;
  localReady: boolean;
  diagnostics: NetworkDiagnosticsSummary;
  muted: boolean;
  onUpdateRoomConfig: (next: RoomConfig) => void;
  onAddBot: () => void;
  onFillBots: () => void;
  onRemoveBot: (botId: string) => void;
  onKickMember: (peerId: string) => void;
  onToggleReady: () => void;
  onOpenLab: () => void;
  onStartMatch: () => void;
  onOpenSettings: () => void;
  onLeaveRoom: () => void;
}

const BUDGET_PRESETS = [14, 18, 24, 32] as const;

export const BlueprintThumbCanvas: React.FC<{
  blueprint: CreatureBlueprint;
  size?: number;
}> = ({ blueprint, size = 68 }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    ctx.save();
    ctx.scale(dpr, dpr);
    renderBlueprintPreviewCanvas(ctx, blueprint, size, size, 0);
    ctx.restore();
  }, [blueprint, size]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: size, height: size }}
      className="rounded-lg bg-[#050d15] border border-slate-800/90 shrink-0 block"
    />
  );
};

function transportColorClass(transport: PeerTransport | "NONE"): string {
  switch (transport) {
    case "BC":
      return "text-emerald-300";
    case "RTC":
      return "text-cyan-300";
    case "MQTT":
      return "text-amber-300";
    default:
      return "text-slate-400";
  }
}

export const LobbyOverlay: React.FC<LobbyOverlayProps> = ({
  roomSlug,
  password,
  isHost,
  localPeerId,
  hostConnected,
  roomConfig,
  members,
  bots,
  localBlueprint,
  localReady,
  diagnostics,
  muted,
  onUpdateRoomConfig,
  onAddBot,
  onFillBots,
  onRemoveBot,
  onKickMember,
  onToggleReady,
  onOpenLab,
  onStartMatch,
  onOpenSettings,
  onLeaveRoom,
}) => {
  const [copied, setCopied] = useState(false);
  const [diagOpen, setDiagOpen] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const inviteUrl = buildInviteUrl(roomSlug, password);
  const totalFilled = members.length + bots.length;
  const openSlotCount = Math.max(0, roomConfig.maxSlots - totalFilled);
  const canStart =
    isHost &&
    (roomConfig.mode === "LEVIATHAN_HUNT" ? totalFilled >= 1 : totalFilled >= 2);
  const allHumansReady = members.every((m) => m.ready);

  const localBiomass = computeTotalBiomass(localBlueprint.organs);
  const localSynergies = computeActiveSynergies(localBlueprint.organs);
  const localCoreName = CORE_BODY_PLANS[localBlueprint.coreBodyPlan ?? "DRIFTER"].name;

  const peerDiagById = new Map(diagnostics.peers.map((p) => [p.peerId, p]));

  const primaryTransport: PeerTransport | "NONE" =
    diagnostics.overallTransport !== "NONE"
      ? diagnostics.overallTransport
      : diagnostics.mqttConnected
      ? "MQTT"
      : "NONE";

  const handleCopyInvite = async () => {
    const url = inviteUrl;
    let ok = false;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(url);
        ok = true;
      } catch {
        ok = false;
      }
    }
    if (!ok) {
      try {
        const ta = document.createElement("textarea");
        ta.value = url;
        ta.setAttribute("readonly", "true");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand("copy");
        document.body.removeChild(ta);
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setCopied(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleSelectMode = (nextMode: MultiplayerMode) => {
    if (!isHost) return;
    const minHumans = Math.max(2, members.length);
    const nextMaxSlots =
      nextMode === "DUEL"
        ? Math.max(2, members.length)
        : nextMode === "LEVIATHAN_HUNT"
        ? Math.min(4, Math.max(members.length, 4))
        : nextMode === "LIVE_GRAFT_PIT"
        ? Math.min(6, Math.max(minHumans, 5))
        : Math.max(minHumans, roomConfig.maxSlots < 4 ? 4 : Math.min(6, roomConfig.maxSlots));
    const nextBudget =
      nextMode === "LIVE_GRAFT_PIT"
        ? SIM_CONFIG.liveGraftStartBiomass
        : nextMode === "LEVIATHAN_HUNT"
        ? SIM_CONFIG.bossRaidHunterBudget
        : roomConfig.biomassBudget < 14
        ? 18
        : roomConfig.biomassBudget;
    onUpdateRoomConfig({
      ...roomConfig,
      mode: nextMode,
      maxSlots: nextMaxSlots,
      biomassBudget: nextBudget,
      totalRounds:
        nextMode === "DRAFT_GAUNTLET" ? (roomConfig.totalRounds ?? 5) : roomConfig.totalRounds,
    });
  };

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-[#040b12] text-slate-100">
      {/* Top Room Header */}
      <header className="h-14 shrink-0 px-4 md:px-6 border-b border-slate-800/80 bg-[#07121c]/95 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={onLeaveRoom}
            className="h-8 px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <LogOut className="w-3.5 h-3.5 text-rose-300" />
            Leave
          </button>

          <div className="min-w-0 flex items-center gap-2">
            <span className="font-display font-bold text-base text-slate-50 truncate">
              {roomSlug}
            </span>
            {password && (
              <span
                title="Password-protected room"
                className="text-amber-300/90 flex items-center"
              >
                <Lock className="w-3.5 h-3.5" />
              </span>
            )}
            <span className="hidden sm:inline text-xs text-slate-500 font-mono">
              · {isHost ? "Host" : "Guest"}
            </span>
          </div>

          <button
            onClick={() => void handleCopyInvite()}
            className={`h-8 px-3 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              copied
                ? "bg-emerald-500/20 border-emerald-400/60 text-emerald-200"
                : "bg-[#0b1c2c] hover:bg-[#10283d] border-cyan-500/40 text-cyan-200"
            }`}
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5" />
                Copied Invite
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                Copy Invite Link
              </>
            )}
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Live Transport & Ping Diagnostics Trigger */}
          <button
            onClick={() => setDiagOpen(true)}
            title="Inspect Network Diagnostics"
            className="h-8 px-3 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-slate-700/80 text-xs font-mono tabular-nums flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Wifi className={`w-3.5 h-3.5 ${transportColorClass(primaryTransport)}`} />
            <span className="text-slate-200">{getTransportLabel(primaryTransport)}</span>
            {diagnostics.overallPingMs !== null && (
              <span className="text-cyan-300">{diagnostics.overallPingMs}ms</span>
            )}
          </button>

          <button
            onClick={onOpenSettings}
            aria-label="Audio and Controls"
            title="Audio & Controls"
            className="h-8 px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white flex items-center gap-1.5 text-xs transition-colors cursor-pointer"
          >
            {muted ? (
              <VolumeX className="w-3.5 h-3.5 text-rose-400" />
            ) : (
              <Volume2 className="w-3.5 h-3.5 text-cyan-300" />
            )}
            <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
          </button>
        </div>
      </header>

      {/* Main Lobby Content */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[1fr_360px] overflow-hidden">
        {/* Left: Roster & Creature Showcase */}
        <main className="min-h-0 overflow-y-auto p-5 md:p-6 flex flex-col gap-5 bg-[#050d15]">
          {/* Compact Invite & Connection Line */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800/80">
            <div>
              <h1 className="font-display font-bold text-xl text-slate-50 flex items-center gap-2">
                <Users className="w-5 h-5 text-cyan-400" />
                Hunt Roster
                <span className="text-sm font-mono tabular-nums text-slate-400 font-normal">
                  {totalFilled}/{roomConfig.maxSlots}
                </span>
              </h1>
              <p className="mt-0.5 text-xs text-slate-400">
                {roomConfig.mode === "DUEL"
                  ? `1v1 Abyssal Duel · Shared ${roomConfig.biomassBudget} Biomass Cap`
                  : roomConfig.mode === "DRAFT_GAUNTLET"
                  ? `${roomConfig.maxSlots}P Draft Gauntlet (${roomConfig.totalRounds ?? 5} Rounds) · Pick Core & evolve each round`
                  : roomConfig.mode === "LIVE_GRAFT_PIT"
                  ? `Live-Graft Pit (up to ${roomConfig.maxSlots} larvae) · Start ${SIM_CONFIG.liveGraftStartBiomass} Bio, graft live up to ${SIM_CONFIG.liveGraftBiomassCap} Bio`
                  : roomConfig.mode === "LEVIATHAN_HUNT"
                  ? `Co-op Boss Raid (up to ${roomConfig.maxSlots} hunters vs Abyssal Sovereign) · Zero friendly fire · ${roomConfig.biomassBudget} Bio Cap`
                  : `Chaos Pit Free-for-All (up to ${roomConfig.maxSlots} predators) · Shared ${roomConfig.biomassBudget} Biomass Cap`}
              </p>
            </div>

            {!isHost && !hostConnected && (
              <div className="text-xs font-mono text-amber-300">
                Searching for host in room {roomSlug}...
              </div>
            )}

            {isHost && (
              <div className="flex items-center gap-2">
                <button
                  onClick={onAddBot}
                  disabled={openSlotCount <= 0}
                  className="h-8 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 border border-slate-700/80 text-xs font-medium text-slate-200 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5 text-cyan-300" />
                  Add Bot
                </button>
                <button
                  onClick={onFillBots}
                  disabled={openSlotCount <= 0}
                  className="h-8 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 border border-slate-700/80 text-xs font-medium text-slate-200 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Bot className="w-3.5 h-3.5 text-cyan-300" />
                  Fill Bots
                </button>
              </div>
            )}
          </div>

          {/* Roster Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {members.map((member) => {
              const isSelf = member.peerId === localPeerId;
              const coreName =
                CORE_BODY_PLANS[member.blueprint.coreBodyPlan ?? "DRIFTER"].name;
              const bioUsed = computeTotalBiomass(member.blueprint.organs);
              const peerDiag = peerDiagById.get(member.peerId);
              const synCount = computeActiveSynergies(member.blueprint.organs).length;

              const previewBlueprint =
                roomConfig.mode === "DRAFT_GAUNTLET"
                  ? {
                      ...createMultiplayerDraftStarterBlueprint("DRIFTER"),
                      id: member.blueprint.id,
                      name: member.blueprint.name,
                      color: member.color,
                    }
                  : member.blueprint;

              return (
                <div
                  key={member.peerId}
                  className={`rounded-xl border p-3.5 flex items-center gap-3.5 transition-colors ${
                    isSelf
                      ? "bg-[#0b1c2c]/90 border-cyan-500/50"
                      : "bg-[#081521]/90 border-slate-800"
                  }`}
                >
                  <BlueprintThumbCanvas blueprint={previewBlueprint} size={70} />

                  <div className="min-w-0 flex-1 flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: member.color }}
                        />
                        <span className="font-display font-bold text-sm text-slate-50 truncate">
                          {member.name}
                        </span>
                        {member.isHost && (
                          <Crown
                            className="w-3.5 h-3.5 text-amber-300 shrink-0"
                            aria-label="Room Host"
                          />
                        )}
                        {isSelf && (
                          <span className="text-[11px] font-mono text-cyan-300 shrink-0">
                            (You)
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`text-[11px] font-mono font-semibold ${
                            member.ready ? "text-emerald-300" : "text-slate-400"
                          }`}
                        >
                          {member.ready ? "Ready" : "Preparing"}
                        </span>

                        {isHost && !isSelf && (
                          <button
                            onClick={() => onKickMember(member.peerId)}
                            title={`Kick ${member.name}`}
                            aria-label={`Kick ${member.name}`}
                            className="w-6 h-6 rounded-md bg-rose-950/60 hover:bg-rose-900/70 border border-rose-500/35 text-rose-300 flex items-center justify-center cursor-pointer"
                          >
                            <UserMinus className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="text-xs text-slate-300 truncate">
                      {member.blueprint.name}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono tabular-nums text-slate-400">
                      {roomConfig.mode === "DRAFT_GAUNTLET" ? (
                        <span className="text-amber-300/90">
                          Starts with 1 Horn + 2 Jets · 6 Bio
                        </span>
                      ) : (
                        <>
                          <span className="text-cyan-300/90">{coreName}</span>
                          <span aria-hidden="true">·</span>
                          <span>{member.blueprint.organs.length} organs</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {bioUsed}/{roomConfig.biomassBudget} Bio
                          </span>
                          {synCount > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-amber-300">{synCount} syn</span>
                            </>
                          )}
                        </>
                      )}
                    </div>

                    {!isSelf && peerDiag && (
                      <div className="text-[10px] font-mono tabular-nums text-slate-500 flex items-center gap-2">
                        <span className={transportColorClass(peerDiag.activeTransport)}>
                          {peerDiag.activeTransport}
                        </span>
                        {peerDiag.rttAvgMs !== null && <span>{peerDiag.rttAvgMs} ms</span>}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {bots.map((bot) => {
              const botCorePlan = bot.blueprint.coreBodyPlan ?? "DRIFTER";
              const coreName = CORE_BODY_PLANS[botCorePlan].name;
              const displayBlueprint =
                roomConfig.mode === "DRAFT_GAUNTLET"
                  ? {
                      ...createMultiplayerDraftStarterBlueprint(botCorePlan),
                      id: bot.blueprint.id,
                      name: bot.blueprint.name,
                      color: bot.blueprint.color,
                    }
                  : bot.blueprint;
              const bioUsed = computeTotalBiomass(displayBlueprint.organs);
              return (
                <div
                  key={bot.botId}
                  className="rounded-xl border border-slate-800/90 bg-[#07131e]/85 p-3.5 flex items-center gap-3.5"
                >
                  <BlueprintThumbCanvas blueprint={displayBlueprint} size={70} />

                  <div className="min-w-0 flex-1 flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: bot.blueprint.color }}
                        />
                        <span className="font-display font-bold text-sm text-slate-100 truncate">
                          {bot.blueprint.name}
                        </span>
                        <span className="text-[10px] font-mono text-slate-400 shrink-0">
                          AI
                        </span>
                      </div>

                      {isHost && (
                        <button
                          onClick={() => onRemoveBot(bot.botId)}
                          title="Remove Bot"
                          aria-label="Remove Bot"
                          className="w-6 h-6 rounded-md bg-slate-900 hover:bg-rose-950/70 border border-slate-700/80 hover:border-rose-500/40 text-slate-400 hover:text-rose-300 flex items-center justify-center cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono tabular-nums text-slate-400">
                      {roomConfig.mode === "DRAFT_GAUNTLET" ? (
                        <span className="text-amber-300/90">
                          {coreName} · 1 Horn + 2 Jets · {bioUsed} Bio
                        </span>
                      ) : (
                        <>
                          <span className="text-cyan-300/90">{coreName}</span>
                          <span aria-hidden="true">·</span>
                          <span className="flex items-center gap-1">
                            <Shield className="w-3 h-3 text-slate-500" />
                            {displayBlueprint.organs.length}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{bioUsed} Bio</span>
                        </>
                      )}
                    </div>

                    <div className="text-[11px] font-mono text-emerald-300/85">
                      Ready
                    </div>
                  </div>
                </div>
              );
            })}

            {Array.from({ length: openSlotCount }, (_, idx) => (
              <div
                key={`open-${idx}`}
                className="rounded-xl border border-dashed border-slate-800/90 bg-[#050f19]/50 p-4 flex items-center justify-between gap-3 min-h-[100px]"
              >
                <div className="flex items-center gap-3 text-slate-500">
                  <div className="w-12 h-12 rounded-lg border border-dashed border-slate-800 flex items-center justify-center">
                    <Link2 className="w-4 h-4 text-slate-600" />
                  </div>
                  <div>
                    <div className="text-xs font-medium text-slate-400">Open Hunter Slot</div>
                    <div className="text-[11px] text-slate-500">
                      Share invite link or add an AI rival
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </main>

        {/* Right Sidebar: Your Creature + Room Rules + Launch */}
        <aside className="min-h-0 border-t lg:border-t-0 lg:border-l border-slate-800/80 bg-[#07121c] p-5 flex flex-col justify-between gap-5 overflow-y-auto">
          <div className="flex flex-col gap-5">
            {/* Local Player Creature Lab Card */}
            <section className="rounded-xl bg-[#0a1826] border border-slate-800 p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display font-bold text-sm text-slate-100">
                  {roomConfig.mode === "DRAFT_GAUNTLET" ? "Draft Gauntlet Run" : "Your Predator"}
                </h2>
                <span className="text-[11px] font-mono tabular-nums text-cyan-300">
                  {roomConfig.mode === "DRAFT_GAUNTLET"
                    ? `${roomConfig.totalRounds ?? 5} Rounds`
                    : `${localBiomass}/${roomConfig.biomassBudget} Bio`}
                </span>
              </div>

              {roomConfig.mode === "DRAFT_GAUNTLET" ? (
                <>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Everyone (humans &amp; bots) begins Round 1 with <strong className="text-cyan-200">1 Bone Spike + 2 Jet Flagella</strong>: pick your Core Hull, fight Round 1, then draft 1-of-3 organs &amp; mutations between every battle.
                  </p>
                  <button
                    onClick={onToggleReady}
                    className={`w-full h-9 px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                      localReady
                        ? "bg-emerald-500/20 hover:bg-emerald-500/30 border-emerald-400/60 text-emerald-200"
                        : "bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-200"
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" />
                    {localReady ? "Ready for Draft" : "Mark Ready"}
                  </button>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-3">
                    <BlueprintThumbCanvas blueprint={localBlueprint} size={64} />
                    <div className="min-w-0 flex-1">
                      <div className="font-display font-semibold text-sm text-slate-50 truncate">
                        {localBlueprint.name}
                      </div>
                      <div className="mt-0.5 text-[11px] font-mono text-slate-400">
                        {localCoreName} · {localBlueprint.organs.length} organs
                      </div>
                      {localSynergies.length > 0 && (
                        <div className="mt-1 text-[11px] text-amber-300 flex items-center gap-1">
                          <Sparkles className="w-3 h-3 shrink-0" />
                          {localSynergies.length} active combo{localSynergies.length === 1 ? "" : "s"}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={onOpenLab}
                      className="h-9 px-3 rounded-lg bg-[#0d2436] hover:bg-[#13324a] border border-cyan-500/45 text-xs font-semibold text-cyan-200 flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Wrench className="w-3.5 h-3.5" />
                      Edit Creature
                    </button>
                    <button
                      onClick={onToggleReady}
                      className={`h-9 px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                        localReady
                          ? "bg-emerald-500/20 hover:bg-emerald-500/30 border-emerald-400/60 text-emerald-200"
                          : "bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-200"
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" />
                      {localReady ? "Ready" : "Mark Ready"}
                    </button>
                  </div>
                </>
              )}
            </section>

            {/* Match Rules (Host Controls / Guest Read-Only) */}
            <section className="rounded-xl bg-[#0a1826] border border-slate-800 p-4 flex flex-col gap-3.5">
              <div className="flex items-center justify-between">
                <h2 className="font-display font-bold text-sm text-slate-100">
                  Match Rules
                </h2>
                {!isHost && (
                  <span className="text-[11px] font-mono text-slate-500">Host Controlled</span>
                )}
              </div>

              {/* Mode Selector */}
              <div className="flex flex-col gap-1.5">
                <label className="text-[11px] text-slate-400">Mode</label>
                <div className="grid grid-cols-6 gap-1.5">
                  {(
                    [
                      { id: "DRAFT_GAUNTLET", label: "Draft Gauntlet", span: "col-span-2" },
                      { id: "DUEL", label: "1v1 Duel", span: "col-span-2" },
                      { id: "CHAOS_PIT", label: "Chaos Pit", span: "col-span-2" },
                      { id: "LIVE_GRAFT_PIT", label: "Live-Graft Pit", span: "col-span-3" },
                      { id: "LEVIATHAN_HUNT", label: "Leviathan Raid", span: "col-span-3" },
                    ] as const
                  ).map((item) => {
                    const active = roomConfig.mode === item.id;
                    return (
                      <button
                        key={item.id}
                        disabled={!isHost}
                        onClick={() => handleSelectMode(item.id)}
                        className={`${item.span} h-8 px-2 rounded-lg border text-[11px] font-semibold transition-colors whitespace-nowrap ${
                          active
                            ? item.id === "DRAFT_GAUNTLET"
                              ? "bg-amber-500/20 border-amber-400/65 text-amber-200"
                              : item.id === "LIVE_GRAFT_PIT"
                              ? "bg-emerald-500/20 border-emerald-400/65 text-emerald-200"
                              : item.id === "LEVIATHAN_HUNT"
                              ? "bg-rose-500/20 border-rose-400/65 text-rose-200"
                              : "bg-cyan-500/20 border-cyan-400/60 text-cyan-200"
                            : "bg-[#06101a] border-slate-800 text-slate-400 hover:text-slate-200"
                        } ${isHost ? "cursor-pointer" : "cursor-default"}`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Max Slots (non-Duel modes) */}
              {roomConfig.mode !== "DUEL" && (
                <div className="flex flex-col gap-1.5">
                  <label className="text-[11px] text-slate-400">
                    {roomConfig.mode === "LEVIATHAN_HUNT"
                      ? "Hunter Party Size"
                      : "Arena Capacity"}
                  </label>
                  <div
                    className={`grid gap-1.5 ${
                      roomConfig.mode === "DRAFT_GAUNTLET" ? "grid-cols-4" : "grid-cols-3"
                    }`}
                  >
                    {(roomConfig.mode === "DRAFT_GAUNTLET"
                      ? [2, 3, 4, 6]
                      : roomConfig.mode === "LEVIATHAN_HUNT"
                      ? [2, 3, 4]
                      : [4, 5, 6]
                    ).map(
                      (slots) => {
                        const active = roomConfig.maxSlots === slots;
                        const tooSmall = slots < members.length;
                        return (
                          <button
                            key={slots}
                            disabled={!isHost || tooSmall}
                            onClick={() =>
                              onUpdateRoomConfig({ ...roomConfig, maxSlots: slots })
                            }
                            className={`h-8 rounded-lg border text-xs font-mono font-semibold transition-colors ${
                              active
                                ? "bg-cyan-500/20 border-cyan-400/60 text-cyan-200"
                                : "bg-[#06101a] border-slate-800 text-slate-400 hover:text-slate-200"
                            } ${
                              isHost && !tooSmall
                                ? "cursor-pointer"
                                : "cursor-default opacity-50"
                            }`}
                          >
                            {slots}P
                          </button>
                        );
                      }
                    )}
                  </div>
                </div>
              )}

              {/* Mode-Specific Rules: Draft Rounds / Live-Graft Larva Cap / Shared Biomass Cap */}
              {roomConfig.mode === "DRAFT_GAUNTLET" ? (
                <div className="flex flex-col gap-1.5">
                  <label className="text-[11px] text-slate-400">Draft Series Length</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {([3, 5, 7] as const).map((rounds) => {
                      const active = (roomConfig.totalRounds ?? 5) === rounds;
                      return (
                        <button
                          key={rounds}
                          disabled={!isHost}
                          onClick={() =>
                            onUpdateRoomConfig({ ...roomConfig, totalRounds: rounds })
                          }
                          className={`h-8 rounded-lg border text-xs font-mono font-semibold tabular-nums transition-colors ${
                            active
                              ? "bg-amber-500/20 border-amber-400/65 text-amber-200"
                              : "bg-[#06101a] border-slate-800 text-slate-400 hover:text-slate-200"
                          } ${isHost ? "cursor-pointer" : "cursor-default"}`}
                        >
                          {rounds} Rounds
                        </button>
                      );
                    })}
                  </div>
                  <div className="text-[10px] font-mono text-slate-400 leading-relaxed">
                    {roomConfig.maxSlots >= 4
                      ? "FFA Points: 1st 4 · 2nd 2 · 3rd 1 · 4th 0 (+2 Rerolls for last place)"
                      : roomConfig.maxSlots === 3
                      ? "3P FFA Points: 1st 3 · 2nd 1 · 3rd 0 (+1 Reroll on loss)"
                      : "Biomass scales +5/round · Dual Milestones after R1 & R3 · +1 Reroll on loss"}
                  </div>
                </div>
              ) : roomConfig.mode === "LIVE_GRAFT_PIT" ? (
                <div className="rounded-lg bg-emerald-950/35 border border-emerald-500/30 px-3 py-2 text-[11px] text-emerald-200/90 leading-relaxed">
                  Everyone spawns as an <strong className="font-mono">{SIM_CONFIG.liveGraftStartBiomass} Bio</strong> larva. Swim over severed or drifting wild organs to graft live up to <strong className="font-mono">{SIM_CONFIG.liveGraftBiomassCap} Bio</strong>.
                </div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  <label className="text-[11px] text-slate-400">
                    {roomConfig.mode === "LEVIATHAN_HUNT"
                      ? "Hunter Biomass Cap"
                      : "Shared Biomass Cap"}
                  </label>
                  <div className="grid grid-cols-4 gap-1.5">
                    {BUDGET_PRESETS.map((cap) => {
                      const active = roomConfig.biomassBudget === cap;
                      return (
                        <button
                          key={cap}
                          disabled={!isHost}
                          onClick={() =>
                            onUpdateRoomConfig({ ...roomConfig, biomassBudget: cap })
                          }
                          className={`h-8 rounded-lg border text-xs font-mono font-semibold tabular-nums transition-colors ${
                            active
                              ? "bg-cyan-500/20 border-cyan-400/60 text-cyan-200"
                              : "bg-[#06101a] border-slate-800 text-slate-400 hover:text-slate-200"
                          } ${isHost ? "cursor-pointer" : "cursor-default"}`}
                        >
                          {cap}
                        </button>
                      );
                    })}
                  </div>
                  {roomConfig.mode === "LEVIATHAN_HUNT" && (
                    <div className="text-[10px] font-mono text-rose-200/80 leading-relaxed">
                      All lobby hunters team up vs the Abyssal Sovereign (auto-fills to 3 hunters if under-staffed).
                    </div>
                  )}
                </div>
              )}

              {/* Arena Toggles */}
              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="button"
                  disabled={!isHost}
                  onClick={() =>
                    onUpdateRoomConfig({
                      ...roomConfig,
                      enableArenaToys: !roomConfig.enableArenaToys,
                    })
                  }
                  className={`flex items-center justify-between px-3 py-2 rounded-lg border text-xs transition-colors ${
                    roomConfig.enableArenaToys
                      ? "bg-[#0d2233] border-cyan-500/40 text-slate-100"
                      : "bg-[#06101a] border-slate-800 text-slate-400"
                  } ${isHost ? "cursor-pointer" : "cursor-default"}`}
                >
                  <span>Arena Toys (Mines, Vents, Rocks)</span>
                  <span className="font-mono text-[11px] text-cyan-300">
                    {roomConfig.enableArenaToys ? "ON" : "OFF"}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={!isHost}
                  onClick={() =>
                    onUpdateRoomConfig({
                      ...roomConfig,
                      enableBlooms: !roomConfig.enableBlooms,
                    })
                  }
                  className={`flex items-center justify-between px-3 py-2 rounded-lg border text-xs transition-colors ${
                    roomConfig.enableBlooms
                      ? "bg-[#0d2233] border-cyan-500/40 text-slate-100"
                      : "bg-[#06101a] border-slate-800 text-slate-400"
                  } ${isHost ? "cursor-pointer" : "cursor-default"}`}
                >
                  <span>Biomass Blooms</span>
                  <span className="font-mono text-[11px] text-cyan-300">
                    {roomConfig.enableBlooms ? "ON" : "OFF"}
                  </span>
                </button>
              </div>
            </section>
          </div>

          {/* Bottom Launch Area */}
          <div className="flex flex-col gap-2 shrink-0">
            {isHost ? (
              <>
                <button
                  onClick={onStartMatch}
                  disabled={!canStart}
                  className="w-full h-12 px-4 rounded-xl bg-cyan-400 hover:bg-cyan-300 disabled:bg-slate-800 disabled:text-slate-500 active:scale-[0.985] text-slate-950 font-display font-extrabold text-sm tracking-wide flex items-center justify-center gap-2 shadow-[0_8px_24px_rgba(34,211,238,0.24)] disabled:shadow-none transition-all cursor-pointer disabled:cursor-not-allowed"
                >
                  <Play className="w-4 h-4 fill-current" />
                  {roomConfig.mode === "DRAFT_GAUNTLET"
                    ? "Start Draft Gauntlet"
                    : roomConfig.mode === "LIVE_GRAFT_PIT"
                    ? "Start Live-Graft Pit"
                    : roomConfig.mode === "LEVIATHAN_HUNT"
                    ? "Launch Leviathan Raid"
                    : "Start Match"}
                </button>
                <div className="text-center text-[11px] text-slate-400">
                  {!canStart
                    ? "Invite a friend or add a bot to begin."
                    : allHumansReady
                    ? "All hunters ready."
                    : "Some hunters are still preparing — you can still launch."}
                </div>
              </>
            ) : (
              <div className="rounded-xl bg-[#0a1826] border border-slate-800 px-4 py-3.5 text-center text-xs text-slate-300">
                {hostConnected
                  ? roomConfig.mode === "DRAFT_GAUNTLET"
                    ? "Connected to host. Mark Ready — Round 1 Draft starts when host launches."
                    : "Connected to host. Customize your predator and mark Ready."
                  : "Joining room via P2P / encrypted relay..."}
              </div>
            )}
          </div>
        </aside>
      </div>

      {diagOpen && (
        <NetworkDiagnosticsModal
          diagnostics={diagnostics}
          onClose={() => setDiagOpen(false)}
        />
      )}
    </div>
  );
};
