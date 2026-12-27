import { type Color, colorDistance, contrast, over, toHex } from "./color";
import {
  cascade,
  type Declaration,
  losesToPergola,
  modeOf,
  readDeclarations,
  resolveColor,
  THEME_STATES,
  type ThemeState,
} from "./evaluate";

/** The variables an app may set. */
export const THEME_VARIABLES = [
  "--pg-accent",
  "--pg-on-accent",
  "--pg-secondary",
  "--pg-on-secondary",
  "--pg-page",
  "--pg-surface",
] as const;

export type ThemeRule =
  | "accent-contrast"
  | "secondary-contrast"
  | "text-contrast"
  | "status-contrast"
  | "input-border-contrast"
  | "dark-page"
  | "fixed-token"
  | "unknown-token"
  | "unreadable"
  | "lost-to-layer"
  | "near-status"
  | "auto-differs"
  | "not-checked";

export interface ThemeFinding {
  rule: ThemeRule;
  message: string;
  /** Which color mode it happens in, or null when it is about the file. */
  mode: "dark" | "light" | null;
}

/** One pair of colors the check measured. */
export interface ThemeMeasure {
  mode: "dark" | "light";
  /** What was painted on what, such as "accent on selected row". */
  pair: string;
  ink: string;
  background: string;
  ratio: number;
  minimum: number;
}

export interface ThemeReport {
  ok: boolean;
  errors: ThemeFinding[];
  warnings: ThemeFinding[];
  measures: ThemeMeasure[];
}

/** Under this OKLab distance, an accent can be mistaken for a status color. */
export const NEAR_STATUS = 9;

const STATUSES = ["ok", "warning", "danger", "info"] as const;

interface Pair {
  rule: ThemeRule;
  name: string;
  ink: string;
  on: string;
  /** A see-through layer between the ink and the background. */
  through?: string | undefined;
  minimum: number;
}

const TEXT = 4.5;
const GRAPHIC = 3;

/** Every pair the library draws whose contrast a theme can change. */
export const THEME_PAIRS: readonly Pair[] = [
  ...(["accent", "secondary"] as const).flatMap((color): Pair[] => {
    const rule = `${color}-contrast` as const;
    const ink = `--pg-${color}`;
    return [
      { rule, name: `${color} on the page`, ink, on: "--pg-page", minimum: TEXT },
      { rule, name: `${color} on a selected row`, ink, on: "--pg-accent-soft", minimum: TEXT },
      { rule, name: `text on the ${color}`, ink: `--pg-on-${color}`, on: ink, minimum: TEXT },
    ];
  }),
  {
    rule: "accent-contrast",
    name: "text on the accent under the pointer",
    ink: "--pg-on-accent",
    on: "--pg-accent-hover",
    minimum: TEXT,
  },
  ...["page", "band", "hover", "fill", "accent-soft", "surface"].flatMap((on): Pair[] =>
    ["text", "text-muted", "text-faint"].map((ink) => ({
      rule: "text-contrast",
      name: `${ink} on ${on}`,
      ink: `--pg-${ink}`,
      on: `--pg-${on}`,
      minimum: TEXT,
    })),
  ),
  ...["text", "text-muted"].map(
    (ink): Pair => ({
      rule: "text-contrast",
      name: `${ink} on surface-hover`,
      ink: `--pg-${ink}`,
      on: "--pg-surface-hover",
      minimum: TEXT,
    }),
  ),
  ...STATUSES.flatMap((status): Pair[] => [
    ...["page", "accent-soft", "surface"].map(
      (on): Pair => ({
        rule: "status-contrast",
        name: `${status} text on ${on}`,
        ink: `--pg-${status}-text`,
        on: `--pg-${on}`,
        minimum: TEXT,
      }),
    ),
    ...["page", "accent-soft", "surface"].map(
      (on): Pair => ({
        rule: "status-contrast",
        name: `${status} text in its pill on ${on}`,
        ink: `--pg-${status}-text`,
        on: `--pg-${on}`,
        through: `--pg-${status}-soft`,
        minimum: TEXT,
      }),
    ),
    ...["page", "accent-soft", "surface"].map(
      (on): Pair => ({
        rule: "status-contrast",
        name: `${status} icon on ${on}`,
        ink: `--pg-${status}`,
        on: `--pg-${on}`,
        minimum: GRAPHIC,
      }),
    ),
  ]),
  ...["page", "surface"].map(
    (on): Pair => ({
      rule: "input-border-contrast",
      name: `input border on ${on}`,
      ink: "--pg-input-border",
      on: `--pg-${on}`,
      minimum: GRAPHIC,
    }),
  ),
];

const round = (value: number) => Math.round(value * 100) / 100;

const describe = (declaration: Declaration) =>
  [...declaration.media.map((one) => `@media ${one}`), declaration.selector].join(" ");

/**
 * Applies the theme rules to an app's stylesheet. `baseCss` is Pergola's own theme.css. Every pair
 * of colors is measured in dark and in light, and again when the page follows the system.
 */
export function checkThemeCss(appCss: string, baseCss: string): ThemeReport {
  const errors: ThemeFinding[] = [];
  const warnings: ThemeFinding[] = [];
  const measures: ThemeMeasure[] = [];
  const base = readDeclarations(baseCss);
  const app = readDeclarations(appCss).filter(({ name }) => name.startsWith("--pg-"));
  const known = new Set(base.map(({ name }) => name));
  const settable = new Set<string>(THEME_VARIABLES);

  for (const name of new Set(app.map((declaration) => declaration.name))) {
    if (!known.has(name)) {
      errors.push({
        rule: "unknown-token",
        mode: null,
        message: `${name} is not a Pergola variable`,
      });
    } else if (!settable.has(name)) {
      errors.push({
        rule: "fixed-token",
        mode: null,
        message: `${name} is fixed. A theme sets only ${THEME_VARIABLES.join(", ")}`,
      });
    }
  }
  const themed = app.filter(({ name }) => settable.has(name));
  for (const declaration of themed) {
    if (losesToPergola(declaration.layer)) {
      errors.push({
        rule: "lost-to-layer",
        mode: null,
        message: `${declaration.name} is in @layer ${declaration.layer}, which loses to Pergola. Set it outside a layer`,
      });
    }
  }

  const all = [...base, ...themed];
  const byMode = new Map<string, { state: ThemeState; colors: Map<string, string> }>();

  for (const state of THEME_STATES) {
    const mode = modeOf(state);
    const { values, skipped } = cascade(all, state);
    if (state === THEME_STATES[0]) {
      for (const declaration of skipped.filter((one) => themed.includes(one))) {
        warnings.push({
          rule: "not-checked",
          mode: null,
          message: `${declaration.name} on "${describe(declaration)}" is not checked, and its shades do not follow it. Set it on :root`,
        });
      }
    }

    const colors = new Map<string, Color>();
    const failed = new Set<string>();
    const read = (name: string): Color | null => {
      const cached = colors.get(name);
      if (cached) return cached;
      if (failed.has(name)) return null;
      try {
        const color = resolveColor(`var(${name})`, mode, values);
        colors.set(name, color);
        return color;
      } catch (error) {
        failed.add(name);
        if (settable.has(name)) {
          const reason = error instanceof Error ? error.message : String(error);
          errors.push({ rule: "unreadable", mode, message: `${name}: ${reason}` });
        }
        return null;
      }
    };

    for (const name of THEME_VARIABLES) read(name);
    const settled = new Map(
      THEME_VARIABLES.map((name) => {
        const color = colors.get(name);
        return [name as string, color ? toHex(color) : ""];
      }),
    );
    const twin = byMode.get(mode);
    if (twin) {
      const differing = THEME_VARIABLES.filter(
        (name) => twin.colors.get(name) !== settled.get(name),
      );
      if (differing.length === 0) continue;
      warnings.push({
        rule: "auto-differs",
        mode,
        message: `${differing.join(", ")} differ between "${mode}" and "auto" on a ${mode} system`,
      });
    }
    byMode.set(mode, { state, colors: settled });

    const page = read("--pg-page");
    if (mode === "dark" && page && toHex(page) !== "#000000") {
      errors.push({
        rule: "dark-page",
        mode,
        message: `the dark page is ${toHex(page)}. It must be #000000`,
      });
    }

    for (const pair of THEME_PAIRS) {
      const ink = read(pair.ink);
      const on = read(pair.on);
      const through = pair.through ? read(pair.through) : null;
      if (!ink || !on || (pair.through && !through)) continue;
      const solid = page ? over(on, page) : on;
      const background = through ? over(through, solid) : solid;
      const ratio = contrast(ink, background);
      measures.push({
        mode,
        pair: pair.name,
        ink: toHex(over(ink, background)),
        background: toHex(background),
        ratio: round(ratio),
        minimum: pair.minimum,
      });
      if (ratio < pair.minimum) {
        errors.push({
          rule: pair.rule,
          mode,
          message: `${pair.name} is ${round(ratio)}:1 (${toHex(ink)} on ${toHex(background)}). It needs ${pair.minimum}:1`,
        });
      }
    }

    const accent = read("--pg-accent");
    for (const status of ["ok", "warning", "danger"] as const) {
      const color = read(`--pg-${status}`);
      if (!accent || !color) continue;
      const distance = colorDistance(accent, color);
      if (distance < NEAR_STATUS) {
        warnings.push({
          rule: "near-status",
          mode,
          message: `the accent ${toHex(accent)} looks like the ${status} color ${toHex(color)}`,
        });
      }
    }
  }

  return { ok: errors.length === 0, errors, warnings, measures };
}
