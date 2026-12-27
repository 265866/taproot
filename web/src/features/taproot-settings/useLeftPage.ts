import { useEffect, useRef, type RefObject } from 'react';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';

/**
 * True once the page is left, also while it slides out. A write that fails after that has only a toast
 * to say so.
 */
export function useLeftPage(): RefObject<boolean> {
  const left = useRef(false);
  const isCurrentLayer = usePageTransitionLayer()?.isCurrentLayer ?? true;
  useEffect(() => {
    if (!isCurrentLayer) return;
    left.current = false;
    return () => {
      left.current = true;
    };
  }, [isCurrentLayer]);
  return left;
}
