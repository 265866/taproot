import {
  type ReactElement,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { IconCircleAlert } from "../lib/icons";
import { useLabels } from "../provider/context";
import { useText } from "../provider/text";
import { Button } from "./Button";
import { isGiven } from "./field";
import { markPlace, type Place, returnTo } from "./focus";

export interface SaveBarProps {
  /** Shows the bar. It slides away when false and keeps its last text while it does. */
  open: boolean;
  /** What is waiting, such as "3 unsaved changes". */
  status: ReactNode;
  /** Defaults to the "save" label. Say what it does: "Review and save". */
  saveLabel?: string | undefined;
  /** Submits the form with this id instead of calling `onSave`. */
  form?: string | undefined;
  onSave?: (() => void) | undefined;
  onDiscard?: (() => void) | undefined;
  busy?: boolean | undefined;
  disabledReason?: string | undefined;
  /** Why the last save failed. */
  error?: ReactNode | undefined;
  onRetry?: (() => void) | undefined;
  /** "page" sticks to the bottom of the window. "inline" is the last row of a card. */
  placement?: "page" | "inline" | undefined;
}

/** A little longer than the slide in the stylesheet, for a browser that skips the animation. */
const SLIDE = 250;

function Inside({
  status,
  saveLabel,
  form,
  onSave,
  onDiscard,
  busy = false,
  disabledReason,
  error,
  onRetry,
}: SaveBarProps): ReactElement {
  const labels = useLabels();
  const text = useText();
  const reasonId = useId();
  const blocked = isGiven(disabledReason);
  return (
    <div className="pg-save-bar-inside">
      <div className="pg-save-bar-words">
        <p className="pg-save-bar-status" role="status">
          {text(status)}
        </p>
        {blocked ? (
          <p className="pg-save-bar-reason" id={reasonId}>
            {text(disabledReason)}
          </p>
        ) : null}
        {isGiven(error) ? (
          <div className="pg-save-bar-error" role="alert">
            <IconCircleAlert size={14} />
            <span className="pg-save-bar-problem">{text(error)}</span>
            {onRetry ? (
              <Button variant="link" busy={busy} onClick={onRetry}>
                {labels.retry}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="pg-save-bar-actions">
        {onDiscard ? (
          <Button disabled={busy} onClick={onDiscard}>
            {labels.discard}
          </Button>
        ) : null}
        <Button
          variant="primary"
          type={form === undefined ? "button" : "submit"}
          form={form}
          busy={busy}
          busyLabel={labels.saving}
          disabled={blocked}
          aria-describedby={blocked ? reasonId : undefined}
          onClick={form === undefined ? onSave : undefined}
        >
          {saveLabel ?? labels.save}
        </Button>
      </div>
    </div>
  );
}

/** Save and Discard for a page of edits. It sets `--pg-save-bar-height` so nothing hides under it. */
export function SaveBar(props: SaveBarProps): ReactElement | null {
  const { open, placement = "page" } = props;
  const labels = useLabels();
  const [drawn, setDrawn] = useState(open);
  // What it said while it was open, so it never reads "0 changes" on its way out.
  const [last, setLast] = useState(props);
  if (open && last !== props) setLast(props);
  if (open && !drawn) setDrawn(true);
  const bar = useRef<HTMLElement>(null);
  const before = useRef<Place | null>(null);

  useEffect(() => {
    if (open || !drawn) return;
    const timer = setTimeout(() => setDrawn(false), SLIDE);
    return () => clearTimeout(timer);
  }, [open, drawn]);

  useLayoutEffect(() => {
    const element = bar.current;
    if (!open || !element) return;
    const root = document.documentElement;
    const measure = () => {
      if (placement === "inline") return;
      root.style.setProperty("--pg-save-bar-height", `${element.offsetHeight}px`);
    };
    measure();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    observer?.observe(element);
    return () => {
      observer?.disconnect();
      root.style.removeProperty("--pg-save-bar-height");
      // Its buttons are leaving. Focus goes back to what was being edited.
      if (element.contains(document.activeElement)) {
        queueMicrotask(() => {
          const { activeElement } = document;
          const lost = activeElement === null || activeElement === document.body;
          if (lost || !element.isConnected || element.inert) returnTo(before.current);
        });
      }
    };
  }, [open, placement]);

  if (!drawn) return null;
  return (
    <section
      className="pg-save-bar"
      data-placement={placement}
      data-leaving={!open || undefined}
      ref={bar}
      inert={!open}
      aria-label={labels.unsavedChanges}
      onFocus={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          before.current = markPlace(event.relatedTarget);
        }
      }}
    >
      <Inside {...(open ? props : last)} />
    </section>
  );
}
