import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Callout, EmptyState } from 'pergola';
import { Dialog } from '@/components/common/Dialog';
import { useEmailMask } from '@/hooks/useEmailMask';
import { computeUnifiedDiff, type UnifiedDiff } from '../lineDiff';
import styles from './DiffModal.module.scss';

type DiffModalProps = {
  open: boolean;
  original: string;
  modified: string;
  /** Why the diff changed while the review was open. */
  notice?: string;
  onConfirm: () => void;
  onCancel: () => void;
  loading?: boolean;
};

export function DiffModal({
  open,
  original,
  modified,
  notice,
  onConfirm,
  onCancel,
  loading = false,
}: DiffModalProps) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();

  const diff = useMemo<UnifiedDiff>(
    () => computeUnifiedDiff(original, modified),
    [original, modified]
  );

  return (
    <Dialog
      open={open}
      title={t('config_management.diff.title')}
      onClose={onCancel}
      size="xl"
      padding="none"
      busy={loading}
      footer={
        <>
          <Button onClick={onCancel} disabled={loading}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" onClick={onConfirm} busy={loading}>
            {t('config_management.diff.confirm')}
          </Button>
        </>
      }
    >
      {notice ? (
        <div className={styles.notice}>
          <Callout tone="warning" announce="now">
            {notice}
          </Callout>
        </div>
      ) : null}
      {diff.hunks.length === 0 ? (
        <EmptyState look="line" title={t('config_management.diff.no_changes')} />
      ) : (
        <>
          <div className={styles.file}>
            <span className={styles.fileName}>config.yaml</span>
            <span className={styles.added}>+{diff.additions}</span>
            <span className={styles.removed}>-{diff.deletions}</span>
          </div>
          <div className={styles.lines}>
            {diff.hunks.map((hunk, hunkIdx) => (
              <div key={hunkIdx}>
                <div className={styles.hunk}>
                  @@ -{hunk.oldStart},{hunk.oldCount} +{hunk.newStart},{hunk.newCount} @@
                </div>
                {hunk.lines.map((line, lineIdx) => (
                  <div key={`${hunkIdx}-${lineIdx}`} className={styles.line} data-type={line.type}>
                    <span className={styles.number}>{line.oldNum ?? ''}</span>
                    <span className={styles.number}>{line.newNum ?? ''}</span>
                    <span className={styles.sign}>
                      {line.type === 'deletion' ? '-' : line.type === 'addition' ? '+' : ' '}
                    </span>
                    <code className={styles.text}>
                      {mask(line.text) || ' '}
                      {line.noNewline ? (
                        <span className={styles.noNewline}>
                          {t('config_management.diff.no_newline')}
                        </span>
                      ) : null}
                    </code>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </>
      )}
    </Dialog>
  );
}
