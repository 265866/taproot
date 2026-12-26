import {
  type ButtonHTMLAttributes,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
  useId,
} from "react";
import { Spinner } from "../content/Spinner";
import { cx } from "../lib/cx";
import type { ControlSize } from "../lib/types";
import { useText } from "../provider/text";
import { useKeptFocus } from "./refs";

/**
 * "primary" is the one main action of a view. "danger" is filled, for the last step of something
 * destructive. "danger-quiet" is red text, for the button that starts it. "link" reads as text.
 */
export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "danger-quiet" | "link";

export interface ButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "disabled" | "children"> {
  ref?: Ref<HTMLButtonElement> | undefined;
  /** Defaults to "secondary". */
  variant?: ButtonVariant | undefined;
  /** 28px or 32px. Both are at least 44px tall under a finger. Defaults to "md". */
  size?: ControlSize | undefined;
  /** Before the label. The spinner takes its place while busy. */
  icon?: ReactNode | undefined;
  /** After the label. */
  iconEnd?: ReactNode | undefined;
  /** Fills the width it is given. */
  block?: boolean | undefined;
  /**
   * The action is running, whether a click started it or the server says so. The button keeps focus
   * and its place, and ignores clicks.
   */
  busy?: boolean | undefined;
  /** Replaces the label while busy, such as "Saving". */
  busyLabel?: ReactNode | undefined;
  /** A toggle that is on or off. */
  pressed?: boolean | undefined;
  /** Blocks the action. The button stays focusable, so focus is never lost. */
  disabled?: boolean | undefined;
  /** Blocks the action and writes why under the button, where a phone can read it too. */
  disabledReason?: string | undefined;
  children?: ReactNode | undefined;
}

/** A button that never loses focus: busy and disabled block the click, not the keyboard. */
export function Button({
  ref,
  variant = "secondary",
  size = "md",
  icon,
  iconEnd,
  block = false,
  busy = false,
  busyLabel,
  pressed,
  disabled = false,
  disabledReason,
  className,
  children,
  type = "button",
  onClick,
  onKeyDown,
  "aria-describedby": describedBy,
  "aria-busy": ariaBusy,
  ...rest
}: ButtonProps): ReactElement {
  const text = useText();
  const reasonId = useId();
  const blocked = busy || disabled || disabledReason !== undefined;
  // A reason puts a box around the button, which makes it another element.
  const kept = useKeptFocus(ref);

  const click = (event: MouseEvent<HTMLButtonElement>) => {
    if (blocked) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    onClick?.(event);
  };
  const keyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    onKeyDown?.(event);
    // A held Enter key clicks again and again, which could start an action and then confirm it.
    if (event.key === "Enter" && event.repeat) event.preventDefault();
  };

  const button = (
    <button
      {...rest}
      ref={kept}
      type={type}
      className={cx("pg-button", className)}
      data-variant={variant}
      data-size={size}
      data-block={block || undefined}
      aria-busy={busy || ariaBusy || undefined}
      aria-disabled={blocked || undefined}
      aria-pressed={pressed}
      aria-describedby={cx(describedBy, disabledReason && reasonId) || undefined}
      onClick={click}
      onKeyDown={keyDown}
    >
      {busy ? <Spinner size={14} /> : icon}
      <span className="pg-button-label">{text(busy ? (busyLabel ?? children) : children)}</span>
      {iconEnd}
    </button>
  );
  if (disabledReason === undefined) return button;
  return (
    <span className="pg-button-group" data-block={block || undefined}>
      {button}
      <span className="pg-button-reason" id={reasonId}>
        {text(disabledReason)}
      </span>
    </span>
  );
}
