import type { ReactNode } from 'react';
import styles from './BlockedGroup.module.scss';

/**
 * Blocks every control inside at once. Pergola's `Switch` and `SegmentedControl` have no plain
 * `disabled`, and a reason under each of them would repeat what the page already says.
 */
export function BlockedGroup({ blocked, children }: { blocked: boolean; children: ReactNode }) {
  return (
    <fieldset className={styles.group} role="none" disabled={blocked}>
      {children}
    </fieldset>
  );
}
