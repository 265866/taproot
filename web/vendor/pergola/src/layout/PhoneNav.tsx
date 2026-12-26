import type { ReactElement } from "react";
import { IconMenu } from "../lib/icons";
import { useLabels } from "../provider/context";
import { Link } from "../provider/link";
import { useText } from "../provider/text";
import { hasBadge, NavBadge } from "./NavBadge";
import type { NavItem } from "./nav";

/** An item of the phone bar that opens the sidebar's drawer, such as "More". */
export interface PhoneMenuItem {
  opensMenu: true;
  label: string;
  icon?: NavItem["icon"];
  badge?: NavItem["badge"];
  /** Lights it up. Defaults to true while the bar shows no other current page. */
  current?: boolean | undefined;
}

export type PhoneNavItem = NavItem | PhoneMenuItem;

export interface PhoneNavProps {
  items: readonly PhoneNavItem[];
  current: NavItem | null;
  onOpenMenu: () => void;
  menuOpen: boolean;
}

/** The bar at the bottom of a phone. `AppShell` shows it for up to five links. */
export function PhoneNav({ items, current, onOpenMenu, menuOpen }: PhoneNavProps): ReactElement {
  const labels = useLabels();
  const text = useText();
  return (
    <nav className="pg-phone-bar" aria-label={labels.mainNavigation} inert={menuOpen}>
      {items.map((item) => {
        const badge = hasBadge(item.badge) ? item.badge : undefined;
        const word = text(("shortLabel" in item ? item.shortLabel : undefined) ?? item.label);
        const inside = (
          <>
            <span className="pg-phone-bar-icon">
              {item.icon ?? <IconMenu size={20} />}
              {badge ? (
                <span className="pg-phone-bar-badge">
                  <NavBadge value={badge} />
                </span>
              ) : null}
            </span>
            <span className="pg-phone-bar-label">{word}</span>
            {badge ? <span className="pg-sr-only">{text(badge.label)}</span> : null}
          </>
        );
        if ("opensMenu" in item) {
          return (
            <button
              key="menu"
              type="button"
              className="pg-phone-bar-item"
              aria-haspopup="dialog"
              aria-expanded={menuOpen}
              data-current={(item.current ?? current === null) || undefined}
              onClick={onOpenMenu}
            >
              {inside}
            </button>
          );
        }
        const isCurrent = item === current || (current !== null && item.items?.includes(current));
        return (
          <Link
            key={item.href}
            className="pg-phone-bar-item"
            href={item.href}
            external={item.external}
            aria-current={isCurrent ? "page" : undefined}
            data-current={isCurrent || undefined}
          >
            {inside}
          </Link>
        );
      })}
    </nav>
  );
}
