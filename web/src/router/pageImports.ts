import { ROUTES } from './routes';

/** Each page is its own chunk, so a load downloads and compiles only the page it shows. */
export const pageImports = {
  dashboard: () => import('@/features/dashboard/DashboardPage'),
  accounts: () => import('@/features/accounts/AccountsPage'),
  resets: () => import('@/features/resets/ResetsPage'),
  oauthExcluded: () => import('@/pages/AuthFilesOAuthExcludedEditPage'),
  oauthModelAlias: () => import('@/pages/AuthFilesOAuthModelAliasEditPage'),
  routing: () => import('@/features/routing/RoutingPage'),
  pluginResource: () => import('@/features/plugins/PluginResourcePage'),
  plugins: () => import('@/features/plugins/PluginsPage'),
  pluginStore: () => import('@/features/plugins/PluginStorePage'),
  config: () => import('@/features/config/ConfigPage'),
  system: () => import('@/pages/SystemPage'),
  usage: () => import('@/features/taproot-usage/TaprootUsagePage'),
  requestLogs: () => import('@/features/taproot-logs/TaprootLogsPage'),
  backups: () => import('@/features/taproot-backups/TaprootBackupsPage'),
  access: () => import('@/features/taproot-access/TaprootAccessPage'),
  settings: () => import('@/features/taproot-settings/TaprootSettingsPage'),
};

export type PageName = keyof typeof pageImports;

const loaded = new Map<PageName, unknown>();

/** Loads a page's code, and keeps it for `loadedPage`. */
export async function loadPage<K extends PageName>(name: K) {
  const module = await (pageImports[name]() as ReturnType<(typeof pageImports)[K]>);
  loaded.set(name, module);
  return module;
}

/** A page's code when it is there already. */
export const loadedPage = <K extends PageName>(name: K) =>
  loaded.get(name) as Awaited<ReturnType<(typeof pageImports)[K]>> | undefined;

// Every route name is also a page name, so this fails to compile when a route has no page.
const pageByPath = new Map<string, PageName>(
  (Object.keys(ROUTES) as (keyof typeof ROUTES)[]).map((name) => [ROUTES[name], name])
);

/**
 * Starts downloading a hash-route path's page chunk, so it arrives while the connection gate
 * waits for the server instead of after it.
 */
export function preloadPage(path: string) {
  const name = pageByPath.get(path);
  if (name) void loadPage(name).catch(() => undefined);
}
