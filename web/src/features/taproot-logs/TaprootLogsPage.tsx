import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Callout, EmptyState, Page, Section, Tabs } from 'pergola';
import { usePageFrame } from '@/components/layout/pageFrame';
import { useEmailMask } from '@/hooks/useEmailMask';
import { REFRESH_STARTED, useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { taprootApi, type TaprootAccount } from '@/services/api/taproot';
import { ROUTES } from '@/router/routes';
import { AppLogsPanel } from './appLogs/AppLogsPanel';
import { RequestLogDetail } from './components/RequestLogDetail';
import { RequestLogFilters } from './components/RequestLogFilters';
import { RequestLogTable } from './components/RequestLogTable';
import { StorageStats } from './components/StorageStats';
import { useRequestLogs } from './hooks/useRequestLogs';
import {
  encodePlainValues,
  parseQuery,
  writeQuery,
  type DetailState,
  type RequestLogQuery,
} from './model/query';
import styles from './TaprootLogsPage.module.scss';

/** The page draws Pergola's `Page` itself; see `MainRoutes`. */
export const drawsFrame = true;

type Tab = 'requests' | 'app';
const TABS = ['requests', 'app'] as const;

/**
 * Request logs (`#/request-logs`, deep links `?requestId=<id>` and the filter params) with the
 * application log tail as a second tab (`?tab=app`).
 */
export function TaprootLogsPage() {
  const { t } = useTranslation();
  const frame = usePageFrame();
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get('tab') === 'app' ? 'app' : 'requests';

  // Filters stay in the URL across tabs, so switching back finds the list as it was.
  const selectTab = (next: Tab) => {
    const updated = new URLSearchParams(params);
    if (next === 'app') updated.set('tab', 'app');
    else updated.delete('tab');
    setParams(updated);
  };

  return (
    <Page {...frame} heading={t('taproot_logs.title')} meta={t('taproot_logs.description')}>
      <Tabs
        label={t('taproot_logs.title')}
        tabs={TABS.map((value) => ({ id: value, label: t(`taproot_logs.tabs.${value}`) }))}
        current={tab}
        onChange={(next) => selectTab(next as Tab)}
      >
        {tab === 'app' ? (
          <AppLogsPanel />
        ) : (
          <RequestLogsView params={params} setParams={setParams} />
        )}
      </Tabs>
    </Page>
  );
}

function RequestLogsView({
  params,
  setParams,
}: {
  params: URLSearchParams;
  setParams: ReturnType<typeof useSearchParams>[1];
}) {
  const { t } = useTranslation();
  const requestId = params.get('requestId')?.trim() || null;
  // Opening a detail changes the URL but not the filters; keep the query identity stable so the
  // loaded pages survive the round trip.
  const queryKey = JSON.stringify(parseQuery(params));
  const query = useMemo<RequestLogQuery>(() => JSON.parse(queryKey) as RequestLogQuery, [queryKey]);
  const logs = useRequestLogs(query, !requestId);
  const { mask } = useEmailMask();
  const [statsKey, setStatsKey] = useState(0);
  const [accounts, setAccounts] = useState<TaprootAccount[]>([]);
  const lastOpened = useRef<string | null>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const openedFromList = (location.state as DetailState | null)?.fromList === true;

  useEffect(() => {
    const encoded = encodePlainValues(params);
    if (encoded) setParams(encoded, { replace: true });
  }, [params, setParams]);

  useEffect(() => {
    let cancelled = false;
    taprootApi
      .accounts()
      .then((res) => {
        if (!cancelled) setAccounts(res.accounts);
      })
      .catch(() => {
        // Labels are a nicety; rows fall back to the auth index.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const labels = useMemo(() => {
    const map = new Map<string, string>();
    for (const account of accounts) {
      map.set(account.authIndex, account.label || account.email || account.authIndex);
    }
    return map;
  }, [accounts]);
  const accountLabel = useCallback(
    (authIndex: string) => mask(labels.get(authIndex) ?? authIndex),
    [labels, mask]
  );
  const accountOptions = useMemo(
    () =>
      accounts.map((account) => ({
        value: account.authIndex,
        label: `${account.label || account.email || account.authIndex} · ${account.provider}`,
      })),
    [accounts]
  );
  const models = useMemo(
    () => [...new Set(logs.rows.map((row) => row.model).filter((m): m is string => !!m))].sort(),
    [logs.rows]
  );

  const { reload } = logs;
  const refresh = useCallback(async () => {
    reload();
    setStatsKey((key) => key + 1);
    return REFRESH_STARTED;
  }, [reload]);
  useHeaderRefresh(requestId ? null : refresh);

  const setQuery = (next: RequestLogQuery) => {
    const updated = writeQuery(params, next);
    updated.delete('requestId');
    setParams(updated, { replace: true });
  };

  const detailHref = useCallback(
    (id: string) => {
      const next = new URLSearchParams(params);
      next.set('requestId', id);
      return `${ROUTES.requestLogs}?${next.toString()}`;
    },
    [params]
  );

  // A detail opened from the list closes by going back, so the browser's Back does not reopen it.
  const closeDetail = () => {
    if (openedFromList) {
      navigate(-1);
      return;
    }
    const next = new URLSearchParams(params);
    next.delete('requestId');
    setParams(next, { replace: true });
  };

  const showSession = (sessionId: string) => {
    const next = writeQuery(params, { ...query, sessionId });
    next.delete('requestId');
    setParams(next);
  };

  // Move focus with the view: into the detail when it opens, back to its row when it closes.
  useEffect(() => {
    if (requestId) {
      lastOpened.current = requestId;
      detailRef.current?.focus({ preventScroll: false });
      detailRef.current?.scrollIntoView({ block: 'start' });
      return;
    }
    const opened = lastOpened.current;
    if (!opened) return;
    lastOpened.current = null;
    const link = document.querySelector<HTMLAnchorElement>(
      `a[href$="requestId=${CSS.escape(encodeURIComponent(opened))}"]`
    );
    link?.focus();
  }, [requestId]);

  if (requestId) {
    return (
      <div ref={detailRef} tabIndex={-1} className={styles.detail}>
        <RequestLogDetail
          key={requestId}
          requestId={requestId}
          accountLabel={accountLabel}
          onBack={closeDetail}
          onShowSession={showSession}
        />
      </div>
    );
  }

  return (
    <div className={styles.stack}>
      <StorageStats reloadKey={statsKey} />
      <RequestLogFilters
        query={query}
        onChange={setQuery}
        accounts={accountOptions}
        models={models}
      />
      {logs.error && (
        <Callout
          tone="danger"
          action={
            <Button size="sm" onClick={logs.reload} busy={logs.loading}>
              {t('taproot_logs.list.retry')}
            </Button>
          }
        >
          {mask(t('taproot_logs.list.load_failed', { message: logs.error }))}
        </Callout>
      )}
      {!logs.loaded || (logs.stale && logs.rows.length === 0) ? (
        <>
          <span className="visually-hidden" role="status">
            {t('taproot_logs.list.loading')}
          </span>
          <Section aria-label={t('taproot_logs.tabs.requests')} loading />
        </>
      ) : logs.rows.length === 0 ? (
        !logs.error && (
          <EmptyState kind="no-match" title={t('taproot_logs.list.empty_title')}>
            {t('taproot_logs.list.empty_description')}
          </EmptyState>
        )
      ) : (
        <div aria-busy={logs.loading}>
          <RequestLogTable
            rows={logs.rows}
            detailHref={detailHref}
            accountLabel={accountLabel}
            hasMore={!!logs.nextCursor && !logs.stale}
            loading={logs.loading}
            stale={logs.stale}
            error={logs.moreError}
            onLoadMore={logs.loadMore}
          />
        </div>
      )}
    </div>
  );
}
