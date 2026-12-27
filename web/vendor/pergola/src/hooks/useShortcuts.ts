import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { isLayerOpen } from "../provider/layers";
import { type KeyStep, matchesStep, parseKeys, pressedChar } from "./keys";

export interface Shortcut {
  /**
   * One key ("/", "?", "j", "Escape"), two in a row ("g o"), or a combination ("Mod+k"). Mod is
   * Command on a Mac and Control elsewhere. Several alternatives go in an array. A capital letter
   * needs Shift. The space bar is "Space".
   */
  keys: string | readonly string[];
  /** What it does, for the shortcut sheet. */
  label: string;
  /** A heading in the shortcut sheet. */
  group?: string | undefined;
  /** Runs it. Returning false lets the browser handle the key after all. */
  run: (event: KeyboardEvent) => unknown;
  /** Also works while a text field has focus. Defaults to false. */
  whileTyping?: boolean | undefined;
  /** Also works while a dialog or menu is open. Defaults to false. */
  whileLayerOpen?: boolean | undefined;
}

/** How long the second key of a pair may take, in milliseconds. */
const PAIR_WAIT = 1000;

interface Entry {
  order: number;
  shortcuts: readonly Shortcut[];
  /** What the sheet would show. Only a change in it redraws the sheet. */
  shape: string;
}

/** Sorted by when their parts were first drawn. A parent draws before what is inside it. */
const entries: Entry[] = [];
const listeners = new Set<() => void>();
const NONE: readonly Shortcut[] = [];
let listed: readonly Shortcut[] | null = null;
let drawn = 0;

/** The first key of a pair, and when it was pressed. */
let waiting: { event: KeyboardEvent; at: number } | null = null;
/** The physical key that ran something and is still down. */
let held: string | null = null;
/** Whether a layer was open before anything handled the key. */
let layered = false;

const keysOf = ({ keys }: Shortcut) => (typeof keys === "string" ? [keys] : keys);

/** Everything about the shortcuts but what they run. A key that cannot be read throws here. */
const describe = (shortcuts: readonly Shortcut[]) =>
  JSON.stringify(
    shortcuts.map((one) => [
      keysOf(one).filter(parseKeys),
      one.label,
      one.group,
      Boolean(one.whileTyping),
      Boolean(one.whileLayerOpen),
    ]),
  );

function changed(): void {
  listed = null;
  for (const listener of [...listeners]) listener();
}

const NOT_TEXT = new Set(
  "button checkbox color file hidden image radio range reset submit".split(" "),
);
const TEXT_ROLES = '[role="textbox"], [role="searchbox"], [role="combobox"], [role="spinbutton"]';
const PRESSABLE = 'a[href], button, summary, input, select, [role="button"], [role="link"]';

/** Whether typing in this element writes something. A native select jumps to what is typed. */
function takesText(target: Element): boolean {
  if (target.matches("textarea, select")) return true;
  // The button of a Combobox, whose search field comes with its list. In that of a Select, letters choose.
  if (target.matches('button[aria-haspopup="dialog"]')) return false;
  if (target instanceof HTMLInputElement) return !NOT_TEXT.has(target.type);
  if (target instanceof HTMLElement && target.isContentEditable) return true;
  return target.closest(`${TEXT_ROLES}, [contenteditable]:not([contenteditable="false"])`) !== null;
}

/** Whether a control needs this key itself, such as Enter on a link or an arrow on a slider. */
function needsKey(target: Element, { key, ctrlKey, metaKey }: KeyboardEvent): boolean {
  if (ctrlKey || metaKey) return false;
  if (key === "Enter" || key === " ") return target.closest(PRESSABLE) !== null;
  if (!/^(?:Arrow|Home|End|Page)/.test(key)) return false;
  return target.matches('input[type="radio"], input[type="range"], audio, video');
}

const canRepeat = (event: KeyboardEvent) =>
  event.key.startsWith("Arrow") || /^[jk]$/i.test(pressedChar(event));

function matching(keys: string, event: KeyboardEvent): "whole" | "first" | null {
  const steps = parseKeys(keys);
  const [first, second] = steps as [KeyStep, KeyStep | undefined];
  if (!second) return matchesStep(first, event) ? "whole" : null;
  if (waiting && matchesStep(first, waiting.event) && matchesStep(second, event)) return "whole";
  return matchesStep(first, event) ? "first" : null;
}

/** Escape closes a dialog before the key reaches the window, and must not also act on the page. */
function onKeyDownFirst(): void {
  layered = isLayerOpen();
}

function onKeyDown(event: KeyboardEvent): void {
  if (event.repeat && held !== null && held === event.code) {
    // The key moved focus into a field, say. Holding it must not type there.
    event.preventDefault();
    return;
  }
  if (!event.repeat) held = null;
  // Shift, Control and the like may come between the two keys of a pair.
  if (/^(?:Shift|Control|Alt|AltGraph|Meta|CapsLock|Fn)$/.test(event.key)) return;
  const [target] = event.composedPath();
  const element = target instanceof Element ? target : document.body;
  if (waiting && !(event.timeStamp - waiting.at <= PAIR_WAIT)) waiting = null;
  if (
    event.defaultPrevented ||
    event.isComposing ||
    event.keyCode === 229 ||
    (event.repeat && !canRepeat(event)) ||
    element.closest('[data-pg-keys="own"]')
  ) {
    if (!event.repeat) waiting = null;
    return;
  }

  const typing = takesText(element);
  const allowed = (one: Shortcut) =>
    (!typing || one.whileTyping) &&
    (!layered || one.whileLayerOpen) &&
    (one.whileTyping || !needsKey(element, event));

  const usable = entries.flatMap(({ shortcuts }) => shortcuts.filter(allowed)).reverse();
  const found = (kind: "whole" | "first", pair: boolean) =>
    usable.find((one) =>
      keysOf(one).some(
        (keys) => parseKeys(keys).length === (pair ? 2 : 1) && matching(keys, event) === kind,
      ),
    );
  // The second key of a pair wins over the same key alone.
  const match = found("whole", true) ?? found("whole", false);
  const starts = !event.repeat && found("first", true) !== undefined;
  const finished = waiting !== null && match !== undefined;
  waiting = starts && !finished ? { event, at: event.timeStamp } : null;
  if (!match) {
    if (starts) event.preventDefault();
    return;
  }
  if (match.run(event) === false) return;
  event.preventDefault();
  if (!canRepeat(event)) held = event.code || null;
}

function onKeyUp(event: KeyboardEvent): void {
  if (event.code === held) held = null;
}

function forget(): void {
  waiting = null;
  held = null;
}

function add(entry: Entry): () => void {
  if (entries.length === 0) {
    window.addEventListener("keydown", onKeyDownFirst, true);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", forget);
  }
  const after = entries.findIndex(({ order }) => order > entry.order);
  entries.splice(after === -1 ? entries.length : after, 0, entry);
  changed();
  return () => {
    entries.splice(entries.indexOf(entry), 1);
    if (entries.length === 0) {
      window.removeEventListener("keydown", onKeyDownFirst, true);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", forget);
      forget();
    }
    changed();
  };
}

/**
 * Listens for shortcuts while the part is mounted, and lists them for the `ShortcutSheet`. When two
 * parts claim a key, the one mounted last gets it, and a part inside another counts as later. An
 * element with `data-pg-keys="own"` keeps every key typed inside it.
 */
export function useShortcuts(shortcuts: readonly Shortcut[], enabled = true): void {
  const [order] = useState(() => {
    drawn += 1;
    return drawn;
  });
  const latest = useRef(shortcuts);
  const current = useRef<Entry | null>(null);

  useEffect(() => {
    latest.current = shortcuts;
    const entry = current.current;
    if (!entry) return;
    entry.shortcuts = shortcuts;
    const shape = describe(shortcuts);
    if (shape === entry.shape) return;
    entry.shape = shape;
    changed();
  });

  useEffect(() => {
    if (!enabled) return;
    const entry = { order, shortcuts: latest.current, shape: describe(latest.current) };
    current.current = entry;
    const remove = add(entry);
    return () => {
      current.current = null;
      remove();
    };
  }, [enabled, order]);
}

/** Leaves out a shortcut whose every key a later one has taken, wherever it would work. */
function list(): readonly Shortcut[] {
  if (listed) return listed;
  const all = entries.flatMap((entry) =>
    entry.shortcuts.map(
      (one, index): Shortcut => ({
        ...one,
        // The part may have drawn again since, with a newer function.
        run: (event) => (entry.shortcuts[index] ?? one).run(event),
      }),
    ),
  );
  const taken = (one: Shortcut, index: number) =>
    keysOf(one).every((keys) =>
      all
        .slice(index + 1)
        .some(
          (later) =>
            keysOf(later).includes(keys) &&
            (later.whileTyping || !one.whileTyping) &&
            (later.whileLayerOpen || !one.whileLayerOpen),
        ),
    );
  listed = all.filter((one, index) => !taken(one, index));
  return listed;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Every shortcut that is active now, for the sheet. */
export function useShortcutList(): readonly Shortcut[] {
  return useSyncExternalStore(subscribe, list, () => NONE);
}
