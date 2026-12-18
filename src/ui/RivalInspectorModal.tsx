import React, { useEffect, useMemo, useRef } from "react";
import { X, Sparkles, Dna } from "lucide-react";
import {
  CORE_BODY_PLANS,
  MUTATION_SPECS,
  ORGAN_SPECS,
  SYNERGY_SPECS,
} from "../config.ts";
import { renderBlueprintPreviewCanvas } from "../render/canvasRenderer.ts";
import { computeActiveSynergies } from "../sim/synergies.ts";
import type { CreatureBlueprint, OrganId, SynergyId } from "../sim/types.ts";
import { OrganIcon } from "./OrganIcons.tsx";

export interface InspectableRival {
  creatureId: number;
  blueprint: CreatureBlueprint;
}

interface RivalInspectorModalProps {
  rivals: InspectableRival[];
  selectedIndex: number;
  onSelectIndex: (idx: number) => void;
  onClose: () => void;
}

export const RivalInspectorModal: React.FC<RivalInspectorModalProps> = ({
  rivals,
  selectedIndex,
  onSelectIndex,
  onClose,
}) => {
  const safeIdx = Math.max(0, Math.min(rivals.length - 1, selectedIndex));
  const rival = rivals[safeIdx];
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const blueprint = rival?.blueprint;

  const summary = useMemo(() => {
    if (!blueprint) return null;
    const planId = blueprint.coreBodyPlan ?? "DRIFTER";
    const plan = CORE_BODY_PLANS[planId];
    const biomass = blueprint.organs.reduce(
      (sum, o) => sum + ORGAN_SPECS[o.organId].biomassCost,
      0
    );

    const activeSyns = computeActiveSynergies(blueprint.organs);
    const uniqueSynergies: SynergyId[] = [];
    for (const s of activeSyns) {
      if (!uniqueSynergies.includes(s.id)) uniqueSynergies.push(s.id);
    }

    const organCounts = new Map<OrganId, number>();
    for (const node of blueprint.organs) {
      organCounts.set(node.organId, (organCounts.get(node.organId) ?? 0) + 1);
    }
    const groupedOrgans = Array.from(organCounts.entries()).sort((a, b) => {
      const costDiff = ORGAN_SPECS[b[0]].biomassCost - ORGAN_SPECS[a[0]].biomassCost;
      if (costDiff !== 0) return costDiff;
      return b[1] - a[1];
    });

    return {
      plan,
      biomass,
      uniqueSynergies,
      groupedOrgans,
      mutations: blueprint.mutations ?? [],
    };
  }, [blueprint]);

  useEffect(() => {
    if (!blueprint) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    const start = performance.now();
    const cssW = 248;
    const cssH = 216;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);

    const draw = (now: number) => {
      const t = (now - start) / 1000;
      ctx.save();
      ctx.scale(dpr, dpr);
      renderBlueprintPreviewCanvas(ctx, blueprint, cssW, cssH, t);
      ctx.restore();
      rafId = requestAnimationFrame(draw);
    };
    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [blueprint]);

  if (!blueprint || !summary) return null;

  return (
    <div
      className="absolute inset-0 z-40 bg-[#030910]/85 backdrop-blur-xs flex items-center justify-center p-4 animate-overlay-in"
      onClick={onClose}
    >
      <div
        className="bg-[#091622] border border-slate-700/90 rounded-2xl p-5 w-[560px] max-w-[95vw] max-h-[90vh] overflow-y-auto shadow-2xl flex flex-col gap-4 animate-game-in text-left"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-mono uppercase tracking-[0.18em] text-cyan-300/85">
              Rival Anatomy
            </div>
            <div className="mt-0.5 flex items-baseline gap-2.5 flex-wrap">
              <h3
                className="font-display font-bold text-xl truncate"
                style={{ color: blueprint.color }}
              >
                {blueprint.name}
              </h3>
              <span className="text-xs font-mono text-slate-400">
                {summary.plan.name} · {summary.biomass} Bio · {blueprint.organs.length} Organs
              </span>
            </div>
          </div>

          <button
            onClick={onClose}
            aria-label="Close Rival Inspector"
            className="w-8 h-8 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-slate-300 hover:text-slate-100 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Multi-rival selector tabs (FFA / Chaos Pit) */}
        {rivals.length > 1 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {rivals.map((r, idx) => {
              const active = idx === safeIdx;
              return (
                <button
                  key={r.creatureId}
                  onClick={() => onSelectIndex(idx)}
                  className={`px-2.5 py-1 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors flex items-center gap-1.5 ${
                    active
                      ? "bg-slate-800/95 border-cyan-400/55 text-slate-50"
                      : "bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700"
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: r.blueprint.color }}
                  />
                  {r.blueprint.name}
                </button>
              );
            })}
          </div>
        )}

        {/* Blueprint Canvas + Hull Trait */}
        <div className="grid grid-cols-1 sm:grid-cols-[248px_1fr] gap-4 items-start">
          <div className="flex flex-col gap-2">
            <div className="relative rounded-xl bg-[#040d16] border border-slate-800/90 overflow-hidden flex items-center justify-center">
              <div
                className="absolute inset-0 pointer-events-none opacity-45"
                style={{
                  background: `radial-gradient(circle at center, ${blueprint.color}22 0%, transparent 68%)`,
                }}
              />
              <canvas
                ref={canvasRef}
                style={{ width: 248, height: 216 }}
                className="relative block"
              />
            </div>

            <div className="rounded-xl bg-[#06111c] border border-slate-800/80 px-3 py-2">
              <div className="text-[11px] font-mono text-slate-400 flex items-center justify-between">
                <span>{summary.plan.name} Hull</span>
                <span className="tabular-nums text-slate-300">
                  {summary.plan.maxHp} HP
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-300 leading-snug">
                {summary.plan.traitShort}
              </p>
            </div>
          </div>

          {/* Right Column: Synergies, Mutations, Organs */}
          <div className="flex flex-col gap-3 min-w-0">
            {/* Active Synergies */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-amber-300/90">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Active Synergies ({summary.uniqueSynergies.length})</span>
              </div>
              {summary.uniqueSynergies.length > 0 ? (
                <div className="flex flex-col gap-1.5">
                  {summary.uniqueSynergies.map((synId) => {
                    const spec = SYNERGY_SPECS[synId];
                    return (
                      <div
                        key={synId}
                        className="rounded-lg bg-[#06111c] border border-slate-800/90 px-2.5 py-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className="text-xs font-semibold"
                            style={{ color: spec.color }}
                          >
                            {spec.name}
                          </span>
                          <span className="text-[10px] font-mono text-slate-500">
                            {ORGAN_SPECS[spec.organA].shortLabel} +{" "}
                            {ORGAN_SPECS[spec.organB].shortLabel}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11.5px] text-slate-300 leading-snug">
                          {spec.plainEffect}
                        </p>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-xs text-slate-500 py-1">No active organ synergies</div>
              )}
            </div>

            {/* Mutations */}
            {summary.mutations.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-cyan-300/90">
                  <Dna className="w-3.5 h-3.5" />
                  <span>Mutations</span>
                </div>
                <div className="flex flex-col gap-1.5">
                  {summary.mutations.map((mId) => {
                    const mSpec = MUTATION_SPECS[mId];
                    return (
                      <div
                        key={mId}
                        className="rounded-lg bg-[#06111c] border border-slate-800/90 px-2.5 py-1.5"
                      >
                        <div className="text-xs font-semibold text-cyan-200">
                          {mSpec.name}
                        </div>
                        <p className="text-[11px] text-slate-400 leading-snug">
                          {mSpec.shortRule}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Organ Roster */}
            <div className="flex flex-col gap-1.5">
              <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
                Mounted Organs
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {summary.groupedOrgans.map(([organId, count]) => {
                  const spec = ORGAN_SPECS[organId];
                  return (
                    <div
                      key={organId}
                      className="rounded-lg bg-[#06111c] border border-slate-800/80 px-2 py-1.5 flex items-center gap-2 min-w-0"
                    >
                      <OrganIcon organId={organId} size={18} className="shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="text-[11.5px] font-medium text-slate-200 truncate">
                          {count > 1 ? `${count}× ` : ""}
                          {spec.name}
                        </div>
                        <div className="text-[10px] font-mono text-slate-500">
                          {spec.biomassCost} Bio · {spec.role}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end pt-1 border-t border-slate-800/80">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap"
          >
            Back to Match Summary
          </button>
        </div>
      </div>
    </div>
  );
};
