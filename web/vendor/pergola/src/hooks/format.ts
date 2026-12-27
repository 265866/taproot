import type { Moment } from "../lib/types";

/** The forms a date or time takes in the interface. */
export type DateStyle =
  /** 3:42 PM */
  | "time"
  /** 3:42:07 PM */
  | "seconds"
  /** Jun 4, or Jun 4, 2025 in another year. */
  | "day"
  /** Jun 4, 3:42 PM */
  | "short"
  /** Wednesday, June 4, 2025 at 3:42:07 PM PDT. For `title` text. */
  | "full"
  /** 2025-06-04, whatever the locale. For grouping by day, as `dayKey()` does. */
  | "key";

/** How an app writes numbers and times. The provider takes the same fields. */
export interface FormatSettings {
  /** A BCP 47 tag. Defaults to the browser's language for dates, and to commas in numbers. */
  locale?: string | undefined;
  /**
   * An IANA zone, for an app that shows one zone everywhere. Defaults to the browser's. A name the
   * browser does not know throws, because a time in the wrong zone would look right.
   */
  timeZone?: string | undefined;
  /** A 12-hour clock or a 24-hour one. Defaults to what the locale uses. */
  hour12?: boolean | undefined;
  /** 1 kB is 1000 bytes ("decimal", the default), or 1 KB is 1024 bytes ("binary"). */
  byteUnit?: "decimal" | "binary" | undefined;
  /**
   * Writes every date and time itself, for an engine without `Intl.DateTimeFormat`. No other helper
   * uses `Intl`. Without this, such an engine gets English dates in UTC, marked as UTC.
   */
  dateText?: ((time: number, style: DateStyle) => string) | undefined;
}

/** What each helper prints for a missing or unreadable value. */
export const NO_VALUE = "–";

const MINUS = "−";
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Beyond this, an age in a list becomes a date. */
const DATE_AFTER = 7 * DAY;
/** The furthest moment a `Date` can hold, either way. */
const LAST_TIME = 8.64e15;

const DOT_GROUPS = new Set("bs ca da de el es gl hr id is it mk nl pt ro sl sr tr vi".split(" "));
const SPACE_GROUPS = new Set("bg cs et fi hu kk lt lv nb nn no pl ru sk sv uk".split(" "));
const SPANISH_WITH_COMMAS = new Set("419 do gt hn mx ni pa pe pr sv us".split(" "));

/** The places between each three digits. */
const THOUSANDS = /\B(?=(?:\d{3})+$)/g;

/** The marks between thousands and before decimals, for the locales known not to write 1,234.5. */
function numberMarks(locale: string | undefined): readonly [group: string, decimal: string] {
  const [language = "", ...rest] = (locale ?? "").toLowerCase().split(/[-_]/);
  const region = rest.find((part) => /^(?:[a-z]{2}|\d{3})$/.test(part)) ?? "";
  if ((language === "de" || language === "it") && (region === "ch" || region === "li")) {
    return ["’", "."];
  }
  if (language === "es" && SPANISH_WITH_COMMAS.has(region)) return [",", "."];
  if (language === "fr") return ["\u202f", ","];
  if (SPACE_GROUPS.has(language) || (language === "pt" && region === "pt")) return ["\u00a0", ","];
  return DOT_GROUPS.has(language) ? [".", ","] : [",", "."];
}

/** Digits of a number that is not negative. `toFixed` alone writes an exponent from 1e21. */
function toDigits(value: number, decimals: number): string {
  if (value < 1e21) return value.toFixed(decimals);
  const whole = BigInt(value).toString();
  return decimals > 0 ? `${whole}.${"0".repeat(decimals)}` : whole;
}

/** Groups plain digits such as "1234.5", and leaves the sign off a zero. */
function writeNumber(digits: string, negative: boolean, settings?: FormatSettings): string {
  const [group, decimal] = numberMarks(settings?.locale);
  const [whole = "", rest] = digits.split(".");
  const grouped = whole.replace(THOUSANDS, group);
  const text = rest === undefined ? grouped : `${grouped}${decimal}${rest}`;
  return negative && /[1-9]/.test(digits) ? `${MINUS}${text}` : text;
}

const trimZeros = (digits: string) =>
  digits.includes(".") ? digits.replace(/\.?0+$/, "") : digits;

/**
 * `1234567` as "1,234,567". `digits` fixes the decimals. Without it there are up to three, and more
 * for a small share of one, so it does not read as zero. Grouping needs no `Intl`.
 */
export function formatNumber(
  value: number | bigint | null | undefined,
  options?: { digits?: number | undefined; settings?: FormatSettings | undefined },
): string {
  if (value === null || value === undefined) return NO_VALUE;
  const { digits, settings } = options ?? {};
  const fixed = digits === undefined ? undefined : Math.min(20, Math.max(0, Math.trunc(digits)));
  if (typeof value === "bigint") {
    const whole = (value < 0 ? -value : value).toString();
    return writeNumber(fixed ? `${whole}.${"0".repeat(fixed)}` : whole, value < 0, settings);
  }
  if (!Number.isFinite(value)) return NO_VALUE;
  const size = Math.abs(value);
  if (fixed !== undefined) return writeNumber(toDigits(size, fixed), value < 0, settings);
  const decimals = size > 0 && size < 1 ? Math.min(9, 2 - Math.floor(Math.log10(size))) : 3;
  return writeNumber(trimZeros(toDigits(size, decimals)), value < 0, settings);
}

/** `1234567` as "1.2M". Under 1000 it is the whole number. */
export function formatCompact(value: number | null | undefined, settings?: FormatSettings): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return NO_VALUE;
  const [digits, unit] = scale(Math.abs(value), 1000, ["", "K", "M", "B", "T"]);
  return `${writeNumber(trimZeros(digits), value < 0, settings)}${unit}`;
}

/**
 * Divides until under three digits stand before the point. It rounds first, so 999,960 is one
 * million and never "1000K". One decimal under 100, none from there on.
 */
function scale(value: number, base: number, units: readonly string[]): [string, string] {
  let left = value;
  let tier = 0;
  const digits = () => toDigits(left, tier > 0 && Number(left.toFixed(1)) < 100 ? 1 : 0);
  const limit = () => (tier === 0 ? base : 1000);
  while (tier < units.length - 1 && Number(digits()) >= limit()) {
    left /= base;
    tier += 1;
  }
  return [digits(), units[tier] ?? ""];
}

/** "1 item", "2 items", "0 items". `many` defaults to `one` with an "s". */
export function formatCount(
  count: number,
  one: string,
  many?: string,
  settings?: FormatSettings,
): string {
  const text = formatNumber(count, { settings });
  return `${text} ${text === "1" || text === `${MINUS}1` ? one : (many ?? `${one}s`)}`;
}

/** "20.8 MB". Whole bytes under one unit, then up to three digits. */
export function formatBytes(bytes: number | null | undefined, settings?: FormatSettings): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return NO_VALUE;
  const binary = settings?.byteUnit === "binary";
  const units = ["B", binary ? "KB" : "kB", "MB", "GB", "TB", "PB", "EB"];
  const [digits, unit] = scale(Math.abs(bytes), binary ? 1024 : 1000, units);
  return `${writeNumber(digits, bytes < 0, settings)} ${unit}`;
}

/**
 * A share from 0 to 1. A share that is not zero never prints "0%", and one that is not whole never
 * prints "100%": those are "<0.01%" and ">99.99%".
 */
export function formatPercent(
  share: number | null | undefined,
  options?: {
    /**
     * Decimals. Defaults to 0 for a whole percent and 1 otherwise, or 2 where 1 would read as 0% or
     * 100%. When it is given, the smallest share it can write takes the place of 0.01.
     */
    digits?: number | undefined;
    /** "down" for uptime, so 100% means no downtime. Defaults to "nearest". */
    rounding?: "nearest" | "down" | undefined;
    settings?: FormatSettings | undefined;
  },
): string {
  if (share === null || share === undefined || !Number.isFinite(share)) return NO_VALUE;
  const { digits, rounding = "nearest", settings } = options ?? {};
  const size = Math.abs(share);
  const negative = share < 0;
  // 0.29 * 100 is 28.999999999999996, which would round down to 28%.
  const clean = (value: number) => Number(value.toPrecision(12));
  const percent = clean(size * 100);
  const round = (places: number) => {
    if (rounding === "nearest") return toDigits(percent, places);
    return toDigits(Math.floor(clean(percent * 10 ** places)) / 10 ** places, places);
  };
  const misleads = (text: string) =>
    (size > 0 && Number(text) === 0) || (size < 1 && Number(text) >= 100);

  let places = Math.min(20, Math.max(0, digits ?? (Number.isInteger(percent) ? 0 : 1)));
  let text = round(places);
  if (digits === undefined && misleads(text)) {
    places = 2;
    text = round(places);
  }
  const compared = (sign: "<" | ">", limit: string) => {
    const flipped = sign === "<" ? ">" : "<";
    return `${negative ? flipped : sign}${writeNumber(limit, negative, settings)}%`;
  };
  if (misleads(text)) {
    const step = 10 ** -places;
    return size < 0.5
      ? compared("<", step.toFixed(places))
      : compared(">", (100 - step).toFixed(places));
  }
  if (size > 1 && Number(text) === 100) return compared(">", "100");
  return `${writeNumber(text, negative, settings)}%`;
}

/** Whole cents as "$1,234.50", with a true minus sign. An unknown amount is a dash, never $0. */
export function formatMoney(
  cents: number | null | undefined,
  options?: {
    /** Written before the number. Defaults to "$". */
    symbol?: string | undefined;
    /** Leaves out ".00". */
    whole?: boolean | undefined;
    settings?: FormatSettings | undefined;
  },
): string {
  if (cents === null || cents === undefined || !Number.isFinite(cents)) return NO_VALUE;
  const { symbol = "$", whole = false, settings } = options ?? {};
  const size = Math.round(Math.abs(cents));
  const rest = size % 100;
  const units = toDigits((size - rest) / 100, 0);
  const digits = whole && rest === 0 ? units : `${units}.${String(rest).padStart(2, "0")}`;
  return `${cents < 0 && size > 0 ? MINUS : ""}${symbol}${writeNumber(digits, false, settings)}`;
}

const MONEY =
  /^([-+−]?)\s*\p{Sc}?\s*([-+−]?)\s*(\d{1,3}(?:,\d{3})+|\d+|(?=\.\d))(?:\.(\d{0,2}))?$/u;

/**
 * Reads "$1,234.50" as 123450 cents. Null for anything it cannot read, never zero. A comma groups
 * thousands and a point starts the cents, so "1,50" and "1.234" are null and not a wrong amount.
 */
export function parseMoney(text: string): number | null {
  const found = MONEY.exec(text.trim());
  if (!found) return null;
  const [, before = "", after = "", units = "", rest = ""] = found;
  if (before && after) return null;
  const cents = Number(units.replace(/,/g, "")) * 100 + Number(rest.padEnd(2, "0"));
  if (!Number.isSafeInteger(cents)) return null;
  const negative = /[-−]/.test(before + after);
  return negative && cents > 0 ? -cents : cents;
}

const DURATION_UNITS = [
  { size: DAY, short: "d", long: "day" },
  { size: HOUR, short: "h", long: "hour" },
  { size: MINUTE, short: "m", long: "minute" },
  { size: SECOND, short: "s", long: "second" },
] as const;

/**
 * A length of time in milliseconds as "6d 9h", "3m 28s", "1.4s" or "450 ms". It rounds down, so it
 * never claims more time than there is.
 */
export function formatDuration(
  milliseconds: number | null | undefined,
  options?: {
    /** How many units to show. Defaults to 2. */
    parts?: 1 | 2 | 3 | undefined;
    /** "short" is "3m 28s". "long" is "3 minutes 28 seconds". Defaults to "short". */
    style?: "short" | "long" | undefined;
  },
): string {
  if (milliseconds === null || milliseconds === undefined || !Number.isFinite(milliseconds)) {
    return NO_VALUE;
  }
  const { parts = 2, style = "short" } = options ?? {};
  const long = style === "long";
  const size = Math.abs(milliseconds);
  const sign = milliseconds < 0 ? MINUS : "";
  if (size < SECOND) {
    const whole = Math.floor(size);
    const text = size > 0 && whole === 0 ? "<1" : `${whole > 0 ? sign : ""}${whole}`;
    return long ? `${text} ${whole === 1 ? "millisecond" : "milliseconds"}` : `${text} ms`;
  }
  const write = (count: number, unit: (typeof DURATION_UNITS)[number]) =>
    long ? `${count} ${unit.long}${count === 1 ? "" : "s"}` : `${count}${unit.short}`;
  if (size < 10 * SECOND) return sign + write(Math.floor(size / 100) / 10, DURATION_UNITS[3]);
  const first = DURATION_UNITS.findIndex((unit) => size >= unit.size);
  let left = size;
  const written: string[] = [];
  for (const unit of DURATION_UNITS.slice(first, first + parts)) {
    const count = Math.floor(left / unit.size);
    left -= count * unit.size;
    if (count > 0) written.push(write(count, unit));
  }
  return sign + written.join(" ");
}

/**
 * A moment beside now: "just now", "8 s ago", "5 h ago", "in 40 min". "bare" leaves out "ago" and
 * "in", and shortens "just now" to "now". A moment up to two seconds ahead counts as now, because
 * clocks disagree. It rounds down, so a deadline never seems further away than it is.
 */
export function formatAge(
  time: Moment | null | undefined,
  now: number,
  style: "long" | "bare" = "long",
): string {
  const at = toTime(time);
  if (at === null || !Number.isFinite(now)) return NO_VALUE;
  const past = now - at;
  if (past >= -2 * SECOND && past < 5 * SECOND) return style === "bare" ? "now" : "just now";
  const size = Math.abs(past);
  let text = `${Math.floor(size / SECOND)} s`;
  // Without `formatNumber()`, which every page that shows an age would then load.
  if (size >= DAY) text = `${String(Math.floor(size / DAY)).replace(THOUSANDS, ",")} d`;
  else if (size >= HOUR) text = `${Math.floor(size / HOUR)} h`;
  else if (size >= MINUTE) text = `${Math.floor(size / MINUTE)} min`;
  if (style === "bare") return text;
  return past < 0 ? `in ${text}` : `${text} ago`;
}

/**
 * Ages for a list, with a date after 7 days. When two neighbors would read the same, each gains its
 * clock time, so rows stay apart: "2 min ago, 3:42 PM". Within one minute the seconds show too.
 */
export function formatAges(
  times: readonly (Moment | null | undefined)[],
  now: number,
  settings?: FormatSettings,
): string[] {
  const moments = times.map(toTime);
  const texts = moments.map((at) =>
    at !== null && Math.abs(now - at) >= DATE_AFTER
      ? formatDate(at, "day", { now, settings })
      : formatAge(at, now),
  );
  const alike = (index: number) => {
    const at = moments[index] ?? null;
    const before = moments[index - 1] ?? null;
    return at !== null && before !== null && at !== before && texts[index] === texts[index - 1];
  };
  const result = [...texts];
  for (let start = 0; start < texts.length; ) {
    let end = start + 1;
    // An equal moment stays in the run, so both copies of it read the same.
    while (end < texts.length && texts[end] === texts[start] && moments[end] !== null) end += 1;
    const run = moments.slice(start, end).filter((at) => at !== null);
    if (run.some((_, offset) => offset > 0 && alike(start + offset))) {
      const clocks = clockTimes(run, settings);
      for (const [offset, clock] of clocks.entries()) {
        result[start + offset] = `${texts[start]}, ${clock}`;
      }
    }
    start = end;
  }
  return result;
}

/** Clock times as short as they can be while different moments beside each other read differently. */
function clockTimes(run: readonly number[], settings: FormatSettings | undefined): string[] {
  const write = (style: WrittenStyle) => run.map((at) => writeDate(at, style, false, settings));
  const apart = (texts: readonly string[]) =>
    texts.every((text, index) => text !== texts[index - 1] || run[index] === run[index - 1]);
  const minutes = write("time");
  if (apart(minutes)) return minutes;
  const seconds = write("seconds");
  if (apart(seconds) || settings?.dateText) return seconds;
  // The hour that repeats when clocks go back differs only by the name of its zone.
  const zoned = write("zoned");
  return apart(zoned) ? zoned : seconds;
}

/**
 * A date or time in one of the {@link DateStyle} forms. `now` decides whether the year shows. Without
 * it, the year always does.
 */
export function formatDate(
  time: Moment | null | undefined,
  style: DateStyle,
  options?: { now?: number | undefined; settings?: FormatSettings | undefined },
): string {
  const at = toTime(time);
  if (at === null) return NO_VALUE;
  const { now, settings } = options ?? {};
  if (style === "key") return dayKey(at, settings);
  const dated = (style === "day" || style === "short") && !settings?.dateText;
  return writeDate(at, style, dated && !sameYear(dayKey(at, settings), now, settings), settings);
}

/** A date without a time, such as "2026-06-04", which never moves with the zone. */
export function formatLocalDay(
  day: string,
  options?: { now?: number | undefined; settings?: FormatSettings | undefined },
): string {
  const midnight = /^\d{4}-\d\d-\d\d$/.test(day) ? toTime(day) : null;
  if (midnight === null) return NO_VALUE;
  const { now, settings } = options ?? {};
  const dateText = settings?.dateText;
  if (dateText) {
    // Noon in UTC is on the same day nearly everywhere. Zones 12 hours ahead or more need midnight.
    const noon = midnight + 12 * HOUR;
    return dateText(dateText(noon, "key") !== day ? midnight : noon, "day");
  }
  return writeDate(midnight, "day", !sameYear(day, now, settings), {
    ...settings,
    timeZone: "UTC",
  });
}

/** The local day a moment falls on, as "2026-06-04", for grouping. */
export function dayKey(time: Moment, settings?: FormatSettings): string {
  const at = toTime(time);
  if (at === null) return NO_VALUE;
  if (settings?.dateText) return settings.dateText(at, "key");
  if (!hasIntl()) return new Date(at).toISOString().replace(/T.*/, "");
  const parts = new Map<string, string>();
  for (const { type, value } of dateFormatter(at, "key", true, settings).formatToParts(at)) {
    parts.set(type, value);
  }
  return `${parts.get("year")?.padStart(4, "0")}-${parts.get("month")}-${parts.get("day")}`;
}

function sameYear(day: string, now: number | undefined, settings?: FormatSettings): boolean {
  if (now === undefined || !Number.isFinite(now)) return false;
  return day.replace(/-\d\d-\d\d$/, "") === dayKey(now, settings).replace(/-\d\d-\d\d$/, "");
}

/** "zoned" is the clock time with its zone, to tell the two halves of a repeated hour apart. */
type WrittenStyle = DateStyle | "zoned";

const CLOCK = { hour: "numeric", minute: "2-digit" } as const;
const DATE = { month: "short", day: "numeric" } as const;
const DATE_OPTIONS: Readonly<Record<WrittenStyle, Intl.DateTimeFormatOptions>> = {
  time: CLOCK,
  seconds: { ...CLOCK, second: "2-digit" },
  zoned: { ...CLOCK, second: "2-digit", timeZoneName: "short" },
  day: DATE,
  short: { ...DATE, ...CLOCK },
  full: {
    ...CLOCK,
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    second: "2-digit",
    timeZoneName: "short",
  },
  key: { year: "numeric", month: "2-digit", day: "2-digit" },
};

const hasIntl = () => typeof Intl === "object" && typeof Intl.DateTimeFormat === "function";
const formatters = new Map<string, Intl.DateTimeFormat>();

/** Kept, because building one takes far longer than using it. */
function dateFormatter(
  at: number,
  style: WrittenStyle,
  withYear: boolean,
  settings: FormatSettings | undefined,
): Intl.DateTimeFormat {
  const { locale, timeZone, hour12 } = settings ?? {};
  // A formatter keeps the zone it was built in, and a laptop may change zones while a page is open.
  const zone = timeZone ?? new Date(at).getTimezoneOffset();
  const key = [locale, zone, hour12, style, withYear].join("|");
  let formatter = formatters.get(key);
  if (!formatter) {
    const options: Intl.DateTimeFormatOptions = { ...DATE_OPTIONS[style] };
    if (withYear) options.year = "numeric";
    if (timeZone !== undefined) options.timeZone = timeZone;
    // `hour12: false` writes midnight as 24:00 in some locales.
    if (hour12 !== undefined && options.hour) options.hourCycle = hour12 ? "h12" : "h23";
    formatter = new Intl.DateTimeFormat(
      style === "key" ? "en-US-u-ca-gregory-nu-latn" : locale,
      options,
    );
    formatters.set(key, formatter);
  }
  return formatter;
}

function writeDate(
  at: number,
  style: WrittenStyle,
  withYear: boolean,
  settings: FormatSettings | undefined,
): string {
  if (settings?.dateText) return settings.dateText(at, style === "zoned" ? "seconds" : style);
  if (!hasIntl()) return writeUtc(at, style, withYear, settings);
  // Engines disagree on which space goes before "PM", and a server's page must match the browser's.
  return dateFormatter(at, style, withYear, settings)
    .format(at)
    .replace(/[\u202f\u00a0]/g, " ");
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS =
  "January February March April May June July August September October November December".split(
    " ",
  );

/** The last resort of an engine without `Intl`. It knows no zones, so it says that it shows UTC. */
function writeUtc(
  at: number,
  style: WrittenStyle,
  withYear: boolean,
  settings: FormatSettings | undefined,
): string {
  const date = new Date(at);
  const two = (value: number) => String(value).padStart(2, "0");
  const hours = date.getUTCHours();
  const wide = settings?.hour12 === false;
  const seconds = style === "time" || style === "short" ? "" : `:${two(date.getUTCSeconds())}`;
  const clock = `${wide ? two(hours) : hours % 12 || 12}:${two(date.getUTCMinutes())}${seconds}${
    wide ? "" : hours < 12 ? " AM" : " PM"
  }`;
  const month = MONTHS[date.getUTCMonth()] ?? "";
  const day = date.getUTCDate();
  const year = date.getUTCFullYear();
  const expected = settings?.timeZone === "UTC" && style !== "zoned";
  const zone = expected ? "" : " UTC";
  const short = `${month.slice(0, 3)} ${day}${withYear ? `, ${year}` : ""}`;
  if (style === "full") {
    return `${DAYS[date.getUTCDay()]}, ${month} ${day}, ${year} at ${clock} UTC`;
  }
  if (style === "day") return `${short}${zone}`;
  return `${style === "short" ? `${short}, ` : ""}${clock}${zone}`;
}

/** "last_checked_at" as "last checked at". */
export function formatWords(name: string): string {
  return name.replace(/[_\s]+/g, " ").trim();
}

const ISO =
  /^(\d{4}|[+-]\d{6})-(\d\d)-(\d\d)(?:[Tt ](\d\d):(\d\d)(?::(\d\d)(?:[.,](\d+))?)?\s?([Zz]|[+-]\d\d(?::?\d\d)?)?)?$/;

/**
 * Milliseconds since 1970, or null for a missing or unreadable moment. A string must be an ISO date.
 * With a time but no zone it is local time, and with neither it is midnight in UTC, as in JavaScript.
 */
export function toTime(time: Moment | null | undefined): number | null {
  if (time === null || time === undefined) return null;
  const at = typeof time === "string" ? readIso(time.trim()) : Number(time);
  return Number.isFinite(at) && Math.abs(at) <= LAST_TIME ? at : null;
}

/** Read by hand, because engines differ on fractions of a second and on dates such as "1". */
function readIso(text: string): number {
  const found = ISO.exec(text);
  if (!found) return Number.NaN;
  const field = (index: number) => Number(found[index] ?? 0);
  const [year, month, day, hour, minute] = [field(1), field(2), field(3), field(4), field(5)];
  // A leap second counts as the last second of its minute.
  const second = Math.min(field(6), 59);
  const lastHour = hour === 24 && minute === 0 && field(6) === 0;
  if (field(6) > 60 || minute > 59 || (hour > 23 && !lastHour)) return Number.NaN;
  const millisecond = Number((found[7] ?? "").slice(0, 3).padEnd(3, "0"));

  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return Number.NaN;
  const zone = found[8];
  if (found[4] !== undefined && zone === undefined) {
    const local = new Date(0);
    local.setFullYear(year, month - 1, day);
    return local.setHours(hour, minute, second, millisecond);
  }
  let offset = 0;
  if (zone && !/^z$/i.test(zone)) {
    const digits = zone.replace(/\D/g, "").padEnd(4, "0");
    const hours = Number(digits.slice(0, 2));
    const minutes = Number(digits.slice(2));
    if (hours > 23 || minutes > 59) return Number.NaN;
    offset = (hours * 60 + minutes) * (zone.startsWith("-") ? -1 : 1);
  }
  return date.setUTCHours(hour, minute, second, millisecond) - offset * MINUTE;
}
