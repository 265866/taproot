import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Button,
  Callout,
  Collapsible,
  Dialog,
  IconDownload,
  IconRefresh,
  IconTrash,
  Section,
  Switch,
} from 'pergola';
import { ProviderStatusBar } from '@/components/providers/ProviderStatusBar';
import {
  formatModified,
  getAuthFileStatusMessage,
  getTypeLabel,
  hasAuthFileStatusWarning,
  isRuntimeOnlyAuthFile,
  supportsAuthFileManualRefresh,
} from '@/features/authFiles/constants';
import { AuthFileCooldownSection } from '@/features/authFiles/components/AuthFileCooldownSection';
import { AuthFileDetailsForm } from '@/features/authFiles/components/AuthFileDetailsForm';
import { AuthFileModelsList } from '@/features/authFiles/components/AuthFileModelsList';
import type { UseAuthFilesDataResult } from '@/features/authFiles/hooks/useAuthFilesData';
import type { UseAuthFilesModelsResult } from '@/features/authFiles/hooks/useAuthFilesModels';
import {
  canSaveAuthFileDetails,
  type UseAuthFilesPrefixProxyEditorResult,
} from '@/features/authFiles/hooks/useAuthFilesPrefixProxyEditor';
import { getAuthFileRefreshKey } from '@/features/authFiles/manualRefresh';
import { LiveQuotaGrid } from '@/features/taproot-quota/components/LiveQuota';
import { WindowCell } from '@/features/taproot-quota/components/LedgerRow';
import { QuotaActions } from '@/features/taproot-quota/components/QuotaActions';
import type { QuotaFileEntry } from '@/features/taproot-quota/live/logic';
import { accountName, formatMoment } from '@/features/taproot-quota/model/format';
import type { QuotaAccount } from '@/features/taproot-quota/model/fromApi';
import {
  buildLedgerRow,
  credentialRetryAt,
  ledgerColumns,
} from '@/features/taproot-quota/model/ledger';
import type { QuotaRefresh } from '@/features/taproot-quota/useQuotaRefresh';
import { useEmailMask } from '@/hooks/useEmailMask';
import { usePageConfirmation } from '@/hooks/usePageConfirmation';
import type { AuthFileItem } from '@/types';
import { formatFileSize } from '@/utils/format';
import type { StatusBarData } from '@/utils/recentRequests';
import { ClaudeQuotaSection } from './ClaudeQuotaSection';
import bar from './statusBar.module.scss';
import styles from './AccountSheet.module.scss';

type FileActions = Pick<
  UseAuthFilesDataResult,
  | 'deleting'
  | 'statusUpdating'
  | 'manualRefreshing'
  | 'cooldownResetting'
  | 'handleStatusToggle'
  | 'handleManualRefresh'
  | 'handleCooldownReset'
  | 'handleDownload'
  | 'handleDelete'
>;

export interface AccountSheetProps {
  open: boolean;
  /** The account shown; kept after closing so the exit animation keeps its content. */
  account: QuotaAccount | null;
  file: AuthFileItem | undefined;
  liveEntry: QuotaFileEntry | undefined;
  /**
   * The account has gone, or another one has its place, and only its unsaved settings are left. They
   * can be read and copied, and nothing can be sent.
   */
  orphaned: boolean;
  now: number;
  disableControls: boolean;
  statusData: StatusBarData | null;
  refresh: QuotaRefresh;
  actions: FileActions;
  models: UseAuthFilesModelsResult;
  editor: UseAuthFilesPrefixProxyEditorResult;
  onCopyText: (text: string) => void;
  onClose: () => void;
}

/**
 * Manage: everything about one account. Quota and resets, health and cooldown, models, the
 * credential's own actions, and its advanced settings. Unsaved settings ask before closing.
 */
export function AccountSheet(props: AccountSheetProps) {
  const {
    open,
    account,
    file,
    liveEntry,
    orphaned,
    now,
    disableControls: disabled,
    statusData,
    refresh,
    actions,
    models,
    editor,
    onCopyText,
    onClose,
  } = props;
  const { t, i18n } = useTranslation();
  const disableControls = disabled || orphaned;
  const { mask, showEmails } = useEmailMask();
  const showConfirmation = usePageConfirmation();

  const editorState = editor.prefixProxyEditor;
  const editing = Boolean(file && editorState?.fileName === file.name);
  const dirty = editing && editor.prefixProxyDirty;
  const saving = editing && editorState?.saving === true;
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const { openPrefixProxyEditor } = editor;

  // An open Advanced section always shows the editor. A save closes the editor, so this also
  // reloads it with the saved values.
  useEffect(() => {
    if (!open || !advancedOpen || !file || editing || disableControls) return;
    if (isRuntimeOnlyAuthFile(file)) return;
    void openPrefixProxyEditor(file);
  }, [advancedOpen, disableControls, editing, file, open, openPrefixProxyEditor]);

  const confirmDiscard = useCallback((): boolean | Promise<boolean> => {
    if (!dirty || saving) return true;
    return new Promise<boolean>((resolve) => {
      showConfirmation({
        title: t('auth_files.unsaved_changes.title'),
        message: t('auth_files.unsaved_changes.message'),
        variant: 'danger',
        confirmText: t('auth_files.unsaved_changes.discard'),
        cancelText: t('auth_files.unsaved_changes.keepEditing'),
        onConfirm: () => resolve(true),
        onCancel: () => resolve(false),
      });
    });
  }, [dirty, saving, showConfirmation, t]);

  const close = useCallback(() => {
    editor.closePrefixProxyEditor();
    models.closeModels();
    onClose();
  }, [editor, models, onClose]);

  /** Deleting it loses a draft too, so that is asked first. */
  const deleteAccount = async (target: AuthFileItem) => {
    if (dirty) {
      if (!(await confirmDiscard())) return;
      editor.closePrefixProxyEditor();
    }
    actions.handleDelete(target);
  };

  const handleCancel = () => {
    void Promise.resolve(confirmDiscard()).then((ok) => {
      if (ok) close();
    });
  };

  if (!account) return null;

  const name = accountName(account, showEmails);
  const row = buildLedgerRow(
    account,
    file ? { fileName: file.name, nextRetryAfter: credentialRetryAt(file) } : undefined,
    0,
    now
  );
  const columns = ledgerColumns([account], now);
  const runtimeOnly = file ? isRuntimeOnlyAuthFile(file) : true;
  const refreshKey = file ? getAuthFileRefreshKey(file) : '';
  const statusUpdating = Boolean(file && actions.statusUpdating[refreshKey]);
  const manualRefreshing = Boolean(file && actions.manualRefreshing[refreshKey]);
  const authIndex = typeof file?.authIndex === 'string' ? file.authIndex : null;
  const cooldownResetting = Boolean(authIndex && actions.cooldownResetting[authIndex]);
  const statusMessage = file ? mask(getAuthFileStatusMessage(file)) : '';
  const showModels = Boolean(file) && (!runtimeOnly || account.provider === 'aistudio');
  const canManualRefresh =
    Boolean(file) && !runtimeOnly && supportsAuthFileManualRefresh(account.provider);
  const priority = file && Number.isSafeInteger(file.priority) ? file.priority : undefined;
  const weight = file && Number.isSafeInteger(file.weight) ? file.weight : undefined;
  const note = file && typeof file.note === 'string' ? mask(file.note.trim()) : '';
  const successCount = file?.successCount ?? 0;
  const failureCount = file?.failureCount ?? 0;
  const eyebrow = [getTypeLabel(t, account.provider), account.plan].filter(Boolean).join(' · ');

  const footer = (
    <>
      <Button onClick={handleCancel} disabled={saving}>
        {dirty ? t('common.cancel') : t('common.close')}
      </Button>
      {editing && (
        <>
          <Button
            onClick={() =>
              editor.prefixProxyUpdatedText && onCopyText(editor.prefixProxyUpdatedText)
            }
            disabled={saving || !editor.prefixProxyUpdatedText}
          >
            {t('common.copy')}
          </Button>
          <Button
            variant="primary"
            onClick={() => void editor.handlePrefixProxySave()}
            busy={saving}
            disabled={disableControls || !canSaveAuthFileDetails(editorState, dirty)}
          >
            {t('common.save')}
          </Button>
        </>
      )}
    </>
  );

  return (
    <Dialog
      open={open}
      onClose={handleCancel}
      size="lg"
      busy={saving}
      closeOnOutside
      title={name}
      description={
        <>
          <span className={styles.line}>{eyebrow}</span>
          <span className={styles.line}>
            {file ? mask(file.name) : t('accounts.sheet.no_file')}
          </span>
        </>
      }
      footer={footer}
    >
      <div className={styles.body}>
        {orphaned && (
          <Callout tone="warning" announce="now">
            {t('accounts.sheet.orphaned', {
              defaultValue:
                'This account changed or was removed. Your unsaved settings are kept here so you can copy them. They can be saved only if the account comes back.',
            })}
          </Callout>
        )}
        <div className={styles.overview}>
          {file && !runtimeOnly ? (
            <Switch
              label={t('accounts.sheet.enabled')}
              checked={!file.disabled}
              busy={disableControls || statusUpdating || manualRefreshing}
              onChange={(value) => void actions.handleStatusToggle(file, value)}
            />
          ) : file ? (
            <span className={styles.muted}>{t('auth_files.type_virtual')}</span>
          ) : null}
          <dl className={styles.facts}>
            <div>
              <dt>{t('accounts.sheet.last_seen')}</dt>
              <dd>
                {account.lastSeen === null
                  ? t('taproot_quota.ledger.never_seen')
                  : new Intl.DateTimeFormat(i18n.resolvedLanguage, {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    }).format(account.lastSeen)}
              </dd>
            </div>
            {file && (
              <>
                <div>
                  <dt>{t('auth_files.file_modified')}</dt>
                  <dd>{formatModified(file)}</dd>
                </div>
                <div>
                  <dt>{t('auth_files.file_size')}</dt>
                  <dd>{file.size ? formatFileSize(file.size) : '-'}</dd>
                </div>
                <div>
                  <dt>{t('auth_files.priority_display')}</dt>
                  <dd>{priority ?? 0}</dd>
                </div>
                {weight !== undefined && (
                  <div>
                    <dt>{t('auth_files.weight_display')}</dt>
                    <dd>{weight}</dd>
                  </div>
                )}
              </>
            )}
          </dl>
          {note && <p className={styles.note}>{note}</p>}
          {statusMessage && file && hasAuthFileStatusWarning(file) && (
            <Callout tone="danger" look="line" announce="soon">
              {statusMessage}
            </Callout>
          )}
        </div>

        {orphaned ? null : account.provider === 'claude' && file ? (
          <ClaudeQuotaSection
            title={t('accounts.sheet.quota')}
            account={account}
            file={file}
            name={name}
            row={row}
            columns={columns}
            now={now}
            refresh={refresh}
          />
        ) : (
          <Section title={t('accounts.sheet.quota')} headingLevel={3} frame="none">
            <div className={styles.section}>
              {columns.length > 0 ? (
                <div
                  className={styles.windows}
                  style={{ ['--window-count' as string]: Math.min(columns.length, 3) }}
                >
                  {columns.map((column) => (
                    <WindowCell
                      key={column.window}
                      column={column}
                      cell={row.cells.get(column.window)}
                      now={now}
                    />
                  ))}
                </div>
              ) : liveEntry ? null : (
                <p className={styles.muted}>{t('taproot_quota.ledger.no_windows')}</p>
              )}
              {/* Without recorded quota the live read is all there is; for Codex it also holds the
              reset credits, which taproot does not record. */}
              {liveEntry && (columns.length === 0 || account.provider === 'codex') && (
                <LiveQuotaGrid entries={[liveEntry]} />
              )}
              <QuotaActions
                provider={account.provider}
                target={{ authIndex: account.authIndex, name }}
                refreshing={refresh.busy.has(account.authIndex)}
                refreshLocked={refresh.allRunning}
                onRefresh={(target) => void refresh.refreshOne(target)}
              />
            </div>
          </Section>
        )}

        {file && (
          <Section title={t('accounts.sheet.health')} headingLevel={3} frame="none">
            <div className={styles.section}>
              <div className={styles.requests}>
                <div className={styles.requestsHead}>
                  <span>{t('accounts.recent_requests')}</span>
                  <span className={styles.counts}>
                    <span data-live={successCount > 0 || undefined} data-kind="ok">
                      {t('stats.success')} {successCount}
                    </span>
                    <span data-live={failureCount > 0 || undefined} data-kind="fail">
                      {t('stats.failure')} {failureCount}
                    </span>
                  </span>
                </div>
                {statusData && <ProviderStatusBar statusData={statusData} styles={bar} />}
              </div>
              <AuthFileCooldownSection
                snapshot={file.cooldownSnapshot}
                resetting={cooldownResetting}
                resetDisabled={disableControls || statusUpdating || manualRefreshing}
                onReset={authIndex ? () => actions.handleCooldownReset(file) : undefined}
              />
              {row.cooldown.kind === 'blocked' ? (
                <p className={styles.blocked}>
                  {row.cooldown.until === null
                    ? t('accounts.sheet.blocked')
                    : t('accounts.sheet.blocked_until', {
                        time: formatMoment(row.cooldown.until, now, i18n.resolvedLanguage),
                      })}
                </p>
              ) : (
                !file.cooldownSnapshot?.records?.length && (
                  <p className={styles.muted}>{t('accounts.sheet.no_cooldown')}</p>
                )
              )}
            </div>
          </Section>
        )}

        {file && showModels && (
          <Collapsible
            look="text"
            keepMounted
            summary={t('auth_files.models_button')}
            onOpenChange={(opened) => {
              if (!opened) return;
              if (!models.modelsOpen || models.modelsFileName !== file.name) {
                void models.showModels(file);
              }
            }}
          >
            {models.modelsOpen && models.modelsFileName === file.name && (
              <AuthFileModelsList
                loading={models.modelsLoading}
                error={models.modelsError}
                models={models.modelsList}
                onCopyText={onCopyText}
              />
            )}
          </Collapsible>
        )}

        {file && !runtimeOnly && (
          <Section title={t('accounts.sheet.credential')} headingLevel={3} frame="none">
            <div className={styles.credentialActions}>
              {canManualRefresh && (
                <Button
                  icon={<IconRefresh size={14} />}
                  onClick={() => void actions.handleManualRefresh(file)}
                  busy={manualRefreshing}
                  disabled={disableControls || file.disabled || statusUpdating}
                >
                  {t('auth_files.manual_refresh_button')}
                </Button>
              )}
              <Button
                icon={<IconDownload size={14} />}
                onClick={() => void actions.handleDownload(file.name)}
                disabled={disableControls}
              >
                {t('auth_files.download_button')}
              </Button>
              <Button
                variant="danger"
                icon={<IconTrash size={14} />}
                onClick={() => void deleteAccount(file)}
                busy={actions.deleting === file.name}
                disabled={disableControls || manualRefreshing}
              >
                {t('auth_files.delete_button')}
              </Button>
            </div>
          </Section>
        )}

        {file && !runtimeOnly && (
          <Collapsible
            look="text"
            keepMounted
            summary={
              <>
                {t('accounts.sheet.advanced')}{' '}
                <span className={styles.hint}>{t('accounts.sheet.advanced_hint')}</span>
              </>
            }
            open={advancedOpen}
            onOpenChange={setAdvancedOpen}
          >
            {editing && editorState ? (
              <AuthFileDetailsForm
                disableControls={disableControls}
                editor={editorState}
                updatedText={editor.prefixProxyUpdatedText}
                onChange={editor.handlePrefixProxyChange}
              />
            ) : (
              <Button
                onClick={() => void editor.openPrefixProxyEditor(file)}
                disabled={disableControls}
              >
                {t('accounts.sheet.load_settings')}
              </Button>
            )}
          </Collapsible>
        )}
      </div>
    </Dialog>
  );
}
