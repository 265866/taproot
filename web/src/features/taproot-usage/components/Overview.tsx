import { memo, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { EmptyState, Section } from 'pergola';
import type { UsageGroupBy, UsageSummary } from '@/services/api/taproot';
import {
  OTHER_GROUP,
  breakdownRows,
  chooseSeries,
  costRows,
  latencyRows,
  rankGroups,
  requestRows,
  tokenRows,
} from '../logic/summary';
import { groupColors } from '../logic/viz';
import { GROUP_BYS } from '../hooks/useUsageParams';
import { ChoiceButton } from './ChoiceButton';
import { KpiTiles } from './KpiTiles';
import { BreakdownTable } from './BreakdownTable';
import { CostChart, PercentileChart, RequestsChart, TokenMultiples, type TimeAxis } from './Charts';
import styles from '../Usage.module.scss';

interface Props {
  summary: UsageSummary;
  byProvider: UsageSummary | null;
  groupBy: UsageGroupBy;
  axis: TimeAxis;
  accountOrder: readonly string[];
  labelFor: (key: string) => string;
  onViewRequests?: (key: string) => void;
  /**
   * The chosen grouping, which leads the data on screen while a new one loads, and its setter: the
   * cost chart's Group by menu, which regroups the whole Overview. Phones choose it in the Options
   * sheet instead.
   */
  stackBy?: { value: UsageGroupBy; onChange: (group: UsageGroupBy) => void };
}

function OverviewView({
  summary,
  byProvider,
  groupBy,
  axis,
  accountOrder,
  labelFor,
  onViewRequests,
  stackBy,
}: Props) {
  const { t } = useTranslation();
  const ranked = useMemo(() => rankGroups(summary), [summary]);
  const series = useMemo(() => chooseSeries(ranked), [ranked]);
  const colors = useMemo(
    () =>
      groupColors(
        groupBy,
        series.map((s) => s.key),
        accountOrder
      ),
    [series, groupBy, accountOrder]
  );
  const costEntries = useMemo(
    () =>
      series.map((s) => ({
        id: s.id,
        label: s.key === OTHER_GROUP ? t('taproot_usage.other_group') : labelFor(s.key),
        color: colors.get(s.key) ?? 'var(--pg-series-other)',
      })),
    [series, colors, labelFor, t]
  );
  const cost = useMemo(() => costRows(summary, series), [summary, series]);
  const tokens = useMemo(() => tokenRows(summary), [summary]);
  const requests = useMemo(() => requestRows(summary), [summary]);
  const latency = useMemo(
    () => (byProvider ? latencyRows(byProvider, 'latency') : null),
    [byProvider]
  );
  const ttft = useMemo(() => (byProvider ? latencyRows(byProvider, 'ttft') : null), [byProvider]);
  const breakdown = useMemo(() => breakdownRows(ranked), [ranked]);
  const otherColor = series.some((s) => s.key === OTHER_GROUP) ? 'var(--pg-series-other)' : null;

  const empty = summary.totals.requests === 0;

  return (
    <>
      <KpiTiles totals={summary.totals} />

      <Section
        title={t('taproot_usage.charts.cost_title')}
        caption={t('taproot_usage.charts.cost_desc', {
          group: t(`taproot_usage.group.${groupBy}`).toLowerCase(),
        })}
        action={
          stackBy ? (
            <ChoiceButton<UsageGroupBy>
              align="end"
              label={t('taproot_usage.group.group_by')}
              prefix={t('taproot_usage.group.group_by')}
              heading={t('taproot_usage.group.group_by')}
              value={stackBy.value}
              onChange={stackBy.onChange}
              options={GROUP_BYS.map((group) => ({
                value: group,
                label: t(`taproot_usage.group.${group}`),
              }))}
            />
          ) : undefined
        }
        frame="padded"
      >
        {empty ? (
          <EmptyState look="line" title={t('taproot_usage.charts.no_data')} />
        ) : (
          <CostChart rows={cost} entries={costEntries} axis={axis} />
        )}
      </Section>

      {empty ? null : (
        <>
          <div className={styles.charts}>
            <Section
              title={t('taproot_usage.charts.tokens_title')}
              caption={t('taproot_usage.charts.tokens_desc')}
              frame="padded"
            >
              <TokenMultiples rows={tokens} axis={axis} />
            </Section>
            <Section title={t('taproot_usage.charts.requests_title')} frame="padded">
              <RequestsChart rows={requests} axis={axis} />
            </Section>
            {latency ? (
              <Section
                title={t('taproot_usage.charts.latency_title')}
                caption={t('taproot_usage.charts.percentile_desc')}
                frame="padded"
              >
                <PercentileChart
                  series={latency.series}
                  rows={latency.rows}
                  axis={axis}
                  ariaLabel={t('taproot_usage.charts.latency_title')}
                />
              </Section>
            ) : null}
            {ttft ? (
              <Section
                title={t('taproot_usage.charts.ttft_title')}
                caption={t('taproot_usage.charts.percentile_desc')}
                frame="padded"
              >
                <PercentileChart
                  series={ttft.series}
                  rows={ttft.rows}
                  axis={axis}
                  ariaLabel={t('taproot_usage.charts.ttft_title')}
                />
              </Section>
            ) : null}
          </div>

          <BreakdownTable
            rows={breakdown}
            groupBy={groupBy}
            labelFor={labelFor}
            colorFor={(key) => colors.get(key) ?? otherColor}
            onViewRequests={onViewRequests}
          />
        </>
      )}
    </>
  );
}

/** Memoized: the page re-renders on every toolbar click, and redrawing every chart with unchanged
 * data cost a 130 ms main-thread task before the new range was even requested. */
export const Overview = memo(OverviewView);
