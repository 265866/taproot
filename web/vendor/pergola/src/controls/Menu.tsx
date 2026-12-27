import type { ReactElement, ReactNode } from "react";
import type { ActionItem, ControlSize } from "../lib/types";
import { MenuButton } from "./MenuButton";
import { drawMenu } from "./MenuPopup";

export interface MenuSeparator {
  kind: "separator";
  id: string;
}

export interface MenuHeading {
  kind: "heading";
  id: string;
  label: string;
}

/** Plain text or app content inside a menu, such as an account's address. Not focusable. */
export interface MenuNote {
  kind: "note";
  id: string;
  content: ReactNode;
}

/** One choice out of several, with a tick on the current one. */
export interface MenuChoice {
  kind: "choice";
  id: string;
  label: string;
  options: readonly { value: string; label: string; disabledReason?: string | undefined }[];
  value: string | null;
  onChange: (value: string) => void;
}

export type MenuEntry = ActionItem | MenuSeparator | MenuHeading | MenuNote | MenuChoice;

export interface MenuProps {
  /** Actions with `danger` move to the end, after a separator. */
  items: readonly MenuEntry[];
  /** The accessible name, and the visible label when `trigger` is not given. */
  label: string;
  /** "icon" is three dots. "button" shows the label. An element is used as it is. */
  trigger?: "icon" | "button" | ReactElement | undefined;
  size?: ControlSize | undefined;
  /** Which edge of the trigger it lines up with. Defaults to "end". */
  align?: "start" | "end" | undefined;
  open?: boolean | undefined;
  onOpenChange?: ((open: boolean) => void) | undefined;
  defaultOpen?: boolean | undefined;
}

/** A menu of actions, links and choices. On a phone it opens from the bottom of the screen. */
export function Menu(props: MenuProps): ReactElement {
  return <MenuButton {...props} draw={drawMenu} />;
}
