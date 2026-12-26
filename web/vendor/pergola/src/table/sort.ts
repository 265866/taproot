import type { SortValue, TableColumn, TableSort } from "./DataTable";

type Key = number | bigint | { folded: string; exact: string } | null;

const PLAIN = /^[ -~]*$/;

/** A number inside text counts as a number, so "disk-9" comes before "disk-10". Only for lengths up to this. */
const DIGITS = 20;

/** Null for a blank. Text is compared without case or accents first, and exactly only on a tie. */
function toKey(value: SortValue): Key {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "string") {
    // Taking marks off is slow, and plain letters have none.
    const bare = PLAIN.test(value) ? value : value.normalize("NFKD").replace(/\p{M}/gu, "");
    const folded = bare.toLowerCase().replace(/\d+/g, (digits) => digits.padStart(DIGITS, "0"));
    return { folded, exact: value };
  }
  if (typeof value === "bigint") return value;
  const number = Number(value);
  return Number.isNaN(number) ? null : number;
}

const order = <Value extends string | number | bigint>(a: Value, b: Value): number =>
  a < b ? -1 : a > b ? 1 : 0;

function compare(a: NonNullable<Key>, b: NonNullable<Key>): number {
  if (typeof a === "object") {
    if (typeof b !== "object") return 1;
    return order(a.folded, b.folded) || order(a.exact, b.exact);
  }
  return typeof b === "object" ? -1 : order(a, b);
}

/**
 * Sorts rows the way the table does: blanks last in both directions, and equal rows keep order. It
 * compares without the browser's locale, so a server puts rows in the same order.
 */
export function sortRows<Row>(
  rows: readonly Row[],
  columns: readonly TableColumn<Row>[],
  sort: TableSort | null | undefined,
): readonly Row[] {
  const read = sort ? columns.find(({ id }) => id === sort.column)?.sortValue : undefined;
  if (!sort || !read) return rows;
  const turn = sort.direction === "asc" ? 1 : -1;
  return rows
    .map((row) => ({ row, key: toKey(read(row)) }))
    .sort((a, b) => {
      if (a.key === null || b.key === null) return Number(a.key === null) - Number(b.key === null);
      return turn * compare(a.key, b.key);
    })
    .map(({ row }) => row);
}
