import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

export type MoreSides = "start" | "end" | "both" | undefined;

/** How near the edge the current choice may be before it is moved to the middle. */
const EDGE = 28;

/** What a wheel that counts in lines means by one. */
const LINE = 16;

/** Scrolls the line and never the window. */
export function reveal(list: HTMLElement, tab: Element): void {
  const frame = list.getBoundingClientRect();
  const box = tab.getBoundingClientRect();
  if (box.left >= frame.left + EDGE && box.right <= frame.right - EDGE) return;
  list.scrollLeft += box.left + box.width / 2 - (frame.left + frame.width / 2);
}

/**
 * For a line of choices that scrolls sideways: says on which sides there is more, lets a mouse wheel
 * move it, and keeps the current choice in view.
 */
export function useSideScroll(
  line: RefObject<HTMLElement | null>,
  options: {
    on: boolean;
    /** Changes when the choices do. */
    order: string;
    current: string | null | undefined;
    /** Finds the current choice inside the line. */
    selector: string;
  },
): MoreSides {
  const { on, order, current, selector } = options;
  const [more, setMore] = useState<MoreSides>();
  const latest = useRef(() => {});

  // biome-ignore lint/correctness/useExhaustiveDependencies: new choices have to be measured too.
  useLayoutEffect(() => {
    const box = line.current;
    if (!box || !on) {
      setMore(undefined);
      return;
    }
    const look = () => {
      const start = box.scrollLeft > 1;
      const end = box.scrollLeft + box.clientWidth < box.scrollWidth - 1;
      setMore(start && end ? "both" : start ? "start" : end ? "end" : undefined);
    };
    // A mouse has no other way along the line. At its end, the wheel moves the page again.
    const turn = (event: WheelEvent) => {
      const { deltaMode, deltaX, deltaY } = event;
      if (event.defaultPrevented || event.ctrlKey || event.shiftKey) return;
      if (Math.abs(deltaY) <= Math.abs(deltaX)) return;
      const before = box.scrollLeft;
      box.scrollLeft += deltaY * ([1, LINE, box.clientWidth][deltaMode] ?? 1);
      if (box.scrollLeft !== before) event.preventDefault();
    };
    latest.current = look;
    look();
    box.addEventListener("scroll", look, { passive: true });
    box.addEventListener("wheel", turn, { passive: false });
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(look) : null;
    observer?.observe(box);
    // Its own width stays the same when a count inside it grows.
    for (const child of box.children) observer?.observe(child);
    return () => {
      box.removeEventListener("scroll", look);
      box.removeEventListener("wheel", turn);
      observer?.disconnect();
    };
  }, [line, on, order]);

  /** The choice that the reader has scrolled away from. */
  const left = useRef<string | null | undefined>(undefined);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new current choice is brought into view.
  useLayoutEffect(() => {
    const box = line.current;
    if (!box || !on) return;
    if (left.current !== current) left.current = undefined;
    // Where it was put last, and how wide everything was then.
    let [at, wide, room] = [0, 0, box.clientWidth];
    const show = () => {
      const choice = box.querySelector(selector);
      if (choice) reveal(box, choice);
      [at, wide] = [box.scrollLeft, box.scrollWidth];
    };
    // A browser also scrolls by itself, when there is no longer so much to scroll.
    const moved = () => {
      if (Math.abs(box.scrollLeft - at) > 1 && box.scrollWidth === wide) left.current = current;
    };
    if (left.current === undefined) {
      show();
      latest.current();
    }
    box.addEventListener("scroll", moved, { passive: true });
    // A count that comes later makes the choices before it wider. That moves it, until the reader has scrolled.
    const observer =
      typeof ResizeObserver === "function"
        ? new ResizeObserver(() => {
            if (box.clientWidth !== room || left.current === undefined) show();
            room = box.clientWidth;
            // At once: the scroll event comes a frame late, and so would the fade that says where there is more.
            flushSync(latest.current);
          })
        : null;
    observer?.observe(box);
    for (const child of box.children) observer?.observe(child);
    return () => {
      box.removeEventListener("scroll", moved);
      observer?.disconnect();
    };
  }, [line, on, order, current, selector]);

  return more;
}
