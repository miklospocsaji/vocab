import { useRef, useState, type PointerEvent } from "react";

// Dragging a card with a finger or a mouse, and what counts as a swipe. It knows nothing of what a swipe means.

/** How far a drag must have gone, in px, to be a swipe; the limits themselves count. */
export const SWIPE_SIDEWAYS = 80;
const SWIPE_DOWN = 60;

type Point = { x: number; y: number };
type Direction = "left" | "right" | "down";

const IN_PLACE: Point = { x: 0, y: 0 };

/** The direction that a drag moved furthest in, if it went far enough that way. */
function directionOf({ x, y }: Point): Direction | undefined {
  if (Math.abs(x) >= Math.abs(y)) {
    if (Math.abs(x) < SWIPE_SIDEWAYS) return undefined;
    return x > 0 ? "right" : "left";
  }
  return y >= SWIPE_DOWN ? "down" : undefined;
}

/**
 * `handlers` go on the card. `dragging` says whether it is held, and `offset` how far the pointer has
 * moved since it went down on it: right and down are positive. `onSwipe` is called when the card is let
 * go, by the place where that happens. While not `enabled`, the card stays in its place and nothing is a swipe.
 */
export function useCardSwipe({ enabled, onSwipe }: { enabled: boolean; onSwipe: (direction: Direction) => void }) {
  const held = useRef<{ pointerId: number; from: Point } | null>(null);
  const [offset, setOffset] = useState<Point | null>(null);

  /** How far this pointer has dragged the card; undefined for a pointer that does not hold it. */
  const draggedBy = (event: PointerEvent): Point | undefined =>
    held.current?.pointerId === event.pointerId
      ? { x: event.clientX - held.current.from.x, y: event.clientY - held.current.from.y }
      : undefined;

  const drop = (event: PointerEvent) => {
    if (held.current?.pointerId !== event.pointerId) return;
    held.current = null;
    setOffset(null);
  };

  return {
    dragging: enabled && offset !== null,
    offset: (enabled ? offset : null) ?? IN_PLACE,
    handlers: {
      onPointerDown: (event: PointerEvent) => {
        // Not a second finger, and only the mouse's main button.
        if (!enabled || !event.isPrimary || event.button !== 0) return;
        held.current = { pointerId: event.pointerId, from: { x: event.clientX, y: event.clientY } };
        setOffset(IN_PLACE);
        // So a mouse that leaves the card still drags it.
        event.currentTarget.setPointerCapture(event.pointerId);
      },
      onPointerMove: (event: PointerEvent) => {
        const dragged = draggedBy(event);
        if (dragged !== undefined) setOffset(dragged);
      },
      onPointerUp: (event: PointerEvent) => {
        const dragged = draggedBy(event);
        if (dragged === undefined) return;
        drop(event);
        const direction = directionOf(dragged);
        if (enabled && direction !== undefined) onSwipe(direction);
      },
      // The device took the pointer away, so nothing was let go.
      onPointerCancel: drop,
      onLostPointerCapture: drop,
    },
  };
}
