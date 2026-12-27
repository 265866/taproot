import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import {
  Badge,
  Button,
  Callout,
  CodeText,
  DataTable,
  EmptyState,
  IconDownload,
  IconPlus,
  Link,
  LinkButton,
  Page,
  Section,
  StatTile,
  StatTiles,
  TextField,
  type TableColumn,
} from 'pergola';
import { Dialog } from '@/components/common/Dialog';
import { usePageFrame } from '@/components/layout/pageFrame';
import { useEmailMask } from '@/hooks/useEmailMask';
import {
  REFRESH_CANCELLED,
  REFRESH_OK,
  refreshFailed,
  useHeaderRefresh,
} from '@/hooks/useHeaderRefresh';
import { formatBytes } from '@/features/taproot-logs/model/format';
import { orLost, UnclearAnswer, writeNotice } from '@/features/authFiles/answers';
import { isSettings, unreadable } from '@/features/taproot-settings/answers';
import { useLeftPage } from '@/features/taproot-settings/useLeftPage';
import { ROUTES } from '@/router/routes';
import {
  TaprootApiError,
  taprootApi,
  type Backup,
  type TaprootSettings,
} from '@/services/api/taproot';
import { useNotificationStore } from '@/stores';
import { getErrorMessage } from '@/utils/helpers';
import { createLoadSequence } from '@/utils/loadSequence';
import { useBackupRuns, type RestoreDone, type RestoreRun } from './backupRuns';
import {
  RESTART_PROBE_MS,
  confirmationMatches,
  isBackupList,
  isRestoreResult,
  isRestartWatchFinished,
  lockedOutKey,
  restartProbeFailure,
  restoreRefusal,
  startRestartWatch,
  stepRestartWatch,
  summarizeBackups,
  type RestartProbe,
  type RestoreRefusal,
} from './model/backups';
import { formatCreatedAt, serverZoneLabel } from './model/schedule';
import { NextBackup } from './NextBackup';
import styles from './TaprootBackupsPage.module.scss';

const backupKey = (backup: Backup) => backup.id;

/** Counts a probe for the restore it was sent for, and for no later one. */
const stepWatch = ({ result }: RestoreDone, probe: RestartProbe) =>
  useBackupRuns.setState(({ done }) =>
    done?.watch && done.result === result
      ? { done: { ...done, watch: stepRestartWatch(done.watch, probe) } }
      : {}
  );

const askRestore = (backup: Backup) =>
  useBackupRuns.setState(({ restore }) =>
    restore?.busy ? {} : { restore: { backup, busy: false, refusal: null } }
  );

/** Closes the question, unless its restore is running. */
const dropRestore = () =>
  useBackupRuns.setState(({ restore }) => (restore?.busy ? {} : { restore: null }));

/** With the page goes a question that was not answered. A refusal waits until it is closed by hand. */
const leaveRestore = () =>
  useBackupRuns.setState(({ restore }) =>
    restore && !restore.busy && !restore.refusal ? { restore: null } : {}
  );

export function TaprootBackupsPage() {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const frame = usePageFrame();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const [backups, setBackups] = useState<Backup[] | null>(null);
  const [error, setError] = useState('');
  const [settings, setSettings] = useState<TaprootSettings | null>(null);
  const { creating, restore, done, ended } = useBackupRuns();
  const [loads] = useState(createLoadSequence);
  const listed = useRef(false);

  const load = useCallback(async () => {
    const isCurrent = loads.start();
    const [list, schedule] = await Promise.allSettled([
      taprootApi.backups(),
      taprootApi.settings(),
    ]);
    if (!isCurrent()) return REFRESH_CANCELLED;
    // The schedule line is informational; the list still works without it.
    if (schedule.status === 'fulfilled' && isSettings(schedule.value)) setSettings(schedule.value);
    if (list.status === 'rejected') {
      setError(getErrorMessage(list.reason));
      return refreshFailed(list.reason);
    }
    if (!isBackupList(list.value?.backups)) {
      const error = unreadable(t);
      setError(error.message);
      return refreshFailed(error);
    }
    listed.current = true;
    setBackups(list.value.backups);
    setError('');
    return REFRESH_OK;
  }, [loads, t]);

  useEffect(() => {
    void load();
  }, [load, ended]);
  useHeaderRefresh(load);
  useEffect(() => leaveRestore, []);

  // After a restore that restarts the server, probe until it answers again.
  useEffect(() => {
    if (!done?.watch || isRestartWatchFinished(done.watch)) return;
    let timer = 0;
    let asked = false;
    const probe = () => {
      asked = true;
      taprootApi
        .backups()
        .then(() => {
          stepWatch(done, 'ok');
          // The restore may have replaced taproot.yaml and with it the schedule.
          void load();
        })
        .catch((err: unknown) => stepWatch(done, restartProbeFailure(err)));
    };
    // Nobody waits for it in a hidden tab, so it goes on once the tab is looked at again.
    const schedule = () => {
      window.clearTimeout(timer);
      // Every answer makes `done` anew, and the next probe with it.
      if (asked || document.visibilityState === 'hidden') return;
      timer = window.setTimeout(probe, RESTART_PROBE_MS);
    };
    schedule();
    document.addEventListener('visibilitychange', schedule);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', schedule);
    };
  }, [done, load]);

  const create = async () => {
    if (useBackupRuns.getState().creating) return;
    useBackupRuns.setState({ creating: true });
    loads.invalidate();
    let refused = false;
    try {
      const entry = await orLost(taprootApi.createBackup());
      if (typeof entry?.id !== 'string') throw new UnclearAnswer(t);
      showNotification(t('taproot_backups.created', { id: entry.id }), 'success');
    } catch (err: unknown) {
      showNotification(
        ...writeNotice(err, (message) => t('taproot_backups.create_failed', { message }))
      );
      refused = err instanceof TaprootApiError;
    } finally {
      // Without a refusal the backup may be there. After one the first read is still due when the
      // list was not here yet, because this made it stale.
      useBackupRuns.setState(({ ended }) => ({
        creating: false,
        ended: refused && listed.current ? ended : ended + 1,
      }));
    }
  };

  const columns = useMemo(
    (): TableColumn<Backup>[] => [
      {
        id: 'created',
        header: t('taproot_backups.columns.created'),
        width: '3fr',
        wrap: true,
        card: { line: 1 },
        cell: (backup) => (
          <span className={styles.created}>
            <span>{formatCreatedAt(backup.createdAt)}</span>
            <CodeText muted>{backup.id}</CodeText>
          </span>
        ),
      },
      {
        id: 'reason',
        header: t('taproot_backups.columns.reason'),
        width: '116px',
        card: { line: 2 },
        cell: (backup) => (
          <Badge
            outline={backup.reason === 'scheduled'}
            tone={backup.reason === 'pre-restore' ? 'warning' : undefined}
          >
            {t(`taproot_backups.reason.${backup.reason}`)}
          </Badge>
        ),
      },
      {
        id: 'size',
        header: t('taproot_backups.columns.size'),
        kind: 'number',
        width: '96px',
        card: { line: 3, label: true },
        cell: (backup) => formatBytes(backup.bytes),
      },
      {
        id: 'files',
        header: t('taproot_backups.columns.files'),
        kind: 'number',
        width: '64px',
        card: { line: 3, side: 'end', label: true },
        cell: (backup) => backup.files,
      },
      {
        id: 'actions',
        header: '',
        name: t('taproot_backups.columns.actions'),
        kind: 'actions',
        width: '204px',
        card: { line: 4, side: 'full' },
        cell: (backup) => (
          <>
            <LinkButton
              size="sm"
              icon={<IconDownload size={14} />}
              href={taprootApi.backupDownloadUrl(backup.id)}
              download
              aria-label={t('taproot_backups.download_label', { id: backup.id })}
            >
              {t('taproot_backups.download')}
            </LinkButton>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => askRestore(backup)}
              aria-label={t('taproot_backups.restore_label', { id: backup.id })}
            >
              {t('taproot_backups.restore')}
            </Button>
          </>
        ),
      },
    ],
    [t]
  );

  const totals = summarizeBackups(backups ?? []);
  const loading = backups === null && !error;

  return (
    <Page
      {...frame}
      heading={t('taproot_backups.title')}
      meta={t('taproot_backups.description')}
      actions={[
        {
          id: 'create',
          label: t('taproot_backups.create'),
          icon: <IconPlus />,
          primary: true,
          busy: creating,
          onSelect: () => void create(),
        },
      ]}
    >
      <StatTiles label={t('taproot_backups.summary_label')} columns={3}>
        <StatTile
          loading={loading}
          label={t('taproot_backups.count')}
          value={backups ? totals.count : null}
          note={backups ? formatBytes(totals.bytes) : null}
        />
        <StatTile
          loading={loading}
          label={t('taproot_backups.latest')}
          value={totals.newest ? formatCreatedAt(totals.newest.createdAt) : null}
          note={totals.newest ? t(`taproot_backups.reason.${totals.newest.reason}`) : null}
        />
        <StatTile
          label={t('taproot_backups.schedule')}
          value={
            !settings
              ? null
              : settings.backups.dailyAt === 'off'
                ? t('taproot_backups.schedule_off')
                : t('taproot_backups.schedule_daily', { time: settings.backups.dailyAt })
          }
          note={
            <span className={styles.schedule}>
              <span>
                {settings &&
                  t('taproot_backups.keep', {
                    count: settings.backups.keep,
                    zone: serverZoneLabel(settings.info),
                  })}{' '}
                <Link className={styles.link} href={ROUTES.settings}>
                  {t('taproot_backups.change_schedule')}
                </Link>
              </span>
              {settings?.backups.nextRunAt && (
                <NextBackup nextRunAt={settings.backups.nextRunAt} zone={settings.info} />
              )}
            </span>
          }
        />
      </StatTiles>

      {done && (
        <RestoreBanner run={done} onDismiss={() => useBackupRuns.setState({ done: null })} />
      )}
      {error && (
        <Callout tone="danger">
          {mask(t('taproot_backups.load_failed', { message: error }))}
        </Callout>
      )}

      {loading ? (
        <span className="pg-sr-only" role="status">
          {t('taproot_backups.loading')}
        </span>
      ) : null}
      {backups && backups.length === 0 ? (
        <EmptyState title={t('taproot_backups.empty_title')}>
          {t('taproot_backups.empty_description')}
        </EmptyState>
      ) : backups || loading ? (
        <Section aria-label={t('taproot_backups.title')}>
          <DataTable
            label={t('taproot_backups.title')}
            columns={columns}
            rows={backups ?? []}
            rowKey={backupKey}
            presorted
            cardsBelow={640}
            loading={loading}
          />
        </Section>
      ) : null}

      {restore && (
        <RestoreDialog key={restore.backup.id} run={restore} onStart={loads.invalidate} />
      )}
    </Page>
  );
}

function refusalMessage(refusal: RestoreRefusal, t: TFunction): string {
  switch (refusal.kind) {
    case 'would_lock_out':
      return t('taproot_backups.restore_lockout');
    case 'incompatible':
      return t('taproot_backups.restore_incompatible', { message: refusal.message });
    case 'restart_pending':
      return t('taproot_backups.restore_restart_pending');
    case 'unclear':
      return refusal.message;
    case 'other':
      return t('taproot_backups.restore_failed', { message: refusal.message });
  }
}

function RestoreDialog({
  run: { backup, busy, refusal },
  onStart,
}: {
  run: RestoreRun;
  /** A restore writes a pre-restore backup, so list reads already in flight are stale. */
  onStart: () => void;
}) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const inputId = useId();
  const [typed, setTyped] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const refusalRef = useRef<HTMLDivElement>(null);
  const ready = confirmationMatches(typed, backup.id);
  const left = useLeftPage();
  const showNotification = useNotificationStore((state) => state.showNotification);

  useEffect(() => {
    if (refusal) refusalRef.current?.focus();
  }, [refusal]);

  const lockoutAsked = refusal?.kind === 'would_lock_out';
  const restore = async () => {
    if (!ready || useBackupRuns.getState().restore?.busy !== false) return;
    useBackupRuns.setState({ restore: { backup, busy: true, refusal: null } });
    onStart();
    try {
      const result = await orLost(
        taprootApi.restoreBackup(backup.id, { allowLockout: lockoutAsked })
      );
      if (!isRestoreResult(result)) throw new UnclearAnswer(t);
      const restarts = result.restart === 'scheduled';
      useBackupRuns.setState(({ ended }) => ({
        restore: null,
        done: { backup, result, watch: restarts ? startRestartWatch() : null },
        // The list is read again once the server is back.
        ended: restarts ? ended : ended + 1,
      }));
    } catch (err: unknown) {
      // A restore can fail after it saved the pre-restore backup, so the list may have changed.
      const refusal = restoreRefusal(err);
      useBackupRuns.setState(({ done, ended }) => ({
        restore: { backup, busy: false, refusal },
        // An earlier success is not what happened last, unless its restart is why this was refused.
        done: refusal.kind === 'restart_pending' ? done : null,
        ended: ended + 1,
      }));
      // The question opens again with the page. Until then only a notice can say it.
      if (left.current) {
        showNotification(`${backup.id}: ${refusalMessage(refusal, t)}`, 'error');
      }
    }
  };

  const refusalText = refusal ? refusalMessage(refusal, t) : '';

  return (
    <Dialog
      open
      onClose={dropRestore}
      busy={busy}
      title={t('taproot_backups.restore_title')}
      initialFocus={inputRef}
      footer={
        <>
          <Button variant="ghost" onClick={dropRestore} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" onClick={() => void restore()} disabled={!ready} busy={busy}>
            {t(lockoutAsked ? 'taproot_backups.restore_anyway' : 'taproot_backups.restore_confirm')}
          </Button>
        </>
      }
    >
      <form
        className={styles.dialog}
        onSubmit={(event) => {
          event.preventDefault();
          void restore();
        }}
      >
        <p>{t('taproot_backups.restore_lead', { when: formatCreatedAt(backup.createdAt) })}</p>
        <ol className={styles.steps}>
          <li>{t('taproot_backups.restore_step_pre')}</li>
          <li>{t('taproot_backups.restore_step_files')}</li>
          <li>{t('taproot_backups.restore_step_db')}</li>
          <li>{t('taproot_backups.restore_step_restart')}</li>
        </ol>
        <label htmlFor={inputId} className={styles.confirm}>
          {t('taproot_backups.restore_type')} <CodeText selectAll>{backup.id}</CodeText>
        </label>
        <TextField
          ref={inputRef}
          id={inputId}
          mono
          value={typed}
          onValueChange={(value) => {
            setTyped(value);
            // "Restore anyway" answers the refusal for this backup only while the id still matches.
            if (lockoutAsked) {
              useBackupRuns.setState({ restore: { backup, busy: false, refusal: null } });
            }
          }}
          autoComplete="off"
          disabled={busy}
          invalid={typed !== '' && !ready}
        />
        {refusalText && (
          <Callout ref={refusalRef} tone="danger">
            {mask(refusalText)}
          </Callout>
        )}
      </form>
    </Dialog>
  );
}

function RestoreBanner({
  run: { backup, result, watch },
  onDismiss,
}: {
  run: RestoreDone;
  onDismiss: () => void;
}) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const phase = !watch || watch.phase === 'down' ? 'waiting' : watch.phase;
  const restartText =
    result.restart === 'manual'
      ? t('taproot_backups.restart_manual')
      : phase === 'locked_out'
        ? t(`taproot_backups.${lockedOutKey(watch?.refusal ?? null)}`, {
            host: window.location.host,
            message: watch?.refusal?.message ?? '',
          })
        : t(`taproot_backups.restart_${phase}`);
  const needsYou = result.restart === 'manual' || phase === 'locked_out' || phase === 'gave_up';
  return (
    <Callout
      tone={needsYou ? 'warning' : 'ok'}
      announce="soon"
      title={t('taproot_backups.restored')}
      onDismiss={onDismiss}
    >
      <p>
        {t('taproot_backups.restored_from', {
          when: formatCreatedAt(backup.createdAt),
        })}{' '}
        <CodeText>{backup.id}</CodeText>
      </p>
      <p>{mask(result.message)}</p>
      <p>
        {t('taproot_backups.pre_restore_saved')} <CodeText>{result.preRestoreBackupId}</CodeText>
      </p>
      <p>{mask(restartText)}</p>
    </Callout>
  );
}
