import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

/** Text, or something that produces it. A promise is allowed, and the write still starts in the click. */
export type CopySource = string | (() => string | Promise<string>);

export interface UseClipboard {
  /** "copied" and "failed" last two seconds. */
  state: "idle" | "copied" | "failed";
  /**
   * Copies. Resolves to whether it worked, and never claims success it cannot confirm. A page has one clipboard,
   * so it is false too when a newer copy took its place, wherever on the page. The state then stays "idle".
   */
  copy: (source: CopySource) => Promise<boolean>;
  reset: () => void;
}

const SHOWN_FOR = 2000;

/** A function is often written anew each time a part is drawn, so another one says nothing by itself. */
const isSameSource = (one: CopySource | undefined, other: CopySource | undefined): boolean =>
  one === other || (typeof one === "function" && typeof other === "function");

/**
 * Counts how often something else came to be offered. A result belongs to the turn in which it was asked for, so
 * a text that comes back does not bring it along. The ref says which turn it is now, and none once it is gone.
 */
export function useTurn(offered: CopySource | undefined): {
  turn: number;
  now: RefObject<number>;
} {
  const [seen, setSeen] = useState({ offered, turn: 0 });
  const isSame = isSameSource(seen.offered, offered);
  const turn = isSame ? seen.turn : seen.turn + 1;
  if (!isSame) setSeen({ offered, turn });
  const now = useRef(turn);
  useLayoutEffect(() => {
    now.current = turn;
    return () => {
      now.current = -1;
    };
  });
  return { turn, now };
}

/** A page has one clipboard, so all of its copies are counted together. Only the newest writes or says anything. */
let newest = 0;
/** Takes back what the last copy still says, in whichever part that is. */
let unsay = () => {};

let writes = 0;
/** The latest write that has ended. The clipboard holds its text, unless one that began earlier ends after it. */
let held = { write: 0, copy: 0, text: "" };
/** How many writes are on their way. */
let running = 0;

/** Once none is left, nothing can end late any more, and a key or a password is not kept for longer. */
function writeOver(): void {
  running -= 1;
  if (running === 0) held = { ...held, text: "" };
}

/**
 * Notes that a write has ended. No browser promises that writes end in the order they began, and none can be
 * called back. So when an older one ends last, the newest text is written once more, over it.
 */
function writeEnded(write: number, copy: number, text: string): void {
  if (write > held.write) {
    held = { write, copy, text };
    return;
  }
  // Another copy is on its way, and will replace both.
  if (held.copy !== newest) return;
  const { copy: again } = held;
  void copyNow(held.text, again)
    .catch(() => false)
    .then((isThere) => {
      if (!isThere && again === newest) unsay();
    });
}

/** The number of the newest copy, for a part that has to know whether that is still its own. */
export const newestCopy = (): number => newest;

/**
 * Copies text. It also works on plain HTTP, where the browser has no clipboard API, and inside a
 * dialog. Focus stays where it was.
 *
 * Give it what is offered to be copied now, and the state is "idle" as soon as that becomes another text. Without
 * that, call `reset()` when the text changes, and also when it is a function, because one looks like the next.
 */
export function useClipboard(offered?: CopySource): UseClipboard {
  const { turn, now } = useTurn(offered);
  const [result, setResult] = useState<{ state: "copied" | "failed"; turn: number } | null>(null);
  /** Counts copies and resets, so only the newest one shows its result. */
  const count = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const reset = useCallback(() => {
    count.current += 1;
    clearTimeout(timer.current);
    setResult(null);
  }, []);

  const copy = useCallback(
    async (source: CopySource) => {
      // Back to idle first, so copying twice says "Copied" twice.
      reset();
      const [mine, asked] = [count.current, now.current];
      const copying = copyText(source);
      const number = newest;
      const copied = await copying;
      if (count.current === mine && number === newest) {
        setResult({ state: copied ? "copied" : "failed", turn: asked });
        const forget = () => {
          clearTimeout(timer.current);
          setResult(null);
        };
        timer.current = setTimeout(forget, SHOWN_FOR);
        unsay = forget;
      }
      return copied;
    },
    [reset, now],
  );

  useEffect(
    () => () => {
      count.current += 1;
      clearTimeout(timer.current);
    },
    [],
  );

  return { state: result?.turn === turn ? result.state : "idle", copy, reset };
}

/** The same outside React. Call it straight from a click. False also when a newer copy took its place. */
export async function copyText(source: CopySource): Promise<boolean> {
  newest += 1;
  const mine = newest;
  unsay();
  unsay = () => {};
  try {
    const made = typeof source === "string" ? source : source();
    const copied = typeof made === "string" ? copyNow(made, mine) : copyLater(made, mine);
    return (await copied) && mine === newest;
  } catch {
    return false;
  }
}

// Browsers leave `navigator.clipboard` out on plain HTTP, whatever its type says.
const getClipboard = () => navigator.clipboard as Partial<Clipboard> | undefined;

async function copyNow(text: string, copy: number): Promise<boolean> {
  const clipboard = getClipboard();
  if (clipboard?.writeText) {
    writes += 1;
    running += 1;
    const write = writes;
    try {
      await clipboard.writeText(text);
      writeEnded(write, copy, text);
      return true;
    } catch {
      // Refused, such as in a frame without the permission. The older way may still be allowed.
    } finally {
      writeOver();
    }
  }
  if (copy !== newest || !copyByEvent(text)) return false;
  writes += 1;
  running += 1;
  writeEnded(writes, copy, text);
  writeOver();
  return true;
}

async function copyLater(promise: Promise<string>, copy: number): Promise<boolean> {
  const clipboard = getClipboard();
  if (clipboard?.write && typeof ClipboardItem === "function") {
    writes += 1;
    running += 1;
    const write = writes;
    try {
      const blob = promise.then((text) => {
        // The write has begun with the click, and ends only when it gets no text.
        if (copy !== newest) throw new Error("A newer copy has taken its place");
        return new Blob([text], { type: "text/plain" });
      });
      blob.catch(() => {});
      // Safari only allows a write that starts in the click, so it gets the promise and not the text.
      await clipboard.write([new ClipboardItem({ "text/plain": blob })]);
      writeEnded(write, copy, await promise);
      return true;
    } catch {
      // An older browser that takes no promises here, or a refusal.
    } finally {
      writeOver();
    }
  }
  const text = await promise;
  return copy === newest && copyNow(text, copy);
}

/**
 * Hands the text to the copy event. A text field would have to hold and select all of it, which
 * takes seconds for a few megabytes.
 */
function copyByEvent(text: string): boolean {
  let written = false;
  const write = (event: ClipboardEvent) => {
    if (!event.clipboardData) return;
    event.clipboardData.setData("text/plain", text);
    event.preventDefault();
    event.stopImmediatePropagation();
    written = true;
  };
  // Without the event, `execCommand` may still say true after copying something else.
  const run = () => document.execCommand("copy") && written;
  window.addEventListener("copy", write, true);
  try {
    return run() || withSelection(run);
  } finally {
    window.removeEventListener("copy", write, true);
  }
}

const DIALOG = 'dialog, [role="dialog"], [role="alertdialog"]';
const OPEN_DIALOGS = 'dialog[open], [role="dialog"], [role="alertdialog"]';

/** Safari sends no copy event while nothing is selected, so this selects one hidden character. */
function withSelection(run: () => boolean): boolean {
  const active = document.activeElement;
  // Everything outside an open dialog is inert, and cannot be selected.
  const holder =
    active?.closest(DIALOG) ?? [...document.querySelectorAll(OPEN_DIALOGS)].pop() ?? document.body;
  const selection = document.getSelection();
  if (!selection) return false;
  const ranges = Array.from({ length: selection.rangeCount }, (_, index) =>
    selection.getRangeAt(index).cloneRange(),
  );
  const field =
    active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement ? active : null;
  const [start, end] = [field?.selectionStart ?? null, field?.selectionEnd ?? null];

  const mark = document.createElement("span");
  mark.className = "pg-sr-only";
  mark.setAttribute("aria-hidden", "true");
  mark.textContent = ".";
  mark.style.setProperty("user-select", "text");
  mark.style.setProperty("-webkit-user-select", "text");
  holder.append(mark);
  try {
    selection.removeAllRanges();
    const range = document.createRange();
    range.selectNodeContents(mark);
    selection.addRange(range);
    return run();
  } finally {
    mark.remove();
    selection.removeAllRanges();
    for (const range of ranges) selection.addRange(range);
    if (active instanceof HTMLElement && document.activeElement !== active) {
      active.focus({ preventScroll: true });
    }
    if (start !== null) field?.setSelectionRange(start, end);
  }
}
