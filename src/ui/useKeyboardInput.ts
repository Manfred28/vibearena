import { useEffect, useRef, useState } from "react";
import type { ControlInput } from "../sim/types.ts";

export interface ActiveKeysState {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  boost: boolean;
  fire: boolean;
}

/**
 * Keyboard-first tactile control tracker:
 *   W / ArrowUp: Forward swim + Jets
 *   S / ArrowDown: Reverse / Brake
 *   A / D / ArrowLeft / ArrowRight: Core steering torque
 *   Space: Boost / Bumper Blast
 *   J / E / Shift / Z / X: Fire Active Organs (Harpoon, Spitter, Blister)
 */
export function useKeyboardInput(enabled: boolean, onUserGesture?: () => void) {
  const inputRef = useRef<ControlInput>({
    throttle: 0,
    turn: 0,
    boost: false,
    firePrimary: false,
  });

  const pressedRef = useRef<Set<string>>(new Set());
  const [activeKeys, setActiveKeys] = useState<ActiveKeysState>({
    up: false,
    down: false,
    left: false,
    right: false,
    boost: false,
    fire: false,
  });

  useEffect(() => {
    if (!enabled) {
      pressedRef.current.clear();
      inputRef.current = { throttle: 0, turn: 0, boost: false, firePrimary: false };
      setActiveKeys({ up: false, down: false, left: false, right: false, boost: false, fire: false });
      return;
    }

    const syncFromPressed = () => {
      const p = pressedRef.current;
      const up = p.has("KeyW") || p.has("ArrowUp");
      const down = p.has("KeyS") || p.has("ArrowDown");
      const left = p.has("KeyA") || p.has("ArrowLeft");
      const right = p.has("KeyD") || p.has("ArrowRight");
      const boost = p.has("Space");
      const fire =
        p.has("KeyJ") ||
        p.has("KeyE") ||
        p.has("ShiftLeft") ||
        p.has("ShiftRight") ||
        p.has("KeyZ") ||
        p.has("KeyX");

      inputRef.current = {
        throttle: (up ? 1 : 0) - (down ? 1 : 0),
        turn: (right ? 1 : 0) - (left ? 1 : 0),
        boost,
        firePrimary: fire,
      };
      setActiveKeys({ up, down, left, right, boost, fire });
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      // Do not hijack typing inside an input element (e.g. creature name input)
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;

      const gameCodes = new Set([
        "KeyW",
        "KeyA",
        "KeyS",
        "KeyD",
        "ArrowUp",
        "ArrowDown",
        "ArrowLeft",
        "ArrowRight",
        "Space",
        "KeyJ",
        "KeyE",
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
  }, [enabled, onUserGesture]);

  return { inputRef, activeKeys };
}
