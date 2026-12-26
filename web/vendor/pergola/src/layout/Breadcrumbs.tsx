import type { ReactElement, ReactNode } from "react";
import { CopyButton } from "../controls/CopyButton";
import { IconChevronRight } from "../lib/icons";
import { useLabels } from "../provider/context";
import { Link } from "../provider/link";
import { useText } from "../provider/text";

export interface Crumb {
  label: string;
  /** Left out on the last one, which is the page itself. */
  href?: string | undefined;
}

export interface BreadcrumbsProps {
  items: readonly Crumb[];
  /** "path" writes a file path in the code font, with slashes. Defaults to "page". */
  look?: "page" | "path" | undefined;
  /** Shows a button that copies this path. */
  copy?: string | undefined;
}

/**
 * Where the page is, from the top down. Names of pages stay on one line, and the last one gives way
 * first when space runs out. A file path wraps instead, because its end is what matters.
 */
export function Breadcrumbs({ items, look, copy }: BreadcrumbsProps): ReactElement {
  const labels = useLabels();
  return (
    <CrumbTrail items={items} look={look}>
      {copy === undefined ? null : <CopyButton value={copy} label={labels.copyPath} size="sm" />}
    </CrumbTrail>
  );
}

export function CrumbTrail({
  items,
  look = "page",
  children,
}: Pick<BreadcrumbsProps, "items" | "look"> & { children?: ReactNode | undefined }): ReactElement {
  const labels = useLabels();
  const text = useText();
  return (
    <nav className="pg-crumbs" aria-label={labels.breadcrumbs} data-look={look}>
      <ol className="pg-crumbs-list">
        {items.map((item, index) => {
          const last = index === items.length - 1;
          const name = text(item.label);
          const tip = look === "page" ? name : undefined;
          return (
            // Two folders of a path may share a name, and crumbs never change places.
            // biome-ignore lint/suspicious/noArrayIndexKey: the place is what identifies a crumb.
            <li className="pg-crumbs-item" key={index} data-last={last || undefined}>
              {index > 0 ? (
                <span className="pg-crumb-separator" aria-hidden="true">
                  {look === "path" ? "/" : <IconChevronRight size={12} />}
                </span>
              ) : null}
              {item.href === undefined || last ? (
                <span className="pg-crumb" aria-current={last ? "page" : undefined} title={tip}>
                  {name}
                </span>
              ) : (
                <Link className="pg-crumb" href={item.href} title={tip}>
                  {name}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
      {children}
    </nav>
  );
}
