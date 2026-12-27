import { Suspense, lazy, useEffect, useState, type ComponentType } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useLocation, useRoutes, type Location } from 'react-router-dom';
import { Page, Spinner } from 'pergola';
import { PageErrorBoundary } from '@/components/common/PageErrorBoundary';
import { usePageFrame } from '@/components/layout/pageFrame';
import { useAuthStore } from '@/stores';
import { loadPage, loadedPage, type PageName } from './pageImports';
import styles from './MainRoutes.module.scss';
import { LEGACY_REDIRECTS, ROUTES, legacyRedirectTarget } from './routes';

const RELOADED_FOR_CHUNK = 'taproot.reloadedForChunk';

type PageModule<N extends PageName> = Awaited<ReturnType<typeof loadPage<N>>>;

/**
 * A page whose code loads when it is opened. One whose code is there already, as `main.tsx` sees to
 * for the first, is drawn at once: `lazy` would show the placeholder first, and React then holds the
 * page back until that has stood for 300 ms.
 */
function page<N extends PageName>(name: N, pick: (module: PageModule<N>) => ComponentType) {
  const Lazy = lazy(async () => {
    try {
      const module = await loadPage(name);
      sessionStorage.removeItem(RELOADED_FOR_CHUNK);
      return { default: pick(module) };
    } catch (error) {
      // After an upgrade the server holds only the new build's chunks, so a tab still running the
      // old build cannot load a page it has not opened yet. Reload once to pick up the new build.
      if (sessionStorage.getItem(RELOADED_FOR_CHUNK) === null) {
        sessionStorage.setItem(RELOADED_FOR_CHUNK, '1');
        window.location.reload();
        return new Promise<never>(() => undefined);
      }
      throw error;
    }
  });
  return function LoadedPage() {
    // Chosen once: another component in its place would start the page anew.
    const [Content] = useState<ComponentType>(() => {
      const module = loadedPage(name);
      if (!module) return Lazy;
      // It has loaded, so the next page that a new build has removed may reload the tab again.
      sessionStorage.removeItem(RELOADED_FOR_CHUNK);
      return pick(module);
    });
    return <Content />;
  };
}

const DashboardPage = page('dashboard', (module) => module.DashboardPage);
const AccountsPage = page('accounts', (module) => module.AccountsPage);
const ResetsPage = page('resets', (module) => module.ResetsPage);
const AuthFilesOAuthExcludedEditPage = page(
  'oauthExcluded',
  (module) => module.AuthFilesOAuthExcludedEditPage
);
const AuthFilesOAuthModelAliasEditPage = page(
  'oauthModelAlias',
  (module) => module.AuthFilesOAuthModelAliasEditPage
);
const RoutingPage = page('routing', (module) => module.RoutingPage);
const PluginResourcePage = page('pluginResource', (module) => module.PluginResourcePage);
const PluginsPage = page('plugins', (module) => module.PluginsPage);
const PluginStorePage = page('pluginStore', (module) => module.PluginStorePage);
const ConfigPage = page('config', (module) => module.ConfigPage);
const SystemPage = page('system', (module) => module.SystemPage);
const TaprootUsagePage = page('usage', (module) => module.TaprootUsagePage);
const TaprootLogsPage = page('requestLogs', (module) => module.TaprootLogsPage);
const TaprootBackupsPage = page('backups', (module) => module.TaprootBackupsPage);
const TaprootAccessPage = page('access', (module) => module.TaprootAccessPage);
const TaprootSettingsPage = page('settings', (module) => module.TaprootSettingsPage);

/** Sends an old address to its new page. */
function LegacyRedirect({ to }: { to: string }) {
  const location = useLocation();
  return <Navigate to={legacyRedirectTarget(to, location)} replace />;
}

const createMainRoutes = (supportsPlugin: boolean) => [
  { path: ROUTES.dashboard, element: <DashboardPage /> },
  { path: '/dashboard', element: <Navigate to={ROUTES.dashboard} replace /> },
  { path: ROUTES.accounts, element: <AccountsPage /> },
  { path: ROUTES.resets, element: <ResetsPage /> },
  { path: ROUTES.usage, element: <TaprootUsagePage /> },
  { path: ROUTES.requestLogs, element: <TaprootLogsPage /> },
  { path: ROUTES.routing, element: <RoutingPage /> },
  { path: ROUTES.oauthExcluded, element: <AuthFilesOAuthExcludedEditPage /> },
  { path: ROUTES.oauthModelAlias, element: <AuthFilesOAuthModelAliasEditPage /> },
  ...Object.entries(LEGACY_REDIRECTS).map(([path, to]) => ({
    path,
    element: <LegacyRedirect to={to} />,
  })),
  { path: ROUTES.config, element: <ConfigPage /> },
  ...(supportsPlugin
    ? [
        { path: '/plugin-pages/:pluginId/:menuIndex', element: <PluginResourcePage /> },
        { path: ROUTES.plugins, element: <PluginsPage /> },
        { path: ROUTES.pluginStore, element: <PluginStorePage /> },
        { path: '/plugins/*', element: <Navigate to={ROUTES.plugins} replace /> },
      ]
    : [
        { path: '/plugin-pages/*', element: <Navigate to={ROUTES.dashboard} replace /> },
        { path: '/plugins/*', element: <Navigate to={ROUTES.dashboard} replace /> },
        { path: ROUTES.pluginStore, element: <Navigate to={ROUTES.dashboard} replace /> },
      ]),
  { path: ROUTES.backups, element: <TaprootBackupsPage /> },
  { path: ROUTES.access, element: <TaprootAccessPage /> },
  { path: ROUTES.settings, element: <TaprootSettingsPage /> },
  { path: ROUTES.system, element: <SystemPage /> },
  { path: '/logs', element: <Navigate to={`${ROUTES.requestLogs}?tab=app`} replace /> },
  { path: '*', element: <Navigate to={ROUTES.dashboard} replace /> },
];

const LOADING_DELAY_MS = 150;

/** Shown while a page's code downloads; held back briefly so a fast load does not flash it. */
function PageLoading() {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(true), LOADING_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <Page {...usePageFrame()} headline={false}>
      <div className={styles.loading} aria-busy="true">
        {visible ? <Spinner size={24} label={t('common.loading')} /> : null}
      </div>
    </Page>
  );
}

export function MainRoutes({ location }: { location?: Location }) {
  const supportsPlugin = useAuthStore((state) => state.supportsPlugin);
  const currentLocation = useLocation();
  const element = useRoutes(createMainRoutes(supportsPlugin), location);
  return (
    <PageErrorBoundary resetKey={(location ?? currentLocation).pathname}>
      <Suspense fallback={<PageLoading />}>{element}</Suspense>
    </PageErrorBoundary>
  );
}
