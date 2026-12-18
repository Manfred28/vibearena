import React, { useEffect } from "react";
import { Dices, Eye, Sparkles } from "lucide-react";
import {
  ALL_CORE_BODY_PLAN_IDS,
  CORE_BODY_PLANS,
  MUTATION_SPECS,
  ORGAN_SPECS,
} from "../config.ts";
import { getPossibleSynergiesForOrgan } from "../sim/synergies.ts";
import type { CoreBodyPlanId, OrganId, OrganNode } from "../sim/types.ts";
import type { DraftBatch, DraftOffer } from "./CreatureLab.tsx";
import { CoreBodyPlanIcon, OrganIcon } from "./OrganIcons.tsx";

interface CorePlanOverlayProps {
  subtitle?: string;
  onSelectCorePlan: (plan: CoreBodyPlanId) => void;
}

export const CorePlanOverlay: React.FC<CorePlanOverlayProps> = ({
  subtitle,
  onSelectCorePlan,
}) => {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Digit1" && ALL_CORE_BODY_PLAN_IDS[0]) onSelectCorePlan(ALL_CORE_BODY_PLAN_IDS[0]);
      if (e.code === "Digit2" && ALL_CORE_BODY_PLAN_IDS[1]) onSelectCorePlan(ALL_CORE_BODY_PLAN_IDS[1]);
      if (e.code === "Digit3" && ALL_CORE_BODY_PLAN_IDS[2]) onSelectCorePlan(ALL_CORE_BODY_PLAN_IDS[2]);
      if (e.code === "Digit4" && ALL_CORE_BODY_PLAN_IDS[3]) onSelectCorePlan(ALL_CORE_BODY_PLAN_IDS[3]);
      if (e.code === "Digit5" && ALL_CORE_BODY_PLAN_IDS[4]) onSelectCorePlan(ALL_CORE_BODY_PLAN_IDS[4]);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onSelectCorePlan]);

  const roleByPlan: Record<CoreBodyPlanId, string> = {
    DART: "Agile Whip Hunter",
    DRIFTER: "Symbiotic Generalist",
    LEVIATHAN: "Armored Dreadnought",
    NAUTILUS: "Rear-Shelled Bastion",
    SIPHONOPHORE: "Twin-Lobe Pendulum",
  };

  return (
    <div className="absolute inset-0 z-30 bg-[#030910]/84 backdrop-blur-xs flex items-center justify-center p-4 md:p-6 overflow-y-auto animate-overlay-in">
      <div className="w-full max-w-6xl flex flex-col gap-5 my-auto">
        <div className="text-center animate-game-in">
          <div className="text-xs font-mono text-cyan-300/90 tracking-wider">
            {subtitle ?? "5-Round Gauntlet · 3 Hearts"}
          </div>
          <h2 className="mt-1.5 text-3xl md:text-4xl font-display font-extrabold text-slate-50">
            Choose Your Core Hull
          </h2>
          <p className="mt-1.5 text-sm text-slate-400 max-w-2xl mx-auto">
            Each chassis brings a signature physics trait, mounting anatomy, hull integrity, and starting Biomass.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {ALL_CORE_BODY_PLAN_IDS.map((planId, idx) => {
            const plan = CORE_BODY_PLANS[planId];
            const isBalanced = planId === "DRIFTER";
            const hpPct = Math.round((plan.maxHp / 340) * 100);
            const turnPct = Math.round((plan.turnTorqueMult / 1.35) * 100);
            const speedPct = Math.round((plan.cruiseMult / 1.15) * 100);

            return (
              <button
                key={planId}
                onClick={() => onSelectCorePlan(planId)}
                style={{ animationDelay: `${idx * 45}ms` }}
                className={`group animate-card-rise p-4 rounded-2xl border text-left transition-all duration-150 cursor-pointer flex flex-col justify-between gap-3.5 hover:-translate-y-1 active:scale-[0.985] ${
                  isBalanced
                    ? "bg-[#0b1c2b] border-cyan-400/65 hover:border-cyan-300 shadow-[0_12px_36px_rgba(34,211,238,0.12)]"
                    : "bg-[#081521] border-slate-800 hover:border-cyan-400/65 hover:bg-[#0b1c2b]"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 mb-2.5">
                    <span>[{idx + 1}]</span>
                    <span className="text-cyan-300 font-semibold">
                      {plan.startBiomass} Bio
                    </span>
                  </div>

                  <div className="mb-3 h-24 flex items-center justify-center rounded-xl bg-[#050d15] border border-slate-800/80 group-hover:border-cyan-500/35 transition-colors">
                    <CoreBodyPlanIcon planId={planId} size={68} />
                  </div>

                  <h3 className="text-lg font-display font-bold text-slate-50 group-hover:text-cyan-200 transition-colors">
                    {plan.name}
                  </h3>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {roleByPlan[planId]}
                  </div>

                  <div className="mt-2.5 pt-2 border-t border-slate-800/80">
                    <div
                      className="text-[11px] font-display font-bold"
                      style={{ color: plan.accentColor }}
                    >
                      {plan.traitName}
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-300/90 leading-snug">
                      {plan.traitShort}
                    </p>
                  </div>
                </div>

                {/* Tactile Stat Bars */}
                <div className="pt-2.5 border-t border-slate-800/90 flex flex-col gap-1.5 text-[10px] font-mono tabular-nums">
                  <div className="flex items-center gap-2">
                    <span className="w-10 text-slate-400">Hull</span>
                    <div className="flex-1 h-1.5 rounded-full bg-slate-900 overflow-hidden">
                      <div
                        className="h-full bg-emerald-400/90 rounded-full"
                        style={{ width: `${hpPct}%` }}
                      />
                    </div>
                    <span className="w-7 text-right text-slate-100">{plan.maxHp}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-10 text-slate-400">Whip</span>
                    <div className="flex-1 h-1.5 rounded-full bg-slate-900 overflow-hidden">
                      <div
                        className="h-full bg-cyan-400/90 rounded-full"
                        style={{ width: `${turnPct}%` }}
                      />
                    </div>
                    <span className="w-7 text-right text-cyan-300">
                      {Math.round(plan.turnTorqueMult * 100)}%
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-10 text-slate-400">Swim</span>
                    <div className="flex-1 h-1.5 rounded-full bg-slate-900 overflow-hidden">
                      <div
                        className="h-full bg-sky-400/90 rounded-full"
                        style={{ width: `${speedPct}%` }}
                      />
                    </div>
                    <span className="w-7 text-right text-slate-200">
                      {Math.round(plan.cruiseMult * 100)}%
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

interface DraftOverlayProps {
  draftBatch: DraftBatch;
  roundIndex: number;
  biomassBudget: number;
  bonusBiomass: number;
  freeRerolls: number;
  mountedOrgans: readonly OrganNode[];
  onClaimDraft: (offer: DraftOffer) => void;
  onRerollDraft: () => void;
  onPeekBuild: () => void;
}

export const DraftOverlay: React.FC<DraftOverlayProps> = ({
  draftBatch,
  roundIndex,
  biomassBudget,
  bonusBiomass,
  freeRerolls,
  mountedOrgans,
  onClaimDraft,
  onRerollDraft,
  onPeekBuild,
}) => {
  const mountedOrganIds = new Set<OrganId>(mountedOrgans.map((o) => o.organId));

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Digit1" && draftBatch.offers[0]) {
        onClaimDraft(draftBatch.offers[0]);
      } else if (e.code === "Digit2" && draftBatch.offers[1]) {
        onClaimDraft(draftBatch.offers[1]);
      } else if (e.code === "Digit3" && draftBatch.offers[2]) {
        onClaimDraft(draftBatch.offers[2]);
      } else if (e.code === "KeyR" && freeRerolls > 0) {
        onRerollDraft();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [draftBatch.offers, freeRerolls, onClaimDraft, onRerollDraft]);

  return (
    <div className="absolute inset-0 z-30 bg-[#030910]/82 backdrop-blur-xs flex items-center justify-center p-6 animate-overlay-in">
      <div className="w-full max-w-4xl flex flex-col gap-6">
        {/* Header */}
        <div className="text-center animate-game-in">
          <div className="text-xs font-mono text-cyan-300/90 tabular-nums">
            Round {roundIndex + 1} Cap: {biomassBudget} Bio
            {bonusBiomass > 0 ? ` (+${bonusBiomass} Digested)` : ""} · {draftBatch.subtitle}
          </div>
          <h2 className="mt-1.5 text-3xl md:text-4xl font-display font-extrabold text-slate-50">
            {draftBatch.title}
          </h2>
        </div>

        {/* 3 Tall Roguelite Choice Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {draftBatch.offers.map((offer, idx) => {
            if (offer.kind === "ORGAN") {
              const spec = ORGAN_SPECS[offer.organId];
              const sizeLabel =
                spec.sizeClass === "LARGE"
                  ? "Large"
                  : spec.sizeClass === "MEDIUM"
                  ? "Medium"
                  : "Small";
              const matchingSynergies = getPossibleSynergiesForOrgan(offer.organId).filter(
                (s) => mountedOrganIds.has(s.partnerOrganId)
              );

              return (
                <button
                  key={`draft-${idx}-${offer.organId}`}
                  onClick={() => onClaimDraft(offer)}
                  style={{ animationDelay: `${idx * 55}ms` }}
                  className="group animate-card-rise p-5 rounded-2xl bg-[#081521] hover:bg-[#0d2132] border border-slate-700/80 hover:border-cyan-400/80 text-left transition-all duration-150 cursor-pointer flex flex-col justify-between gap-4 hover:-translate-y-1 active:scale-[0.985] shadow-[0_12px_32px_rgba(0,0,0,0.4)]"
                >
                  <div>
                    <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 mb-3">
                      <span>[{idx + 1}]</span>
                      <span className="text-cyan-300 font-semibold">
                        {spec.biomassCost} Bio
                      </span>
                    </div>

                    <div className="mb-4 h-28 flex items-center justify-center rounded-xl bg-[#050d15] border border-slate-800/80 group-hover:border-cyan-500/35 transition-colors">
                      <OrganIcon organId={offer.organId} size={68} />
                    </div>

                    <h3 className="text-lg font-display font-bold text-slate-50 group-hover:text-cyan-200 transition-colors">
                      {spec.name}
                    </h3>
                    <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-400">
                      {sizeLabel} · {spec.limbMaxHp} HP · Depth 1
                      {spec.maxDepth > 1 ? `–${spec.maxDepth}` : ""}
                    </div>
                    <p className="mt-2.5 text-xs text-slate-300/90 leading-relaxed">
                      {spec.description}
                    </p>
                  </div>

                  {/* Live Synergy Match Preview */}
                  <div className="pt-3 border-t border-slate-800/90">
                    {offer.organId === "CALCIFIED_SPINE" ? (
                      <div className="text-[11px] text-cyan-300 leading-snug">
                        Neural Conduit: Bridges 1-hop synergies between organs mounted on it.
                      </div>
                    ) : matchingSynergies.length > 0 ? (
                      <div className="text-[11px] text-amber-300 font-medium leading-snug">
                        Combos with your build:{" "}
                        {matchingSynergies
                          .map((m) => `${m.synergy.name}`)
                          .join(" · ")}
                      </div>
                    ) : (
                      <div className="text-[11px] text-slate-500 leading-snug">
                        {spec.role}
                      </div>
                    )}
                  </div>
                </button>
              );
            }

            const mSpec = MUTATION_SPECS[offer.mutationId];
            return (
              <button
                key={`draft-${idx}-${offer.mutationId}`}
                onClick={() => onClaimDraft(offer)}
                style={{ animationDelay: `${idx * 55}ms` }}
                className="group animate-card-rise p-5 rounded-2xl bg-[#130f26] hover:bg-[#1c1638] border border-violet-500/55 hover:border-amber-300 text-left transition-all duration-150 cursor-pointer flex flex-col justify-between gap-4 hover:-translate-y-1 active:scale-[0.985] shadow-[0_12px_32px_rgba(0,0,0,0.45)]"
              >
                <div>
                  <div className="flex items-center justify-between text-[11px] font-mono text-violet-300/75 mb-3">
                    <span>[{idx + 1}]</span>
                    <span className="text-amber-300 font-semibold">Core Mutation</span>
                  </div>

                  <div className="mb-4 h-28 flex items-center justify-center rounded-xl bg-[#090714] border border-violet-500/30 group-hover:border-amber-300/50 transition-colors">
                    <div
                      className="w-16 h-16 rounded-2xl flex items-center justify-center"
                      style={{
                        backgroundColor: `${mSpec.color}1f`,
                        border: `1px solid ${mSpec.color}70`,
                      }}
                    >
                      <Sparkles
                        className="w-8 h-8"
                        style={{ color: mSpec.color }}
                      />
                    </div>
                  </div>

                  <h3
                    className="text-lg font-display font-bold transition-colors"
                    style={{ color: mSpec.color }}
                  >
                    {mSpec.name}
                  </h3>
                  <div className="mt-0.5 text-[11px] font-mono text-violet-300/80">
                    Rule-Bending Core Passive
                  </div>
                  <p className="mt-2.5 text-xs text-slate-200/90 leading-relaxed">
                    {mSpec.description}
                  </p>
                </div>

                <div className="pt-3 border-t border-violet-500/25 text-[11px] font-medium text-amber-200/90">
                  {mSpec.shortRule}
                </div>
              </button>
            );
          })}
        </div>

        {/* Footer Actions: Reroll + Peek at Build */}
        <div className="flex items-center justify-center gap-3">
          {freeRerolls > 0 && (
            <button
              onClick={onRerollDraft}
              className="h-10 px-5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/65 text-amber-200 text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Dices className="w-4 h-4" />
              Reroll Offers ({freeRerolls}) · [R]
            </button>
          )}
          <button
            onClick={onPeekBuild}
            className="h-10 px-4 rounded-xl bg-slate-900/85 hover:bg-slate-800 border border-slate-700/80 text-slate-300 hover:text-slate-100 text-xs font-medium flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Eye className="w-3.5 h-3.5" />
            Inspect Creature First
          </button>
        </div>
      </div>
    </div>
  );
};
