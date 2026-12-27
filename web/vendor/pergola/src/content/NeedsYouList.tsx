import {
  type ReactElement,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button } from "../controls/Button";
import { type ConfirmOptions, confirm } from "../controls/ConfirmDialog";
import { LinkButton } from "../controls/LinkButton";
import { RelativeTime } from "../hooks/RelativeTime";
import { IconAlert, IconCheckCircle, IconChevronDown, IconCircleX, IconClock } from "../lib/icons";
import type { Moment, Tone } from "../lib/types";
import { PergolaContext, useLabels } from "../provider/context";
import { useText } from "../provider/text";
import { useNow } from "../provider/useClock";
import { CodeText } from "./CodeText";
import { Section } from "./Section";
import { SEVERITY_TONE, type Severity, SeverityTag } from "./SeverityTag";
import { Skeleton } from "./Skeleton";

export type NeedsYouAction =
  /** Opens a page. */
  | {
      label: string;
      /** Used on phones. */
      shortLabel?: string | undefined;
      href: string;
      external?: boolean | undefined;
    }
  /** Runs something. The text it resolves to is shown as the result: "Backed up". */
  | {
      label: string;
      shortLabel?: string | undefined;
      run: () => Promise<string>;
      confirm?: ConfirmOptions | undefined;
    }
  /** Nothing to press, only what to do. */
  | { note: string };

export interface NeedsYouItem {
  /** Stays the same across refreshes, so focus and results stay with it. */
  id: string;
  /** Leave it out where nothing is more urgent than the rest. There is no tag then. */
  severity?: Severity | undefined;
  /** Where it comes from: "Backups". */
  category?: string | undefined;
  /** Since when. */
  since?: Moment | null | undefined;
  title: string;
  detail?: ReactNode | undefined;
  /** An id or a serial number. Never shortened. */
  code?: string | undefined;
  icon?: ReactNode | undefined;
  action?: NeedsYouAction | undefined;
}

/** What each item's action is doing. Keep it above the list, so a result outlives its item. */
export interface NeedsYouRuns {
  /** Starts an item's action, once. */
  start: (item: NeedsYouItem) => void;
  get: (id: string) => NeedsYouRun | undefined;
  /**
   * Runs that worked in the last ten minutes, newest first. The list shows those whose item has
   * gone.
   */
  finished: readonly NeedsYouRun[];
  /** Runs that have not ended, and those that failed in the last ten minutes. Their items stay in the list. */
  open: readonly NeedsYouRun[];
}

export interface NeedsYouRun {
  id: string;
  title: string;
  /** What it runs for, in case the app drops that before it has ended. */
  item?: NeedsYouItem | undefined;
  state: "running" | "done" | "failed";
  /** The result, or why it failed. */
  text: string;
  at: number;
}

const toneOf = (severity: Severity | undefined): Tone =>
  severity === undefined ? "neutral" : SEVERITY_TONE[severity];

const LASTS = 10 * 60 * 1000;

const isRecent = (run: NeedsYouRun, now: number) => now - run.at < LASTS;
const isFresh = (run: NeedsYouRun, now: number) => run.state !== "done" || isRecent(run, now);

export function useNeedsYouRuns(): NeedsYouRuns {
  const { clock } = useContext(PergolaContext);
  const labels = useLabels();
  const [runs, setRuns] = useState<ReadonlyMap<string, NeedsYouRun>>(() => new Map());
  // Only what has ended grows old. Once it has, the clock has nothing to do here.
  const ages = [...runs.values()].some(
    (run) => run.state === "done" || (run.state === "failed" && isRecent(run, clock.get())),
  );
  const now = useNow(ages ? 30_000 : Number.POSITIVE_INFINITY);
  useEffect(() => {
    setRuns((all) => {
      const left = [...all].filter(([, run]) => isFresh(run, now));
      return left.length === all.size ? all : new Map(left);
    });
  }, [now]);
  // Also holds an item whose question is still open, which has no run yet.
  const started = useRef(new Set<string>());

  const start = useCallback(
    (item: NeedsYouItem) => {
      const { id, title, action } = item;
      if (!action || !("run" in action) || started.current.has(id)) return;
      const record = (state: NeedsYouRun["state"], text: string) => {
        const run = { id, title, item, state, text, at: clock.get() };
        setRuns((all) => new Map(all).set(id, run));
      };
      const work = async () => {
        try {
          if (action.confirm && !(await confirm(action.confirm))) return;
          record("running", "");
          record("done", (await action.run()).trim() || labels.done);
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error ?? "");
          record("failed", reason.trim() || labels.actionFailed);
        }
      };
      started.current.add(id);
      void work().finally(() => started.current.delete(id));
    },
    [clock, labels],
  );

  return useMemo(() => {
    return {
      start,
      get: (id) => {
        const run = runs.get(id);
        return run && isFresh(run, now) ? run : undefined;
      },
      finished: [...runs.values()]
        .filter((run) => run.state === "done" && isFresh(run, now))
        .sort((a, b) => b.at - a.at),
      open: [...runs.values()].filter(
        (run) => run.state === "running" || (run.state === "failed" && isRecent(run, now)),
      ),
    };
  }, [start, runs, now]);
}

export interface NeedsYouListProps {
  /** Worst first. The list keeps the order it is given. */
  items: readonly NeedsYouItem[];
  /** From `useNeedsYouRuns()` in the page. Without it the list keeps its own. */
  runs?: NeedsYouRuns | undefined;
  /** Defaults to the "needsYou" label. */
  title?: string | undefined;
  /** The calm line when nothing is waiting. Null hides the whole list instead. */
  empty?: string | null | undefined;
  /** Shows this many, then "+3 more". */
  limit?: number | undefined;
  /** Beyond this many milliseconds the age of an item is a date. Defaults to 7 days. */
  dateAfter?: number | false | undefined;
  loading?: boolean | undefined;
  error?: string | null | undefined;
  onRetry?: (() => void) | undefined;
  stale?: boolean | undefined;
}

const TONE_ICON: Readonly<Record<Tone, ReactNode>> = {
  danger: <IconCircleX size={17} />,
  warning: <IconAlert size={17} />,
  info: <IconClock size={17} />,
  neutral: <IconClock size={17} />,
  ok: <IconCheckCircle size={17} />,
};
const WORST_FIRST: readonly Tone[] = ["danger", "warning", "info", "neutral", "ok"];

/** Things only the reader can fix, with one action each. Belongs in the page's `rail`. */
export function NeedsYouList({
  items,
  runs: given,
  title,
  empty,
  limit,
  dateAfter,
  loading = false,
  error,
  onRetry,
  stale = false,
}: NeedsYouListProps): ReactElement {
  const labels = useLabels();
  const text = useText();
  const own = useNeedsYouRuns();
  const runs = given ?? own;
  const listId = useId();
  const [all, setAll] = useState(false);

  // Whether the last good read was empty, so refreshing an empty list never brings back the
  // placeholder, and a list that failed to load never says that nothing is waiting.
  const settled = !loading && (error === null || error === undefined);
  const [calm, setCalm] = useState(false);
  if (settled && calm !== (items.length === 0)) setCalm(items.length === 0);

  // On phones the item first shown at the top is open. When it leaves, no other opens by itself.
  const [firstId, setFirstId] = useState<string | null>(null);
  if (firstId === null && items[0]) setFirstId(items[0].id);
  const [toggled, setToggled] = useState<Readonly<Record<string, boolean>>>({});

  const listed = new Set(items.map((item) => item.id));
  const gone = runs.finished.filter((run) => !listed.has(run.id));
  // An app may drop an item before the answer to its action. It stays until the result takes its place, or
  // with the reason why there is none. In the order they had: moving a row would drop its focus.
  const [busy, setBusy] = useState<readonly NeedsYouItem[]>([]);
  const isOpen = ({ id }: NeedsYouItem) => runs.open.some((run) => run.id === id);
  const known = new Set(busy.map(({ id }) => id));
  const unseen = runs.open.flatMap(({ id, item }) => (item && !known.has(id) ? item : []));
  const leaving = [...busy, ...unseen].filter((item) => !listed.has(item.id) && isOpen(item));
  const nowBusy = [...leaving, ...items.filter(isOpen)];
  if (nowBusy.length !== busy.length || nowBusy.some((item, index) => item !== busy[index])) {
    setBusy(nowBusy);
  }
  // Results whose item has gone. If it comes back, that is another time.
  const [outlived, setOutlived] = useState<ReadonlySet<NeedsYouRun>>(() => new Set());
  if (gone.some((run) => !outlived.has(run))) {
    const still = runs.finished.filter((run) => outlived.has(run));
    setOutlived(new Set([...still, ...gone]));
  }
  const runOf = ({ id }: NeedsYouItem) => {
    const run = runs.get(id);
    return run && outlived.has(run) ? undefined : run;
  };
  const { said, sentence } = useAnnouncement(
    [...leaving.map(runOf), ...items.map(runOf), ...gone].filter((run) => run !== undefined),
  );

  // Removing a focused button drops focus to the page. Its item leaves a note here first.
  const lost = useRef<string | null>(null);
  const noteLost = useCallback((id: string) => {
    lost.current = id;
  }, []);
  const results = useRef(new Map<string, HTMLElement>());
  useLayoutEffect(() => {
    if (lost.current === null) return;
    const { activeElement, body } = document;
    if (activeElement !== null && activeElement !== body) {
      lost.current = null;
      return;
    }
    const result = results.current.get(lost.current);
    if (!result) return;
    lost.current = null;
    result.focus({ preventScroll: true });
  });

  const waiting = [...leaving.filter((item) => runs.get(item.id)?.state === "failed"), ...items];
  const quiet = waiting.length === 0 && calm;
  const hidden = quiet && empty === null && gone.length === 0 && leaving.length === 0;

  const shown = limit === undefined || all ? items : items.slice(0, limit);
  const rest = limit === undefined ? 0 : items.length - limit;
  const worst = WORST_FIRST.find((tone) => waiting.some((item) => toneOf(item.severity) === tone));
  const rows = [...leaving, ...shown];
  const filled = rows.length > 0 || gone.length > 0 || (quiet && empty !== null);

  return (
    <>
      {hidden ? null : (
        <Section
          className="pg-needs"
          title={title ?? labels.needsYou}
          caption={
            waiting.length > 0 ? (
              <span className="pg-needs-count" data-tone={worst}>
                {waiting.length}
              </span>
            ) : null
          }
          loading={loading}
          skeleton={<Placeholder />}
          error={error}
          onRetry={onRetry}
          stale={stale}
        >
          {filled ? (
            <>
              {rows.length > 0 || gone.length > 0 ? (
                <ul className="pg-needs-items" id={listId}>
                  {gone.map((run) => (
                    <li
                      key={`gone:${run.id}`}
                      className="pg-needs-item"
                      data-tone="ok"
                      data-state="gone"
                    >
                      <span className="pg-needs-icon">{TONE_ICON.ok}</span>
                      <div
                        className="pg-needs-head"
                        tabIndex={-1}
                        ref={(node) => {
                          if (node) results.current.set(run.id, node);
                          else results.current.delete(run.id);
                        }}
                      >
                        <p className="pg-needs-title">{text(run.text)}</p>
                        <p className="pg-needs-detail">{text(run.title)}</p>
                      </div>
                    </li>
                  ))}
                  {rows.map((item) => {
                    const open = toggled[item.id] ?? item.id === firstId;
                    return (
                      <Item
                        key={item.id}
                        item={item}
                        run={runOf(item)}
                        dateAfter={dateAfter}
                        onStart={runs.start}
                        open={open}
                        onToggle={() => setToggled((before) => ({ ...before, [item.id]: !open }))}
                        onLeaveFocused={noteLost}
                      />
                    );
                  })}
                </ul>
              ) : null}
              {rest > 0 ? (
                <button
                  type="button"
                  className="pg-needs-rest"
                  aria-expanded={all}
                  aria-controls={listId}
                  onClick={() => setAll(!all)}
                >
                  {all ? labels.fewer : labels.more(rest)}
                </button>
              ) : null}
              {quiet && empty !== null ? (
                <p className="pg-needs-calm">
                  <span className="pg-needs-calm-icon">{TONE_ICON.ok}</span>
                  <span className="pg-needs-calm-text">{text(empty ?? labels.nothingNeeded)}</span>
                </p>
              ) : null}
            </>
          ) : null}
        </Section>
      )}
      <div className="pg-sr-only" role="status">
        <span key={said}>{sentence}</span>
      </div>
    </>
  );
}

/**
 * What to read out: each result once, when it comes. A result moves from under its item to a row of
 * its own, and the list may be drawn again above results it already had. Neither is news.
 */
/** Forgets what it said as soon as the app writes it in another way, such as with an address hidden. */
function useAnnouncement(current: readonly NeedsYouRun[]): { said: number; sentence: string } {
  const labels = useLabels();
  const text = useText();
  const heard = useRef<WeakSet<NeedsYouRun> | null>(null);
  const [news, setNews] = useState({ said: 0, ended: [] as readonly NeedsYouRun[], sentence: "" });
  const write = (runs: readonly NeedsYouRun[]) =>
    runs.map((run) => labels.actionOn(text(run.title), text(run.text))).join(". ");
  // In other words it would be read again, and it is old by now.
  if (news.sentence !== write(news.ended)) setNews({ ...news, ended: [], sentence: "" });
  useEffect(() => {
    const first = heard.current === null;
    heard.current ??= new WeakSet();
    const known = heard.current;
    const fresh = current.filter((run) => !known.has(run));
    for (const run of fresh) known.add(run);
    const ended = fresh.filter((run) => run.state !== "running");
    if (first || ended.length === 0) return;
    setNews(({ said }) => ({ said: said + 1, ended, sentence: write(ended) }));
  });
  return news;
}

interface ItemProps {
  item: NeedsYouItem;
  run: NeedsYouRun | undefined;
  dateAfter: number | false | undefined;
  onStart: (item: NeedsYouItem) => void;
  open: boolean;
  onToggle: () => void;
  onLeaveFocused: (id: string) => void;
}

function Item({
  item,
  run,
  dateAfter,
  onStart,
  open,
  onToggle,
  onLeaveFocused,
}: ItemProps): ReactElement {
  const labels = useLabels();
  const text = useText();
  const detailId = useId();
  const row = useRef<HTMLLIElement>(null);
  const { id, severity, category, since, title, detail, code, icon, action } = item;
  const tone = toneOf(severity);
  const dated = since !== null && since !== undefined;

  // This runs before the row leaves the page, while the browser still says what has focus.
  useLayoutEffect(() => {
    const node = row.current;
    return () => {
      if (node?.contains(document.activeElement)) onLeaveFocused(id);
    };
  }, [id, onLeaveFocused]);

  return (
    <li ref={row} className="pg-needs-item" data-severity={severity} data-tone={tone}>
      <span className="pg-needs-icon">{icon ?? TONE_ICON[tone]}</span>
      <div className="pg-needs-head pg-cover-host" data-toggles={detail ? "" : undefined}>
        <p className="pg-needs-meta">
          {severity === undefined ? null : <SeverityTag severity={severity} />}
          {category || dated ? (
            <span className="pg-needs-from">
              {category ? <span className="pg-needs-category">{text(category)}</span> : null}
              {dated ? (
                <span className="pg-needs-since">
                  <RelativeTime at={since} dateAfter={dateAfter} />
                </span>
              ) : null}
            </span>
          ) : null}
          {detail ? (
            <button
              type="button"
              className="pg-needs-toggle pg-cover"
              aria-expanded={open}
              aria-controls={detailId}
              aria-label={labels.details(text(title))}
              onClick={onToggle}
            >
              <IconChevronDown size={14} />
            </button>
          ) : null}
        </p>
        <p className="pg-needs-title">{text(title)}</p>
        {code ? (
          <p className="pg-needs-code">
            <CodeText muted>{code}</CodeText>
          </p>
        ) : null}
      </div>
      {detail ? (
        <div className="pg-needs-detail" id={detailId} data-open={open}>
          {text(detail)}
        </div>
      ) : null}
      {action && "note" in action ? <p className="pg-needs-note">{text(action.note)}</p> : null}
      {run && run.state !== "running" ? (
        <p className="pg-needs-result" data-state={run.state}>
          {text(run.text)}
        </p>
      ) : null}
      {action && !("note" in action) ? (
        <div className="pg-needs-action">
          <Act item={item} action={action} run={run} onStart={onStart} />
        </div>
      ) : null}
    </li>
  );
}

interface ActProps extends Pick<ItemProps, "item" | "run" | "onStart"> {
  action: Exclude<NeedsYouAction, { note: string }>;
}

function Act({ item, action, run, onStart }: ActProps): ReactElement {
  const labels = useLabels();
  const text = useText();
  const variant = item.severity === "blocking" ? "primary" : "secondary";
  const external = "href" in action && action.external === true;
  const name = labels.actionOn(text(action.label), text(item.title));
  const words = (
    <>
      <span className="pg-needs-long">{text(action.label)}</span>
      <span className="pg-needs-short">{text(action.shortLabel ?? action.label)}</span>
    </>
  );
  if ("href" in action) {
    return (
      <LinkButton
        size="sm"
        variant={variant}
        href={action.href}
        external={external}
        aria-label={external ? `${name} ${labels.newTab}` : name}
      >
        {words}
      </LinkButton>
    );
  }
  return (
    <Button
      size="sm"
      variant={variant}
      busy={run?.state === "running"}
      aria-label={name}
      onClick={() => onStart(item)}
    >
      {words}
    </Button>
  );
}

/** Two items' worth of lines, each as tall as the real one. */
function Placeholder(): ReactElement {
  return (
    <div className="pg-needs-items" aria-hidden="true">
      {["60%", "45%"].map((width, index) => (
        <div className="pg-needs-item" key={width}>
          <span className="pg-needs-icon">
            <Skeleton width={17} height={17} round />
          </span>
          <div className="pg-needs-head">
            <div className="pg-needs-meta">
              <Skeleton width={110} />
            </div>
            <div className="pg-needs-title">
              <Skeleton width={width} />
            </div>
          </div>
          <div className="pg-needs-detail" data-open={index === 0}>
            <Skeleton width="85%" />
          </div>
          <div className="pg-needs-action">
            <Skeleton width={68} className="pg-needs-button" />
          </div>
        </div>
      ))}
    </div>
  );
}
