import { createContext, type ReactNode, type RefObject, useContext } from "react";
import type { BadgeSum } from "./nav";

export interface AppShellState {
  /** The sidebar is only icons. Always false inside the phone drawer. */
  collapsed: boolean;
  setCollapsed: (collapsed: boolean) => void;
  /** The phone drawer that holds the sidebar. */
  menuOpen: boolean;
  setMenuOpen: (open: boolean) => void;
}

export interface AppShellInternals extends AppShellState {
  appName: string;
  /** The phone strip has a button that opens the drawer. */
  hasMenuButton: boolean;
  /** What the badges of the links add up to. */
  attention: BadgeSum;
  phoneStatus: ReactNode;
  setBarHidden: (hidden: boolean) => void;
  /** What last opened the drawer, and got focus back when it closed. */
  menuOpener: RefObject<Element | null>;
}

export const AppShellContext = createContext<AppShellInternals | null>(null);

/** The frame's state, for a button of the app's own that opens the drawer or folds the sidebar. */
export function useAppShell(): AppShellState {
  const shell = useContext(AppShellContext);
  if (shell === null) throw new Error("pergola: useAppShell() needs an AppShell around it");
  const { collapsed, setCollapsed, menuOpen, setMenuOpen } = shell;
  return { collapsed, setCollapsed, menuOpen, setMenuOpen };
}
