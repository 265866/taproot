import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Callout, StatTile, StatTiles } from 'pergola';
import { useEmailMask } from '@/hooks/useEmailMask';
import { taprootApi, type RequestLogStats } from '@/services/api/taproot';
import { getErrorMessage } from '@/utils/helpers';
import { formatBytes, formatRatio, summarizeStorage } from '../model/format';

const formatTime = (value: string | null) => (value ? new Date(value).toLocaleString() : '—');

/** On-disk versus raw size of stored request logs, their span, and the writer's drop counters. */
export function StorageStats({ reloadKey }: { reloadKey: number }) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const [stats, setStats] = useState<RequestLogStats | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    taprootApi
      .requestLogStats()
      .then((next) => {
        if (cancelled) return;
        setStats(next);
        setError('');
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(getErrorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  if (error && !stats) {
    return (
      <Callout tone="danger">
        {mask(t('taproot_logs.stats.load_failed', { message: error }))}
      </Callout>
    );
  }

  const summary = stats && summarizeStorage(stats);
  const drops: [string, number][] = stats
    ? [
        ['taproot_logs.stats.dropped_bodies', stats.droppedBodies],
        ['taproot_logs.stats.dropped_records', stats.droppedRecords],
        ['taproot_logs.stats.truncated', stats.truncatedResponses],
        ['taproot_logs.stats.write_errors', stats.writeErrors],
      ]
    : [];
  const problems = summary?.problems ?? 0;
  const loading = !stats;

  return (
    <StatTiles label={t('taproot_logs.stats.title')}>
      <StatTile
        loading={loading}
        label={t('taproot_logs.stats.on_disk')}
        value={stats && formatBytes(stats.bytesOnDisk)}
        note={stats && t('taproot_logs.stats.raw', { size: formatBytes(stats.rawBytes) })}
      />
      <StatTile
        loading={loading}
        label={t('taproot_logs.stats.ratio')}
        value={summary && formatRatio(summary.ratio)}
        note={
          stats &&
          t('taproot_logs.stats.segments', { count: stats.segments, open: stats.openSegments })
        }
      />
      <StatTile
        loading={loading}
        label={t('taproot_logs.stats.records')}
        value={stats && stats.count.toLocaleString()}
        note={
          stats &&
          t('taproot_logs.stats.span', {
            oldest: formatTime(stats.oldest),
            newest: formatTime(stats.newest),
          })
        }
      />
      <StatTile
        loading={loading}
        label={t('taproot_logs.stats.drops')}
        value={stats && problems.toLocaleString()}
        tone={problems > 0 ? 'danger' : undefined}
        note={
          stats &&
          (problems === 0
            ? t('taproot_logs.stats.no_drops')
            : drops
                .filter(([, value]) => value > 0)
                .map(([key, value]) => t(key, { count: value }))
                .join(' · '))
        }
      />
    </StatTiles>
  );
}
