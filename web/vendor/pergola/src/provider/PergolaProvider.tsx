import { type ReactElement, type ReactNode, useContext, useEffect, useMemo, useState } from "react";
import type { FormatSettings } from "../hooks/format";
import { createThemeStore, type ThemeOptions } from "../theme/store";
import { createClock } from "./clock";
import { PergolaContext, type PergolaContextValue } from "./context";
import { type LabelOverrides, mergeLabels } from "./labels";
import { type LinkComponent, PlainLink } from "./plainLink";
import type { FormatText } from "./text";

export interface PergolaProviderProps extends FormatSettings {
  /** The app's router link. Without one, links are plain anchors. */
  link?: LinkComponent | undefined;
  /** Changes every string the library shows, at render, such as hiding email addresses. */
  formatText?: FormatText | undefined;
  /** Replaces some of the library's own words. The rest stay English. */
  labels?: LabelOverrides | undefined;
  /** Where the time comes from. Pass the server's clock when the browser's may be wrong. */
  now?: (() => number) | undefined;
  /** The time a server rendered the page at, so the first render in the browser matches it. */
  serverNow?: number | undefined;
  /** Where the theme choice is kept, and what it starts as. */
  theme?: ThemeOptions | undefined;
  children?: ReactNode | undefined;
}

const browserNow = () => Date.now();
const NO_THEME_OPTIONS: ThemeOptions = {};

/** Keeps `data-theme` on `<html>` in step while no part is reading the theme. */
function ThemeKeeper(): null {
  const { theme } = useContext(PergolaContext);
  useEffect(() => theme.subscribe(() => {}), [theme]);
  return null;
}
/** One element for good, so it is not drawn again with the app. */
const THEME_KEEPER = <ThemeKeeper />;

/** Put one around the whole app. Every prop is optional. */
export function PergolaProvider(props: PergolaProviderProps): ReactElement {
  const { link = PlainLink, formatText, labels, now = browserNow, serverNow, children } = props;
  const { locale, timeZone, hour12, byteUnit, dateText } = props;
  const { theme: themeOptions = NO_THEME_OPTIONS } = props;
  const [clock] = useState(() => createClock(now, serverNow));
  const [theme] = useState(() => createThemeStore(themeOptions));

  useEffect(() => clock.setSource(now), [clock, now]);
  useEffect(() => theme.configure(themeOptions), [theme, themeOptions]);

  const value = useMemo<PergolaContextValue>(
    () => ({
      link,
      formatText,
      labels: mergeLabels(labels),
      clock,
      format: { locale, timeZone, hour12, byteUnit, dateText },
      theme,
    }),
    [link, formatText, labels, clock, locale, timeZone, hour12, byteUnit, dateText, theme],
  );

  return (
    <PergolaContext value={value}>
      {THEME_KEEPER}
      {children}
    </PergolaContext>
  );
}
