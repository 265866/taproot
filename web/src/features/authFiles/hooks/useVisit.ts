import { useCallback, useEffect, useRef } from 'react';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';

/**
 * Whether the page is still open. The function it returns is called when something starts, and what
 * that returns says later whether the page has stayed open since. A page that slides out is left.
 */
export function useVisit(): () => () => boolean {
  const isCurrentLayer = usePageTransitionLayer()?.isCurrentLayer ?? true;
  const visit = useRef<object | null>(null);
  useEffect(() => {
    if (!isCurrentLayer) return;
    visit.current = {};
    return () => {
      visit.current = null;
    };
  }, [isCurrentLayer]);
  return useCallback(() => {
    const started = visit.current;
    return () => started !== null && visit.current === started;
  }, []);
}
