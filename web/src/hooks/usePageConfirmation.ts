import { useCallback, useEffect, useRef } from 'react';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';
import { useNotificationStore, type ConfirmationOptions } from '@/stores/useNotificationStore';

/** `showConfirmation` for a page: its question does not outlive it. */
export function usePageConfirmation(): (options: ConfirmationOptions) => () => void {
  const showConfirmation = useNotificationStore((state) => state.showConfirmation);
  const withdraw = useRef<(() => void) | null>(null);
  // A page that slides out, or lies under another one, stays mounted, but it is left.
  const isCurrentLayer = usePageTransitionLayer()?.isCurrentLayer ?? true;
  useEffect(() => {
    if (!isCurrentLayer) return;
    return () => {
      withdraw.current?.();
    };
  }, [isCurrentLayer]);
  return useCallback(
    (options) => {
      withdraw.current = showConfirmation(options);
      return withdraw.current;
    },
    [showConfirmation]
  );
}
