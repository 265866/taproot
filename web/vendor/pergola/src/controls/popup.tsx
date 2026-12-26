import {
  createContext,
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useHydrating } from "../lib/hydrating";
import { type OpenPopup, openPopup, openPopups, topPopup } from "../provider/layers";
import { hold, placeOf, returnTo } from "./focus";
import { markModal, reachOverDialogs } from "./overDialog";

/** What dialogs, menus and lists share: where they are drawn, what closes them, and their keys. */

/** Whether the dialog around has opened: its layer is known and it has taken focus. */
export const AroundContext = createContext<RefObject<boolean> | null>(null);

/**
 * False until the dialog around it has opened. React runs what is inside first, so a popup that is open
 * from the start would count as the older one, and the dialog would cover it.
 */
export function useAfterAround(): boolean {
  const around = useContext(AroundContext);
  const [isAfter, setAfter] = useState(() => around?.current ?? true);
  useLayoutEffect(() => {
    if (!isAfter) setAfter(true);
  }, [isAfter]);
  return isAfter;
}

/** Draws at the end of the page, over anything that clips. A server draws nothing. */
export function Portal({
  className,
  children,
}: {
  className: string;
  children: ReactNode;
}): ReactElement | null {
  const isAfter = useAfterAround();
  return !useHydrating() && isAfter
    ? createPortal(<div className={className}>{children}</div>, document.body)
    : null;
}

/** One listener for all, because a layer that closes makes the next one the top at once. */
function closeTop(event: globalThis.KeyboardEvent): void {
  if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
  // With another key it is a shortcut of the app or of the system.
  if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
  const top = topPopup();
  if (!top) return;
  event.preventDefault();
  top.close();
}

function enter(popup: OpenPopup): () => void {
  if (openPopups().length === 0) document.addEventListener("keydown", closeTop);
  const leave = openPopup(popup);
  return () => {
    leave();
    if (openPopups().length === 0) document.removeEventListener("keydown", closeTop);
  };
}

/** Registers the open menu or list of a control. Escape closes it, and so does a dialog that opens. */
export function useListLayer(
  box: RefObject<Element | null>,
  opener: RefObject<Element | null>,
  onClose: () => void,
): void {
  const latest = useRef(onClose);
  useLayoutEffect(() => {
    latest.current = onClose;
  });
  useLayoutEffect(() => {
    const close = () => latest.current();
    const leave = enter({ close, box: box.current, isDialog: false });
    // A dialog that opened at the same moment covers the control, and the list would lie over it.
    if (isCovered(opener.current)) close();
    return leave;
  }, [box, opener]);
}

let locks = 0;
let unlock = () => {};

/** Stops the page behind from scrolling, and keeps the room its scrollbar takes. */
function lockScroll(): () => void {
  locks += 1;
  if (locks === 1) {
    const { documentElement: html, body } = document;
    // The window scrolls by whichever of the two sets `overflow`. The other would break `sticky`.
    const byBody =
      getComputedStyle(html).overflowY === "visible" &&
      getComputedStyle(body).overflowY !== "visible";
    const { style } = byBody ? body : html;
    const { overflow } = style;
    const { scrollbarGutter } = html.style;
    if (window.innerWidth > html.clientWidth) html.style.scrollbarGutter = "stable";
    style.overflow = "hidden";
    unlock = () => {
      style.overflow = overflow;
      html.style.scrollbarGutter = scrollbarGutter;
    };
  }
  return () => {
    locks -= 1;
    if (locks === 0) unlock();
  };
}

/** What is hidden from screen readers behind the top dialog. */
const covered = new Set<Element>();

/** What still speaks from behind a dialog, such as toasts. A combobox there has nothing to say. */
const LIVE = "[aria-live]:not(.pg-combobox > *)";

/** The newest dialog, with whatever has opened over it, from the bottom up. */
function fromTopDialog(): OpenPopup[] {
  const all = openPopups();
  const at = all.map(({ isDialog }) => isDialog).lastIndexOf(true);
  return at === -1 ? [] : all.slice(at);
}

/** Focus that lands behind the top dialog goes back into it. */
function comeBack({ target }: globalThis.FocusEvent): void {
  const box = fromTopDialog()[0]?.box;
  if (!(box instanceof HTMLElement) || !(target instanceof Element)) return;
  if (isCovered(target) && !box.contains(target)) box.focus({ preventScroll: true });
}

/** Hides all that is under the top dialog, except for what speaks, and shows the rest again. */
function cover(): void {
  const above = fromTopDialog();
  const hidden = new Set<Element>();
  const visit = (parent: Element) => {
    for (const child of parent.children) {
      if (child.matches(`${LIVE}, script, style`)) continue;
      if (above.some(({ box }) => child.contains(box))) continue;
      if (child.querySelector(LIVE)) visit(child);
      else if (covered.has(child) || child.getAttribute("aria-hidden") !== "true") {
        hidden.add(child);
      }
    }
  };
  if (above.length > 0) {
    visit(document.body);
    document.addEventListener("focusin", comeBack);
  } else document.removeEventListener("focusin", comeBack);
  for (const element of covered) {
    if (hidden.has(element)) continue;
    covered.delete(element);
    element.removeAttribute("aria-hidden");
  }
  for (const element of hidden) {
    covered.add(element);
    element.setAttribute("aria-hidden", "true");
  }
}

const isCovered = (element: Element | null): boolean => {
  for (let node = element; node; node = node.parentElement) if (covered.has(node)) return true;
  return false;
};

const TAB_STOPS =
  'a[href], button, input, select, textarea, summary, iframe, audio[controls], video[controls], [contenteditable=""], [contenteditable="true"], [tabindex]';

function tabStops(box: HTMLElement): HTMLElement[] {
  return [...box.querySelectorAll<HTMLElement>(TAB_STOPS)].filter(
    (element) =>
      element.tabIndex >= 0 &&
      !element.matches(':disabled, [type="hidden"]') &&
      element.getClientRects().length > 0,
  );
}

/** Tab at either end of a dialog goes on at the other end. */
export function holdTab(event: KeyboardEvent, box: HTMLElement | null): void {
  if (event.key !== "Tab" || event.defaultPrevented || !box) return;
  const stops = tabStops(box);
  const { activeElement } = document;
  const [first, last] = [stops[0], stops[stops.length - 1]];
  const edge = event.shiftKey ? first : last;
  if (activeElement !== edge && !(event.shiftKey && activeElement === box) && edge) return;
  event.preventDefault();
  (event.shiftKey ? last : first)?.focus();
}

/**
 * Keeps the reader in a dialog: moves focus in, hides the page under it, closes the lists there, and holds
 * the page still. All of that happens once, when it opens. Drawing the dialog again changes nothing.
 */
export function useModal(
  open: boolean,
  box: RefObject<HTMLElement | null>,
  initialFocus: RefObject<HTMLElement | null> | undefined,
  onEscape: () => void,
): { isTop: () => boolean } {
  const latest = useRef({ initialFocus, onEscape });
  useLayoutEffect(() => {
    latest.current = { initialFocus, onEscape };
  });
  useLayoutEffect(() => (open ? lockScroll() : undefined), [open]);
  useLayoutEffect(() => {
    const { current: dialog } = box;
    if (!open || !dialog) return;
    const lists = openPopups().filter(({ isDialog }) => !isDialog);
    const leave = enter({ close: () => latest.current.onEscape(), box: dialog, isDialog: true });
    const unmark = markModal(dialog);
    // Focus first: a browser refuses to hide what has focus.
    (latest.current.initialFocus?.current ?? dialog).focus({ preventScroll: true });
    cover();
    for (const list of lists) list.close();
    return () => {
      unmark();
      leave();
      cover();
    };
  }, [open, box]);
  return { isTop: () => topPopup()?.box === box.current };
}

/** The space kept from the edges of the window, and between a control and its popup. */
const EDGE = 8;
const GAP = 4;

interface Measured {
  from: DOMRect;
  below: number;
  above: number;
  width: number;
  height: number;
  window: number;
  rightToLeft: boolean;
}

/** Reads all that a place depends on, and changes nothing, so that the browser lays out once. */
function measure(anchor: Element, popup: HTMLElement): Measured {
  const { clientWidth, clientHeight } = document.documentElement;
  const from = anchor.getBoundingClientRect();
  // With a phone's keyboard up, the part of the page in view is smaller than the window.
  const view = window.visualViewport;
  const start = view?.offsetTop ?? 0;
  return {
    from,
    below: start + (view?.height ?? clientHeight) - from.bottom - GAP - EDGE,
    above: from.top - start - GAP - EDGE,
    width: popup.offsetWidth,
    height: popup.offsetHeight,
    window: clientWidth,
    rightToLeft: getComputedStyle(anchor).direction === "rtl",
  };
}

const sharp = (length: number) =>
  `${Math.round(length * window.devicePixelRatio) / window.devicePixelRatio}px`;

/** Puts a popup under its control, or over it. Says whether that may have changed its size. */
function put({ style }: HTMLElement, at: Measured, align: "start" | "end", up: boolean): boolean {
  const { from, below, above, width, height } = at;
  const room = up ? above : below;
  style.setProperty("--anchor-width", `${Math.round(from.width)}px`);
  style.setProperty("--available-height", `${room}px`);
  const left = (align === "start") === at.rightToLeft ? from.right - width : from.left;
  style.left = sharp(Math.max(EDGE, Math.min(left, at.window - EDGE - width)));
  style.top = sharp(up ? from.top - GAP - height : from.bottom + GAP);
  return height > room || width < from.width;
}

const STEPS = /* @__PURE__ */ Array.from({ length: 101 }, (_, step) => step / 100);

/**
 * Calls back when an element is no longer where it was, whatever moved it. The browser watches a frame
 * drawn exactly around it, so nothing runs while it stays put. Each move draws the frame anew.
 */
function watchPlace(element: Element, moved: () => void): () => void {
  if (typeof IntersectionObserver !== "function") return () => {};
  let observer: IntersectionObserver;
  const frame = () => {
    const at = element.getBoundingClientRect();
    const { clientWidth, clientHeight } = document.documentElement;
    const sides = [at.top, clientWidth - at.right, clientHeight - at.bottom, at.left];
    let isFirst = true;
    observer = new IntersectionObserver(
      ([entry]) => {
        // The first report comes by itself, and only matters when it has moved since.
        const now = entry?.boundingClientRect;
        const isSame = isFirst && now?.x === at.x && now.y === at.y;
        isFirst = false;
        if (isSame) return;
        observer.disconnect();
        moved();
        frame();
      },
      { rootMargin: sides.map((side) => `${-Math.floor(side)}px`).join(" "), threshold: STEPS },
    );
    observer.observe(element);
  };
  frame();
  return () => observer.disconnect();
}

/**
 * Keeps a popup beside its control, whatever scrolls, moves or grows. The popup is the last child of
 * `box`. With `modal`, the page behind does not scroll.
 */
export function usePlace(
  anchor: RefObject<Element | null>,
  box: RefObject<HTMLElement | null>,
  {
    align,
    beside = true,
    modal,
  }: { align: "start" | "end"; beside?: boolean | undefined; modal: boolean },
): void {
  useLayoutEffect(() => {
    const [{ current: from }, { current: positioner }] = [anchor, box];
    const popup = positioner?.lastElementChild;
    if (!beside || !from || !positioner || !(popup instanceof HTMLElement)) {
      return modal ? lockScroll() : undefined;
    }
    let up = false;
    const settle = (now: Measured) => {
      const { below, above, height } = now;
      // Once over the control, it stays there while it fits, or it would jump as typing shortens it.
      up = up && above >= height ? true : height > below && above > below;
      return put(positioner, now, align, up);
    };
    const update = () => {
      if (settle(measure(from, popup))) settle(measure(from, popup));
    };
    const first = measure(from, popup);
    const release = modal ? lockScroll() : undefined;
    if (settle(first)) settle(measure(from, popup));

    const view = window.visualViewport;
    // An observer reports once when it starts, which is the size just measured.
    let started = false;
    let frame = 0;
    const observer =
      typeof ResizeObserver === "function"
        ? new ResizeObserver((entries) => {
            // The list is as wide as its control. Changing it in here would be a loop, and an error.
            const isControl = entries.some(({ target }) => target === from);
            if (started && isControl) frame = requestAnimationFrame(update);
            else if (started) update();
            started = true;
          })
        : null;
    observer?.observe(from);
    observer?.observe(popup);
    const scrolled = ({ target }: Event) => {
      if (target instanceof Node && target.contains(from)) update();
    };
    const unwatch = watchPlace(from, update);
    // Sooner than the watcher, which reports a frame late.
    const end = new AbortController();
    const { signal } = end;
    document.addEventListener("scroll", scrolled, { capture: true, passive: true, signal });
    window.addEventListener("resize", update, { signal });
    view?.addEventListener("resize", update, { signal });
    view?.addEventListener("scroll", update, { signal });
    return () => {
      release?.();
      observer?.disconnect();
      cancelAnimationFrame(frame);
      unwatch();
      end.abort();
    };
  }, [anchor, box, align, beside, modal]);
}

/**
 * Gives focus back to the control when a popup that had it goes away, or to what the control was in
 * when that has gone or is disabled.
 */
export function useFocusBack(
  popup: RefObject<HTMLElement | null>,
  opener: RefObject<HTMLElement | null>,
): void {
  useLayoutEffect(() => {
    const { current: box } = popup;
    const place = opener.current && placeOf(opener.current);
    // A dialog that takes over from here gives focus back to the control.
    const held = box && hold(box, place);
    const leave = reachOverDialogs();
    return () => {
      leave();
      if (held) held.open = false;
      if (!box?.contains(document.activeElement)) return;
      queueMicrotask(() => {
        const { activeElement } = document;
        if (activeElement !== null && activeElement !== document.body) return;
        returnTo(place);
      });
    };
  }, [popup, opener]);
}

const ITEMS = '[role^="menuitem"], [role="option"]';

export const itemsIn = (list: HTMLElement | null): HTMLElement[] =>
  list ? [...list.querySelectorAll<HTMLElement>(ITEMS)] : [];

export const itemAt = (target: EventTarget | null): HTMLElement | null =>
  target instanceof Element ? target.closest<HTMLElement>(ITEMS) : null;

export const isBlocked = (element: Element): boolean =>
  element.getAttribute("aria-disabled") === "true";

/** About as many as fit in a list. */
const PAGE = 8;

/** The place a key moves to from `at`, where -1 is nowhere. Null when the key does not move. */
export function moveTo(key: string, at: number, count: number, loop: boolean): number | null {
  if (count === 0) return null;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  if (key === "PageDown") return Math.min(at + PAGE, count - 1);
  if (key === "PageUp") return Math.max(at - PAGE, 0);
  if (key !== "ArrowDown" && key !== "ArrowUp") return null;
  if (at === -1) return key === "ArrowDown" ? 0 : count - 1;
  const next = at + (key === "ArrowDown" ? 1 : -1);
  return loop ? (next + count) % count : Math.max(0, Math.min(next, count - 1));
}

const PAUSE = 750;

/** Finds an item by its first letters. One letter again and again goes through all that have it. */
export function useTypeahead(): {
  isTyping: (event: KeyboardEvent) => boolean;
  find: (event: KeyboardEvent, names: readonly string[], at: number) => number;
} {
  const typed = useRef({ text: "", at: 0 });
  const isTyping = (event: KeyboardEvent) =>
    typed.current.text !== "" && event.timeStamp - typed.current.at < PAUSE;
  return {
    isTyping,
    find(event, names, at) {
      const { key } = event;
      if ([...key].length !== 1 || event.ctrlKey || event.metaKey || event.altKey) return -1;
      const text = (isTyping(event) ? typed.current.text : "") + key.toLowerCase();
      if (text === " ") return -1;
      typed.current = { text, at: event.timeStamp };
      const starts = (what: string, from: number) => {
        for (let step = 0; step < names.length; step += 1) {
          const index = (Math.max(from, 0) + step) % names.length;
          if (names[index]?.toLowerCase().startsWith(what)) return index;
        }
        return -1;
      };
      const first = [...text][0] ?? "";
      const found = starts(text, text === first ? at + 1 : at);
      if (found !== -1 || [...text].some((letter) => letter !== first)) return found;
      typed.current.text = first;
      return starts(first, at + 1);
    },
  };
}

/** Moves real focus to an item and brings it into view. */
export function focusItem(item: HTMLElement | undefined): void {
  item?.focus({ preventScroll: true });
  item?.scrollIntoView?.({ block: "nearest" });
}

/**
 * A press that opened a list chooses where it is let go only if it lasted this long, in milliseconds, and
 * went this far. A hand that holds still, or shakes, is only a slow click.
 */
const DRAG = 200;
const DRAG_FAR = 10;

export type OpenedBy = "pointer" | "ArrowUp" | "key";

interface PressProps {
  onMouseDown: (event: React.MouseEvent<HTMLElement>) => void;
  onClick: (event: React.MouseEvent<HTMLElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
}

/** The item that the pointer last moved onto. */
interface Aim {
  item: Element;
  place: string;
  /** Not when it was blocked then, or had itself come under a pointer that rested. */
  isOffered: boolean;
}

/** The press that opened a list and is not over yet. */
interface Hold {
  at: number;
  x: number;
  y: number;
  aim: Aim | null;
}
export type Held = RefObject<Hold | null>;

/**
 * Opens a list as the mouse goes down, so that one press can open it, move and choose. A click
 * without a press is the keyboard, or a screen reader. The open list ends the press with `useRelease`.
 */
export function usePress(
  open: boolean,
  toggle: (open: boolean, by: OpenedBy) => void,
): { press: PressProps; held: Held } {
  const pressed = useRef(false);
  const held: Held = useRef(null);
  const press: PressProps = {
    onMouseDown(event) {
      if (event.button !== 0 || event.ctrlKey || isBlocked(event.currentTarget)) return;
      // The browser would move focus back to the button after the list has taken it.
      event.preventDefault();
      pressed.current = true;
      const { timeStamp: at, clientX: x, clientY: y } = event;
      if (!open) held.current = { at, x, y, aim: null };
      toggle(!open, "pointer");
    },
    onClick(event) {
      const again = pressed.current && event.detail !== 0;
      pressed.current = false;
      if (!again && !isBlocked(event.currentTarget)) toggle(!open, "key");
    },
    onKeyDown(event) {
      if (open || event.defaultPrevented || isBlocked(event.currentTarget)) return;
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      event.preventDefault();
      toggle(true, event.key === "ArrowUp" ? "ArrowUp" : "key");
    },
  };
  return { press, held };
}

/** What this file sets itself as the pointer moves. Any other change in a list is news. */
const OWN: readonly (string | null)[] = ["data-highlighted", "aria-activedescendant"];
const ANY = { attributes: true, characterData: true, childList: true, subtree: true };

const placeIn = ({ left, top, width, height }: DOMRect) =>
  [left, top, width, height].map(Math.round).join();

/**
 * Chooses the item of this list that the press which opened it is let go on, if that item could be chosen
 * from the moment the pointer moved onto it. Whatever changes in the list from then on ends the press, even
 * if it changes back: a refresh may have put Delete under a hand that rests, or made it possible.
 */
export function useRelease(popup: RefObject<HTMLElement | null>, held: Held | undefined): void {
  useEffect(() => {
    const { current: list } = popup;
    if (!held?.current || !list) return;
    const cancel = () => {
      held.current = null;
    };
    const check = (news: readonly MutationRecord[]) => {
      const aim = held.current?.aim;
      if (!aim) return;
      const isSame = news.every(({ attributeName }) => OWN.includes(attributeName));
      if (!isSame || placeIn(aim.item.getBoundingClientRect()) !== aim.place) cancel();
    };
    const watcher = new MutationObserver(check);
    watcher.observe(list, ANY);
    const nameId = list.getAttribute("aria-labelledby");
    const name = nameId && document.getElementById(nameId);
    if (name) watcher.observe(name, ANY);
    const look = () => check(watcher.takeRecords());

    let [x, y] = [held.current.x, held.current.y];
    const move = ({ target, clientX, clientY }: globalThis.MouseEvent) => {
      look();
      // A browser may report a pointer that rests when the page moves under it.
      if (!held.current || (clientX === x && clientY === y)) return;
      const item = itemAt(target);
      if (item !== held.current.aim?.item) {
        const at = item?.getBoundingClientRect();
        const wasOver = at && x >= at.left && x < at.right && y >= at.top && y < at.bottom;
        const isOffered = !!item && !wasOver && !isBlocked(item);
        held.current.aim = item && at ? { item, place: placeIn(at), isOffered } : null;
      }
      [x, y] = [clientX, clientY];
    };
    const release = ({ button, timeStamp, target, clientX, clientY }: globalThis.MouseEvent) => {
      if (button !== 0) return;
      look();
      const { current: from } = held;
      cancel();
      const item = itemAt(target);
      // A sheet comes up over the very button that opened it, and may end with Delete.
      if (!from?.aim?.isOffered || from.aim.item !== item || item.closest("[data-sheet]")) return;
      const isFar = Math.hypot(clientX - from.x, clientY - from.y) >= DRAG_FAR;
      if (list.contains(item) && isFar && timeStamp - from.at > DRAG) item.click();
    };
    const end = new AbortController();
    const { signal } = end;
    document.addEventListener("mousemove", move, { signal });
    document.addEventListener("mouseup", release, { signal });
    document.addEventListener("pointercancel", cancel, { signal });
    document.addEventListener("scroll", look, { capture: true, passive: true, signal });
    window.addEventListener("resize", look, { signal });
    window.addEventListener("blur", cancel, { signal });
    return () => {
      end.abort();
      watcher.disconnect();
      // Strict Mode runs this too, for a list that stays.
      if (!list.isConnected) cancel();
    };
  }, [popup, held]);
}

/** Focuses the item a list should start on, or the list when a mouse opened it. */
export function useFirstFocus(popup: RefObject<HTMLElement | null>, by: OpenedBy): void {
  const opened = useRef(by);
  useLayoutEffect(() => {
    const all = itemsIn(popup.current);
    const free = all.filter((item) => !isBlocked(item));
    const chosen = all.find((item) => item.getAttribute("aria-selected") === "true");
    const start = opened.current === "ArrowUp" ? free[free.length - 1] : (free[0] ?? all[0]);
    const target = chosen ?? (opened.current === "pointer" ? undefined : start);
    if (target) focusItem(target);
    else popup.current?.focus({ preventScroll: true });
  }, [popup]);
}

const namesOf = (items: readonly { name: string }[]) => items.map(({ name }) => name);

const light = (event: FocusEvent, on: boolean) =>
  itemAt(event.target)?.toggleAttribute("data-highlighted", on);

/**
 * The keys and the pointer of a menu or a list whose items take focus. The highlight is an attribute
 * set here and not a state, so moving through a long list draws nothing again.
 */
export function useItems({
  popup,
  opener,
  items: given,
  loop,
  close,
}: {
  popup: RefObject<HTMLElement | null>;
  opener: RefObject<HTMLElement | null>;
  /** Every item in order. Typing finds it by its name, which is empty for one it skips. */
  items: readonly { id: string; name: string }[];
  loop: boolean;
  close: () => void;
}) {
  const typeahead = useTypeahead();
  const last = useRef({ id: "", at: -1 });
  // New items may leave out the one that had focus, or draw it as another element. The keys still
  // belong to the list then, and go on from the same item, or else from what is now in its place.
  useLayoutEffect(() => {
    const { activeElement } = document;
    if (activeElement !== null && activeElement !== document.body) return;
    const items = itemsIn(popup.current);
    const same = given.findIndex(({ id }) => id === last.current.id);
    const next = items[same === -1 ? Math.min(last.current.at, items.length - 1) : same];
    if (next) focusItem(next);
    else popup.current?.focus({ preventScroll: true });
  });
  return {
    onFocus(event: FocusEvent) {
      light(event, true);
      const item = itemAt(event.target);
      const at = item ? itemsIn(popup.current).indexOf(item) : -1;
      last.current = { id: given[at]?.id ?? "", at };
    },
    onBlur: (event: FocusEvent) => light(event, false),
    onPointerMove(event: PointerEvent) {
      const item = itemAt(event.target);
      if (event.pointerType !== "touch" && item && item !== document.activeElement) {
        item.focus({ preventScroll: true });
      }
    },
    onPointerLeave(event: PointerEvent) {
      if (event.pointerType !== "touch") popup.current?.focus({ preventScroll: true });
    },
    onKeyDown(event: KeyboardEvent) {
      const { key } = event;
      const items = itemsIn(popup.current);
      const item = itemAt(event.target);
      const at = item ? items.indexOf(item) : -1;
      if (key === "Tab") {
        // From the control, so that the key goes on to what is beside it.
        opener.current?.focus({ preventScroll: true });
        close();
        return;
      }
      if (key === "Enter" || (key === " " && !typeahead.isTyping(event))) {
        // A held key must not press what it has just opened.
        if (event.repeat) event.preventDefault();
        else if (item && !(key === "Enter" && item instanceof HTMLAnchorElement)) {
          event.preventDefault();
          item.click();
        }
        return;
      }
      const next = moveTo(key, at, items.length, loop) ?? typeahead.find(event, namesOf(given), at);
      if (next !== -1) focusItem(items[next]);
      if (next !== -1 || key === " ") event.preventDefault();
    },
  };
}
