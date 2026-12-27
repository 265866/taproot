import {
  memo,
  type ReactElement,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { isLayerOpen, useLayer } from "../provider/layers";
import { alike } from "./alike";
import { findCurrent, sumBadges, toGroups } from "./nav";
import { PhoneNav, type PhoneNavItem } from "./PhoneNav";
import { Sidebar, type SidebarProps, toBrand } from "./Sidebar";
import { MAIN_ID, SkipLink } from "./SkipLink";
import { AppShellContext, type AppShellInternals } from "./shell";
import { useStoredFlag } from "./useStoredFlag";

export interface AppShellProps extends SidebarProps {
  /**
   * "sidebar" is the standard. "topbar" puts the brand and links in one bar at the top, for an app
   * with two or three pages. Defaults to "sidebar".
   */
  layout?: "sidebar" | "topbar" | undefined;
  /**
   * How a phone reaches the pages. "auto" uses a bottom bar for up to five links and a slide-out
   * menu for more. "none" is for an app that opens pages from the content and goes Back.
   */
  phoneNav?: "auto" | "bar" | "menu" | "none" | undefined;
  /** Puts other links in the bottom bar, such as a page's tabs, or a "More" that opens the menu. */
  phoneItems?: readonly PhoneNavItem[] | undefined;
  /**
   * The number on the phone's menu button, for an app that counts better than its links do. Without it the button
   * adds up what their badges show.
   */
  attention?: number | undefined;
  /** Shown in the page strip on phones: a connection badge that must not hide in a menu. */
  phoneStatus?: ReactNode | undefined;
  /** The window width where the phone layout starts. Defaults to 768. */
  phoneBelow?: 768 | 1024 | undefined;
  /** Above every page and always in view, such as "The server cannot be reached". */
  banner?: ReactNode | undefined;
  /** Whether the sidebar starts as icons, before the reader has chosen. */
  defaultCollapsed?: boolean | undefined;
  /** The localStorage key the sidebar's width is kept under. Defaults to "pergola.sidebar". */
  collapsedKey?: string | undefined;
  /** Hosts for toasts and dialogs, which belong beside the page and not in it. */
  overlays?: ReactNode | undefined;
  /** The current `Page`. */
  children?: ReactNode | undefined;
}

const MAX_BAR = 5;

/** The bar is on every page, and hardly ever changes with the page's data. */
const PhoneBar = memo(PhoneNav, alike);

/** Fields that take Control+B as bold. */
const isEditor = (target: EventTarget | null) =>
  target instanceof HTMLElement && target.isContentEditable;

/**
 * The frame around every page: sidebar, phone navigation and skip link. The window scrolls, never
 * an inner box, so Back and sticky headers work.
 */
export function AppShell({
  layout = "sidebar",
  phoneNav = "auto",
  phoneItems,
  attention,
  phoneStatus,
  phoneBelow = 768,
  banner,
  defaultCollapsed = false,
  collapsedKey = "pergola.sidebar",
  overlays,
  children,
  ...sidebar
}: AppShellProps): ReactElement {
  const { nav = [], currentPath, brand } = sidebar;
  const [collapsed, setCollapsed] = useStoredFlag(collapsedKey, defaultCollapsed);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuUsed, setMenuUsed] = useState(false);
  const [barHidden, setBarHidden] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);
  const bannerBox = useRef<HTMLDivElement>(null);
  const { isTop } = useLayer(menuOpen);

  const links = toGroups(nav).flatMap((group) => group.items);
  let phone = phoneNav;
  if (phone === "auto") {
    if (phoneItems) phone = "bar";
    else if (layout === "topbar" || links.length === 0) phone = "none";
    else phone = links.length <= MAX_BAR ? "bar" : "menu";
  }
  // The top bar is on phones too, so there is no menu to slide out.
  const hasMenu = layout === "sidebar";
  if (phone === "menu" && !hasMenu) phone = "none";
  const items = phoneItems ?? links;

  const openMenu = useCallback(
    (open: boolean) => {
      if (open && !hasMenu) return;
      if (open) {
        opener.current = document.activeElement;
        setMenuUsed(true);
      }
      setMenuOpen(open);
    },
    [hasMenu],
  );

  // After the page is no longer inert, or its button could not take focus back.
  useLayoutEffect(() => {
    const target = menuOpen ? panel.current : opener.current;
    if (target instanceof HTMLElement && target.isConnected) target.focus({ preventScroll: true });
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || !isTop()) return;
      if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
      event.preventDefault();
      setMenuOpen(false);
    };
    const desktop = window.matchMedia(`(min-width: ${phoneBelow}px)`);
    const widen = () => {
      if (desktop.matches) setMenuOpen(false);
    };
    window.addEventListener("keydown", close);
    desktop.addEventListener("change", widen);
    return () => {
      window.removeEventListener("keydown", close);
      desktop.removeEventListener("change", widen);
    };
  }, [menuOpen, isTop, phoneBelow]);

  useEffect(() => {
    if (layout !== "sidebar") return;
    const toggle = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "b" || event.shiftKey || event.altKey) return;
      if (event.metaKey === event.ctrlKey || event.defaultPrevented || event.repeat) return;
      if (isEditor(event.target) || isLayerOpen()) return;
      event.preventDefault();
      setCollapsed(!collapsed);
    };
    window.addEventListener("keydown", toggle);
    return () => window.removeEventListener("keydown", toggle);
  }, [layout, collapsed, setCollapsed]);

  const bar = phone === "bar" && !barHidden;
  // For what is outside of the shell, and the window itself.
  useLayoutEffect(() => {
    const { dataset } = document.documentElement;
    const say = (name: string, value: string) => {
      // Said again, it would make the browser look at the page again.
      if (dataset[name] !== value) dataset[name] = value;
    };
    if (layout === "topbar") say("pgTop", "");
    if (bar) say("pgBar", `${phoneBelow}`);
    if (menuOpen) say("pgMenu", `${phoneBelow}`);
    return () => {
      for (const name of ["pgTop", "pgBar", "pgMenu"]) delete dataset[name];
    };
  }, [layout, bar, menuOpen, phoneBelow]);

  // Sticky parts sit under the banner, whose height depends on its text.
  const hasBanner = Boolean(banner);
  useLayoutEffect(() => {
    const box = bannerBox.current;
    if (!hasBanner || !box) return;
    const root = document.documentElement;
    const measure = () => {
      root.style.setProperty("--pg-banner-height", `${box.getBoundingClientRect().height}px`);
    };
    measure();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    observer?.observe(box);
    return () => {
      observer?.disconnect();
      root.style.removeProperty("--pg-banner-height");
    };
  }, [hasBanner]);

  const appName = toBrand(brand).name;
  const badges = sumBadges(nav);
  const count = attention ?? badges.count;
  const tone = badges.count === 0 ? "danger" : badges.tone;
  const words = attention === undefined ? badges.words : undefined;
  const state = useMemo<AppShellInternals>(
    () => ({
      collapsed,
      setCollapsed,
      menuOpen,
      setMenuOpen: openMenu,
      appName,
      hasMenuButton: phone === "menu",
      attention: { count, tone, words },
      phoneStatus,
      setBarHidden,
      menuOpener: opener,
    }),
    [collapsed, setCollapsed, menuOpen, openMenu, appName, phone, count, tone, words, phoneStatus],
  );

  return (
    <AppShellContext value={state}>
      <div
        className="pg-shell"
        data-layout={layout}
        data-collapsed={(layout === "sidebar" && collapsed) || undefined}
        data-phone-nav={phone === "bar" && barHidden ? "none" : phone}
        data-phone-below={phoneBelow}
        data-menu-open={menuOpen || undefined}
        data-menu-unused={(hasMenu && !menuUsed) || undefined}
      >
        <SkipLink inert={menuOpen} />
        {hasBanner ? (
          <div className="pg-shell-banner" role="status" inert={menuOpen} ref={bannerBox}>
            {banner}
          </div>
        ) : null}
        <Sidebar
          {...sidebar}
          ref={panel}
          collapsed={layout === "sidebar" && collapsed}
          onCollapsedChange={setCollapsed}
          menuOpen={menuOpen}
          onMenuClose={() => setMenuOpen(false)}
        />
        <div className="pg-shell-scrim" aria-hidden="true" onClick={() => setMenuOpen(false)} />
        <main className="pg-shell-main" id={MAIN_ID} tabIndex={-1} inert={menuOpen}>
          {children}
        </main>
        {bar ? (
          <PhoneBar
            items={items}
            current={findCurrent(phoneItems ? phoneItems.filter(isLink) : nav, currentPath)}
            menuOpen={menuOpen}
            onOpenMenu={openMenu}
          />
        ) : null}
        {overlays}
      </div>
    </AppShellContext>
  );
}

function isLink(item: PhoneNavItem): item is Exclude<PhoneNavItem, { opensMenu: true }> {
  return !("opensMenu" in item);
}
