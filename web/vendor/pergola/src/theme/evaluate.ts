import { type Color, mixColors, parseColor } from "./color";

/** One custom property as it appears in a stylesheet. */
export interface Declaration {
  name: string;
  value: string;
  /** The selector, with `&` already replaced by its parent. */
  selector: string;
  /** Conditions of the `@media` blocks around it. */
  media: string[];
  /** The cascade layer, or null when unlayered. */
  layer: string | null;
}

/** What the reader chose, and what their system asks for. */
export interface ThemeState {
  choice: "dark" | "light" | "auto";
  system: "dark" | "light";
}

export const THEME_STATES: readonly ThemeState[] = [
  { choice: "dark", system: "light" },
  { choice: "light", system: "dark" },
  { choice: "auto", system: "dark" },
  { choice: "auto", system: "light" },
];

export function modeOf(state: ThemeState): "dark" | "light" {
  return state.choice === "auto" ? state.system : state.choice;
}

/** Splits at a character, but not inside brackets or strings. */
export function splitTop(text: string, separator: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote = "";
  let start = 0;
  for (let index = 0; index < text.length; index += 1) {
    const char = text.charAt(index);
    if (quote) {
      if (char === "\\") index += 1;
      else if (char === quote) quote = "";
    } else if (char === '"' || char === "'") quote = char;
    else if (char === "(" || char === "[" || char === "{") depth += 1;
    else if (char === ")" || char === "]" || char === "}") depth -= 1;
    else if (char === separator && depth === 0) {
      parts.push(text.slice(start, index).trim());
      start = index + 1;
    }
  }
  parts.push(text.slice(start).trim());
  return parts;
}

interface Scope {
  selector: string;
  media: string[];
  layer: string | null;
}

/** Reads the custom properties out of a stylesheet. It understands nesting, media and layers. */
export function readDeclarations(css: string): Declaration[] {
  const found: Declaration[] = [];
  const source = css.replace(/\/\*[\s\S]*?\*\//g, " ");

  const enter = (prelude: string, scope: Scope): Scope => {
    const at = /^@([\w-]+)\s*(.*)$/s.exec(prelude);
    if (!at) {
      const selector = prelude.includes("&")
        ? prelude.replace(/&/g, () => scope.selector)
        : [scope.selector, prelude].filter(Boolean).join(" ");
      return { ...scope, selector };
    }
    const [, rule, rest = ""] = at;
    if (rule === "media") return { ...scope, media: [...scope.media, rest.trim()] };
    if (rule === "layer") {
      return { ...scope, layer: [scope.layer, rest.trim()].filter(Boolean).join(".") };
    }
    return scope;
  };

  const walk = (text: string, scope: Scope): void => {
    let start = 0;
    let index = 0;
    let quote = "";
    let round = 0;
    const keep = (raw: string) => {
      const match = /^(--[\w-]+)\s*:\s*(.*)$/s.exec(raw.trim());
      if (match?.[1]) found.push({ name: match[1], value: (match[2] ?? "").trim(), ...scope });
    };
    while (index < text.length) {
      const char = text.charAt(index);
      if (quote) {
        if (char === "\\") index += 1;
        else if (char === quote) quote = "";
      } else if (char === '"' || char === "'") quote = char;
      else if (char === "(") round += 1;
      else if (char === ")") round -= 1;
      else if (char === ";" && round === 0) {
        keep(text.slice(start, index));
        start = index + 1;
      } else if (char === "{") {
        let depth = 1;
        let end = index + 1;
        while (end < text.length && depth > 0) {
          if (text.charAt(end) === "{") depth += 1;
          if (text.charAt(end) === "}") depth -= 1;
          end += 1;
        }
        walk(text.slice(index + 1, end - 1), enter(text.slice(start, index).trim(), scope));
        index = end;
        start = end;
        continue;
      }
      index += 1;
    }
    keep(text.slice(start));
  };

  walk(source, { selector: "", media: [], layer: null });
  return found;
}

/**
 * How strongly a selector matches the root element in a state: null when it does not match, and
 * undefined when it is not about the root at all.
 */
function matchRoot(selector: string, choice: ThemeState["choice"]): number | null | undefined {
  let rest = selector.trim();
  let strength = 0;
  let matches = true;
  if (rest === "") return undefined;
  while (rest) {
    const part =
      /^(?:(html)(?![\w-])|(:root)|(:not\()?\[data-theme(?:\s*=\s*["']?([\w-]+)["']?)?\s*\](\))?)/i.exec(
        rest,
      );
    if (!part) return undefined;
    if (part[1]) strength += 1;
    else strength += 10;
    if (!part[1] && !part[2]) {
      const hit = part[4] === undefined || part[4] === choice;
      matches &&= part[3] ? !hit : hit;
    }
    rest = rest.slice(part[0].length);
  }
  return matches ? strength : null;
}

const LAYERS = ["theme", "base", "components", "pergola", "utilities"];

/** Whether a layered declaration loses to Pergola's own. */
export function losesToPergola(layer: string | null): boolean {
  const position = layer === null ? -1 : LAYERS.indexOf(layer.split(".")[0] ?? "");
  return position >= 0 && position < LAYERS.indexOf("pergola");
}

function layerRank(layer: string | null): number {
  if (layer === null) return LAYERS.length + 1;
  const position = LAYERS.indexOf(layer.split(".")[0] ?? "");
  return position === -1 ? LAYERS.length : position;
}

function mediaApplies(media: string[], system: "dark" | "light"): boolean | undefined {
  let applies = true;
  for (const condition of media) {
    const scheme = /^\(\s*prefers-color-scheme\s*:\s*(dark|light)\s*\)$/i.exec(condition);
    if (!scheme) return undefined;
    applies &&= scheme[1]?.toLowerCase() === system;
  }
  return applies;
}

export interface Cascade {
  /** The winning value of every custom property on the root element. */
  values: Map<string, string>;
  /** Declarations this reader cannot place, such as ones on a class or in a width query. */
  skipped: Declaration[];
}

export function cascade(declarations: Declaration[], state: ThemeState): Cascade {
  const values = new Map<string, string>();
  const ranks = new Map<string, number>();
  const skipped: Declaration[] = [];
  declarations.forEach((declaration, order) => {
    const applies = mediaApplies(declaration.media, state.system);
    const strengths = splitTop(declaration.selector, ",").map((one) =>
      matchRoot(one, state.choice),
    );
    if (applies === undefined || strengths.every((strength) => strength === undefined)) {
      skipped.push(declaration);
      return;
    }
    const strength = Math.max(...strengths.map((one) => one ?? -1));
    if (!applies || strength < 0) return;
    const rank = layerRank(declaration.layer) * 1e9 + strength * 1e6 + order;
    if (rank >= (ranks.get(declaration.name) ?? -1)) {
      ranks.set(declaration.name, rank);
      values.set(declaration.name, declaration.value);
    }
  });
  return { values, skipped };
}

/** Works a CSS value down to a color. Throws with a readable reason when it cannot. */
export function resolveColor(
  value: string,
  mode: "dark" | "light",
  values: Map<string, string>,
  seen: readonly string[] = [],
): Color {
  const text = value.trim();
  const call = /^([\w-]+)\((.*)\)$/s.exec(text);
  const body = call?.[2] ?? "";
  if (call?.[1] === "var") {
    const [name = "", ...fallback] = splitTop(body, ",");
    if (seen.includes(name)) throw new Error(`${name} refers to itself`);
    const next = values.get(name);
    if (next !== undefined) return resolveColor(next, mode, values, [...seen, name]);
    if (fallback.length > 0) return resolveColor(fallback.join(","), mode, values, seen);
    throw new Error(`${name} is not set`);
  }
  if (call?.[1] === "light-dark") {
    const [light = "", dark = ""] = splitTop(body, ",");
    return resolveColor(mode === "dark" ? dark : light, mode, values, seen);
  }
  if (call?.[1] === "color-mix") {
    const [method = "", ...rest] = splitTop(body, ",");
    const space = /^in\s+(srgb|oklab)$/.exec(method.trim())?.[1];
    if (!space || rest.length !== 2) throw new Error(`cannot work out "${text}"`);
    const sides = rest.map((side) => {
      const share = /(?:^|\s)(\d*\.?\d+)%(?=\s|$)/.exec(side);
      const color = share ? side.replace(share[0], " ") : side;
      return {
        color: resolveColor(color, mode, values, seen),
        share: share ? Number(share[1]) / 100 : undefined,
      };
    });
    const [first, second] = sides;
    if (!first || !second) throw new Error(`cannot work out "${text}"`);
    const one = first.share ?? 1 - (second.share ?? 0.5);
    const two = second.share ?? 1 - one;
    const total = one + two;
    if (total === 0) throw new Error(`cannot work out "${text}"`);
    const mixed = mixColors(first.color, second.color, one / total, space);
    return total < 1 ? { ...mixed, a: mixed.a * total } : mixed;
  }
  const color = parseColor(text);
  if (!color) throw new Error(`cannot read "${text}" as a color`);
  return color;
}
