import { useContext, useMemo } from "react";
import { useHydrating } from "../lib/hydrating";
import type { Moment } from "../lib/types";
import { PergolaContext } from "../provider/context";
import {
  type DateStyle,
  formatAge,
  formatBytes,
  formatCompact,
  formatCount,
  formatDate,
  formatDuration,
  formatMoney,
  formatNumber,
  formatPercent,
} from "./format";

/** The helpers of format.ts with the provider's settings and clock already given. */
export interface Format {
  number: (value: number | bigint | null | undefined, digits?: number) => string;
  compact: (value: number | null | undefined) => string;
  count: (count: number, one: string, many?: string) => string;
  bytes: (bytes: number | null | undefined) => string;
  percent: (share: number | null | undefined, digits?: number) => string;
  money: (cents: number | null | undefined) => string;
  duration: (milliseconds: number | null | undefined, parts?: 1 | 2 | 3) => string;
  /** Reads the clock once. For text that keeps up with time, use `RelativeTime`. */
  age: (time: Moment | null | undefined) => string;
  date: (time: Moment | null | undefined, style: DateStyle) => string;
}

export function useFormat(): Format {
  const { clock, format: settings } = useContext(PergolaContext);
  const hydrating = useHydrating();
  return useMemo(() => {
    const now = () => (hydrating ? clock.getServer() : clock.get());
    return {
      number: (value, digits) => formatNumber(value, { digits, settings }),
      compact: (value) => formatCompact(value, settings),
      count: (count, one, many) => formatCount(count, one, many, settings),
      bytes: (bytes) => formatBytes(bytes, settings),
      percent: (share, digits) => formatPercent(share, { digits, settings }),
      money: (cents) => formatMoney(cents, { settings }),
      duration: (milliseconds, parts) => formatDuration(milliseconds, { parts }),
      age: (time) => formatAge(time, now()),
      date: (time, style) => formatDate(time, style, { now: now(), settings }),
    };
  }, [clock, settings, hydrating]);
}
