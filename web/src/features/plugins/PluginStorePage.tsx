import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Badge,
  Button,
  Callout,
  Card,
  Dialog,
  EmptyState,
  IconAlert,
  IconButton,
  IconDownload,
  IconExternalLink,
  IconRefresh,
  IconSettings,
  LineClamp,
  LinkButton,
  MetaRow,
  Page,
  SearchField,
  SegmentedControl,
  Select,
  Skeleton,
  StatusLabel,
  TextField,
} from 'pergola';
import { IconGithub, IconShield } from '@/components/ui/icons';
import { usePageFrame } from '@/components/layout/pageFrame';
import { useEmailMask } from '@/hooks/useEmailMask';
import { REFRESH_OK, refreshFailed, useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { pluginStoreApi } from '@/services/api';
import { guardConfigConnection } from '@/services/api/configValue';
import { useAuthStore, useConfigStore, useNotificationStore } from '@/stores';
import { getErrorMessage, isRecord } from '@/utils/helpers';
import type { PluginStoreEntry, PluginStoreResponse } from '@/types';
import {
  buildRepositoryURL,
  isDefaultPluginStoreSource,
  isOfficialPlugin,
  notifyPluginResourcesChanged,
  resolvePluginAssetURL,
} from './pluginResources';
import { PluginInstallGateModal } from './components/PluginInstallGateModal';
import { PluginLogo } from './components/PluginLogo';
import {
  buildGitHubReleasesPageURL,
  fetchPluginReleaseVersions,
  isValidManualReleaseTag,
  supportsPluginVersionSelection,
  type PluginReleaseVersion,
} from './pluginReleaseVersions';
import { isSameStoreOffer, isStoreOffer, isStoreUpdate } from './pluginIdentity';
import { isPollAbort, waitForPluginStoreState } from './pluginPolling';
import { createReadOrder } from './readOrder';
import styles from './PluginStorePage.module.scss';

/** The page draws Pergola's `Page` itself; see `MainRoutes`. */
export const drawsFrame = true;

type StoreStatusFilter = 'all' | 'installed' | 'notInstalled' | 'updates';
type InstallVersionMode = 'latest' | 'release' | 'manual';

interface StoreLoadError {
  kind: 'unsupported' | 'registry' | 'generic';
  message: string;
}

const getErrorStatus = (error: unknown): number | undefined =>
  isRecord(error) && typeof error.status === 'number' ? error.status : undefined;

const getErrorDetailMessage = (error: unknown): string => {
  if (!isRecord(error) || !isRecord(error.details)) return '';
  const message = error.details.message;
  return typeof message === 'string' ? message.trim() : '';
};

const getStoreEntryTitle = (entry: PluginStoreEntry) => entry.name || entry.id;
const getStoreEntryKey = (entry: PluginStoreEntry) => entry.storeId || entry.id;
const normalizePluginVersion = (version: string) => version.trim().replace(/^v/i, '');
const formatPluginVersion = (version: string) => {
  const trimmed = version.trim();
  if (!trimmed) return '';
  return /^v/i.test(trimmed) ? trimmed : `v${trimmed}`;
};
const pluginVersionMatches = (left: string, right: string) =>
  normalizePluginVersion(left) === normalizePluginVersion(right);
const formatInstallType = (installType: string) =>
  installType
    .trim()
    .split('-')
    .map((part) => (part ? `${part[0].toUpperCase()}${part.slice(1)}` : part))
    .join(' ');
const releaseVersionsCache = new Map<string, PluginReleaseVersion[]>();

const formatReleaseDate = (value: string, locale: string) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
};

interface PluginInstallOptionsModalProps {
  entry: PluginStoreEntry | null;
  isUpdate: boolean;
  /** The store changed since the last question, so this one is asked anew. */
  changed: boolean;
  version: string;
  installing: boolean;
  onVersionChange: (version: string) => void;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
}

function PluginInstallOptionsModal({
  entry,
  isUpdate,
  changed,
  version,
  installing,
  onVersionChange,
  onClose,
  onConfirm,
}: PluginInstallOptionsModalProps) {
  const { i18n, t } = useTranslation();
  const [versionMode, setVersionMode] = useState<InstallVersionMode>('latest');
  const [showPrerelease, setShowPrerelease] = useState(false);
  const [releaseVersions, setReleaseVersions] = useState<PluginReleaseVersion[]>([]);
  const [releaseLoading, setReleaseLoading] = useState(false);
  const [releaseError, setReleaseError] = useState('');
  const [loadedReleaseKey, setLoadedReleaseKey] = useState('');

  const entryKey = entry ? getStoreEntryKey(entry) : '';
  const entryRepository = entry?.repository ?? '';
  const supportsVersionSelection = entry
    ? supportsPluginVersionSelection(entry.installType)
    : false;
  const releasePageURL =
    entry && supportsVersionSelection ? buildGitHubReleasesPageURL(entry.repository) : '';
  const releaseCacheKey = entryKey
    ? `${entryKey}|${entryRepository.trim()}|${entry?.installType.trim().toLowerCase() ?? ''}`
    : '';

  if (releaseCacheKey !== loadedReleaseKey) {
    const cached = releaseCacheKey ? releaseVersionsCache.get(releaseCacheKey) : undefined;
    setLoadedReleaseKey(releaseCacheKey);
    setVersionMode('latest');
    setShowPrerelease(false);
    setReleaseVersions(cached ?? []);
    setReleaseError(
      entryKey && supportsVersionSelection && !releasePageURL
        ? t('plugin_store.install_version_non_github')
        : ''
    );
    setReleaseLoading(Boolean(entryKey && supportsVersionSelection && releasePageURL && !cached));
  }

  useEffect(() => {
    if (!entryKey || !supportsVersionSelection || !releasePageURL) return;

    if (releaseVersionsCache.has(releaseCacheKey)) return;

    let active = true;

    fetchPluginReleaseVersions(entryRepository)
      .then((releases) => {
        if (!active) return;
        releaseVersionsCache.set(releaseCacheKey, releases);
        setReleaseVersions(releases);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setReleaseError(getErrorMessage(err, t('plugin_store.install_versions_load_failed')));
      })
      .finally(() => {
        if (!active) return;
        setReleaseLoading(false);
      });

    return () => {
      active = false;
    };
  }, [entryKey, entryRepository, releaseCacheKey, releasePageURL, supportsVersionSelection, t]);

  const stableReleaseVersions = useMemo(
    () => releaseVersions.filter((release) => !release.prerelease),
    [releaseVersions]
  );
  const visibleReleaseVersions = useMemo(
    () =>
      showPrerelease ? releaseVersions : releaseVersions.filter((release) => !release.prerelease),
    [releaseVersions, showPrerelease]
  );
  const latestRelease = stableReleaseVersions[0] ?? releaseVersions[0] ?? null;
  const releaseOptions = useMemo(
    () =>
      visibleReleaseVersions.map((release) => {
        const releaseTitle =
          release.name && release.name !== release.tagName
            ? `${release.tagName} - ${release.name}`
            : release.tagName;
        const releaseDate = formatReleaseDate(release.publishedAt, i18n.language);
        const labelParts = [
          releaseTitle,
          releaseDate,
          release.prerelease ? t('plugin_store.install_version_prerelease_badge') : '',
          release.assetNames.length > 0
            ? t('plugin_store.install_version_assets_count', {
                count: release.assetNames.length,
              })
            : '',
        ].filter(Boolean);
        return {
          value: release.tagName,
          label: labelParts.join(' · '),
        };
      }),
    [i18n.language, t, visibleReleaseVersions]
  );

  useEffect(() => {
    if (!supportsVersionSelection || versionMode !== 'release') return;
    if (visibleReleaseVersions.length === 0) {
      if (version) onVersionChange('');
      return;
    }
    if (visibleReleaseVersions.some((release) => release.tagName === version)) return;
    onVersionChange(visibleReleaseVersions[0].tagName);
  }, [onVersionChange, supportsVersionSelection, version, versionMode, visibleReleaseVersions]);

  if (!entry) return null;

  const title = isUpdate
    ? t('plugin_store.update_confirm_title')
    : t('plugin_store.install_confirm_title');
  const requestedVersion =
    !supportsVersionSelection || versionMode === 'latest' ? '' : version.trim();
  const displayVersion = requestedVersion || entry.version;
  const target = displayVersion
    ? `${getStoreEntryTitle(entry)} ${formatPluginVersion(displayVersion)}`
    : getStoreEntryTitle(entry);
  const message = isUpdate
    ? t('plugin_store.update_confirm_message', { target })
    : t('plugin_store.install_confirm_message', { target });
  const latestVersionLabel = entry.version
    ? formatPluginVersion(entry.version)
    : latestRelease
      ? formatPluginVersion(latestRelease.tagName)
      : t('plugin_store.install_version_latest');
  const hasPrereleaseVersions = releaseVersions.some((release) => release.prerelease);
  const releaseModeDisabled = installing || (releaseLoading && releaseVersions.length === 0);
  const manualVersionInvalid =
    supportsVersionSelection &&
    versionMode === 'manual' &&
    Boolean(version.trim()) &&
    !isValidManualReleaseTag(version);
  const currentVersionSelected =
    Boolean(requestedVersion) &&
    Boolean(entry.installedVersion) &&
    pluginVersionMatches(entry.installedVersion, requestedVersion);
  const confirmDisabled =
    (supportsVersionSelection && versionMode === 'release' && !requestedVersion) ||
    (supportsVersionSelection && versionMode === 'manual' && !isValidManualReleaseTag(version)) ||
    currentVersionSelected;

  const handleVersionModeChange = (nextMode: InstallVersionMode) => {
    if (installing) return;
    if (!supportsVersionSelection && nextMode !== 'latest') return;
    setVersionMode(nextMode);
    if (nextMode === 'latest') {
      onVersionChange('');
      return;
    }
    if (nextMode === 'release') {
      onVersionChange(visibleReleaseVersions[0]?.tagName ?? '');
      return;
    }
    onVersionChange('');
  };

  const handleClose = () => {
    if (installing) return;
    onClose();
  };

  const modes: { mode: InstallVersionMode; label: string; hint: string; disabled: boolean }[] = [
    {
      mode: 'latest',
      label: t('plugin_store.install_version_latest_mode'),
      hint: t('plugin_store.install_version_latest_hint', { version: latestVersionLabel }),
      disabled: installing,
    },
  ];
  if (supportsVersionSelection) {
    modes.push(
      {
        mode: 'release',
        label: t('plugin_store.install_version_release_mode'),
        hint: releaseLoading
          ? t('plugin_store.install_versions_loading')
          : t('plugin_store.install_version_release_hint'),
        disabled: releaseModeDisabled,
      },
      {
        mode: 'manual',
        label: t('plugin_store.install_version_manual_mode'),
        hint: t('plugin_store.install_version_manual_hint'),
        disabled: installing,
      }
    );
  }

  return (
    <Dialog
      open={Boolean(entry)}
      onClose={handleClose}
      title={title}
      description={message}
      busy={installing}
      footer={
        <>
          <Button onClick={handleClose} disabled={installing}>
            {t('common.cancel')}
          </Button>
          <Button
            variant={isOfficialPlugin(entry) ? 'primary' : 'danger'}
            onClick={() => void onConfirm()}
            disabled={confirmDisabled}
            busy={installing}
          >
            {isUpdate ? t('plugin_store.update') : t('plugin_store.install')}
          </Button>
        </>
      }
    >
      <div className={styles.versions}>
        {changed ? (
          <Callout tone="warning">
            {t(
              'plugin_store.changed_ask_again',
              'This plugin changed in the store after you were asked, so nothing was sent. Check it again.'
            )}
          </Callout>
        ) : null}
        <span className={styles.versionsLabel} id="plugin-store-install-version-mode">
          {t('plugin_store.install_version_label')}
        </span>
        <div
          className={styles.modes}
          role="radiogroup"
          aria-labelledby="plugin-store-install-version-mode"
        >
          {modes.map(({ mode, label, hint, disabled }) => (
            <label key={mode} className={styles.mode} data-disabled={disabled || undefined}>
              <input
                type="radio"
                name="plugin-store-install-version-mode"
                checked={versionMode === mode}
                onChange={() => handleVersionModeChange(mode)}
                disabled={disabled}
              />
              <span className={styles.modeText}>
                {label}
                <small>{hint}</small>
              </span>
            </label>
          ))}
        </div>

        {supportsVersionSelection && versionMode === 'release' ? (
          <>
            {releaseError ? (
              <p className={styles.warning}>
                {t('plugin_store.install_versions_load_failed')}: {releaseError}
              </p>
            ) : null}
            {!releaseLoading && !releaseError && releaseVersions.length === 0 ? (
              <p className={styles.hint}>{t('plugin_store.install_versions_empty')}</p>
            ) : null}
            {!releaseLoading &&
            !releaseError &&
            releaseVersions.length > 0 &&
            visibleReleaseVersions.length === 0 ? (
              <p className={styles.hint}>{t('plugin_store.install_versions_only_prerelease')}</p>
            ) : null}
            <Select
              width="full"
              value={version || null}
              options={releaseOptions}
              onChange={onVersionChange}
              placeholder={t('plugin_store.install_version_release_placeholder')}
              disabled={installing || releaseLoading || releaseOptions.length === 0}
              label={t('plugin_store.install_version_release_select')}
            />
            {hasPrereleaseVersions ? (
              <label className={styles.checkbox}>
                <input
                  type="checkbox"
                  checked={showPrerelease}
                  onChange={(event) => setShowPrerelease(event.target.checked)}
                  disabled={installing}
                />
                {t('plugin_store.install_version_show_prerelease')}
              </label>
            ) : null}
          </>
        ) : null}

        {supportsVersionSelection && versionMode === 'manual' ? (
          <>
            <TextField
              mono
              aria-label={t('plugin_store.install_version_manual_mode')}
              value={version}
              onValueChange={onVersionChange}
              placeholder={t('plugin_store.install_version_manual_placeholder')}
              disabled={installing}
              autoComplete="off"
              invalid={manualVersionInvalid}
            />
            {manualVersionInvalid ? (
              <p className={styles.warning}>{t('plugin_store.install_version_manual_error')}</p>
            ) : null}
          </>
        ) : null}

        {currentVersionSelected ? (
          <p className={styles.warning}>
            {t('plugin_store.install_version_current_selected', {
              version: formatPluginVersion(entry.installedVersion),
            })}
          </p>
        ) : null}

        {supportsVersionSelection && releasePageURL ? (
          <LinkButton variant="link" size="sm" href={releasePageURL} external>
            {t('plugin_store.install_version_releases_link')}
          </LinkButton>
        ) : null}
      </div>
    </Dialog>
  );
}

export function PluginStorePage() {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const frame = usePageFrame();
  const connectionStatus = useAuthStore((state) => state.connectionStatus);
  const apiBase = useAuthStore((state) => state.apiBase);
  const clearConfigCache = useConfigStore((state) => state.clearCache);
  const showNotification = useNotificationStore((state) => state.showNotification);

  const [data, setData] = useState<PluginStoreResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<StoreLoadError | null>(null);
  const [filter, setFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<StoreStatusFilter>('all');
  const [installingKey, setInstallingKey] = useState('');
  const [restartRequiredKeys, setRestartRequiredKeys] = useState<string[]>([]);
  const [reads] = useState(createReadOrder);
  const pollAbort = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    pollAbort.current = controller;
    return () => controller.abort();
  }, []);

  // Multi-step install gauntlet, shown only for non-official (third-party) plugins.
  const [gateOpen, setGateOpen] = useState(false);
  const [gateEntry, setGateEntry] = useState<PluginStoreEntry | null>(null);
  const [gateIsUpdate, setGateIsUpdate] = useState(false);
  const [gateRequestedVersion, setGateRequestedVersion] = useState('');

  const [installOptionsEntry, setInstallOptionsEntry] = useState<PluginStoreEntry | null>(null);
  const [installOptionsIsUpdate, setInstallOptionsIsUpdate] = useState(false);
  const [installVersion, setInstallVersion] = useState('');
  /** How often this question had to be asked anew because the store had changed. */
  const [askedAgain, setAskedAgain] = useState(0);

  const connected = connectionStatus === 'connected';

  const loadStore = useCallback(async () => {
    if (!connected) {
      setLoading(false);
      const message = t('notification.connection_required');
      setError({ kind: 'generic', message });
      return refreshFailed(message);
    }

    const read = reads.send();
    setLoading(true);
    setError(null);
    try {
      const store = await pluginStoreApi.list();
      if (reads.show(read)) {
        setData(store);
        setError(null);
      }
      return REFRESH_OK;
    } catch (err: unknown) {
      const status = getErrorStatus(err);
      let next: StoreLoadError;
      if (status === 404) {
        next = { kind: 'unsupported', message: t('plugin_store.unsupported_backend') };
      } else if (status === 502) {
        const detail = getErrorDetailMessage(err);
        next = {
          kind: 'registry',
          message: detail
            ? `${t('plugin_store.registry_failed')}: ${detail}`
            : t('plugin_store.registry_failed'),
        };
      } else {
        next = {
          kind: 'generic',
          message: getErrorMessage(err, t('plugin_store.load_failed')),
        };
      }
      if (reads.isNewest(read)) setError(next);
      return refreshFailed(next.message);
    } finally {
      if (reads.isNewest(read)) setLoading(false);
    }
  }, [connected, reads, t]);

  useHeaderRefresh(loadStore, connected);

  useEffect(() => {
    void loadStore();
  }, [loadStore]);

  const stats = useMemo(() => {
    const plugins = data?.plugins ?? [];
    const installed = plugins.filter((plugin) => plugin.installed).length;
    return {
      total: plugins.length,
      installed,
      notInstalled: plugins.length - installed,
      updates: plugins.filter((plugin) => plugin.installed && plugin.updateAvailable).length,
    };
  }, [data?.plugins]);

  const visiblePlugins = useMemo(() => {
    const plugins = data?.plugins ?? [];
    const byStatus = plugins.filter((plugin) => {
      if (statusFilter === 'installed') return plugin.installed;
      if (statusFilter === 'notInstalled') return !plugin.installed;
      if (statusFilter === 'updates') return plugin.installed && plugin.updateAvailable;
      return true;
    });

    const query = filter.trim().toLowerCase();
    if (!query) return byStatus;

    return byStatus.filter((plugin) => {
      const haystack = [
        plugin.id,
        plugin.name,
        plugin.description,
        plugin.author,
        plugin.repository,
        plugin.sourceName,
        plugin.sourceUrl,
        plugin.license,
        ...plugin.tags,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [data?.plugins, filter, statusFilter]);

  const statusFilters: Array<{ key: StoreStatusFilter; label: string; count: number }> = [
    { key: 'all', label: t('plugin_store.filter_all'), count: stats.total },
    { key: 'installed', label: t('plugin_store.filter_installed'), count: stats.installed },
    {
      key: 'notInstalled',
      label: t('plugin_store.filter_not_installed'),
      count: stats.notInstalled,
    },
    { key: 'updates', label: t('plugin_store.filter_updates'), count: stats.updates },
  ];

  const restartNames = restartRequiredKeys.map((key) => {
    const entry = data?.plugins.find((plugin) => getStoreEntryKey(plugin) === key);
    return entry ? getStoreEntryTitle(entry) : key;
  });

  const hasActiveFilters = Boolean(filter.trim()) || statusFilter !== 'all';

  /** Shows a list that was read outside `loadStore`. */
  const showStore = useCallback(
    (store: PluginStoreResponse) => {
      reads.show(reads.send());
      setData(store);
      setError(null);
      setLoading(false);
    },
    [reads]
  );

  const askInstall = useCallback((entry: PluginStoreEntry, again = false) => {
    setGateOpen(false);
    setGateRequestedVersion('');
    setInstallOptionsEntry(entry);
    setInstallOptionsIsUpdate(isStoreUpdate(entry));
    setInstallVersion('');
    setAskedAgain((count) => (again ? count + 1 : 0));
  }, []);

  const closeQuestions = useCallback(() => {
    setGateOpen(false);
    setGateRequestedVersion('');
    setInstallOptionsEntry(null);
    setInstallVersion('');
  }, []);

  /**
   * Installs what was agreed to. When the store no longer says the same, it sends nothing, asks
   * again from the first question and returns false.
   */
  const runInstall = useCallback(
    async (entry: PluginStoreEntry, isUpdate: boolean, requestedVersion = '') => {
      const entryKey = getStoreEntryKey(entry);
      const failedKey = isUpdate ? 'plugin_store.update_failed' : 'plugin_store.install_failed';
      const version = requestedVersion.trim();
      setInstallingKey(entryKey);
      try {
        // The server installs whatever its registry says at that moment, so read it right before.
        const assertConnection = guardConfigConnection();
        const store = await pluginStoreApi.list();
        assertConnection();
        const current = store.plugins.find((item) => getStoreEntryKey(item) === entryKey);
        if (!current || !isSameStoreOffer(entry, current)) {
          showStore(store);
          if (current && isStoreOffer(current) && !pollAbort.current?.signal.aborted) {
            askInstall(current, true);
            return false;
          }
          showNotification(
            t(
              'plugin_store.offer_gone',
              'The store no longer offers {{name}} the way it did when you were asked, so nothing was sent.',
              { name: getStoreEntryTitle(entry) }
            ),
            'warning'
          );
          return true;
        }

        const result = await pluginStoreApi.install(entry.id, {
          sourceId: entry.sourceId || undefined,
          version: version || undefined,
        });
        clearConfigCache();
        const sourceId = result.sourceId || entry.sourceId;
        const installedState = await waitForPluginStoreState(
          entry.id,
          sourceId,
          (plugin) =>
            plugin.installed &&
            plugin.configured &&
            (!version || pluginVersionMatches(plugin.installedVersion, version)),
          undefined,
          undefined,
          pollAbort.current?.signal
        );
        showStore(installedState.response);
        if (
          installedState.timedOut ||
          !installedState.plugin?.installed ||
          !installedState.plugin.configured
        ) {
          showNotification(t('plugin_store.status_pending'), 'warning');
          return true;
        }

        if (result.restartRequired) {
          setRestartRequiredKeys((current) =>
            current.includes(entryKey) ? current : [...current, entryKey]
          );
          showNotification(
            isUpdate ? t('plugin_store.update_success') : t('plugin_store.install_success'),
            'success'
          );
          showNotification(t('plugin_store.restart_required_notice'), 'warning');
          return true;
        }

        if (!installedState.response.pluginsEnabled) {
          showNotification(
            isUpdate ? t('plugin_store.update_success') : t('plugin_store.install_success'),
            'success'
          );
          showNotification(t('plugin_store.global_disabled_hint'), 'warning');
          return true;
        }

        if (installedState.plugin.enabled) {
          const registeredState = await waitForPluginStoreState(
            entry.id,
            sourceId,
            (plugin) => plugin.registered && plugin.effectiveEnabled,
            undefined,
            undefined,
            pollAbort.current?.signal
          );
          showStore(registeredState.response);
          if (
            registeredState.timedOut ||
            !registeredState.plugin?.registered ||
            !registeredState.plugin.effectiveEnabled
          ) {
            showNotification(t('plugin_store.registration_pending'), 'warning');
            return true;
          }
          notifyPluginResourcesChanged();
        }

        showNotification(
          isUpdate ? t('plugin_store.update_success') : t('plugin_store.install_success'),
          'success'
        );
        return true;
      } catch (err: unknown) {
        if (isPollAbort(err)) return true;
        showNotification(`${t(failedKey)}: ${getErrorMessage(err, t(failedKey))}`, 'error');
        throw err;
      } finally {
        setInstallingKey('');
      }
    },
    [askInstall, clearConfigCache, showNotification, showStore, t]
  );

  const handleInstallOptionsClose = useCallback(() => {
    if (!installingKey) closeQuestions();
  }, [closeQuestions, installingKey]);

  const handleInstallOptionsConfirm = useCallback(async () => {
    if (!installOptionsEntry) return;
    const requestedVersion = installVersion.trim();

    // Third-party plugins must clear the multi-step confirmation gauntlet first.
    if (!isOfficialPlugin(installOptionsEntry)) {
      setGateEntry(installOptionsEntry);
      setGateIsUpdate(installOptionsIsUpdate);
      setGateRequestedVersion(requestedVersion);
      setGateOpen(true);
      setInstallOptionsEntry(null);
      setInstallVersion('');
      return;
    }

    try {
      const settled = await runInstall(
        installOptionsEntry,
        installOptionsIsUpdate,
        requestedVersion
      );
      if (settled) closeQuestions();
    } catch {
      // runInstall already surfaced a notification; keep the modal available for correction.
    }
  }, [closeQuestions, installOptionsEntry, installOptionsIsUpdate, installVersion, runInstall]);

  const handleGateConfirm = useCallback(async () => {
    if (!gateEntry) return;
    if (await runInstall(gateEntry, gateIsUpdate, gateRequestedVersion)) closeQuestions();
  }, [closeQuestions, gateEntry, gateIsUpdate, gateRequestedVersion, runInstall]);

  const renderCard = (entry: PluginStoreEntry) => {
    const entryKey = getStoreEntryKey(entry);
    const logo = resolvePluginAssetURL(entry.logo, apiBase);
    const repositoryURL = buildRepositoryURL(entry.repository);
    const homepageURL = /^https?:\/\//i.test(entry.homepage) ? entry.homepage : '';
    const isUpdate = isStoreUpdate(entry);
    const isOfficial = isOfficialPlugin(entry);
    const versionText =
      isUpdate && entry.installedVersion && entry.version
        ? t('plugin_store.version_arrow', { from: entry.installedVersion, to: entry.version })
        : entry.installed && entry.installedVersion
          ? `v${entry.installedVersion}`
          : entry.version
            ? `v${entry.version}`
            : '';
    const sourceName = isDefaultPluginStoreSource(entry)
      ? t('plugin_store.cli_proxy_api_source')
      : entry.sourceName;
    const sourceText = sourceName ? t('plugin_store.source_name', { source: sourceName }) : '';
    const metaItems = [versionText, sourceText, entry.author, entry.license].filter(Boolean);
    const isInstalling = installingKey === entryKey;
    const hasPendingInstall = Boolean(installingKey);
    const missingAuth = entry.authRequired && !entry.authConfigured;
    const installTypeText = entry.installType ? formatInstallType(entry.installType) : '';
    const platformText =
      entry.platforms.length > 0
        ? t('plugin_store.platforms', {
            platforms: entry.platforms
              .map((platform) => `${platform.goos}/${platform.goarch}`)
              .join(', '),
          })
        : '';
    const authText = entry.authRequired
      ? entry.authConfigured
        ? t('plugin_store.auth_configured')
        : t('plugin_store.auth_required')
      : '';
    const actionDisabled = !connected || missingAuth || (hasPendingInstall && !isInstalling);
    const blockedReason = missingAuth ? t('plugin_store.auth_required_hint') : undefined;

    return (
      <Card
        key={entryKey}
        as="article"
        headingLevel={2}
        icon={<PluginLogo key={logo} src={logo} />}
        title={getStoreEntryTitle(entry)}
        subtitle={entry.id}
        monoSubtitle
        end={
          <>
            {!isOfficial ? (
              <StatusLabel tone="danger" look="pill" icon={<IconAlert size={11} />}>
                {t('plugin_store.badge_untrusted')}
              </StatusLabel>
            ) : null}
            {isUpdate ? (
              <StatusLabel tone="warning" look="pill">
                {t('plugin_store.badge_update')}
              </StatusLabel>
            ) : entry.installed ? (
              <StatusLabel tone="ok" look="pill">
                {t('plugin_store.badge_installed')}
              </StatusLabel>
            ) : null}
            {entry.installed && entry.effectiveEnabled ? (
              <Badge>{t('plugin_store.badge_effective')}</Badge>
            ) : null}
            {entry.authRequired ? (
              entry.authConfigured ? (
                <Badge>{authText}</Badge>
              ) : (
                <StatusLabel tone="warning" look="pill">
                  {authText}
                </StatusLabel>
              )
            ) : null}
          </>
        }
        footer={
          <div className={styles.footer}>
            {!entry.installed ? (
              <Button
                size="sm"
                variant="primary"
                icon={<IconDownload size={14} />}
                onClick={() => askInstall(entry)}
                disabled={actionDisabled}
                disabledReason={blockedReason}
                busy={isInstalling}
              >
                {t('plugin_store.install')}
              </Button>
            ) : (
              <>
                {entry.updateAvailable ? (
                  <Button
                    size="sm"
                    variant="primary"
                    icon={<IconRefresh size={14} />}
                    onClick={() => askInstall(entry)}
                    disabled={actionDisabled}
                    disabledReason={blockedReason}
                    busy={isInstalling}
                  >
                    {t('plugin_store.update')}
                  </Button>
                ) : null}
                <LinkButton size="sm" icon={<IconSettings size={14} />} href="/plugins">
                  {t('plugin_store.manage')}
                </LinkButton>
              </>
            )}
            <span className={styles.links}>
              {repositoryURL ? (
                <IconButton
                  size="sm"
                  href={repositoryURL}
                  external
                  icon={<IconGithub size={14} />}
                  label={t('plugin_store.open_repository')}
                />
              ) : null}
              {homepageURL ? (
                <IconButton
                  size="sm"
                  href={homepageURL}
                  external
                  icon={<IconExternalLink size={14} />}
                  label={t('plugin_store.open_homepage')}
                />
              ) : null}
            </span>
          </div>
        }
      >
        <div className={styles.about}>
          {entry.description ? <LineClamp lines={2}>{entry.description}</LineClamp> : null}
          <MetaRow className={styles.facts}>
            {installTypeText ? t('plugin_store.install_type', { type: installTypeText }) : null}
            {platformText || null}
            {metaItems.map((item, index) => (
              <span key={`${entryKey}-meta-${index}`}>{item}</span>
            ))}
          </MetaRow>
          {entry.tags.length > 0 ? (
            <div className={styles.tags}>
              {entry.tags.map((tag) => (
                <Badge key={`${entryKey}-tag-${tag}`} outline>
                  {tag}
                </Badge>
              ))}
            </div>
          ) : null}
        </div>
      </Card>
    );
  };

  return (
    <Page
      {...frame}
      heading={t('plugin_store.title')}
      meta={t('plugin_store.description')}
      notice={
        <div className={styles.notices}>
          <Callout
            tone="warning"
            icon={<IconShield size={16} />}
            title={t('plugin_store.security_banner_title')}
          >
            {t('plugin_store.security_banner_text')}
          </Callout>
          {error ? (
            <Callout
              tone="danger"
              action={
                error.kind !== 'unsupported' ? (
                  <Button size="sm" onClick={() => void loadStore()} disabled={loading}>
                    {t('plugin_store.retry')}
                  </Button>
                ) : undefined
              }
            >
              {mask(error.message)}
            </Callout>
          ) : null}
          {data?.sourceErrors.length ? (
            <Callout tone="warning" title={t('plugin_store.source_errors_title')}>
              <ul className={styles.sourceErrors}>
                {data.sourceErrors.map((sourceError, index) => (
                  <li key={`${sourceError.sourceId}-${sourceError.sourceUrl}-${index}`}>
                    <strong>
                      {sourceError.sourceName || sourceError.sourceUrl || sourceError.sourceId}
                    </strong>
                    {sourceError.message ? ` ${mask(sourceError.message)}` : null}
                  </li>
                ))}
              </ul>
            </Callout>
          ) : null}
          {data && !data.pluginsEnabled ? (
            <Callout tone="warning">{t('plugin_store.global_disabled_hint')}</Callout>
          ) : null}
          {restartNames.length > 0 ? (
            <Callout tone="warning">
              {t('plugin_store.restart_required_banner', { plugins: restartNames.join(', ') })}
            </Callout>
          ) : null}
        </div>
      }
    >
      {data ? (
        <MetaRow>
          <StatusLabel tone={data.pluginsEnabled ? 'ok' : 'neutral'} look="dot">
            {t('plugin_store.global_status')}{' '}
            {data.pluginsEnabled
              ? t('plugin_store.global_enabled')
              : t('plugin_store.global_disabled')}
          </StatusLabel>
          <span>
            {t('plugin_store.plugins_dir')}{' '}
            <span className={styles.code}>{data.pluginsDir || 'plugins'}</span>
          </span>
          <span>
            {t('plugin_store.stat_available')} {stats.total}
          </span>
        </MetaRow>
      ) : null}

      <div className={styles.toolbar}>
        <div className={styles.search}>
          <SearchField
            value={filter}
            onChange={setFilter}
            label={t('plugin_store.search_label')}
            placeholder={t('plugin_store.search_placeholder')}
          />
        </div>
        <Button
          icon={<IconRefresh size={14} />}
          onClick={() => void loadStore()}
          disabled={!connected || loading}
          busy={loading}
        >
          {t('plugin_store.refresh')}
        </Button>
      </div>

      <SegmentedControl
        label={t('plugin_store.filter_label')}
        overflow="scroll"
        value={statusFilter}
        onChange={setStatusFilter}
        options={statusFilters.map((item) => ({
          value: item.key,
          label: item.label,
          count: item.count,
        }))}
      />

      {loading ? (
        <div className={styles.grid} aria-busy="true">
          {Array.from({ length: 6 }, (_, index) => (
            <Skeleton key={index} height={190} />
          ))}
        </div>
      ) : visiblePlugins.length === 0 ? (
        !error ? (
          stats.total === 0 ? (
            <EmptyState
              title={t('plugin_store.no_plugins')}
              action={
                <Button
                  size="sm"
                  icon={<IconRefresh size={14} />}
                  onClick={() => void loadStore()}
                  disabled={!connected}
                >
                  {t('plugin_store.refresh')}
                </Button>
              }
            >
              {t('plugin_store.no_plugins_desc')}
            </EmptyState>
          ) : (
            <EmptyState
              kind="no-match"
              title={t('plugin_store.no_matches')}
              action={
                hasActiveFilters ? (
                  <Button
                    size="sm"
                    onClick={() => {
                      setFilter('');
                      setStatusFilter('all');
                    }}
                  >
                    {t('plugin_store.clear_filters')}
                  </Button>
                ) : undefined
              }
            >
              {t('plugin_store.no_matches_desc')}
            </EmptyState>
          )
        ) : null
      ) : (
        <div className={styles.grid}>{visiblePlugins.map((entry) => renderCard(entry))}</div>
      )}

      <PluginInstallGateModal
        open={gateOpen}
        entry={gateEntry}
        isUpdate={gateIsUpdate}
        installing={gateEntry ? installingKey === getStoreEntryKey(gateEntry) : false}
        onClose={closeQuestions}
        onConfirm={handleGateConfirm}
      />
      <PluginInstallOptionsModal
        key={askedAgain}
        changed={askedAgain > 0}
        entry={installOptionsEntry}
        isUpdate={installOptionsIsUpdate}
        version={installVersion}
        installing={
          installOptionsEntry ? installingKey === getStoreEntryKey(installOptionsEntry) : false
        }
        onVersionChange={setInstallVersion}
        onClose={handleInstallOptionsClose}
        onConfirm={handleInstallOptionsConfirm}
      />
    </Page>
  );
}
