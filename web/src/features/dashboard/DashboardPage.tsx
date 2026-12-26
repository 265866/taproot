import { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Callout, Page, RAIL_QUERY, RightRail } from 'pergola';
import { TaprootMark } from '@/components/common/TaprootMark';
import { usePageFrame } from '@/components/layout/pageFrame';
import { useEmailMask } from '@/hooks/useEmailMask';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { usePageFreshness } from '@/hooks/usePageFreshness';
import { useConfigStore } from '@/stores';
import { refreshAttention } from '@/stores/useAttentionFeed';
import { POLL_INTERVAL_MS } from '@/utils/pollWhileVisible';
import type { Attention } from '@/services/api/taprootStatus';
import {
  quietRead,
  sharedError,
  useDashboardData,
  windowSummary,
  type DashboardReads,
  type Read,
} from './hooks/useDashboardData';
import {
  addressHint,
  devicesApproved,
  hasAccounts,
  proxyBaseUrl,
  showFirstRun,
} from './model/firstRun';
import { FirstRun } from './components/FirstRun';
import { RecentFailures, TopLists } from './components/Lists';
import { NeedsYou } from './components/NeedsYou';
import { Pools } from './components/Pools';
import { TrafficChart } from './components/TrafficChart';
import { Verdict } from './components/Verdict';
import { WindowControl, WindowTiles } from './components/WindowStats';
import styles from './components/Main.module.scss';
import type { DashboardWindow } from './model/window';

/** The page draws Pergola's `Page` itself; see `MainRoutes`. */
export const drawsFrame = true;

/**
 * The home page: "is everything OK, and what needs me?" The main column follows the chosen
 * window; the rail (Needs you and Pools) and the verdict are always right now.
 */
export function DashboardPage() {
  const { connected, timeWindow, setWindow, reads, attention, load, refresh, reloadAfterAction } =
    useDashboardData();
  const loggingToFile = useConfigStore((state) => state.config?.loggingToFile ?? null);
  const fetchConfig = useConfigStore((state) => state.fetchConfig);

  useHeaderRefresh(refresh, connected);
  usePageFreshness(reads.updatedAt, POLL_INTERVAL_MS);

  useEffect(() => {
    if (connected) void fetchConfig().catch(() => undefined);
  }, [connected, fetchConfig]);

  const [baseUrl, hint] = useMemo(
    () =>
      typeof window === 'undefined'
        ? ['', null]
        : [proxyBaseUrl(window.location), addressHint(window.location)],
    []
  );

  return (
    <DashboardView
      timeWindow={timeWindow}
      setWindow={setWindow}
      reads={reads}
      attention={attention}
      loggingToFile={loggingToFile}
      railBeside={useMediaQuery(RAIL_QUERY)}
      baseUrl={baseUrl}
      hint={hint}
      onRetry={() => void load()}
      onChanged={() => void reloadAfterAction()}
    />
  );
}

export interface DashboardViewProps {
  timeWindow: DashboardWindow;
  setWindow: (window: DashboardWindow) => void;
  reads: DashboardReads;
  attention: Read<Attention>;
  loggingToFile: boolean | null;
  /** The window is wide enough for the rail to stand beside the page. */
  railBeside: boolean;
  baseUrl: string;
  hint: ReturnType<typeof addressHint>;
  onRetry: () => void;
  onChanged: () => void;
}

/**
 * The page for a set of reads. In a narrow window Pergola puts the rail right under the headline. On
 * first run the rail's empty Needs you and pools would push the checklist off a phone's screen, so
 * there they follow the checklist instead. When every read fails with the same error, the page says
 * it once, with the one Retry: a section with data keeps it, marked stale, and one without says
 * quietly that nothing loaded.
 */
export function DashboardView({
  timeWindow,
  setWindow,
  reads: given,
  attention: givenAttention,
  loggingToFile,
  railBeside,
  baseUrl,
  hint,
  onRetry: retry,
  onChanged,
}: DashboardViewProps) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const frame = usePageFrame();
  const nowMs = given.checkedAt ?? 0;
  const pageError = sharedError([
    given.status.error,
    given.pools.error,
    given.summary.error,
    given.failures.error,
    givenAttention.error,
  ]);
  const quiet = <R extends Read<unknown>>(read: R): R =>
    pageError !== null ? quietRead(read) : read;
  const reads: DashboardReads = {
    ...given,
    status: quiet(given.status),
    pools: quiet(given.pools),
    summary: quiet(given.summary),
    failures: quiet(given.failures),
  };
  const attention = quiet(givenAttention);
  const anyHeld = [reads.status, reads.pools, reads.summary, reads.failures, attention].some(
    (read) => read.data !== null
  );
  const summary = windowSummary(reads.summary, timeWindow);
  const retryAttention = () => void refreshAttention();
  const retryAll = () => {
    retry();
    retryAttention();
  };

  const pools = reads.pools.data;
  const anyRequest = reads.anyRequest.data;
  const firstRun =
    pools !== null && anyRequest !== null
      ? showFirstRun({ hasAccount: hasAccounts(pools), hasClientRequest: anyRequest })
      : false;

  const rail = (
    <RightRail label={t('dashboard.rail_label')}>
      <NeedsYou
        attention={attention}
        firstRun={firstRun}
        loggingToFile={loggingToFile}
        onRetry={retryAttention}
        onChanged={onChanged}
      />
      <Pools pools={reads.pools} nowMs={nowMs} onRetry={retry} />
    </RightRail>
  );
  const railAfter = firstRun && !railBeside;

  return (
    <Page
      {...frame}
      // Until the first read ends, the strip says that it is loading. When only some of the page
      // could be read, no stamp is true of all of it.
      updatedAt={given.updatedAt ?? (given.checkedAt !== null && anyHeld ? undefined : null)}
      refreshing={frame.refreshing || given.checkedAt === null}
      headline={firstRun ? undefined : <Verdict status={reads.status} onRetry={retry} />}
      heading={t('dashboard.setup.title')}
      icon={<TaprootMark className={styles.setupMark} />}
      meta={t('dashboard.setup.lede')}
      notice={
        pageError === null ? undefined : (
          <Callout
            tone="danger"
            action={
              <Button size="sm" onClick={retryAll}>
                {t('console.retry')}
              </Button>
            }
          >
            {mask(
              t(anyHeld ? 'dashboard.page_error' : 'dashboard.page_error_nothing', {
                message: pageError,
              })
            )}
          </Callout>
        )
      }
      rail={railAfter ? undefined : rail}
    >
      {firstRun && pools && anyRequest !== null ? (
        <>
          <FirstRun
            baseUrl={baseUrl}
            hint={hint}
            guardOff={reads.access.data?.enabled === false}
            facts={{
              hasAccount: hasAccounts(pools),
              hasClientRequest: anyRequest,
              devicesApproved: reads.access.data ? devicesApproved(reads.access.data) : false,
            }}
          />
          {railAfter ? rail : null}
        </>
      ) : (
        <>
          <WindowControl value={timeWindow} onChange={setWindow} summary={summary} />
          <WindowTiles summary={summary} />
          <TrafficChart summary={summary} onRetry={retry} />
          <RecentFailures
            failures={reads.failures}
            summary={summary}
            timeWindow={timeWindow}
            nowMs={nowMs}
            onRetry={retry}
          />
          <TopLists summary={summary} timeWindow={timeWindow} onRetry={retry} />
        </>
      )}
    </Page>
  );
}
