/*
 * Two things that toasts need while something else is on the screen: a place where they cover no open dialog, and
 * that a tap meant for one never reaches what is under it.
 */

const DIALOGS =
  ':is(dialog[open], [role="dialog"], [role="alertdialog"]):not(.pg-dialog, .pg-sidebar)';
const SPACE = 8;
/** Less than this shows no whole line of a toast. */
const LEAST = 48;
const EVENTS = "pointerdown touchstart pointerup touchend mousedown mouseup click dblclick".split(
  " ",
);
/** How long the place that a toast left takes no tap, in milliseconds: a slow double tap, and one on its way. */
const GONE = 500;
const MOVED = 400;

const boxOf = (element: Element) => element.getBoundingClientRect();

let left: { box: DOMRect; until: number; isGone: boolean }[] = [];
let gesture: "free" | "toast" | "stopped" = "free";
let rest: ReturnType<typeof setTimeout> | undefined;

/**
 * Stops the second tap of a double tap on Dismiss, a tap on a toast that has just gone or moved, and one that
 * began on a toast and ended after it. A mouse holds the toasts while it is over them, so it needs none of this.
 */
function guard(event: Event): void {
  const { type, target } = event;
  const isOn = (target as Element).closest?.(".pg-toast");
  if (type === "pointerdown") {
    const { pointerType, clientX: x, clientY: y } = event as PointerEvent;
    const now = performance.now();
    gesture = isOn ? "toast" : "free";
    // Another toast may be where one went, and the second tap is not for that either.
    const isLate = left.some(
      ({ box, until, isGone }) =>
        until > now &&
        (isGone || !isOn) &&
        x >= box.left &&
        x <= box.right &&
        y >= box.top &&
        y <= box.bottom,
    );
    if (isLate) gesture = "stopped";
    if (pointerType === "mouse") gesture = "free";
  }
  // A key or a screen reader presses a button with a click that no finger began.
  if (type === "click" && !(event as MouseEvent).detail) return;
  if (gesture === "free" || (gesture === "toast" && isOn)) return;
  event.stopImmediatePropagation();
  if (event.cancelable) event.preventDefault();
}

/** Not for longer than it takes: a page that may stop a touch scrolls only once its script has answered. */
const listen = (isOn: boolean) => {
  for (const type of EVENTS) {
    // The same function twice is one listener.
    if (isOn) window.addEventListener(type, guard, { capture: true, passive: false });
    else window.removeEventListener(type, guard, true);
  }
};

/** Looks after the toasts for as long as there are any. Returns what ends it. */
export function guardToasts(toasts: HTMLElement, onHidden: (hidden: boolean) => void): () => void {
  if (typeof ResizeObserver !== "function") return () => {};
  let dialogs: Element[] = [];
  let places = new Map<Element, DOMRect>();

  const follow = () => {
    const time = performance.now();
    left = left.filter(({ until }) => until > time);
    const now = new Map([...toasts.children].map((one) => [one, boxOf(one)]));
    for (const [one, box] of places) {
      const next = now.get(one);
      if (!next) left.push({ box, until: time + GONE, isGone: true });
      else if (Math.abs(next.top - box.top) > 9)
        left.push({ box, until: time + MOVED, isGone: false });
    }
    places = now;
  };

  /**
   * They stay where they are, unless they would cover an open dialog there. Then they get the larger room, above
   * or under it, and scroll in that. Without any room they wait until the dialog closes. The library's own
   * dialogs make room by themselves.
   */
  const place = () => {
    const { style } = toasts;
    style.cssText = "";
    const usual = boxOf(toasts);
    let above = usual.bottom;
    let below = 0;
    for (const { left, right, top, bottom } of dialogs.map(boxOf)) {
      if (left >= usual.right || right <= usual.left || top === bottom) continue;
      above = Math.min(above, top);
      below = Math.max(below, bottom);
    }
    let isHidden = false;
    if (above < usual.bottom && below > usual.top) {
      const under = document.documentElement.clientHeight - below;
      const edge = above < under ? "bottom" : "top";
      const room = Math.max(above, under) - 2 * SPACE;
      isHidden = room < LEAST;
      style.cssText = `top:auto;bottom:auto;${edge}:calc(${SPACE}px + env(safe-area-inset-${edge}));max-height:calc(${room}px - env(safe-area-inset-${edge}))`;
      if (isHidden) style.cssText += ";max-height:0;visibility:hidden";
    }
    onHidden(isHidden);
    follow();
  };

  // Told before the browser paints, so no dialog comes or grows under a toast.
  const sizes = new ResizeObserver(place);
  const look = () => {
    const now = [...document.querySelectorAll(DIALOGS)].filter(
      (one) => !one.matches(".pg-sidebar"),
    );
    if (now.length !== dialogs.length || now.some((one, index) => one !== dialogs[index])) {
      dialogs = now;
      sizes.disconnect();
      for (const one of [toasts, ...dialogs]) sizes.observe(one);
      place();
      // One that slides in is elsewhere until it has.
      const moves = dialogs.flatMap((one) => one.getAnimations().map(({ finished }) => finished));
      Promise.allSettled(moves).then(place);
    } else follow();
  };
  const changes = new MutationObserver(look);
  changes.observe(document.body, {
    subtree: true,
    childList: true,
    attributeFilter: ["open", "role", "hidden"],
  });
  window.addEventListener("resize", place);
  toasts.addEventListener("scroll", follow);
  sizes.observe(toasts);
  clearTimeout(rest);
  listen(true);
  look();
  return () => {
    follow();
    changes.disconnect();
    sizes.disconnect();
    window.removeEventListener("resize", place);
    toasts.removeEventListener("scroll", follow);
    toasts.style.cssText = "";
    onHidden(false);
    // The last toast may still get the second tap.
    clearTimeout(rest);
    rest = setTimeout(listen, GONE, false);
  };
}
