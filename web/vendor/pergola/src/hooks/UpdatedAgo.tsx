import { type ReactElement, useContext, useEffect } from "react";
import { cx } from "../lib/cx";
import { IconAlert } from "../lib/icons";
import type { Moment } from "../lib/types";
import { PergolaContext } from "../provider/context";
import { useText } from "../provider/text";
import { useClock } from "../provider/useClock";
import { ageChange } from "./age";
import { formatAge, formatDate, toTime } from "./format";

/** The widest an age gets in the first day. Digits are all one width. */
const WIDEST = 59 * 60_000;

export interface UpdatedAgoProps {
  /** When the data on screen was read. Null means nothing has loaded. */
  at: Moment | null | undefined;
  /** A read is running. While nothing has loaded, it says "Loading" in place of "Not loaded". */
  loading?: boolean | undefined;
  /** The last try failed. The text turns to the danger color and says how old the data is. */
  failed?: boolean | undefined;
  /** Why it failed, for the tooltip and for a screen reader. */
  error?: string | undefined;
  /** How often it refreshes, such as "every 15 s". Hidden on phones. */
  interval?: string | undefined;
  /** "8 s ago" instead of "updated 8 s ago". The page strip uses it on phones. */
  compact?: boolean | undefined;
  /**
   * Shows nothing until the data is this old, in milliseconds, or while nothing has loaded. A
   * failure shows at once.
   */
  hideUntil?: number | undefined;
  /** Replaces the words before the age, such as "synced". Defaults to the "updated" label. */
  verb?: string | undefined;
  className?: string | undefined;
}

/** How old the data on screen is. Keeps its width as it counts, and never sits in a live region. */
export function UpdatedAgo({
  at,
  loading = false,
  failed = false,
  error,
  interval,
  compact = false,
  hideUntil,
  verb,
  className,
}: UpdatedAgoProps): ReactElement {
  const { labels, format: settings, clock } = useContext(PergolaContext);
  const text = useText();
  const time = toTime(at);
  // A read can end after the clock's last tick. It is never in the future.
  const age = (now: number) => (time === null ? 0 : Math.max(0, now - time));
  const waits = hideUntil !== undefined && !failed ? hideUntil : 0;
  const shown = useClock(
    (now) => (age(now) < waits ? "" : formatAge(-age(now), 0)),
    (now) => {
      if (time === null) return Number.POSITIVE_INFINITY;
      return age(now) < waits ? time + waits : ageChange(time, Math.max(now, time));
    },
    `${time} ${waits}`,
  );
  // One call for both, or a bundler keeps every form a date can take.
  const full = (at: number) => formatDate(at, "full", { settings });
  const isEmpty = time === null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `full` stands for the settings.
  useEffect(() => {
    // The first date a page writes takes longer than all else it draws with its data. While the data is on its
    // way there is time for that. Safari has no idle time to ask for, and does it with the data.
    if (isEmpty) {
      window.requestIdleCallback?.(() => full(clock.get()));
    }
  }, [isEmpty, clock, settings]);
  const reason = failed && error ? text(error) : undefined;
  const word = text(verb ?? labels.updated);
  // The full form already says that it failed. The compact one only has an icon and a color.
  const spoken = [failed && (compact || time === null) ? labels.updateFailed : null, reason]
    .filter(Boolean)
    .join(": ");

  const shell = (content: ReactElement | string, title: string | undefined) => (
    <span
      className={cx("pg-updated", className)}
      data-state={failed ? "failed" : time === null ? "none" : "fresh"}
      title={title}
    >
      {failed && (compact || time === null) ? <IconAlert size={12} /> : null}
      {content}
      {spoken ? <span className="pg-sr-only"> ({spoken})</span> : null}
    </span>
  );

  if (time === null) {
    return hideUntil !== undefined && !failed ? (
      // biome-ignore lint/complexity/noUselessFragments: the part always returns an element.
      <></>
    ) : (
      shell(loading && !failed ? labels.loading : labels.notLoaded, reason)
    );
  }

  const write = (age: string) => {
    if (compact) return age;
    return failed ? `${labels.updateFailed}, ${word} ${age}` : `${word} ${age}`;
  };
  const every = interval && !compact ? ` · ${text(interval)}` : undefined;
  const title = [reason, `${word} ${full(time)}`].filter(Boolean).join(" · ");
  // biome-ignore lint/complexity/noUselessFragments: the part always returns an element.
  if (shown === "") return <></>;
  return shell(
    <time
      className="pg-updated-text"
      dateTime={new Date(time).toISOString()}
      data-widest={write(formatAge(0, WIDEST))}
      data-interval={every}
    >
      <span className="pg-updated-shown">
        {write(shown)}
        {every ? <span className="pg-updated-interval">{every}</span> : null}
      </span>
    </time>,
    title,
  );
}
