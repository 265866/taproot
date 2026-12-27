import { useCallback, useEffect, useRef } from 'react';
import { useNotificationStore, type ConfirmationOptions } from '@/stores/useNotificationStore';

/** `showConfirmation` for a page: its question does not outlive it. */
export function usePageConfirmation(): (options: ConfirmationOptions) => () => void {
  const showConfirmation = useNotificationStore((state) => state.showConfirmation);
  const withdraw = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      withdraw.current?.();
    },
    []
  );
  return useCallback(
    (options) => {
      withdraw.current = showConfirmation(options);
      return withdraw.current;
    },
    [showConfirmation]
  );
}
