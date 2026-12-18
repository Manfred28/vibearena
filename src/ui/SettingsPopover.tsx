import React from "react";
import { Volume2, VolumeX, Crosshair, Compass, Keyboard, X, BookOpen } from "lucide-react";
import type { ControlScheme } from "../sim/types.ts";

interface SettingsPopoverProps {
  muted: boolean;
  volume: number;
  controlScheme: ControlScheme;
  onToggleMute: () => void;
  onChangeVolume: (vol: number) => void;
  onChangeControlScheme: (scheme: ControlScheme) => void;
  onOpenGuide?: () => void;
  onClose: () => void;
}

export const SettingsPopover: React.FC<SettingsPopoverProps> = ({
  muted,
  volume,
  controlScheme,
  onToggleMute,
  onChangeVolume,
  onChangeControlScheme,
  onOpenGuide,
  onClose,
}) => {
  return (
    <div
      className="fixed inset-0 z-50 bg-[#02070d]/55 backdrop-blur-[2px] flex items-center justify-center p-4 animate-overlay-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-[#091622] border border-slate-700/80 p-5 shadow-2xl flex flex-col gap-5 animate-game-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="font-display font-bold text-lg text-slate-50">
            Audio &amp; Controls
          </h2>
          <button
            onClick={onClose}
            aria-label="Close Settings"
            className="w-8 h-8 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-slate-100 flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Master Audio */}
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between text-xs text-slate-300">
            <span className="font-medium">Sound Effects</span>
            <span className="font-mono tabular-nums text-slate-400">
              {muted ? "Muted" : `${Math.round(volume * 100)}%`}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={onToggleMute}
              aria-label={muted ? "Unmute Audio" : "Mute Audio"}
              className="w-9 h-9 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700/80 flex items-center justify-center text-slate-200 transition-colors cursor-pointer shrink-0"
            >
              {muted ? (
                <VolumeX className="w-4 h-4 text-rose-400" />
              ) : (
                <Volume2 className="w-4 h-4 text-cyan-300" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              onChange={(e) => onChangeVolume(Number(e.target.value))}
              aria-label="Master Volume"
              className="game-slider flex-1"
            />
          </div>
        </div>

        {/* Control Scheme */}
        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium text-slate-300">Movement &amp; Aiming</span>
          <div className="grid grid-cols-3 gap-2">
            <button
              onClick={() => onChangeControlScheme("MOUSE_AIM")}
              className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex flex-col gap-1 ${
                controlScheme === "MOUSE_AIM"
                  ? "bg-cyan-500/15 border-cyan-400/70 text-cyan-100"
                  : "bg-slate-900/70 border-slate-800 text-slate-400 hover:text-slate-200"
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <Crosshair className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                Mouse-Aim
              </div>
              <span className="text-[11px] text-slate-400 leading-snug">
                8-way WASD, cursor whips tails
              </span>
            </button>
            <button
              onClick={() => onChangeControlScheme("TANK")}
              className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex flex-col gap-1 ${
                controlScheme === "TANK"
                  ? "bg-cyan-500/15 border-cyan-400/70 text-cyan-100"
                  : "bg-slate-900/70 border-slate-800 text-slate-400 hover:text-slate-200"
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <Compass className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                Tank
              </div>
              <span className="text-[11px] text-slate-400 leading-snug">
                W swims forward along facing, A/D turn
              </span>
            </button>
            <button
              onClick={() => onChangeControlScheme("KEYBOARD")}
              className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex flex-col gap-1 ${
                controlScheme === "KEYBOARD"
                  ? "bg-cyan-500/15 border-cyan-400/70 text-cyan-100"
                  : "bg-slate-900/70 border-slate-800 text-slate-400 hover:text-slate-200"
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <Keyboard className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                Keyboard
              </div>
              <span className="text-[11px] text-slate-400 leading-snug">
                8-way WASD + auto-aim, Q/E turn
              </span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {onOpenGuide && (
            <button
              onClick={() => {
                onClose();
                onOpenGuide();
              }}
              className="flex-1 py-2.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/40 text-cyan-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5" />
              Combat Guide
            </button>
          )}
          <button
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
