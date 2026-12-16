import { useEffect, useRef, useState } from "react";
import type { ControlInput, ControlScheme } from "../sim/types.ts";

export interface ActiveKeysState {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  rotLeft: boolean;
  rotRight: boolean;
  boost: boolean;
  fire: boolean;
}

const EMPTY_KEYS: ActiveKeysState = {
  up: false,
  down: false,
  left: false,
  right: false,
  rotLeft: false,
  rotRight: false,
  boost: false,
  fire: false,
};

function makeEmptyInput(scheme: ControlScheme): ControlInput {
  return {
    moveX: 0,
    moveY: 0,
    throttle: 0,
    turn: 0,
    boost: false,
    firePrimary: false,
    scheme,
  };
}

/**
 * Keyboard-first tactile control tracker supporting both:
 * - DIRECTIONAL (default):
 *     W/A/S/D or Arrows: 8-way screen-relative swim + directional Jets
 *     Q / E: Manual CCW / CW rotation override (great for Kiter rear-aim & spin starts)
 *     Space: Boost / Bumper Blast
 *     J / Shift / K / Z / X: Fire Active Organs (Harpoon, Spitter, Blister)
 * - TANK (classic):
 *     W / S or Up / Down: Forward / Reverse along facing
 *     A / D or Left / Right: Core steering torque
 *     Space: Boost / Bumper Blast
 *     J / E / Shift / K / Z / X: Fire Active Organs
 */
export function useKeyboardInput(
  enabled: boolean,
  scheme: ControlScheme = "DIRECTIONAL",
  onUserGesture?: () => void
) {
  const inputRef = useRef<ControlInput>(makeEmptyInput(scheme));
  const pressedRef = useRef<Set<string>>(new Set());
  const [activeKeys, setActiveKeys] = useState<ActiveKeysState>(EMPTY_KEYS);

  useEffect(() => {
    if (!enabled) {
      pressedRef.current.clear();
      inputRef.current = makeEmptyInput(scheme);
      setActiveKeys(EMPTY_KEYS);
      return;
    }

    const syncFromPressed = () => {
      const p = pressedRef.current;
      const up = p.has("KeyW") || p.has("ArrowUp");
      const down = p.has("KeyS") || p.has("ArrowDown");
      const left = p.has("KeyA") || p.has("ArrowLeft");
      const right = p.has("KeyD") || p.has("ArrowRight");
      const rotLeft = p.has("KeyQ");
      const rotRight = p.has("KeyE");
      const boost = p.has("Space");

      const fireBase =
        p.has("KeyJ") ||
        p.has("KeyK") ||
        p.has("ShiftLeft") ||
        p.has("ShiftRight") ||
        p.has("KeyZ") ||
        p.has("KeyX");

      if (scheme === "TANK") {
        const fire = fireBase || rotRight;
        inputRef.current = {
          moveX: 0,
          moveY: 0,
          throttle: (up ? 1 : 0) - (down ? 1 : 0),
          turn: (right ? 1 : 0) - (left ? 1 : 0),
          boost,
          firePrimary: fire,
          scheme: "TANK",
        };
        setActiveKeys({
          up,
          down,
          left,
          right,
          rotLeft: false,
          rotRight: false,
          boost,
          fire,
        });
      } else {
        let moveX = (right ? 1 : 0) - (left ? 1 : 0);
        let moveY = (down ? 1 : 0) - (up ? 1 : 0);
        const len = Math.hypot(moveX, moveY);
        if (len > 1) {
          moveX /= len;
          moveY /= len;
        }
        const fire = fireBase;
        inputRef.current = {
          moveX,
          moveY,
          throttle: 0,
          turn: (rotRight ? 1 : 0) - (rotLeft ? 1 : 0),
          boost,
          firePrimary: fire,
          scheme: "DIRECTIONAL",
        };
        setActiveKeys({
          up,
          down,
          left,
          right,
          rotLeft,
          rotRight,
          boost,
          fire,
        });
      }
    };

    // Immediately re-map currently held keys whenever control scheme toggles
    syncFromPressed();

    const handleKeyDown = (e: KeyboardEvent) => {
      // Do not hijack typing inside an input element (e.g. creature name input)
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;

      const gameCodes = new Set([
        "KeyW",
        "KeyA",
        "KeyS",
        "KeyD",
        "KeyQ",
        "KeyE",
        "ArrowUp",
        "ArrowDown",
        "ArrowLeft",
        "ArrowRight",
        "Space",
        "KeyJ",
        "KeyK",
        "ShiftLeft",
        "ShiftRight",
        "KeyZ",
        "KeyX",
      ]);

      if (gameCodes.has(e.code)) {
        e.preventDefault();
        onUserGesture?.();
        if (!pressedRef.current.has(e.code)) {
          pressedRef.current.add(e.code);
          syncFromPressed();
        }
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (pressedRef.current.has(e.code)) {
        pressedRef.current.delete(e.code);
        syncFromPressed();
      }
    };

    const handleBlur = () => {
      pressedRef.current.clear();
      syncFromPressed();
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", handleBlur);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", handleBlur);
    };
  }, [enabled, scheme, onUserGesture]);

  return { inputRef, activeKeys };
}
