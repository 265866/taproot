import { useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  DataTable,
  EmptyState,
  LineClamp,
  LinkButton,
  Section,
  StatusLabel,
  type TableColumn,
} from 'pergola';
import { useEmailMask } from '@/hooks/useEmailMask';
import type { ClientRequest, TopDevice, TopModel } from '@/services/api/taprootStatus';
import { sectionState, type Read, type WindowSummary } from '../hooks/useDashboardData';
import { formatClock, formatCost, formatCount } from '../model/format';
import { failedLogsLink, requestLogLink, usageDevicesLink, usageModelsLink } from '../model/links';
import { modelProvider, providerColor } from '../model/providers';
import { failureKeys, failuresInWindow, type DashboardWindow } from '../model/window';
import styles from './Main.module.scss';

function MoreLink({ href, children }: { href: string; children: string }) {
  return (
    <LinkButton size="sm" variant="link" arrow href={href}>
      {children}
    </LinkButton>
  );
}

interface Failure {
  key: string;
  request: ClientRequest;
}

const failureKey = (row: Failure) => row.key;
const failureState = ({ request }: Failure) =>
  request.requestId ? { href: requestLogLink(request.requestId) } : {};

/**
 * The last five failed client requests; each opens its log, and the header opens the list. A row
 * without a log has nowhere else to read its error, so a long one opens in place.
 */
export function RecentFailures({
  failures,
  summary,
  timeWindow,
  nowMs,
  onRetry,
}: {
  failures: Read<ClientRequest[]>;
  summary: Read<WindowSummary>;
  timeWindow: DashboardWindow;
  nowMs: number;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const { data } = failures;
  const rows = useMemo(() => {
    const shown = data ? failuresInWindow(data, timeWindow, nowMs) : [];
    const keys = failureKeys(shown);
    return shown.map((request, index): Failure => ({ key: keys[index], request }));
  }, [data, timeWindow, nowMs]);
  const windowFailed = summary.data?.summary.totals.failed ?? null;

  const columns = useMemo(
    (): TableColumn<Failure>[] => [
      {
        id: 'time',
        header: t('dashboard.failures.time'),
        width: '96px',
        card: { line: 1 },
        cell: ({ request }) => {
          const time = formatClock(Date.parse(request.ts), nowMs);
          return request.requestId ? (
            <>
              <span className="visually-hidden">{t('dashboard.failures.open_one', { time })}</span>
              <span aria-hidden="true">{time}</span>
            </>
          ) : (
            <span title={t('dashboard.failures.no_log')}>{time}</span>
          );
        },
      },
      {
        id: 'device',
        header: t('dashboard.failures.device'),
        width: '1.2fr',
        wrap: true,
        card: { line: 2 },
        cell: ({ request }) =>
          mask(request.deviceName || request.deviceId || t('dashboard.failures.unknown_device')),
      },
      {
        id: 'model',
        header: t('dashboard.failures.model'),
        kind: 'code',
        width: '1.5fr',
        card: { line: 3, side: 'full' },
        cell: ({ request }) => request.model || '—',
      },
      {
        id: 'status',
        header: t('dashboard.failures.status'),
        width: '64px',
        card: { line: 1, side: 'end' },
        cell: ({ request }) => (
          <StatusLabel tone="danger" look="pill" mono>
            {request.status || '—'}
          </StatusLabel>
        ),
      },
      {
        id: 'error',
        header: t('dashboard.failures.error'),
        width: '2.2fr',
        wrap: true,
        card: { line: 4, side: 'full' },
        cell: ({ request }) => {
          const reason = mask(request.errorMessage || request.errorCode || '');
          return reason ? <LineClamp lines={2}>{reason}</LineClamp> : '—';
        },
      },
      {
        id: 'attempts',
        header: t('dashboard.failures.attempts'),
        kind: 'number',
        width: '80px',
        card: { line: 2, side: 'end', label: true },
        cell: ({ request }) => request.attempts ?? '—',
      },
    ],
    [t, mask, nowMs]
  );

  return (
    <Section
      title={t('dashboard.failures.title')}
      caption={
        windowFailed !== null
          ? t('dashboard.failures.caption', {
              count: windowFailed,
              window: t(`dashboard.window.short_${timeWindow}`),
            })
          : undefined
      }
      action={
        <MoreLink href={failedLogsLink(timeWindow)}>{t('dashboard.failures.open_logs')}</MoreLink>
      }
      {...sectionState(failures, !data)}
      onRetry={onRetry}
    >
      {!data ? null : rows.length === 0 ? (
        <EmptyState
          look="line"
          title={t(
            data.length > 0 ? 'dashboard.failures.none_in_window' : 'dashboard.failures.none'
          )}
        />
      ) : (
        <DataTable
          label={t('dashboard.failures.title')}
          columns={columns}
          rows={rows}
          rowKey={failureKey}
          rowState={failureState}
          stickyHeader={false}
        />
      )}
    </Section>
  );
}

interface TopRow {
  key: string;
  name: ReactNode;
  requests: number;
  costUSD: number;
  /** Of the busiest row's requests, 0 to 1. */
  share: number;
}

function topRows<T extends TopDevice | TopModel>(
  rows: T[],
  keyOf: (row: T) => string,
  nameOf: (row: T) => ReactNode
): TopRow[] {
  const peak = Math.max(1, ...rows.map((row) => row.requests));
  return rows.map((row) => ({
    key: keyOf(row),
    name: nameOf(row),
    requests: row.requests,
    costUSD: row.costUSD,
    share: Math.max(0, Math.min(1, row.requests / peak)),
  }));
}

const topKey = (row: TopRow) => row.key;

function TopSection({
  title,
  nameHeader,
  code = false,
  rows,
  caption,
  action,
  read,
  onRetry,
}: {
  title: string;
  nameHeader: string;
  code?: boolean;
  /** Null until the window's summary has loaded. */
  rows: TopRow[] | null;
  caption: string;
  action: ReactNode;
  read: Read<WindowSummary>;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  const columns = useMemo(
    (): TableColumn<TopRow>[] => [
      {
        id: 'name',
        header: nameHeader,
        kind: code ? 'code' : 'text',
        wrap: true,
        // What the two number columns leave on a narrow phone, else half.
        width: 'min(50cqi, max(72px, 100cqi - 200px))',
        cell: (row) => row.name,
      },
      {
        id: 'requests',
        header: t('dashboard.top.requests'),
        kind: 'number',
        cell: (row) => (
          <span className={styles.requests}>
            <span className={styles.share} aria-hidden="true">
              <i style={{ width: `${Math.round(row.share * 100)}%` }} />
            </span>
            {formatCount(row.requests)}
          </span>
        ),
      },
      {
        id: 'cost',
        header: t('dashboard.top.cost'),
        kind: 'number',
        cell: (row) => formatCost(row.costUSD),
      },
    ],
    [t, nameHeader, code]
  );
  return (
    <Section
      title={title}
      caption={caption}
      action={action}
      {...sectionState(read, rows === null)}
      onRetry={onRetry}
    >
      {rows === null ? null : rows.length === 0 ? (
        <EmptyState look="line" title={t('dashboard.top.none')} />
      ) : (
        <DataTable
          label={title}
          columns={columns}
          rows={rows}
          rowKey={topKey}
          cardsBelow={false}
          stickyHeader={false}
        />
      )}
    </Section>
  );
}

function ModelName({ model }: { model: string }) {
  const { t } = useTranslation();
  const provider = modelProvider(model);
  return (
    <span className={styles.model}>
      {provider ? (
        <span
          className={styles.dot}
          style={{ background: providerColor(provider) }}
          aria-hidden="true"
        />
      ) : null}
      <span>{model || t('dashboard.top.no_model')}</span>
    </span>
  );
}

/** Top devices and models in the window, each linking into Usage. */
export function TopLists({
  summary,
  timeWindow,
  onRetry,
}: {
  summary: Read<WindowSummary>;
  timeWindow: DashboardWindow;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const data = summary.data?.summary ?? null;
  const devices = useMemo(
    () =>
      data &&
      topRows(
        data.topDevices,
        (row) => row.deviceId || '(none)',
        (row) => mask(row.name || row.deviceId || t('dashboard.failures.unknown_device'))
      ),
    [data, mask, t]
  );
  const models = useMemo(
    () =>
      data &&
      topRows(
        data.topModels,
        (row) => row.model || '(none)',
        (row) => <ModelName model={row.model} />
      ),
    [data]
  );
  const shared = {
    caption: t(`dashboard.window.short_${timeWindow}`),
    read: summary,
    onRetry,
  };

  return (
    <div className={styles.two}>
      <TopSection
        {...shared}
        title={t('dashboard.top.devices')}
        nameHeader={t('dashboard.top.device')}
        rows={devices}
        action={
          <MoreLink href={usageDevicesLink(timeWindow)}>
            {t('dashboard.top.usage_devices')}
          </MoreLink>
        }
      />
      <TopSection
        {...shared}
        code
        title={t('dashboard.top.models')}
        nameHeader={t('dashboard.top.model')}
        rows={models}
        action={
          <MoreLink href={usageModelsLink(timeWindow)}>{t('dashboard.top.usage_models')}</MoreLink>
        }
      />
    </div>
  );
}
