import type { TFunction } from 'i18next';
import type { NavBadgeValue, NavGroup, NavItem } from 'pergola';
import {
  IconSidebarAccess,
  IconSidebarAccounts,
  IconSidebarBackups,
  IconSidebarConfig,
  IconSidebarDashboard,
  IconSidebarLogs,
  IconSidebarPlugins,
  IconSidebarResets,
  IconSidebarRouting,
  IconSidebarSettings,
  IconSidebarStore,
  IconSidebarSystem,
  IconSidebarUsage,
} from '@/components/ui/icons';
import {
  resolvePluginAssetURL,
  type PluginResourceEntry,
} from '@/features/plugins/pluginResources';
import { ROUTES } from '@/router/routes';
import type { AttentionSnapshot, NavBadge } from '@/stores/useAttentionStore';
import { PluginIcon } from './PluginIcon';

const PAGES = {
  dashboard: { label: 'nav.dashboard', icon: <IconSidebarDashboard size={16} /> },
  accounts: { label: 'nav.accounts', icon: <IconSidebarAccounts size={16} /> },
  resets: { label: 'nav.resets', icon: <IconSidebarResets size={16} /> },
  usage: { label: 'nav.usage', icon: <IconSidebarUsage size={16} /> },
  requestLogs: { label: 'nav.request_logs', icon: <IconSidebarLogs size={16} /> },
  routing: { label: 'nav.routing', icon: <IconSidebarRouting size={16} /> },
  config: { label: 'nav.config_management', icon: <IconSidebarConfig size={16} /> },
  plugins: { label: 'nav.plugins', icon: <IconSidebarPlugins size={16} /> },
  pluginStore: { label: 'nav.plugin_store', icon: <IconSidebarStore size={16} /> },
  backups: { label: 'nav.backups', icon: <IconSidebarBackups size={16} /> },
  access: { label: 'nav.access', icon: <IconSidebarAccess size={16} /> },
  settings: { label: 'nav.settings', icon: <IconSidebarSettings size={16} /> },
  system: { label: 'nav.system_info', icon: <IconSidebarSystem size={16} /> },
} as const;

type PageName = keyof typeof PAGES;

const OBSERVE: PageName[] = ['dashboard', 'accounts', 'resets', 'usage', 'requestLogs'];
const SERVER: PageName[] = ['routing', 'config'];
const SERVER_PLUGINS: PageName[] = ['plugins', 'pluginStore'];
const SERVER_REST: PageName[] = ['backups', 'access', 'settings', 'system'];

/** A count, or "!" when there is none. The link reads the label after the page's name. */
export function navBadge(badge: NavBadge | undefined): NavBadgeValue | undefined {
  if (!badge) return undefined;
  const { severity: tone, label, count } = badge;
  return count === undefined
    ? { kind: 'alert', label, tone }
    : { kind: 'count', count, label, tone };
}

/**
 * The pages that plugins bring. A plugin with one page is a link under "Plugins", and one with
 * several gets a group of its own under its name.
 */
function pluginGroups(entries: PluginResourceEntry[], apiBase: string, t: TFunction): NavGroup[] {
  const byPlugin = new Map<string, PluginResourceEntry[]>();
  for (const entry of entries) {
    byPlugin.set(entry.pluginID, [...(byPlugin.get(entry.pluginID) ?? []), entry]);
  }
  const single: NavItem[] = [];
  const groups: NavGroup[] = [];
  for (const pages of byPlugin.values()) {
    const items = pages.map((page) => ({
      label: page.label,
      href: page.route,
      icon: <PluginIcon src={resolvePluginAssetURL(page.pluginLogo, apiBase)} />,
    }));
    if (items.length === 1) single.push(...items);
    else groups.push({ title: pages[0].pluginTitle, items });
  }
  return single.length > 0
    ? [{ title: t('nav_groups.plugin_pages'), items: single }, ...groups]
    : groups;
}

/** The sidebar's groups of links, in order. */
export function navGroups({
  t,
  badges,
  supportsPlugin,
  pluginPages,
  apiBase,
}: {
  t: TFunction;
  badges: AttentionSnapshot['badges'];
  supportsPlugin: boolean;
  pluginPages: PluginResourceEntry[];
  apiBase: string;
}): NavGroup[] {
  const items = (names: PageName[]): NavItem[] =>
    names.map((name) => ({
      label: t(PAGES[name].label),
      href: ROUTES[name],
      icon: PAGES[name].icon,
      badge: navBadge(badges[name]),
    }));
  return [
    { title: t('nav_groups.observe'), items: items(OBSERVE) },
    {
      title: t('nav_groups.server'),
      items: items([...SERVER, ...(supportsPlugin ? SERVER_PLUGINS : []), ...SERVER_REST]),
    },
    ...(supportsPlugin ? pluginGroups(pluginPages, apiBase, t) : []),
  ];
}

const trimPath = (pathname: string) => {
  const trimmed = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
  return trimmed === '/dashboard' ? ROUTES.dashboard : trimmed;
};

/** The page's place in the sidebar, a subpage right after its page; null for a page not in it. */
export function routeOrder(groups: NavGroup[], pathname: string): number | null {
  const paths = groups.flatMap((group) => group.items.map((item) => item.href));
  const path = trimPath(pathname);
  if (path === ROUTES.oauthExcluded) return paths.indexOf(ROUTES.routing) + 0.1;
  if (path === ROUTES.oauthModelAlias) return paths.indexOf(ROUTES.routing) + 0.2;
  const exact = paths.indexOf(path);
  if (exact !== -1) return exact;
  const above = paths.findIndex((href) => href !== '/' && path.startsWith(`${href}/`));
  return above === -1 ? null : above;
}

/** The page's name, as the sidebar has it; a subpage has its page's. */
export function pageName(groups: NavGroup[], pathname: string): string | null {
  const order = routeOrder(groups, pathname);
  if (order === null) return null;
  return groups.flatMap((group) => group.items)[Math.floor(order)]?.label ?? null;
}

/** Between Routing and its editors a page slides sideways. Every other change is a short rise. */
export function transitionVariant(from: string, to: string): 'ios' | 'vertical' {
  const isRouting = (pathname: string) => {
    const path = trimPath(pathname);
    return path === ROUTES.routing || path.startsWith(`${ROUTES.routing}/`);
  };
  return isRouting(from) && isRouting(to) ? 'ios' : 'vertical';
}
