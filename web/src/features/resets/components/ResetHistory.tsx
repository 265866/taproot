import { useTranslation } from 'react-i18next';
import { DataTable, DataTableCell, DataTableHead } from '@/components/ui/DataTable';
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
 * Every claim taproot made, newest first as the server sends them. Rows written by taproot 0.10.x
 * can be dry-run simulations; they keep their Dry run tag and Simulated state.
 */
export function ResetHistory({ history, now }: { history: ResetHistoryEntry[]; now: number }) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  return (
    <Section title={t('resets.history.title')}>
      {history.length === 0 ? (
        <p className={styles.empty}>{t('resets.history.empty')}</p>
      ) : (
        <DataTable>
          <thead>
            <tr>
              <DataTableHead>{t('resets.history.columns.time')}</DataTableHead>
              <DataTableHead>{t('resets.history.columns.account')}</DataTableHead>
              <DataTableHead>{t('resets.history.columns.reset')}</DataTableHead>
              <DataTableHead>{t('resets.history.columns.trigger')}</DataTableHead>
              <DataTableHead>{t('resets.history.columns.result')}</DataTableHead>
              <DataTableHead>{t('resets.history.columns.detail')}</DataTableHead>
            </tr>
          </thead>
          <tbody>
            {history.map((entry) => {
              const at = formatWhen(entry.at, now);
              const outcome = [entry.result, entry.reason].filter(Boolean).join(' · ');
              return (
                <tr key={entry.id}>
                  <DataTableCell title={at?.relative}>{at ? at.absolute : '—'}</DataTableCell>
                  <DataTableCell truncate>{mask(entry.label || entry.authIndex)}</DataTableCell>
                  <DataTableCell truncate>{mask(entry.grantLabel || entry.grantId)}</DataTableCell>
                  <DataTableCell>
                    <span className={styles.historyResult}>
                      {t(`resets.history.trigger.${entry.trigger ?? 'unknown'}`)}
                      {entry.dryRun && (
                        <span className={styles.tag}>{t('resets.history.dry_run')}</span>
                      )}
                    </span>
                  </DataTableCell>
                  <DataTableCell>
                    <span className={styles.historyResult}>
                      {entry.state && (
                        <span className={`${styles.tag} ${STATE_TAG[entry.state]}`}>
                          {t(`resets.history.state.${entry.state}`)}
                        </span>
                      )}
                      {outcome ? <span>{mask(outcome)}</span> : !entry.state && '—'}
                    </span>
                  </DataTableCell>
                  <DataTableCell muted>{entry.detail ? mask(entry.detail) : '—'}</DataTableCell>
                </tr>
              );
            })}
          </tbody>
        </DataTable>
      )}
    </Section>
  );
}
