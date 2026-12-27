import { useTranslation } from 'react-i18next';
import { ConfirmDialog, ConfirmHost, ToastHost } from 'pergola';
import { useNotificationStore } from '@/stores';

/** Toasts and confirmations, once for the whole app. `useNotificationStore` opens them. */
export function AppNotices() {
  const { t } = useTranslation();
  const { id, isOpen, options } = useNotificationStore((state) => state.confirmation);
  const answerConfirmation = useNotificationStore((state) => state.answerConfirmation);
  const hideConfirmation = useNotificationStore((state) => state.hideConfirmation);

  return (
    <>
      <ToastHost />
      <ConfirmHost />
      {options ? (
        <ConfirmDialog
          key={id}
          open={isOpen}
          title={options.title ?? t('common.confirm')}
          body={options.message}
          action={options.confirmText || t('common.confirm')}
          cancel={options.cancelText || t('common.cancel')}
          tone={options.variant === 'danger' ? 'danger' : 'normal'}
          onConfirm={answerConfirmation}
          onResult={(confirmed) => {
            if (!confirmed) options.onCancel?.();
            // An answer may have asked the next question, which stays open.
            if (useNotificationStore.getState().confirmation.id === id) hideConfirmation();
          }}
        />
      ) : null}
    </>
  );
}
