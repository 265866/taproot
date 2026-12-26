import { DEFAULT_THEME_KEY, type ThemeChoice } from "./script";

export type ThemeMode = "dark" | "light";

export interface ThemeOptions {
  /** The localStorage key the choice is kept under. Defaults to "pergola.theme". */
  storageKey?: string | undefined;
  /** What to use before the reader has chosen. Defaults to "auto", which follows the system. */
  defaultChoice?: ThemeChoice | undefined;
  /** Called after each change, for an app that also keeps a cookie or a class of its own. */
  onChange?: ((theme: ThemeSnapshot) => void) | undefined;
}

export interface ThemeSnapshot {
  /** What the reader picked. */
  choice: ThemeChoice;
  /** What is on screen. */
  mode: ThemeMode;
}

export interface ThemeStore {
  get(): ThemeSnapshot;
  getServer(): ThemeSnapshot;
  subscribe(listener: () => void): () => void;
  set(choice: ThemeChoice): void;
  configure(options: ThemeOptions): void;
}

const DARK = "(prefers-color-scheme: dark)";

/** Finds a choice inside a stored value, whatever shape the app keeps it in. */
export function readChoice(stored: string | null): ThemeChoice | null {
  const word = /\b(dark|light|auto|system|white)\b/.exec(stored ?? "")?.[1];
  if (word === "system") return "auto";
  if (word === "white") return "light";
  return (word as ThemeChoice | undefined) ?? null;
}

/** Keeps the theme choice. It reads the browser only once something asks, never when created. */
export function createThemeStore(initial: ThemeOptions = {}): ThemeStore {
  let options = initial;
  let snapshot: ThemeSnapshot | null = null;
  const listeners = new Set<() => void>();
  const key = () => options.storageKey ?? DEFAULT_THEME_KEY;
  const fallback = () => options.defaultChoice ?? "auto";

  const stored = (): ThemeChoice | null => {
    try {
      return readChoice(window.localStorage.getItem(key()));
    } catch {
      return null; // Storage can be blocked. The choice then lasts until the page closes.
    }
  };
  const settle = (choice: ThemeChoice): ThemeSnapshot => {
    if (choice !== "auto") return { choice, mode: choice };
    const dark = typeof window.matchMedia === "function" && window.matchMedia(DARK).matches;
    return { choice, mode: dark ? "dark" : "light" };
  };
  const server = (): ThemeSnapshot => {
    const choice = fallback();
    return { choice, mode: choice === "light" ? "light" : "dark" };
  };
  let serverSnapshot = server();

  const get = (): ThemeSnapshot => {
    if (typeof window === "undefined") return serverSnapshot;
    snapshot ??= settle(stored() ?? fallback());
    return snapshot;
  };
  const show = (next: ThemeSnapshot) => {
    const before = snapshot;
    snapshot = next;
    const root = document.documentElement;
    root.setAttribute("data-theme", next.choice);
    root.setAttribute("data-pg-mode", next.mode);
    if (before?.choice === next.choice && before.mode === next.mode) return;
    for (const listener of listeners) listener();
    options.onChange?.(next);
  };

  let stop: (() => void) | null = null;
  const start = () => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === key() || event.key === null) show(settle(stored() ?? fallback()));
    };
    const query = typeof window.matchMedia === "function" ? window.matchMedia(DARK) : null;
    const onSystem = () => show(settle(get().choice));
    window.addEventListener("storage", onStorage);
    query?.addEventListener("change", onSystem);
    show(get());
    return () => {
      window.removeEventListener("storage", onStorage);
      query?.removeEventListener("change", onSystem);
    };
  };

  return {
    get,
    getServer: () => serverSnapshot,
    subscribe(listener) {
      listeners.add(listener);
      stop ??= start();
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          stop?.();
          stop = null;
        }
      };
    },
    set(choice) {
      try {
        window.localStorage.setItem(key(), choice);
      } catch {
        // Blocked storage: the choice still applies to this page.
      }
      show(settle(choice));
    },
    configure(next) {
      const moved =
        next.storageKey !== options.storageKey || next.defaultChoice !== options.defaultChoice;
      options = next;
      if (!moved) return;
      serverSnapshot = server();
      if (typeof window !== "undefined") show(settle(stored() ?? fallback()));
    },
  };
}
