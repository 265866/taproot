import { type ReactElement, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Gone } from "../../controls/Gone";
import type { MenuProps } from "../../controls/Menu";
import { type DrawMenu, MenuButton, type MenuPopupProps } from "../../controls/MenuButton";
import { useAhead } from "./ahead";

let loaded: DrawMenu | null = null;

async function load(): Promise<DrawMenu> {
  loaded ??= (await import("../../controls/MenuPopup")).drawMenu;
  return loaded;
}

const EVENTS = ["keydown", "beforeinput", "pointerdown", "focusin", "blur"];

/**
 * Stands for a menu that was asked for and has not come. It would take the focus, so whatever the reader does next ends
 * the wait: any key, also in a field that kept the focus, a press elsewhere, and focus that goes on. Another press
 * after a failure tries again.
 */
function Waiting({
  opener,
  setOpen,
  onCome,
}: Pick<MenuPopupProps, "opener" | "setOpen"> & {
  onCome: (draw: DrawMenu) => void;
}): ReactElement | null {
  const [failed, setFailed] = useState(false);
  const latest = useRef({ setOpen, onCome });
  useEffect(() => {
    latest.current = { setOpen, onCome };
  });
  useEffect(() => {
    let isOver = false;
    load().then(
      (come) => {
        if (!isOver) latest.current.onCome(come);
      },
      (error: unknown) => {
        if (!isOver) setFailed(true);
        reportError(error);
      },
    );
    return () => {
      isOver = true;
    };
  }, []);
  // A layout effect, so that this has ended by the time the menu takes the focus.
  useLayoutEffect(() => {
    if (failed) return;
    const cancel = (event: Event) => {
      const { type, target } = event;
      if (type === "keydown") {
        const { key, repeat } = event as KeyboardEvent;
        // The key that asked for the menu is still down.
        if (repeat) return;
        if (key === "Escape") {
          // Only this, and not the dialog that the button is in.
          event.preventDefault();
          event.stopPropagation();
        }
      } else if (type === "blur") {
        // The window's own: focus is in a frame, or in another window.
        if (target !== window) return;
      } else if (opener.current?.contains(target as Node)) return;
      latest.current.setOpen(false);
    };
    for (const type of EVENTS) window.addEventListener(type, cancel, true);
    return () => {
      for (const type of EVENTS) window.removeEventListener(type, cancel, true);
    };
  }, [failed, opener]);
  return failed ? <Gone onClose={() => setOpen(false)} /> : null;
}

/**
 * A `Menu` for a part that often has none. Its button is there from the start, and what it opens is fetched as
 * soon as there is a button.
 */
export function LaterMenu(props: MenuProps): ReactElement {
  const [draw, setDraw] = useState(() => loaded);
  const come = (next: DrawMenu) => setDraw(() => next);
  useEffect(() => {
    load().then(
      (next) => setDraw(() => next),
      () => {},
    );
  }, []);
  return (
    <MenuButton
      {...props}
      isHere={draw !== null}
      draw={
        draw ??
        (({ opener, setOpen }) => <Waiting opener={opener} setOpen={setOpen} onCome={come} />)
      }
    />
  );
}

/** For a part that may have a menu later. The file could be gone by then, if the app was updated meanwhile. */
export const useMenuAhead = (): void => useAhead(load);
