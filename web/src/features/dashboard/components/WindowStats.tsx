import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { SegmentedControl, StatTile, StatTiles } from 'pergola';
import type { Read, WindowSummary } from '../hooks/useDashboardData';
import { formatCost, formatCount, formatLatency, formatShare } from '../model/format';
import { failedTone } from '../model/views';
import {
  DASHBOARD_WINDOWS,
  browserTimeZone,
  rangeCaption,
  type DashboardWindow,
} from '../model/window';
import styles from './Main.module.scss';

const captionText = ({ key, values }: ReturnType<typeof rangeCaption>, t: TFunction) =>
  t(key, values ?? {});

export function WindowControl({
  value,
  onChange,
  summary,
}: {
  value: DashboardWindow;
  onChange: (value: DashboardWindow) => void;
  summary: Read<WindowSummary>;
}) {
  const { t } = useTranslation();
  const shown = summary.data?.range.window === value ? summary.data : null;
  // The last good numbers, kept through a failed read; the chart below shows the error and Retry.
  const stale = summary.data !== null && summary.error !== null;
  return (
    <div className={styles.window}>
      <SegmentedControl
        size="sm"
        label={t('dashboard.window.label')}
        value={value}
        onChange={onChange}
        options={DASHBOARD_WINDOWS.map((w) => ({
          value: w,
          label: t(`dashboard.window.long_${w}`),
          content: t(`dashboard.window.short_${w}`),
        }))}
      />
      <span className={styles.range}>
        {shown
          ? captionText(
              rangeCaption(shown.range, shown.summary.firstRequestAt, browserTimeZone()),
              t
            )
          : ' '}
      </span>
      {stale ? <span className={styles.stale}>{t('console.stale')}</span> : null}
    </div>
  );
}

export function WindowTiles({ summary }: { summary: Read<WindowSummary> }) {
  const { t } = useTranslation();
  const totals = summary.data?.summary.totals ?? null;
  const loading = !totals && !summary.error;
  const unread = t('dashboard.stats.unread');
  const latency = totals ? formatLatency(totals.medianLatencyMs) : null;
  const ttft = totals ? formatLatency(totals.medianTtftMs) : null;
  const unpriced = totals?.unpricedModels ?? [];

  return (
    <StatTiles label={t('dashboard.stats.label')}>
      <StatTile
        loading={loading}
        label={t('dashboard.stats.requests')}
        value={totals ? formatCount(totals.requests) : null}
        note={totals ? t('dashboard.stats.retries', { count: totals.retries }) : unread}
      />
      <StatTile
        loading={loading}
        label={t('dashboard.stats.failed')}
        value={totals ? formatCount(totals.failed) : null}
        tone={totals ? failedTone(totals) : undefined}
        note={
          !totals
            ? unread
            : totals.requests > 0
              ? t('dashboard.stats.failed_share', { share: formatShare(totals.failureRate) })
              : t('dashboard.stats.no_requests')
        }
      />
      <StatTile
        loading={loading}
        label={t('dashboard.stats.latency')}
        value={latency}
        note={
          !totals
            ? unread
            : ttft
              ? t('dashboard.stats.first_token', { value: ttft })
              : t('dashboard.stats.no_first_token')
        }
      />
      <StatTile
        loading={loading}
        label={t('dashboard.stats.cost')}
        value={totals ? formatCost(totals.costUSD) : null}
        note={
          !totals ? (
            unread
          ) : unpriced.length > 0 ? (
            <details className={styles.unpriced}>
              <summary>{t('dashboard.stats.unpriced', { count: unpriced.length })}</summary>
              {t('dashboard.stats.unpriced_list', { models: unpriced.join(', ') })}
            </details>
          ) : (
            t('dashboard.stats.not_a_bill')
          )
        }
      />
    </StatTiles>
  );
}
