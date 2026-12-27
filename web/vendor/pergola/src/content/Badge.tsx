import type { CSSProperties, KeyboardEvent, ReactElement, ReactNode } from "react";
import type { Tone } from "../lib/types";
import { Link } from "../provider/link";
import { useText } from "../provider/text";

export interface BadgeProps {
  children: ReactNode;
  icon?: ReactNode | undefined;
  /** Defaults to "neutral". For a state that can go wrong, use `StatusLabel`. */
  tone?: Tone | undefined;
  /** A color of the app's own, for a category. It tints the border and the icon, not the words. */
  color?: string | undefined;
  outline?: boolean | undefined;
  mono?: boolean | undefined;
  title?: string | undefined;
  /** Makes it a link. */
  href?: string | undefined;
  /** Makes it a toggle, such as a filter. */
  pressed?: boolean | undefined;
  onPressedChange?: ((pressed: boolean) => void) | undefined;
}

/** A small tag for a fact about something: "latest", "draft", "private". */
export function Badge({
  children,
  icon,
  tone = "neutral",
  color,
  outline = false,
  mono = false,
  title,
  href,
  pressed,
  onPressedChange,
}: BadgeProps): ReactElement {
  const text = useText();
  const look = {
    className: "pg-badge",
    "data-tone": tone,
    "data-colored": color !== undefined || undefined,
    "data-outline": outline || undefined,
    "data-mono": mono || undefined,
    title: text(title),
    ...(color === undefined ? {} : { style: { "--pg-tone": color } as CSSProperties }),
  };
  const content = (
    <>
      {icon ? <span className="pg-badge-icon">{icon}</span> : null}
      <span className="pg-badge-text">{text(children)}</span>
    </>
  );
  if (href !== undefined) {
    return (
      <Link {...look} href={href}>
        {content}
      </Link>
    );
  }
  if (onPressedChange) {
    return (
      <button
        {...look}
        type="button"
        aria-pressed={pressed ?? false}
        onClick={() => onPressedChange(!pressed)}
        onKeyDown={(event: KeyboardEvent) => {
          // A held Enter key would turn it on and off again.
          if (event.key === "Enter" && event.repeat) event.preventDefault();
        }}
      >
        {content}
      </button>
    );
  }
  return <span {...look}>{content}</span>;
}
