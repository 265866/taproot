/** Deeper data counts as new. Data that holds itself would otherwise never end. */
const DEEPEST = 10;

/**
 * Whether a value is a plain record or an array as JSON makes them: every property has a name or a place, is
 * listed, and holds its value. Anything else may differ in a way that a comparison does not see.
 */
function isPlain(value: object): boolean {
  const isList = Array.isArray(value);
  if (Object.getPrototypeOf(value) !== (isList ? Array.prototype : Object.prototype)) return false;
  if (Object.getOwnPropertySymbols(value).length > 0) return false;
  const listed = Object.keys(value);
  const count = listed.length;
  // An array also has its length, which is not listed. Places come before names, so with a hole in it or
  // a name on it, the last one is not the last place.
  if (Object.getOwnPropertyNames(value).length !== (isList ? count + 1 : count)) return false;
  if (isList && (value.length !== count || (count > 0 && listed[count - 1] !== `${count - 1}`))) {
    return false;
  }
  for (const name of listed) {
    if (Object.getOwnPropertyDescriptor(value, name)?.get) return false;
  }
  return true;
}

const isDate = (value: object): value is Date =>
  Object.getPrototypeOf(value) === Date.prototype && Reflect.ownKeys(value).length === 0;

/**
 * `next`, holding the parts of `before` that read the same, and `before` itself when all of it does.
 * So an answer that says nothing new changes nothing, and one new row is one new object. It looks
 * into plain records, arrays and dates. Anything else is taken as it came, and is the same only when it
 * is the very same. Neither argument is changed.
 */
export function keep<Value>(before: unknown, next: Value, depth?: number): Value;
export function keep(before: unknown, next: unknown, depth = 0): unknown {
  if (Object.is(before, next)) return before;
  if (typeof before !== "object" || typeof next !== "object") return next;
  if (before === null || next === null || depth > DEEPEST) return next;
  if (isDate(next)) return isDate(before) && +before === +next ? before : next;
  if (Array.isArray(before) !== Array.isArray(next) || "$$typeof" in next) return next;
  if (!isPlain(before) || !isPlain(next)) return next;
  if (Array.isArray(before) && Array.isArray(next)) return keepList(before, next, depth + 1);
  const [was, is] = [before as Record<string, unknown>, next as Record<string, unknown>];
  const names = Object.keys(is);
  let same = names.length === Object.keys(was).length;
  let copy: Record<string, unknown> | null = null;
  for (const name of names) {
    // Writing to this name would change what the copy is.
    if (name === "__proto__") return next;
    const value = keep(was[name], is[name], depth + 1);
    if (!Object.is(value, was[name]) || (value === undefined && !(name in was))) same = false;
    if (!Object.is(value, is[name])) {
      copy ??= { ...is };
      copy[name] = value;
    }
  }
  return same ? before : (copy ?? next);
}

/** Rows that came or went at the start move all the others, so those are compared by the end too. */
function keepList(before: readonly unknown[], next: readonly unknown[], depth: number): unknown {
  const moved = before.length - next.length;
  let same = moved === 0;
  let shift = 0;
  let copy: unknown[] | null = null;
  for (let index = 0; index < next.length; index += 1) {
    let was = before[index + shift];
    let value = keep(was, next[index], depth);
    if (!Object.is(value, was) && moved !== 0 && shift === 0) {
      const other = before[index + moved];
      const found = keep(other, next[index], depth);
      if (found === other && other !== undefined) {
        shift = moved;
        was = other;
        value = found;
      }
    }
    if (!Object.is(value, was)) same = false;
    if (!Object.is(value, next[index])) {
      copy ??= [...next];
      copy[index] = value;
    }
  }
  return same ? before : (copy ?? next);
}
