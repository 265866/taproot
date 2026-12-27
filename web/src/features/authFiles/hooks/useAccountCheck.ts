import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { apiClient } from '@/services/api';
import { useNotificationStore } from '@/stores';
import type { AuthFileItem } from '@/types';
import { isStillListed, showCredentials } from '../accountIdentity';
import { readCredentials } from '../readCredentials';
import { useVisit } from './useVisit';

/** Says why a change to accounts was not sent. */
export function useNotSent() {
  const { t } = useTranslation();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const notifyChanged = useCallback(
    (name: string) =>
      showNotification(
        t('auth_files.changed_not_sent', {
          defaultValue: '{{name}} changed or was removed in the meantime, so nothing was sent.',
          name,
        }),
        'warning'
      ),
    [showNotification, t]
  );
  const notifySomeChanged = useCallback(
    () =>
      showNotification(
        t('auth_files.some_changed_not_sent', {
          defaultValue:
            'Some of these accounts changed or were removed in the meantime, so nothing was sent.',
        }),
        'warning'
      ),
    [showNotification, t]
  );
  const notifyLeft = useCallback(
    () =>
      showNotification(
        t('auth_files.left_not_sent', {
          defaultValue: 'You left the page before the account was checked, so nothing was sent.',
        }),
        'warning'
      ),
    [showNotification, t]
  );
  return { notifyChanged, notifySomeChanged, notifyLeft };
}

/**
 * Reads the credentials right before a write to one account, and resolves to whether it may be sent:
 * the file still holds that account, and the page is still open. Otherwise it says why not, and the
 * lists on the page show what is there now.
 */
export function useAccountCheck() {
  const visit = useVisit();
  const { notifyChanged, notifyLeft } = useNotSent();
  return useCallback(
    async (asked: AuthFileItem, name = asked.name): Promise<boolean> => {
      const isHere = visit();
      const revision = apiClient.getConnectionRevision();
      const now = await readCredentials();
      if (revision !== apiClient.getConnectionRevision()) return false;
      if (!isHere()) {
        notifyLeft();
        return false;
      }
      if (isStillListed(asked, now)) return true;
      notifyChanged(name);
      showCredentials(now);
      return false;
    },
    [notifyChanged, notifyLeft, visit]
  );
}
