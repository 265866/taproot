import { useTranslation } from 'react-i18next';
import { Section } from '@/components/ui/Section';
import { useEmailMask } from '@/hooks/useEmailMask';
import type { ResetHistoryEntry } from '@/services/api/resets';
import { formatWhen } from '../model';
import styles from '../ResetsPage.module.scss';

const STATE_TAG: Record<string, string> = {
  settled: styles.tagOk,
  unknown: styles.tagDanger,
  pending: styles.tagWarning,
  abandoned: '',
  simulated: '',
  failed: styles.tagWarning,
};

/**
 * Every claim taproot made, newest first as the server sends them, one line each. Rows written by
 * taproot 0.10.x can be dry-run simulations; they keep their Dry run tag and Simulated state.
 */
export function ResetHistory({ history, now }: { history: ResetHistoryEntry[]; now: number }) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  return (
    <Section title={t('resets.history.title')}>
      {history.length === 0 ? (
        <p className={styles.empty}>{t('resets.history.empty')}</p>
      ) : (
        <ul className={styles.history}>
          {history.map((entry) => {
            const at = formatWhen(entry.at, now);
            const outcome = [entry.result, entry.reason].filter(Boolean).join(' · ');
            return (
              <li key={entry.id} className={styles.historyRow}>
                <div className={styles.historyMain}>
                  {entry.state && (
                    <span className={`${styles.tag} ${STATE_TAG[entry.state]}`}>
                      {t(`resets.history.state.${entry.state}`)}
                    </span>
                  )}
                  {entry.dryRun && (
                    <span className={styles.tag}>{t('resets.history.dry_run')}</span>
                  )}
                  <span className={styles.historyWhat}>
                    {mask(
                      t('resets.history.what', {
                        reset: entry.grantLabel || entry.grantId,
                        account: entry.label || entry.authIndex,
                      })
                    )}
                  </span>
                </div>
                <div className={styles.historyMeta}>
                  <span title={at?.absolute}>{at ? at.absolute : '—'}</span>
                  <span>{t(`resets.history.trigger.${entry.trigger ?? 'unknown'}`)}</span>
                  {outcome && <span>{mask(outcome)}</span>}
                </div>
                {entry.detail && <p className={styles.historyDetail}>{mask(entry.detail)}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}
