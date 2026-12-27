import { useTranslation } from 'react-i18next';
import { Button, IconRefresh } from 'pergola';
import { IconTimer } from '@/components/ui/icons';
import { REFRESHABLE_PROVIDERS, type RefreshTarget } from '../useQuotaRefresh';
import styles from './QuotaActions.module.scss';

interface QuotaActionsProps {
  provider: string;
  /** Refresh target; its name is already masked when emails are hidden. */
  target: RefreshTarget;
  refreshing: boolean;
  refreshLocked: boolean;
  onRefresh: (target: RefreshTarget) => void;
}

/**
 * Refresh quota for providers taproot can poll, for an account without the Claude limits block:
 * a Claude account without a credential file, Codex, and the rest.
 */
export function QuotaActions({
  provider,
  target,
  refreshing,
  refreshLocked,
  onRefresh,
}: QuotaActionsProps) {
  const { t } = useTranslation();

  const refreshButton = REFRESHABLE_PROVIDERS.has(provider) ? (
    <Button
      size="sm"
      icon={<IconRefresh size={14} />}
      busy={refreshing}
      disabled={refreshLocked}
      onClick={() => onRefresh(target)}
    >
      {refreshing ? t('taproot_quota.ledger.refreshing') : t('taproot_quota.ledger.refresh_quota')}
    </Button>
  ) : null;

  // Codex reset credits live on the provider's live card, which the caller shows beside this.
  if (provider === 'codex') {
    return <div className={styles.actions}>{refreshButton}</div>;
  }

  const reasonKey =
    provider === 'claude'
      ? 'taproot_quota.ledger.reset_reason.unknown'
      : 'taproot_quota.ledger.reset_reason.unsupported';
  return (
    <div className={styles.side}>
      <p className={styles.grants}>
        {t('taproot_quota.ledger.resets_remaining')}{' '}
        <strong>{t('taproot_quota.ledger.unknown')}</strong>
      </p>
      <div className={styles.actions}>
        <Button size="sm" icon={<IconTimer size={14} />} disabledReason={t(reasonKey)}>
          {t('taproot_quota.ledger.reset_limits')}
        </Button>
        {refreshButton}
      </div>
    </div>
  );
}
