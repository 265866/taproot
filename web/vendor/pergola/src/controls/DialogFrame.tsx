import {
  type MouseEvent,
  type ReactElement,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { cx } from "../lib/cx";
import { useHydrating } from "../lib/hydrating";
import { IconX } from "../lib/icons";
import { useLabels } from "../provider/context";
import { useText } from "../provider/text";
import type { DialogProps } from "./Dialog";
import { FieldContext, isGiven } from "./field";
import { useReturnFocus } from "./focus";
import { IconButton } from "./IconButton";
import { AroundContext, holdTab, Portal, useAfterAround, useModal } from "./popup";
import { useBothRefs } from "./refs";

export interface DialogFrameProps extends DialogProps {
  /** A question that must be answered, for `ConfirmDialog`. It has no close button. */
  alert?: boolean | undefined;
  /** The ids of what a screen reader says after the title, besides `description`. */
  describedBy?: string | undefined;
  className?: string | undefined;
}

/** Keeps a press on empty space from taking focus out of the dialog. */
const keepFocus = (event: MouseEvent) => {
  if (event.target === event.currentTarget) event.preventDefault();
};

/** Whether a box has more than it shows, so that the keyboard can be let in to scroll it. */
function useScrolls(open: boolean) {
  const [scrolls, setScrolls] = useState(false);
  const setBody = useCallback(
    (box: HTMLElement | null) => {
      if (!open || !box) return;
      const measure = () => setScrolls(box.scrollHeight > box.clientHeight + 1);
      if (typeof ResizeObserver !== "function") return measure();
      // It reports once by itself when it starts.
      const observer = new ResizeObserver(measure);
      observer.observe(box);
      for (const child of box.children) observer.observe(child);
      return () => observer.disconnect();
    },
    [open],
  );
  return [scrolls, setBody] as const;
}

/** Calls `onGone` once a dialog has closed and its last transition has ended. */
function useGone(open: boolean, box: RefObject<HTMLElement | null>, onGone: () => void): void {
  const latest = useRef(onGone);
  useEffect(() => {
    latest.current = onGone;
  });
  useEffect(() => {
    if (open) return;
    let reopened = false;
    const ends = (box.current?.getAnimations?.() ?? []).map(({ finished }) => finished);
    Promise.allSettled(ends).then(() => {
      if (!reopened) latest.current();
    });
    return () => {
      reopened = true;
    };
  }, [open, box]);
}

/**
 * The box that `Dialog` and `ConfirmDialog` share. A page holds its dialogs all the time, so one that
 * is closed, and has finished closing, is nothing at all.
 */
export function DialogFrame(props: DialogFrameProps): ReactElement | null {
  const { open, onClosed } = props;
  const isAfter = useAfterAround();
  const [isThere, setThere] = useState(open);
  if (open && !isThere) setThere(true);
  if (!isAfter || (!open && !isThere)) return null;
  return (
    <Frame
      {...props}
      onGone={() => {
        setThere(false);
        onClosed?.();
      }}
    />
  );
}

function Frame({
  open,
  onClose,
  title,
  icon,
  description,
  size = "md",
  footer,
  status,
  busy = false,
  closeOnOutside = false,
  closeOnEscape = true,
  initialFocus,
  finalFocus,
  padding = "normal",
  alert = false,
  describedBy,
  className,
  children,
  onGone,
}: DialogFrameProps & { onGone: () => void }): ReactElement {
  const labels = useLabels();
  const text = useText();
  const popup = useRef<HTMLDivElement>(null);
  const holdFocus = useReturnFocus(open, finalFocus);
  const setPopup = useBothRefs<HTMLDivElement>(popup, holdFocus);
  const [scrolls, setBody] = useScrolls(open);
  const titleId = useId();
  const descriptionId = useId();
  useGone(open, popup, onGone);
  const isShown = !useHydrating() && open;
  const { isTop } = useModal(isShown, popup, initialFocus, () => {
    if (!busy && closeOnEscape) onClose("escape");
  });
  const isOpen = useRef(false);
  useLayoutEffect(() => {
    isOpen.current = isShown;
  }, [isShown]);
  // A press that closes a list over the dialog is not a press outside the dialog.
  const pressed = useRef(false);

  const closed = open ? undefined : "";
  return (
    <Portal className="pg-dialog-portal">
      <div
        className="pg-dialog-backdrop"
        aria-hidden="true"
        data-open={open ? "" : undefined}
        data-closed={closed}
        data-ending-style={closed}
        onMouseDown={keepFocus}
      />
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a press on empty space, and Tab at an end. */}
      <div
        className="pg-dialog-viewport"
        role="presentation"
        data-size={size}
        data-open={open ? "" : undefined}
        data-closed={closed}
        data-ending-style={closed}
        onMouseDown={(event) => {
          pressed.current = event.target === event.currentTarget && isTop();
          keepFocus(event);
        }}
        onClick={(event) => {
          if (!closeOnOutside || busy || !open || !pressed.current) return;
          if (event.target === event.currentTarget) onClose("outside");
        }}
        onKeyDown={(event) => holdTab(event, popup.current)}
      >
        {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: both roles take a name. */}
        <div
          ref={setPopup}
          className={cx("pg-dialog", className)}
          role={alert ? "alertdialog" : "dialog"}
          tabIndex={-1}
          aria-labelledby={titleId}
          aria-describedby={cx(isGiven(description) && descriptionId, describedBy) || undefined}
          data-size={size}
          data-padding={padding}
          data-scrolls={scrolls || undefined}
          aria-busy={busy || undefined}
          data-open={open ? "" : undefined}
          data-closed={closed}
          data-ending-style={closed}
        >
          <AroundContext value={isOpen}>
            <FieldContext value={null}>
              <div className="pg-dialog-head">
                {isGiven(icon) ? <span className="pg-dialog-icon">{icon}</span> : null}
                <div className="pg-dialog-words">
                  <h2 className="pg-dialog-title" id={titleId}>
                    {text(title)}
                  </h2>
                  {isGiven(description) ? (
                    <div className="pg-dialog-description" id={descriptionId}>
                      {text(description)}
                    </div>
                  ) : null}
                </div>
                {alert ? null : (
                  <IconButton
                    className="pg-dialog-close"
                    label={labels.close}
                    icon={<IconX size={16} />}
                    disabled={busy}
                    onClick={() => onClose("close-button")}
                  />
                )}
              </div>
              {isGiven(children) ? (
                <div className="pg-dialog-body" ref={setBody} tabIndex={scrolls ? 0 : undefined}>
                  {children}
                </div>
              ) : null}
              {isGiven(status) ? <div className="pg-dialog-status">{status}</div> : null}
              {isGiven(footer) ? <div className="pg-dialog-footer">{footer}</div> : null}
            </FieldContext>
          </AroundContext>
        </div>
      </div>
    </Portal>
  );
}
