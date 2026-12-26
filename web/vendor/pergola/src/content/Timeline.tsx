import { type ReactElement, type ReactNode, useContext, useId, useState } from "react";
import { type DateStyle, dayKey, toTime } from "../hooks/format";
import { RelativeTime } from "../hooks/RelativeTime";
import { useFormat } from "../hooks/useFormat";
import { IconChevronDown } from "../lib/icons";
import type { Moment, Tone } from "../lib/types";
import { PergolaContext } from "../provider/context";
import { Link } from "../provider/link";
import { useText } from "../provider/text";
import { StatusDot } from "./StatusDot";

export interface TimelineItem {
  id: string;
  at: Moment;
  title: ReactNode;
  tone?: Tone | undefined;
  /** Replaces the dot. */
  icon?: ReactNode | undefined;
  detail?: ReactNode | undefined;
  /** At the end of the line, such as an amount or a tag. */
  end?: ReactNode | undefined;
  /** Opens under the item, from its title. Not with `href`, which already uses the title. */
  more?: ReactNode | undefined;
  /** Makes the item a link. */
  href?: string | undefined;
  /** Over, or not chosen. Its text keeps its contrast. */
  muted?: boolean | undefined;
  selected?: boolean | undefined;
}

export interface TimelineProps {
  /** Newest first, unless the app wants otherwise. The order is kept. */
  items: readonly TimelineItem[];
  /** Names the list for a screen reader. */
  label: string;
  /** Adds a heading for each day, with how many items it has. */
  days?: boolean | undefined;
  /** What the time column shows. Defaults to "age", and to "time" under day headings. */
  time?: "age" | "time" | "both" | undefined;
  /** How "both" writes the exact time. "short" has the date too. Defaults to "time". */
  exact?: DateStyle | undefined;
  /** Beyond this many milliseconds an age is a date. Defaults to 7 days. */
  dateAfter?: number | false | undefined;
}

/** What happened, in order. New items appear without moving focus. */
export function Timeline({
  items,
  label,
  days = false,
  time = days ? "time" : "age",
  exact = "time",
  dateAfter,
}: TimelineProps): ReactElement {
  const text = useText();
  return (
    <ol className="pg-timeline" aria-label={text(label)}>
      {days ? (
        <Days items={items} time={time} exact={exact} dateAfter={dateAfter} />
      ) : (
        items.map((item) => (
          <Item key={item.id} item={item} time={time} exact={exact} dateAfter={dateAfter} />
        ))
      )}
    </ol>
  );
}

interface TimeLook {
  time: NonNullable<TimelineProps["time"]>;
  exact: DateStyle;
  dateAfter: number | false | undefined;
}

/** Items of one day next to each other. The order is the app's, so a day may come back later. */
function Days({ items, ...look }: { items: readonly TimelineItem[] } & TimeLook): ReactElement {
  const { format } = useContext(PergolaContext);
  const { date } = useFormat();
  const groups: { day: string; items: TimelineItem[] }[] = [];
  for (const item of items) {
    const day = dayKey(item.at, format);
    const last = groups[groups.length - 1];
    if (last?.day === day) last.items.push(item);
    else groups.push({ day, items: [item] });
  }
  return (
    <>
      {groups.map(({ day, items: inside }) => (
        <li className="pg-timeline-group" key={`${day} ${inside[0]?.id}`}>
          <h3 className="pg-timeline-day">
            {date(inside[0]?.at, "day")}
            <span className="pg-timeline-count"> {inside.length}</span>
          </h3>
          <ol className="pg-timeline-items">
            {inside.map((item) => (
              <Item key={item.id} item={item} {...look} />
            ))}
          </ol>
        </li>
      ))}
    </>
  );
}

function Clock({ at }: { at: Moment }): ReactElement {
  const { date } = useFormat();
  const moment = toTime(at);
  return (
    <time
      className="pg-timeline-clock"
      dateTime={moment === null ? undefined : new Date(moment).toISOString()}
      title={date(at, "full")}
    >
      {date(at, "time")}
    </time>
  );
}

function Item({ item, time, exact, dateAfter }: { item: TimelineItem } & TimeLook): ReactElement {
  const text = useText();
  const moreId = useId();
  const [open, setOpen] = useState(false);
  const { at, title, tone = "neutral", icon, detail, end, more, href, muted, selected } = item;
  const linked = href !== undefined;
  const expandable = !linked && more !== undefined && more !== null && more !== false;
  return (
    <li
      className={linked || expandable ? "pg-timeline-item pg-cover-host" : "pg-timeline-item"}
      data-link={linked || undefined}
      data-expandable={expandable || undefined}
      data-open={(expandable && open) || undefined}
      data-muted={muted || undefined}
      data-selected={selected || undefined}
      aria-current={(selected && !linked) || undefined}
    >
      <div className="pg-timeline-time">
        {time === "time" ? (
          <Clock at={at} />
        ) : (
          <RelativeTime at={at} exact={time === "both" ? exact : undefined} dateAfter={dateAfter} />
        )}
      </div>
      <span className="pg-timeline-mark" data-tone={tone}>
        {icon ?? <StatusDot tone={tone} />}
      </span>
      <div className="pg-timeline-main">
        <div className="pg-timeline-text">
          {linked ? (
            <Link
              className="pg-timeline-title pg-cover"
              href={href}
              aria-current={selected || undefined}
            >
              {text(title)}
            </Link>
          ) : expandable ? (
            <button
              type="button"
              className="pg-timeline-title pg-cover"
              aria-expanded={open}
              aria-controls={open ? moreId : undefined}
              onClick={() => setOpen(!open)}
            >
              {text(title)}
              <IconChevronDown size={14} className="pg-timeline-chevron" />
            </button>
          ) : (
            <span className="pg-timeline-title">{text(title)}</span>
          )}
          {detail ? <div className="pg-timeline-detail">{text(detail)}</div> : null}
        </div>
        {end ? <div className="pg-timeline-end">{text(end)}</div> : null}
      </div>
      {expandable && open ? (
        <div className="pg-timeline-more" id={moreId}>
          {more}
        </div>
      ) : null}
    </li>
  );
}
