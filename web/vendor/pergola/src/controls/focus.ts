import {
  type RefCallback,
  type RefObject,
  useCallback,
  useInsertionEffect,
  useLayoutEffect,
  useRef,
} from "react";
import { MAIN_ID } from "../layout/SkipLink";

/** Where focus was, with enough to find it again after a refresh has rebuilt it. */
export interface Place {
  element: HTMLElement;
  /** Empty when something else on the page had the same name, so another row is never picked. */
  name: string;
  /** The dialog or list of toasts it was in. */
  holder: Holder | null;
}

/** Something that takes focus for a while and gives it back. */
interface Holder {
  element: HTMLElement;
  open: boolean;
  outer: Place | null;
}

const holders = new WeakMap<Element, Holder>();

const nameOf = (element: HTMLElement): string =>
  (
    element.getAttribute("aria-label") ??
    (element instanceof HTMLInputElement ? element.labels?.[0]?.textContent : null) ??
    element.textContent ??
    ""
  ).trim();

const namesakes = (tag: string, name: string): HTMLElement[] =>
  [...document.getElementsByTagName(tag)].filter(
    (other): other is HTMLElement => other instanceof HTMLElement && nameOf(other) === name,
  );

const canFocus = (element: HTMLElement): boolean =>
  element.isConnected &&
  element !== document.body &&
  !element.matches(":disabled") &&
  element.closest("[hidden], [inert]") === null &&
  (typeof element.checkVisibility !== "function" || element.checkVisibility());

function holderOf(element: Element): Holder | null {
  for (let node: Element | null = element; node; node = node.parentElement) {
    const holder = holders.get(node);
    if (holder) return holder;
  }
  return null;
}

/** Remembers what has focus now, or null when nothing does. */
export function markPlace(element: Element | null = document.activeElement): Place | null {
  if (!(element instanceof HTMLElement) || element === document.body) return null;
  // What only a script can focus, such as a toast, is no control that somebody would look for again.
  const name = element.tabIndex < 0 ? "" : nameOf(element);
  const only = name !== "" && namesakes(element.tagName, name).length === 1;
  return { element, name: only ? name : "", holder: holderOf(element) };
}

/** A control by itself, without a search of the page for others of its name. */
export const placeOf = (element: HTMLElement): Place => ({
  element,
  name: "",
  holder: holderOf(element),
});

/** The same control, the one that took its place, what it was in, or what had focus before that. */
function find(place: Place | null): HTMLElement | null {
  if (!place) return null;
  const { element, name, holder } = place;
  if (canFocus(element)) return element;
  const sameId = element.id ? document.getElementById(element.id) : null;
  if (sameId && canFocus(sameId)) return sameId;
  if (name) {
    const [again, ...others] = namesakes(element.tagName, name).filter(canFocus);
    if (again && others.length === 0) return again;
  }
  if (!holder) return null;
  return holder.open && canFocus(holder.element) ? holder.element : find(holder.outer);
}

const WATCH = 5000;
let stopWatching: (() => void) | null = null;

/**
 * Follows a control that focus has just gone back to. Deleting a row, or the refresh after it, often
 * removes or disables the button that asked, and focus would drop to the top of the page.
 */
function watch(target: HTMLElement, place: Place | null): void {
  stopWatching?.();
  const stop = () => {
    observer.disconnect();
    clearTimeout(timer);
    document.removeEventListener("focusin", moved, true);
    if (stopWatching === stop) stopWatching = null;
  };
  const moved = (event: FocusEvent) => {
    if (event.target !== target) stop();
  };
  const observer = new MutationObserver(() => {
    if (target.isConnected && !target.matches(":disabled")) return;
    stop();
    const { activeElement } = document;
    // A browser takes focus from a disabled button only when it draws the next frame.
    if (activeElement === document.body || activeElement === null || activeElement === target) {
      returnTo(place);
    }
  });
  const timer = setTimeout(stop, WATCH);
  stopWatching = stop;
  observer.observe(document.body, { childList: true, subtree: true });
  observer.observe(target, { attributeFilter: ["disabled"] });
  document.addEventListener("focusin", moved, true);
}

/** Gives focus back to a place, or to the page's content when that is gone for good. */
export function returnTo(place: Place | null): void {
  const found = find(place);
  const target = found ?? document.getElementById(MAIN_ID) ?? document.querySelector("main");
  if (!target) return;
  if (!found && !target.hasAttribute("tabindex")) target.tabIndex = -1;
  target.focus({ preventScroll: true });
  if (found) watch(found, place);
}

/** Makes an element give focus back to `outer` once it closes. */
export function hold(element: HTMLElement, outer: Place | null): Holder {
  const holder: Holder = { element, open: true, outer };
  holders.set(element, holder);
  return holder;
}

/**
 * Focus for a popup that the app opens and closes. It goes back as soon as the popup closes, not
 * after its animation, and never away from something the app or the reader has moved to meanwhile.
 */
export function useReturnFocus(
  open: boolean,
  final?: RefObject<HTMLElement | null> | undefined,
): RefCallback<HTMLElement> {
  const place = useRef<Place | null>(null);
  const holder = useRef<Holder | null>(null);
  const isOpen = useRef(false);
  const latest = useRef(final);
  useLayoutEffect(() => {
    latest.current = final;
  });

  // Before any layout effect, because the popup moves focus in one of those.
  useInsertionEffect(() => {
    if (open) place.current = markPlace();
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    isOpen.current = true;
    if (holder.current) holder.current.open = true;
    return () => {
      isOpen.current = false;
      const { current: held } = holder;
      if (held) held.open = false;
      // After the commit, so a control that it removed is known to be gone.
      queueMicrotask(() => {
        if (isOpen.current) return;
        const { activeElement } = document;
        const lost = activeElement === null || activeElement === document.body;
        if (!lost && !held?.element.contains(activeElement)) return;
        const chosen = latest.current?.current ?? null;
        returnTo(
          chosen
            ? { element: chosen, name: "", holder: place.current?.holder ?? null }
            : place.current,
        );
      });
    };
  }, [open]);

  return useCallback((element: HTMLElement | null) => {
    if (element) holder.current = hold(element, place.current);
  }, []);
}
