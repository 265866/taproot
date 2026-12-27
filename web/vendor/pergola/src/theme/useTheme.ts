import { useContext, useSyncExternalStore } from "react";
import { PergolaContext } from "../provider/context";
import type { ThemeChoice } from "./script";
import type { ThemeMode } from "./store";

export interface UseTheme {
  /** What the reader picked. */
  choice: ThemeChoice;
  /** What is on screen. Use it to pick a syntax theme or draw on a canvas. */
  mode: ThemeMode;
  setChoice: (choice: ThemeChoice) => void;
}

/**
 * The theme, and a way to change it. The choice survives a reload, follows other tabs, and still
 * works when storage is blocked. On a server it is the provider's default.
 */
export function useTheme(): UseTheme {
  const { theme } = useContext(PergolaContext);
  const { choice, mode } = useSyncExternalStore(theme.subscribe, theme.get, theme.getServer);
  return { choice, mode, setChoice: theme.set };
}
