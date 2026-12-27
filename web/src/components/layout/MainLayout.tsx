import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, type Location } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AppShell, isLayerOpen, RouteFocus, toast } from 'pergola';
import { PageTransition } from '@/components/common/PageTransition';
import { TaprootMark } from '@/components/common/TaprootMark';
import { NeedsYouRunsContext, useFixRuns } from '@/features/dashboard/hooks/needsYouRuns';
import {
  collectPluginResourceEntries,
  PLUGIN_RESOURCES_REFRESH_EVENT,
  type PluginResourceEntry,
} from '@/features/plugins/pluginResources';
import { summarizeRefreshAll, triggerHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { MainRoutes } from '@/router/MainRoutes';
import { pluginsApi } from '@/services/api';
import { readPlugins } from '@/features/plugins/readPlugins';
import { useAuthStore, useConfigStore } from '@/stores';
import { useAttentionFeed } from '@/stores/useAttentionFeed';
import {
  applyDocumentTitle,
  titleWithAttention,
  useAttentionStore,
} from '@/stores/useAttentionStore';
import { displayVersion } from '@/utils/appVersion';
import { isSidebarToggleShortcut } from '@/utils/sidebarShortcut';
import { AttentionCount } from './AttentionCount';
import { navGroups, pageName, routeOrder, transitionVariant } from './navigation';
import { PageFrameContext, type PageFrame } from './pageFrame';
import { ShowEmailsSwitch } from './ShowEmailsSwitch';
import styles from './MainLayout.module.scss';

const NO_PLUGIN_PAGES: PluginResourceEntry[] = [];
const REFRESH_TOAST = 'refresh-all';

/** The pages that plugins bring, read again when a plugin changes. */
function usePluginPages() {
  const connected = useAuthStore((state) => state.connectionStatus === 'connected');
  const supportsPlugin = useAuthStore((state) => state.supportsPlugin);
  const apiBase = useAuthStore((state) => state.apiBase);
  const [pages, setPages] = useState(NO_PLUGIN_PAGES);

  const read = useCallback(
    async (list: typeof pluginsApi.list) => {
      if (!connected || !supportsPlugin) {
        setPages(NO_PLUGIN_PAGES);
        return;
      }
      try {
        const { plugins } = await list();
        setPages(collectPluginResourceEntries(plugins));
      } catch {
        setPages(NO_PLUGIN_PAGES);
      }
    },
    [connected, supportsPlugin]
  );
  const load = useCallback(() => read(pluginsApi.list), [read]);

  useEffect(() => {
    const timer = window.setTimeout(() => void read(readPlugins), 0);
    window.addEventListener(PLUGIN_RESOURCES_REFRESH_EVENT, load);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(PLUGIN_RESOURCES_REFRESH_EVENT, load);
    };
  }, [apiBase, load, read]);

  return { pages, load, supportsPlugin, apiBase };
}

/**
 * Pergola folds the sidebar on Ctrl+B or ⌘B wherever the key is pressed. Behind a dialog and in a
 * text field the key is not for the sidebar, so it is stopped before Pergola hears it.
 */
function useSidebarKeyGuard() {
  useEffect(() => {
    const guard = (event: KeyboardEvent) => {
      const isKey = isSidebarToggleShortcut({ ...pick(event), target: null });
      if (isKey && (isLayerOpen() || !isSidebarToggleShortcut(event))) event.stopPropagation();
    };
    window.addEventListener('keydown', guard, true);
    return () => window.removeEventListener('keydown', guard, true);
  }, []);
}
const pick = ({ key, metaKey, ctrlKey }: KeyboardEvent) => ({ key, metaKey, ctrlKey });

export function MainLayout() {
  const { t } = useTranslation();
  const location = useLocation();
  const connected = useAuthStore((state) => state.connectionStatus === 'connected');
  const fetchConfig = useConfigStore((state) => state.fetchConfig);
  const invalidateConfig = useConfigStore((state) => state.invalidate);

  useAttentionFeed(connected, location.pathname);
  const badges = useAttentionStore((state) => state.badges);
  const attentionCount = useAttentionStore((state) => state.count);
  const plugins = usePluginPages();
  const { pages: pluginPages, load: loadPluginPages, supportsPlugin, apiBase } = plugins;
  useSidebarKeyGuard();
  const needsYouRuns = useFixRuns();

  const nav = useMemo(
    () => navGroups({ t, badges, supportsPlugin, pluginPages, apiBase }),
    [t, badges, supportsPlugin, pluginPages, apiBase]
  );
  const getRouteOrder = useCallback((pathname: string) => routeOrder(nav, pathname), [nav]);

  const brandName = t('title.main');
  const titleOf = useCallback(
    (pathname: string) => {
      const page = pageName(nav, pathname);
      return page ? t('shell.page_title', { page }) : brandName;
    },
    [nav, t, brandName]
  );
  // Each page sets the title as it mounts. A page that comes back from under another one is mounted
  // already, so the shell sets it too.
  const documentTitle = titleOf(location.pathname);
  useEffect(() => {
    applyDocumentTitle(documentTitle, attentionCount);
  }, [documentTitle, attentionCount]);

  const [refreshing, setRefreshing] = useState(false);
  const refreshAll = useCallback(async () => {
    setRefreshing(true);
    try {
      invalidateConfig();
      const [page, shared] = await Promise.all([
        triggerHeaderRefresh(),
        Promise.allSettled([fetchConfig(true), loadPluginPages()]),
      ]);
      const report = summarizeRefreshAll(shared, page);
      if (report?.kind === 'failed') {
        const failed = t('notification.refresh_failed');
        toast({
          tone: 'danger',
          about: REFRESH_TOAST,
          title: report.message ? `${failed}: ${report.message}` : failed,
        });
      } else if (report?.kind === 'success') {
        toast({ tone: 'ok', about: REFRESH_TOAST, title: t('notification.data_refreshed') });
      }
    } finally {
      setRefreshing(false);
    }
  }, [fetchConfig, invalidateConfig, loadPluginPages, t]);

  const frameOf = (pathname: string): PageFrame => ({
    title: pageName(nav, pathname) ?? brandName,
    documentTitle: titleWithAttention(titleOf(pathname), attentionCount),
    refreshing,
    onRefresh: () => void refreshAll(),
  });

  return (
    <AppShell
      brand={{ name: brandName, mark: <TaprootMark className={styles.brandMark} /> }}
      nav={nav}
      currentPath={location.pathname}
      collapsedKey="taproot.sidebar-collapsed"
      sidebarFooter={({ collapsed }) => <ShowEmailsSwitch collapsed={collapsed} />}
      version={t('sidebar.version', { version: displayVersion(__APP_VERSION__) })}
    >
      <AttentionCount count={attentionCount}>
        <NeedsYouRunsContext value={needsYouRuns}>
          <PageTransition
            render={(layer: Location) => (
              <PageFrameContext value={frameOf(layer.pathname)}>
                <MainRoutes location={layer} />
              </PageFrameContext>
            )}
            getRouteOrder={getRouteOrder}
            getTransitionVariant={transitionVariant}
          />
        </NeedsYouRunsContext>
      </AttentionCount>
      <RouteFocus path={location.pathname} scroll={false} />
    </AppShell>
  );
}
