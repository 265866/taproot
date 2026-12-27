/** Works out which of the library's styles an app needs, from what the app imports and writes. */

/** The library's files by path, such as "src/controls/Button.tsx", with their text. */
export type Files = ReadonlyMap<string, string>;

/** For the library's own files, which are all written in one way. */
const IMPORT = /(?:^|\n)\s*(?:import|export)\s+(?!type\b)([^;'"]*?)\s*from\s*["']([^"']+)["']/g;
/** What some builds fetch once it is needed, and others have from the start. The styles are the same. */
const LATE = "#late/";
/** The library as a module, in whatever way a file names it. */
const LIBRARY = /(["'`])pergola\1/;
/** What may stand between two words of code. */
const GAP = String.raw`(?:\s|/\*(?:[^*]|\*(?!/))*\*/|//.*)*`;
/** All of it at once, or under a name of its own. */
const WHOLE = new RegExp(
  String.raw`(?:\*${GAP}(?:as${GAP}[\w$]+${GAP})?from|\b(?:import|require)${GAP}\()${GAP}(["'\`])pergola\1`,
);
const CLASS = /\bpg-[\w-]+/g;
const OWN = /\bexport\s+(?:async\s+)?(?:function|const|class|let)\s+(\w+)/g;

const joined = (from: string, to: string): string => {
  const parts = from.split("/").slice(0, -1);
  for (const part of to.split("/")) {
    if (part === "..") parts.pop();
    else if (part !== ".") parts.push(part);
  }
  return parts.join("/");
};

const resolve = (files: Files, from: string, to: string): string | undefined =>
  to.startsWith(LATE)
    ? `src/late/whole/${to.slice(LATE.length)}.tsx`
    : ["", ".ts", ".tsx", "/index.ts"]
        .map((end) => joined(from, to) + end)
        .find((one) => files.has(one));

/** Every name between braces, as it is called where it comes from. Types load nothing. */
const namesIn = (clause: string): string[] =>
  (/\{([^}]*)\}/.exec(clause)?.[1] ?? "")
    .split(",")
    .map((name) => name.trim())
    .filter((name) => name !== "" && !name.startsWith("type "))
    .map((name) => name.split(/\s+as\s+/)[0] ?? name);

/** Every value the library exports, with the file that holds it. */
function homes(files: Files, file: string, found = new Map<string, string>()): Map<string, string> {
  const text = files.get(file) ?? "";
  for (const [, clause = "", to = ""] of text.matchAll(IMPORT)) {
    const next = resolve(files, file, to);
    if (!next || !text.includes(`export ${clause}`)) continue;
    if (clause.startsWith("*")) homes(files, next, found);
    else {
      const inside = homes(files, next);
      for (const name of namesIn(clause)) found.set(name, inside.get(name) ?? next);
    }
  }
  for (const [, name = ""] of text.matchAll(OWN)) found.set(name, file);
  return found;
}

/** The class names in every library file that the app may use, and in the app itself. */
export function classesFor(library: Files, app: Iterable<string>): Set<string> {
  const classes = new Set<string>();
  const reached = new Set<string>();
  const reach = (file: string) => {
    if (reached.has(file)) return;
    reached.add(file);
    const text = library.get(file) ?? "";
    for (const [name] of text.matchAll(CLASS)) classes.add(name);
    for (const [, , to = ""] of text.matchAll(IMPORT)) {
      const next = resolve(library, file, to);
      if (next) reach(next);
    }
  };
  const exported = homes(library, "index.ts");
  for (const text of app) {
    for (const [name] of text.matchAll(CLASS)) classes.add(name);
    if (!LIBRARY.test(text)) continue;
    if (WHOLE.test(text)) reach("index.ts");
    // Any mention counts, in a comment too. There are many ways to write an import, and a part without
    // its styles is worse than a few styles without their part.
    for (const [name] of text.matchAll(/[\w$]+/g)) {
      const home = exported.get(name);
      if (home) reach(home);
    }
  }
  return classes;
}

/** Splits at commas that are not inside brackets. */
function selectorsOf(prelude: string): string[] {
  const list = [""];
  let depth = 0;
  for (const letter of prelude) {
    if (letter === "(" || letter === "[") depth += 1;
    if (letter === ")" || letter === "]") depth -= 1;
    if (letter === "," && depth === 0) list.push("");
    else list[list.length - 1] += letter;
  }
  return list.map((selector) => selector.trim());
}

/** Whether every class a selector asks for is in use. Any one that `:is(…)` lists is enough. */
function applies(selector: string, classes: ReadonlySet<string>): boolean {
  const text = selector.replace(/\[[^\]]*\]/g, "");
  let bare = "";
  for (let at = 0; at < text.length; at += 1) {
    if (text[at] !== "(") {
      bare += text[at];
      continue;
    }
    const from = at + 1;
    for (let depth = 1; depth > 0 && at < text.length; ) {
      at += 1;
      if (text[at] === "(") depth += 1;
      if (text[at] === ")") depth -= 1;
    }
    // What `:not(…)` lists need not exist, and `:nth-child(…)` lists nothing.
    const choices = /:(?:is|where|has)$/.test(bare) ? selectorsOf(text.slice(from, at)) : [];
    if (choices.length > 0 && !choices.some((one) => applies(one, classes))) return false;
  }
  return [...bare.matchAll(/\.(pg-[\w-]+)/g)].every(([, name = ""]) => classes.has(name));
}

/** Leaves out each rule that can match nothing, and each block that is then empty. */
export function trimCss(css: string, classes: ReadonlySet<string>): string {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  let at = 0;
  const block = (inKeyframes: boolean): string => {
    let out = "";
    let from = at;
    while (at < text.length) {
      const letter = text[at];
      if (letter === '"' || letter === "'") {
        at += 1;
        while (at < text.length && text[at] !== letter) at += text[at] === "\\" ? 2 : 1;
      } else if (letter === ";") {
        out += `${text.slice(from, at + 1).trim()}\n`;
        from = at + 1;
      } else if (letter === "}") break;
      else if (letter === "{") {
        const prelude = text.slice(from, at).trim();
        at += 1;
        const isRule = !prelude.startsWith("@") && !inKeyframes;
        const body = block(/^@(?:-webkit-)?keyframes\b/.test(prelude));
        const kept = isRule
          ? selectorsOf(prelude).filter((selector) => applies(selector, classes))
          : [prelude];
        if (kept.length > 0 && body !== "") out += `${kept.join(",\n")} {\n${body}}\n`;
        from = at + 1;
      }
      at += 1;
    }
    const last = text.slice(from, at).trim();
    return last ? `${out}${last};\n` : out;
  };
  return block(false);
}

/** One stylesheet with the theme and what the app uses, in the order of styles.css. */
export function cssFor(library: Files, app: Iterable<string>): string {
  const whole = (file: string): string =>
    (library.get(file) ?? "").replace(/@import\s+["']([^"']+)["'];/g, (_, to: string) =>
      whole(joined(file, to)),
    );
  return trimCss(whole("styles.css"), classesFor(library, app));
}
