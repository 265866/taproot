import { useCallback, useSyncExternalStore } from "react";

/** The library's own breakpoints. CSS uses the same numbers. */
export const PHONE_QUERY = "(max-width: 767.98px)";
export const RAIL_QUERY = "(min-width: 1192px)";
export const TOUCH_QUERY = "(pointer: coarse)";

/**
 * Whether a media query matches, correct on the first paint in a browser. On a server, and while
 * hydrating, it returns `onServer`: false unless given. Pass null to render both layouts there.
 */
export function useMediaQuery(query: string): boolean;
export function useMediaQuery<T>(query: string, onServer: T): boolean | T;
export function useMediaQuery(query: string, onServer: unknown = false): unknown {
  const subscribe = useCallback(
    (listener: () => void) => {
      if (typeof window.matchMedia !== "function") return () => {};
      const list = window.matchMedia(query);
      list.addEventListener("change", listener);
      return () => list.removeEventListener("change", listener);
    },
    [query],
  );
  return useSyncExternalStore<unknown>(
    subscribe,
    () => typeof window.matchMedia === "function" && window.matchMedia(query).matches,
    () => onServer,
  );
}
