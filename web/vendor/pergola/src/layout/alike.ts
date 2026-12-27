/** Deeper than any link is. What holds itself would otherwise never end. */
const DEEPEST = 9;

/**
 * Whether two values say the same, as far as that can be seen: plain records, lists, and elements of one kind
 * with the same props. A getter may say something else later, so it never does. For `memo`: most apps write
 * their links in the part that also has their data, so every answer brings new ones, nearly always the same.
 */
export function alike(a: unknown, b: unknown, depth = 0): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b || depth > DEEPEST) return false;
  const kind = Object.getPrototypeOf(a);
  if (kind !== Object.getPrototypeOf(b) || (kind !== Object.prototype && !Array.isArray(a)))
    return false;
  const [was, is] = [a as Record<string, unknown>, b as Record<string, unknown>];
  const isElement = "$$typeof" in is;
  // The rest of an element is only for React.
  const names = isElement ? ["type", "key", "props"] : Object.keys(is);
  if (!isElement && names.length !== Object.keys(was).length) return false;
  return names.every((name) => {
    // Each has to be there on both sides. What is missing reads the same as what holds nothing.
    const old = Object.getOwnPropertyDescriptor(was, name);
    const now = Object.getOwnPropertyDescriptor(is, name);
    return !!old && !!now && !old.get && !now.get && alike(old.value, now.value, depth + 1);
  });
}
