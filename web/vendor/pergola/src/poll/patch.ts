import { keep } from "../lib/keep";

/** The part of JSON Patch (RFC 6902) that says what changed: no moves, copies or tests. */
export type PatchStep =
  { op: "add" | "replace"; path: string; value: unknown } | { op: "remove"; path: string };

type Json = Record<string, unknown>;

// No `replaceAll`: apps compile this source with the library of ES2020.
const toToken = (name: string) => name.replace(/~/g, "~0").replace(/\//g, "~1");
const toName = (name: string) => name.replace(/~1/g, "/").replace(/~0/g, "~");
// biome-ignore lint/suspicious/noPrototypeBuiltins: `Object.hasOwn` came after ES2020.
const has = (value: Json, name: string) => Object.prototype.hasOwnProperty.call(value, name);
const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The steps from one piece of JSON to another. Rows that came or went at either end are single steps. */
export function toPatch(before: unknown, after: unknown): PatchStep[] {
  const steps: PatchStep[] = [];
  const visit = (was: unknown, is: unknown, path: string): void => {
    if (keep(was, is) === was) return;
    if (Array.isArray(was) && Array.isArray(is)) {
      visitList(was, is, path);
      return;
    }
    if (!isObject(was) || !isObject(is)) {
      steps.push({ op: "replace", path, value: is });
      return;
    }
    for (const name of Object.keys(was)) {
      if (!has(is, name)) steps.push({ op: "remove", path: `${path}/${toToken(name)}` });
    }
    for (const [name, value] of Object.entries(is)) {
      const at = `${path}/${toToken(name)}`;
      if (has(was, name)) visit(was[name], value, at);
      else steps.push({ op: "add", path: at, value });
    }
  };
  const visitList = (was: readonly unknown[], is: readonly unknown[], path: string): void => {
    const shared = Math.min(was.length, is.length);
    const alike = (a: number, b: number) => keep(was[a], is[b]) === was[a];
    let start = 0;
    while (start < shared && alike(start, start)) start += 1;
    let end = 0;
    while (end < shared - start && alike(was.length - 1 - end, is.length - 1 - end)) end += 1;
    const [oldEnd, newEnd] = [was.length - end, is.length - end];
    for (let index = start; index < Math.min(oldEnd, newEnd); index += 1) {
      visit(was[index], is[index], `${path}/${index}`);
    }
    for (let index = oldEnd - 1; index >= newEnd; index -= 1) {
      steps.push({ op: "remove", path: `${path}/${index}` });
    }
    for (let index = oldEnd; index < newEnd; index += 1) {
      steps.push({ op: "add", path: `${path}/${index}`, value: is[index] });
    }
  };
  visit(before, after, "");
  return steps;
}

/**
 * Follows the steps without changing `data`: what no step names stays the same object. The steps come
 * from a server, so anything that is not exactly a step throws, and then all of the data is read.
 */
export function applyPatch(data: unknown, steps: readonly PatchStep[]): unknown {
  if (!Array.isArray(steps)) throw new Error("steps");
  return steps.reduce((now, step) => follow(now, step, namesOf(step)), data);
}

/** The names on the way to what a step changes: none for the whole. */
function namesOf(step: unknown): string[] {
  if (!isObject(step)) throw new Error("step");
  const { op, path } = step;
  const isKnown = op === "remove" || ((op === "add" || op === "replace") && "value" in step);
  // The empty path is the whole. Any other begins with a slash, and has a tilde only for "~" and "/".
  if (!isKnown || typeof path !== "string" || !/^(?:\/(?:[^~]|~[01])*)?$/.test(path)) {
    throw new Error("step");
  }
  return path.split("/").slice(1).map(toName);
}

function follow(data: unknown, step: PatchStep, [name, ...rest]: readonly string[]): unknown {
  if (name === undefined) {
    if (step.op === "remove") throw new Error("step");
    return step.value;
  }
  const isLast = rest.length === 0;
  if (Array.isArray(data)) {
    const index = Number(name);
    const isNew = isLast && step.op === "add";
    // Only "0" and "12", and none of the other ways to write them.
    if (!/^(?:0|[1-9]\d*)$/.test(name) || index >= data.length + (isNew ? 1 : 0)) {
      throw new Error("step");
    }
    const copy = [...data];
    if (!isLast) copy[index] = follow(copy[index], step, rest);
    else if (step.op === "add") copy.splice(index, 0, step.value);
    else if (step.op === "remove") copy.splice(index, 1);
    else copy[index] = step.value;
    return copy;
  }
  const isThere = isObject(data) && has(data, name);
  // Writing to `__proto__` would change what the copy is.
  if (!isObject(data) || name === "__proto__" || (!isThere && !(isLast && step.op === "add"))) {
    throw new Error("step");
  }
  const copy: Json = { ...data };
  if (!isLast) copy[name] = follow(copy[name], step, rest);
  else if (step.op === "remove") delete copy[name];
  else copy[name] = step.value;
  return copy;
}
