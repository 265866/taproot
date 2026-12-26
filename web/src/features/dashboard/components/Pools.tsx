import { Fragment, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Callout,
  IconClock,
  KeyValue,
  KeyValueRow,
  Link,
  LinkButton,
  Section,
  Skeleton,
} from 'pergola';
import { useEmailMask } from '@/hooks/useEmailMask';
import type { Pool, PoolAccount, Pools as PoolsData } from '@/services/api/taprootStatus';
import { sectionState, type Read } from '../hooks/useDashboardData';
import { useReservedHeight } from '../hooks/useReservedHeight';
import { formatAccounts, formatClock, formatIn, formatPercent } from '../model/format';
import { accountsLink } from '../model/links';
import { providerColor, providerLabel } from '../model/providers';
import { runsOutView, waitingText } from '../model/views';
import styles from './Pools.module.scss';

/** The providers a server without accounts shows as empty pools, so first run has a shape. */
const EMPTY_PROVIDERS = ['claude', 'codex'];

interface PoolsProps {
  pools: Read<PoolsData>;
  nowMs: number;
  onRetry: () => void;
}

/** The rail's second section: each provider's pool right now, from `GET /pools`. */
export function Pools({ pools, nowMs, onRetry }: PoolsProps) {
  const { t } = useTranslation();
  const { data, error } = pools;
  const shown = data?.pools.filter((pool) => pool.totalAccounts > 0) ?? [];
  const [sectionRef, reservedStyle] = useReservedHeight('pools', {
    loading: !data && !error,
    loaded: data !== null,
  });

  let body: ReactNode = null;
  if (data && shown.length === 0) {
    body = EMPTY_PROVIDERS.map((provider) => <EmptyPool key={provider} provider={provider} />);
  } else if (data) {
    body = shown.map((pool) => <PoolRow key={pool.provider} pool={pool} nowMs={nowMs} />);
  }

  return (
    <div ref={sectionRef} style={reservedStyle}>
      <Section
        title={t('dashboard.pools.title')}
        caption={t('dashboard.pools.caption')}
        action={
          <LinkButton size="sm" variant="link" arrow href={accountsLink()}>
            {t('dashboard.pools.open_accounts')}
          </LinkButton>
        }
        {...sectionState(pools, !data)}
        onRetry={onRetry}
        // Shaped like two pools, for a browser that has not loaded the rail before.
        skeleton={[0, 1].map((index) => (
          <div key={index} className={styles.waiting}>
            <Skeleton width="40%" height={20} />
            <Skeleton height={14} />
            <Skeleton width="70%" />
            <Skeleton height={48} />
          </div>
        ))}
      >
        {body}
      </Section>
    </div>
  );
}

/** The pool's heading, which opens Accounts on the provider's tab. */
function PoolHead({
  provider,
  count,
  faded,
}: {
  provider: string;
  count: string;
  faded?: boolean;
}) {
  const { t } = useTranslation();
  const name = providerLabel(provider);
  return (
    <div className={styles.head}>
      <span
        className={styles.dot}
        style={{ background: providerColor(provider), opacity: faded ? 0.5 : undefined }}
        aria-hidden="true"
      />
      <h3 className={styles.name}>
        <Link
          className={styles.poolLink}
          href={accountsLink(provider)}
          aria-label={t('dashboard.pools.provider_link', { provider: name })}
        >
          {name}
        </Link>
      </h3>
      <span className={styles.count}>{count}</span>
    </div>
  );
}

function EmptyPool({ provider }: { provider: string }) {
  const { t } = useTranslation();
  return (
    <div className={styles.pool}>
      <PoolHead provider={provider} count={t('dashboard.pools.no_accounts')} faded />
      <div className={styles.emptyBar} aria-hidden="true" />
      <p className={styles.hint}>
        {t('dashboard.pools.empty_hint', { provider: providerLabel(provider) })}
      </p>
    </div>
  );
}

function PoolRow({ pool, nowMs }: { pool: Pool; nowMs: number }) {
  const { t } = useTranslation();
  const color = providerColor(pool.provider);
  const columns = Math.min(3, Math.max(1, pool.accounts.length));
  const resetMs = pool.nextReset ? Date.parse(pool.nextReset.at) : null;
  const runsOut = runsOutView(pool, nowMs);

  return (
    <div className={styles.pool}>
      <PoolHead
        provider={pool.provider}
        count={t('dashboard.pools.accounts', { count: pool.totalAccounts })}
      />
      <p className={styles.left}>
        <b>{formatAccounts(pool.leftNow)}</b>
        <span>
          {pool.usableAccounts === 1
            ? t('dashboard.pools.of_one_usable')
            : t('dashboard.pools.of_usable', { count: pool.usableAccounts })}
        </span>
        <em>{formatPercent(pool.percentLeft)}</em>
      </p>
      <ul
        className={styles.slots}
        style={{ '--slot-columns': columns } as CSSProperties}
        aria-label={t('dashboard.pools.slots_label', { provider: providerLabel(pool.provider) })}
      >
        {pool.accounts.map((account) => (
          <Slot key={account.authIndex} account={account} color={color} nowMs={nowMs} />
        ))}
      </ul>
      {pool.lockedAccounts.count > 0 ? (
        <Callout tone="danger" look="line" announce="off">
          {t(lockedKey(pool), {
            left: formatAccounts(pool.lockedAccounts.left),
            count: pool.lockedAccounts.count,
          })}
        </Callout>
      ) : null}
      {pool.waitingAccounts.count > 0 ? (
        <Callout tone="warning" look="line" icon={<IconClock size={14} />}>
          {waitingText(pool.waitingAccounts, nowMs, t)}
        </Callout>
      ) : null}
      <KeyValue>
        <KeyValueRow label={t('dashboard.pools.next_reset')}>
          {resetMs === null ? (
            <span className={styles.faint}>{t('dashboard.pools.no_reset')}</span>
          ) : (
            <>
              {formatClock(resetMs, nowMs)}{' '}
              <span className={styles.faint}>{formatIn(resetMs, nowMs, t)}</span>
            </>
          )}
        </KeyValueRow>
        <KeyValueRow label={t('dashboard.pools.burn')}>
          {pool.burnPctPerHour > 0
            ? t('dashboard.pools.burn_value', { pct: formatPercent(pool.burnPctPerHour) })
            : t('dashboard.pools.burn_idle')}
        </KeyValueRow>
        <KeyValueRow
          label={t('dashboard.pools.runs_out')}
          tone={runsOut.tone === 'ok' ? undefined : runsOut.tone}
        >
          {t(runsOut.key, { time: runsOut.atMs ? formatClock(runsOut.atMs, nowMs) : '' })}
        </KeyValueRow>
      </KeyValue>
    </div>
  );
}

/** Which accounts hold the locked quota: signed out, disabled, or both. */
function lockedKey(pool: Pool): string {
  const unusable = pool.accounts.filter((a) => a.state === 'signed_out' || a.state === 'disabled');
  if (unusable.length > 0 && unusable.every((a) => a.state === 'signed_out')) {
    return 'dashboard.pools.locked_signed_out';
  }
  if (unusable.length > 0 && unusable.every((a) => a.state === 'disabled')) {
    return 'dashboard.pools.locked_disabled';
  }
  return 'dashboard.pools.locked';
}

const STATE_KEYS: Record<Exclude<PoolAccount['state'], 'serving'>, string> = {
  cooling: 'dashboard.pools.state_cooling',
  signed_out: 'dashboard.pools.state_signed_out',
  disabled: 'dashboard.pools.state_disabled',
};

/** One account's share of its pool: a bar, striped while the account cannot serve. */
function Slot({ account, color, nowMs }: { account: PoolAccount; color: string; nowMs: number }) {
  const { t } = useTranslation();
  const { maskName } = useEmailMask();
  const label = maskName(account.label);
  const pct = formatPercent(account.percentLeft);
  const stateWord = account.state === 'serving' ? '' : t(STATE_KEYS[account.state]);
  const until =
    account.state === 'cooling' && account.until
      ? t('dashboard.pools.until', { time: formatClock(Date.parse(account.until), nowMs) })
      : '';
  const description = [label, t('dashboard.pools.slot_left', { pct }), stateWord, until]
    .filter(Boolean)
    .join(', ');

  return (
    <li className={styles.slot} data-state={account.state} title={description}>
      <span className={styles.bar} aria-hidden="true">
        <i
          style={{
            width: `${Math.max(0, Math.min(100, account.percentLeft))}%`,
            background: color,
          }}
        />
      </span>
      <span className={styles.share} aria-hidden="true">
        <b>{pct}</b> {stateWord ? <span className={styles.state}>{stateWord}</span> : null}
      </span>
      <span className={styles.account} aria-hidden="true">
        {/* An address breaks after its @ first. */}
        {label.split('@').map((part, index) => (
          <Fragment key={index}>
            {index > 0 ? (
              <>
                @<wbr />
              </>
            ) : null}
            {part}
          </Fragment>
        ))}
      </span>
      <span className="visually-hidden">{description}</span>
    </li>
  );
}
