import type { ReactNode } from 'react';
import { Card, Collapsible as Fold } from 'pergola';
import { FOLD_ATTRIBUTE } from './fold';
import styles from './Field.module.scss';

/** A folded group of settings. Its fields stay in the page, so a jump finds them. */
export function Collapsible({
  label,
  hint,
  defaultOpen = false,
  children,
}: {
  label: string;
  hint?: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={styles.fold} {...{ [FOLD_ATTRIBUTE]: '' }}>
      <Card as="div" padding="none">
        <Fold
          keepMounted
          defaultOpen={defaultOpen}
          summary={
            <span className={styles.foldSummary}>
              {label}
              {hint ? <span className={styles.foldHint}>{hint}</span> : null}
            </span>
          }
        >
          {children}
        </Fold>
      </Card>
    </div>
  );
}
