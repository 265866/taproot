import type { ReactElement, ReactNode } from "react";
import { useText } from "../provider/text";

export interface EmptyStateProps {
  /** One line: "No alerts yet". */
  title: string;
  /**
   * Why it is empty. "none" is nothing yet, "no-match" is a filter that hides everything, and
   * "not-loaded" is not known. Defaults to "none".
   */
  kind?: "none" | "no-match" | "not-loaded" | undefined;
  icon?: ReactNode | undefined;
  /** The one next step, such as "Clear filters". */
  action?: ReactNode | undefined;
  /**
   * "line" fits inside a list or a table. "panel" has a dashed frame. "page" fills the page and
   * makes the title its heading. Defaults to "panel".
   */
  look?: "line" | "panel" | "page" | undefined;
  /** A sentence, which may hold a link. */
  children?: ReactNode | undefined;
}

/** Says that there is nothing here, and why. */
export function EmptyState({
  title,
  kind = "none",
  icon,
  action,
  look = "panel",
  children,
}: EmptyStateProps): ReactElement {
  const text = useText();
  const words = (
    <>
      {look === "page" ? (
        <h1 className="pg-empty-title" tabIndex={-1}>
          {text(title)}
        </h1>
      ) : (
        <p className="pg-empty-title">{text(title)}</p>
      )}
      {children ? <div className="pg-empty-body">{text(children)}</div> : null}
    </>
  );
  return (
    <div className="pg-empty" data-look={look} data-kind={kind}>
      {icon ? <span className="pg-empty-icon">{icon}</span> : null}
      <div className="pg-empty-text" role={kind === "no-match" ? "status" : undefined}>
        {words}
      </div>
      {action ? <div className="pg-empty-action">{action}</div> : null}
    </div>
  );
}
