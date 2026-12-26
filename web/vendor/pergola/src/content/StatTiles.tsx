import type { ReactElement, ReactNode } from "react";
import { NO_VALUE } from "../hooks/format";
import type { Tone } from "../lib/types";
import { Link } from "../provider/link";
import { useText } from "../provider/text";
import { Skeleton } from "./Skeleton";

export interface StatTilesProps {
  /**
   * "tiles" joins them in one frame, with a line between. "inline" has no frame, for figures in a
   * header. Defaults to "tiles".
   */
  look?: "tiles" | "inline" | undefined;
  /** The most in one row. They halve as the space narrows, down to two. Defaults to 4. */
  columns?: 2 | 3 | 4 | 6 | 8 | undefined;
  /** Names the group for a screen reader. */
  label?: string | undefined;
  /** `StatTile` elements. */
  children: ReactNode;
}

/** Figures side by side. */
export function StatTiles({
  look = "tiles",
  columns = 4,
  label,
  children,
}: StatTilesProps): ReactElement {
  const text = useText();
  return (
    <div className="pg-stats" data-look={look}>
      <dl className="pg-stats-list" data-columns={columns} aria-label={text(label)}>
        {children}
      </dl>
    </div>
  );
}

export interface StatTileProps {
  label: string;
  /** Already formatted. Null shows a dash. */
  value: ReactNode;
  /** Small, after the value. */
  unit?: string | undefined;
  icon?: ReactNode | undefined;
  /** Colors the value, when it is a problem. */
  tone?: Tone | undefined;
  /** A change, such as "+12%". The tone says whether it is good. */
  delta?: { text: string; tone?: Tone | undefined } | undefined;
  /**
   * Under the value. May hold a button or a time. While loading, any note, null included, keeps its
   * line, so nothing moves when it comes.
   */
  note?: ReactNode | undefined;
  /** A small chart, in the place of the note or under it. */
  chart?: ReactNode | undefined;
  /** Makes the whole tile a link. A button in the note still works. */
  href?: string | undefined;
  /** Shows a placeholder where the value goes, under the real label. */
  loading?: boolean | undefined;
}

export function StatTile({
  label,
  value,
  unit,
  icon,
  tone,
  delta,
  note,
  chart,
  href,
  loading = false,
}: StatTileProps): ReactElement {
  const text = useText();
  const known = value !== null && value !== undefined && value !== "";
  const name = text(label);
  return (
    <div
      className={href === undefined ? "pg-stat" : "pg-stat pg-cover-host"}
      data-tone={tone}
      data-link={href !== undefined || undefined}
      aria-busy={loading || undefined}
    >
      <dt className="pg-stat-label">
        {icon ? <span className="pg-stat-icon">{icon}</span> : null}
        {href === undefined ? (
          <span className="pg-stat-name">{name}</span>
        ) : (
          <Link className="pg-stat-name pg-cover" href={href}>
            {name}
          </Link>
        )}
      </dt>
      <dd className="pg-stat-value">
        {loading ? (
          <Skeleton width="60%" height="0.8em" />
        ) : known ? (
          <>
            <span className="pg-stat-figure">{text(value)}</span>
            {unit ? <span className="pg-stat-unit"> {text(unit)}</span> : null}
            {delta ? (
              <span className="pg-stat-delta" data-tone={delta.tone ?? "neutral"}>
                {" "}
                {text(delta.text)}
              </span>
            ) : null}
          </>
        ) : (
          <span className="pg-stat-figure" data-unknown="">
            {NO_VALUE}
          </span>
        )}
      </dd>
      {loading && note !== undefined ? (
        <dd className="pg-stat-note">
          <Skeleton width="80%" />
        </dd>
      ) : note ? (
        <dd className="pg-stat-note">{text(note)}</dd>
      ) : null}
      {chart ? <dd className="pg-stat-chart">{chart}</dd> : null}
    </div>
  );
}
