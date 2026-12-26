import type { ReactElement } from "react";
import { useText } from "../provider/text";
import type { NavBadgeValue } from "./nav";

export interface NavBadgeProps {
  value: NavBadgeValue;
}

/** Whether there is anything to show: a count of zero is nothing. */
export function hasBadge(value: NavBadgeValue | undefined): value is NavBadgeValue {
  if (value === undefined) return false;
  return value.kind !== "count" || (value.count !== 0 && value.count !== "0" && value.count !== "");
}

/**
 * A count, an exclamation mark or a health dot beside a link. It is hidden from screen readers,
 * because the link's own name says what it means.
 */
export function NavBadge({ value }: NavBadgeProps): ReactElement | null {
  const text = useText();
  if (!hasBadge(value)) return null;
  if (value.kind === "dot") {
    return (
      <span className="pg-nav-dot" aria-hidden="true">
        {value.text ? <span className="pg-nav-dot-text">{text(value.text)}</span> : null}
        <span className="pg-nav-dot-mark" data-tone={value.tone} />
      </span>
    );
  }
  const tone = value.tone ?? (value.kind === "alert" ? "danger" : "neutral");
  return (
    <span className="pg-nav-badge" data-tone={tone} aria-hidden="true">
      {value.kind === "alert" ? "!" : value.count}
    </span>
  );
}
