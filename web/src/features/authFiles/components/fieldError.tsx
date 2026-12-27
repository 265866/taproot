import type { ReactNode } from 'react';
import styles from './AuthFileDetailsForm.module.scss';

/**
 * An error for a `FormField` that keeps the field's hint. Pergola's field shows one or the other, and
 * these hints say what a person needs to correct the value, such as why it can't be typed in.
 */
export const errorWithHint = (error: string | null | undefined, hint: ReactNode): ReactNode =>
  error ? (
    <>
      {error} <span className={styles.keptHint}>{hint}</span>
    </>
  ) : undefined;
