import type { CSSProperties, ReactElement, ReactNode } from "react";
import { cx } from "../lib/cx";
import { useText } from "../provider/text";

export interface RightRailProps {
  /** Names it for a screen reader. */
  label: string;
  /** Its width beside the page, in pixels. Defaults to 344. */
  width?: number | undefined;
  /** "none" lets rows draw lines across its whole width. Defaults to "normal". */
  padding?: "normal" | "none" | undefined;
  /**
   * "page" grows and scrolls with the page. "self" stays in view and scrolls by itself, for details
   * of something chosen in a long page. Defaults to "page".
   */
  scroll?: "page" | "self" | undefined;
  /** What it shows. When this changes, a rail with its own scroll goes back to its top. */
  subject?: string | undefined;
  className?: string | undefined;
  children?: ReactNode | undefined;
}

/**
 * A column at the end of the page in windows of 1192px and more. In narrower ones the same element
 * sits right under the headline, so what it holds is never drawn twice and keeps its state. Give it
 * to a page's `rail`.
 */
export function RightRail({
  label,
  width,
  padding = "normal",
  scroll = "page",
  subject,
  className,
  children,
}: RightRailProps): ReactElement {
  const text = useText();
  const style = width === undefined ? {} : { "--pg-rail-width": `${width}px` };
  return (
    <aside
      className={cx("pg-rail", className)}
      aria-label={text(label)}
      data-padding={padding}
      data-scroll={scroll}
      style={style as CSSProperties}
    >
      <div className="pg-rail-inside" key={scroll === "self" ? subject : undefined}>
        {children}
      </div>
    </aside>
  );
}
