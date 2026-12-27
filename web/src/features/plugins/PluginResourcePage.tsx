import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { EmptyState, Page, Spinner } from 'pergola';
import { usePageFrame } from '@/components/layout/pageFrame';
import { useEmailMask } from '@/hooks/useEmailMask';
import { REFRESH_OK, refreshFailed, useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { pluginsApi } from '@/services/api';
import { useAuthStore } from '@/stores';
import { getErrorMessage, isRecord } from '@/utils/helpers';
import type { PluginListResponse } from '@/types';
import {
  collectPluginResourceEntries,
  PLUGIN_RESOURCES_REFRESH_EVENT,
  resolvePluginAssetURL,
} from './pluginResources';
import styles from './PluginResourcePage.module.scss';

const hasStatus = (error: unknown, status: number) => isRecord(error) && error.status === status;

const safeDecodeURIComponent = (value = '') => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

const parseMenuIndex = (value = '') => {
  const index = Number.parseInt(value, 10);
  return Number.isInteger(index) && index >= 0 ? index : -1;
};

/** The page draws Pergola's `Page` itself; see `MainRoutes`. */
export const drawsFrame = true;

export function PluginResourcePage() {
  const { t } = useTranslation();
  const frame = usePageFrame();
  const { mask } = useEmailMask();
  const params = useParams<{ pluginId: string; menuIndex: string }>();
  const connectionStatus = useAuthStore((state) => state.connectionStatus);
  const apiBase = useAuthStore((state) => state.apiBase);

  const [data, setData] = useState<PluginListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const connected = connectionStatus === 'connected';
  const pluginID = useMemo(() => safeDecodeURIComponent(params.pluginId), [params.pluginId]);
  const menuIndex = useMemo(() => parseMenuIndex(params.menuIndex), [params.menuIndex]);

  const loadResource = useCallback(async () => {
    if (!connected) {
      setLoading(false);
      const message = t('notification.connection_required');
      setError(message);
      return refreshFailed(message);
    }

    setLoading(true);
    setError('');
    try {
      const plugins = await pluginsApi.list();
      setData(plugins);
      return REFRESH_OK;
    } catch (err: unknown) {
      const message = hasStatus(err, 404)
        ? t('plugin_management.unsupported_backend')
        : getErrorMessage(err, t('plugin_resource.load_failed'));
      setError(message);
      return refreshFailed(message);
    } finally {
      setLoading(false);
    }
  }, [connected, t]);

  useHeaderRefresh(loadResource, connected);

  useEffect(() => {
    void loadResource();
  }, [loadResource]);

  useEffect(() => {
    window.addEventListener(PLUGIN_RESOURCES_REFRESH_EVENT, loadResource);

    return () => {
      window.removeEventListener(PLUGIN_RESOURCES_REFRESH_EVENT, loadResource);
    };
  }, [loadResource]);

  const resource = useMemo(() => {
    const entries = collectPluginResourceEntries(data?.plugins ?? []);
    return entries.find((entry) => entry.pluginID === pluginID && entry.menuIndex === menuIndex);
  }, [data?.plugins, menuIndex, pluginID]);

  const iframeSrc = resource ? resolvePluginAssetURL(resource.menu.path, apiBase) : '';

  return (
    // The plugin draws its own heading, and its page reaches every edge under the strip.
    <Page {...frame} headline={false} width="bleed">
      <div className={styles.page}>
        {loading ? (
          <div className={styles.state} role="status">
            <Spinner label={t('common.loading')} />
          </div>
        ) : error ? (
          <div className={styles.state}>
            <EmptyState look="page" kind="not-loaded" title={t('plugin_resource.unavailable')}>
              {mask(error)}
            </EmptyState>
          </div>
        ) : !resource ? (
          <div className={styles.state}>
            <EmptyState look="page" title={t('plugin_resource.not_found')}>
              {t('plugin_resource.not_found_desc')}
            </EmptyState>
          </div>
        ) : !iframeSrc ? (
          <div className={styles.state}>
            <EmptyState look="page" title={t('plugin_resource.empty_src')}>
              {t('plugin_resource.empty_src_desc')}
            </EmptyState>
          </div>
        ) : (
          <iframe
            className={styles.frame}
            src={iframeSrc}
            title={mask(resource.label)}
            referrerPolicy="no-referrer"
            allow="clipboard-read; clipboard-write"
          />
        )}
      </div>
    </Page>
  );
}
