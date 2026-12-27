import { Children, type ReactElement, type ReactNode, useId } from "react";
import { Button } from "../controls/Button";
import { cx } from "../lib/cx";
import { IconCircleAlert } from "../lib/icons";
import { useLabels } from "../provider/context";
import { useText } from "../provider/text";
import { failure } from "./failure";
import { Skeleton } from "./Skeleton";

export interface SectionProps {
  /** Without a title, give an `aria-label`. */
  title?: ReactNode | undefined;
  "aria-label"?: string | undefined;
  icon?: ReactNode | undefined;
  /** How many things are in it. Shown muted after the title. */
  count?: number | string | undefined;
  /** A short fact after the title, such as "5 in 24 h". */
  caption?: ReactNode | undefined;
  /** At the end of the title's line: a link, a switch, a legend. It wraps under it on a phone. */
  action?: ReactNode | undefined;
  /** Defaults to 2. */
  headingLevel?: 2 | 3 | undefined;
  /**
   * "rows" draws a frame and lets rows reach its edges. "padded" draws the frame with space inside.
   * "none" draws nothing. Defaults to "rows".
   */
  frame?: "rows" | "padded" | "none" | undefined;
  /** A read is running. The body shows `skeleton` only while there is nothing else to show. */
  loading?: boolean | undefined;
  /** A placeholder in the shape of the content. Defaults to three lines. */
  skeleton?: ReactNode | undefined;
  /**
   * Why the last read failed. Without content it takes the body's place. With content it sits above
   * the old data, which is marked as stale.
   */
  error?: string | null | undefined;
  /** Shows Retry. Leave it out when trying again cannot help. */
  onRetry?: (() => void) | undefined;
  /** Marks the content as out of date without an error. */
  stale?: boolean | undefined;
  /** Nothing loaded, and the page already says why. The body says "Not loaded" quietly. */
  unavailable?: boolean | undefined;
  /** An id for a link to this section. */
  id?: string | undefined;
  className?: string | undefined;
  children?: ReactNode | undefined;
}

/**
 * A titled block of a page. It handles the first load, a failure and old data the same way
 * everywhere, so a refresh that fails never empties the page.
 */
export function Section({
  title,
  "aria-label": label,
  icon,
  count,
  caption,
  action,
  headingLevel = 2,
  frame = "rows",
  loading = false,
  skeleton,
  error,
  onRetry,
  stale = false,
  unavailable = false,
  id,
  className,
  children,
}: SectionProps): ReactElement {
  const labels = useLabels();
  const text = useText();
  const titleId = useId();
  const Heading = headingLevel === 2 ? "h2" : "h3";
  // An empty list is no content, so `rows.map(...)` over nothing still shows the skeleton.
  const filled = Children.toArray(children).length > 0;
  const failed = error !== null && error !== undefined;
  const waiting = loading && !filled && !failed;
  const isStale = filled && (stale || failed);

  const problem = failed ? (
    <div className="pg-section-error" role="alert">
      <IconCircleAlert size={14} />
      <span className="pg-section-error-text">
        {failure(filled ? "refresh" : "load", text(error), labels)}
      </span>
      {onRetry ? (
        <Button size="sm" busy={loading} onClick={onRetry}>
          {labels.retry}
        </Button>
      ) : null}
    </div>
  ) : null;

  let body: ReactNode = null;
  if (filled) body = children;
  else if (failed) body = problem;
  else if (waiting) {
    body = <div className="pg-section-wait">{skeleton ?? <Skeleton lines={3} />}</div>;
  } else if (unavailable) body = <p className="pg-section-note">{labels.notLoaded}</p>;

  return (
    <section
      id={id}
      className={cx("pg-section", className)}
      aria-label={title === undefined ? text(label) : undefined}
      aria-labelledby={title === undefined ? undefined : titleId}
      aria-busy={loading || undefined}
    >
      {title === undefined && !action && !isStale ? null : (
        <div className="pg-section-head">
          {icon ? <span className="pg-section-icon">{icon}</span> : null}
          {title === undefined ? null : (
            <Heading id={titleId} className="pg-section-title">
              {text(title)}
            </Heading>
          )}
          {count === undefined ? null : <span className="pg-section-count">{text(count)}</span>}
          {caption ? <span className="pg-section-caption">{text(caption)}</span> : null}
          {isStale ? <span className="pg-section-stale">{labels.stale}</span> : null}
          {action ? <div className="pg-section-action">{action}</div> : null}
        </div>
      )}
      {filled ? problem : null}
      {waiting ? <span className="pg-sr-only">{labels.loading}</span> : null}
      {body === null ? null : (
        <div className="pg-section-body" data-frame={frame}>
          {body}
        </div>
      )}
    </section>
  );
}
