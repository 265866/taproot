import { useTranslation } from 'react-i18next';
import { DataTable, DataTableCell, DataTableHead } from '@/components/ui/DataTable';
import { Section } from '@/components/ui/Section';
import { SeverityTag } from '@/components/ui/SeverityTag';
import { useEmailMask } from '@/hooks/useEmailMask';
import type { ResetAccount, ResetChoiceUpdate, ResetGrant } from '@/services/api/resets';
import type { AuthFileItem } from '@/types';
import { fileForAccount, formatPercent, formatWhen, grantName } from '../model';
import { GrantChoiceControl } from './GrantChoiceControl';
import { ManualResets } from './ManualResets';
import styles from '../ResetsPage.module.scss';

interface AccountResetsProps {
  account: ResetAccount;
  /** The credential files, or null while they load. */
  files: AuthFileItem[] | null;
  /** The grant the plan would spend next on this account. */
  candidate: string | null;
  busyChoices: ReadonlySet<string>;
  onChoice: (update: ResetChoiceUpdate) => void;
  onRedeemed: () => void;
  grantReads: number;
  now: number;
}

const STATE_TAG: Record<string, string> = {
  serving: styles.tagOk,
  cooling: styles.tagWarning,
  signed_out: styles.tagDanger,
  disabled: '',
};

/** One account: its week, its state, a row per grant with the user's choice, and manual redeem. */
export function AccountResets({
  account,
  files,
  candidate,
  busyChoices,
  onChoice,
  onRedeemed,
  grantReads,
  now,
}: AccountResetsProps) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const name = mask(
    account.label || account.email || t('resets.account.unnamed', { authIndex: account.authIndex })
  );
  const weeklyReset = formatWhen(account.weekly?.resetsAt ?? null, now);
  const readAt = formatWhen(account.read.at, now);
  const cooldown = formatWhen(account.cooldownUntil, now);
  const cooling = cooldown !== null && Date.parse(account.cooldownUntil ?? '') > now;
  const file = files ? fileForAccount(files, account.authIndex) : null;
  const readFailure = account.read.error
    ? mask(t('resets.account.read_error', { message: account.read.error }))
    : null;

  return (
    <Section
      title={name}
      caption={
        <span className={[styles.tag, STATE_TAG[account.state ?? ''] ?? ''].join(' ')}>
          {t(`resets.account.state.${account.state ?? 'unknown'}`)}
        </span>
      }
    >
      <p className={styles.accountMeta}>
        <span>
          {account.weekly
            ? t('resets.account.weekly', { percent: formatPercent(account.weekly.utilization) })
            : t('resets.account.weekly_unknown')}
          {weeklyReset && <> · {t('resets.account.weekly_resets', weeklyReset)}</>}
        </span>
        {account.fillHours !== null && (
          <span>{t('resets.account.fill', { hours: Math.round(account.fillHours) })}</span>
        )}
        <span>
          {readAt
            ? t('resets.account.read_at', { relative: readAt.relative })
            : t('resets.account.read_never')}
        </span>
        {cooling && cooldown && <span>{t('resets.account.cooldown', cooldown)}</span>}
        {readFailure && <span className={styles.metaError}>{readFailure}</span>}
      </p>
      {account.grants.length === 0 ? (
        <p className={styles.empty}>{t('resets.account.no_grants')}</p>
      ) : (
        <DataTable className={styles.grants}>
          <thead>
            <tr>
              <DataTableHead>{t('resets.columns.reset')}</DataTableHead>
              <DataTableHead>{t('resets.columns.kind')}</DataTableHead>
              <DataTableHead numeric>{t('resets.columns.refill')}</DataTableHead>
              <DataTableHead>{t('resets.columns.expires')}</DataTableHead>
              <DataTableHead>{t('resets.columns.now')}</DataTableHead>
              <DataTableHead>{t('resets.columns.choice')}</DataTableHead>
            </tr>
          </thead>
          <tbody>
            {account.grants.map((grant) => (
              <GrantRow
                key={grant.id}
                account={account}
                grant={grant}
                accountName={name}
                planned={candidate === grant.id}
                busy={busyChoices.has(`${account.authIndex}/${grant.id}`)}
                onChoice={onChoice}
                now={now}
              />
            ))}
          </tbody>
        </DataTable>
      )}
      <div className={styles.manual}>
        <h3 className={styles.manualTitle}>{t('resets.manual.title')}</h3>
        {files === null ? (
          <p className={styles.hint}>{t('resets.manual.files_loading')}</p>
        ) : file ? (
          <ManualResets
            file={file}
            name={name}
            refreshToken={grantReads}
            onRedeemed={onRedeemed}
            now={now}
          />
        ) : (
          <p className={styles.hint}>{t('resets.manual.no_file')}</p>
        )}
      </div>
    </Section>
  );
}

function GrantRow({
  account,
  accountName,
  grant,
  planned,
  busy,
  onChoice,
  now,
}: {
  account: ResetAccount;
  /** Already masked when emails are hidden. */
  accountName: string;
  grant: ResetGrant;
  planned: boolean;
  busy: boolean;
  onChoice: (update: ResetChoiceUpdate) => void;
  now: number;
}) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const label = mask(grantName(grant, t(`resets.kind_name.${grant.kind}`)));
  const expires = formatWhen(grant.endsAt, now);
  return (
    <tr>
      <DataTableCell data-label={t('resets.columns.reset')}>
        <span className={styles.nameCell}>
          <span>{label}</span>
          {grant.next && <span className={styles.tag}>{t('resets.next')}</span>}
          {planned && (
            <span className={`${styles.tag} ${styles.tagWarning}`}>{t('resets.planned')}</span>
          )}
        </span>
        {grant.resetsLeft !== null && grant.resetsLeft > 1 && (
          <span className={styles.sub}>{t('resets.left', { count: grant.resetsLeft })}</span>
        )}
      </DataTableCell>
      <DataTableCell data-label={t('resets.columns.kind')}>
        {t(`resets.kind.${grant.kind}`)}
      </DataTableCell>
      <DataTableCell data-label={t('resets.columns.refill')} numeric>
        {grant.refill === null
          ? '—'
          : t('resets.refill_value', { percent: formatPercent(grant.refill) })}
      </DataTableCell>
      <DataTableCell data-label={t('resets.columns.expires')}>
        <span className={styles.nameCell}>
          <span title={expires?.absolute}>
            {expires ? expires.relative : t('resets.no_expiry')}
          </span>
          {grant.atRisk && <SeverityTag severity="at_risk" />}
        </span>
        {expires && <span className={styles.sub}>{expires.absolute}</span>}
      </DataTableCell>
      <DataTableCell data-label={t('resets.columns.now')}>
        {grant.blockedReason ? (
          <span className={styles.blocked}>{mask(grant.blockedReason)}</span>
        ) : grant.usableNow ? (
          t('resets.usable')
        ) : (
          <span className={styles.blocked}>{t('resets.not_usable')}</span>
        )}
      </DataTableCell>
      <DataTableCell data-label={t('resets.columns.choice')}>
        {grant.automatable ? (
          <GrantChoiceControl
            authIndex={account.authIndex}
            grant={grant}
            name={label}
            accountName={accountName}
            busy={busy}
            onChoice={onChoice}
            now={now}
          />
        ) : (
          <span className={styles.blocked}>{t('resets.manual_only')}</span>
        )}
      </DataTableCell>
    </tr>
  );
}
