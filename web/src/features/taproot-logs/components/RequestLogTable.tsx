import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  Badge,
  Button,
  CodeText,
  DataTable,
  Section,
  StatusLabel,
  type TableColumn,
} from 'pergola';
import { useEmailMask } from '@/hooks/useEmailMask';
import type { RequestLogMeta } from '@/services/api/taproot';
import {
  STATUS_TONE,
  formatBytes,
  formatDurationMs,
  shortSessionId,
  statusTone,
} from '../model/format';
import type { DetailState } from '../model/query';
import styles from './RequestLogTable.module.scss';

const DETAIL_STATE: DetailState = { fromList: true };

const rowKey = (row: RequestLogMeta) => `${row.requestId}-${row.timestamp}`;

const timeFormat = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

/** Opens a row, except one that is only waiting to be replaced: it is not of these filters. */
function RowLink({ to, children }: { to: string | null; children: ReactNode }) {
  return to === null ? (
    <span>{children}</span>
  ) : (
    <Link className="pg-cover" to={to} state={DETAIL_STATE}>
      {children}
    </Link>
  );
}

export function RequestLogTable({
  rows,
  detailHref,
  accountLabel,
  hasMore,
  loading,
  stale = false,
  error,
  onLoadMore,
}: {
  rows: RequestLogMeta[];
  detailHref: (requestId: string) => string;
  accountLabel: (authIndex: string) => string;
  hasMore: boolean;
  loading: boolean;
  /** The rows answer the filters before the ones above them. */
  stale?: boolean;
  /** Why the last page failed; while set, only the Retry button loads more. */
  error: string;
  onLoadMore: () => void;
}) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const sentinel = useRef<HTMLDivElement>(null);
  const loadMore = useRef(onLoadMore);
  useEffect(() => {
    loadMore.current = onLoadMore;
  }, [onLoadMore]);
  const autoLoad = hasMore && !error;

  // Loads the next page as the end of the list scrolls into view; the button stays for keyboards.
  // A new observer reports at once while the end is in view, so it is rebuilt only when a page
  // arrives or a failure clears, never for each attempt.
  useEffect(() => {
    const node = sentinel.current;
    if (!node || !autoLoad || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) loadMore.current();
      },
      { rootMargin: '400px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [autoLoad, rows.length]);

  const columns = useMemo(
    (): TableColumn<RequestLogMeta>[] => [
      {
        id: 'time',
        header: t('taproot_logs.columns.time'),
        width: '150px',
        card: { line: 2 },
        cell: (row) => (
          <time dateTime={row.timestamp}>{timeFormat.format(new Date(row.timestamp))}</time>
        ),
      },
      {
        id: 'status',
        header: t('taproot_logs.columns.status'),
        width: '72px',
        card: { line: 2, side: 'end' },
        cell: (row) => (
          <StatusLabel tone={STATUS_TONE[statusTone(row.status)]} look="pill" mono>
            {row.status}
          </StatusLabel>
        ),
      },
      {
        id: 'request',
        header: t('taproot_logs.columns.request'),
        width: '2fr',
        wrap: true,
        card: { line: 1, side: 'full' },
        cell: (row) => (
          <span className={styles.request}>
            <RowLink to={stale ? null : detailHref(row.requestId)}>
              <span className={styles.method}>{row.method}</span> {mask(row.path)}
            </RowLink>
            {row.streaming && <Badge outline>{t('taproot_logs.flags.stream')}</Badge>}
            {row.errorOnly && <Badge outline>{t('taproot_logs.flags.error_only')}</Badge>}
            {row.dropped && <Badge outline>{t('taproot_logs.flags.dropped')}</Badge>}
          </span>
        ),
      },
      {
        id: 'model',
        header: t('taproot_logs.columns.model'),
        width: '1.4fr',
        wrap: true,
        card: { line: 3, label: true },
        cell: (row) => row.model || '—',
      },
      {
        id: 'account',
        header: t('taproot_logs.columns.account'),
        width: '1.3fr',
        wrap: true,
        card: { line: 4, label: true },
        cell: (row) => (row.authIndex ? accountLabel(row.authIndex) : '—'),
      },
      {
        id: 'session',
        header: t('taproot_logs.columns.session'),
        width: '122px',
        card: { line: 5, label: true },
        cell: (row) =>
          row.sessionId ? (
            <span title={mask(row.sessionId)}>
              <CodeText muted overflow="nowrap">
                {shortSessionId(mask(row.sessionId))}
              </CodeText>
            </span>
          ) : (
            '—'
          ),
      },
      {
        id: 'duration',
        header: t('taproot_logs.columns.duration'),
        kind: 'number',
        width: '84px',
        card: { line: 6, label: true },
        cell: (row) => formatDurationMs(row.durationMs),
      },
      {
        id: 'size',
        header: t('taproot_logs.columns.size'),
        kind: 'number',
        width: '84px',
        card: { line: 6, side: 'end', label: true },
        cell: (row) => formatBytes(row.requestBytes + row.responseBytes),
      },
    ],
    [t, mask, accountLabel, detailHref, stale]
  );

  return (
    <Section
      aria-label={t('taproot_logs.tabs.requests')}
      className={styles.table}
      data-stale={stale || undefined}
    >
      <DataTable
        label={t('taproot_logs.tabs.requests')}
        columns={columns}
        rows={rows}
        rowKey={rowKey}
        presorted
        stale={stale}
        cardsBelow={720}
      />
      {/* How many there are, and where they go on, is about the filters before. */}
      <div ref={sentinel} className={styles.footer}>
        {stale ? null : hasMore ? (
          <>
            {error && (
              <span className={styles.error} role="alert">
                {mask(t('taproot_logs.list.load_more_failed', { message: error }))}
              </span>
            )}
            <Button size="sm" onClick={onLoadMore} busy={loading}>
              {t(error ? 'taproot_logs.list.retry' : 'taproot_logs.list.load_more')}
            </Button>
          </>
        ) : (
          <span>{t('taproot_logs.list.end', { count: rows.length })}</span>
        )}
      </div>
    </Section>
  );
}
