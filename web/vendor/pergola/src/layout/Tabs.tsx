import {
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { reveal, useSideScroll } from "../lib/useSideScroll";
import { useLabels } from "../provider/context";
import { Link } from "../provider/link";
import { useText } from "../provider/text";
import { hasBadge, NavBadge } from "./NavBadge";
import type { NavBadgeValue } from "./nav";

export interface TabItem {
  /** Unique among the tabs. */
  id: string;
  label: string;
  icon?: ReactNode | undefined;
  count?: number | string | undefined;
  badge?: NavBadgeValue | undefined;
  /** Has changes that are not saved. */
  dirty?: boolean | undefined;
  /**
   * Keeps its place but cannot be opened. The reason is in its name, and shows under it with the
   * pointer, with focus and after a press, so a phone can read it too.
   */
  disabledReason?: string | undefined;
  /** Where it goes, when tabs are pages. Give it to all of them or none. */
  href?: string | undefined;
}

export interface TabsProps {
  /** Names the group: "Item pages". */
  label: string;
  tabs: readonly TabItem[];
  current: string;
  /** Needed for tabs without addresses. */
  onChange?: ((id: string) => void) | undefined;
  /**
   * "scroll" keeps one line and brings the current tab into view. "wrap" shows them all. Defaults
   * to "scroll".
   */
  overflow?: "scroll" | "wrap" | undefined;
  /**
   * Stays under the page strip as the page scrolls, and moves whatever sticks below it down by its
   * height. At most one on a page.
   */
  sticky?: boolean | undefined;
  /** Shown before the tabs only while they are stuck, such as the item's name. */
  stuckLead?: ReactNode | undefined;
  /** The panel of the current tab, for tabs without addresses. */
  children?: ReactNode | undefined;
}

/**
 * With addresses it is navigation: a list of links with `aria-current`. Without them it is a real
 * tab list with a panel. Only the current panel is in the page.
 */
export function Tabs({
  label,
  tabs,
  current,
  onChange,
  overflow = "scroll",
  sticky = false,
  stuckLead,
  children,
}: TabsProps): ReactElement {
  const labels = useLabels();
  const text = useText();
  const id = useId();
  const bar = useRef<HTMLElement>(null);
  const list = useRef<HTMLElement>(null);
  const [stuck, setStuck] = useState(false);
  const [reason, setReason] = useState<{ text: string; left: number } | null>(null);
  const isLinks = tabs.some((tab) => tab.href !== undefined);
  const scrolls = overflow === "scroll";
  const order = tabs.map((tab) => tab.id).join();
  const hasPanel = !isLinks && children !== undefined;

  const more = useSideScroll(list, {
    on: scrolls,
    order,
    current,
    selector: '[aria-current="page"], [aria-selected="true"]',
  });

  // Its height moves what sticks under it, and depends on how the tabs wrap.
  useLayoutEffect(() => {
    const box = bar.current;
    if (!box || !sticky) return;
    const root = document.documentElement;
    root.removeAttribute("data-pg-tabs");
    const measure = () => {
      root.style.setProperty("--pg-tabs-height", `${box.getBoundingClientRect().height}px`);
    };
    measure();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    observer?.observe(box);
    return () => {
      observer?.disconnect();
      root.style.removeProperty("--pg-tabs-height");
    };
  }, [sticky]);

  useEffect(() => {
    const box = bar.current;
    if (!box || !sticky) return;
    const look = () => {
      const line = Number.parseFloat(getComputedStyle(box).top) || 0;
      setStuck(window.scrollY > 0 && box.getBoundingClientRect().top <= line + 0.5);
    };
    look();
    window.addEventListener("scroll", look, { passive: true });
    window.addEventListener("resize", look);
    return () => {
      window.removeEventListener("scroll", look);
      window.removeEventListener("resize", look);
      setStuck(false);
    };
  }, [sticky]);

  const explain = (event: { currentTarget: Element }, why: string | undefined) => {
    if (why === undefined || !bar.current) return;
    const frame = bar.current.getBoundingClientRect();
    setReason({ text: why, left: event.currentTarget.getBoundingClientRect().left - frame.left });
  };
  const quiet = () => setReason(null);

  const move = (event: KeyboardEvent<HTMLElement>, index: number) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const count = tabs.length;
    const next = {
      ArrowRight: (index + 1) % count,
      ArrowLeft: (index - 1 + count) % count,
      Home: 0,
      End: count - 1,
    }[event.key];
    const tab = next === undefined ? undefined : tabs[next];
    if (next === undefined || !tab) return;
    event.preventDefault();
    const target = list.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next];
    if (target) {
      target.focus({ preventScroll: true });
      if (list.current) reveal(list.current, target);
    }
    if (tab.disabledReason === undefined && tab.id !== current) onChange?.(tab.id);
  };

  // One tab is always in the Tab order, also while `current` names none of them.
  const stop = Math.max(
    0,
    tabs.findIndex((tab) => tab.id === current),
  );

  const drawn = tabs.map((tab, index) => {
    const isCurrent = tab.id === current;
    const why = text(tab.disabledReason);
    const badge = hasBadge(tab.badge) ? tab.badge : undefined;
    const inside = (
      <>
        {tab.icon ? <span className="pg-tab-icon">{tab.icon}</span> : null}
        <span className="pg-tab-label">{text(tab.label)}</span>
        {tab.count === undefined ? null : <span className="pg-tab-count">{text(tab.count)}</span>}
        {badge ? (
          <>
            <NavBadge value={badge} />
            <span className="pg-sr-only">{text(badge.label)}</span>
          </>
        ) : null}
        {tab.dirty ? (
          <>
            <span className="pg-tab-dirty" aria-hidden="true" />
            <span className="pg-sr-only">{labels.unsaved}</span>
          </>
        ) : null}
        {why === undefined ? null : <span className="pg-sr-only">{why}</span>}
      </>
    );
    const hints =
      why === undefined
        ? {}
        : {
            "aria-disabled": true,
            onPointerEnter: (event: { currentTarget: Element }) => explain(event, why),
            onPointerLeave: quiet,
            onFocus: (event: { currentTarget: Element }) => explain(event, why),
            onBlur: quiet,
          };

    if (!isLinks) {
      return (
        <button
          key={tab.id}
          {...hints}
          type="button"
          role="tab"
          id={`${id}-${tab.id}`}
          className="pg-tab"
          aria-selected={isCurrent}
          aria-controls={hasPanel && isCurrent ? `${id}-panel` : undefined}
          tabIndex={index === stop ? 0 : -1}
          onClick={(event) => {
            if (why !== undefined) explain(event, why);
            else if (!isCurrent) onChange?.(tab.id);
          }}
          onKeyDown={(event) => move(event, index)}
        >
          {inside}
        </button>
      );
    }
    return (
      <li className="pg-tabs-item" key={tab.id}>
        {tab.href === undefined || why !== undefined ? (
          <button
            {...hints}
            type="button"
            className="pg-tab"
            aria-disabled
            aria-current={isCurrent ? "page" : undefined}
            onClick={(event) => explain(event, why)}
          >
            {inside}
          </button>
        ) : (
          <Link
            className="pg-tab"
            href={tab.href}
            scroll="keep"
            aria-current={isCurrent ? "page" : undefined}
            // Safari leaves a clicked link without focus. RouteFocus asks where the reader was.
            onClick={(event: MouseEvent<HTMLAnchorElement>) =>
              event.currentTarget.focus({ preventScroll: true })
            }
          >
            {inside}
          </Link>
        )}
      </li>
    );
  });

  const around = {
    className: "pg-tabs",
    "data-overflow": overflow,
    "data-sticky": sticky || undefined,
    "data-stuck": stuck || undefined,
    "data-more": more,
  };
  const lead = stuck && stuckLead ? <span className="pg-tabs-lead">{stuckLead}</span> : null;
  const tip = reason ? (
    <span
      className="pg-tabs-reason"
      aria-hidden="true"
      style={{ insetInlineStart: `max(0px, min(${reason.left}px, 100% - 260px))` }}
    >
      {reason.text}
    </span>
  ) : null;

  if (isLinks) {
    return (
      <nav {...around} aria-label={text(label)} ref={bar}>
        {lead}
        <ul
          className="pg-tabs-list"
          ref={(element) => {
            list.current = element;
          }}
        >
          {drawn}
        </ul>
        {tip}
      </nav>
    );
  }
  const strip = (
    <div
      {...around}
      ref={(element) => {
        bar.current = element;
      }}
    >
      {lead}
      <div
        className="pg-tabs-list"
        role="tablist"
        aria-label={text(label)}
        ref={(element) => {
          list.current = element;
        }}
      >
        {drawn}
      </div>
      {tip}
    </div>
  );
  if (!hasPanel) return strip;
  return (
    <div className="pg-tabs-group">
      {strip}
      <div
        className="pg-tab-panel"
        role="tabpanel"
        id={`${id}-panel`}
        aria-labelledby={`${id}-${tabs[stop]?.id ?? ""}`}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a panel of plain text is read with the keyboard too.
        tabIndex={0}
      >
        {children}
      </div>
    </div>
  );
}
