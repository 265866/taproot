import {
  type CSSProperties,
  Fragment,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import { Button } from "../controls/Button";
import { IconAlert, IconCheckCircle, IconCircleHelp, IconCircleX, IconClock } from "../lib/icons";
import { useLabels } from "../provider/context";
import { useText } from "../provider/text";
import { failure } from "./failure";
import { Skeleton } from "./Skeleton";
import { Spinner } from "./Spinner";

/** "idle" means there is nothing to judge yet. "unknown" means it could not be read. */
export type HeadlineState = "good" | "warning" | "problem" | "idle" | "unknown" | "loading";

/** One part of a sentence such as "1 taken down · 1 failing". */
export interface HeadlinePart {
  id: string;
  text: string;
  /** Colors the line under a part that filters. The other parts stay plain, beside the icon. */
  state?: HeadlineState | undefined;
  /** A color of the app's own for that line, when no state fits. */
  color?: string | undefined;
  /** Makes it a toggle that filters the page. */
  onToggle?: ((pressed: boolean) => void) | undefined;
  pressed?: boolean | undefined;
}

export interface HeadlineProps {
  state: HeadlineState;
  /** One sentence that says how things are, or the parts of one. */
  title: string | readonly HeadlinePart[];
  /** A line of facts under it. */
  detail?: ReactNode | undefined;
  /** A few words above it, such as the site's name. */
  eyebrow?: ReactNode | undefined;
  /** Replaces the icon that goes with the state. */
  icon?: ReactNode | undefined;
  /** The one main button. It stays on phones, under the text. */
  action?: ReactNode | undefined;
  /** A meter or another single line under the detail. */
  children?: ReactNode | undefined;
  /** Marks the sentence as out of date. */
  stale?: boolean | undefined;
  /** Why the last read failed. The last sentence stays, marked as stale. */
  error?: string | null | undefined;
  onRetry?: (() => void) | undefined;
  /** Defaults to 1, because an overview has no other main heading. */
  headingLevel?: 1 | 2 | undefined;
}

const ICON: Readonly<Record<HeadlineState, ReactNode>> = {
  good: <IconCheckCircle size={21} />,
  warning: <IconAlert size={21} />,
  problem: <IconCircleX size={21} />,
  idle: <IconClock size={21} />,
  unknown: <IconCircleHelp size={21} />,
  loading: <Spinner size={19} />,
};

/** The page's answer to "is everything all right?". Keeps its height while it loads. */
export function Headline({
  state: given,
  title,
  detail,
  eyebrow,
  icon,
  action,
  children,
  stale = false,
  error,
  onRetry,
  headingLevel = 1,
}: HeadlineProps): ReactElement {
  const labels = useLabels();
  const text = useText();
  const Heading = headingLevel === 1 ? "h1" : "h2";
  const failed = error !== null && error !== undefined;
  // A read that failed before any worked has no sentence to keep.
  const nothing = failed && (title.length === 0 || given === "loading");
  const state = nothing ? "unknown" : given;
  const known = state !== "unknown" && state !== "loading";
  const facts = detail ?? (state === "loading" ? <Skeleton width="min(100%, 220px)" /> : null);

  return (
    <div className="pg-headline" data-state={state} aria-busy={state === "loading" || undefined}>
      <span className="pg-headline-icon">{icon ?? ICON[state]}</span>
      <div className="pg-headline-main">
        <div className="pg-headline-text">
          {eyebrow ? <p className="pg-headline-eyebrow">{text(eyebrow)}</p> : null}
          <div className="pg-headline-line">
            <Heading className="pg-headline-title" tabIndex={-1}>
              {nothing ? (
                labels.statusUnknown
              ) : typeof title === "string" ? (
                text(title)
              ) : (
                <Parts parts={title} />
              )}
            </Heading>
            {known && (stale || failed) ? (
              <span className="pg-headline-stale">{labels.stale}</span>
            ) : null}
          </div>
          {facts ? <div className="pg-headline-detail">{text(facts)}</div> : null}
          {failed ? (
            <div className="pg-headline-error">
              <span className="pg-headline-reason" role="alert">
                {failure(nothing ? "load" : "refresh", text(error), labels)}
              </span>
              {onRetry ? (
                <Button size="sm" onClick={onRetry}>
                  {labels.retry}
                </Button>
              ) : null}
            </div>
          ) : null}
          {children ? <div className="pg-headline-more">{children}</div> : null}
        </div>
        {action ? <div className="pg-headline-action">{action}</div> : null}
      </div>
    </div>
  );
}

function Parts({ parts }: { parts: readonly HeadlinePart[] }): ReactElement {
  const text = useText();
  const holdStill = (event: KeyboardEvent) => {
    // A held Enter key would turn the filter on and off again.
    if (event.key === "Enter" && event.repeat) event.preventDefault();
  };
  return (
    <span
      className="pg-headline-parts"
      data-toggles={parts.some(({ onToggle }) => onToggle) || undefined}
    >
      <span className="pg-headline-row">
        {parts.map(({ id, text: words, state, color, onToggle, pressed = false }, index) => (
          <Fragment key={id}>
            {index > 0 ? <span className="pg-sr-only">, </span> : null}
            <span
              className="pg-headline-part"
              data-state={state}
              style={
                color === undefined ? undefined : ({ "--pg-headline-ink": color } as CSSProperties)
              }
            >
              {onToggle ? (
                <button
                  type="button"
                  className="pg-headline-toggle"
                  aria-pressed={pressed}
                  onClick={() => onToggle(!pressed)}
                  onKeyDown={holdStill}
                >
                  {text(words)}
                </button>
              ) : (
                text(words)
              )}
            </span>
          </Fragment>
        ))}
      </span>
    </span>
  );
}
