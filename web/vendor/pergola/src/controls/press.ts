import { type KeyboardEvent, type RefObject, useRef } from "react";

/* What the button of a list or a menu does by itself. The popup that it opens may load later. */

export const isBlocked = (element: Element): boolean =>
  element.getAttribute("aria-disabled") === "true";

export type OpenedBy = "pointer" | "ArrowUp" | "key";

interface PressProps {
  onMouseDown: (event: React.MouseEvent<HTMLElement>) => void;
  onClick: (event: React.MouseEvent<HTMLElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
}

/** The item that the pointer last moved onto. */
interface Aim {
  item: Element;
  place: string;
  /** Not when it was blocked then, or had itself come under a pointer that rested. */
  isOffered: boolean;
}

/** The press that opened a list and is not over yet. */
interface Hold {
  at: number;
  x: number;
  y: number;
  aim: Aim | null;
}
export type Held = RefObject<Hold | null>;

/**
 * Opens a list as the mouse goes down, so that one press can open it, move and choose. A click
 * without a press is the keyboard, or a screen reader. The open list ends the press with `useRelease`.
 */
export function usePress(
  open: boolean,
  toggle: (open: boolean, by: OpenedBy) => void,
): { press: PressProps; held: Held } {
  const pressed = useRef(false);
  const held: Held = useRef(null);
  const press: PressProps = {
    onMouseDown(event) {
      if (event.button !== 0 || event.ctrlKey || isBlocked(event.currentTarget)) return;
      // The browser would move focus back to the button after the list has taken it.
      event.preventDefault();
      pressed.current = true;
      const { timeStamp: at, clientX: x, clientY: y } = event;
      if (!open) held.current = { at, x, y, aim: null };
      toggle(!open, "pointer");
    },
    onClick(event) {
      const again = pressed.current && event.detail !== 0;
      pressed.current = false;
      if (!again && !isBlocked(event.currentTarget)) toggle(!open, "key");
    },
    onKeyDown(event) {
      if (open || event.defaultPrevented || isBlocked(event.currentTarget)) return;
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      event.preventDefault();
      toggle(true, event.key === "ArrowUp" ? "ArrowUp" : "key");
    },
  };
  return { press, held };
}
