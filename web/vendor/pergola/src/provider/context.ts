import { createContext, useContext } from "react";
import type { FormatSettings } from "../hooks/format";
import { createThemeStore, type ThemeStore } from "../theme/store";
import { type Clock, createClock } from "./clock";
import { DEFAULT_LABELS, type PergolaLabels } from "./labels";
import { type LinkComponent, PlainLink } from "./plainLink";
import type { FormatText } from "./text";

export interface PergolaContextValue {
  link: LinkComponent;
  formatText: FormatText | undefined;
  labels: PergolaLabels;
  clock: Clock;
  format: FormatSettings;
  theme: ThemeStore;
}

/** Parts work without a provider, with these. */
export const PergolaContext = createContext<PergolaContextValue>({
  link: PlainLink,
  formatText: undefined,
  labels: DEFAULT_LABELS,
  clock: createClock(() => Date.now()),
  format: {},
  theme: createThemeStore(),
});

/** The words the library uses on its own. */
export function useLabels(): PergolaLabels {
  return useContext(PergolaContext).labels;
}
