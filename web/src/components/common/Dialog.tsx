import { useEffect, useState, useSyncExternalStore } from 'react';
import { Callout, Dialog as PergolaDialog, dismissToast, type DialogProps } from 'pergola';
import { useNotificationStore } from '@/stores';

/** As long as a toast stays that nobody has to do anything about. */
const QUIET_MS = 4000;

const onVisibility = (listener: () => void) => {
  document.addEventListener('visibilitychange', listener);
  return () => document.removeEventListener('visibilitychange', listener);
};

/**
 * Pergola's dialog, which also shows the newest notice that came while it was open. Under a dialog
 * only a failure shows as a toast. The others wait until it closes, so a copied text or a save that
 * the server did not confirm would say nothing to somebody who is still in the dialog.
 */
export function Dialog({ status, ...props }: DialogProps) {
  const { open } = props;
  const latest = useNotificationStore((state) => state.latest);
  /** What came before it opened, or was read in it, is not shown here. */
  const [read, setRead] = useState(latest?.id ?? 0);
  const newest = latest?.id ?? 0;
  if (!open && read !== newest) setRead(newest);
  const notice = open && latest && latest.id > read && latest.type !== 'error' ? latest : null;

  const { id, toast, duration = QUIET_MS } = notice ?? {};
  const leaves = notice?.type === 'success' || notice?.type === 'info';
  const dismiss = () => {
    if (id === undefined || toast === undefined) return;
    setRead(id);
    // It was read here, and must not come again once the dialog closes.
    dismissToast(toast);
  };
  // As with a toast, time stands still while nobody can see it.
  const hidden = useSyncExternalStore(
    onVisibility,
    () => document.hidden,
    () => false
  );
  useEffect(() => {
    if (hidden || !leaves || id === undefined || toast === undefined) return;
    const timer = setTimeout(() => {
      setRead(id);
      dismissToast(toast);
    }, duration);
    return () => clearTimeout(timer);
  }, [hidden, leaves, id, toast, duration]);

  return (
    <PergolaDialog
      {...props}
      status={
        notice ? (
          <>
            {status}
            <Callout
              key={notice.id}
              tone={notice.type === 'success' ? 'ok' : notice.type === 'info' ? 'info' : 'warning'}
              look="line"
              announce="soon"
              onDismiss={dismiss}
            >
              {notice.message}
            </Callout>
          </>
        ) : (
          status
        )
      }
    />
  );
}
