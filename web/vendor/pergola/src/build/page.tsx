import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { literal, type ThemeScriptOptions, themeScript } from "../theme/script";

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
  /**
   * The built scripts, the one that starts the app first. The others run before it, in this order and each by
   * itself, so list only what the first one imports, and React ahead of what needs it.
   */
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
  /** The same `collapsedKey` as the `AppShell` has. The page is then drawn as the reader left its sidebar. */
  sidebarKey?: string | undefined;
  /**
   * What the page says at its top when the first of `scripts` cannot be loaded, or throws before the app has
   * started, with a link that loads the page again. Defaults to English. False says nothing. Either way `<html>` then
   * has the attribute `data-pg-failed`.
   */
  loadFailed?: { text: string; reload: string } | false | undefined;
}

export interface DrawnPage {
  html: string;
  /**
   * For a page that the app's own build makes: `head` goes first in `<head>`, and `body` first in `<body>`. That
   * page brings its own title, styles and scripts, the first one at the address given in `scripts`.
   */
  parts: { head: string; body: string };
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
 * Whether React has taken over an element. It marks each one with properties of its own as it does, long after
 * the script has loaded if that waits for something. If React ever names them otherwise, forms stay held, and
 * those that the app answers for still work.
 */
const TAKEN = 'const o=e=>!!e&&Object.keys(e).some(k=>k.startsWith("__react"));';

/**
 * A form that is sent before React answers for it would load another page, with what is in it in the address, or
 * under a policy of `form-action 'none'` leave this one dead. So each form that the page came with is held until
 * then, and for good when the script fails.
 */
const HOLD_FORMS =
  'let s;addEventListener("DOMContentLoaded",()=>{s=new Set(document.forms)});addEventListener("submit",e=>{(s&&!s.has(e.target))||o(e.target)||e.preventDefault()});';

const LOOKS =
  "position:sticky;top:0;z-index:99;margin:0;padding:12px 16px;text-align:center;color:var(--pg-danger-text,#900);background:linear-gradient(var(--pg-danger-soft,#fdd),var(--pg-danger-soft,#fdd)),var(--pg-page,#fff)";

/**
 * Without its script the page looks ready and does nothing, so it has to say so. Styles that a script sets one by
 * one are allowed under any policy.
 */
const tellFailure = ({ text, reload }: { text: string; reload: string }) =>
  `const p=document.createElement("p"),a=document.createElement("a");p.setAttribute("role","alert");p.style.cssText=${literal(LOOKS)};a.href="";a.style.color="inherit";a.textContent=${literal(reload)};a.onclick=()=>{location.reload();return false};p.append(${literal(text)}+" ",a);document.body.prepend(p)`;

/**
 * Tells when the entry does not load, and when it or a file it needs throws before React has begun, or React
 * leaves the page empty. An error in a script that is no module is not the app's. The modules have all run, or
 * wait for something, once the page's content has loaded.
 */
const watchStart = (script: string, rootId: string, tell: string) =>
  `let d,l;const t=()=>{if(d)return;d=1;document.documentElement.dataset.pgFailed="";${tell}};addEventListener("DOMContentLoaded",()=>{l=1});addEventListener("error",e=>{const n=e.target;if(n!==window){n.tagName==="SCRIPT"&&n.getAttribute("src")===${literal(script)}&&t();return}if(!e.filename&&!e.error)return;const u=a=>a.split("#")[0];if([...document.scripts].some(x=>x.type!=="module"&&u(x.src||document.URL)===u(e.filename||"")))return;const c=()=>setTimeout(()=>{const r=document.getElementById(${literal(rootId)});o(r)&&r.firstChild||t()});l?c():addEventListener("DOMContentLoaded",c)},true);`;

/** The server cannot know that this reader folded the sidebar, and the page would jump once the script does. */
const foldSidebar = (key: string) =>
  `try{const s=document.querySelector('.pg-shell[data-layout="sidebar"]'),v=localStorage.getItem(${literal(key)});if(v==="true")s.dataset.collapsed=v;else if(v)delete s.dataset.collapsed}catch(e){}`;

/**
 * What `AppShell` and `Tabs` say to the whole page, which has to be right before their script comes. In a script,
 * because a page that the app's own build makes has a tag of its own.
 */
function tellPage(markup: string, rootId: string): string {
  const shell = /<[^>]* class="pg-shell"[^>]*>/.exec(markup)?.[0] ?? "";
  const says: [name: string, value: string][] = [];
  if (shell.includes('data-layout="topbar"')) says.push(["Top", ""]);
  const below = /data-phone-below="(\d+)"/.exec(shell)?.[1];
  if (below && shell.includes('data-phone-nav="bar"')) says.push(["Bar", below]);
  if (/ class="pg-tabs"[^>]* data-sticky=/.test(markup)) says.push(["Tabs", ""]);
  if (says.length === 0) return "";
  const sets = says.map(([name, value]) => `h.pg${name}="${value}"`).join(";");
  return `{const h=document.documentElement.dataset;${sets};${TAKE_BACK(rootId)}}`;
}

/**
 * Whoever takes the page over says these for itself. When what was drawn is replaced by something else, because the
 * app failed as it took over, nobody does. Only what the page and these parts are in is watched, not all that changes
 * in them, and it keeps none of them.
 */
const TAKE_BACK = (rootId: string) =>
  `const f=c=>document.querySelector(c),q=[".pg-shell",".pg-tabs[data-sticky]"],m=new MutationObserver(()=>{if(!f(q[0])){delete h.pgTop;delete h.pgBar}if(!f(q[1]))delete h.pgTabs});for(const c of q)if(f(c))m.observe(f(c).parentNode,{childList:true});m.observe(document.getElementById(${literal(rootId)}),{childList:true})`;

/**
 * The first date a page writes takes long, in one piece. A page that waits for its data, and will say when that
 * was read, has the time for it while its scripts are on their way.
 */
const READY_DATES = "window.requestIdleCallback?.(()=>new Intl.DateTimeFormat().format());";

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
    sidebarKey = "pergola.sidebar",
    loadFailed = { text: "This page did not load completely.", reload: "Reload" },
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
  const rendered = renderToString(app);
  const markup = withoutStyles(rendered);
  const [entry] = scripts;
  const start =
    entry === undefined
      ? ""
      : `{${TAKEN}${markup.includes("<form") ? HOLD_FORMS : ""}${watchStart(entry, rootId, loadFailed ? tellFailure(loadFailed) : "")}}`;
  const script = themeScript(theme) + start + (markup.includes('"pg-updated') ? READY_DATES : "");
  const finish = [
    markup === rendered ? "" : SET_STYLES,
    markup.includes('data-layout="sidebar"') ? foldSidebar(sidebarKey) : "",
    tellPage(markup, rootId),
  ]
    .filter(Boolean)
    .join(";");
  // No space inside the root: React would take it for a difference.
  const root = `<div id="${escaped(rootId)}">${markup}</div>`;
  const parts = {
    head: `<script>${script}</script>`,
    body: finish ? `${root}<script>${finish}</script>` : root,
  };
  const [first, ...rest] = scripts.map(escaped);
  const lines = [
    `<!doctype html>`,
    `<html lang="${escaped(lang)}">`,
    `<head>`,
    `<meta charset="utf-8">`,
    `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`,
    `<title>${escaped(title)}</title>`,
    parts.head,
    ...data.map((href) => `<link rel="preload" as="fetch" crossorigin href="${escaped(href)}">`),
    ...(css === undefined ? [] : [`<style>${css}</style>`]),
    ...stylesheets.map((href) => `<link rel="stylesheet" href="${escaped(href)}">`),
    // The browser runs each of them in a turn of its own, and takes input between two. In one script, or as
    // imports of the first, they would be one long turn.
    ...[...rest, ...(first ? [first] : [])].map(
      (src) => `<script type="module" crossorigin src="${src}"></script>`,
    ),
    ...(head ? [head] : []),
    `</head>`,
    `<body>${parts.body}</body>`,
    `</html>`,
  ];
  const hashes = {
    script: (await Promise.all([script, finish].filter(Boolean).map(hashOf))).join(" "),
    style: css === undefined ? "" : await hashOf(css),
  };
  return { html: `${lines.join("\n")}\n`, parts, hashes };
}
