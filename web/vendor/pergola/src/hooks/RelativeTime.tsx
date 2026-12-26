import { memo, type ReactElement, useContext } from "react";
import { cx } from "../lib/cx";
import type { Moment } from "../lib/types";
import { PergolaContext } from "../provider/context";
import { useText } from "../provider/text";
import { useClock } from "../provider/useClock";
import { ageChange, dateChange } from "./age";
import { type DateStyle, formatAge, formatDate, NO_VALUE, toTime } from "./format";

const WEEK = 7 * 24 * 60 * 60 * 1000;

export interface RelativeTimeProps {
  /** Past or future. Null shows `fallback`. */
  at: Moment | null | undefined;
  /** "long" is "5 min ago". "bare" is "5 min". Defaults to "long". */
  style?: "long" | "bare" | undefined;
  /**
   * Shown for null, alone and without `prefix`. Defaults to the "never" label. An unreadable moment
   * is a dash instead.
   */
  fallback?: string | undefined;
  /** Written before the time, such as "Checked". */
  prefix?: string | undefined;
  /**
   * Beyond this many milliseconds, past or future, it shows the date instead. Defaults to 7 days.
   */
  dateAfter?: number | false | undefined;
  /** Writes the exact time beside the age, for a deadline or a log: "3 h ago, Jun 4, 3:42 PM". */
  exact?: DateStyle | undefined;
  /** Says what the time means, in front of the full time in the tooltip: "Last seen". */
  titlePrefix?: string | undefined;
  /** Measures against this instead of the shared clock, such as when the message was sent. */
  now?: number | undefined;
  className?: string | undefined;
}

/** A `<time>` that keeps up with the shared clock and holds the full date in its tooltip. */
export const RelativeTime = memo(function RelativeTime({
  at,
  style = "long",
  fallback,
  prefix,
  dateAfter = WEEK,
  exact,
  titlePrefix,
  now: fixedNow,
  className,
}: RelativeTimeProps): ReactElement {
  const { labels, format: settings } = useContext(PergolaContext);
  const text = useText();
  const classes = cx("pg-time", className);
  const time = toTime(at);

  const farOff = dateAfter === false ? Number.POSITIVE_INFINITY : dateAfter;
  const write = (now: number) => {
    if (time === null) return "";
    const dated = Math.abs(now - time) > farOff;
    const written = (form: DateStyle) => formatDate(time, form, { now, settings });
    const parts = [dated ? written("day") : formatAge(time, now, style)];
    if (exact) {
      // Beside a date, only the clock is news. A form that has the date replaces it.
      if (dated && exact !== "time" && exact !== "seconds") parts.pop();
      parts.push(written(exact));
    }
    return parts.join(", ");
  };
  const next = (now: number) => {
    if (time === null) return Number.POSITIVE_INFINITY;
    const latest = dateChange(now);
    if (now - time > farOff) return latest;
    if (time - now > farOff) return Math.min(latest, time - farOff);
    return Math.min(latest, ageChange(time, now), time + farOff + 1);
  };
  const shown = useClock(write, next, `${time} ${farOff}`, fixedNow);

  if (time === null) {
    const missing = at === null || at === undefined;
    return <span className={classes}>{missing ? text(fallback ?? labels.never) : NO_VALUE}</span>;
  }

  const full = formatDate(time, "full", { settings });
  return (
    <time
      className={classes}
      dateTime={new Date(time).toISOString()}
      title={titlePrefix ? `${text(titlePrefix)} ${full}` : full}
    >
      {prefix ? `${text(prefix)} ` : null}
      {shown}
    </time>
  );
});
