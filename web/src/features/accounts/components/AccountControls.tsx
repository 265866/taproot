import { useTranslation } from 'react-i18next';
import { Button, IconChevronRight, StatusLabel, Switch, type Tone } from 'pergola';
import { ProviderStatusBar } from '@/components/providers/ProviderStatusBar';
import type { StatusBarData } from '@/utils/recentRequests';
import type { AccountHealth } from '../model';
import bar from './statusBar.module.scss';
import styles from './AccountControls.module.scss';

const HEALTH_TONES: Record<AccountHealth, Tone> = {
  healthy: 'ok',
  cooling: 'warning',
  blocked: 'danger',
  problem: 'danger',
  disabled: 'neutral',
};

interface AccountControlsProps {
  health: AccountHealth;
  /** The account's display name, already masked when emails are hidden. */
  name: string;
  /** The credential's status message, already masked; shown as the health tooltip. */
  statusMessage: string;
  statusData: StatusBarData | null;
  /** The switch's state; null when the account has no switch (no file, or a runtime credential). */
  enabled: boolean | null;
  /** The account has just changed, and nothing acts on it before the next read. */
  held: boolean;
  toggleDisabled: boolean;
  onToggle: (enabled: boolean) => void;
  onManage: () => void;
}

/** A row's right-hand side: health, recent requests, the enable switch, and Manage. */
export function AccountControls({
  health,
  name,
  statusMessage,
  statusData,
  enabled,
  held,
  toggleDisabled,
  onToggle,
  onManage,
}: AccountControlsProps) {
  const { t } = useTranslation();
  return (
    <div className={styles.controls}>
      <div className={styles.status}>
        <span data-health={health} title={statusMessage || undefined}>
          <StatusLabel tone={HEALTH_TONES[health]} look="dot">
            {t(`accounts.health.${health}`)}
          </StatusLabel>
        </span>
        {statusData && (
          <div
            className={`${bar.compact} ${styles.requests}`}
            title={t('accounts.recent_requests')}
          >
            <ProviderStatusBar statusData={statusData} styles={bar} />
          </div>
        )}
      </div>
      <div className={styles.actions}>
        {enabled !== null && (
          // The switch alone is 40px wide; a press anywhere on its label works it too.
          <label className={styles.enable}>
            <Switch
              label={t('accounts.enable', { name })}
              hideLabel
              checked={enabled}
              busy={toggleDisabled}
              onChange={onToggle}
            />
          </label>
        )}
        <Button
          variant="ghost"
          size="sm"
          className={styles.manage}
          iconEnd={<IconChevronRight size={14} />}
          aria-label={t('accounts.manage_aria', { name })}
          aria-haspopup="dialog"
          disabled={held}
          onClick={onManage}
        >
          {t('accounts.manage')}
        </Button>
      </div>
    </div>
  );
}
