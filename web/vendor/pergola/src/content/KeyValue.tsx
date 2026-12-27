import type { ReactElement, ReactNode } from "react";
import { NO_VALUE } from "../hooks/format";
import type { Tone } from "../lib/types";
import { useText } from "../provider/text";

export interface KeyValueProps {
  /**
   * "rows" puts labels in a column as wide as the longest. "grid" puts each label above its value,
   * in as many columns as fit. "ends" puts the value at the far end, for a receipt. Defaults to
   * "rows".
   */
  layout?: "rows" | "grid" | "ends" | undefined;
  /** A line between rows. */
  divided?: boolean | undefined;
  /** Names the list for a screen reader. */
  label?: string | undefined;
  /** `KeyValueRow` elements. Null children are skipped. */
  children: ReactNode;
}

/** Labels and values, in a real `<dl>`. Values wrap anywhere, so a long id is never cut. */
export function KeyValue({
  layout = "rows",
  divided = false,
  label,
  children,
}: KeyValueProps): ReactElement {
  const text = useText();
  return (
    <dl
      className="pg-kv"
      data-layout={layout}
      data-divided={divided || undefined}
      aria-label={text(label)}
    >
      {children}
    </dl>
  );
}

export interface KeyValueRowProps {
  label: ReactNode;
  mono?: boolean | undefined;
  tone?: Tone | undefined;
  /** Under the value, muted. */
  note?: ReactNode | undefined;
  /** At the end of the row, usually a `CopyButton`. */
  action?: ReactNode | undefined;
  /** Heavier, for a total. */
  strong?: boolean | undefined;
  /** Takes the full width in "grid". */
  wide?: boolean | undefined;
  /** The value. Null, undefined and "" show a dash. 0, true and false are written out. */
  children?: ReactNode | undefined;
}

export function KeyValueRow({
  label,
  mono = false,
  tone,
  note,
  action,
  strong = false,
  wide = false,
  children,
}: KeyValueRowProps): ReactElement {
  const text = useText();
  const known = children !== null && children !== undefined && children !== "";
  const value = typeof children === "boolean" ? String(children) : text(children);
  return (
    <div className="pg-kv-row" data-strong={strong || undefined} data-wide={wide || undefined}>
      <dt className="pg-kv-label">{text(label)}</dt>
      <dd className="pg-kv-value" data-tone={tone} data-mono={(mono && known) || undefined}>
        <div className="pg-kv-line">
          {known ? (
            <span className="pg-kv-text">{value}</span>
          ) : (
            <span className="pg-kv-none">{NO_VALUE}</span>
          )}
          {action ? <span className="pg-kv-action">{action}</span> : null}
        </div>
        {note ? <div className="pg-kv-note">{text(note)}</div> : null}
      </dd>
    </div>
  );
}
