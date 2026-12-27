/** A color in sRGB. Every channel runs from 0 to 1. */
export interface Color {
  r: number;
  g: number;
  b: number;
  a: number;
}

const NAMED: Record<string, string> = { black: "#000000", white: "#ffffff" };

const clamp = (value: number) => Math.min(1, Math.max(0, value));

const toLinear = (value: number) =>
  value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;

const fromLinear = (value: number) =>
  value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;

function parseHex(text: string): Color | null {
  if (!/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(text)) return null;
  const digits = text.slice(1);
  const pairs =
    digits.length <= 4 ? [...digits].map((digit) => digit + digit) : (digits.match(/../g) ?? []);
  const [r = 0, g = 0, b = 0, a = 1] = pairs.map((pair) => Number.parseInt(pair, 16) / 255);
  return { r, g, b, a };
}

/** Reads `12`, `50%`, `0.5turn` or `none`. A percentage is a share of `whole`. */
function parseNumber(text: string, whole: number): number {
  if (text === "none") return 0;
  const match = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(%|deg|turn|rad)?$/i.exec(text);
  if (!match) return Number.NaN;
  const value = Number(match[1]);
  if (match[2] === "%") return (value / 100) * whole;
  if (match[2] === "turn") return value * 360;
  if (match[2] === "rad") return (value * 180) / Math.PI;
  return value;
}

function fromHsl(h: number, s: number, l: number, a: number): Color {
  const hue = ((h % 360) + 360) % 360;
  const channel = (offset: number) => {
    const k = (offset + hue / 30) % 12;
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return { r: clamp(channel(0)), g: clamp(channel(8)), b: clamp(channel(4)), a };
}

export interface Lab {
  l: number;
  a: number;
  b: number;
}

export function toOklab(color: Color): Lab {
  const r = toLinear(color.r);
  const g = toLinear(color.g);
  const b = toLinear(color.b);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return {
    l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

export function fromOklab({ l, a, b }: Lab, alpha = 1): Color {
  const long = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const medium = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const short = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return {
    r: clamp(fromLinear(4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short)),
    g: clamp(fromLinear(-1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short)),
    b: clamp(fromLinear(-0.0041960863 * long - 0.7034186147 * medium + 1.707614701 * short)),
    a: alpha,
  };
}

function parseFunction(name: string, body: string): Color | null {
  const [channels = "", slashAlpha] = body.split("/");
  const parts = channels.replace(/,/g, " ").trim().split(/\s+/);
  const alphaText = slashAlpha?.trim() ?? (parts.length === 4 ? parts[3] : undefined);
  const alpha = alphaText === undefined ? 1 : clamp(parseNumber(alphaText, 1));
  const [one = "", two = "", three = ""] = parts;
  let color: Color | null = null;
  if (name === "rgb" || name === "rgba") {
    color = {
      r: clamp(parseNumber(one, 255) / 255),
      g: clamp(parseNumber(two, 255) / 255),
      b: clamp(parseNumber(three, 255) / 255),
      a: alpha,
    };
  } else if (name === "hsl" || name === "hsla") {
    color = fromHsl(parseNumber(one, 360), parseNumber(two, 1), parseNumber(three, 1), alpha);
  } else if (name === "oklab") {
    const lab = { l: parseNumber(one, 1), a: parseNumber(two, 0.4), b: parseNumber(three, 0.4) };
    color = fromOklab(lab, alpha);
  } else if (name === "oklch") {
    const chroma = parseNumber(two, 0.4);
    const hue = (parseNumber(three, 360) * Math.PI) / 180;
    const lab = {
      l: parseNumber(one, 1),
      a: chroma * Math.cos(hue),
      b: chroma * Math.sin(hue),
    };
    color = fromOklab(lab, alpha);
  }
  return color && Object.values(color).every(Number.isFinite) ? color : null;
}

/** Reads a literal color: hex, `rgb()`, `hsl()`, `oklab()`, `oklch()`, black, white, transparent. */
export function parseColor(text: string): Color | null {
  const value = text.trim().toLowerCase();
  if (value === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  const hex = parseHex(NAMED[value] ?? value);
  if (hex) return hex;
  const call = /^([a-z]+)\((.*)\)$/s.exec(value);
  return call ? parseFunction(call[1] ?? "", call[2] ?? "") : null;
}

/** `color-mix()`: `share` of the first color, the rest of the second. */
export function mixColors(first: Color, second: Color, share: number, space = "srgb"): Color {
  const rest = 1 - share;
  const a = first.a * share + second.a * rest;
  if (a === 0) return { r: 0, g: 0, b: 0, a: 0 };
  const blend = (one: number, two: number) => (one * first.a * share + two * second.a * rest) / a;
  if (space === "oklab") {
    const one = toOklab(first);
    const two = toOklab(second);
    return fromOklab({ l: blend(one.l, two.l), a: blend(one.a, two.a), b: blend(one.b, two.b) }, a);
  }
  return {
    r: blend(first.r, second.r),
    g: blend(first.g, second.g),
    b: blend(first.b, second.b),
    a,
  };
}

/** Paints a color over an opaque one. */
export function over(top: Color, bottom: Color): Color {
  const paint = (one: number, two: number) => one * top.a + two * (1 - top.a);
  return { r: paint(top.r, bottom.r), g: paint(top.g, bottom.g), b: paint(top.b, bottom.b), a: 1 };
}

function luminance({ r, g, b }: Color): number {
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

/** The WCAG contrast ratio of one color painted on another, from 1 to 21. */
export function contrast(ink: Color, background: Color): number {
  const one = luminance(over(ink, background));
  const two = luminance(background);
  return (Math.max(one, two) + 0.05) / (Math.min(one, two) + 0.05);
}

/** How different two colors look, in OKLab. Under about 9 they read as the same color in passing. */
export function colorDistance(one: Color, two: Color): number {
  const first = toOklab(one);
  const second = toOklab(two);
  return 100 * Math.hypot(first.l - second.l, first.a - second.a, first.b - second.b);
}

export function toHex({ r, g, b }: Color): string {
  const pair = (value: number) =>
    Math.round(value * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${pair(r)}${pair(g)}${pair(b)}`;
}
