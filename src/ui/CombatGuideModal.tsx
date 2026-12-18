import React, { useEffect, useState } from "react";
import {
  X,
  ChevronLeft,
  ChevronRight,
  BookOpen,
  Wind,
  ShieldAlert,
  Swords,
  Crosshair,
  Bomb,
  Flame,
} from "lucide-react";
import { SIM_CONFIG } from "../config.ts";

interface CombatGuideModalProps {
  onClose: () => void;
}

interface GuideEntry {
  id: string;
  title: string;
  badge: string;
  badgeColor: string;
  icon: React.ComponentType<{ className?: string }>;
  imageFile: string;
  summary: string;
  lookFor: string;
  howToUse: string;
  stats: string;
}

const GUIDE_ENTRIES: GuideEntry[] = [
  {
    id: "slipstream",
    title: "Wake Slipstream Drafting",
    badge: "MOBILITY & PURSUIT",
    badgeColor: "text-cyan-300 bg-cyan-500/15 border-cyan-400/30",
    icon: Wind,
    imageFile: "slipstream.png",
    summary:
      "Fast predators carve a glowing cyan hydrodynamic wake ribbon across the water. Steer into a rival's wake to draft them and close distance without burning Boost.",
    lookFor:
      "A translucent cyan corridor with directional > chevrons behind fast creatures, plus a bright cyan bow-wave arc and flank speed streaks around your predator while drafting.",
    howToUse:
      "Melee hunters can ride a kiter's wake to stay glued to their tail, or cut across a heavy brawler's wake to sling around their unarmored flank.",
    stats: `Wake lasts ${(SIM_CONFIG.wakeLifetimeTicks / 60).toFixed(1)}s • +${Math.round(
      (SIM_CONFIG.wakeSlipstreamThrustMult - 1) * 100
    )}% thrust while drafting`,
  },
  {
    id: "armor-crack",
    title: "Chitin Armor-Crack & Turn-Stagger",
    badge: "ANTI-ARMOR",
    badgeColor: "text-amber-300 bg-amber-500/15 border-amber-400/30",
    icon: ShieldAlert,
    imageFile: "armor-crack.png",
    summary:
      "Chitin Bulwarks absorb 75% frontal damage — but heavy high-speed slams or Leviathan Maws crack their plating, wrenching them sideways and staggering their turn rate.",
    lookFor:
      "A bright rotating dashed amber halo with 3 orbiting fracture chevrons around the struck predator, paired with an amber crack burst.",
    howToUse:
      "Don't bounce mindlessly off shields: commit a high-speed whip or Maw bite to trigger Turn-Stagger, then immediately strafe into their exposed side before their turn torque recovers.",
    stats: `Stagger lasts ${(SIM_CONFIG.chitinCrackTurnStaggerTicks / 60).toFixed(
      2
    )}s (${Math.round(SIM_CONFIG.chitinCrackTurnTorqueMult * 100)}% turn torque) • Maw shreds ${
      SIM_CONFIG.chitinMawArmorShredMult
    }x plate HP`,
  },
  {
    id: "melee-whip",
    title: "3-Tier Melee Clarity & Limb Severing",
    badge: "KINETIC MELEE",
    badgeColor: "text-yellow-300 bg-yellow-500/15 border-yellow-400/30",
    icon: Swords,
    imageFile: "melee-whip.png",
    summary:
      "Melee damage scales with real rotational tip speed. Flicking your mouse or spinning a whip-tail turns a light graze into a devastating Whip Crit that shears off enemy organs.",
    lookFor:
      "Luminous motion smears behind fast-swung spikes, distinct hit tiers (light graze vs. golden WHIP CRIT! + hit-stop), and crimson SEVERED! bursts when an organ snaps off into edible scrap.",
    howToUse:
      "Sweep your cursor across the target right before impact to whip outer limbs at peak tip speed. Eat severed scrap to heal and regrow your own broken organs.",
    stats: `Whip trail triggers at ${SIM_CONFIG.whipTrailSpeedThreshold} px/s • Severed limbs drop healable scrap`,
  },
  {
    id: "telegraph",
    title: "Heavy Weapon Telegraphs",
    badge: "RANGED COUNTERPLAY",
    badgeColor: "text-teal-300 bg-teal-500/15 border-teal-400/30",
    icon: Crosshair,
    imageFile: "telegraph.png",
    summary:
      "High-impact ranged shots — Harpoon Tendrils, Bomb Lobbers, and Siege Mortars — briefly charge before firing so alert players can juke or block with Reef Rocks.",
    lookFor:
      "A bright dashed laser sightline (teal for Harpoon, orange for Bomb/Siege), a contracting lock-on ring around the muzzle, and a rising charge audio sweep.",
    howToUse:
      "Sidestep perpendicular to the sightline or tap Boost the instant you see the charge ray. Plain un-synergized Acid Spitters still fire instantly without a wind-up.",
    stats: `${(SIM_CONFIG.heavyWeaponTelegraphTicks / 60).toFixed(
      2
    )}s readable wind-up • Severing a charging limb cancels the shot`,
  },
  {
    id: "billiard-mine",
    title: "Billiard Spore Mines & Reef Cover",
    badge: "ARENA PHYSICS",
    badgeColor: "text-orange-300 bg-orange-500/15 border-orange-400/30",
    icon: Bomb,
    imageFile: "billiard-mine.png",
    summary:
      "Drifting Spore Mines aren't just passive hazards: controlled hits bat them across the arena like live depth-charges with an armed fuse, while full-speed crashes detonate on contact.",
    lookFor:
      "A BATTED! callout, fiery velocity comet tail, bright yellow fuse countdown arc, and pulsing dashed red blast-radius preview ring around live mines.",
    howToUse:
      "Use a Bumper Sac or controlled spike tap to bank mines into kiters or behind Reef Rock cover. Reef Rocks also block Harpoons and Mortars and let you ricochet around corners.",
    stats: `Controlled hit (${SIM_CONFIG.sporeMineBatMinSpeed}–${
      SIM_CONFIG.sporeMineInstantTriggerSpeed
    } px/s) bats & arms (${(SIM_CONFIG.sporeMineArmFuseTicks / 60).toFixed(1)}s fuse)`,
  },
  {
    id: "maps-sudden-death",
    title: "Arena Maps, Apex Bloom & Sudden Death",
    badge: "STAGE & CLIMAX",
    badgeColor: "text-rose-300 bg-rose-500/15 border-rose-400/30",
    icon: Flame,
    imageFile: "maps-sudden-death.png",
    summary:
      "Matches rotate across 4 hand-crafted arenas (Open Abyss, Volcanic Caldera with a burning Lava Rim, Thermal Trench with directional current lanes, and Reef Cluster).",
    lookFor: `Golden APEX BLOOM! spawning at center at ${Math.round(
      SIM_CONFIG.apexBloomSpawnTick / 60
    )}s for a massive surge, and the glowing amber/crimson Sudden Death ring shrinking inward at ${Math.round(
      SIM_CONFIG.suddenDeathStartTick / 60
    )}s to force a decisive KO.`,
    howToUse: `Contest the ${Math.round(
      SIM_CONFIG.apexBloomSpawnTick / 60
    )}s Apex Bloom to break stalemates. On Volcanic Caldera or during Sudden Death, use knockback (Bumpers, Spikes, Mines) to shove rivals into the burning perimeter.`,
    stats: `Apex Bloom at ${Math.round(
      SIM_CONFIG.apexBloomSpawnTick / 60
    )}s • Sudden Death closes at ${Math.round(SIM_CONFIG.suddenDeathStartTick / 60)}s`,
  },
];

export const CombatGuideModal: React.FC<CombatGuideModalProps> = ({ onClose }) => {
  const [activeIdx, setActiveIdx] = useState(0);
  const entry = GUIDE_ENTRIES[activeIdx];
  const Icon = entry.icon;
  const imgSrc = `${import.meta.env.BASE_URL}tutorial/${entry.imageFile}`;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "ArrowRight") {
        setActiveIdx((i) => (i + 1) % GUIDE_ENTRIES.length);
      } else if (e.key === "ArrowLeft") {
        setActiveIdx((i) => (i - 1 + GUIDE_ENTRIES.length) % GUIDE_ENTRIES.length);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 md:p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Combat Guide"
    >
      <div
        className="w-full max-w-4xl max-h-[92vh] rounded-2xl bg-[#071420] border border-cyan-500/30 shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-800/90 flex items-center justify-between gap-3 bg-[#091a2a]">
          <div className="flex items-center gap-2.5">
            <BookOpen className="w-5 h-5 text-cyan-300" />
            <h2 className="font-display font-bold text-lg text-slate-100 tracking-tight">
              Abyssal Combat Guide
            </h2>
            <span className="hidden sm:inline-block text-xs text-slate-400">
              Visual reference for tactical mechanics
            </span>
          </div>
          <button
            onClick={onClose}
            aria-label="Close Combat Guide"
            className="h-8 w-8 rounded-lg bg-slate-800/70 hover:bg-slate-700 text-slate-300 flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mechanic Tabs */}
        <div className="px-4 py-2.5 border-b border-slate-800/70 flex items-center gap-1.5 overflow-x-auto bg-[#06111c]">
          {GUIDE_ENTRIES.map((item, idx) => {
            const TabIcon = item.icon;
            const active = idx === activeIdx;
            return (
              <button
                key={item.id}
                onClick={() => setActiveIdx(idx)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer border ${
                  active
                    ? "bg-cyan-500/20 border-cyan-400/50 text-cyan-200"
                    : "bg-slate-900/60 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700"
                }`}
              >
                <TabIcon className="w-3.5 h-3.5" />
                <span>
                  {idx + 1}. {item.title.split(" ")[0]}
                  {item.id === "armor-crack"
                    ? " Crack"
                    : item.id === "melee-whip"
                      ? " Melee"
                      : item.id === "billiard-mine"
                        ? " Mines"
                        : item.id === "maps-sudden-death"
                          ? " & SD"
                          : ""}
                </span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-4">
          {/* Screenshot Frame */}
          <div className="relative rounded-xl overflow-hidden border border-slate-700/80 bg-[#050c14] aspect-video w-full">
            <img
              src={imgSrc}
              alt={entry.title}
              className="w-full h-full object-cover"
            />
            <div className="absolute top-3 left-3 flex items-center gap-2">
              <span
                className={`px-2.5 py-1 rounded-md text-[11px] font-bold tracking-wider uppercase border backdrop-blur-md ${entry.badgeColor}`}
              >
                {entry.badge}
              </span>
            </div>
            <div className="absolute bottom-3 right-3 px-2.5 py-1 rounded-md bg-black/70 border border-slate-700/70 text-[11px] font-mono text-slate-200 backdrop-blur-sm">
              {entry.stats}
            </div>
          </div>

          {/* Title & Description */}
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2.5">
              <Icon className="w-5 h-5 text-cyan-300 shrink-0" />
              <h3 className="font-display font-bold text-xl text-slate-100">
                {entry.title}
              </h3>
            </div>
            <p className="text-sm text-slate-300 leading-relaxed">{entry.summary}</p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
              <div className="rounded-xl bg-[#0b1c2c]/90 border border-slate-700/60 p-3.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-cyan-300 mb-1">
                  What To Look For
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">{entry.lookFor}</p>
              </div>
              <div className="rounded-xl bg-[#0b1c2c]/90 border border-slate-700/60 p-3.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-300 mb-1">
                  How To Use &amp; Counter
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">{entry.howToUse}</p>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Controls */}
        <div className="px-5 py-3 border-t border-slate-800/90 bg-[#091a2a] flex items-center justify-between">
          <div className="text-xs text-slate-400">
            Page {activeIdx + 1} of {GUIDE_ENTRIES.length} • Use ← / → keys or tabs
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() =>
                setActiveIdx((i) => (i - 1 + GUIDE_ENTRIES.length) % GUIDE_ENTRIES.length)
              }
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 flex items-center gap-1 transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Prev
            </button>
            <button
              onClick={() => setActiveIdx((i) => (i + 1) % GUIDE_ENTRIES.length)}
              className="px-3 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-xs font-semibold text-cyan-200 flex items-center gap-1 transition-colors cursor-pointer"
            >
              Next
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
