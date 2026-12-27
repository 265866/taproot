import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams, type BlockerFunction } from 'react-router-dom';
import {
  Button,
  Callout,
  EmptyState,
  IconRefresh,
  Menu,
  Page,
  Select,
  Skeleton,
  type ActionItem,
} from 'pergola';
import { readAccountsLink, withoutAccountsLink } from '@/router/deepLinks';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';
import { usePageFrame } from '@/components/layout/pageFrame';
import { SelectionCheckbox } from '@/components/ui/SelectionCheckbox';
import { invalidateAuthFileDerivedCaches } from '@/features/authFiles/cacheInvalidation';
import { isSameAccount } from '@/features/authFiles/accountIdentity';
import { AuthFileRefreshResults } from '@/features/authFiles/components/AuthFileRefreshResults';
import { BatchActionBar } from '@/features/authFiles/components/BatchActionBar';
import {
  getAuthFileStatusMessage,
  getTypeLabel,
  isRuntimeOnlyAuthFile,
  normalizeProviderKey,
} from '@/features/authFiles/constants';
import { useAuthFilesData } from '@/features/authFiles/hooks/useAuthFilesData';
import { useAuthFilesModels } from '@/features/authFiles/hooks/useAuthFilesModels';
import { useAuthFilesPrefixProxyEditor } from '@/features/authFiles/hooks/useAuthFilesPrefixProxyEditor';
import { useAuthFilesStatusBarCache } from '@/features/authFiles/hooks/useAuthFilesStatusBarCache';
import { getAuthFileRefreshKey } from '@/features/authFiles/manualRefresh';
import { readWhileShown } from '@/features/authFiles/readWhileShown';
import { Ledger } from '@/features/taproot-quota/components/Ledger';
import { ProviderCard } from '@/features/taproot-quota/components/ProviderCard';
import type { ChartView } from '@/features/taproot-quota/model/chart';
import { accountName } from '@/features/taproot-quota/model/format';
import { liveEntriesByAuthIndex, liveEntriesByProvider } from '@/features/taproot-quota/model/live';
import {
  DEFAULT_BURN_HOURS,
  DEFAULT_FUTURE,
  type BurnWindowHours,
  type FutureUsage,
} from '@/features/taproot-quota/model/poolView';
import { defaultRange, type DateRange } from '@/features/taproot-quota/model/range';
import { useQuotaData } from '@/features/taproot-quota/useQuotaData';
import { ledgerResetGrantSource } from '@/features/taproot-quota/live/providers/claude/resetGrantCache';
import { REFRESHABLE_PROVIDERS, useQuotaRefresh } from '@/features/taproot-quota/useQuotaRefresh';
import { useEmailMask } from '@/hooks/useEmailMask';
import { outcomeFromError, useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useNow } from '@/hooks/useNow';
import { ROUTES } from '@/router/routes';
import { useAuthStore, useNotificationStore, useThemeStore } from '@/stores';
import type { QuotaAccount } from '@/features/taproot-quota/model/fromApi';
import type { AuthFileItem } from '@/types';
import { copyToClipboard } from '@/utils/clipboard';
import { statusBarDataFromRecentRequests } from '@/utils/recentRequests';
import { AccountControls } from './components/AccountControls';
import { AccountSheet } from './components/AccountSheet';
import { AddAccount } from './components/AddAccount';
import { ProviderFilter } from './components/ProviderFilter';
import { ViewControls } from './components/ViewControls';
import {
  STATUS_FILTERS,
  accountHealth,
  fileAccountKey,
  matchesAccountSearch,
  matchesStatusFilter,
  mergeAccountGroups,
  pageNow,
  type StatusFilter,
} from './model';
import styles from './AccountsPage.module.scss';

/** Credential files reload in the background this often, as Auth Files did. */
const FILES_REFRESH_MS = 240_000;

/** The page draws Pergola's `Page` itself; see `MainRoutes`. */
export const drawsFrame = true;

/**
 * Accounts: the pooled quota charts, then one row per account with its quota, health, and enable
 * switch. Manage opens everything else about an account; Add account signs in or uploads.
 */
export function AccountsPage() {
  const { t, i18n } = useTranslation();
  const { mask, showEmails } = useEmailMask();
  const locale = i18n.resolvedLanguage;
  const resolvedTheme = useThemeStore((state) => state.resolvedTheme);
  const connectionStatus = useAuthStore((state) => state.connectionStatus);
  const showNotification = useNotificationStore((state) => state.showNotification);
  const pageTransitionLayer = usePageTransitionLayer();
  const isCurrentLayer = pageTransitionLayer ? pageTransitionLayer.status === 'current' : true;
  const clock = useNow();
  const frame = usePageFrame();
  const navigate = useNavigate();
  // `$breakpoint-mobile`: phones get the View dialog, and Refresh all moves into the ⋯ menu.
  const phone = useMediaQuery('(max-width: 767.98px)');
  const metricBeside = useMediaQuery('(min-width: 375px)');

  const [range, setRange] = useState<DateRange>(() => defaultRange(Date.now()));
  const [searchParams, setSearchParams] = useSearchParams();
  // `?provider=codex` (or `?signIn=codex`) opens on that provider's tab, as links from the
  // Dashboard do.
  const [tab, setTab] = useState(() => {
    const { provider } = readAccountsLink(searchParams);
    return provider ? normalizeProviderKey(provider) : 'all';
  });
  const [view, setView] = useState<ChartView>('remaining');
  const [burnHours, setBurnHours] = useState<BurnWindowHours>(DEFAULT_BURN_HOURS);
  const [future, setFuture] = useState<FutureUsage>(DEFAULT_FUTURE);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [selecting, setSelecting] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const titleTakesFocus = useRef(false);
  // The managed account stays set after closing so the sheet's exit animation keeps its content.
  const [manageKey, setManageKey] = useState<string | null>(null);
  const [manageOpen, setManageOpen] = useState(false);

  const {
    data: quotaData,
    loading: quotaLoading,
    error: quotaError,
    refresh: reloadQuota,
  } = useQuotaData(range);
  const quotaRefresh = useQuotaRefresh(reloadQuota);
  const models = useAuthFilesModels();
  const invalidateDerivedCaches = useCallback(
    (names?: string[]) => invalidateAuthFileDerivedCaches(models.invalidateModels, names),
    [models.invalidateModels]
  );
  // Models, live quota and resets are kept by file name or index, which the new account shares.
  const forgetReplaced = useCallback(
    (before: AuthFileItem[]) => {
      invalidateDerivedCaches(before.map((file) => file.name));
      for (const file of before) ledgerResetGrantSource.invalidate(fileAccountKey(file));
    },
    [invalidateDerivedCaches]
  );
  const fileActions = useAuthFilesData({
    onFilesMutated: invalidateDerivedCaches,
    onAccountsReplaced: forgetReplaced,
  });
  const {
    files,
    heldNames,
    loadFiles,
    loading: filesLoading,
    error: filesError,
    uploading,
    deletingAll,
    statusUpdating,
    manualRefreshing,
    refreshingAllCredentials,
    refreshResults,
    closeRefreshResults,
    handleRefreshAllCredentials,
    fileInputRef,
    handleUploadClick,
    handleFileChange,
    handleDeleteAll,
    handleStatusToggle,
    selectedFiles,
    selectionCount,
    toggleSelect,
    selectAllVisible,
    invertVisibleSelection,
    deselectAll,
    retainSelection,
    batchStatusUpdating,
    batchDownload,
    batchSetStatus,
    batchDelete,
    deleting,
    cooldownResetting,
    handleManualRefresh,
    handleCooldownReset,
    handleDownload,
    handleDelete,
  } = fileActions;
  const loadFilesInBackground = useCallback(() => loadFiles({ background: true }), [loadFiles]);
  const disableControls = connectionStatus !== 'connected' || refreshingAllCredentials;
  // What to do once the settings are saved; it needs the guard below, which needs the editor.
  const savedRef = useRef(() => {});
  const editor = useAuthFilesPrefixProxyEditor({
    disableControls,
    loadFiles: loadFilesInBackground,
    onFilesMutated: invalidateDerivedCaches,
    onSaved: () => savedRef.current(),
  });
  const statusBarCache = useAuthFilesStatusBarCache(files);

  /* ---------- loading ---------- */

  const firstLoadRef = useRef(true);
  useEffect(() => {
    if (!isCurrentLayer) return;
    return readWhileShown(() => {
      const first = firstLoadRef.current;
      firstLoadRef.current = false;
      return loadFiles(first ? undefined : { background: true });
    }, FILES_REFRESH_MS);
  }, [isCurrentLayer, loadFiles]);

  // Upload and delete update the list themselves; a finished sign-in does not.
  const reloadAfterSignIn = useCallback(() => {
    void loadFilesInBackground();
    void reloadQuota();
  }, [loadFilesInBackground, reloadQuota]);

  const clearDeepLink = useCallback(() => {
    setSearchParams(withoutAccountsLink, { replace: true });
  }, [setSearchParams]);

  const reloadAll = useCallback(async () => {
    const [quotaError, filesError] = await Promise.all([reloadQuota(), loadFilesInBackground()]);
    return outcomeFromError(filesError || quotaError);
  }, [loadFilesInBackground, reloadQuota]);
  useHeaderRefresh(reloadAll);

  /* ---------- the account model ---------- */

  const filesLoaded = !filesLoading && !filesError;
  const groups = useMemo(
    () => mergeAccountGroups(quotaData?.groups ?? [], files, filesLoaded),
    [quotaData, files, filesLoaded]
  );
  const fileByKey = useMemo(
    () => new Map(files.map((file) => [fileAccountKey(file), file])),
    [files]
  );
  const liveByProvider = useMemo(() => liveEntriesByProvider(files), [files]);
  const liveByAuthIndex = useMemo(() => liveEntriesByAuthIndex(files), [files]);

  const tabTypes = useMemo(() => ['all', ...groups.map((g) => g.provider)], [groups]);
  const counts = useMemo(() => {
    const out: Record<string, number> = { all: 0 };
    for (const g of groups) {
      out[g.provider] = g.accounts.length;
      out.all += g.accounts.length;
    }
    return out;
  }, [groups]);
  const activeTab = tabTypes.includes(tab) ? tab : 'all';
  const visible = activeTab === 'all' ? groups : groups.filter((g) => g.provider === activeTab);
  const allAccounts = groups.flatMap((g) => g.accounts);
  const reporting = allAccounts.filter((a) => a.windows.length > 0).length;
  const problems = allAccounts.filter((a) =>
    matchesStatusFilter('problem', a, fileByKey.get(a.authIndex))
  ).length;

  /**
   * Files of the rows on screen with a checkbox: what the ledger renders after the tab, filters,
   * search, and collapsed groups (nothing in the Cards view). Batch actions reach only these.
   */
  const [renderedKeys, setRenderedKeys] = useState<readonly string[]>([]);
  const shownFiles = useMemo(
    () =>
      renderedKeys.flatMap((key) => {
        const file = fileByKey.get(key);
        return file && !isRuntimeOnlyAuthFile(file) ? [file] : [];
      }),
    [renderedKeys, fileByKey]
  );
  // A selection never outlives its rows: hiding a row unselects it.
  useEffect(() => {
    retainSelection(shownFiles.map((file) => file.name));
  }, [retainSelection, shownFiles]);

  const statusDataFor = useCallback(
    (file: AuthFileItem | undefined) => {
      if (!file) return null;
      const key = typeof file.authIndex === 'string' ? file.authIndex : null;
      return (
        (key && statusBarCache.get(key)) ||
        statusBarDataFromRecentRequests(file.recentRequests ?? [])
      );
    },
    [statusBarCache]
  );

  /* ---------- actions ---------- */

  const refreshAll = () =>
    void quotaRefresh.refreshAll(
      groups.flatMap((g) =>
        g.accounts
          .filter((a) => !a.disabled && REFRESHABLE_PROVIDERS.has(a.provider))
          .map((a) => ({ authIndex: a.authIndex, name: accountName(a, showEmails) }))
      )
    );
  const refreshBusy = quotaRefresh.allRunning || (quotaLoading && quotaData !== null);

  const copyText = useCallback(
    async (text: string) => {
      const copied = await copyToClipboard(text);
      showNotification(
        copied ? t('notification.link_copied') : t('notification.copy_failed'),
        copied ? 'success' : 'error'
      );
    },
    [showNotification, t]
  );

  const tabFilter = activeTab === 'all' ? 'all' : normalizeProviderKey(activeTab);
  const scope = activeTab === 'all' ? null : getTypeLabel(t, activeTab);
  const deleteMatching = (problemOnly: boolean, disabledOnly: boolean) =>
    handleDeleteAll({
      filter: tabFilter,
      problemOnly,
      disabledOnly,
      onResetFilterToAll: () => setTab('all'),
    });
  const stopSelecting = () => {
    deselectAll();
    setSelecting(false);
  };
  const clearFilters = () => {
    setQuery('');
    setStatusFilter('all');
    setTab('all');
  };
  const bulkBusy = disableControls || filesLoading || deletingAll;
  const noFiles = !filesLoading && files.length === 0 ? t('accounts.empty_title') : undefined;
  const menuItems: ActionItem[] = [
    ...(phone
      ? [
          {
            id: 'refresh-quota',
            label: t('taproot_quota.ledger.refresh_all'),
            busy: refreshBusy,
            onSelect: refreshAll,
          },
        ]
      : []),
    {
      id: 'refresh-credentials',
      label: t('auth_files.refresh_all_button'),
      busy: disableControls || filesLoading || Object.keys(manualRefreshing).length > 0,
      onSelect: handleRefreshAllCredentials,
    },
    {
      id: 'select',
      label: selecting ? t('accounts.menu.stop_selecting') : t('accounts.menu.select'),
      onSelect: selecting ? stopSelecting : () => setSelecting(true),
    },
    {
      id: 'model-rules',
      label: t('accounts.menu.model_rules'),
      onSelect: () => navigate(ROUTES.routing),
    },
    {
      id: 'delete-problem',
      label: scope
        ? t('accounts.menu.delete_problem_in', { provider: scope })
        : t('accounts.menu.delete_problem'),
      danger: true,
      busy: bulkBusy,
      disabledReason: noFiles,
      onSelect: () => deleteMatching(true, false),
    },
    {
      id: 'delete-disabled',
      label: scope
        ? t('accounts.menu.delete_disabled_in', { provider: scope })
        : t('accounts.menu.delete_disabled'),
      danger: true,
      busy: bulkBusy,
      disabledReason: noFiles,
      onSelect: () => deleteMatching(false, true),
    },
    {
      id: 'delete-all',
      label: scope
        ? t('accounts.menu.delete_all_in', { provider: scope })
        : t('accounts.menu.delete_all'),
      danger: true,
      busy: bulkBusy,
      disabledReason: noFiles,
      onSelect: () => deleteMatching(false, false),
    },
  ];

  /* ---------- the managed account ---------- */

  const listed = manageKey ? (allAccounts.find((a) => a.authIndex === manageKey) ?? null) : null;
  const listedFile = manageKey ? fileByKey.get(manageKey) : undefined;

  // Unsaved settings stay with the account they were typed for. While it is gone, or another one has
  // its place, Manage shows it as it was last seen; if it comes back, they can be saved again.
  const [seen, setSeen] = useState<{
    key: string;
    account: QuotaAccount;
    file: AuthFileItem | undefined;
  } | null>(null);
  const { prefixProxyEditor: draft, prefixProxyDirty, closePrefixProxyEditor } = editor;
  const opened = seen?.key === manageKey ? seen : null;
  const hasDraft = manageOpen && prefixProxyDirty && draft?.fileName === opened?.file?.name;
  const replaced = Boolean(opened?.file && listedFile && !isSameAccount(opened.file, listedFile));
  const orphaned = hasDraft && (!listed || !listedFile || replaced);
  if (
    manageKey &&
    listed &&
    !replaced &&
    (opened?.account !== listed || opened.file !== listedFile)
  ) {
    setSeen({ key: manageKey, account: listed, file: listedFile });
  }
  // Without a draft, Manage closes when another account takes the file: nothing in it is about that.
  const managed = orphaned ? (opened?.account ?? null) : replaced ? null : listed;
  const managedFile = orphaned ? opened?.file : listedFile;
  const sheetOpen = manageOpen && managed !== null;

  const openManage = (key: string) => {
    setSeen(null);
    setManageKey(key);
    setManageOpen(true);
  };

  // `?manage=<auth index>`, as the Resets page links: open that account's sheet once. An account
  // that isn't there closes it again through `managedGone`. The guard below has asked about a draft,
  // so the one of another account goes.
  const manageLink = readAccountsLink(searchParams).manage;
  const opensAnother = orphaned || manageLink !== manageKey;
  const handledLink = useRef<string | null>(null);
  useEffect(() => {
    const isHandled = handledLink.current === (manageLink ?? null);
    handledLink.current = manageLink ?? null;
    if (!manageLink || isHandled) return;
    if (opensAnother) {
      closePrefixProxyEditor();
      setSeen(null);
    }
    setManageKey(manageLink);
    setManageOpen(true);
    clearDeepLink();
  }, [clearDeepLink, closePrefixProxyEditor, manageLink, opensAnother]);

  const shouldBlock = useCallback<BlockerFunction>(
    ({ currentLocation, nextLocation }) => {
      if (!hasDraft) return false;
      if (currentLocation.pathname !== nextLocation.pathname) return true;
      // A link to another account's Manage takes the place of the one that is open.
      const { manage } = readAccountsLink(new URLSearchParams(nextLocation.search));
      return Boolean(manage) && (orphaned || manage !== manageKey);
    },
    [hasDraft, manageKey, orphaned]
  );
  const unsavedDialog = useMemo(
    () => ({
      title: t('auth_files.unsaved_changes.title'),
      message: t('auth_files.unsaved_changes.message'),
      confirmText: t('auth_files.unsaved_changes.discard'),
      cancelText: t('auth_files.unsaved_changes.keepEditing'),
    }),
    [t]
  );
  const { leaveAfterSave } = useUnsavedChangesGuard({ shouldBlock, dialog: unsavedDialog });

  // An account that disappears while managed (deleted from the sheet, or elsewhere) closes the
  // sheet for good: the same credential uploaded again must not reopen it. Its Manage button is
  // gone too, so focus moves to the page title.
  const { closeModels } = models;
  const managedGone = manageKey !== null && managed === null && filesLoaded;
  useEffect(() => {
    if (!managedGone) return;
    closePrefixProxyEditor();
    closeModels();
    setManageOpen(false);
    setManageKey(null);
    setSeen(null);
    titleTakesFocus.current = manageOpen;
  }, [closeModels, closePrefixProxyEditor, managedGone, manageOpen]);
  // The question that deleted it holds the focus until it has closed.
  const asking = useNotificationStore((state) => state.confirmation.isOpen);
  // Someone who is being asked about leaving goes there: nothing is left to discard.
  useEffect(() => {
    savedRef.current = () => {
      if (asking) leaveAfterSave(() => {});
    };
  }, [asking, leaveAfterSave]);
  useEffect(() => {
    if (asking || !titleTakesFocus.current) return;
    titleTakesFocus.current = false;
    titleRef.current?.focus();
  }, [asking, managedGone]);

  const statusOptions = STATUS_FILTERS.map((value) => ({
    value,
    label: t(`accounts.status.${value}`),
  }));

  const firstLoad = (!quotaData && quotaLoading) || (filesLoading && files.length === 0);
  const loadError = quotaError || filesError;
  const now = pageNow(clock, quotaData?.now);

  // On a phone the header's buttons take a line of their own, which starts with the main one.
  const menu = <Menu label={t('accounts.menu.label')} items={menuItems} />;

  return (
    <Page
      {...frame}
      titleRef={titleRef}
      className={styles.page}
      meta={
        firstLoad ? undefined : (
          <>
            {t('accounts.meta', { count: counts.all, reporting })}
            {problems > 0 && (
              <span className={styles.metaProblem}>
                {' · '}
                {t('accounts.meta_problem', { count: problems })}
              </span>
            )}
          </>
        )
      }
      headerEnd={
        <div className={styles.headerActions}>
          {phone ? null : (
            <Button icon={<IconRefresh size={15} />} onClick={refreshAll} busy={refreshBusy}>
              {t('taproot_quota.ledger.refresh_all')}
            </Button>
          )}
          {phone ? null : menu}
          <AddAccount
            open={addOpen}
            onOpenChange={setAddOpen}
            uploading={uploading}
            disableControls={disableControls}
            onUpload={handleUploadClick}
            onAdded={reloadAfterSignIn}
            startProvider={readAccountsLink(searchParams).signIn}
            onStartHandled={clearDeepLink}
            compact={phone}
          />
          {phone ? menu : null}
        </div>
      }
      notice={
        loadError && (
          <Callout tone="danger">{mask(t('accounts.load_failed', { message: loadError }))}</Callout>
        )
      }
    >
      <AuthFileRefreshResults results={refreshResults} onClose={closeRefreshResults} />
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        multiple
        hidden
        onChange={handleFileChange}
      />

      {phone && groups.length > 0 && (
        <ProviderFilter types={tabTypes} counts={counts} active={activeTab} onChange={setTab} />
      )}

      <ViewControls
        phone={phone}
        metricBeside={metricBeside}
        view={view}
        burnHours={burnHours}
        future={future}
        range={range}
        onViewChange={setView}
        onBurnHoursChange={setBurnHours}
        onFutureChange={setFuture}
        onRangeChange={setRange}
        clock={clock}
        locale={locale}
        providers={groups.length > 0 ? { types: tabTypes, counts, active: activeTab } : null}
        onProviderChange={setTab}
      />

      {firstLoad ? (
        <div className={styles.waiting} aria-busy="true">
          <Skeleton height={420} />
          <Skeleton height={320} />
        </div>
      ) : groups.length === 0 ? (
        <EmptyState
          title={t('accounts.empty_title')}
          action={
            <div className={styles.emptyActions}>
              <Button variant="primary" onClick={() => setAddOpen(true)} disabled={disableControls}>
                {t('accounts.add.button')}
              </Button>
              <Button onClick={handleUploadClick} disabled={disableControls || uploading}>
                {t('accounts.add.upload')}
              </Button>
            </div>
          }
        >
          {t('accounts.empty_desc')}
        </EmptyState>
      ) : (
        <>
          {visible.map((group) => (
            <ProviderCard
              key={group.provider}
              group={group}
              now={now}
              range={range}
              view={view}
              burnWindowHours={burnHours}
              future={future}
              showEmails={showEmails}
              resolvedTheme={resolvedTheme}
              liveEntries={liveByProvider.get(group.provider) ?? []}
            />
          ))}
          <Ledger
            groups={visible}
            fileByIndex={fileByKey}
            showEmails={showEmails}
            resolvedTheme={resolvedTheme}
            liveByAuthIndex={liveByAuthIndex}
            query={query}
            onQueryChange={setQuery}
            matchesQuery={matchesAccountSearch}
            rowFilter={(row, file) => matchesStatusFilter(statusFilter, row, file)}
            filtersActive={statusFilter !== 'all' || activeTab !== 'all'}
            onClearFilters={clearFilters}
            onRenderedRowsChange={setRenderedKeys}
            toolbarExtra={
              <Select
                value={statusFilter}
                onChange={setStatusFilter}
                options={statusOptions}
                label={t('accounts.status.label')}
              />
            }
            renderLeading={
              selecting
                ? (row, file) =>
                    file && !isRuntimeOnlyAuthFile(file) ? (
                      <SelectionCheckbox
                        className={styles.select}
                        checked={selectedFiles.has(file.name)}
                        onChange={() => toggleSelect(file.name)}
                        disabled={heldNames.has(file.name)}
                        ariaLabel={t('accounts.select', { name: accountName(row, showEmails) })}
                      />
                    ) : null
                : undefined
            }
            renderTrailing={(row, file) => {
              const name = accountName(row, showEmails);
              const held = Boolean(file && heldNames.has(file.name));
              const busy = file
                ? statusUpdating[getAuthFileRefreshKey(file)] === true ||
                  manualRefreshing[getAuthFileRefreshKey(file)] === true
                : false;
              return (
                <AccountControls
                  health={accountHealth(row, file, now)}
                  name={name}
                  statusMessage={file ? mask(getAuthFileStatusMessage(file)) : ''}
                  statusData={statusDataFor(file)}
                  enabled={file && !isRuntimeOnlyAuthFile(file) ? !file.disabled : null}
                  held={held}
                  toggleDisabled={disableControls || busy || held}
                  onToggle={(enabled) => file && void handleStatusToggle(file, enabled)}
                  onManage={() => openManage(row.authIndex)}
                />
              );
            }}
          />
        </>
      )}

      <AccountSheet
        open={sheetOpen}
        account={managed}
        file={managedFile}
        liveEntry={manageKey ? liveByAuthIndex.get(manageKey) : undefined}
        orphaned={orphaned}
        now={now}
        disableControls={disableControls}
        statusData={statusDataFor(managedFile)}
        refresh={quotaRefresh}
        actions={{
          deleting,
          statusUpdating,
          manualRefreshing,
          cooldownResetting,
          handleStatusToggle,
          handleManualRefresh,
          handleCooldownReset,
          handleDownload,
          handleDelete,
        }}
        models={models}
        editor={editor}
        onCopyText={(text) => void copyText(text)}
        onClose={() => setManageOpen(false)}
      />

      <BatchActionBar
        active={selecting}
        selectionCount={selectionCount}
        selectableCount={shownFiles.length}
        disableControls={disableControls}
        batchStatusDisabled={disableControls || selectionCount === 0 || batchStatusUpdating}
        onSelectAll={() => selectAllVisible(shownFiles)}
        onInvert={() => invertVisibleSelection(shownFiles)}
        onDeselectAll={deselectAll}
        onDone={stopSelecting}
        onDownload={() => void batchDownload([...selectedFiles])}
        onEnable={() => void batchSetStatus([...selectedFiles], true)}
        onDisable={() => void batchSetStatus([...selectedFiles], false)}
        onDelete={() => batchDelete([...selectedFiles])}
      />
    </Page>
  );
}
