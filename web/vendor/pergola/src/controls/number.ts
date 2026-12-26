export type NumberProblem = "unreadable" | "whole" | "range" | "large";

export interface NumberLimits {
  min?: number | undefined;
  max?: number | undefined;
  integer?: boolean | undefined;
}

export interface NumberReading {
  /** Null while the text is empty or has a problem. */
  number: number | null;
  problem: NumberProblem | null;
}

/** The digits that count and the place of the last one, which are the same for "0.50", ".5" and "5e-1". */
function exactly(decimal: string): string {
  const [, whole = "", part = "", power = "0"] =
    /^[+-]?(\d*)\.?(\d*)(?:e(.+))?$/.exec(decimal) ?? [];
  const digits = `${whole}${part}`.replace(/^0+/, "");
  const short = digits.replace(/0+$/, "");
  return short && `${short}e${Number(power) - part.length + digits.length - short.length}`;
}

const placesOf = (number: number) => {
  const [digits = "", power = "0"] = `${number}`.split("e");
  return Math.max(0, (digits.split(".")[1] ?? "").length - Number(power));
};

/** The most decimal places that `toFixed` writes. With more it rounds, down to zero. */
const PLACES = 100;

/**
 * One step from what is typed, as text, or null when that is no number, or the next one has more places
 * than can be written out. Outside the limits it goes to the nearest one, and an empty field starts from zero.
 */
export function stepNumber(
  text: string,
  by: number,
  { min = Number.NEGATIVE_INFINITY, max = Number.POSITIVE_INFINITY, integer }: NumberLimits,
): string | null {
  const from = text.trim() === "" ? 0 : readNumber(text, {}).number;
  if (from === null) return null;
  // Without the rest that 0.1 + 0.2 has.
  const places = Math.max(placesOf(from), placesOf(by));
  if (places > PLACES) return null;
  let next = Number((from + by).toFixed(places));
  if (integer) next = by > 0 ? Math.floor(next) : Math.ceil(next);
  const end = Math.max(min, Math.min(next, max));
  const written = plain(end);
  return readNumber(written, {}).number === end ? written : null;
}

/** Without an exponent, which nobody can type here. */
const plain = (number: number) =>
  `${number}`.includes("e") ? number.toFixed(Math.min(PLACES, placesOf(number))) : `${number}`;

/** Reads a number as a person types it. No separators and no exponent, so nothing is guessed. */
export function readNumber(text: string, { min, max, integer }: NumberLimits): NumberReading {
  const typed = text.trim().replace(/^\u2212/, "-");
  if (typed === "") return { number: null, problem: null };
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(typed)) return { number: null, problem: "unreadable" };
  if (integer && typed.includes(".")) return { number: null, problem: "whole" };
  const number = Number(typed);
  if ((min !== undefined && number < min) || (max !== undefined && number > max)) {
    return { number: null, problem: "range" };
  }
  // A JavaScript number may not be the one that was typed. Beyond the safe ones, neighbors look alike.
  if (Math.abs(number) > Number.MAX_SAFE_INTEGER || exactly(typed) !== exactly(`${number}`)) {
    return { number: null, problem: "large" };
  }
  return { number, problem: null };
}
