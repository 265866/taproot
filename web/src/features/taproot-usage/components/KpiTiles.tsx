import { useTranslation } from 'react-i18next';
import { Section, StatTile, StatTiles } from 'pergola';
import type { UsageTotals } from '@/services/api/taproot';
import { cacheHitRatio, cacheWriteUnsplit, failureRate, unpricedHint } from '../logic/totals';
import { formatMs, formatRatio, formatTokens, formatUSD } from '../logic/format';
import styles from '../Usage.module.scss';

export function KpiTiles({ totals }: { totals: UsageTotals }) {
  const { t } = useTranslation();
  const tokens = [
    { key: 'input', value: totals.inputTokens, color: 'var(--pg-series-1)' },
    { key: 'output', value: totals.outputTokens, color: 'var(--pg-series-2)' },
    { key: 'cache_read', value: totals.cacheReadTokens, color: 'var(--pg-series-3)' },
    { key: 'cache_write', value: totals.cacheWriteTokens, color: 'var(--pg-series-4)' },
  ] as const;

  return (
    <>
      <div className={styles.kpis}>
        <StatTiles label={t('taproot_usage.kpi.label')}>
          <StatTile
            label={t('taproot_usage.kpi.cost')}
            value={formatUSD(totals.costUSD)}
            note={`${t('taproot_usage.kpi.cost_hint')} ${unpricedHint(t, totals)}`}
          />
          <StatTile
            label={t('taproot_usage.kpi.requests')}
            value={totals.requests.toLocaleString()}
            note={t('taproot_usage.kpi.failures', { count: totals.failures })}
          />
          <StatTile
            label={t('taproot_usage.kpi.failure_rate')}
            value={formatRatio(failureRate(totals), 2)}
            note={t('taproot_usage.kpi.failure_rate_hint', {
              failures: totals.failures.toLocaleString(),
              requests: totals.requests.toLocaleString(),
            })}
          />
          <StatTile
            label={t('taproot_usage.kpi.cache_hit')}
            value={formatRatio(cacheHitRatio(totals))}
            note={t('taproot_usage.kpi.cache_hit_hint')}
          />
        </StatTiles>
      </div>

      <Section
        title={t('taproot_usage.kpi.tokens')}
        caption={`${t('taproot_usage.kpi.cache_write')}: ${t(
          'taproot_usage.kpi.cache_write_split',
          {
            fiveMin: formatTokens(totals.cacheWrite5mTokens),
            oneHour: formatTokens(totals.cacheWrite1hTokens),
            unsplit: formatTokens(cacheWriteUnsplit(totals)),
          }
        )}`}
        frame="none"
      >
        <StatTiles label={t('taproot_usage.kpi.tokens')}>
          {tokens.map(({ key, value, color }) => (
            <StatTile
              key={key}
              icon={<i className={styles.swatch} style={{ background: color }} />}
              label={t(`taproot_usage.kpi.${key}`)}
              value={<span title={value.toLocaleString()}>{formatTokens(value)}</span>}
            />
          ))}
        </StatTiles>
      </Section>

      <StatTiles columns={2} label={t('taproot_usage.kpi.latency')}>
        <PercentileTile
          label={t('taproot_usage.kpi.latency')}
          p50={totals.latencyP50Ms}
          p95={totals.latencyP95Ms}
        />
        <PercentileTile
          label={t('taproot_usage.kpi.ttft')}
          p50={totals.ttftP50Ms}
          p95={totals.ttftP95Ms}
        />
      </StatTiles>
    </>
  );
}

function PercentileTile({
  label,
  p50,
  p95,
}: {
  label: string;
  p50: number | null;
  p95: number | null;
}) {
  const { t } = useTranslation();
  return (
    <StatTile
      label={label}
      value={
        <span className={styles.pair}>
          <span>
            {formatMs(p50)}
            <span className={styles.unit}>{t('taproot_usage.kpi.p50')}</span>
          </span>
          <span>
            {formatMs(p95)}
            <span className={styles.unit}>{t('taproot_usage.kpi.p95')}</span>
          </span>
        </span>
      }
      note={t('taproot_usage.kpi.percentile_hint')}
    />
  );
}
