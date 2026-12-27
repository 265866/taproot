import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Button,
  CodeText,
  DataTable,
  EmptyState,
  LoadMore,
  Section,
  StatTile,
  StatTiles,
  StatusLabel,
  Switch,
  type TableColumn,
} from 'pergola';
import { useEmailMask } from '@/hooks/useEmailMask';
import { taprootApi, type UsageSession } from '@/services/api/taproot';
import {
  affinityStats,
  sessionDurationMs,
  sessionLabel,
  sessionRequestsLabel,
  type AffinityStats,
} from '../logic/sessions';
import {
  DASH,
  formatDateTime,
  formatDuration,
  formatRatio,
  formatTokens,
  formatUSD,
} from '../logic/format';
import { cacheWriteShare } from '../logic/totals';
import type { TimeWindow } from '../logic/range';
import { toIso } from '../logic/range';
import { CONTENT } from './columns';
import { LoadingBar } from './LoadingBar';
import { LoadError } from './QueryError';
import styles from '../Usage.module.scss';
import tableLink from '../tableLink.module.scss';

const PAGE_SIZE = 100;

interface Props {
  window: TimeWindow;
  refreshKey: number;
  accountLabel: (authIndex: string) => string;
  onViewRequests: (sessionId: string) => void;
}

interface Loaded {
  key: string;
  sessions: UsageSession[];
  nextCursor: string | null;
}

const sessionKey = (session: UsageSession) => session.sessionId;

export function SessionsView({ window, refreshKey, accountLabel, onViewRequests }: Props) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const rangeKey = `${window.fromMs}-${window.toMs}-${refreshKey}`;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [fetching, setFetching] = useState(false);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [onlySwitched, setOnlySwitched] = useState(false);
  const currentKey = useRef(rangeKey);

  const fetchPage = useCallback(
    async (cursor: string | null, key: string, previous: UsageSession[]) => {
      setFetching(true);
      setFailure(null);
      try {
        const page = await taprootApi.usageSessions({
          from: toIso(window.fromMs),
          to: toIso(window.toMs),
          limit: PAGE_SIZE,
          cursor: cursor ?? undefined,
        });
        // Drop a page that arrives after the range changed.
        if (currentKey.current !== key) return;
        setLoaded({ key, sessions: [...previous, ...page.sessions], nextCursor: page.nextCursor });
      } catch (err) {
        if (currentKey.current === key) {
          setFailure({ key, message: err instanceof Error ? err.message : String(err) });
        }
      } finally {
        if (currentKey.current === key) setFetching(false);
      }
    },
    [window.fromMs, window.toMs]
  );

  useEffect(() => {
    currentKey.current = rangeKey;
    setLoaded(null);
    void fetchPage(null, rangeKey, []);
  }, [fetchPage, rangeKey]);

  const current = loaded?.key === rangeKey ? loaded : null;
  const sessions = useMemo(() => current?.sessions ?? [], [current]);
  const nextCursor = current?.nextCursor ?? null;
  const error = failure?.key === rangeKey ? failure.message : null;
  // Until the first page of this range lands, the range has no answer yet, not an empty one.
  const loading = fetching || (current === null && error === null);
  const stats = useMemo(() => affinityStats(sessions), [sessions]);
  const visible = useMemo(
    () => (onlySwitched ? sessions.filter((s) => s.accountSwitches > 0) : sessions),
    [onlySwitched, sessions]
  );
  // A failed "Load more" retries from where it stopped, keeping the pages already loaded.
  const retry = () =>
    current ? fetchPage(current.nextCursor, rangeKey, sessions) : fetchPage(null, rangeKey, []);

  const columns = useMemo(
    (): TableColumn<UsageSession>[] => [
      {
        id: 'session',
        width: '1fr',
        header: t('taproot_usage.sessions.session'),
        cell: (s) => (
          <Button
            variant="link"
            className={tableLink.link}
            size="sm"
            onClick={() => onViewRequests(s.sessionId)}
            title={mask(s.sessionId)}
            aria-label={t('taproot_usage.sessions.view_requests', { id: mask(s.sessionId) })}
          >
            <CodeText overflow="nowrap">{sessionLabel(mask(s.sessionId))}</CodeText>
          </Button>
        ),
      },
      {
        id: 'last',
        width: CONTENT,
        header: t('taproot_usage.sessions.last'),
        cell: (s) => formatDateTime(s.lastAt),
      },
      {
        id: 'duration',
        width: CONTENT,
        header: t('taproot_usage.sessions.duration'),
        kind: 'number',
        cell: (s) => formatDuration(sessionDurationMs(s)),
      },
      {
        id: 'requests',
        width: CONTENT,
        header: t('taproot_usage.sessions.requests'),
        kind: 'number',
        cell: (s) => sessionRequestsLabel(s),
      },
      {
        id: 'accounts',
        header: t('taproot_usage.sessions.accounts'),
        width: 'max(150px, 17cqi)',
        wrap: true,
        cell: (s) => s.accounts.map(accountLabel).join(', ') || DASH,
      },
      {
        id: 'switches',
        width: CONTENT,
        header: t('taproot_usage.sessions.switches'),
        kind: 'number',
        cell: (s) =>
          s.accountSwitches > 0 ? (
            <StatusLabel tone="warning">
              {t('taproot_usage.sessions.switched_badge', { count: s.accountSwitches })}
            </StatusLabel>
          ) : (
            <span className={styles.muted}>0</span>
          ),
      },
      {
        id: 'models',
        header: t('taproot_usage.sessions.models'),
        width: 'max(150px, 17cqi)',
        wrap: true,
        cell: (s) => s.models.join(', ') || DASH,
      },
      {
        id: 'cost',
        width: CONTENT,
        header: t('taproot_usage.sessions.cost'),
        kind: 'number',
        cell: (s) => formatUSD(s.totals.costUSD),
      },
      {
        id: 'cache_read',
        width: CONTENT,
        header: t('taproot_usage.sessions.cache_read'),
        kind: 'number',
        cell: (s) => formatTokens(s.totals.cacheReadTokens),
      },
      {
        id: 'cache_write',
        width: CONTENT,
        header: t('taproot_usage.sessions.cache_write'),
        kind: 'number',
        cell: (s) => (
          <>
            {formatTokens(s.totals.cacheWriteTokens)}{' '}
            <span className={styles.muted}>({formatRatio(cacheWriteShare(s.totals))})</span>
          </>
        ),
      },
    ],
    [t, mask, accountLabel, onViewRequests]
  );

  return (
    <>
      <AffinityPanel stats={stats} loadedCount={sessions.length} hasMore={nextCursor !== null} />

      {error ? <LoadError message={error} onRetry={() => void retry()} /> : null}
      {loading && sessions.length === 0 ? <LoadingBar /> : null}
      <Section
        title={t('taproot_usage.sessions.title')}
        action={
          <Switch
            size="sm"
            labelSide="start"
            checked={onlySwitched}
            onChange={setOnlySwitched}
            label={t('taproot_usage.sessions.only_switched')}
          />
        }
      >
        {!loading && visible.length === 0 && !error ? (
          <EmptyState
            look="line"
            title={
              onlySwitched && sessions.length > 0
                ? t(
                    nextCursor
                      ? 'taproot_usage.sessions.empty_switched_partial'
                      : 'taproot_usage.sessions.empty_switched',
                    { count: sessions.length }
                  )
                : t('taproot_usage.sessions.empty')
            }
          />
        ) : null}
        {visible.length > 0 ? (
          <DataTable
            label={t('taproot_usage.sessions.title')}
            columns={columns}
            rows={visible}
            rowKey={sessionKey}
            presorted
            cardsBelow={false}
          />
        ) : null}
        {nextCursor ? (
          <LoadMore
            note={t('taproot_usage.sessions.switched_of', {
              switched: stats.switched.sessions.toLocaleString(),
              total: sessions.length.toLocaleString(),
            })}
            label={t('taproot_usage.sessions.load_more')}
            busy={loading}
            onMore={() => void fetchPage(nextCursor, rangeKey, sessions)}
          />
        ) : null}
      </Section>
      {visible.some((s) => s.truncated) ? (
        <p className={styles.note}>{t('taproot_usage.sessions.truncated_note')}</p>
      ) : null}
    </>
  );
}

/**
 * Session-affinity KPIs. They cover only the sessions loaded so far, so the panel says so and
 * whether the range holds more.
 */
export function AffinityPanel({
  stats,
  loadedCount,
  hasMore,
}: {
  stats: AffinityStats;
  loadedCount: number;
  hasMore: boolean;
}) {
  const { t } = useTranslation();
  return (
    <Section
      title={t('taproot_usage.sessions.affinity_title')}
      caption={
        <>
          {t('taproot_usage.sessions.desc')}
          {loadedCount > 0
            ? ` ${t(
                hasMore
                  ? 'taproot_usage.sessions.scope_partial'
                  : 'taproot_usage.sessions.scope_all',
                { count: loadedCount }
              )}`
            : null}
        </>
      }
      frame="none"
    >
      <StatTiles label={t('taproot_usage.sessions.affinity_title')}>
        <StatTile
          label={t('taproot_usage.sessions.switched_sessions')}
          value={stats.switched.sessions.toLocaleString()}
          note={t('taproot_usage.sessions.switched_of', {
            switched: stats.switched.sessions.toLocaleString(),
            total: loadedCount.toLocaleString(),
          })}
        />
        <StatTile
          label={t('taproot_usage.sessions.write_share_switched')}
          value={formatRatio(stats.switched.cacheWriteShare)}
        />
        <StatTile
          label={t('taproot_usage.sessions.write_share_stable')}
          value={formatRatio(stats.stable.cacheWriteShare)}
        />
        <StatTile
          label={t('taproot_usage.sessions.excess_writes')}
          value={
            stats.excessCacheWriteTokens === null
              ? DASH
              : formatTokens(stats.excessCacheWriteTokens)
          }
          note={t('taproot_usage.sessions.excess_hint')}
        />
      </StatTiles>
    </Section>
  );
}
