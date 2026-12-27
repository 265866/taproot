import { type ReactElement, useEffect, useState } from "react";
import type { MenuProps } from "./Menu";
import { type DrawMenu, MenuButton, type MenuPopupProps } from "./MenuButton";

let loaded: DrawMenu | null = null;

/** A bundler that writes one file has it there. Any other makes a file of it. */
async function load(): Promise<DrawMenu> {
  loaded ??= (await import("./MenuPopup")).drawMenu;
  return loaded;
}

/** Draws nothing until what it waits for has come. The menu is open by then, unless it was closed again. */
function LaterPopup(props: MenuPopupProps): ReactElement | null {
  const [draw, setDraw] = useState(() => loaded);
  const [{ setOpen }] = useState(props);
  useEffect(() => {
    if (draw) return;
    let isOver = false;
    void load().then(
      (come) => {
        if (!isOver) setDraw(() => come);
      },
      (error: unknown) => {
        // Another press tries again.
        if (!isOver) setOpen(false);
        throw error;
      },
    );
    return () => {
      isOver = true;
    };
  }, [draw, setOpen]);
  return draw?.(props) ?? null;
}

const drawLater: DrawMenu = (props) => <LaterPopup {...props} />;

/**
 * A `Menu` for a part that often has none. Its button is there from the start, and what it opens is fetched as
 * soon as there is a button.
 */
export function LaterMenu(props: MenuProps): ReactElement {
  useEffect(() => {
    load().catch(() => {});
  }, []);
  return <MenuButton {...props} draw={drawLater} />;
}
