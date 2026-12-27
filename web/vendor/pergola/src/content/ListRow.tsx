import { type ReactElement, type ReactNode, useId, useState } from "react";
import { IconChevronDown, IconChevronRight, IconExternalLink } from "../lib/icons";
import { useLabels } from "../provider/context";
import { Link } from "../provider/link";
import { useText } from "../provider/text";

export interface ListProps {
  /** Names the list for a screen reader. */
  label?: string | undefined;
  /** Draws its own frame, when it is not inside a `Section`. */
  framed?: boolean | undefined;
  /** `ListRow` elements. */
  children: ReactNode;
}

/** Rows with a line between them, in a real `<ul>`. */
export function List({ label, framed = false, children }: ListProps): ReactElement {
  const text = useText();
  return (
    <ul className="pg-list" data-framed={framed || undefined} aria-label={text(label)}>
      {children}
    </ul>
  );
}

export interface ListRowProps {
  id?: string | undefined;
  /** An icon, avatar, checkbox or picture. */
  start?: ReactNode | undefined;
  title: ReactNode;
  /** Right after the title: badges or a status. */
  tags?: ReactNode | undefined;
  /** Under the title. */
  detail?: ReactNode | undefined;
  /** At the end: a value, with an optional second line. On a phone it stays beside the title. */
  end?: ReactNode | undefined;
  endDetail?: ReactNode | undefined;
  /** Buttons, after `end`. They work even when the row is a link. */
  actions?: ReactNode | undefined;
  /** Makes the whole row one link, named by its title. */
  href?: string | undefined;
  /** With `href`: opens in a new tab. */
  external?: boolean | undefined;
  /** Shows a chevron, for a row that opens a page. */
  chevron?: boolean | undefined;
  /** Opens under the row. The title becomes the button that toggles it. */
  more?: ReactNode | undefined;
  open?: boolean | undefined;
  onOpenChange?: ((open: boolean) => void) | undefined;
  /** A full-width line under the row, such as a bar or an error. */
  below?: ReactNode | undefined;
  selected?: boolean | undefined;
  /** Set aside. Its text keeps its contrast. */
  muted?: boolean | undefined;
  /** Just arrived. A tint marks it until this turns false. */
  fresh?: boolean | undefined;
}

export function ListRow({
  id,
  start,
  title,
  tags,
  detail,
  end,
  endDetail,
  actions,
  href,
  external = false,
  chevron = false,
  more,
  open: given,
  onOpenChange,
  below,
  selected = false,
  muted = false,
  fresh = false,
}: ListRowProps): ReactElement {
  const text = useText();
  const labels = useLabels();
  const moreId = useId();
  const [own, setOwn] = useState(false);
  const open = given ?? own;
  const linked = href !== undefined;
  const expandable = !linked && more !== undefined && more !== null && more !== false;
  const covered = linked || expandable;

  const toggle = () => {
    setOwn(!open);
    onOpenChange?.(!open);
  };

  const name = linked ? (
    <Link
      className="pg-row-title pg-cover"
      href={href}
      external={external}
      aria-current={selected || undefined}
    >
      {text(title)}
      {external ? (
        <>
          <span className="pg-sr-only"> {labels.newTab}</span>
          <IconExternalLink size={12} className="pg-row-external" />
        </>
      ) : null}
    </Link>
  ) : expandable ? (
    <button
      type="button"
      className="pg-row-title pg-cover"
      aria-expanded={open}
      aria-controls={open ? moreId : undefined}
      onClick={toggle}
    >
      {text(title)}
    </button>
  ) : (
    <span className="pg-row-title">{text(title)}</span>
  );

  return (
    <li
      id={id}
      className="pg-row"
      data-link={linked || undefined}
      data-expandable={expandable || undefined}
      data-open={(expandable && open) || undefined}
      data-selected={selected || undefined}
      data-muted={muted || undefined}
      data-fresh={fresh || undefined}
      aria-current={(selected && !linked) || undefined}
    >
      <div className={covered ? "pg-row-inside pg-cover-host" : "pg-row-inside"}>
        <div className="pg-row-line">
          {start ? <div className="pg-row-start">{start}</div> : null}
          <div className="pg-row-body">
            <div className="pg-row-main">
              <div className="pg-row-head">
                {name}
                {tags ? <div className="pg-row-tags">{tags}</div> : null}
              </div>
              {detail ? <div className="pg-row-detail">{text(detail)}</div> : null}
            </div>
            {end || end === 0 || endDetail ? (
              <div className="pg-row-end">
                <div className="pg-row-value">{text(end)}</div>
                {endDetail ? <div className="pg-row-end-detail">{text(endDetail)}</div> : null}
              </div>
            ) : null}
          </div>
          {actions || expandable || chevron ? (
            <div className="pg-row-tail">
              {actions ? <div className="pg-row-actions">{actions}</div> : null}
              {expandable || chevron ? (
                <span className="pg-row-chevron">
                  {expandable ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
        {below ? <div className="pg-row-below">{below}</div> : null}
      </div>
      {expandable && open ? (
        <div className="pg-row-more" id={moreId}>
          {more}
        </div>
      ) : null}
    </li>
  );
}
