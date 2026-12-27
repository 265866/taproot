import { useTranslation } from 'react-i18next';
import { useEmailMask } from '@/hooks/useEmailMask';

/**
 * While emails are hidden, a field that holds one shows it masked and can't be typed in, because
 * its real value would be in the page. The draft keeps the real value. `hint` says how to unlock it.
 */
export function useMaskedField() {
  const { t } = useTranslation();
  const { mask, showEmails } = useEmailMask();
  const hides = (value: string) => !showEmails && mask(value) !== value;
  return {
    hides,
    /** What the field shows, and whether it is locked. */
    shown: (value: string) => ({
      value: hides(value) ? mask(value) : value,
      readOnly: hides(value),
    }),
    hint: <T>(value: string, otherwise?: T) =>
      hides(value) ? t('common.email_hidden_field') : otherwise,
  };
}
