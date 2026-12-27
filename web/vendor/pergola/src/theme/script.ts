export type ThemeChoice = "dark" | "light" | "auto";

export const DEFAULT_THEME_KEY = "pergola.theme";

export interface ThemeScriptOptions {
  /** The localStorage key the choice is kept under. Must match the provider's. */
  storageKey?: string | undefined;
  /** What to use before the reader has chosen. Defaults to "auto". */
  defaultChoice?: ThemeChoice | undefined;
}

/**
 * The script's text, around two JavaScript expressions. It finds the choice inside whatever the key
 * holds, so a key an app already uses keeps working. "system" and "white" are older names.
 */
function source(key: string, fallback: string): string {
  return `(function () {
  var root = document.documentElement;
  var choice = ${fallback};
  try {
    var found = /\\b(dark|light|auto|system|white)\\b/.exec(localStorage.getItem(${key}) || "");
    if (found) choice = found[1];
  } catch (error) {}
  if (choice === "system") choice = "auto";
  if (choice === "white") choice = "light";
  var dark = choice === "auto" ? matchMedia("(prefers-color-scheme: dark)").matches : choice === "dark";
  root.setAttribute("data-theme", choice);
  root.setAttribute("data-pg-mode", dark ? "dark" : "light");
})();
`;
}

/** Text as an expression in a script that is written into a page. */
export const literal = (value: string) => JSON.stringify(value).replace(/</g, "\\u003c");

/**
 * A script that sets the theme before the first paint. Put it in a `<script>` in `<head>`, before
 * the stylesheet. The text is the same for the same options, so a policy can allow it by hash.
 */
export function themeScript(options: ThemeScriptOptions = {}): string {
  const { storageKey = DEFAULT_THEME_KEY, defaultChoice = "auto" } = options;
  return source(literal(storageKey), literal(defaultChoice));
}

/** The text of theme-init.js, which reads its options from `data-key` and `data-default`. */
export function themeInitFile(): string {
  const attribute = (name: string, fallback: string) =>
    `((document.currentScript && document.currentScript.getAttribute("${name}")) || "${fallback}")`;
  const banner = "// Generated from src/theme/script.ts by `bun run static`.\n";
  return (
    banner + source(attribute("data-key", DEFAULT_THEME_KEY), attribute("data-default", "auto"))
  );
}
