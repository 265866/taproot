import { type ReactElement, useContext } from "react";
import { cx } from "../lib/cx";
import type { Moment, Tone } from "../lib/types";
import { PergolaContext } from "../provider/context";
import { useText } from "../provider/text";
import { useClock } from "../provider/useClock";
import { formatDate, formatDuration, NO_VALUE, toTime } from "./format";

export interface CountdownProps {
  to: Moment;
  /** What is being waited for. It is not drawn, and a screen reader reads it with the time. */
  label: string;
  /** "clock" is "2:05". "words" is "2h 58m". Defaults to "clock" under an hour. */
  style?: "clock" | "words" | undefined;
  /** Turns amber with this much left, in milliseconds. */
  warnAt?: number | undefined;
  /** Turns red with this much left, in milliseconds. */
  dangerAt?: number | undefined;
  /**
   * Shown once the time has passed, in red if `warnAt` or `dangerAt` is given. Defaults to the
   * "expired" label.
   */
  expired?: string | undefined;
  /**
   * The app's own verdict, for a deadline its server decides. It replaces the time and the colors,
   * and the clock then has no say.
   */
  status?: { tone: Tone; text: string } | undefined;
  /** Measures against this instead of the shared clock. */
  now?: number | undefined;
  className?: string | undefined;
}

/** "2:05", or "1:02:05" from an hour on. */
function writeClock(seconds: number): string {
  const two = (value: number) => String(value).padStart(2, "0");
  const minutes = Math.floor(seconds / 60);
  const rest = two(seconds % 60);
  if (minutes < 60) return `${minutes}:${rest}`;
  return `${Math.floor(minutes / 60)}:${two(minutes % 60)}:${rest}`;
}

/** Time left until a moment. It is a `timer`, so a screen reader does not read every second. */
export function Countdown({
  to,
  label,
  style,
  warnAt,
  dangerAt,
  expired,
  status,
  now: fixedNow,
  className,
}: CountdownProps): ReactElement {
  const { labels, format: settings } = useContext(PergolaContext);
  const text = useText();
  const end = toTime(to);

  // Rounded up, so it starts at the full time and "0:00" never shows before it is over.
  const secondsAt = (now: number) =>
    end === null ? 0 : Math.max(0, Math.ceil((end - now) / 1000));
  const isClock = (seconds: number) => (style === undefined ? seconds < 3600 : style === "clock");
  const toneAt = (now: number): Tone => {
    const left = (end ?? 0) - now;
    if (dangerAt !== undefined && left <= dangerAt) return "danger";
    return warnAt !== undefined && left <= warnAt ? "warning" : "neutral";
  };
  const shown = useClock(
    (now) => {
      const seconds = secondsAt(now);
      if (seconds === 0) return "";
      const words = isClock(seconds) ? writeClock(seconds) : formatDuration(seconds * 1000);
      return `${toneAt(now)} ${words}`;
    },
    (now) => {
      if (end === null || status || now >= end) return Number.POSITIVE_INFINITY;
      const seconds = secondsAt(now);
      if (isClock(seconds) || seconds < 3600) return end - (seconds - 1) * 1000;
      // Hours and minutes, until the next minute is over or a color is due.
      const minute = end - (Math.floor(seconds / 60) * 60 - 1) * 1000;
      const colors = [warnAt, dangerAt].map((left) => end - (left ?? 0));
      return Math.min(minute, ...colors.filter((at) => at > now));
    },
    `${end} ${style} ${warnAt} ${dangerAt} ${status === undefined}`,
    fixedNow,
  );
  const shell = (words: string | undefined, tone: Tone, over = false) => (
    <span
      role="timer"
      aria-label={text(label)}
      className={cx("pg-countdown", className)}
      data-tone={tone}
      data-over={over || undefined}
      title={end === null ? undefined : formatDate(end, "full", { settings })}
    >
      {words}
    </span>
  );
  if (status) return shell(text(status.text), status.tone);
  if (end === null) return shell(NO_VALUE, "neutral");

  if (shown === "") {
    const matters = warnAt !== undefined || dangerAt !== undefined;
    return shell(text(expired ?? labels.expired), matters ? "danger" : "neutral", true);
  }
  const space = shown.indexOf(" ");
  return shell(shown.slice(space + 1), shown.slice(0, space) as Tone);
}
