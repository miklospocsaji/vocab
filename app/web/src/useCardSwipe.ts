import { useRef, useState, type PointerEvent } from "react";

// Dragging a card with a finger or a mouse, and what counts as a swipe. It knows nothing of what a swipe means.

/** How far a drag must have gone, in px, to be a swipe; the limits themselves count. */
export const SWIPE_SIDEWAYS = 120;
const SWIPE_UP = 60;

type Point = { x: number; y: number };
type Side = "left" | "right";
type Direction = Side | "up";

/** The pointer that holds the card, where it went down, and the content under it with how far it was scrolled then. */
type Held = { pointerId: number; from: Point; content: HTMLElement | null; scrolledFrom: number };

/**
 * How far a drag that can be a swipe has gone, and whether it began with the content at its top and at its
 * end. Content that fits in the card is at both.
 */
type Drag = Point & { fromTop: boolean; fromEnd: boolean };

/** Whether there is nothing left to scroll down to. The two heights are rounded, and `scrollTop` is not. */
function isAtEnd({ scrollHeight, clientHeight, scrollTop }: HTMLElement): boolean {
  return scrollHeight - clientHeight - scrollTop <= 1;
}

/** How far the card itself goes up or down: not at all in a drag that scrolls its content that way. */
function liftOf({ y, fromTop, fromEnd }: Drag): number {
  return (y < 0 ? fromEnd : fromTop) ? y : 0;
}

/** The side that a drag goes to, however far, unless it moved further up or down. */
function sideOf({ x, y }: Point): Side | undefined {
  if (x === 0 || Math.abs(x) < Math.abs(y)) return undefined;
  return x > 0 ? "right" : "left";
}

/** The direction that a drag moved furthest in, if it went far enough that way. Down is no swipe. */
function directionOf(moved: Point): Direction | undefined {
  const side = sideOf(moved);
  if (side !== undefined) return Math.abs(moved.x) >= SWIPE_SIDEWAYS ? side : undefined;
  return moved.y <= -SWIPE_UP ? "up" : undefined;
}

/**
 * `handlers` go on the card, and `scroller` on what scrolls in it when its content is too long. Neither
 * may leave a touch to the browser (`touch-action: none`): a browser that scrolls with a finger takes it
 * away from the card, and not every browser can be told to do so in one direction only. So a drag up or
 * down scrolls the content here, also when it can't be a swipe.
 *
 * `step` names what a swipe would answer now, and is undefined while nothing can be swiped. A drag counts
 * only while the step it began in lasts: once that changes, the card is back in its place, and the rest of
 * the drag is no swipe.
 *
 * `dragging` says whether the card is held, and `offset` how far it is to be moved: right and down are
 * positive. `side` is where it goes while it is further to a side than up or down. `onSwipe` is called when
 * the card is let go, by the place where that happens. A drag up that began before the content's end only
 * scrolls it, also when it gets there.
 */
export function useCardSwipe({
  step,
  onSwipe,
}: {
  step: string | undefined;
  onSwipe: (direction: Direction) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const held = useRef<Held | null>(null);
  // Null while no drag that can be a swipe holds the card.
  const [drag, setDrag] = useState<Drag | null>(null);
  const [lastStep, setLastStep] = useState(step);
  if (step !== lastStep) {
    setLastStep(step);
    setDrag(null);
  }

  const drop = (event: PointerEvent) => {
    if (held.current?.pointerId !== event.pointerId) return;
    held.current = null;
    setDrag(null);
  };

  return {
    scroller,
    dragging: drag !== null,
    offset: { x: drag?.x ?? 0, y: drag === null ? 0 : liftOf(drag) },
    side: drag === null ? undefined : sideOf(drag),
    handlers: {
      onPointerDown: (event: PointerEvent) => {
        // Not a second finger, and only the mouse's main button.
        if (!event.isPrimary || event.button !== 0) return;
        const content = scroller.current;
        // The mouse on the scroll bar, which is beside the content, already scrolls.
        if (content !== null && event.target === content && event.nativeEvent.offsetX >= content.clientWidth) return;
        const scrolledFrom = content?.scrollTop ?? 0;
        held.current = {
          pointerId: event.pointerId,
          from: { x: event.clientX, y: event.clientY },
          content,
          scrolledFrom,
        };
        if (step !== undefined) {
          setDrag({ x: 0, y: 0, fromTop: scrolledFrom <= 0, fromEnd: content === null || isAtEnd(content) });
        }
        // So a mouse that leaves the card still drags it.
        event.currentTarget.setPointerCapture(event.pointerId);
      },
      onPointerMove: (event: PointerEvent) => {
        if (held.current?.pointerId !== event.pointerId) return;
        const { from, content, scrolledFrom } = held.current;
        const x = event.clientX - from.x;
        const y = event.clientY - from.y;
        // The content that the drag began on follows the pointer, as far as there is any.
        if (content !== null) content.scrollTop = scrolledFrom - y;
        setDrag((now) => now && { ...now, x, y });
      },
      onPointerUp: (event: PointerEvent) => {
        if (held.current?.pointerId !== event.pointerId) return;
        const { from } = held.current;
        drop(event);
        if (drag === null) return;
        const direction = directionOf({ x: event.clientX - from.x, y: event.clientY - from.y });
        if (direction === undefined || (direction === "up" && !drag.fromEnd)) return;
        onSwipe(direction);
      },
      // The device took the pointer away, so nothing was let go.
      onPointerCancel: drop,
      onLostPointerCapture: drop,
    },
  };
}
