import { memo, type ReactElement, type ReactNode } from "react";
import type { Tone } from "../lib/types";
import { useText } from "../provider/text";
import { drawDot } from "./StatusDot";

export interface StatusLabelProps {
  tone: Tone;
  /** Written exactly as given. */
  children: ReactNode;
  /**
   * "auto" is quiet for `ok` and `neutral`, a dot and a word, and a filled pill for the rest. "dot"
   * and "pill" fix the look, such as in a table where every row has a status. Defaults to "auto".
   */
  look?: "auto" | "dot" | "pill" | "outline" | undefined;
  /** Replaces the dot. */
  icon?: ReactNode | undefined;
  /** A color of the app's own for the dot, when no tone fits. The words keep the text color. */
  color?: string | undefined;
  /** Codes, such as 529. */
  mono?: boolean | undefined;
  /** A dashed edge, for a test or a draft. */
  dashed?: boolean | undefined;
  /** A longer form for the tooltip. Never the only place for a fact. */
  title?: string | undefined;
  /** What to do with long text. Defaults to "nowrap". */
  overflow?: "nowrap" | "wrap" | "cut" | undefined;
}

/** What state something is in, in words. */
export const StatusLabel = memo(function StatusLabel({
  tone,
  children,
  look = "auto",
  icon,
  color,
  mono = false,
  dashed = false,
  title,
  overflow = "nowrap",
}: StatusLabelProps): ReactElement {
  const text = useText();
  const quiet = tone === "ok" || tone === "neutral";
  const full = overflow === "cut" && typeof children === "string" ? children : undefined;
  return (
    <span
      className="pg-status"
      data-tone={tone}
      data-look={look === "auto" ? (quiet ? "dot" : "pill") : look}
      data-overflow={overflow}
      data-mono={mono || undefined}
      data-dashed={dashed || undefined}
      title={text(title ?? full)}
    >
      {icon ? (
        <span className="pg-status-icon">{icon}</span>
      ) : (
        <span className="pg-status-dot">
          {/* Called, not drawn as a part of its own: a table has one in every row. */}
          {drawDot({ tone, color }, undefined)}
        </span>
      )}
      <span className="pg-status-text">{text(children)}</span>
    </span>
  );
});
