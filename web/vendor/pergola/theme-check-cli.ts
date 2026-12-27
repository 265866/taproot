#!/usr/bin/env bun
import { readFileSync } from "node:fs";
import { checkTheme } from "./theme-check";

const files = process.argv.slice(2).filter((argument) => !argument.startsWith("-"));
const verbose = process.argv.includes("--verbose");

if (files.length === 0) {
  console.error("Usage: pergola-theme-check <theme.css> [more.css] [--verbose]");
  process.exit(2);
}

let css: string;
try {
  css = files.map((file) => readFileSync(file, "utf8")).join("\n");
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(2);
}

const report = checkTheme(css);
const place = (mode: string | null) => (mode ? `${mode}: ` : "");
if (verbose) {
  for (const { mode, pair, ink, background, ratio, minimum } of report.measures) {
    console.log(
      `${mode.padEnd(6)}${ratio.toFixed(2).padStart(6)}:1  (min ${minimum})  ${ink} on ${background}  ${pair}`,
    );
  }
}
for (const { mode, message, rule } of report.warnings) {
  console.warn(`warning  ${place(mode)}${message}  [${rule}]`);
}
for (const { mode, message, rule } of report.errors) {
  console.error(`error    ${place(mode)}${message}  [${rule}]`);
}
if (report.ok) {
  console.log(`Theme passes: ${report.measures.length} pairs measured.`);
} else {
  process.exitCode = 1;
}
