import { type RefObject, useLayoutEffect, useState } from "react";

export type MoreSides = "start" | "end" | "both" | undefined;

/** How near the edge the current choice may be before it is moved to the middle. */
const EDGE = 28;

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
      if (event.ctrlKey || event.shiftKey || Math.abs(event.deltaY) <= Math.abs(event.deltaX))
        return;
      const before = box.scrollLeft;
      box.scrollLeft += event.deltaY;
      if (box.scrollLeft !== before) event.preventDefault();
    };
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

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new current choice is brought into view.
  useLayoutEffect(() => {
    const box = line.current;
    if (!box || !on) return;
    const show = () => {
      const choice = box.querySelector(selector);
      if (choice) reveal(box, choice);
    };
    show();
    if (typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(show);
    observer.observe(box);
    return () => observer.disconnect();
  }, [line, on, current, selector]);

  return more;
}
