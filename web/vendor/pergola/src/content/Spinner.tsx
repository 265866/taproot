import type { ReactElement } from "react";
import { cx } from "../lib/cx";
import { useText } from "../provider/text";

export interface SpinnerProps {
  /** Width in pixels. Defaults to 14. */
  size?: number | undefined;
  /** Written beside it and announced. Without one it is decoration, as inside a busy button. */
  label?: string | undefined;
  className?: string | undefined;
}

/** Something is running. It takes the color of the text around it. */
export function Spinner({ size = 14, label, className }: SpinnerProps): ReactElement {
  const text = useText();
  const ring = (
    <svg
      className="pg-spinner"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="8" cy="8" r="6.5" opacity="0.25" />
      <path d="M14.5 8A6.5 6.5 0 0 0 8 1.5" />
    </svg>
  );
  if (label === undefined) {
    return <span className={cx("pg-spinner-box", className)}>{ring}</span>;
  }
  return (
    <span className={cx("pg-spinner-box", className)} role="status">
      {ring}
      <span className="pg-spinner-label">{text(label)}</span>
    </span>
  );
}
