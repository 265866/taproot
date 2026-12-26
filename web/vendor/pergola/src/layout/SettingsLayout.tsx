import { type ReactElement, type ReactNode, useId } from "react";
import { useLabels } from "../provider/context";
import { Link } from "../provider/link";
import { useText } from "../provider/text";
import { hasBadge, NavBadge } from "./NavBadge";
import { findCurrent, type NavGroup, type NavItem } from "./nav";

export interface SettingsLayoutProps {
  /** Pages of settings. Leave it out for a single page. */
  sections?: readonly NavGroup[] | undefined;
  /** The address now, in the same form as the links. */
  currentPath?: string | undefined;
  /** Names the list of pages. Defaults to the "settings" label. */
  label?: string | undefined;
  /**
   * "column" keeps one readable column. "cards" puts sections in two columns where they fit.
   * Defaults to "column".
   */
  content?: "column" | "cards" | undefined;
  children: ReactNode;
}

function SettingsLink({
  item,
  current,
  nested = false,
}: {
  item: NavItem;
  current: NavItem | null;
  nested?: boolean | undefined;
}): ReactElement {
  const text = useText();
  const badge = hasBadge(item.badge) ? item.badge : undefined;
  return (
    <>
      <li className="pg-settings-item">
        <Link
          className="pg-settings-link"
          href={item.href}
          external={item.external}
          aria-current={item === current ? "page" : undefined}
          data-nested={nested || undefined}
        >
          {item.icon ? <span className="pg-settings-icon">{item.icon}</span> : null}
          <span className="pg-settings-label">{text(item.label)}</span>
          {badge ? (
            <>
              <span className="pg-sr-only">{text(badge.label)}</span>
              <NavBadge value={badge} />
            </>
          ) : null}
        </Link>
      </li>
      {item.items?.map((child) => (
        <SettingsLink key={child.href} item={child} current={current} nested />
      ))}
    </>
  );
}

/**
 * Settings pages: their list beside the content in wide windows, and above it, all visible, in
 * narrow ones and on phones.
 */
export function SettingsLayout({
  sections = [],
  currentPath = "",
  label,
  content = "column",
  children,
}: SettingsLayoutProps): ReactElement {
  const labels = useLabels();
  const text = useText();
  const id = useId();
  const current = findCurrent(sections, currentPath);
  const groups = sections.filter((group) => group.items.length > 0);
  return (
    <div className="pg-settings">
      <div className="pg-settings-frame" data-list={groups.length > 0 || undefined}>
        {groups.length > 0 ? (
          <nav className="pg-settings-nav" aria-label={text(label) ?? labels.settings}>
            {groups.map((group, index) => {
              const titleId = group.title === undefined ? undefined : `${id}-${index}`;
              return (
                <div className="pg-settings-group" key={group.title ?? `group-${index}`}>
                  {group.title === undefined ? null : (
                    <p className="pg-settings-group-title" id={titleId}>
                      {text(group.title)}
                    </p>
                  )}
                  <ul className="pg-settings-list" aria-labelledby={titleId}>
                    {group.items.map((item) => (
                      <SettingsLink key={item.href} item={item} current={current} />
                    ))}
                  </ul>
                </div>
              );
            })}
          </nav>
        ) : null}
        <div className="pg-settings-content" data-content={content}>
          {children}
        </div>
      </div>
    </div>
  );
}
