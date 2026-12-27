import { useTranslation } from 'react-i18next';
import {
  Badge,
  EmptyState,
  List,
  ListRow,
  MetaRow,
  Section,
  StatusLabel,
  type Tone,
} from 'pergola';
import { useEmailMask } from '@/hooks/useEmailMask';
import type { ResetHistoryEntry } from '@/services/api/resets';
import { formatWhen } from '../model';

const STATE_TONE: Record<string, Tone> = {
  settled: 'ok',
  unknown: 'danger',
  pending: 'warning',
  failed: 'warning',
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
        <EmptyState look="line" title={t('resets.history.empty')} />
      ) : (
        <List label={t('resets.history.title')}>
          {history.map((entry) => {
            const at = formatWhen(entry.at, now);
            const outcome = [entry.result, entry.reason].filter(Boolean).join(' · ');
            return (
              <ListRow
                key={entry.id}
                title={mask(
                  t('resets.history.what', {
                    reset: entry.grantLabel || entry.grantId,
                    account: entry.label || entry.authIndex,
                  })
                )}
                tags={
                  <>
                    {entry.state && (
                      <StatusLabel look="pill" tone={STATE_TONE[entry.state] ?? 'neutral'}>
                        {t(`resets.history.state.${entry.state}`)}
                      </StatusLabel>
                    )}
                    {entry.dryRun && <Badge>{t('resets.history.dry_run')}</Badge>}
                  </>
                }
                detail={
                  <MetaRow>
                    {at ? at.absolute : '—'}
                    {t(`resets.history.trigger.${entry.trigger ?? 'unknown'}`)}
                    {outcome ? mask(outcome) : null}
                  </MetaRow>
                }
                below={entry.detail ? mask(entry.detail) : undefined}
              />
            );
          })}
        </List>
      )}
    </Section>
  );
}
