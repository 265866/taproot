import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, CodeText, DataTable, LoadMore, Section, type TableColumn } from 'pergola';
import { useEmailMask } from '@/hooks/useEmailMask';
import type { UsageGroupBy } from '@/services/api/taproot';
import {
  NONE_GROUP,
  sortBreakdown,
  type BreakdownColumn,
  type BreakdownRow,
  type SortDirection,
} from '../logic/summary';
import { formatRatio, formatTokens, formatUSD } from '../logic/format';
import { CONTENT } from './columns';
import styles from '../Usage.module.scss';
import tableLink from '../tableLink.module.scss';

const PAGE = 50;

const NUMBERS: { id: BreakdownColumn; label: string; text: (row: BreakdownRow) => string }[] = [
  { id: 'costUSD', label: 'cost', text: (row) => formatUSD(row.totals.costUSD) },
  { id: 'requests', label: 'requests', text: (row) => row.totals.requests.toLocaleString() },
  { id: 'failures', label: 'failures', text: (row) => row.totals.failures.toLocaleString() },
  { id: 'failureRate', label: 'failure_rate', text: (row) => formatRatio(row.failureRate, 2) },
  { id: 'inputTokens', label: 'input', text: (row) => formatTokens(row.totals.inputTokens) },
  { id: 'outputTokens', label: 'output', text: (row) => formatTokens(row.totals.outputTokens) },
  {
    id: 'cacheReadTokens',
    label: 'cache_read',
    text: (row) => formatTokens(row.totals.cacheReadTokens),
  },
  {
    id: 'cacheWriteTokens',
    label: 'cache_write',
    text: (row) => formatTokens(row.totals.cacheWriteTokens),
  },
  { id: 'cacheHitRatio', label: 'cache_hit', text: (row) => formatRatio(row.cacheHitRatio) },
];

interface Props {
  rows: BreakdownRow[];
  groupBy: UsageGroupBy;
  labelFor: (key: string) => string;
  colorFor: (key: string) => string | null;
  /** Opens the requests view filtered to this group; absent when the grouping has no filter. */
  onViewRequests?: (key: string) => void;
}

const rowKey = (row: BreakdownRow) => row.key;

export function BreakdownTable({ rows, groupBy, labelFor, colorFor, onViewRequests }: Props) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const [sort, setSort] = useState<{ column: BreakdownColumn; direction: SortDirection }>({
    column: 'costUSD',
    direction: 'desc',
  });
  const [limit, setLimit] = useState(PAGE);
  const sorted = useMemo(
    () => sortBreakdown(rows, sort.column, sort.direction),
    [rows, sort.column, sort.direction]
  );
  const visible = useMemo(() => sorted.slice(0, limit), [sorted, limit]);

  const columns = useMemo(
    (): TableColumn<BreakdownRow>[] => [
      {
        id: 'key',
        header: t('taproot_usage.breakdown.group'),
        width: 'minmax(170px, 1fr)',
        wrap: true,
        sort: 'asc',
        cell: (row) => {
          const color = colorFor(row.key);
          const label = labelFor(row.key);
          const name = groupBy === 'session' ? <CodeText>{label}</CodeText> : label;
          return (
            <span className={styles.named} title={mask(row.key)}>
              <i
                className={styles.swatch}
                style={color ? { background: color } : undefined}
                aria-hidden="true"
              />
              {onViewRequests && (row.key !== NONE_GROUP || groupBy === 'device') ? (
                <Button
                  variant="link"
                  className={tableLink.link}
                  size="sm"
                  onClick={() => onViewRequests(row.key)}
                  title={t('taproot_usage.breakdown.view_requests')}
                >
                  {name}
                </Button>
              ) : (
                <span>{name}</span>
              )}
            </span>
          );
        },
      },
      ...NUMBERS.map(({ id, label, text }): TableColumn<BreakdownRow> => ({
        id,
        header: t(`taproot_usage.breakdown.${label}`),
        kind: 'number',
        sort: 'desc',
        cell: text,
      })),
      {
        id: 'share',
        width: CONTENT,
        header: t('taproot_usage.breakdown.share'),
        kind: 'number',
        cell: (row) => formatRatio(row.costShare),
      },
    ],
    [t, mask, groupBy, labelFor, colorFor, onViewRequests]
  );
  const title = t('taproot_usage.breakdown.title', {
    group: t(`taproot_usage.group.${groupBy}`).toLowerCase(),
  });

  return (
    <Section title={title}>
      <DataTable
        label={title}
        columns={columns}
        rows={visible}
        rowKey={rowKey}
        sort={sort}
        onSortChange={(next) => setSort({ ...next, column: next.column as BreakdownColumn })}
        presorted
        cardsBelow={false}
        footer={
          sorted.length > PAGE ? (
            <LoadMore
              note={t('taproot_usage.breakdown.showing', {
                shown: visible.length.toLocaleString(),
                total: sorted.length.toLocaleString(),
              })}
              label={t('taproot_usage.breakdown.show_more', {
                count: Math.min(PAGE, sorted.length - visible.length),
              })}
              onMore={visible.length < sorted.length ? () => setLimit((n) => n + PAGE) : null}
            />
          ) : undefined
        }
      />
    </Section>
  );
}
