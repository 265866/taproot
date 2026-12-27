import { type ReactElement, type ReactNode, useEffect, useLayoutEffect, useRef } from "react";
import { Button } from "../controls/Button";
import { LinkButton } from "../controls/LinkButton";
import { IconArrowLeft, IconArrowRight, IconCircleAlert } from "../lib/icons";
import { useLabels } from "../provider/context";
import { useText } from "../provider/text";

/** One way to go. An address, a function, or null when there is nothing that way. */
export type PageTarget = { href: string } | { onSelect: () => void } | null;

export interface PaginationProps {
  /** Names the navigation: "Alerts pages". */
  label: string;
  newer: PageTarget;
  older: PageTarget;
  /** Where the reader is: "51 to 100", or "Page 2 of 7". */
  range?: string | undefined;
  busy?: boolean | undefined;
}

function Step({
  to,
  busy,
  forward = false,
  children,
}: {
  to: PageTarget;
  busy: boolean;
  forward?: boolean | undefined;
  children: string;
}): ReactElement {
  const back = forward ? undefined : <IconArrowLeft size={13} />;
  if (to && "href" in to && !busy) {
    return (
      <LinkButton href={to.href} rel={forward ? "next" : "prev"} icon={back} arrow={forward}>
        {children}
      </LinkButton>
    );
  }
  const go = to && "onSelect" in to ? to.onSelect : undefined;
  return (
    <Button
      icon={back}
      iconEnd={forward ? <IconArrowRight size={13} /> : undefined}
      disabled={to === null || busy}
      onClick={() => go?.()}
    >
      {children}
    </Button>
  );
}

/** Newer and Older. It needs no total, because many logs do not know theirs. */
export function Pagination({
  label,
  newer,
  older,
  range,
  busy = false,
}: PaginationProps): ReactElement {
  const labels = useLabels();
  const text = useText();
  return (
    <nav className="pg-pages" aria-label={text(label)} aria-busy={busy || undefined}>
      <Step to={newer} busy={busy}>
        {labels.newer}
      </Step>
      <span className="pg-pages-range">{text(range)}</span>
      <Step to={older} busy={busy} forward>
        {labels.older}
      </Step>
    </nav>
  );
}

export interface LoadMoreProps {
  /** Loads the next part. Null means the end was reached. */
  onMore: (() => void) | null;
  /** Says how much: "Show 50 more". Defaults to the "loadMore" label. */
  label?: string | undefined;
  busy?: boolean | undefined;
  /** Why the last part did not load. The button becomes Retry, and `auto` stops. */
  error?: string | null | undefined;
  /** At the start of the line, such as "150 of 1,204". */
  note?: ReactNode | undefined;
  /** Shown at the end: "Start of history". */
  end?: string | undefined;
  /** Also loads when it scrolls into view. The button stays, for a keyboard. Defaults to false. */
  auto?: boolean | undefined;
}

/**
 * Calls `onMore` when the element comes near the window, and again after each part that leaves it
 * there. One call at a time: the next waits until the part has arrived or the element has moved.
 */
function useAutoLoad(onMore: (() => void) | null, auto: boolean, idle: boolean) {
  const line = useRef<HTMLDivElement>(null);
  const calledAt = useRef<number | null>(null);
  const wasIdle = useRef(idle);
  useEffect(() => {
    if (idle && !wasIdle.current) calledAt.current = null;
    wasIdle.current = idle;
    if (!auto || !idle || !onMore || !line.current) return;
    const watch = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        if (!entry.isIntersecting) {
          calledAt.current = null;
          return;
        }
        const top = entry.boundingClientRect.top + window.scrollY;
        if (calledAt.current !== null && Math.abs(calledAt.current - top) < 1) return;
        calledAt.current = top;
        onMore();
      },
      { rootMargin: "400px" },
    );
    watch.observe(line.current);
    return () => watch.disconnect();
  });
  return line;
}

/** Adds more rows under the ones already here. */
export function LoadMore({
  onMore,
  label,
  busy = false,
  error,
  note,
  end,
  auto = false,
}: LoadMoreProps): ReactElement {
  const labels = useLabels();
  const text = useText();
  const failed = error !== null && error !== undefined;
  const line = useAutoLoad(onMore, auto, !busy && !failed);
  const last = useRef<HTMLParagraphElement>(null);
  const focused = useRef(false);
  useLayoutEffect(() => {
    if (onMore !== null || !focused.current) return;
    focused.current = false;
    if (document.activeElement === document.body) last.current?.focus({ preventScroll: true });
  }, [onMore]);

  return (
    <div className="pg-more" ref={line}>
      {note ? <span className="pg-more-note">{text(note)}</span> : null}
      {failed && onMore ? (
        <span className="pg-more-error" role="alert">
          <IconCircleAlert size={14} />
          <span className="pg-more-error-text">
            {error.trim() ? labels.loadFailedBecause(text(error)) : labels.loadFailed}
          </span>
        </span>
      ) : null}
      {onMore ? (
        // biome-ignore lint/a11y/noStaticElementInteractions: it only notes where focus is.
        <span
          className="pg-more-action"
          onFocus={() => {
            focused.current = true;
          }}
          onBlur={() => {
            focused.current = false;
          }}
        >
          <Button busy={busy} onClick={() => onMore()}>
            {failed ? labels.retry : (label ?? labels.loadMore)}
          </Button>
        </span>
      ) : end === undefined ? null : (
        <p ref={last} className="pg-more-end" tabIndex={-1}>
          {text(end)}
        </p>
      )}
    </div>
  );
}
