import { type ReactElement, type ReactNode, useId } from "react";
import { cx } from "../lib/cx";
import type { HeadingLevel } from "../lib/types";
import { Link } from "../provider/link";
import { useText } from "../provider/text";

export interface CardProps {
  /** Defaults to "section". Use "div" for a card that needs no name. */
  as?: "section" | "article" | "div" | undefined;
  title?: ReactNode | undefined;
  /** Defaults to 3. */
  headingLevel?: HeadingLevel | undefined;
  icon?: ReactNode | undefined;
  /** Under the title, in the code font when `monoSubtitle` is set. */
  subtitle?: ReactNode | undefined;
  monoSubtitle?: boolean | undefined;
  /** Status or buttons at the end of the title's line. */
  end?: ReactNode | undefined;
  footer?: ReactNode | undefined;
  /** "none" lets a table or a list reach the edges. Defaults to "normal". */
  padding?: "normal" | "none" | undefined;
  /** Lifts it off the page, for a card that sits over others. */
  raised?: boolean | undefined;
  /** Drops the side borders on a phone, for code that needs the width. */
  bleed?: boolean | undefined;
  /** Makes the whole card one link, named by its title. Buttons inside still work. */
  href?: string | undefined;
  busy?: boolean | undefined;
  "aria-label"?: string | undefined;
  id?: string | undefined;
  className?: string | undefined;
  children?: ReactNode | undefined;
}

/**
 * A framed surface with its title inside. For a titled block of a page, use `Section`. It passes
 * `data-` attributes on.
 */
export function Card({
  as: Tag = "section",
  title,
  headingLevel = 3,
  icon,
  subtitle,
  monoSubtitle = false,
  end,
  footer,
  padding = "normal",
  raised = false,
  bleed = false,
  href,
  busy = false,
  "aria-label": label,
  id,
  className,
  children,
  ...data
}: CardProps): ReactElement {
  const text = useText();
  const titleId = useId();
  const Heading = `h${headingLevel}` as const;
  const titled = title !== undefined && title !== null;
  const linked = href !== undefined && titled;
  return (
    <Tag
      {...data}
      id={id}
      className={cx("pg-card", linked && "pg-cover-host", className)}
      data-padding={padding}
      data-raised={raised || undefined}
      data-bleed={bleed || undefined}
      data-link={linked || undefined}
      aria-busy={busy || undefined}
      aria-label={text(label)}
      aria-labelledby={titled && label === undefined && Tag !== "div" ? titleId : undefined}
    >
      {titled || end ? (
        <div className="pg-card-head">
          {icon ? <span className="pg-card-icon">{icon}</span> : null}
          <div className="pg-card-titles">
            {titled ? (
              <Heading className="pg-card-title" id={titleId}>
                {linked ? (
                  <Link className="pg-card-link pg-cover" href={href}>
                    {text(title)}
                  </Link>
                ) : (
                  text(title)
                )}
              </Heading>
            ) : null}
            {subtitle ? (
              <div className="pg-card-subtitle" data-mono={monoSubtitle || undefined}>
                {text(subtitle)}
              </div>
            ) : null}
          </div>
          {end ? <div className="pg-card-end">{end}</div> : null}
        </div>
      ) : null}
      {children === undefined || children === null || children === false ? null : (
        <div className="pg-card-body">{children}</div>
      )}
      {footer ? <div className="pg-card-footer">{footer}</div> : null}
    </Tag>
  );
}
