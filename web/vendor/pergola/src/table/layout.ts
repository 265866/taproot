import type { TableColumn, TableGroup } from "./DataTable";

/** Columns of priority 4 leave first. Level 4 shows every column, and level 1 only the first kind. */
const LEVELS = [4, 3, 2, 1] as const;

type AnyColumn = Pick<TableColumn<never>, "kind" | "width" | "wrap" | "priority" | "card">;

const stays = (column: AnyColumn, level: number) => (column.priority ?? 1) <= level;

const isShare = (width: string | undefined) => width === undefined || width.endsWith("fr");

/**
 * One column of the grid. Every row is a grid of its own, so no track may depend on content. Columns with a
 * length give way before one with a share has no room.
 */
function track({ kind, width = "1fr" }: AnyColumn): string {
  if (isShare(width)) return `minmax(72px, ${width})`;
  return kind === "actions" ? width : `minmax(0, ${width})`;
}

/** The same for a table that scrolls sideways. There all rows share one grid, so content counts. */
function wideTrack({ width, wrap }: AnyColumn): string {
  if (wrap) return width ?? "minmax(24ch, 1fr)";
  return `minmax(max-content, ${width ?? "1fr"})`;
}

/** The columns at each level, as custom properties. The stylesheet picks one by the table's width. */
export function columnTracks(
  columns: readonly AnyColumn[],
  sideways: boolean,
): Record<string, string> {
  const tracks: Record<string, string> = {};
  for (const level of LEVELS) {
    const shown = columns.filter((column) => stays(column, level));
    const fills = shown.some(({ width }) => isShare(width));
    tracks[`--pg-table-columns-${level}`] = shown
      .map((column, index) => {
        if (sideways) return wideTrack(column);
        // With a width on every column, the first one takes what is left over.
        return track(!fills && index === 0 ? {} : column);
      })
      .join(" ");
  }
  return tracks;
}

/** Where a group's own values start: the first column after the title that has one. */
export function firstGroupCell(
  columns: readonly { id: string }[],
  cells: TableGroup<never>["cells"],
): number {
  if (!cells) return -1;
  return columns.findIndex(({ id }, index) => index > 0 && cells[id] !== undefined);
}

/** How many columns a group's title covers at each level, up to the column at `end`. */
export function titleSpans(columns: readonly AnyColumn[], end: number): Record<string, number> {
  const before = columns.slice(0, end);
  return Object.fromEntries(
    LEVELS.map((level) => [
      `--pg-table-span-${level}`,
      Math.max(1, before.filter((column) => stays(column, level)).length),
    ]),
  );
}

export interface PlacedCell {
  line: number | "none";
  side: "start" | "end" | "full";
  labelled: boolean;
}

/**
 * Where each column goes on a card. Lines are numbered again without gaps. A column that asks for a
 * taken place gets a line of its own, after the others, so nothing ever overlaps.
 */
export function placeOnCard(columns: readonly AnyColumn[]): readonly PlacedCell[] {
  const taken = new Map<number, Set<PlacedCell["side"]>>();
  const wanted = columns.map(({ card }, index) => {
    // The first column names the row and holds its link, so it is always there.
    const place = index === 0 ? card || { line: 1 as const } : card;
    if (!place) return null;
    const { line, side = "start" } = place;
    const sides = taken.get(line) ?? new Set();
    if (sides.has(side) || sides.has("full") || (side === "full" && sides.size > 0)) return null;
    taken.set(line, sides.add(side));
    return { line, side };
  });
  const lines = [...taken.keys()].sort((a, b) => a - b);
  let next = lines.length;
  return columns.map(({ card }, index) => {
    if (card === false && index > 0) return { line: "none", side: "full", labelled: false };
    const place = wanted[index];
    const labelled = card ? (card.label ?? false) : index > 0;
    if (!place) {
      next += 1;
      return { line: next, side: "full", labelled };
    }
    const alone = place.side === "start" && !taken.get(place.line)?.has("end");
    return {
      line: lines.indexOf(place.line) + 1,
      side: alone ? "full" : place.side,
      labelled,
    };
  });
}
