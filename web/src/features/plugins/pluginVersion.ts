/** Versions as the server reads them (`internal/pluginstore/version.go`), so both agree on an update. */

const normalize = (version: string): string => {
  const trimmed = version.trim();
  return trimmed.length > 1 ? trimmed.replace(/^v/i, '') : trimmed;
};

const MAX_SEGMENT = 2n ** 63n - 1n;
const segments = (version: string): bigint[] | null => {
  const parts = version.split('.');
  if (!parts.every((part) => /^\+?\d+$/.test(part))) return null;
  const numbers = parts.map((part) => BigInt(part.replace('+', '')));
  return numbers.every((number) => number <= MAX_SEGMENT) ? numbers : null;
};

/** Below 0 when `left` is older. Null when the two are not dotted numbers and differ. */
export function comparePluginVersions(left: string, right: string): number | null {
  const [a, b] = [normalize(left), normalize(right)];
  if (a === b) return 0;
  const [numbersA, numbersB] = [segments(a), segments(b)];
  if (!numbersA || !numbersB) return null;
  for (let i = 0; i < Math.max(numbersA.length, numbersB.length); i += 1) {
    const [x, y] = [numbersA[i] ?? 0n, numbersB[i] ?? 0n];
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

export const isSamePluginVersion = (left: string, right: string): boolean =>
  comparePluginVersions(left, right) === 0;
