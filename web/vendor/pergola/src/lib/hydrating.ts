import { useLayoutEffect, useRef, useSyncExternalStore } from "react";

const never = () => () => {};

/** True on a server, and in the browser for the one draw that takes over what a server drew. */
export const useHydrating = (): boolean =>
  useSyncExternalStore(
    never,
    () => false,
    () => true,
  );

/**
 * Runs once as a page that a server drew is taken over. Somebody may have typed or chosen by then. The
 * browser shows it, and React tells nobody. The next draw puts the app's own value back, so whatever is to
 * stay has to reach the app from here, before anything can be pressed.
 */
export function useEarly(take: () => void): void {
  const hydrating = useHydrating();
  const isTaken = useRef(false);
  useLayoutEffect(() => {
    if (!hydrating || isTaken.current) return;
    isTaken.current = true;
    take();
  });
}
