import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Collapsible, IconRefresh, List, ListRow } from 'pergola';
import type { AuthFileCooldownSnapshot } from '@/types/authFile';
import { createSharedClock } from '@/utils/time/sharedClock';
import { formatDateTimeValue } from '@/utils/format';
import { cooldownReasonKey, summarizeCooldowns } from '@/features/authFiles/cooldowns';
import styles from './AuthFileCooldownSection.module.scss';

// One timer for visible cooldown cards, never one interval/request per credential.
const clock = createSharedClock({ intervalMs: 1000 });

export type AuthFileCooldownSectionProps = {
  snapshot?: AuthFileCooldownSnapshot;
  resetting?: boolean;
  resetDisabled?: boolean;
  onReset?: () => void;
};

export function AuthFileCooldownSection({
  snapshot,
  resetting = false,
  resetDisabled = false,
  onReset,
}: AuthFileCooldownSectionProps) {
  const { t } = useTranslation();
  if (!snapshot) return null; // Old backend: no claim about cooldown support or health.
  if (snapshot.records === null) {
    return <p className={styles.unknown}>{t('auth_files.cooldown_unknown')}</p>;
  }
  if (snapshot.records.length === 0) return null;
  return (
    <CooldownDetails
      snapshot={snapshot}
      resetting={resetting}
      resetDisabled={resetDisabled}
      onReset={onReset}
    />
  );
}

function CooldownDetails({
  snapshot,
  resetting,
  resetDisabled,
  onReset,
}: {
  snapshot: AuthFileCooldownSnapshot;
  resetting: boolean;
  resetDisabled: boolean;
  onReset?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const now = useSyncExternalStore(clock.subscribe, clock.getSnapshot, clock.getSnapshot);
  const { rows, modelCount, credentialWide, earliestSeconds } = summarizeCooldowns(snapshot, now);
  const elapsed = earliestSeconds === 0;
  const duration = (seconds: number) => {
    if (seconds < 60) return t('auth_files.cooldown_seconds', { count: seconds });
    if (seconds < 3600) return t('auth_files.cooldown_minutes', { count: Math.ceil(seconds / 60) });
    return t('auth_files.cooldown_hours', { count: Math.ceil(seconds / 3600) });
  };
  const scopeLabel = credentialWide
    ? modelCount > 0
      ? t('auth_files.cooldown_credential_and_models', { count: modelCount })
      : t('auth_files.cooldown_credential')
    : t('auth_files.cooldown_models', { count: modelCount });

  return (
    <div className={styles.section}>
      <Collapsible
        look="text"
        keepMounted
        summary={
          <span className={styles.summary}>
            <strong data-elapsed={elapsed || undefined}>
              {elapsed ? t('auth_files.cooldown_elapsed') : scopeLabel}
            </strong>
            <span>
              {elapsed
                ? t('auth_files.cooldown_refresh_hint')
                : t('auth_files.cooldown_earliest', { time: duration(earliestSeconds) })}
            </span>
          </span>
        }
      >
        <div className={styles.body}>
          <List framed>
            {rows.map(({ record, remainingSeconds }, index) => (
              <ListRow
                key={`${record.scope}:${record.modelKey ?? ''}:${index}`}
                title={
                  record.scope === 'credential'
                    ? t('auth_files.cooldown_scope_credential')
                    : record.modelKey
                }
                end={
                  remainingSeconds > 0
                    ? duration(remainingSeconds)
                    : t('auth_files.cooldown_timer_elapsed')
                }
                detail={
                  <>
                    <span className={styles.reason}>
                      <span>{t(cooldownReasonKey(record.reason))}</span>
                      {record.httpStatus !== undefined && (
                        <span>
                          {t('auth_files.cooldown_http_status', { status: record.httpStatus })}
                        </span>
                      )}
                      {record.backoffLevel !== undefined && (
                        <span>
                          {t('auth_files.cooldown_backoff', { level: record.backoffLevel })}
                        </span>
                      )}
                    </span>
                    <span>
                      {t('auth_files.cooldown_deadline')}{' '}
                      <time dateTime={record.retryAt}>
                        {formatDateTimeValue(record.retryAt, i18n.language)}
                      </time>
                    </span>
                  </>
                }
              />
            ))}
          </List>
          {snapshot.observedAt && (
            <p>
              {t('auth_files.cooldown_observed')}{' '}
              <time dateTime={snapshot.observedAt}>
                {formatDateTimeValue(snapshot.observedAt, i18n.language)}
              </time>
            </p>
          )}
          <p>{t('auth_files.cooldown_note')}</p>
          {onReset && (
            <Button
              size="sm"
              icon={<IconRefresh size={14} />}
              onClick={onReset}
              busy={resetting}
              disabled={resetDisabled}
              title={t('auth_files.cooldown_reset_hint')}
            >
              {t('auth_files.cooldown_reset_button')}
            </Button>
          )}
        </div>
      </Collapsible>
    </div>
  );
}
