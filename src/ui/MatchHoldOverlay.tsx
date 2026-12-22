import React, { useEffect, useState } from "react";
import { CORE_BODY_PLANS, ORGAN_SPECS } from "../config.ts";
import type { MatchHoldStatus, MatchSpawnEntry } from "../net/network.ts";
import { computeTotalBiomass } from "../sim/organs.ts";
import { BlueprintThumbCanvas } from "./LobbyOverlay.tsx";

export interface MatchHold extends Pick<MatchHoldStatus, "resuming" | "waitingFor"> {
  kind: "COUNTDOWN" | "PAUSED";
  endsAt: number; // performance.now() timestamp
}

interface MatchHoldOverlayProps {
  hold: MatchHold;
  spawns: readonly MatchSpawnEntry[];
  localCreatureId?: number;
}

/** Pre-fight 3-2-1 with every build on show, and the "waiting for reconnect" pause. */
export const MatchHoldOverlay: React.FC<MatchHoldOverlayProps> = ({
  hold,
  spawns,
  localCreatureId,
}) => {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(performance.now()), 100);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(1, Math.ceil((hold.endsAt - now) / 1000));
  const isPaused = hold.kind === "PAUSED";

  return (
    <div
      role="status"
      className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-6 p-6 pointer-events-none bg-[#030910]/55"
    >
      <div className="text-center">
        <div className="text-sm font-mono text-cyan-200">
          {isPaused
            ? `${hold.waitingFor ?? "Your rival"} disconnected`
            : hold.resuming
              ? "Resuming in"
              : "Fight starts in"}
        </div>
        <div
          key={isPaused ? "paused" : seconds}
          className="font-display font-extrabold text-7xl tabular-nums text-slate-50 drop-shadow-[0_4px_24px_rgba(34,211,238,0.45)]"
        >
          {isPaused ? "Paused" : seconds}
        </div>
        {isPaused && (
          <div className="mt-1 text-sm text-slate-300 tabular-nums">
            They forfeit in {seconds}s unless they reconnect
          </div>
        )}
      </div>

      {!isPaused && !hold.resuming && (
        <div className="flex flex-wrap items-stretch justify-center gap-3 max-w-5xl">
          {spawns.map((s) => (
            <div
              key={s.creatureId}
              className={`w-72 rounded-xl border p-3 flex items-center gap-3 bg-[#081521]/95 ${
                s.creatureId === localCreatureId ? "border-cyan-500/60" : "border-slate-700"
              }`}
            >
              <BlueprintThumbCanvas blueprint={s.blueprint} size={64} />
              <div className="min-w-0">
                <div className="font-display font-bold text-sm text-slate-50 truncate">
                  {s.name}
                  {s.creatureId === localCreatureId ? " (You)" : ""}
                </div>
                <div className="text-[11px] font-mono text-cyan-300">
                  {CORE_BODY_PLANS[s.blueprint.coreBodyPlan ?? "DRIFTER"].name} ·{" "}
                  {computeTotalBiomass(s.blueprint.organs)} Bio
                </div>
                <div className="mt-0.5 text-[11px] leading-snug text-slate-300">
                  {summarizeOrgans(s)}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

function summarizeOrgans(spawn: MatchSpawnEntry): string {
  const counts = new Map<string, number>();
  for (const o of spawn.blueprint.organs) {
    const label = ORGAN_SPECS[o.organId].shortLabel;
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts].map(([label, n]) => (n > 1 ? `${n}× ${label}` : label)).join(" · ");
}
