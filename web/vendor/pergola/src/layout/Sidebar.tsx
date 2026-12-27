import {
  type FocusEvent,
  type MouseEvent,
  memo,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
  useEffect,
  useState,
} from "react";
import { IconButton } from "../controls/IconButton";
import { IconChevronLeft, IconChevronRight, IconX } from "../lib/icons";
import { useLabels } from "../provider/context";
import { Link } from "../provider/link";
import { useText } from "../provider/text";
import type { ThemeChoice } from "../theme/script";
import { alike } from "./alike";
import { hasBadge, NavBadge } from "./NavBadge";
import { findCurrent, type Nav, type NavItem, toGroups } from "./nav";
import { ThemeButton } from "./ThemeButton";

/** Content of the app's own. The function form learns whether the sidebar is only icons. */
export type SidebarSlot = ReactNode | ((state: { collapsed: boolean }) => ReactNode);

export interface Brand {
  name: string;
  /** Two letters or an icon. Defaults to the first letter of the name. */
  mark?: ReactNode | undefined;
  /** Defaults to "/". */
  href?: string | undefined;
}

export interface SidebarProps {
  /** The app's name, or its name and mark. */
  brand: string | Brand;
  /** Leave it out when the sidebar is not for pages. */
  nav?: Nav | undefined;
  /** The address now, in the same form as the links. */
  currentPath: string;
  /** Between the brand and the links: a status, a search field. It does not scroll. */
  sidebarTop?: SidebarSlot | undefined;
  /** Under the links, or in their place: a list of people or servers. It scrolls with them. */
  sidebarBody?: SidebarSlot | undefined;
  /** Above the version: a signed-in user, a link to the docs, Sign out. */
  sidebarFooter?: SidebarSlot | undefined;
  /** Shown at the bottom, such as "v0.3.0". */
  version?: string | undefined;
  /**
   * Shows the theme button at the bottom. Turn it off for an app with one theme, or list the choices it
   * steps through. Default true, which is all three.
   */
  themeSwitch?: boolean | readonly ThemeChoice[] | undefined;
}

interface SidebarInternals extends SidebarProps {
  ref: Ref<HTMLDivElement>;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  menuOpen: boolean;
  onMenuClose: () => void;
}

export function toBrand(brand: string | Brand): Brand {
  return typeof brand === "string" ? { name: brand } : brand;
}

/** `current` is null for a link that it does not concern, which then does not draw again when it changes. */
const NavLink = memo(function NavLink({
  item,
  current,
}: {
  item: NavItem;
  current: NavItem | null;
}): ReactElement {
  const text = useText();
  const inside = item.items?.includes(current as NavItem) ?? false;
  const badge = hasBadge(item.badge) ? item.badge : undefined;
  return (
    <li className="pg-nav-entry">
      <Link
        className="pg-nav-link"
        href={item.href}
        external={item.external}
        aria-current={item === current ? "page" : undefined}
        data-inside={inside || undefined}
        data-tip={text(item.label)}
      >
        {item.icon ? (
          <span className="pg-nav-icon">{item.icon}</span>
        ) : (
          <span className="pg-nav-initials" aria-hidden="true">
            {Array.from(text(item.label)).slice(0, 2).join("")}
          </span>
        )}
        <span className="pg-nav-label">{text(item.label)}</span>
        {badge ? (
          <>
            <span className="pg-sr-only">{text(badge.label)}</span>
            <NavBadge value={badge} />
          </>
        ) : null}
      </Link>
      {item.items && (inside || item === current) ? (
        <ul className="pg-nav-list" data-nested="">
          {item.items.map((child) => (
            <NavLink key={child.href} item={child} current={current} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}, alike);

/** The links. An app draws its frame again with every answer. */
const Links = memo(function Links({
  nav,
  currentPath,
}: {
  nav: Nav;
  currentPath: string;
}): ReactElement {
  const labels = useLabels();
  const text = useText();
  const current = findCurrent(nav, currentPath);
  return (
    <nav className="pg-nav" aria-label={labels.mainNavigation}>
      {toGroups(nav).map((group, index) => (
        <div className="pg-nav-group" key={group.title ?? `group-${index}`}>
          {group.title ? <h2 className="pg-nav-title">{text(group.title)}</h2> : null}
          <ul className="pg-nav-list">
            {group.items.map((item) => (
              <NavLink
                key={item.href}
                item={item}
                current={item === current || item.items ? current : null}
              />
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}, alike);

const Theme = memo(ThemeButton);

/** The name of a link that shows only its icon. */
function Tip({
  text,
  top,
  onHide,
}: {
  text: string;
  top: number;
  onHide: () => void;
}): ReactElement {
  useEffect(() => {
    // Wherever the focus is: the pointer alone brings one too.
    const hide = (event: KeyboardEvent) => {
      if (event.key === "Escape") onHide();
    };
    window.addEventListener("keydown", hide);
    return () => window.removeEventListener("keydown", hide);
  });
  return (
    <span className="pg-sidebar-tip" style={{ top }} aria-hidden="true">
      {text}
    </span>
  );
}

/** The sidebar inside `AppShell`. On a phone the same element slides in as a drawer. */
export function Sidebar({
  ref,
  brand,
  nav,
  currentPath,
  sidebarTop,
  sidebarBody,
  sidebarFooter,
  version,
  themeSwitch = true,
  collapsed,
  onCollapsedChange,
  menuOpen,
  onMenuClose,
}: SidebarInternals): ReactElement {
  const labels = useLabels();
  const text = useText();
  const [tip, setTip] = useState<{ text: string; top: number } | null>(null);
  const { name, mark, href = "/" } = toBrand(brand);
  // The drawer is wide enough for words, so it ignores the saved width.
  const narrow = collapsed && !menuOpen;
  if (tip && !narrow) setTip(null);
  const fill = (slot: SidebarSlot) =>
    typeof slot === "function" ? slot({ collapsed: narrow }) : slot;

  const point = (event: FocusEvent | PointerEvent) => {
    const link = (event.target as Element).closest<HTMLElement>("[data-tip]");
    if (!narrow || !link) {
      setTip(null);
      return;
    }
    const box = link.getBoundingClientRect();
    const frame = event.currentTarget.getBoundingClientRect();
    const { tip: text = "" } = link.dataset;
    setTip({ text, top: box.top - frame.top + box.height / 2 });
  };
  const follow = (event: MouseEvent) => {
    if (menuOpen && (event.target as Element).closest("a[href]")) onMenuClose();
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: it only watches the links inside it.
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: aria-modal is only there with the role.
    // biome-ignore lint/a11y/useKeyWithClickEvents: following a link with a key clicks it too.
    <div
      ref={ref}
      className="pg-sidebar"
      role={menuOpen ? "dialog" : "banner"}
      aria-modal={menuOpen || undefined}
      aria-label={menuOpen ? text(name) : undefined}
      tabIndex={menuOpen ? -1 : undefined}
      onClick={follow}
      onPointerOver={point}
      onPointerLeave={() => setTip(null)}
      onFocus={point}
      onBlur={() => setTip(null)}
    >
      <div className="pg-sidebar-head">
        <Link className="pg-brand" href={href} data-tip={text(name)}>
          <span className="pg-brand-mark" aria-hidden="true">
            {mark ?? name.charAt(0).toUpperCase()}
          </span>
          <span className="pg-brand-name">{text(name)}</span>
        </Link>
        <span className="pg-sidebar-close">
          <IconButton icon={<IconX />} label={labels.closeMenu} onClick={onMenuClose} />
        </span>
      </div>
      {sidebarTop ? <div className="pg-sidebar-top">{fill(sidebarTop)}</div> : null}
      <div className="pg-sidebar-scroll">
        {nav && nav.length > 0 ? <Links nav={nav} currentPath={currentPath} /> : null}
        {sidebarBody ? <div className="pg-sidebar-body">{fill(sidebarBody)}</div> : null}
      </div>
      {sidebarFooter || version || themeSwitch ? (
        <div className="pg-sidebar-foot">
          {sidebarFooter ? <div className="pg-sidebar-foot-slot">{fill(sidebarFooter)}</div> : null}
          {version || themeSwitch ? (
            <div className="pg-sidebar-foot-line">
              {version ? <span className="pg-sidebar-version">{version}</span> : null}
              {themeSwitch ? (
                <Theme choices={themeSwitch === true ? undefined : themeSwitch} />
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
      <button
        type="button"
        className="pg-sidebar-handle"
        aria-label={collapsed ? labels.expandSidebar : labels.collapseSidebar}
        aria-expanded={!collapsed}
        aria-keyshortcuts="Control+B Meta+B"
        onClick={() => onCollapsedChange(!collapsed)}
      >
        {collapsed ? <IconChevronRight size={12} /> : <IconChevronLeft size={12} />}
      </button>
      {tip ? <Tip {...tip} onHide={() => setTip(null)} /> : null}
    </div>
  );
}
