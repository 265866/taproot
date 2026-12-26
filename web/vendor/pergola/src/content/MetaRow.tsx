import { Children, isValidElement, type ReactElement, type ReactNode } from "react";
import { cx } from "../lib/cx";
import { useText } from "../provider/text";

export interface MetaRowProps {
  /** Text, links, times or badges. Null children are skipped. */
  children: ReactNode;
  className?: string | undefined;
}

/** Facts on one line with a dot between them. The dot never starts or ends a wrapped line. */
export function MetaRow({ children, className }: MetaRowProps): ReactElement {
  const text = useText();
  const facts = Children.toArray(children).filter(
    (child) => typeof child !== "string" || child.trim() !== "",
  );
  return (
    <div className={cx("pg-meta", className)}>
      <div className="pg-meta-line">
        {facts.map((fact, index) => (
          <span className="pg-meta-item" key={isValidElement(fact) ? fact.key : index}>
            {text(fact)}
          </span>
        ))}
      </div>
    </div>
  );
}
