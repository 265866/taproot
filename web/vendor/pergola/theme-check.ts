// biome-ignore lint/suspicious/noTsIgnore: it is an error only in an app that has no types of Node.
// @ts-ignore
import { readFileSync } from "node:fs";
import { checkThemeCss, type ThemeReport } from "./src/theme/check";

export type { ThemeFinding, ThemeMeasure, ThemeReport, ThemeRule } from "./src/theme/check";
export { THEME_VARIABLES } from "./src/theme/check";

/**
 * Checks an app's theme CSS against Pergola's rules. Pass the text of the stylesheet that sets the
 * `--pg-*` variables. An empty string checks the base theme.
 */
export function checkTheme(css: string): ThemeReport {
  return checkThemeCss(css, readFileSync(new URL("./theme.css", import.meta.url), "utf8"));
}
