import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { SignInScreen } from 'pergola';
import { TaprootMark } from '@/components/common/TaprootMark';
import styles from './Door.module.scss';

/**
 * A screen before the dashboard: why this device is not in, or how it gets in. Pergola's sign-in
 * card draws it. The forms stay the doors' own, because each has its own rule for when it may be sent.
 */
export function Door({
  title,
  role,
  children,
}: {
  title: string;
  /** Announces the screen when it comes: a refusal at once, and a state in its turn. */
  role?: 'alert' | 'status';
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const name = t('title.main');
  return (
    <div role={role}>
      <SignInScreen brand={{ name, mark: <TaprootMark /> }} title={title} documentTitle={name}>
        <div className={`${styles.body} ${styles.door}`}>{children}</div>
      </SignInScreen>
    </div>
  );
}
