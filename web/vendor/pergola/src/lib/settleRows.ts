/** Each slice costs a pass over the whole page, and a large one would hold up the next press. */
const SLICE = 125;
/** All rows are back by then, however busy the page is, and however often it is sorted meanwhile. */
const LONGEST = 1000;

/** The tables that settle now: what ends it, and when it has to end. */
const settling = new Map<Element, { stop: () => void; until: number }>();

/** Runs when the browser has nothing better to do. Safari cannot say when that is. */
const whenIdle = (run: () => void): (() => void) => {
  if (typeof requestIdleCallback === "function") {
    const id = requestIdleCallback(run, { timeout: 500 });
    return () => cancelIdleCallback(id);
  }
  const id = setTimeout(run, 16);
  return () => clearTimeout(id);
};

/**
 * Call it in the same breath as a change that touches every row of a long table: a sort. The heights of
 * its rows must be known before they are drawn. Rows out of view then wait, so the browser answers with
 * the ones that are seen, and does the rest a few at a time while nothing else runs. A row that is
 * scrolled to meanwhile is drawn at once. The browser's find and screen readers miss rows that wait, so
 * it is over within a second, and at once when the tab is hidden, where no frame comes.
 */
export function settleRows(box: HTMLElement): void {
  const before = settling.get(box);
  before?.stop();
  if (document.hidden) return;
  const until = before?.until ?? performance.now() + LONGEST;
  box.setAttribute("data-settling", "");
  let rows: HTMLElement[] = [];
  let done = 0;
  const step = () => {
    if (done === 0) rows = [...box.querySelectorAll<HTMLElement>(".pg-table-row")];
    for (const row of rows.slice(done, done + SLICE)) row.style.contentVisibility = "visible";
    done += SLICE;
    if (done < rows.length) cancel = whenIdle(step);
    else stop();
  };
  // The frame that answers comes first.
  const frame = requestAnimationFrame(() => {
    cancel = whenIdle(step);
  });
  let cancel = () => cancelAnimationFrame(frame);
  const stop = () => {
    settling.delete(box);
    cancel();
    clearTimeout(deadline);
    document.removeEventListener("visibilitychange", stop);
    box.removeAttribute("data-settling");
    for (const row of rows) row.style.removeProperty("content-visibility");
  };
  const deadline = setTimeout(stop, Math.max(0, until - performance.now()));
  document.addEventListener("visibilitychange", stop);
  settling.set(box, { stop, until });
}
