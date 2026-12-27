import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Button,
  CodeText,
  DataTable,
  EmptyState,
  FormField,
  Pagination,
  Section,
  Select,
  StatusLabel,
  TextField,
  type TableColumn,
} from 'pergola';
import { MaskedValueChip } from '@/components/common/MaskedValueChip';
import { useHidesValue } from '@/hooks/useEmailMask';
import {
  taprootApi,
  type TaprootAccount,
  type UsageDevice,
  type UsageEvent,
} from '@/services/api/taproot';
import { useTaprootQuery } from '../hooks/useTaprootQuery';
import type { FailedFilter } from '../hooks/useUsageParams';
import { requestsSelection, toIso, type TimeWindow } from '../logic/range';
import { DASH, formatDateTime, formatMs, formatTokens, formatUSDPrecise } from '../logic/format';
import { deviceFilterKey } from '../logic/devices';
import { CONTENT } from './columns';
import { LoadingBar } from './LoadingBar';
import { QueryError } from './QueryError';
import { RequestDrawer } from './RequestDrawer';
import styles from '../Usage.module.scss';
import tableLink from '../tableLink.module.scss';

const PAGE_SIZE = 50;
const eventKey = (event: UsageEvent) => String(event.id);

export interface RequestFilters {
  account: string;
  model: string;
  session: string;
  device: string;
  failed: FailedFilter;
}

interface Props {
  window: TimeWindow;
  /** The range as chosen, which a refresh or a tab switch leaves unchanged. */
  rangeSelection: string;
  refreshKey: number;
  filters: RequestFilters;
  onFiltersChange: (patch: Partial<RequestFilters>) => void;
  accounts: readonly TaprootAccount[];
  models: readonly string[];
  devices: readonly UsageDevice[];
  accountLabel: (authIndex: string) => string;
  /** The device list's name, else `fallbackName` (an event's own), else the key. */
  deviceLabel: (deviceKey: string, fallbackName?: string) => string;
  showEmails: boolean;
}

export function RequestsView({
  window,
  rangeSelection,
  refreshKey,
  filters,
  onFiltersChange,
  accounts,
  models,
  devices,
  accountLabel,
  deviceLabel,
  showEmails,
}: Props) {
  const { t } = useTranslation();
  const filterSelection = `${filters.account}|${filters.model}|${filters.session}|${filters.device}|${filters.failed}`;
  const filterKey = `${window.fromMs}|${window.toMs}|${refreshKey}|${filterSelection}`;
  // cursors[i] opens page i; page 0 has none.
  const [paging, setPaging] = useState<{
    key: string;
    cursors: (string | undefined)[];
    page: number;
  }>({ key: filterKey, cursors: [undefined], page: 0 });
  const current =
    paging.key === filterKey ? paging : { key: filterKey, cursors: [undefined], page: 0 };
  const cursor = current.cursors[current.page];
  const [sessionDraft, setSessionDraft] = useState(filters.session);
  const hideSession = useHidesValue(filters.session);
  const [selected, setSelected] = useState<UsageEvent | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => setSessionDraft(filters.session), [filters.session]);

  const query = useTaprootQuery(
    `${filterKey}|${cursor ?? ''}`,
    () =>
      taprootApi.usageEvents({
        from: toIso(window.fromMs),
        to: toIso(window.toMs),
        authIndex: filters.account || undefined,
        model: filters.model || undefined,
        sessionId: filters.session || undefined,
        deviceId: filters.device || undefined,
        failed: filters.failed === '' ? undefined : filters.failed === 'true',
        cursor,
        limit: PAGE_SIZE,
      }),
    requestsSelection(rangeSelection, filterSelection, current.page)
  );
  const events = useMemo(() => query.data?.events ?? [], [query.data]);
  // Only a page that answers this exact request may page on: a cursor from another filter, window,
  // or page would page through the wrong results.
  const nextCursor = query.loading || query.error ? null : (query.data?.nextCursor ?? null);

  const accountOptions = useMemo(() => {
    const keys = accounts.map((a) => a.authIndex);
    if (filters.account && !keys.includes(filters.account)) keys.unshift(filters.account);
    return [
      { value: '', label: t('taproot_usage.requests.any_account') },
      ...keys.map((key) => ({ value: key, label: accountLabel(key) })),
    ];
  }, [accounts, filters.account, accountLabel, t]);
  const modelOptions = useMemo(() => {
    const list =
      filters.model && !models.includes(filters.model) ? [filters.model, ...models] : models;
    return [
      { value: '', label: t('taproot_usage.requests.any_model') },
      ...list.map((m) => ({ value: m, label: m })),
    ];
  }, [models, filters.model, t]);
  const deviceOptions = useMemo(() => {
    const keys = devices.map((d) => deviceFilterKey(d.deviceId));
    if (filters.device && !keys.includes(filters.device)) keys.unshift(filters.device);
    return [
      { value: '', label: t('taproot_usage.requests.any_device') },
      ...keys.map((key) => ({ value: key, label: deviceLabel(key) })),
    ];
  }, [devices, filters.device, deviceLabel, t]);
  const statusOptions = useMemo(
    () => [
      { value: '', label: t('taproot_usage.requests.any_status') },
      { value: 'true', label: t('taproot_usage.requests.failed_only') },
      { value: 'false', label: t('taproot_usage.requests.succeeded_only') },
    ],
    [t]
  );

  const goOlder = () => {
    if (!nextCursor) return;
    setPaging({
      key: filterKey,
      cursors: [...current.cursors.slice(0, current.page + 1), nextCursor],
      page: current.page + 1,
    });
  };
  const goNewer = () => {
    if (current.page === 0) return;
    setPaging({ ...current, page: current.page - 1 });
  };

  const hasFilters = Boolean(
    filters.account || filters.model || filters.session || filters.device || filters.failed
  );

  const columns = useMemo(
    (): TableColumn<UsageEvent>[] => [
      {
        id: 'time',
        width: CONTENT,
        header: t('taproot_usage.requests.time'),
        cell: (e) => (
          <Button
            variant="link"
            className={tableLink.link}
            size="sm"
            onClick={() => {
              setSelected(e);
              setDrawerOpen(true);
            }}
            aria-label={t('taproot_usage.requests.open_detail', { id: e.requestId })}
          >
            {formatDateTime(e.t)}
          </Button>
        ),
      },
      {
        id: 'account',
        width: '1fr',
        header: t('taproot_usage.requests.account'),
        cell: (e) => accountLabel(e.authIndex),
      },
      {
        id: 'device',
        width: '1fr',
        header: t('taproot_usage.requests.device'),
        cell: (e) => deviceLabel(deviceFilterKey(e.deviceId ?? ''), e.deviceName),
      },
      {
        id: 'model',
        width: '1fr',
        header: t('taproot_usage.requests.model'),
        cell: (e) => <CodeText overflow="nowrap">{e.model || DASH}</CodeText>,
      },
      {
        id: 'tokens',
        width: CONTENT,
        header: t('taproot_usage.requests.tokens'),
        kind: 'number',
        cell: (e) => `${formatTokens(e.inputTokens)} / ${formatTokens(e.outputTokens)}`,
      },
      {
        id: 'cache_read',
        width: CONTENT,
        header: t('taproot_usage.kpi.cache_read'),
        kind: 'number',
        cell: (e) => formatTokens(e.cacheReadTokens),
      },
      {
        id: 'cache_write',
        width: CONTENT,
        header: t('taproot_usage.kpi.cache_write'),
        kind: 'number',
        cell: (e) => formatTokens(e.cacheWriteTokens),
      },
      {
        id: 'latency',
        width: CONTENT,
        header: t('taproot_usage.requests.latency'),
        kind: 'number',
        cell: (e) => formatMs(e.latencyMs),
      },
      {
        id: 'ttft',
        width: CONTENT,
        header: t('taproot_usage.requests.ttft'),
        kind: 'number',
        cell: (e) => formatMs(e.ttftMs),
      },
      {
        id: 'cost',
        width: CONTENT,
        header: t('taproot_usage.requests.cost'),
        kind: 'number',
        cell: (e) =>
          e.priced ? (
            formatUSDPrecise(e.costUSD)
          ) : (
            <span className={styles.muted}>{t('taproot_usage.requests.unpriced')}</span>
          ),
      },
      {
        id: 'status',
        width: CONTENT,
        header: t('taproot_usage.requests.status'),
        cell: (e) =>
          e.failed ? (
            <StatusLabel tone="danger">
              {t('taproot_usage.requests.failed_badge')} {e.statusCode || ''}
            </StatusLabel>
          ) : (
            <span className={styles.muted}>{e.statusCode || DASH}</span>
          ),
      },
    ],
    [t, accountLabel, deviceLabel]
  );

  return (
    <>
      <form
        className={styles.filters}
        role="search"
        aria-label={t('taproot_usage.requests.filters')}
        onSubmit={(e) => {
          e.preventDefault();
          onFiltersChange({ session: sessionDraft.trim() });
        }}
      >
        <FormField label={t('taproot_usage.requests.account')}>
          <Select
            size="sm"
            value={filters.account}
            options={accountOptions}
            onChange={(value) => onFiltersChange({ account: value })}
          />
        </FormField>
        <FormField label={t('taproot_usage.requests.model')}>
          <Select
            size="sm"
            value={filters.model}
            options={modelOptions}
            onChange={(value) => onFiltersChange({ model: value })}
          />
        </FormField>
        {hideSession ? (
          <div className={styles.masked}>
            {t('taproot_usage.requests.session')}
            <MaskedValueChip
              value={filters.session}
              label={t('taproot_usage.requests.session')}
              onClear={() => {
                setSessionDraft('');
                onFiltersChange({ session: '' });
              }}
            />
          </div>
        ) : (
          <FormField label={t('taproot_usage.requests.session')}>
            <TextField
              size="sm"
              mono
              value={sessionDraft}
              placeholder={t('taproot_usage.requests.session_placeholder')}
              onValueChange={setSessionDraft}
              onBlur={() => {
                if (sessionDraft.trim() !== filters.session) {
                  onFiltersChange({ session: sessionDraft.trim() });
                }
              }}
            />
          </FormField>
        )}
        <FormField label={t('taproot_usage.requests.device')}>
          <Select
            size="sm"
            value={filters.device}
            options={deviceOptions}
            onChange={(value) => onFiltersChange({ device: value })}
          />
        </FormField>
        <FormField label={t('taproot_usage.requests.status')}>
          <Select
            size="sm"
            value={filters.failed}
            options={statusOptions}
            onChange={(value) => onFiltersChange({ failed: value as FailedFilter })}
          />
        </FormField>
        <Button
          size="sm"
          disabled={!hasFilters}
          onClick={() => {
            setSessionDraft('');
            onFiltersChange({ account: '', model: '', session: '', device: '', failed: '' });
          }}
        >
          {t('taproot_usage.requests.clear')}
        </Button>
      </form>

      <QueryError query={query} />
      {query.loading ? <LoadingBar /> : null}

      <Section title={t('taproot_usage.requests.title')}>
        {!query.loading && events.length === 0 && !query.error ? (
          <EmptyState look="line" kind="no-match" title={t('taproot_usage.requests.empty')} />
        ) : null}
        {events.length > 0 ? (
          <div className={query.current ? undefined : styles.stale} aria-busy={query.loading}>
            <DataTable
              label={t('taproot_usage.requests.title')}
              columns={columns}
              rows={events}
              rowKey={eventKey}
              presorted
              cardsBelow={false}
            />
          </div>
        ) : null}
      </Section>
      <Pagination
        label={t('taproot_usage.requests.title')}
        range={t('taproot_usage.requests.page', { page: current.page + 1 })}
        newer={current.page === 0 || query.loading ? null : { onSelect: goNewer }}
        older={!nextCursor || query.loading ? null : { onSelect: goOlder }}
      />

      <RequestDrawer
        event={selected}
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        accountLabel={accountLabel}
        deviceLabel={deviceLabel}
        showEmails={showEmails}
        onFilterSession={(sessionId) => {
          setDrawerOpen(false);
          onFiltersChange({ session: sessionId });
        }}
      />
    </>
  );
}
