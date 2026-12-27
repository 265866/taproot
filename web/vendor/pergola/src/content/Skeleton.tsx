import type { CSSProperties, ReactElement } from "react";
import { cx } from "../lib/cx";

export interface SkeletonProps {
  /** Any CSS width, or pixels. Defaults to the full width. */
  width?: number | string | undefined;
  /** Any CSS height, or pixels. Defaults to one line of text. */
  height?: number | string | undefined;
  /** Fully round, for an avatar or a dot. */
  round?: boolean | undefined;
  /** This many lines of text, of uneven length. */
  lines?: number | undefined;
  className?: string | undefined;
}

const LINE_WIDTHS = ["92%", "78%", "85%", "64%"];

/**
 * A quiet shape where content will be. Give it the content's own size, so nothing moves. It stays
 * invisible for 150ms, so a fast answer never flashes. The part around it carries `aria-busy`.
 */
export function Skeleton({ width, height, round, lines, className }: SkeletonProps): ReactElement {
  const size: CSSProperties = {};
  if (width !== undefined) size.width = width;
  if (height !== undefined) size.height = height;
  if (lines === undefined) {
    return (
      <span
        className={cx("pg-skeleton", className)}
        data-round={round || undefined}
        style={size}
        aria-hidden="true"
      />
    );
  }
  return (
    <span className={cx("pg-skeleton-lines", className)} aria-hidden="true">
      {Array.from({ length: lines }, (_, index) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: the lines are identical and never move.
          key={index}
          className="pg-skeleton"
          style={{ ...size, width: width ?? LINE_WIDTHS[index % LINE_WIDTHS.length] }}
        />
      ))}
    </span>
  );
}
