import { useCallback, useRef, useSyncExternalStore } from "react";

const listeners = new Set<() => void>();

function read(key: string): boolean | null {
  try {
    const stored = window.localStorage.getItem(key);
    return stored === null ? null : stored === "true";
  } catch {
    return null;
  }
}

/** A yes or no that survives a reload. With storage blocked, it lasts until the page closes. */
export function useStoredFlag(
  key: string,
  fallback: boolean,
): readonly [boolean, (value: boolean) => void] {
  const unsaved = useRef<boolean | null>(null);
  const subscribe = useCallback((listener: () => void) => {
    listeners.add(listener);
    window.addEventListener("storage", listener);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", listener);
    };
  }, []);
  const value = useSyncExternalStore(
    subscribe,
    () => unsaved.current ?? read(key) ?? fallback,
    () => fallback,
  );
  const set = useCallback(
    (next: boolean) => {
      try {
        window.localStorage.setItem(key, String(next));
        unsaved.current = null;
      } catch {
        unsaved.current = next;
      }
      for (const listener of [...listeners]) listener();
    },
    [key],
  );
  return [value, set];
}
