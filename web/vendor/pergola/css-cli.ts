#!/usr/bin/env bun
import { readdir, stat } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { cssFor } from "./src/build/css";

const HELP = `Writes the part of Pergola's styles that an app uses.

  pergola-css <folder or file>... --out <file> [--check]

It reads the app's files for what they import from "pergola" and for "pg-" classes. Import the file it
writes instead of "pergola/styles.css", and run it before each build. With --check it writes nothing,
and fails when the file is out of date.`;

const READ = /\.(?:[cm]?[jt]sx?|html?|css|vue|svelte|astro|mdx?|rs|py|go|rb|php)$/;
const SKIPPED = new Set(["node_modules", ".git", "dist", "build", "target"]);

/** The library itself, which may be a copy among the app's own files. */
const HERE = import.meta.dir;

async function read(path: string, skip: readonly string[] = []): Promise<[string, string][]> {
  if (!(await stat(path)).isDirectory()) return [[path, await Bun.file(path).text()]];
  const found: [string, string][] = [];
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const inside = join(path, entry.name);
    if (skip.includes(inside) || SKIPPED.has(entry.name)) continue;
    if (entry.isDirectory() || READ.test(entry.name)) found.push(...(await read(inside, skip)));
  }
  return found;
}

function readWords() {
  try {
    const { values, positionals } = parseArgs({
      allowPositionals: true,
      options: { out: { type: "string" }, check: { type: "boolean", default: false } },
    });
    if (values.out && positionals.length > 0) {
      return { out: values.out, isCheck: values.check, sources: positionals };
    }
  } catch (error) {
    console.error(`${error instanceof Error ? error.message : error}\n`);
  }
  console.error(HELP);
  process.exit(2);
}
const { out, isCheck, sources } = readWords();

const own = join(HERE, "src");
const roots = ["index.ts", "styles.css", "layers.css", "theme.css", "base.css"];
const library = new Map<string, string>(
  (await Promise.all([own, ...roots.map((name) => join(HERE, name))].map((one) => read(one))))
    .flat()
    .map(([path, text]) => [relative(HERE, path).replaceAll("\\", "/"), text]),
);
const target = resolve(out);
const app = (await Promise.all(sources.map((one) => read(resolve(one), [target, HERE])))).flat();
const css = `/* Written by pergola-css. */\n${cssFor(
  library,
  app.map(([, text]) => text),
)}`;
const file = Bun.file(target);
const same = (await file.exists()) && (await file.text()) === css;
if (isCheck) {
  if (!same) console.error(`${out} is out of date. Run pergola-css again.`);
  process.exit(same ? 0 : 1);
}
if (!same) await Bun.write(target, css);
console.log(
  `${out}: ${(css.length / 1024).toFixed(0)} KB of styles, before the build shrinks them.`,
);
