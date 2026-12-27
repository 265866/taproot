import { useDeferredValue, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type {
  Dispatch,
  KeyboardEvent as ReactKeyboardEvent,
  ReactNode,
  SetStateAction,
} from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Button,
  Callout,
  Dialog,
  EmptyState,
  IconButton,
  IconClock,
  IconCopy,
  IconDownload,
  IconEye,
  IconFilter,
  IconRefresh,
  IconTrash,
  LinkButton,
  List,
  ListRow,
  SearchField,
  Section,
  SegmentedControl,
  Select,
  Switch,
  isLayerOpen,
} from 'pergola';
import { lockScroll, unlockScroll } from '@/components/ui/scrollLock';
import { IconMaximize2, IconMinimize2 } from '@/components/ui/icons';
import { REFRESH_STARTED, outcomeFromError, useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { useLocalStorage } from '@/hooks/useLocalStorage';
import { useAuthStore, useConfigStore, useNotificationStore } from '@/stores';
import { useEmailMask } from '@/hooks/useEmailMask';
import { MaskedValueChip } from '@/components/common/MaskedValueChip';
import { useMaskableField } from '../hooks/useMaskableField';
import { logsApi, responseDataToText, type ErrorLogFile } from '@/services/api/logs';
import { taprootApi } from '@/services/api/taproot';
import { ROUTES } from '@/router/routes';
import { INITIAL_VISIBLE_LINES, formatUtcOffset } from './model/logBuffer';
import { useLogStream } from './hooks/useLogStream';
import { copyToClipboard } from '@/utils/clipboard';
import { getErrorMessage } from '@/utils/helpers';
import { downloadBlob } from '@/utils/download';
import { createLogParserCache, searchLogEntries, filterLogEntries } from './model/logSelectors';
import { formatUnixTimestamp } from '@/utils/format';
import { MANAGEMENT_API_PREFIX } from '@/utils/constants';
import { decodeUrlValue, encodeUrlValue } from '@/utils/urlValue';
import { HTTP_METHODS, STATUS_GROUPS, type LogState } from './model/logTypes';
import { createLogRequestGuard } from './model/logRequests';
import { errorLogViewerReducer } from './model/errorLogViewer';
import { createFullscreenScrollLock, shouldExitLogFullscreen } from './model/logFullscreen';
import { useLogFilters } from './hooks/useLogFilters';
import { isNearBottom, useLogScroller } from './hooks/useLogScroller';
import styles from './AppLogsPanel.module.scss';
import tableLink from '@/features/taproot-usage/tableLink.module.scss';

const INITIAL_DISPLAY_LINES = INITIAL_VISIBLE_LINES;

type TabType = 'logs' | 'errors';

const LOG_TAB_PARAM = 'logTab';
/** Encoded with `encodeUrlValue`, because a search can hold an email. */
const LOG_SEARCH_PARAM = 'logQ';

/**
 * The application log tail and upstream's error log files, carried over from the previous logs
 * viewer. Request ids in log lines open taproot's own request log detail.
 */
export function AppLogsPanel() {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const navigate = useNavigate();
  const { showNotification } = useNotificationStore();
  const connectionStatus = useAuthStore((state) => state.connectionStatus);
  const apiBase = useAuthStore((state) => state.apiBase);
  const config = useConfigStore((state) => state.config);
  const requestLogEnabled = config?.requestLog ?? false;

  // The sub-tab and the search live in the URL, so opening a request from a line and going back
  // returns to the same view.
  const [params, setParams] = useSearchParams();
  const activeTab: TabType = params.get(LOG_TAB_PARAM) === 'errors' ? 'errors' : 'logs';
  const setActiveTab = (tab: TabType) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (tab === 'errors') next.set(LOG_TAB_PARAM, 'errors');
        else next.delete(LOG_TAB_PARAM);
        return next;
      },
      { replace: true }
    );
  const [searchQuery, setSearchQuery] = useState(() =>
    decodeUrlValue(params.get(LOG_SEARCH_PARAM) ?? '')
  );
  const searchField = useMaskableField(searchQuery);
  const { masked: searchMasked, autoFocus: focusSearch } = searchField;
  useEffect(() => {
    if (!searchMasked && focusSearch) searchRef.current?.focus();
  }, [searchMasked, focusSearch]);
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const urlSearch = params.get(LOG_SEARCH_PARAM) ?? '';
  useEffect(() => {
    const encoded = encodeUrlValue(deferredSearchQuery);
    if (encoded === urlSearch) return;
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (encoded) next.set(LOG_SEARCH_PARAM, encoded);
        else next.delete(LOG_SEARCH_PARAM);
        return next;
      },
      { replace: true }
    );
  }, [deferredSearchQuery, urlSearch, setParams]);
  const [hideManagementLogs, setHideManagementLogs] = useLocalStorage(
    'logsPage.hideManagementLogs',
    true
  );
  const [showRawLogs, setShowRawLogs] = useLocalStorage('logsPage.showRawLogs', false);
  const [wrapLogs, setWrapLogs] = useLocalStorage('logsPage.wrapLogs', false);
  const [structuredFiltersExpanded, setStructuredFiltersExpanded] = useState(false);
  const [errorLogs, setErrorLogs] = useState<ErrorLogFile[]>([]);
  const [loadingErrors, setLoadingErrors] = useState(false);
  const [errorLogsError, setErrorLogsError] = useState('');
  const [errorLogViewer, dispatchErrorLogViewer] = useReducer(errorLogViewerReducer, {
    status: 'closed',
  });
  const selectedErrorLog = errorLogViewer.status === 'closed' ? null : errorLogViewer.item;
  const [fullscreenLogs, setFullscreenLogs] = useState(false);
  const [fullscreenScrollLock] = useState(() =>
    createFullscreenScrollLock(lockScroll, unlockScroll)
  );
  // Declared before the fullscreen effect, so on unmount its cleanup runs first and the release
  // below knows the page is leaving (for example a system back gesture while fullscreen).
  const leavingRef = useRef(false);
  useEffect(() => {
    leavingRef.current = false;
    return () => {
      leavingRef.current = true;
    };
  }, []);

  const [requests] = useState(() => ({
    session: createLogRequestGuard(),
    errors: createLogRequestGuard(),
    viewer: createLogRequestGuard(),
  }));
  const searchRef = useRef<HTMLInputElement>(null);
  const contentRef = useRoomBelow<HTMLDivElement>();

  const {
    logBuffer,
    visibleCount,
    setVisibleCount,
    lastUpdated,
    catchingUp,
    wasReset,
    serverOffset,
    loading,
    clearingLogs,
    error,
    autoRefresh,
    setAutoRefresh,
    cpaNeedsFileLogging,
    showFileLoggingRequired,
    loadLogs,
    clearLogs,
  } = useLogStream({
    active: activeTab === 'logs',
    isFollowing: () => isNearBottom(logViewerRef.current),
    onFollow: () => requestScrollToBottom(),
  });

  const serverTimeLabel =
    serverOffset === null
      ? t('taproot_logs.app.server_time')
      : t('taproot_logs.app.server_time_offset', { offset: formatUtcOffset(serverOffset) });

  const disableControls = connectionStatus !== 'connected';
  const refreshDisabled = disableControls || loading || clearingLogs || cpaNeedsFileLogging;
  const autoRefreshDisabled = disableControls || showFileLoggingRequired;
  const clearDisabled = disableControls || clearingLogs || showFileLoggingRequired;

  const downloadLogs = () => {
    const text = logBuffer.buffer.join('\n');
    downloadBlob({ filename: 'logs.txt', blob: new Blob([text], { type: 'text/plain' }) });
    showNotification(t('taproot_logs.app.download_success'), 'success');
  };

  const loadErrorLogs = async (): Promise<string> => {
    if (useAuthStore.getState().connectionStatus !== 'connected') {
      setLoadingErrors(false);
      return '';
    }
    const request = requests.errors.invalidate();
    setLoadingErrors(true);
    setErrorLogsError('');
    try {
      const res = await logsApi.fetchErrorLogs();
      if (!requests.errors.isCurrent(request)) return '';
      // The API returns { files: [...] }.
      setErrorLogs(Array.isArray(res.files) ? res.files : []);
      return '';
    } catch (err: unknown) {
      if (!requests.errors.isCurrent(request)) return '';
      console.error('Failed to load error logs:', err);
      setErrorLogs([]);
      const message = getErrorMessage(err);
      const shown = message
        ? `${t('taproot_logs.app.error_logs_load_error')}: ${message}`
        : t('taproot_logs.app.error_logs_load_error');
      setErrorLogsError(shown);
      return shown;
    } finally {
      if (requests.errors.isCurrent(request)) setLoadingErrors(false);
    }
  };

  useHeaderRefresh(async () => {
    if (activeTab === 'errors') return outcomeFromError(await loadErrorLogs());
    // With file logging off there is nothing to reload, so claim no success.
    if (!useConfigStore.getState().config?.loggingToFile) return REFRESH_STARTED;
    return outcomeFromError(await loadLogs(false));
  });

  const downloadErrorLog = async (name: string) => {
    const session = requests.session.capture();
    try {
      const response = await logsApi.downloadErrorLog(name);
      if (!requests.session.isCurrent(session)) return;
      downloadBlob({ filename: name, blob: new Blob([response.data], { type: 'text/plain' }) });
      showNotification(t('taproot_logs.app.error_log_download_success'), 'success');
    } catch (err: unknown) {
      if (!requests.session.isCurrent(session)) return;
      const message = getErrorMessage(err);
      showNotification(
        `${t('notification.download_failed')}${message ? `: ${message}` : ''}`,
        'error'
      );
    }
  };

  const openErrorLog = async (item: ErrorLogFile) => {
    const requestId = requests.viewer.invalidate();
    dispatchErrorLogViewer({ type: 'open', item });

    try {
      if (item.size && item.size > 2 * 1024 * 1024)
        throw new Error(t('taproot_logs.app.preview_too_large'));
      const response = await logsApi.downloadErrorLog(item.name);
      if (response.data instanceof Blob && response.data.size > 2 * 1024 * 1024) {
        throw new Error(t('taproot_logs.app.preview_too_large'));
      }
      const text = await responseDataToText(response.data);
      if (!requests.viewer.isCurrent(requestId)) return;
      dispatchErrorLogViewer({ type: 'ready', text });
    } catch (err: unknown) {
      if (!requests.viewer.isCurrent(requestId)) return;
      const message = getErrorMessage(err);
      dispatchErrorLogViewer({
        type: 'error',
        message: message
          ? `${t('taproot_logs.app.error_log_open_failed')}: ${message}`
          : t('taproot_logs.app.error_log_open_failed'),
      });
    }
  };

  // Log lines carry the last 8 characters of a request id; find the full id in taproot's request
  // logs and open it, or fall back to a search when the short id is ambiguous or missing.
  const openRequestLog = async (shortId: string) => {
    const search = new URLSearchParams({ q: shortId });
    try {
      const { logs } = await taprootApi.requestLogs({ q: shortId, limit: 2 });
      const match = logs.filter((log) => log.requestId.endsWith(shortId));
      if (match.length === 1) {
        navigate(`${ROUTES.requestLogs}?requestId=${encodeURIComponent(match[0].requestId)}`);
        return;
      }
    } catch {
      // The search page shows the error itself.
    }
    navigate(`${ROUTES.requestLogs}?${search.toString()}`);
  };

  const closeErrorLogViewer = () => {
    requests.viewer.invalidate();
    dispatchErrorLogViewer({ type: 'close' });
  };

  const copySelectedErrorLog = async () => {
    if (errorLogViewer.status !== 'ready' || !errorLogViewer.text) return;
    const session = requests.session.capture();
    const ok = await copyToClipboard(errorLogViewer.text);
    if (!requests.session.isCurrent(session)) return;
    showNotification(
      ok
        ? t('taproot_logs.app.error_log_copy_success')
        : t('taproot_logs.app.copy_failed', { defaultValue: 'Copy failed' }),
      ok ? 'success' : 'error'
    );
  };

  useEffect(() => {
    const resetErrors = () => {
      requests.errors.invalidate();
      setErrorLogs([]);
      setLoadingErrors(false);
      setErrorLogsError('');
    };
    const invalidateSession = () => {
      requests.session.invalidate();
      requests.errors.invalidate();
      requests.viewer.invalidate();
    };

    // Store subscriptions invalidate synchronously, before a response can beat effect cleanup.
    const unsubscribeAuth = useAuthStore.subscribe((next, previous) => {
      if (next.apiBase === previous.apiBase && next.connectionStatus === previous.connectionStatus)
        return;
      invalidateSession();
      resetErrors();
      dispatchErrorLogViewer({ type: 'close' });
    });
    const unsubscribeConfig = useConfigStore.subscribe((next, previous) => {
      if (next.config?.requestLog !== previous.config?.requestLog) resetErrors();
    });
    return () => {
      unsubscribeAuth();
      unsubscribeConfig();
      invalidateSession();
    };
  }, [requests]);

  useEffect(() => {
    if (activeTab !== 'errors') return;
    if (connectionStatus !== 'connected') return;
    void loadErrorLogs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, connectionStatus, apiBase, requestLogEnabled]);

  const [parseEntries] = useState(createLogParserCache);
  const entries = useMemo(() => parseEntries(logBuffer), [logBuffer, parseEntries]);
  const [levelFilter, setLevelFilter] = useState('');
  const trimmedSearchQuery = deferredSearchQuery.trim();
  const isSearching = trimmedSearchQuery.length > 0;
  const parsedSearchLines = useMemo(
    () => searchLogEntries(entries, trimmedSearchQuery, hideManagementLogs),
    [entries, trimmedSearchQuery, hideManagementLogs]
  );

  const filters = useLogFilters({ parsedLines: parsedSearchLines });
  const structuredFilterCount =
    filters.methodFilters.length + filters.statusFilters.length + filters.pathFilters.length;

  const filteredParsedLines = useMemo(
    () =>
      filterLogEntries(parsedSearchLines, {
        methods: filters.methodFilterSet,
        statuses: filters.statusFilterSet,
        paths: filters.pathFilterSet,
        level: levelFilter,
      }),
    [
      parsedSearchLines,
      filters.methodFilterSet,
      filters.statusFilterSet,
      filters.pathFilterSet,
      levelFilter,
    ]
  );
  const removedCount = logBuffer.buffer.length - filteredParsedLines.length;
  const filteredLines = useMemo(
    () => filteredParsedLines.map((line) => line.raw),
    [filteredParsedLines]
  );
  const logState = useMemo<LogState>(
    () => ({
      buffer: filteredLines,
      visibleFrom: Math.max(0, filteredLines.length - visibleCount),
    }),
    [filteredLines, visibleCount]
  );
  const setLogState: Dispatch<SetStateAction<LogState>> = (update) => {
    const next = typeof update === 'function' ? update(logState) : update;
    setVisibleCount(next.buffer.length - next.visibleFrom);
  };
  useEffect(() => {
    setVisibleCount(INITIAL_DISPLAY_LINES);
  }, [
    setVisibleCount,
    trimmedSearchQuery,
    hideManagementLogs,
    levelFilter,
    filters.methodFilterSet,
    filters.statusFilterSet,
    filters.pathFilterSet,
  ]);
  const parsedVisibleLines = filteredParsedLines.slice(logState.visibleFrom);
  const filterKey = JSON.stringify([
    trimmedSearchQuery,
    hideManagementLogs,
    levelFilter,
    filters.methodFilters,
    filters.statusFilters,
    filters.pathFilters,
  ]);
  // One tab stop for the whole list: the active line, which the arrow keys move.
  const [activeLineId, setActiveLineId] = useState<number | null>(null);
  const focusLineId = parsedVisibleLines.some((line) => line.id === activeLineId)
    ? activeLineId
    : (parsedVisibleLines[parsedVisibleLines.length - 1]?.id ?? null);
  const moveLineFocus = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const row = event.target as HTMLElement;
    if (!row.dataset.logId) return;
    if (event.key === 'c' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const line = parsedVisibleLines.find((entry) => String(entry.id) === row.dataset.logId);
      if (line) void copyLogLine(line.raw);
      return;
    }
    const rows = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[data-log-id]'));
    const index = rows.indexOf(row);
    const target = {
      ArrowDown: rows[index + 1],
      ArrowUp: rows[index - 1],
      Home: rows[0],
      End: rows[rows.length - 1],
    }[event.key];
    if (!target) return;
    event.preventDefault();
    setActiveLineId(Number(target.dataset.logId));
    target.focus();
  };

  const {
    canLoadMore,
    handleLogScroll,
    logViewerRef,
    requestScrollToBottom,
    isFollowing,
    resumeFollowing,
    pendingLines,
    historyEvicted,
  } = useLogScroller({
    logState,
    setLogState,
    bufferStart: logBuffer.bufferStart,
    loading,
    isSearching,
    filteredLineCount: filteredLines.length,
    hasStructuredFilters: filters.hasStructuredFilters,
    showRawLogs,
    wrapLogs,
    filterKey,
  });

  const copyLogLine = async (raw: string) => {
    const ok = await copyToClipboard(raw);
    if (ok) {
      showNotification(
        t('taproot_logs.app.copy_success', { defaultValue: 'Copied to clipboard' }),
        'success'
      );
    } else {
      showNotification(t('taproot_logs.app.copy_failed', { defaultValue: 'Copy failed' }), 'error');
    }
  };

  useEffect(() => {
    if (!fullscreenLogs) return;

    fullscreenScrollLock.acquire();

    const handleEscape = (event: KeyboardEvent) => {
      if (!shouldExitLogFullscreen(event, isLayerOpen())) return;
      setFullscreenLogs(false);
    };

    document.addEventListener('keydown', handleEscape);

    return () => {
      document.removeEventListener('keydown', handleEscape);
      fullscreenScrollLock.release(!leavingRef.current);
    };
  }, [fullscreenLogs, fullscreenScrollLock]);

  return (
    <div className={styles.container}>
      <div className={styles.views}>
        <SegmentedControl<TabType>
          label={t('taproot_logs.app.title')}
          value={activeTab}
          onChange={(next) => {
            if (next === 'errors') setFullscreenLogs(false);
            setActiveTab(next);
          }}
          options={[
            { value: 'logs', label: t('taproot_logs.app.log_content') },
            { value: 'errors', label: t('taproot_logs.app.error_logs_modal_title') },
          ]}
        />
      </div>

      <div ref={contentRef} className={styles.content}>
        {activeTab === 'logs' && (
          <div
            className={[styles.logCard, fullscreenLogs ? styles.logCardFullscreen : '']
              .filter(Boolean)
              .join(' ')}
          >
            {(showFileLoggingRequired || error) && (
              <div className={styles.problems}>
                {showFileLoggingRequired && (
                  <Callout tone="warning">
                    {t(
                      cpaNeedsFileLogging
                        ? 'taproot_logs.app.cpa_file_logging_required'
                        : 'taproot_logs.app.file_logging_required'
                    )}
                  </Callout>
                )}
                {error && <Callout tone="danger">{mask(error)}</Callout>}
              </div>
            )}
            <footer className={styles.statusBar}>
              <div
                className={styles.readStatus}
                role="status"
                data-live={autoRefresh && !disableControls}
              >
                <span className={styles.statusDot} aria-hidden="true" />
                {t(
                  catchingUp && autoRefresh
                    ? 'taproot_logs.app.read_status_catching_up'
                    : autoRefresh
                      ? 'taproot_logs.app.read_status_live'
                      : 'taproot_logs.app.read_status_paused'
                )}
                {lastUpdated && (
                  <>
                    {' '}
                    ·{' '}
                    {t('taproot_logs.app.last_updated', {
                      time: new Date(lastUpdated).toLocaleTimeString(),
                    })}
                  </>
                )}
              </div>
              <div className={styles.serverTime}>{serverTimeLabel}</div>
              <div className={styles.bufferStatus}>
                {t('taproot_logs.app.buffer_scope', {
                  count: logBuffer.buffer.length,
                  matched: filteredLines.length,
                })}
              </div>
            </footer>
            <div className={styles.notices}>
              {wasReset && <div role="status">{t('taproot_logs.app.cursor_reset_notice')}</div>}
              {historyEvicted && <div role="status">{t('taproot_logs.app.history_evicted')}</div>}
            </div>
            {!isFollowing && (
              <div className={styles.follow}>
                <Button size="sm" onClick={resumeFollowing}>
                  {t('taproot_logs.app.resume_following', { count: pendingLines })}
                </Button>
              </div>
            )}

            <div className={styles.filters}>
              <div className={styles.searchWrapper} {...searchField.fieldProps}>
                {searchField.masked ? (
                  <MaskedValueChip
                    value={searchQuery}
                    label={t('taproot_logs.app.search_placeholder')}
                    onClear={searchField.clearToInput(() => setSearchQuery(''))}
                  />
                ) : (
                  <SearchField
                    ref={searchRef}
                    size="sm"
                    value={searchQuery}
                    onChange={setSearchQuery}
                    label={t('taproot_logs.app.search_placeholder')}
                  />
                )}
              </div>

              <Select
                size="sm"
                value={levelFilter}
                onChange={setLevelFilter}
                label={t('taproot_logs.app.level_filter')}
                options={[
                  { value: '', label: t('taproot_logs.app.all_levels') },
                  ...['trace', 'debug', 'info', 'warn', 'error', 'fatal'].map((level) => ({
                    value: level,
                    label: level.toUpperCase(),
                  })),
                ]}
              />
              <Button
                size="sm"
                icon={<IconFilter size={14} />}
                onClick={() => setStructuredFiltersExpanded((prev) => !prev)}
                aria-haspopup="dialog"
                aria-label={t('taproot_logs.app.filter_panel_title')}
              >
                {t('taproot_logs.app.filter_panel_title')}
                {structuredFilterCount > 0 &&
                  ` · ${t('taproot_logs.app.filter_panel_active_count', {
                    count: structuredFilterCount,
                  })}`}
              </Button>

              <Dialog
                open={structuredFiltersExpanded}
                onClose={() => setStructuredFiltersExpanded(false)}
                closeOnOutside
                size="lg"
                title={t('taproot_logs.app.filter_panel_title')}
                footer={
                  <Button onClick={() => setStructuredFiltersExpanded(false)}>
                    {t('common.close')}
                  </Button>
                }
              >
                <div className={styles.options}>
                  <FilterChips label={t('taproot_logs.app.filter_method')}>
                    {HTTP_METHODS.map((method) => (
                      <FilterChip
                        key={method}
                        label={method}
                        count={filters.methodCounts[method] ?? 0}
                        on={filters.methodFilters.includes(method)}
                        onToggle={() => filters.toggleMethodFilter(method)}
                      />
                    ))}
                  </FilterChips>
                  <FilterChips label={t('taproot_logs.app.filter_status')}>
                    {STATUS_GROUPS.map((group) => (
                      <FilterChip
                        key={group}
                        label={t(`taproot_logs.app.filter_status_${group}`)}
                        count={filters.statusCounts[group] ?? 0}
                        on={filters.statusFilters.includes(group)}
                        onToggle={() => filters.toggleStatusFilter(group)}
                      />
                    ))}
                  </FilterChips>
                  <FilterChips label={t('taproot_logs.app.filter_path')}>
                    {filters.pathOptions.length === 0 ? (
                      <span>{t('taproot_logs.app.filter_path_empty')}</span>
                    ) : (
                      filters.pathOptions.map(({ path, count }) => (
                        <FilterChip
                          key={path}
                          label={mask(path)}
                          count={count}
                          on={filters.pathFilters.includes(path)}
                          onToggle={() => filters.togglePathFilter(path)}
                        />
                      ))
                    )}
                  </FilterChips>
                  <div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={filters.clearStructuredFilters}
                      disabled={!filters.hasStructuredFilters}
                    >
                      {t('taproot_logs.app.clear_filters')}
                    </Button>
                  </div>
                  <Switch
                    size="sm"
                    checked={wrapLogs}
                    onChange={setWrapLogs}
                    label={t('taproot_logs.app.wrap_lines')}
                  />
                  <Switch
                    size="sm"
                    checked={hideManagementLogs}
                    onChange={setHideManagementLogs}
                    label={t('taproot_logs.app.hide_management_logs', {
                      prefix: MANAGEMENT_API_PREFIX,
                    })}
                  />
                  <Switch
                    size="sm"
                    checked={showRawLogs}
                    onChange={setShowRawLogs}
                    label={t('taproot_logs.app.show_raw_logs', { defaultValue: 'Show raw logs' })}
                    description={t('taproot_logs.app.show_raw_logs_hint', {
                      defaultValue: 'Show original log text for easier multi-line copy',
                    })}
                  />
                </div>
              </Dialog>

              <div className={styles.toolbar}>
                <IconButton
                  variant="secondary"
                  size="sm"
                  label={t('taproot_logs.app.refresh_button')}
                  icon={<IconRefresh size={14} />}
                  onClick={() => void loadLogs(false)}
                  disabled={refreshDisabled}
                />
                <IconButton
                  variant="secondary"
                  size="sm"
                  label={t('taproot_logs.app.reading_enabled')}
                  icon={<IconClock size={14} />}
                  pressed={autoRefresh}
                  onClick={() => setAutoRefresh(!autoRefresh)}
                  disabled={autoRefreshDisabled}
                />
                <IconButton
                  variant="secondary"
                  size="sm"
                  label={t('taproot_logs.app.download_cached')}
                  icon={<IconDownload size={14} />}
                  onClick={downloadLogs}
                  disabled={logBuffer.buffer.length === 0}
                />
                <IconButton
                  size="sm"
                  label={t('taproot_logs.app.clear_button')}
                  icon={<IconTrash size={14} />}
                  onClick={clearLogs}
                  disabled={clearDisabled}
                />
                <IconButton
                  variant="secondary"
                  size="sm"
                  label={t(
                    fullscreenLogs
                      ? 'taproot_logs.app.exit_fullscreen_button'
                      : 'taproot_logs.app.fullscreen_button'
                  )}
                  icon={fullscreenLogs ? <IconMinimize2 size={14} /> : <IconMaximize2 size={14} />}
                  pressed={fullscreenLogs}
                  onClick={() => fullscreenScrollLock.set(!fullscreenLogs, setFullscreenLogs)}
                />
              </div>
            </div>

            <div className={styles.viewerArea}>
              {loading && logBuffer.buffer.length === 0 ? (
                <p className={styles.empty}>{t('taproot_logs.app.loading')}</p>
              ) : logBuffer.buffer.length > 0 && filteredLines.length > 0 ? (
                <div
                  ref={logViewerRef}
                  className={[styles.logPanel, wrapLogs ? styles.wrapped : '']
                    .filter(Boolean)
                    .join(' ')}
                  onScroll={handleLogScroll}
                  tabIndex={showRawLogs ? 0 : -1}
                  role="region"
                  aria-label={t('taproot_logs.app.log_content')}
                  aria-busy={loading}
                >
                  {canLoadMore && (
                    <div className={styles.loadMoreBanner}>
                      <Button
                        size="sm"
                        onClick={() =>
                          setVisibleCount((count) => Math.min(filteredLines.length, count + 200))
                        }
                      >
                        {t('taproot_logs.app.filter_load_more')}
                      </Button>
                      <div className={styles.loadMoreStats}>
                        <span>
                          {t('taproot_logs.app.loaded_lines', { count: parsedVisibleLines.length })}
                        </span>
                        {removedCount > 0 && (
                          <span className={styles.loadMoreCount}>
                            {t('taproot_logs.app.filtered_lines', { count: removedCount })}
                          </span>
                        )}
                        <span className={styles.loadMoreCount}>
                          {t('taproot_logs.app.hidden_lines', { count: logState.visibleFrom })}
                        </span>
                      </div>
                    </div>
                  )}
                  {showRawLogs ? (
                    <pre className={styles.rawLog} spellCheck={false}>
                      {parsedVisibleLines.map((line) => (
                        <span key={line.id} data-log-id={line.id} style={{ display: 'block' }}>
                          {mask(line.raw) || '\u00a0'}
                        </span>
                      ))}
                    </pre>
                  ) : (
                    <div
                      className={styles.logList}
                      role="grid"
                      aria-label={t('taproot_logs.app.log_content')}
                      onKeyDown={moveLineFocus}
                    >
                      {parsedVisibleLines.map((line) => {
                        const stop = line.id === focusLineId ? 0 : -1;
                        const rowClassNames = [styles.logRow];
                        if (line.level === 'warn') rowClassNames.push(styles.rowWarn);
                        if (line.level === 'error' || line.level === 'fatal')
                          rowClassNames.push(styles.rowError);
                        return (
                          <div
                            key={line.id}
                            data-log-id={line.id}
                            className={rowClassNames.join(' ')}
                            role="row"
                            tabIndex={stop}
                            aria-label={mask(line.raw)}
                            aria-keyshortcuts="c"
                            aria-description={t('taproot_logs.app.double_click_copy_hint')}
                            onFocus={() => setActiveLineId(line.id)}
                            onDoubleClick={() => {
                              void copyLogLine(line.raw);
                            }}
                            title={t('taproot_logs.app.double_click_copy_hint')}
                          >
                            <div
                              className={styles.timestamp}
                              role="gridcell"
                              title={serverTimeLabel}
                            >
                              {line.timestamp || ''}
                            </div>
                            <div className={styles.rowMain} role="gridcell">
                              {line.level && (
                                <span
                                  className={[
                                    styles.badge,
                                    line.level === 'info' ? styles.levelInfo : '',
                                    line.level === 'warn' ? styles.levelWarn : '',
                                    line.level === 'error' || line.level === 'fatal'
                                      ? styles.levelError
                                      : '',
                                    line.level === 'debug' ? styles.levelDebug : '',
                                    line.level === 'trace' ? styles.levelTrace : '',
                                  ]
                                    .filter(Boolean)
                                    .join(' ')}
                                >
                                  {line.level.toUpperCase()}
                                </span>
                              )}

                              {line.source && (
                                <span className={styles.source} title={line.source}>
                                  {line.source}
                                </span>
                              )}

                              {line.requestId && (
                                <button
                                  type="button"
                                  className={[styles.badge, styles.requestIdBadge].join(' ')}
                                  tabIndex={stop}
                                  title={t('taproot_logs.app.view_request', { id: line.requestId })}
                                  aria-label={t('taproot_logs.app.view_request', {
                                    id: line.requestId,
                                  })}
                                  onClick={() => void openRequestLog(line.requestId ?? '')}
                                >
                                  {line.requestId}
                                </button>
                              )}

                              {typeof line.statusCode === 'number' && (
                                <span
                                  className={[
                                    styles.badge,
                                    styles.statusBadge,
                                    line.statusCode >= 200 && line.statusCode < 300
                                      ? styles.statusSuccess
                                      : line.statusCode >= 300 && line.statusCode < 400
                                        ? styles.statusInfo
                                        : line.statusCode >= 400 && line.statusCode < 500
                                          ? styles.statusWarn
                                          : styles.statusError,
                                  ].join(' ')}
                                >
                                  {line.statusCode}
                                </span>
                              )}

                              {line.latency && <span className={styles.pill}>{line.latency}</span>}
                              {line.ip && <span className={styles.pill}>{line.ip}</span>}

                              {line.method && (
                                <span className={[styles.badge, styles.methodBadge].join(' ')}>
                                  {line.method}
                                </span>
                              )}

                              {line.path && (
                                <span className={styles.path} title={mask(line.path)}>
                                  {mask(line.path)}
                                </span>
                              )}

                              {line.message && (
                                <span className={styles.message}>{mask(line.message)}</span>
                              )}
                              <button
                                type="button"
                                className={styles.copyButton}
                                tabIndex={stop}
                                title={t('taproot_logs.app.copy_line')}
                                onClick={() => void copyLogLine(line.raw)}
                                aria-label={t('taproot_logs.app.copy_line')}
                              >
                                <IconCopy size={14} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : logBuffer.buffer.length > 0 ? (
                <EmptyState
                  look="line"
                  kind="no-match"
                  title={t('taproot_logs.app.search_empty_title')}
                >
                  {t('taproot_logs.app.search_empty_desc')}
                </EmptyState>
              ) : showFileLoggingRequired ? (
                <EmptyState
                  look="line"
                  title={t(
                    cpaNeedsFileLogging
                      ? 'taproot_logs.app.cpa_file_logging_required_title'
                      : 'taproot_logs.app.file_logging_required_title'
                  )}
                >
                  {t(
                    cpaNeedsFileLogging
                      ? 'taproot_logs.app.cpa_file_logging_required_desc'
                      : 'taproot_logs.app.file_logging_required_desc'
                  )}
                </EmptyState>
              ) : (
                <EmptyState look="line" title={t('taproot_logs.app.empty_title')}>
                  {t('taproot_logs.app.empty_desc')}
                </EmptyState>
              )}
            </div>
          </div>
        )}

        {activeTab === 'errors' && (
          <Section
            title={t('taproot_logs.app.error_logs_modal_title')}
            caption={t('taproot_logs.app.error_logs_description')}
            action={
              <>
                <LinkButton
                  size="sm"
                  variant="link"
                  className={tableLink.link}
                  arrow
                  href={`${ROUTES.requestLogs}?status=error`}
                >
                  {t('taproot_logs.app.error_logs_failed_requests')}
                </LinkButton>
                <Button
                  size="sm"
                  onClick={() => void loadErrorLogs()}
                  busy={loadingErrors}
                  disabled={disableControls}
                >
                  {t('common.refresh')}
                </Button>
              </>
            }
          >
            {errorLogsError && <Callout tone="danger">{mask(errorLogsError)}</Callout>}
            {loadingErrors ? (
              <p className={styles.empty}>{t('common.loading')}</p>
            ) : errorLogs.length === 0 ? (
              <EmptyState look="line" title={t('taproot_logs.app.error_logs_empty')} />
            ) : (
              <List label={t('taproot_logs.app.error_logs_modal_title')}>
                {errorLogs.map((item) => (
                  <ListRow
                    key={item.name}
                    title={<span className={styles.fileName}>{mask(item.name)}</span>}
                    detail={[
                      item.size ? `${(item.size / 1024).toFixed(1)} KB` : '',
                      item.modified ? formatUnixTimestamp(item.modified) : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    actions={
                      <>
                        <Button
                          size="sm"
                          icon={<IconEye size={14} />}
                          onClick={() => void openErrorLog(item)}
                          disabled={disableControls}
                        >
                          {t('taproot_logs.app.error_logs_open')}
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => void downloadErrorLog(item.name)}
                          disabled={disableControls}
                        >
                          {t('taproot_logs.app.error_logs_download')}
                        </Button>
                      </>
                    }
                  />
                ))}
              </List>
            )}
          </Section>
        )}
      </div>

      <Dialog
        open={errorLogViewer.status !== 'closed'}
        onClose={closeErrorLogViewer}
        closeOnOutside
        size="xl"
        title={selectedErrorLog?.name ?? t('taproot_logs.app.error_log_view_title')}
        footer={
          <>
            <Button onClick={closeErrorLogViewer}>{t('common.close')}</Button>
            <Button
              onClick={() => void copySelectedErrorLog()}
              disabled={errorLogViewer.status !== 'ready' || !errorLogViewer.text}
            >
              {t('common.copy')}
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                if (selectedErrorLog) void downloadErrorLog(selectedErrorLog.name);
              }}
              disabled={errorLogViewer.status === 'closed' || errorLogViewer.status === 'loading'}
            >
              {t('taproot_logs.app.error_logs_download')}
            </Button>
          </>
        }
      >
        <div className={styles.errorLogViewer}>
          {selectedErrorLog && (
            <div className={styles.errorLogViewerMeta}>
              <span>
                {t('taproot_logs.app.error_logs_size')}:{' '}
                {selectedErrorLog.size ? `${(selectedErrorLog.size / 1024).toFixed(1)} KB` : '-'}
              </span>
              <span>
                {t('taproot_logs.app.error_logs_modified')}:{' '}
                {selectedErrorLog.modified ? formatUnixTimestamp(selectedErrorLog.modified) : '-'}
              </span>
            </div>
          )}
          {errorLogViewer.status === 'error' && (
            <Callout tone="danger">{mask(errorLogViewer.message)}</Callout>
          )}
          {errorLogViewer.status === 'loading' && <p>{t('common.loading')}</p>}
          {errorLogViewer.status === 'ready' &&
            (errorLogViewer.text ? (
              <pre className={styles.errorLogContent} spellCheck={false} tabIndex={0}>
                {mask(errorLogViewer.text)}
              </pre>
            ) : (
              <p>{t('taproot_logs.app.error_log_empty_content')}</p>
            ))}
        </div>
      </Dialog>
    </div>
  );
}

/**
 * Tells the viewer where it starts, as `--log-top`, so its stylesheet can give it the rest of the
 * window. The page around it changes with its width, its notices, and the type size.
 */
function useRoomBelow<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const top = Math.round(node.getBoundingClientRect().top + window.scrollY);
      node.style.setProperty('--log-top', `${top}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    return () => observer.disconnect();
  }, []);
  return ref;
}

function FilterChips({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.chips} role="group" aria-label={label}>
      <span className={styles.chipsLabel}>{label}</span>
      {children}
    </div>
  );
}

/** One value to filter by, and how many lines have it. One that no line has cannot be turned on. */
function FilterChip({
  label,
  count,
  on,
  onToggle,
}: {
  label: string;
  count: number;
  on: boolean;
  onToggle: () => void;
}) {
  return (
    <Button size="sm" pressed={on} disabled={count === 0 && !on} onClick={onToggle}>
      {label} ({count})
    </Button>
  );
}
