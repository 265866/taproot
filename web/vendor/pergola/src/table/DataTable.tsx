import {
  type CSSProperties,
  type FocusEvent,
  memo,
  type ReactElement,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { EmptyState } from "../content/EmptyState";
import { ErrorState } from "../content/ErrorState";
import { Skeleton } from "../content/Skeleton";
import { Button } from "../controls/Button";
import { isGiven } from "../controls/field";
import { NativeSelect } from "../controls/NativeSelect";
import { IconArrowDown, IconArrowUp, IconChevronRight, IconChevronsUpDown } from "../lib/icons";
import { keep } from "../lib/keep";
import { settleRows } from "../lib/settleRows";
import { useLabels } from "../provider/context";
import { Link } from "../provider/link";
import { useText } from "../provider/text";
import { columnTracks, firstGroupCell, type PlacedCell, placeOnCard, titleSpans } from "./layout";
import { sortRows } from "./sort";

/**
 * Written out, because a browser drops a table's own roles once CSS changes how its parts are
 * displayed, and every row here is a grid.
 */
const ROLE = {
  table: { role: "table" },
  rowgroup: { role: "rowgroup" },
  row: { role: "row" },
  columnheader: { role: "columnheader" },
  rowheader: { role: "rowheader" },
  cell: { role: "cell" },
} as const;

const CONTROLS =
  'a[href], button, input, select, textarea, [tabindex="0"], .pg-table-removed-text[tabindex]';

export interface TableSort {
  /** A column's id. */
  column: string;
  direction: "asc" | "desc";
}

/** Anything a column can sort by. Null, undefined, "" and NaN are blank, and always come last. */
export type SortValue = string | number | bigint | boolean | Date | null | undefined;

/** Where a cell goes when rows become cards. Lines fill from the top, and an unused line is skipped. */
export interface CardPlace {
  /** 1 is the top line. */
  line: 1 | 2 | 3 | 4 | 5 | 6;
  /** "full" takes the whole line. Defaults to "start". */
  side?: "start" | "end" | "full" | undefined;
  /** Writes the column's header before the value. Defaults to false. */
  label?: boolean | undefined;
}

export interface TableColumn<Row> {
  id: string;
  header: ReactNode;
  /** The header as plain text, for the sort menu and screen readers, when `header` is an element. */
  name?: string | undefined;
  cell: (row: Row) => ReactNode;
  /**
   * In front of the cell's content, such as an icon. In the first column it is outside the row's link, so
   * it is not part of the link's name.
   */
  before?: ((row: Row) => ReactNode) | undefined;
  /** A quieter line under the content, such as a note. It is outside the row's link too. */
  under?: ((row: Row) => ReactNode) | undefined;
  /**
   * "number" aligns to the end with even digits. "code" uses the code font. "muted" is for facts
   * that matter less. "actions" holds buttons and never cuts them. Defaults to "text".
   */
  kind?: "text" | "number" | "code" | "muted" | "actions" | undefined;
  /**
   * A length, a percentage or a share such as "2fr". Not a word such as "auto": rows are laid out
   * one by one, so a column cannot follow its content. It gives way when there is no room, except
   * for "actions". Columns without a width share what is left.
   */
  width?: string | undefined;
  /**
   * Wraps instead of cutting. Always so for "code", which is never cut. With such a column, cells
   * line up by their first line instead of their middle.
   */
  wrap?: boolean | undefined;
  /**
   * How long it stays as the table narrows. 1 never leaves. 2, 3 and 4 leave when the table is
   * under 600, 760 and 960px. A card shows them again. Defaults to 1.
   */
  priority?: 1 | 2 | 3 | 4 | undefined;
  /**
   * Where it goes on a card, or false to leave it out. Defaults to a labelled line of its own, and
   * for the first column to the top line, where it always stays.
   */
  card?: CardPlace | false | undefined;
  /** Makes the header sort. The value is the direction a first click gives. */
  sort?: "asc" | "desc" | undefined;
  /** What it sorts by. Needed with `sort`, unless the app sorts the rows itself. */
  sortValue?: ((row: Row) => SortValue) | undefined;
}

export interface TableGroup<Row> {
  id: string;
  title: ReactNode;
  count?: number | string | undefined;
  /** At the end of the group's line, or before its first value when there are `cells`. */
  end?: ReactNode | undefined;
  /** Values under the columns, by column id, such as a total. */
  cells?: Readonly<Record<string, ReactNode>> | undefined;
  rows: readonly Row[];
  /** Shown when the group has no rows. Without it an empty group shows only its line. */
  empty?: ReactNode | undefined;
  /** Folds it. The app keeps the state. */
  open?: boolean | undefined;
  onOpenChange?: ((open: boolean) => void) | undefined;
  /** A row after the last one, such as "Load more". */
  footer?: ReactNode | undefined;
}

/** What is special about one row. */
export interface TableRowState {
  /**
   * Makes the whole row one link. The first column holds a real anchor, so a middle click works,
   * and buttons in other cells still do their own thing. Do not put a link in the first column too.
   */
  href?: string | undefined;
  external?: boolean | undefined;
  /** The open or chosen row. */
  selected?: boolean | undefined;
  /** Matters less now. Its text keeps its contrast. */
  muted?: boolean | undefined;
  /** Just changed. A tint marks it until this turns false. */
  fresh?: boolean | undefined;
  /** Replaces the cells while the row is edited in place. The row keeps its key and its spot. */
  editor?: ReactNode | undefined;
  /** A full-width line under the cells, such as why an action was refused. */
  below?: ReactNode | undefined;
  /** The row was removed. Its cells give way to this text and Undo, until the app drops the row. */
  removed?: { text: ReactNode; onUndo?: (() => void) | undefined } | undefined;
}

export interface DataTableProps<Row> {
  /** Names the table. Not shown. */
  label: string;
  /**
   * Keep the same list between renders: outside the component, or in `useMemo` with what its cells
   * read. A row is drawn again only when what it holds, its state or this list has changed.
   */
  columns: readonly TableColumn<Row>[];
  /** Give `rows` or `groups`. Replace a row that changed. Never change one in place. */
  rows?: readonly Row[] | undefined;
  groups?: readonly TableGroup<Row>[] | undefined;
  /** The same for the same row, always. An edited row keeps its text because of it. */
  rowKey: (row: Row) => string;
  rowState?: ((row: Row) => TableRowState) | undefined;
  /** 36 or 28px. Defaults to "normal". */
  density?: "normal" | "compact" | undefined;
  /** The current sort. The app holds it, so it can live in the URL. */
  sort?: TableSort | null | undefined;
  onSortChange?: ((sort: TableSort) => void) | undefined;
  /** Makes each sort a link instead. */
  sortHref?: ((sort: TableSort) => string) | undefined;
  /** The rows come already sorted, from a server. Defaults to false. */
  presorted?: boolean | undefined;
  /**
   * Rows become cards when the table itself is narrower than this, in pixels. False keeps the table
   * and lets it scroll sideways, with an edge that shows there is more. Defaults to 560.
   */
  cardsBelow?: 480 | 560 | 640 | 720 | 960 | 1120 | false | undefined;
  /**
   * "fit" puts cards beside each other, as many as have 300px each. A row with a line `below` keeps the
   * whole width. Defaults to 1, one under the other.
   */
  cardColumns?: 1 | "fit" | undefined;
  /** Keeps the header in view under the page strip. Defaults to true. */
  stickyHeader?: boolean | undefined;
  /** The first read is running. Shows placeholder rows under the real header. */
  loading?: boolean | undefined;
  /** How many placeholder rows. Defaults to 5. */
  loadingRows?: number | undefined;
  /** Why the last read failed. Rows that are already here stay, marked as stale. */
  error?: string | null | undefined;
  onRetry?: (() => void) | undefined;
  stale?: boolean | undefined;
  /** A filter is on, so no rows means no match. */
  filtered?: boolean | undefined;
  /** Shown when there is nothing yet: an `EmptyState` with `look="line"`, or text. */
  empty?: ReactNode | undefined;
  /** Shown when a filter hides everything. Defaults to the "noMatch" label. */
  noMatch?: ReactNode | undefined;
  /** Under the last row, such as `LoadMore`. */
  footer?: ReactNode | undefined;
}

const nameOf = ({ name, header, id }: Pick<TableColumn<never>, "name" | "header" | "id">) =>
  name ?? (typeof header === "string" && header !== "" ? header : id);

/** What a header needs to know of its column. It takes any row's column, because it reads no row. */
type HeadColumn = Omit<TableColumn<never>, "cell" | "before" | "under" | "sortValue">;

/** What a press on the header asks for next. */
const nextSort = (
  { id, sort = "asc" }: HeadColumn,
  now: TableSort | null | undefined,
): TableSort => ({
  column: id,
  direction: now?.column === id ? (now.direction === "asc" ? "desc" : "asc") : sort,
});

interface HeadCellProps {
  column: HeadColumn;
  /** How the table is sorted by this column now. */
  direction: TableSort["direction"] | undefined;
  /** The address of the next sort. */
  href: string | undefined;
  onSort: ((column: HeadColumn) => void) | undefined;
}

const HeadCell = memo(function HeadCell({
  column,
  direction,
  href,
  onSort,
}: HeadCellProps): ReactElement {
  const text = useText();
  const wordsId = useId();
  const { header, kind = "text", priority } = column;
  const blank = header === null || header === undefined || header === "";
  const words = blank ? (
    <span id={wordsId} className="pg-sr-only">
      {text(nameOf(column))}
    </span>
  ) : (
    <span id={wordsId} className="pg-table-head-text">
      {text(header)}
    </span>
  );
  // Beside the words, not around them: cards hide it, and the words still name each cell.
  let control: ReactNode = null;
  if (column.sort && (onSort || href !== undefined)) {
    const Icon = direction
      ? direction === "asc"
        ? IconArrowUp
        : IconArrowDown
      : IconChevronsUpDown;
    const shared = {
      className: "pg-table-sort",
      "aria-labelledby": wordsId,
      children: <Icon size={12} />,
    };
    control =
      href === undefined ? (
        <button {...shared} type="button" onClick={() => onSort?.(column)} />
      ) : (
        <Link {...shared} href={href} scroll="keep" />
      );
  }
  return (
    <th
      {...ROLE.columnheader}
      scope="col"
      className="pg-table-head-cell"
      data-kind={kind}
      data-priority={priority}
      data-sorts={control ? "" : undefined}
      aria-label={text(nameOf(column))}
      aria-sort={direction ? (direction === "asc" ? "ascending" : "descending") : undefined}
    >
      {words}
      {control}
    </th>
  );
});

/** Sorting for cards, which have no header to press. It presses the hidden header's own control. */
const SortMenu = memo(function SortMenu({
  columns,
  sort,
  head,
}: {
  columns: readonly HeadColumn[];
  sort: TableSort | null | undefined;
  head: RefObject<HTMLTableRowElement | null>;
}): ReactElement {
  const labels = useLabels();
  const text = useText();
  const options = columns
    .filter((column) => column.sort)
    .map((column) => ({ value: column.id, label: text(nameOf(column)) }));
  const active = options.some(({ value }) => value === sort?.column) ? sort : null;
  const press = (id: string) => {
    const index = columns.findIndex((column) => column.id === id);
    head.current?.children[index]?.querySelector<HTMLElement>(".pg-table-sort")?.click();
  };
  return (
    <div className="pg-table-sort-menu">
      <NativeSelect
        label={labels.sortBy}
        prefix={active ? labels.sortBy : undefined}
        placeholder={labels.sortBy}
        value={active?.column ?? null}
        options={options}
        pick={press}
      />
      {active ? (
        <Button
          className="pg-table-direction"
          icon={
            active.direction === "asc" ? <IconArrowUp size={14} /> : <IconArrowDown size={14} />
          }
          onClick={() => press(active.column)}
        >
          {active.direction === "asc" ? labels.sortAscending : labels.sortDescending}
        </Button>
      ) : null}
    </div>
  );
});

/**
 * When a row swaps its cells for an editor or for Undo, or back, the control that had focus is
 * gone. Focus moves to the row's first control, unless something else took it. One watcher serves
 * every row, because only one of them can have focus.
 */
function useRowFocus() {
  const held = useRef<{ row: HTMLElement; mode: string | undefined } | null>(null);
  useLayoutEffect(() => {
    const { current: last } = held;
    if (!last) return;
    const { row } = last;
    const { mode } = row.dataset;
    const changed = last.mode !== mode;
    last.mode = mode;
    if (row.contains(document.activeElement)) return;
    held.current = null;
    if (!changed || document.activeElement !== document.body) return;
    for (const control of row.querySelectorAll<HTMLElement>(CONTROLS)) {
      // A control in a column that is hidden now does not take it.
      control.focus({ preventScroll: true });
      if (document.activeElement === control) return;
    }
  });
  const onFocus = useCallback((event: FocusEvent<HTMLElement>) => {
    let row: Element | null = event.target;
    while (row && row.parentElement !== event.currentTarget) row = row.parentElement;
    held.current = null;
    if (!(row instanceof HTMLElement) || !row.classList.contains("pg-table-row")) return;
    const { mode } = row.dataset;
    held.current = { row, mode };
  }, []);
  const onBlur = useCallback(() => {
    held.current = null;
  }, []);
  return { onFocus, onBlur };
}

function Removed({ text: words, onUndo }: NonNullable<TableRowState["removed"]>): ReactElement {
  const text = useText();
  const labels = useLabels();
  const wordsId = useId();
  return (
    <span className="pg-table-removed">
      <span id={wordsId} className="pg-table-removed-text" tabIndex={onUndo ? undefined : -1}>
        {text(words)}
      </span>
      {onUndo ? (
        <Button
          size="sm"
          variant="link"
          className="pg-table-undo"
          aria-describedby={wordsId}
          onClick={onUndo}
        >
          {labels.undo}
        </Button>
      ) : null}
    </span>
  );
}

interface RowProps<Row> {
  row: Row;
  state: TableRowState;
  columns: readonly TableColumn<Row>[];
  places: readonly PlacedCell[];
  /** Cells may be cut, so a plain string gets a tooltip. */
  cuts: boolean;
}

function TableRow<Row>({ row, state, columns, places, cuts }: RowProps<Row>): ReactElement {
  const text = useText();
  const labels = useLabels();
  const { href, external, selected, muted, fresh, editor, below, removed } = state;
  const isEdited = editor !== undefined && editor !== null && editor !== false;
  const mode = removed ? "removed" : isEdited ? "editor" : "cells";
  const current = selected ? "true" : undefined;
  const linked = mode === "cells" && href !== undefined;

  const linkTo = (address: string, words: ReactNode) => (
    <Link className="pg-table-link" href={address} external={external} aria-current={current}>
      {words}
      {external ? <span className="pg-sr-only"> {labels.newTab}</span> : null}
    </Link>
  );
  /**
   * For a column that may have something before or under its cells, both outside a link. The boxes are there
   * also without either, or what has focus in the cell would be made anew as one comes.
   */
  const around = (main: ReactNode, before: ReactNode, under: ReactNode) => (
    <div className="pg-table-stack" data-under={isGiven(under) ? "" : undefined}>
      {isGiven(before) ? <div className="pg-table-before">{text(before)}</div> : null}
      <div className="pg-table-main">{main}</div>
      {isGiven(under) ? <div className="pg-table-under">{text(under)}</div> : null}
    </div>
  );
  const hasBelow = below !== undefined && below !== null && below !== false;
  let wraps = false;

  let content: ReactNode;
  if (removed) {
    content = (
      <td key="removed" {...ROLE.cell} className="pg-table-wide" colSpan={columns.length}>
        <Removed {...removed} />
      </td>
    );
  } else if (isEdited) {
    content = (
      <td key="editor" {...ROLE.cell} className="pg-table-wide" colSpan={columns.length}>
        {editor}
      </td>
    );
  } else {
    content = columns.map((column, index) => {
      const { id, kind = "text", wrap, priority } = column;
      const place = places[index];
      const shown = text(column.cell(row));
      const plain = typeof shown === "string" || typeof shown === "number";
      const stacks = column.before !== undefined || column.under !== undefined;
      const [before, under] = stacks ? [column.before?.(row), column.under?.(row)] : [];
      const isEmpty = stacks && !isGiven(shown) && !isGiven(before) && !isGiven(under);
      if (wrap) wraps = true;
      const cell = {
        className: "pg-table-cell",
        "data-kind": kind,
        "data-wrap": wrap || undefined,
        "data-empty": isEmpty || undefined,
        "data-priority": priority,
        "data-line": place?.line,
        "data-side": place?.side,
        "data-label": place?.labelled ? text(nameOf(column)) : undefined,
        title: cuts && plain && !wrap && kind !== "code" ? String(shown) : undefined,
      };
      const main = index > 0 || href === undefined ? shown : linkTo(href, shown);
      const inside = stacks ? around(main, before, under) : main;
      return index > 0 ? (
        <td key={id} {...ROLE.cell} {...cell}>
          {inside}
        </td>
      ) : (
        <th key={id} {...ROLE.rowheader} {...cell} scope="row">
          {inside}
        </th>
      );
    });
  }

  const looks = {
    "data-selected": selected || undefined,
    "data-muted": muted || undefined,
    "data-fresh": fresh || undefined,
  };
  return (
    <>
      <tr
        {...ROLE.row}
        {...looks}
        className="pg-table-row"
        data-mode={mode}
        data-wrap={wraps || undefined}
        data-below={hasBelow || undefined}
        data-link={linked || undefined}
        aria-current={linked ? undefined : current}
      >
        {content}
      </tr>
      {hasBelow ? (
        <tr {...ROLE.row} {...looks} className="pg-table-below">
          <td {...ROLE.cell} className="pg-table-wide" colSpan={columns.length}>
            {text(below)}
          </td>
        </tr>
      ) : null}
    </>
  );
}

/** Every field of a row's state. The type makes sure that a new one is not forgotten here. */
const STATE = {
  href: true,
  external: true,
  selected: true,
  muted: true,
  fresh: true,
  editor: true,
  below: true,
  removed: true,
} satisfies Record<keyof TableRowState, true>;
const STATES = Object.keys(STATE) as (keyof TableRowState)[];

function alike(a: TableRowState, b: TableRowState): boolean {
  // A loop, because this runs for every row of every refresh and a callback would run for each field.
  for (const name of STATES) if (a[name] !== b[name]) return false;
  return true;
}

/** What the table drew last. React skips an element that it is given again. */
interface Drawn<Row> {
  columns: readonly TableColumn<Row>[] | null;
  sideways: boolean;
  rows: Map<string, { row: Row; state: TableRowState; element: ReactElement }>;
  /** All that was in the body, and the body around it. */
  list: readonly ReactNode[];
  body: ReactElement | null;
}

/** How many places hold something else than before. */
function countMoved(before: readonly ReactNode[], after: readonly ReactNode[]): number {
  let moved = Math.max(0, before.length - after.length);
  for (const [index, one] of after.entries()) if (one !== before[index]) moved += 1;
  return moved;
}

const nothingDrawn = <Row,>(): Drawn<Row> => ({
  columns: null,
  sideways: false,
  rows: new Map(),
  list: [],
  body: null,
});

function GroupRow<Row>({
  group,
  columns,
  places,
}: {
  group: TableGroup<Row>;
  columns: readonly TableColumn<Row>[];
  places: readonly PlacedCell[];
}): ReactElement {
  const text = useText();
  const { title, count, end, cells, open = true, onOpenChange } = group;
  const first = firstGroupCell(columns, cells);
  const words = (
    <>
      <span className="pg-table-group-text">{text(title)}</span>
      {count === undefined ? null : <span className="pg-table-group-count">{text(count)}</span>}
    </>
  );
  return (
    <tr
      {...ROLE.row}
      className="pg-table-group"
      data-cells={first > 0 || undefined}
      style={first > 0 ? (titleSpans(columns, first) as CSSProperties) : undefined}
    >
      <th
        {...ROLE.rowheader}
        scope="colgroup"
        colSpan={first > 0 ? first : columns.length}
        className="pg-table-group-title"
      >
        <span className="pg-table-group-line">
          {onOpenChange ? (
            <button
              type="button"
              className="pg-table-group-toggle"
              aria-expanded={open}
              onClick={() => onOpenChange(!open)}
            >
              <IconChevronRight size={14} />
              {words}
            </button>
          ) : (
            words
          )}
          {end ? <span className="pg-table-group-end">{text(end)}</span> : null}
        </span>
      </th>
      {first > 0
        ? columns.slice(first).map(({ id, kind = "text", priority }, index) => (
            <td
              key={id}
              {...ROLE.cell}
              className="pg-table-group-cell"
              data-kind={kind}
              data-priority={priority}
              data-side={places[first + index]?.side}
            >
              {text(cells?.[id])}
            </td>
          ))
        : null}
    </tr>
  );
}

/** A line across the table: what an empty group says, or its last row. */
function WideRow({ span, children }: { span: number; children: ReactNode }): ReactElement {
  return (
    <tr {...ROLE.row} className="pg-table-note">
      <td {...ROLE.cell} className="pg-table-wide" colSpan={span}>
        {children}
      </td>
    </tr>
  );
}

const PLACEHOLDER_WIDTHS = ["72%", "54%", "63%", "46%"];

function drawPlaceholders<Row>(
  count: number,
  columns: readonly TableColumn<Row>[],
  places: readonly PlacedCell[],
): ReactElement[] {
  return Array.from({ length: count }, (_, row) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: placeholders are identical and never move.
    // biome-ignore lint/a11y/noAriaHiddenOnFocusable: a placeholder row takes no focus.
    <tr key={`wait:${row}`} className="pg-table-row" data-mode="cells" aria-hidden="true">
      {columns.map(({ id, kind = "text", priority }, index) => (
        <td
          key={id}
          className="pg-table-cell"
          data-kind={kind}
          data-priority={priority}
          data-line={places[index]?.line}
          data-side={places[index]?.side}
        >
          {/* Called, not drawn as a part of its own: a page starts with one in every cell. */}
          {Skeleton({
            className: "pg-table-placeholder",
            width: PLACEHOLDER_WIDTHS[(row + index) % PLACEHOLDER_WIDTHS.length],
          })}
        </td>
      ))}
    </tr>
  ));
}

/** Says on which sides a table that scrolls sideways has more to show. */
function useSideways(on: boolean) {
  const view = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState<"start" | "end" | "start end" | undefined>();
  useEffect(() => {
    const element = view.current;
    if (!element || !on) return;
    const read = () => {
      const room = element.scrollWidth - element.clientWidth;
      // Negative when the page reads from right to left.
      const at = Math.abs(element.scrollLeft);
      if (room <= 1) setMore(undefined);
      else setMore(at <= 1 ? "end" : at >= room - 1 ? "start" : "start end");
    };
    read();
    element.addEventListener("scroll", read, { passive: true });
    const sizes = new ResizeObserver(read);
    sizes.observe(element);
    if (element.firstElementChild) sizes.observe(element.firstElementChild);
    return () => {
      element.removeEventListener("scroll", read);
      sizes.disconnect();
      setMore(undefined);
    };
  }, [on]);
  return { view, more };
}

const NO_STATE: TableRowState = {};
/** With fewer rows, letting some wait costs more than it saves. */
const LONG = 150;

/**
 * The one table. Every row is in the page once, so the browser's find reaches it and half-typed text
 * survives a refresh or a resize. It draws no frame: put it in a `Section`.
 */
export function DataTable<Row>({
  label,
  columns,
  rows,
  groups,
  rowKey,
  rowState,
  density = "normal",
  sort,
  onSortChange,
  sortHref,
  presorted = false,
  cardsBelow = 560,
  cardColumns = 1,
  stickyHeader = true,
  loading = false,
  loadingRows = 5,
  error,
  onRetry,
  stale = false,
  filtered = false,
  empty,
  noMatch,
  footer,
}: DataTableProps<Row>): ReactElement {
  const labels = useLabels();
  const text = useText();
  const head = useRef<HTMLTableRowElement>(null);
  const sideways = cardsBelow === false;
  const places = useMemo(() => placeOnCard(columns), [columns]);
  const tracks = useMemo(
    () => ({
      ...columnTracks(columns, sideways),
      "--pg-table-lines": Math.max(1, ...places.map(({ line }) => Number(line) || 0)),
    }),
    [columns, sideways, places],
  );
  const focus = useRowFocus();
  const { view, more } = useSideways(sideways);
  const hintId = useId();
  const name = text(label);

  // Written while drawing, which is safe: whatever is in it stands for exactly what it was made of.
  const [drawn] = useState<Drawn<Row>>(nothingDrawn);
  if (drawn.columns !== columns || drawn.sideways !== sideways) {
    Object.assign(drawn, nothingDrawn<Row>(), { columns, sideways });
  }
  const before = drawn.rows;
  drawn.rows = new Map();
  const arrange = (list: readonly Row[]) => (presorted ? list : sortRows(list, columns, sort));
  const draw = (list: readonly Row[]) =>
    arrange(list).map((row) => {
      const key = `row:${rowKey(row)}`;
      const state = rowState?.(row) ?? NO_STATE;
      const last = before.get(key);
      const isSame = last && alike(last.state, state) && Object.is(keep(last.row, row), last.row);
      const element = isSame ? (
        last.element
      ) : (
        <TableRow
          key={key}
          row={row}
          state={state}
          columns={columns}
          places={places}
          cuts={!sideways}
        />
      );
      drawn.rows.set(key, { row, state, element });
      return element;
    });

  const total = (groups ?? [{ rows: rows ?? [] }]).reduce((sum, part) => sum + part.rows.length, 0);
  // Rows out of view may wait: there are many, and each is made for one line, so its height is known
  // before it is drawn.
  const isLong =
    total > LONG &&
    !sideways &&
    columns.every(({ kind, wrap, under }) => !wrap && !under && kind !== "code");
  const failed = error !== null && error !== undefined;
  const waiting = total === 0 && loading && !failed;
  const showsGroups = total > 0 || (!failed && !waiting && !filtered && (groups?.length ?? 0) > 0);

  // The same elements as long as it waits, so an app that draws itself again meanwhile draws none of them.
  const placeholders = useMemo(
    () => (waiting ? drawPlaceholders(loadingRows, columns, places) : []),
    [waiting, loadingRows, columns, places],
  );

  // One flat list in one body: a row that moves to another group keeps its element, and so its text.
  let list: readonly ReactNode[] = [];
  if (waiting) {
    list = placeholders;
  } else if (groups && showsGroups) {
    list = groups.flatMap((group) => [
      <GroupRow key={`group:${group.id}`} group={group} columns={columns} places={places} />,
      ...(group.open === false ? [] : draw(group.rows)),
      group.open !== false && group.rows.length === 0 && group.empty ? (
        <WideRow key={`empty:${group.id}`} span={columns.length}>
          {text(group.empty)}
        </WideRow>
      ) : null,
      group.open !== false && group.footer ? (
        <WideRow key={`footer:${group.id}`} span={columns.length}>
          {group.footer}
        </WideRow>
      ) : null,
    ]);
  } else if (rows) {
    list = draw(rows);
  }
  const { list: old } = drawn;
  drawn.list = list;
  if (!drawn.body || countMoved(old, list) > 0) {
    drawn.body = (
      <tbody {...ROLE.rowgroup} {...focus} className="pg-table-body">
        {list}
      </tbody>
    );
  }

  let note: ReactNode = null;
  if (failed) {
    note = (
      <ErrorState
        look="line"
        error={error.trim() ? error : undefined}
        onRetry={onRetry}
        retrying={loading}
      />
    );
  } else if (total === 0 && !waiting && !showsGroups) {
    const given = filtered ? noMatch : empty;
    const words = filtered ? labels.noRowsMatch : labels.noRows;
    note =
      given === undefined || typeof given === "string" ? (
        <EmptyState look="line" kind={filtered ? "no-match" : "none"} title={given ?? words} />
      ) : (
        given
      );
  } else if (stale && total > 0) {
    note = <p className="pg-table-stale">{labels.stale}</p>;
  }

  // After a sort, a search or a first draw. An effect of the same commit is before any layout. It
  // compares with what was on screen, because React may draw twice for one change.
  const box = useRef<HTMLDivElement>(null);
  const shown = useRef<readonly ReactNode[]>([]);
  useLayoutEffect(() => {
    if (isLong && countMoved(shown.current, list) > LONG && box.current) settleRows(box.current);
    shown.current = list;
  });

  const sorts = Boolean(onSortChange || sortHref);
  const canSort = sorts && columns.some((column) => column.sort);
  // The app often writes this function anew, and that alone must not draw the header again.
  const latest = useRef({ sort, onSortChange });
  useLayoutEffect(() => {
    latest.current = { sort, onSortChange };
  });
  const onSort = useCallback((column: HeadColumn) => {
    const { sort: now, onSortChange: change } = latest.current;
    change?.(nextSort(column, now));
  }, []);
  const table = (
    <table {...ROLE.table} className="pg-table" style={tracks as CSSProperties}>
      <caption className="pg-sr-only">{name}</caption>
      <thead {...ROLE.rowgroup} className="pg-table-head" data-sticky={stickyHeader || undefined}>
        <tr {...ROLE.row} ref={head} className="pg-table-head-row">
          {columns.map((column) => (
            <HeadCell
              key={column.id}
              column={column}
              direction={sort?.column === column.id ? sort.direction : undefined}
              href={column.sort && sortHref ? sortHref(nextSort(column, sort)) : undefined}
              onSort={onSortChange ? onSort : undefined}
            />
          ))}
        </tr>
      </thead>
      {drawn.body}
    </table>
  );

  return (
    <div
      ref={box}
      className="pg-table-box"
      data-density={density}
      data-long={isLong || undefined}
      data-cards={sideways ? "never" : cardsBelow}
      data-card-columns={cardColumns === "fit" ? "fit" : undefined}
      data-stale={(total > 0 && (stale || failed)) || undefined}
      aria-busy={loading || undefined}
    >
      {waiting ? <span className="pg-sr-only">{labels.loading}</span> : null}
      {note && total > 0 ? <div className="pg-table-state">{note}</div> : null}
      <div className="pg-table-gauge">
        <div className="pg-table-view">
          {canSort && total > 0 && !sideways ? (
            <SortMenu columns={columns} sort={sort} head={head} />
          ) : null}
          {/* These two are there when the table does not scroll sideways too, or every row would be made
              anew when that changes. */}
          <div className={sideways ? "pg-table-sideways" : "pg-table-flat"} data-more={more}>
            {/* It is a Tab stop only while there is more to see. */}
            <div
              ref={view}
              className={sideways ? "pg-table-scroll" : "pg-table-flat"}
              {...(more ? { role: "group", tabIndex: 0, "aria-label": name } : {})}
              aria-describedby={more ? hintId : undefined}
            >
              {table}
            </div>
            {more ? (
              <p id={hintId} className="pg-table-hint">
                {labels.scrollForMore}
              </p>
            ) : null}
          </div>
        </div>
      </div>
      {note && total === 0 ? <div className="pg-table-state">{note}</div> : null}
      {footer ? <div className="pg-table-footer">{footer}</div> : null}
    </div>
  );
}
