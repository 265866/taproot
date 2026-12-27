import { PHONE_QUERY } from "../hooks/useMediaQuery";

/*
 * Two things that toasts need while something else is on the screen: a place where they cover no open dialog, and
 * that a tap meant for one never reaches what is under it. `ToastHost` fetches this once the page has started.
 */

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const DIALOGS = 'dialog[open], [role="dialog"], [role="alertdialog"]';
const SPACE = 8;
/** Less than this shows no whole line of a toast. */
const LEAST = 48;
/** What is left of a dialog's scrolling part, however many toasts there are. */
const LEAST_BODY = 64;

const isPhone = () => window.matchMedia(PHONE_QUERY).matches;

const openDialogs = (toasts: HTMLElement) =>
  [...document.querySelectorAll<HTMLElement>(DIALOGS)].filter(
    (one) => one.offsetWidth > 0 && !one.matches(".pg-sidebar") && !toasts.contains(one),
  );

/** Where a dialog is. One of the library's makes room for toasts by itself, but not below what it needs. */
function boxOf(dialog: HTMLElement, height: number): Box {
  const { left, top, right, bottom } = dialog.getBoundingClientRect();
  if (!dialog.matches(".pg-dialog")) return { left, top, right, bottom };
  let need = 2 + Number.parseFloat(getComputedStyle(dialog).paddingBottom);
  for (const part of dialog.children) {
    need += part.matches(".pg-dialog-body")
      ? Math.min(part.scrollHeight, LEAST_BODY)
      : (part as HTMLElement).offsetHeight;
  }
  const from = isPhone() ? height - need : 2 * SPACE;
  return { left, top: from, right, bottom: from + need };
}

/**
 * Keeps toasts where they are, unless they would cover an open dialog there. Then they get the room above or under
 * it, and scroll in that. Without any room they wait until the dialog closes, which `onHidden` hears.
 */
function placeToasts(toasts: HTMLElement, onHidden: (hidden: boolean) => void): () => void {
  let dialogs: HTMLElement[] = [];
  const place = () => {
    const { style } = toasts;
    style.cssText = "";
    const { clientHeight: height } = document.documentElement;
    const usual = toasts.getBoundingClientRect();
    const boxes = dialogs
      .map((one) => boxOf(one, height))
      .filter(({ left, right }) => left < usual.right && right > usual.left);
    const above = Math.min(...boxes.map(({ top }) => top));
    const below = Math.max(...boxes.map(({ bottom }) => bottom));
    if (boxes.length === 0 || usual.bottom + SPACE <= above || usual.top - SPACE >= below) {
      onHidden(false);
      return;
    }
    const wanted = usual.height + 2 * SPACE;
    const isAbove = isPhone()
      ? above >= Math.min(wanted, height - below)
      : height - below < Math.min(wanted, above);
    const edge = isAbove ? "top" : "bottom";
    style.top = "auto";
    style.bottom = "auto";
    style[edge] = `calc(${SPACE}px + env(safe-area-inset-${edge}))`;
    const { top, bottom } = toasts.getBoundingClientRect();
    const room = Math.floor(isAbove ? above - top : bottom - below) - SPACE;
    style.maxHeight = `${Math.max(0, room)}px`;
    const isHidden = room < LEAST;
    if (isHidden) style.cssText += "max-height: 0; visibility: hidden";
    onHidden(isHidden);
  };

  // Told before the browser paints, so no dialog comes or grows under a toast.
  const sizes = new ResizeObserver(place);
  const look = () => {
    const now = openDialogs(toasts);
    if (now.length === dialogs.length && now.every((one, index) => one === dialogs[index])) return;
    dialogs = now;
    sizes.disconnect();
    for (const one of [toasts, ...dialogs]) sizes.observe(one);
    place();
    // One that slides in is elsewhere until it has.
    const moves = dialogs.flatMap((one) => one.getAnimations().map(({ finished }) => finished));
    if (moves.length > 0) void Promise.allSettled(moves).then(place);
  };
  const changes = new MutationObserver(look);
  const attributeFilter = ["open", "role", "hidden", "class", "style"];
  changes.observe(document.body, { subtree: true, childList: true, attributeFilter });
  window.addEventListener("resize", place);
  sizes.observe(toasts);
  look();
  return () => {
    changes.disconnect();
    sizes.disconnect();
    window.removeEventListener("resize", place);
    toasts.style.cssText = "";
    onHidden(false);
  };
}

/** How long the place that a toast left takes no tap, in milliseconds: a slow double tap, and one on its way. */
const GONE = 500;
const MOVED = 400;
const EVENTS = [
  "pointerdown",
  "touchstart",
  "pointerup",
  "touchend",
  "mousedown",
  "mouseup",
  "click",
  "dblclick",
] as const;

let left: { box: Box; until: number; isGone: boolean }[] = [];
let gesture: "free" | "toast" | "stopped" = "free";

const isOnToast = ({ target }: Event) =>
  target instanceof Element && target.closest(".pg-toast") !== null;

function begin(event: PointerEvent): typeof gesture {
  if (event.pointerType === "mouse") return "free";
  const { clientX: x, clientY: y } = event;
  const now = performance.now();
  left = left.filter(({ until }) => until > now);
  const isOn = isOnToast(event);
  const isStopped = left.some(
    // Another toast may be where one went, and the second tap is not for that either.
    ({ box, isGone }) =>
      (isGone || !isOn) && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom,
  );
  if (isStopped) return "stopped";
  return isOn ? "toast" : "free";
}

function guard(event: Event): void {
  if (event.type === "pointerdown") gesture = begin(event as PointerEvent);
  // A key or a screen reader presses a button with a click that no finger began.
  if (event.type === "click" && (event as MouseEvent).detail === 0) return;
  if (gesture === "free" || (gesture === "toast" && isOnToast(event))) return;
  event.stopImmediatePropagation();
  if (event.cancelable) event.preventDefault();
}

let rest: ReturnType<typeof setTimeout> | undefined;
/** Not for longer than it takes: a page that may stop a touch scrolls only once its script has answered. */
const stopGuard = () => {
  gesture = "free";
  for (const type of EVENTS) window.removeEventListener(type, guard, { capture: true });
};

/**
 * Stops the second tap of a double tap on Dismiss, a tap on a toast that has just gone or moved, and one that
 * began on a toast and ended after it. A mouse holds the toasts while it is over them, so it needs none of this.
 */
function guardTaps(toasts: HTMLElement): () => void {
  /** From the layout, because a toast slides in. */
  const read = () => {
    const frame = toasts.getBoundingClientRect();
    return new Map(
      [...toasts.querySelectorAll<HTMLElement>(".pg-toast")].map((one): [string, Box] => {
        const left = frame.left + one.offsetLeft;
        const top = frame.top + one.offsetTop - toasts.scrollTop;
        const box = {
          left,
          top: Math.max(top, frame.top),
          right: left + one.offsetWidth,
          bottom: Math.min(top + one.offsetHeight, frame.bottom),
        };
        return [one.getAttribute("data-toast") ?? "", box];
      }),
    );
  };
  let places = read();
  const follow = () => {
    const now = read();
    const time = performance.now();
    left = left.filter(({ until }) => until > time);
    for (const [id, box] of places) {
      const next = now.get(id);
      if (!next) left.push({ box, until: time + GONE, isGone: true });
      else if (Math.abs(next.top - box.top) > 2 || next.left !== box.left)
        left.push({ box, until: time + MOVED, isGone: false });
    }
    places = now;
  };
  const settle = () => {
    places = read();
  };

  clearTimeout(rest);
  // The same function twice is one listener.
  for (const type of EVENTS)
    window.addEventListener(type, guard, { capture: true, passive: false });
  const changes = new MutationObserver(follow);
  changes.observe(toasts, { childList: true, subtree: true, attributeFilter: ["style"] });
  const sizes = new ResizeObserver(follow);
  sizes.observe(toasts);
  toasts.addEventListener("scroll", settle);
  return () => {
    follow();
    changes.disconnect();
    sizes.disconnect();
    toasts.removeEventListener("scroll", settle);
    // The last toast may still get the second tap.
    clearTimeout(rest);
    rest = setTimeout(stopGuard, GONE);
  };
}

/** Looks after the toasts for as long as there are any. Returns what ends it. */
export function guardToasts(toasts: HTMLElement, onHidden: (hidden: boolean) => void): () => void {
  if (typeof ResizeObserver !== "function") return () => {};
  const ends = [guardTaps(toasts), placeToasts(toasts, onHidden)];
  return () => {
    for (const end of ends) end();
  };
}
