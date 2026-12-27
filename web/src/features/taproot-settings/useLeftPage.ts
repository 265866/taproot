import { useEffect, useRef, type RefObject } from 'react';

/** True once the page is gone. A write that fails after that has only a toast to say so. */
export function useLeftPage(): RefObject<boolean> {
  const left = useRef(false);
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
    };
  }, []);
  return left;
}
