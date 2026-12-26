import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { type ThemeScriptOptions, themeScript } from "../theme/script";

export interface PageOptions {
  /** What the page shows before its data comes: the same element the script passes to `hydrateRoot`. */
  app: ReactNode;
  title: string;
  /**
   * The built stylesheet, to put into the page, which then paints after one request. Any address in it
   * must start with a slash.
   */
  css?: string | undefined;
  /** Addresses of built stylesheets, for a policy of `style-src 'self'` alone. Each is a request. */
  stylesheets?: readonly string[] | undefined;
  /** The built scripts, the one that starts the app first. */
  scripts: readonly string[];
  /** Addresses the page reads at once. The browser asks for them without waiting for the script. */
  data?: readonly string[] | undefined;
  /** The same key and default the provider has. */
  theme?: ThemeScriptOptions | undefined;
  /** Defaults to "en". */
  lang?: string | undefined;
  /** The id of the element the app is in. Defaults to "root". */
  rootId?: string | undefined;
  /** More for `<head>`, such as an icon. It is HTML and not changed. */
  head?: string | undefined;
}

export interface DrawnPage {
  html: string;
  /**
   * For the page's security policy: what to add to `script-src`, and to `style-src` when the styles are
   * in the page. Both may be empty. The page has no `style` attribute, so it needs nothing "unsafe".
   */
  hashes: { script: string; style: string };
}

/**
 * A policy such as `style-src 'self'` refuses every `style` attribute in markup, and allows a script to
 * set the same styles. This one runs as soon as the markup is read, so before the first paint, and
 * leaves each element as React expects to find it. Only React's development build, which compares the
 * text of the attribute, warns of a difference.
 */
const SET_STYLES =
  'for(const e of document.querySelectorAll("[data-pg-style]"))e.style.cssText=e.dataset.pgStyle,e.removeAttribute("data-pg-style")';
/** Written down, because a server may run in an engine that cannot work it out. A test does. */
const SET_STYLES_HASH = "'sha256-DkWVatrAhliPl5f66oaZw+osm8TB5dv4C73YvSCpL4g='";

/**
 * A form that is sent before the app's script has come would load another page, or under a policy of
 * `form-action 'none'` leave this one dead. Module scripts have run once this event comes, and from then on the
 * app answers for its forms.
 */
const HOLD_FORMS =
  '{const f=e=>e.preventDefault();addEventListener("submit",f);addEventListener("DOMContentLoaded",()=>removeEventListener("submit",f))}';

export interface StrictMarkup {
  /** The markup without a `style` attribute. */
  markup: string;
  /** Goes right after the element that holds the markup. Empty when there was no such attribute. */
  script: string;
  /** For `script-src` in the page's security policy. Empty when there is no script. */
  hash: string;
}

/**
 * For an app that draws its pages on a server of its own under `style-src 'self'`, which refuses the
 * `style` attributes that React writes. Give it what `renderToString` made. Widths of columns, among
 * others, are then right before the app's own script comes, and stay so.
 */
export function strictMarkup(rendered: string): StrictMarkup {
  const markup = withoutStyles(rendered);
  if (markup === rendered) return { markup, script: "", hash: "" };
  return { markup, script: `<script>${SET_STYLES}</script>`, hash: SET_STYLES_HASH };
}

/** React writes ">" in a value as "&gt;", so a tag ends at the first one. */
const withoutStyles = (markup: string) =>
  markup.replace(/<[a-z][^<>]*>/gi, (tag) => tag.replace(/ style="/, ' data-pg-style="'));

const escaped = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

/** The first address in a stylesheet that depends on where the stylesheet is. */
function relativeIn(css: string): string | undefined {
  for (const [, ...parts] of css.matchAll(/\burl\(\s*(?:"([^"]*)"|'([^']*)'|([^"')]*))\s*\)/gi)) {
    const address = parts.join("").trim();
    if (address !== "" && !/^(?:[/#]|[a-z][a-z0-9+.-]*:)/i.test(address)) return address;
  }
  return undefined;
}

async function hashOf(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return `'sha256-${btoa(String.fromCharCode(...new Uint8Array(digest)))}'`;
}

/**
 * Draws a page ahead, at build time, with its styles inside if it is given them. The first answer from
 * the server is then all a browser needs to paint the frame, and the script takes over what is there.
 */
export async function drawPage(options: PageOptions): Promise<DrawnPage> {
  const {
    app,
    title,
    css: given,
    stylesheets = [],
    scripts,
    data = [],
    theme,
    lang = "en",
    rootId = "root",
    head,
  } = options;
  // A browser reads every end of a line as "\n" before it works out the hash.
  const css = given?.replace(/\r\n?/g, "\n");
  if (css !== undefined && /<\/style/i.test(css))
    throw new Error("The stylesheet would end its own tag");
  const relative = relativeIn(css ?? "");
  if (relative) {
    // The page has another address than the stylesheet had.
    throw new Error(
      `Addresses in the styles have to start with a slash, and "${relative}" does not`,
    );
  }
  const { markup, script: setStyles, hash } = strictMarkup(renderToString(app));
  const script = themeScript(theme) + (markup.includes("<form") ? HOLD_FORMS : "");
  const [first, ...rest] = scripts.map(escaped);
  const lines = [
    `<!doctype html>`,
    `<html lang="${escaped(lang)}">`,
    `<head>`,
    `<meta charset="utf-8">`,
    `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`,
    `<title>${escaped(title)}</title>`,
    `<script>${script}</script>`,
    ...data.map((href) => `<link rel="preload" as="fetch" crossorigin href="${escaped(href)}">`),
    ...(css === undefined ? [] : [`<style>${css}</style>`]),
    ...stylesheets.map((href) => `<link rel="stylesheet" href="${escaped(href)}">`),
    ...(first ? [`<script type="module" crossorigin src="${first}"></script>`] : []),
    ...rest.map((href) => `<link rel="modulepreload" crossorigin href="${href}">`),
    ...(head ? [head] : []),
    `</head>`,
    // No space inside the root: React would take it for a difference.
    `<body><div id="${escaped(rootId)}">${markup}</div>${setStyles}</body>`,
    `</html>`,
  ];
  const hashes = {
    script: `${await hashOf(script)} ${hash}`.trim(),
    style: css === undefined ? "" : await hashOf(css),
  };
  return { html: `${lines.join("\n")}\n`, hashes };
}
