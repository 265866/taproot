import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Button,
  Callout,
  CodeText,
  DataTable,
  EmptyState,
  Section,
  StatusLabel,
  type TableColumn,
} from 'pergola';
import { taprootApi, type UsageDevice } from '@/services/api/taproot';
import { useTaprootQuery } from '../hooks/useTaprootQuery';
import { CONTENT } from './columns';
import { LoadingBar } from './LoadingBar';
import { QueryError } from './QueryError';
import { toIso, type TimeWindow } from '../logic/range';
import type { SortDirection } from '../logic/summary';
import {
  TTL_FLAG_SHARE,
  TTL_MIN_SPLIT_REQUESTS,
  deviceTokens,
  loginLabel,
  sortDevices,
  ttlStatus,
  type DeviceColumn,
} from '../logic/devices';
import { DASH, formatDateTime, formatRatio, formatTokens, formatUSD } from '../logic/format';
import styles from '../Usage.module.scss';
import tableLink from '../tableLink.module.scss';

interface Props {
  window: TimeWindow;
  /** The range as chosen, which a refresh or a tab switch leaves unchanged. */
  rangeSelection: string;
  refreshKey: number;
  showEmails: boolean;
  /** Opens Requests filtered to a device; the empty ID means requests without a device. */
  onViewRequests: (deviceId: string) => void;
}

export function DevicesView({
  window,
  rangeSelection,
  refreshKey,
  showEmails,
  onViewRequests,
}: Props) {
  const query = useTaprootQuery(
    `devices|${window.fromMs}|${window.toMs}|${refreshKey}`,
    () => taprootApi.usageDevices({ from: toIso(window.fromMs), to: toIso(window.toMs) }),
    `devices|${rangeSelection}`
  );
  const devices = useMemo(() => query.data?.devices ?? [], [query.data]);
  const flagged = devices.filter((d) => ttlStatus(d) === 'flag');

  return (
    <>
      <QueryError query={query} />
      {query.loading ? <LoadingBar /> : null}
      {query.data ? (
        <div
          className={`${styles.stack} ${query.current ? '' : styles.stale}`}
          aria-busy={query.loading}
        >
          {flagged.length > 0 ? <TtlAdvice devices={flagged} /> : null}
          <DevicesTable devices={devices} showEmails={showEmails} onViewRequests={onViewRequests} />
        </div>
      ) : null}
    </>
  );
}

function deviceName(d: UsageDevice, unknown: string): string {
  return d.deviceId ? d.name || d.deviceId : unknown;
}

/** The cache TTL check for devices whose main-conversation writes are mostly 5-minute. */
export function TtlAdvice({ devices }: { devices: readonly UsageDevice[] }) {
  const { t } = useTranslation();
  return (
    <Section
      title={t('taproot_usage.devices.ttl_title')}
      caption={t('taproot_usage.devices.ttl_desc', {
        share: formatRatio(TTL_FLAG_SHARE, 0),
        min: TTL_MIN_SPLIT_REQUESTS,
      })}
      frame="padded"
    >
      {devices.map((d) => {
        const m = d.mainConversation;
        const e = m.estimate;
        const name = deviceName(d, t('taproot_usage.devices.unknown'));
        return (
          <div key={d.deviceId} className={styles.device}>
            <div className={styles.deviceHead}>
              <strong>{name}</strong>
              <span>
                <span className={styles.share}>{formatRatio(m.fiveMinuteShare, 0)}</span>{' '}
                {t('taproot_usage.devices.ttl_share')}
              </span>
            </div>
            <SplitBar fiveMinute={m.cacheWrite5mTokens} oneHour={m.cacheWrite1hTokens} wide />
            <p>
              {t('taproot_usage.devices.ttl_measured', {
                fiveMinute: formatTokens(m.cacheWrite5mTokens),
                oneHour: formatTokens(m.cacheWrite1hTokens),
                requests: m.splitRequests.toLocaleString(),
              })}
            </p>
            {e.netSavingsUSD < 0 ? (
              <p>
                {t('taproot_usage.devices.ttl_keep', {
                  device: name,
                  amount: formatUSD(-e.netSavingsUSD),
                })}
              </p>
            ) : (
              <Callout tone="warning">
                {t('taproot_usage.devices.ttl_fix_before', { device: name })}{' '}
                <CodeText look="chip">&quot;promptCacheTtl&quot;: &quot;1h&quot;</CodeText>{' '}
                {t('taproot_usage.devices.ttl_fix_after')}{' '}
                <CodeText look="chip">~/.claude/settings.json</CodeText>
                {t('taproot_usage.devices.ttl_fix_version')}
              </Callout>
            )}
            <p>
              <StatusLabel tone="warning">{t('taproot_usage.devices.estimate_badge')}</StatusLabel>{' '}
              {e.rewriteRequests > 0
                ? t('taproot_usage.devices.estimate_rewrites', {
                    count: e.rewriteRequests,
                    tokens: formatTokens(e.rewriteTokens),
                    cost: formatUSD(e.rewriteCostUSD),
                    premium: formatUSD(e.oneHourPremiumUSD),
                  })
                : t('taproot_usage.devices.estimate_none', {
                    premium: formatUSD(e.oneHourPremiumUSD),
                  })}{' '}
              <strong>
                {e.netSavingsUSD >= 0
                  ? t('taproot_usage.devices.estimate_net_saving', {
                      amount: formatUSD(e.netSavingsUSD),
                    })
                  : t('taproot_usage.devices.estimate_net_cost', {
                      amount: formatUSD(-e.netSavingsUSD),
                    })}
              </strong>
            </p>
          </div>
        );
      })}
    </Section>
  );
}

/** The 5m vs 1h share of cache-write tokens; empty when nothing was split. */
function SplitBar({
  fiveMinute,
  oneHour,
  wide = false,
}: {
  fiveMinute: number;
  oneHour: number;
  wide?: boolean;
}) {
  const { t } = useTranslation();
  const total = fiveMinute + oneHour;
  if (total === 0) return <span className={styles.muted}>{DASH}</span>;
  const share = fiveMinute / total;
  const label = t('taproot_usage.devices.split_label', {
    fiveMinute: formatRatio(share, 0),
    oneHour: formatRatio(1 - share, 0),
  });
  return (
    <span
      className={`${styles.split} ${wide ? styles.splitWide : ''}`}
      role="img"
      aria-label={label}
      title={label}
    >
      <span className={styles.fiveMinutes} style={{ width: `${share * 100}%` }} />
      <span className={styles.oneHour} style={{ width: `${(1 - share) * 100}%` }} />
    </span>
  );
}

interface TableProps {
  devices: readonly UsageDevice[];
  showEmails: boolean;
  onViewRequests: (deviceId: string) => void;
}

const deviceKey = (device: UsageDevice) => device.deviceId;

export function DevicesTable({ devices, showEmails, onViewRequests }: TableProps) {
  const { t } = useTranslation();
  const [sort, setSort] = useState<{ column: DeviceColumn; direction: SortDirection }>({
    column: 'costUSD',
    direction: 'desc',
  });
  const sorted = useMemo(
    () => sortDevices(devices, sort.column, sort.direction),
    [devices, sort.column, sort.direction]
  );
  const columns = useMemo(
    (): TableColumn<UsageDevice>[] => [
      {
        id: 'name',
        width: '1fr',
        header: t('taproot_usage.devices.device'),
        sort: 'asc',
        cell: (d) => {
          const name = deviceName(d, t('taproot_usage.devices.unknown'));
          return (
            <Button
              variant="link"
              className={tableLink.link}
              size="sm"
              onClick={() => onViewRequests(d.deviceId)}
              title={t('taproot_usage.devices.view_requests', { device: name })}
            >
              {name}
            </Button>
          );
        },
      },
      {
        id: 'login',
        width: CONTENT,
        header: t('taproot_usage.devices.login'),
        sort: 'asc',
        cell: (d) => loginLabel(d.login, showEmails) || DASH,
      },
      {
        id: 'requests',
        width: CONTENT,
        header: t('taproot_usage.devices.requests'),
        kind: 'number',
        sort: 'desc',
        cell: (d) => d.requests.toLocaleString(),
      },
      {
        id: 'costUSD',
        width: CONTENT,
        header: t('taproot_usage.devices.cost'),
        kind: 'number',
        sort: 'desc',
        cell: (d) => formatUSD(d.costUSD),
      },
      {
        id: 'tokens',
        width: CONTENT,
        header: t('taproot_usage.devices.tokens'),
        kind: 'number',
        sort: 'desc',
        cell: (d) => formatTokens(deviceTokens(d)),
      },
      {
        id: 'cacheHitRatio',
        width: CONTENT,
        header: t('taproot_usage.devices.cache_hit'),
        kind: 'number',
        sort: 'desc',
        cell: (d) => formatRatio(d.cacheHitRatio),
      },
      {
        id: 'fiveMinuteShare',
        width: CONTENT,
        header: t('taproot_usage.devices.split'),
        sort: 'desc',
        cell: (d) => (
          <SplitBar
            fiveMinute={d.mainConversation.cacheWrite5mTokens}
            oneHour={d.mainConversation.cacheWrite1hTokens}
          />
        ),
      },
      {
        id: 'ttl',
        width: CONTENT,
        header: t('taproot_usage.devices.ttl'),
        sort: 'desc',
        cell: (d) => {
          const status = ttlStatus(d);
          const words = t(`taproot_usage.devices.status_${status}`);
          return status === 'flag' ? (
            <StatusLabel tone="warning">{words}</StatusLabel>
          ) : (
            <span className={styles.muted}>{words}</span>
          );
        },
      },
      {
        id: 'last_seen',
        width: CONTENT,
        header: t('taproot_usage.devices.last_seen'),
        cell: (d) => (d.lastSeen ? formatDateTime(d.lastSeen) : DASH),
      },
    ],
    [t, showEmails, onViewRequests]
  );

  return (
    <Section title={t('taproot_usage.devices.title')} caption={t('taproot_usage.devices.desc')}>
      {devices.length === 0 ? (
        <EmptyState look="line" title={t('taproot_usage.devices.empty')} />
      ) : (
        <DataTable
          label={t('taproot_usage.devices.title')}
          columns={columns}
          rows={sorted}
          rowKey={deviceKey}
          sort={sort}
          onSortChange={(next) => setSort({ ...next, column: next.column as DeviceColumn })}
          presorted
          cardsBelow={false}
        />
      )}
    </Section>
  );
}
