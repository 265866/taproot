import {
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useMediaQuery } from "../hooks/useMediaQuery";
import {
  IconAlert,
  IconCheckCircle,
  IconCircleAlert,
  type IconComponent,
  IconInfo,
  IconX,
} from "../lib/icons";
import type { ActionItem } from "../lib/types";
import { useLabels } from "../provider/context";
import { isLayerOpen, useCover } from "../provider/layers";
import { useText } from "../provider/text";
import { Button } from "./Button";
import { isGiven } from "./field";
import { hold, markPlace, type Place, returnTo } from "./focus";
import { IconButton } from "./IconButton";
import { LinkButton } from "./LinkButton";
import { reachOverDialogs } from "./overDialog";
import { DEFAULT_MAX, isProblem, type ToastItem, toasts } from "./toastStore";

export interface ToastOptions {
  /** "ok" and "info" leave on their own. "warning" and "danger" stay until dismissed. */
  tone?: "ok" | "info" | "warning" | "danger" | undefined;
  title: ReactNode;
  detail?: ReactNode | undefined;
  /** One thing to do about it, such as Undo or a link. */
  action?: ActionItem | undefined;
  /**
   * What it is about, such as an item's id. A newer toast about the same thing replaces the older
   * one, and `dismissToast` can clear it once that thing is opened.
   */
  about?: string | undefined;
  /** Milliseconds, or false to stay. Defaults to 4000, and 8000 with an action. */
  duration?: number | false | undefined;
}

/** Shows a toast, from anywhere. Returns an id for `dismissToast`. Needs one `ToastHost`. */
export function toast(options: ToastOptions): string {
  return toasts.add(options);
}

/** Dismisses a toast by its id, or every toast about something. */
export function dismissToast(target: string | { about: string }): void {
  toasts.remove(target);
}

/** Clears everything, such as at sign-out. */
export function clearToasts(): void {
  toasts.clear();
}

export interface ToastHostProps {
  /** How many show at once. Older quiet ones leave first, and a problem never does. Defaults to 3. */
  max?: number | undefined;
}

const ICONS: Record<"ok" | "info" | "warning" | "danger", IconComponent> = {
  ok: IconCheckCircle,
  info: IconInfo,
  warning: IconAlert,
  danger: IconCircleAlert,
};

const FOCUSABLE = "a[href], button";

/** Counts down only while nothing holds the toasts, and keeps what was left when it stops. */
function useLeave(item: ToastItem, held: boolean): void {
  const { id, options } = item;
  const usual = options.action ? 8000 : 4000;
  const duration = options.duration ?? (isProblem(options) ? false : usual);
  useEffect(() => {
    if (duration === false || held) return;
    const left = item.left ?? duration;
    const started = performance.now();
    const timer = setTimeout(() => toasts.remove(id), left);
    return () => {
      clearTimeout(timer);
      item.left = Math.max(0, left - (performance.now() - started));
    };
  }, [item, id, duration, held]);
}

/**
 * For so many milliseconds a toast has to stand still before it takes a press, and the place of one that has left
 * takes the press for nothing: a slow double tap, or a finger on its way to what was there a moment ago.
 */
const STILL = 400;

/** The part of a card that the list shows, on the screen. */
interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

/** One toast. `gone` is where it was, for one that has left the list. */
interface Slot {
  item: ToastItem;
  gone: Box | null;
}

/** What is on the screen. It follows what there is to say, but never under a finger. */
interface View {
  places: readonly Slot[];
  isOver: boolean;
}

/** Too low for three toasts, and a dialog keeps 320px. */
const LOW = "(max-height: 599.98px)";
const LOW_UNDER = "(max-height: 759.98px)";

function useView(region: RefObject<HTMLElement | null>, max: number, isPressed: boolean) {
  const all = useSyncExternalStore(toasts.subscribe, toasts.get, toasts.getServer);
  const cover = useCover();
  const isOver = cover === "dialog";
  const isLow = useMediaQuery(isOver ? LOW_UNDER : LOW);
  const [view, setView] = useState<View>({ places: [], isOver });
  useLayoutEffect(() => {
    if (isPressed) return;
    const wanted = all
      .filter(({ options }) => !cover || (isOver && options.tone === "danger"))
      .slice(isLow ? -1 : -Math.max(1, max));
    const boxOf = ({ id }: ToastItem): Box => {
      const { current: list } = region;
      const card = list?.querySelector(`[data-toast="${id}"]`);
      if (!list || !card) return { top: 0, left: 0, width: 0, height: 0 };
      const [own, room] = [card.getBoundingClientRect(), list.getBoundingClientRect()];
      const top = Math.max(own.top, room.top);
      const height = Math.max(0, Math.min(own.bottom, room.bottom) - top);
      return { top, left: own.left, width: own.width, height };
    };
    const places = [
      ...wanted.map((item) => ({ item, gone: null })),
      // One that only waits is not in the page at all. Nor is a place under what an app has opened over the page.
      ...view.places
        .filter(({ item }) => !all.includes(item) && cover !== "all")
        .map(({ item, gone }) => ({ item, gone: gone ?? boxOf(item) })),
    ].sort((a, b) => a.item.number - b.item.number);
    const isSame = ({ item, gone }: Slot, index: number) =>
      item === view.places[index]?.item && gone === view.places[index]?.gone;
    if (places.length === view.places.length && places.every(isSame) && isOver === view.isOver) {
      return;
    }
    setView({ places, isOver });
  });
  const forget = useCallback(
    (item: ToastItem) =>
      setView((now) => ({ ...now, places: now.places.filter((place) => place.item !== item) })),
    [],
  );
  return { ...view, view, forget };
}

/** Lies over where a toast was, and over what has moved there, for a finger that was on its way. */
function Gone({
  item,
  box,
  held,
  onEnd,
}: {
  item: ToastItem;
  box: Box;
  held: boolean;
  onEnd: (item: ToastItem) => void;
}): ReactElement {
  useEffect(() => {
    if (held) return;
    const timer = setTimeout(onEnd, STILL, item);
    return () => clearTimeout(timer);
  }, [held, item, onEnd]);
  return <div className="pg-toast-place" style={{ ...box }} />;
}

/** What the page places the list by: its strip and banner above, and its bars below. */
const EDGES = ["--pg-sticky-top", "--pg-bottom-inset"] as const;
const edgesOf = (list: Element) =>
  EDGES.map((name) => getComputedStyle(list).getPropertyValue(name));

/** Keeps the list where it is on the screen, whatever comes or goes on the page. */
function pin(list: HTMLElement): void {
  if (list.style.getPropertyValue(EDGES[0])) return;
  const [top = "", bottom = ""] = edgesOf(list);
  list.style.setProperty(EDGES[0], top);
  list.style.setProperty(EDGES[1], bottom);
}

/**
 * Since when each toast is where it is on the screen. `note` looks again. When it is the reader who scrolls, nothing has
 * moved under them.
 */
function useSpots(region: RefObject<HTMLElement | null>) {
  const spots = useRef(new Map<string, { top: number; since: number }>());
  const note = (isReader: boolean) => {
    const { current: list } = region;
    const cards = list?.querySelectorAll<HTMLElement>(".pg-toast") ?? [];
    const before = spots.current;
    spots.current = new Map();
    if (!list || cards.length === 0) return;
    // Not where the card is drawn, which slides in.
    const start = list.getBoundingClientRect().top - list.scrollTop;
    for (const card of cards) {
      const id = card.getAttribute("data-toast") ?? "";
      const top = start + card.offsetTop;
      const old = before.get(id);
      const isSame = old && (isReader || Math.abs(old.top - top) < 1);
      spots.current.set(id, { top, since: isSame ? old.since : performance.now() });
    }
  };
  const isStill = (card: Element | null) => {
    const spot = spots.current.get(card?.getAttribute("data-toast") ?? "");
    return spot !== undefined && performance.now() - spot.since >= STILL;
  };
  return { note, isStill };
}

/** Until when a press holds the list if nothing is heard of its end, such as of a pen that was lifted elsewhere. */
const LONGEST = 3000;

interface Press {
  /** The button or link that it began on. */
  on: Element | null;
  isReady: boolean;
  /** Lifted, and the click may still come. */
  isUp: boolean;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Nothing in the list changes from the moment a finger or a button goes down on it until the click that comes of it.
 * And such a click counts only for the control that it began on, once that had stood still. A key, a screen reader
 * and a script press with a click alone, which always counts.
 */
function usePresses(isStill: (card: Element | null) => boolean) {
  const [isPressed, setPressed] = useState(false);
  /** By their pointers. What is not in here any more counts for nothing. */
  const [presses] = useState(() => new Map<number, Press>());
  const drop = useCallback(
    (pointer: number) => {
      clearTimeout(presses.get(pointer)?.timer);
      presses.delete(pointer);
      if (presses.size === 0) setPressed(false);
    },
    [presses],
  );
  const keep = (pointer: number, press: Omit<Press, "timer">) => {
    clearTimeout(presses.get(pointer)?.timer);
    const timer = setTimeout(drop, press.isUp ? STILL : LONGEST, pointer);
    presses.set(pointer, { ...press, timer });
    setPressed(true);
  };
  useEffect(() => {
    if (!isPressed) return;
    const end = () => [...presses.keys()].forEach(drop);
    window.addEventListener("blur", end);
    document.addEventListener("visibilitychange", end);
    return () => {
      window.removeEventListener("blur", end);
      document.removeEventListener("visibilitychange", end);
    };
  }, [isPressed, presses, drop]);
  return {
    isPressed,
    handlers: {
      onPointerDownCapture(event: PointerEvent<HTMLElement>) {
        pin(event.currentTarget);
        const on = (event.target as Element).closest("a, button");
        const isReady = isStill((event.target as Element).closest(".pg-toast"));
        keep(event.pointerId, { on, isReady, isUp: false });
      },
      onPointerUp({ pointerId }: PointerEvent) {
        const press = presses.get(pointerId);
        if (press) keep(pointerId, { ...press, isUp: true });
      },
      onPointerCancel: ({ pointerId }: PointerEvent) => drop(pointerId),
      onClickCapture(event: MouseEvent) {
        const target = event.target as Element;
        const { pointerId } = event.nativeEvent as globalThis.PointerEvent;
        // In WebKit, the click that a finger makes has the pointer of a mouse.
        const [pointer, press] =
          [...presses].find(([id]) => id === pointerId) ??
          [...presses].find(([, { isUp }]) => isUp) ??
          [];
        const isMeant = event.detail === 0 || (press?.isReady && press.on?.contains(target));
        // The app may have taken the toast back while the finger was down.
        if (!isMeant || !toasts.has(target.closest(".pg-toast")?.getAttribute("data-toast"))) {
          event.preventDefault();
          event.stopPropagation();
        }
        if (event.detail !== 0 && pointer !== undefined) drop(pointer);
      },
    },
    /** One that leaves with its button down ends elsewhere, which is not heard here. */
    leave({ pointerId }: PointerEvent) {
      if (presses.get(pointerId)?.isUp === false) drop(pointerId);
    },
  };
}

function ToastAction({ id, action }: { id: string; action: ActionItem }): ReactElement {
  const looks = { className: "pg-toast-action", size: "sm" as const, icon: action.icon };
  if (action.href !== undefined) {
    return (
      <LinkButton
        {...looks}
        href={action.href}
        external={action.external}
        {...(action.download === undefined ? {} : { download: action.download })}
        disabledReason={action.disabledReason}
        onClick={() => toasts.remove(id)}
      >
        {action.label}
      </LinkButton>
    );
  }
  return (
    <Button
      {...looks}
      busy={action.busy}
      disabledReason={action.disabledReason}
      onClick={() => {
        toasts.remove(id);
        action.onSelect?.();
      }}
    >
      {action.label}
    </Button>
  );
}

function ToastCard({ item, held }: { item: ToastItem; held: boolean }): ReactElement {
  const labels = useLabels();
  const text = useText();
  const { id, options } = item;
  const { tone = "info", title, detail, action } = options;
  const Icon = ICONS[tone];
  useLeave(item, held);
  const [isOld] = useState(item.isOld);
  useEffect(() => {
    item.isOld = true;
  }, [item]);
  return (
    <div
      className="pg-toast"
      data-tone={tone}
      data-toast={id}
      role={isOld ? "group" : tone === "danger" ? "alert" : "status"}
      aria-live={isOld ? "off" : undefined}
      aria-atomic="true"
      tabIndex={-1}
    >
      <Icon className="pg-toast-icon" size={16} />
      <div className="pg-toast-words">
        <div className="pg-toast-title">{text(title)}</div>
        {isGiven(detail) ? <div className="pg-toast-detail">{text(detail)}</div> : null}
        {action ? <ToastAction id={id} action={action} /> : null}
      </div>
      <IconButton
        className="pg-toast-close"
        size="sm"
        label={labels.dismiss}
        icon={<IconX size={14} />}
        onClick={() => toasts.remove(id)}
      />
    </div>
  );
}

/**
 * Shows the toasts: bottom right, above any save bar, and under the page strip on a phone. Put one
 * inside the provider.
 *
 * While a dialog of the library is open, only a problem of tone "danger" shows, and the dialog makes room for it. The
 * rest waits, and so does all while the phone's menu or a dialog that called `useLayer` is open.
 */
export function ToastHost({ max = DEFAULT_MAX }: ToastHostProps): ReactElement {
  const labels = useLabels();
  const region = useRef<HTMLElement>(null);
  const { note, isStill } = useSpots(region);
  const { isPressed, handlers, leave } = usePresses(isStill);
  const { view, places, isOver, forget } = useView(region, max, isPressed);
  const shown = places.filter(({ gone }) => gone === null);
  const any = shown.length > 0;
  const newest = shown[shown.length - 1]?.item;
  /** The list is taller than its room, and some of it out of view. */
  const [isCut, setCut] = useState(false);
  /** Where focus was before it came to the toasts. */
  const before = useRef<Place | null>(null);
  /** The place in the list of the toast that has focus, or -1. */
  const focused = useRef(-1);
  /** Set while focus moves on from a toast that has gone, which is not a new visit. */
  const moving = useRef(false);
  const [over, setOver] = useState(false);
  const [inside, setInside] = useState(false);
  const hidden = useSyncExternalStore(
    subscribeToVisibility,
    () => document.hidden,
    () => false,
  );

  useEffect(() => toasts.setMax(max), [max]);
  // Each new one is read from its title on, unless the reader is at a control in the list, which stays in view.
  useLayoutEffect(() => {
    const { current: list } = region;
    const { activeElement } = document;
    if (!newest || !list) return;
    if (list.contains(activeElement)) activeElement?.scrollIntoView({ block: "nearest" });
    else list.scrollTop = 0;
  }, [newest]);
  // Each time the list is drawn, and after all that may have moved it.
  useLayoutEffect(() => note(false));
  // A press has pinned the list. It goes where the page has it in a turn of its own, once the click has done its work.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `note` only reads refs.
  useLayoutEffect(() => {
    if (isPressed) return;
    const timer = setTimeout(() => {
      for (const name of EDGES) region.current?.style.removeProperty(name);
      note(false);
    });
    return () => clearTimeout(timer);
  }, [isPressed]);
  useLayoutEffect(() => (any ? reachOverDialogs() : undefined), [any]);

  // Pages and dialogs keep their buttons clear of this height.
  // biome-ignore lint/correctness/useExhaustiveDependencies: each view has another height.
  useLayoutEffect(() => {
    const element = region.current;
    if (!any || !element) return;
    const root = document.documentElement;
    const measure = () => {
      root.style.setProperty("--pg-toast-height", `${Math.ceil(element.offsetHeight) + 16}px`);
      // Not `scrollHeight`, which counts the way that a toast still has to slide.
      const last = [...element.querySelectorAll<HTMLElement>(".pg-toast")].pop();
      setCut(!!last && last.offsetTop + last.offsetHeight > element.clientHeight + 1);
    };
    measure();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    observer?.observe(element);
    return () => {
      observer?.disconnect();
      root.style.removeProperty("--pg-toast-height");
    };
  }, [any, view]);

  useEffect(() => {
    if (!any) {
      setOver(false);
      return;
    }
    const jump = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "F6" || event.ctrlKey || event.altKey || event.metaKey) return;
      const element = region.current;
      if (!element) return;
      event.preventDefault();
      if (element.contains(document.activeElement)) returnTo(before.current);
      else [...element.querySelectorAll<HTMLElement>(".pg-toast")].pop()?.focus();
    };
    document.addEventListener("keydown", jump);
    return () => document.removeEventListener("keydown", jump);
  }, [any]);

  // The toast that had focus may have just gone. Focus goes to the next one, then back.
  useLayoutEffect(() => {
    const element = region.current;
    if (focused.current === -1 || !element) return;
    const { activeElement } = document;
    if (activeElement !== null && activeElement !== document.body) {
      if (element.contains(activeElement)) return;
      // A dialog has taken it, and the toast may have gone before that was heard.
      focused.current = -1;
      setInside(false);
      return;
    }
    const cards = element.querySelectorAll<HTMLElement>(".pg-toast");
    const next = cards[Math.min(focused.current, cards.length - 1)];
    focused.current = -1;
    setInside(false);
    if (!next) {
      returnTo(before.current);
      return;
    }
    moving.current = true;
    next.focus({ preventScroll: true });
    moving.current = false;
  });

  const keyDown = (event: KeyboardEvent<HTMLElement>) => {
    const { target, currentTarget } = event;
    if (!(target instanceof Element)) return;
    const { toast: id } = target.closest<HTMLElement>(".pg-toast")?.dataset ?? {};
    if (event.key === "Escape" && id) {
      // Only the toast closes, not the dialog it is above.
      event.preventDefault();
      event.stopPropagation();
      toasts.remove(id);
    }
    if (event.key === "Tab" && isLayerOpen()) {
      // Past the last button, Tab would reach the page that the dialog covers.
      const stops = [...currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const last = event.shiftKey ? stops[0] : stops[stops.length - 1];
      if (
        target === last ||
        (event.shiftKey && target === currentTarget.querySelector(".pg-toast"))
      ) {
        event.preventDefault();
        returnTo(before.current);
      }
    }
  };

  return (
    <section
      className="pg-toasts"
      ref={region}
      data-over={isOver || undefined}
      role={any ? "region" : undefined}
      aria-label={any ? labels.notifications : undefined}
      aria-keyshortcuts={any ? "F6" : undefined}
      aria-live="polite"
      aria-relevant="additions"
      {...handlers}
      onScroll={() => note(true)}
      onKeyDown={keyDown}
      onPointerEnter={(event) => {
        if (event.pointerType !== "touch") setOver(true);
      }}
      onPointerLeave={(event) => {
        setOver(false);
        leave(event);
      }}
      onFocus={(event) => {
        const { relatedTarget, currentTarget, target } = event;
        if (!currentTarget.contains(relatedTarget) && !moving.current) {
          // From nowhere it comes when a dialog gives it back. The reader still came from where they did.
          before.current = markPlace(relatedTarget) ?? before.current;
          // Never open, because focus goes to a toast or back, and not to the list of them.
          hold(currentTarget, before.current).open = false;
        }
        const cards = [...currentTarget.querySelectorAll(".pg-toast")];
        focused.current = cards.findIndex((card) => card.contains(target));
        setInside(true);
      }}
      onBlur={(event) => {
        const { target, currentTarget } = event;
        // A toast that is going away also loses focus. The effect above looks after that.
        queueMicrotask(() => {
          if (!target.isConnected || currentTarget.contains(document.activeElement)) return;
          focused.current = -1;
          setInside(false);
        });
      }}
    >
      {places.map(({ item, gone }) =>
        gone === null ? (
          <ToastCard
            key={item.id}
            item={item}
            held={over || inside || hidden || isPressed || isCut}
          />
        ) : (
          <Gone key={item.id} item={item} box={gone} held={isPressed} onEnd={forget} />
        ),
      )}
    </section>
  );
}

function subscribeToVisibility(listener: () => void): () => void {
  document.addEventListener("visibilitychange", listener);
  return () => document.removeEventListener("visibilitychange", listener);
}
