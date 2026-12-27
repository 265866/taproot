import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, List, ListRow, StatusLabel } from 'pergola';
import { Dialog } from '@/components/common/Dialog';
import type { AuthFileRefreshResult } from '@/services/api/authFiles';
import { useEmailMask } from '@/hooks/useEmailMask';
import styles from './AuthFileRefreshResults.module.scss';

export function AuthFileRefreshResultsContent({ results }: { results: AuthFileRefreshResult[] }) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const success = results.filter((result) => result.success).length;
  return (
    <div className={styles.content}>
      <p role="status">
        {results.length === 0
          ? t('auth_files.refresh_all_empty')
          : t('auth_files.refresh_all_summary', { success, failed: results.length - success })}
      </p>
      {results.length > 0 && (
        <List framed>
          {results.map((result, index) => (
            <ListRow
              key={`${result.id}:${index}`}
              title={mask(result.id)}
              end={
                <StatusLabel tone={result.success ? 'ok' : 'danger'}>
                  {t(
                    result.success
                      ? 'auth_files.refresh_result_success'
                      : 'auth_files.refresh_result_failed'
                  )}
                </StatusLabel>
              }
              below={
                !result.success && result.error ? (
                  <p className={styles.error}>{mask(result.error)}</p>
                ) : undefined
              }
            />
          ))}
        </List>
      )}
    </div>
  );
}

export function AuthFileRefreshResults({
  results,
  onClose,
}: {
  results: AuthFileRefreshResult[] | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  // The last results stay while the dialog leaves.
  const [shown, setShown] = useState(results);
  if (results !== null && results !== shown) setShown(results);
  return (
    <Dialog
      open={results !== null}
      title={t('auth_files.refresh_all_results')}
      onClose={onClose}
      closeOnOutside
      footer={
        <Button variant="primary" onClick={onClose}>
          {t('common.close')}
        </Button>
      }
    >
      {shown !== null && <AuthFileRefreshResultsContent results={shown} />}
    </Dialog>
  );
}
