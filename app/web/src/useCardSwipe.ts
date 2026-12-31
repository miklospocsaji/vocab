import { useRef, useState, type PointerEvent } from "react";

// Dragging a card with a finger or a mouse, and what counts as a swipe. It knows nothing of what a swipe means.

/** How far a drag must have gone, in px, to be a swipe; the limits themselves count. */
export const SWIPE_SIDEWAYS = 120;
const SWIPE_DOWN = 60;

type Point = { x: number; y: number };
type Direction = "left" | "right" | "down";

/**
 * The pointer that holds the card, where it went down, how far the content was scrolled then, and whether
 * the drag can be a swipe: not one that began while swiping was not `enabled`.
 */
type Held = { pointerId: number; from: Point; scrolledFrom: number; canSwipe: boolean };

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
 * `handlers` go on the card, and `scroller` on what scrolls in it when its content is too long. Neither
 * may leave a touch to the browser (`touch-action: none`): a browser that scrolls with a finger takes it
 * away from the card, and not every browser can be told to do so in one direction only. So a drag up or
 * down scrolls the content here, also while not `enabled`.
 *
 * `dragging` says whether the card is held, and `offset` how far it is to be moved: right and down are
 * positive. `onSwipe` is called when the card is let go, by the place where that happens. While not
 * `enabled`, the card stays in its place and nothing is a swipe. Without `sideways`, only down is one, and
 * the card does not move to a side. A drag down in content that was scrolled only scrolls it back.
 */
export function useCardSwipe({
  enabled,
  sideways,
  onSwipe,
}: {
  enabled: boolean;
  sideways: boolean;
  onSwipe: (direction: Direction) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const held = useRef<Held | null>(null);
  // Null while no drag that can be a swipe holds the card.
  const [offset, setOffset] = useState<Point | null>(null);

  const drop = (event: PointerEvent) => {
    if (held.current?.pointerId !== event.pointerId) return;
    held.current = null;
    setOffset(null);
  };

  return {
    scroller,
    dragging: enabled && offset !== null,
    offset: enabled && offset !== null ? { x: sideways ? offset.x : 0, y: offset.y } : IN_PLACE,
    handlers: {
      onPointerDown: (event: PointerEvent) => {
        // Not a second finger, and only the mouse's main button.
        if (!event.isPrimary || event.button !== 0) return;
        const content = scroller.current;
        // The mouse on the scroll bar, which is beside the content, already scrolls.
        if (content !== null && event.target === content && event.nativeEvent.offsetX >= content.clientWidth) return;
        held.current = {
          pointerId: event.pointerId,
          from: { x: event.clientX, y: event.clientY },
          scrolledFrom: content?.scrollTop ?? 0,
          canSwipe: enabled,
        };
        if (enabled) setOffset(IN_PLACE);
        // So a mouse that leaves the card still drags it.
        event.currentTarget.setPointerCapture(event.pointerId);
      },
      onPointerMove: (event: PointerEvent) => {
        if (held.current?.pointerId !== event.pointerId) return;
        const { from, scrolledFrom, canSwipe } = held.current;
        const x = event.clientX - from.x;
        const y = event.clientY - from.y;
        // The content follows the pointer, as far as there is any.
        if (scroller.current !== null) scroller.current.scrollTop = scrolledFrom - y;
        if (canSwipe) setOffset({ x, y: scrolledFrom > 0 ? 0 : y });
      },
      onPointerUp: (event: PointerEvent) => {
        if (held.current?.pointerId !== event.pointerId) return;
        const { from, scrolledFrom, canSwipe } = held.current;
        drop(event);
        if (!enabled || !canSwipe) return;
        const direction = directionOf({ x: event.clientX - from.x, y: event.clientY - from.y });
        if (direction === undefined || (direction === "down" ? scrolledFrom > 0 : !sideways)) return;
        onSwipe(direction);
      },
      // The device took the pointer away, so nothing was let go.
      onPointerCancel: drop,
      onLostPointerCapture: drop,
    },
  };
}
