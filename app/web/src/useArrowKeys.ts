import { useEffect } from "react";

// The arrow keys of a page, wherever its focus is. It knows nothing of what a key means.

type ArrowActions = { left?: (() => void) | undefined; right?: (() => void) | undefined; up?: (() => void) | undefined };

const ARROWS = new Map<string, keyof ArrowActions>([
  ["ArrowLeft", "left"],
  ["ArrowRight", "right"],
  ["ArrowUp", "up"],
]);

/**
 * Calls a key's action once each time the key is pressed, however long it is held. A key without an
 * action, or pressed with Alt, Ctrl, Shift or Command, is left to the browser: Alt and ← is its Back,
 * and ↑ and ↓ scroll. ↓ never has an action.
 */
export function useArrowKeys(actions: ArrowActions): void {
  // After every render, since the actions are those of what the page shows now.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.altKey || event.ctrlKey || event.shiftKey || event.metaKey) return;
      const arrow = ARROWS.get(event.key);
      const action = arrow === undefined ? undefined : actions[arrow];
      if (action === undefined) return;
      event.preventDefault();
      action();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  });
}
