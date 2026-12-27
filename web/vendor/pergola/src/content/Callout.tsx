import type { CSSProperties, ReactElement, ReactNode, Ref } from "react";
import { IconButton } from "../controls/IconButton";
import { IconAlert, IconCheckCircle, IconCircleAlert, IconInfo, IconX } from "../lib/icons";
import type { Tone } from "../lib/types";
import { useLabels } from "../provider/context";
import { useText } from "../provider/text";

export interface CalloutProps {
  /** Its `focus()` works, so a refused action can move the reader to it. */
  ref?: Ref<HTMLDivElement> | undefined;
  /** Defaults to "info". */
  tone?: Tone | undefined;
  /** A color of the app's own, for a meaning that no tone has. It tints the box and the icon, not the words. */
  color?: string | undefined;
  title?: ReactNode | undefined;
  /** Replaces the icon that goes with the tone. Null leaves it out. */
  icon?: ReactNode | undefined;
  /** Buttons or links. Beside the text when they fit, under it on a phone. */
  action?: ReactNode | undefined;
  /** "line" is one compact strip, for a stack of them or above a list. Defaults to "block". */
  look?: "block" | "line" | undefined;
  /** Fills it with the danger color, for something that cannot wait. */
  solid?: boolean | undefined;
  /**
   * How a screen reader hears it. "now" interrupts, "soon" waits, "off" is for text that is simply
   * on the page. Defaults to "now" for danger and "off" for the rest.
   */
  announce?: "now" | "soon" | "off" | undefined;
  /** Shows a close button. Without it, nothing can hide the message. */
  onDismiss?: (() => void) | undefined;
  children?: ReactNode | undefined;
}

const ICON: Readonly<Record<Tone, ReactNode>> = {
  info: <IconInfo />,
  neutral: <IconInfo />,
  ok: <IconCheckCircle />,
  warning: <IconAlert />,
  danger: <IconCircleAlert />,
};

/** A message on the page. Long codes wrap, and it never closes by itself. */
export function Callout({
  ref,
  tone = "info",
  color,
  title,
  icon,
  action,
  look = "block",
  solid = false,
  announce = tone === "danger" ? "now" : "off",
  onDismiss,
  children,
}: CalloutProps): ReactElement {
  const text = useText();
  const labels = useLabels();
  const mark = icon === undefined ? ICON[tone] : icon;
  return (
    <div
      ref={ref}
      className="pg-callout"
      data-tone={tone}
      data-look={look}
      data-solid={solid || undefined}
      data-colored={color !== undefined || undefined}
      style={color === undefined ? undefined : ({ "--pg-tone": color } as CSSProperties)}
      tabIndex={-1}
      role={announce === "now" ? "alert" : announce === "soon" ? "status" : undefined}
      // Reads only what is new, so a button in it that turns busy does not repeat the message.
      aria-atomic={announce === "off" ? undefined : false}
    >
      {mark ? <span className="pg-callout-icon">{mark}</span> : null}
      <div className="pg-callout-main">
        <div className="pg-callout-text">
          {title ? <div className="pg-callout-title">{text(title)}</div> : null}
          {children ? <div className="pg-callout-body">{text(children)}</div> : null}
        </div>
        {action ? <div className="pg-callout-action">{action}</div> : null}
      </div>
      {onDismiss ? (
        <span className="pg-callout-close">
          <IconButton
            size="sm"
            label={labels.dismiss}
            icon={<IconX size={14} />}
            onClick={onDismiss}
          />
        </span>
      ) : null}
    </div>
  );
}
