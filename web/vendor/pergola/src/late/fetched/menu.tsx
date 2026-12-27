import { type ReactElement, useEffect, useState } from "react";
import { Gone } from "../../controls/Gone";
import type { MenuProps } from "../../controls/Menu";
import { type DrawMenu, MenuButton, type MenuPopupProps } from "../../controls/MenuButton";
import { useAhead } from "./ahead";

let loaded: DrawMenu | null = null;

async function load(): Promise<DrawMenu> {
  loaded ??= (await import("../../controls/MenuPopup")).drawMenu;
  return loaded;
}

const drawGone: DrawMenu = ({ setOpen }) => <Gone onClose={() => setOpen(false)} />;

/**
 * Draws nothing until what it waits for has come. The menu is open by then, unless it was closed again. Another
 * press after a failure tries again.
 */
function LaterPopup(props: MenuPopupProps): ReactElement | null {
  const [draw, setDraw] = useState(() => loaded);
  useEffect(() => {
    if (draw) return;
    let isOver = false;
    void load().then(
      (come) => {
        if (!isOver) setDraw(() => come);
      },
      (error: unknown) => {
        if (!isOver) setDraw(() => drawGone);
        reportError(error);
      },
    );
    return () => {
      isOver = true;
    };
  }, [draw]);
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

/** For a part that may have a menu later. The file could be gone by then, if the app was updated meanwhile. */
export const useMenuAhead = (): void => useAhead(load);
