import { useTranslation } from 'react-i18next';
import { Switch } from 'pergola';
import { usePrivacyStore, useShowEmails } from '@/stores/usePrivacyStore';
import styles from './MainLayout.module.scss';

/**
 * The one switch that shows or hides account emails on every page. It lives in the sidebar's
 * footer and starts off on every page load (see `usePrivacyStore`). Folded, the sidebar shows the
 * switch alone, and its tooltip says what it is and how it stands.
 */
export function ShowEmailsSwitch({ collapsed }: { collapsed: boolean }) {
  const { t } = useTranslation();
  const showEmails = useShowEmails();
  const toggleShowEmails = usePrivacyStore((state) => state.toggleShowEmails);
  const label = t('sidebar.show_emails');
  const state = t(showEmails ? 'sidebar.show_emails_on' : 'sidebar.show_emails_off');
  return (
    <div
      className={styles.showEmails}
      data-collapsed={collapsed || undefined}
      data-tip={`${label}. ${state}`}
    >
      <Switch
        size="sm"
        label={label}
        hideLabel={collapsed}
        checked={showEmails}
        onChange={toggleShowEmails}
      />
    </div>
  );
}
