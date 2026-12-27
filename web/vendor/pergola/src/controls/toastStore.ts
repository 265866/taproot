import type { ToastOptions } from "./Toast";

export interface ToastItem {
  id: string;
  /** The order in which they came. */
  number: number;
  options: ToastOptions;
  /** The milliseconds it still has, once it has been shown. It keeps them while it waits. */
  left?: number | undefined;
  /** It has been read out, and is not when it comes back. */
  isOld?: boolean | undefined;
}

export const DEFAULT_MAX = 3;

let items: readonly ToastItem[] = [];
let max = DEFAULT_MAX;
let count = 0;
const NONE: readonly ToastItem[] = [];
const listeners = new Set<() => void>();

/** A problem stays until someone has seen it. Everything else may leave by itself. */
export const isProblem = ({ tone }: ToastOptions): boolean =>
  tone === "warning" || tone === "danger";

/** Makes room by letting go of quiet toasts, oldest first, but never the one that just came. */
function fit(all: readonly ToastItem[]): readonly ToastItem[] {
  const kept = [...all];
  while (kept.length > max) {
    const oldest = kept.findIndex(
      (item, index) => index < kept.length - 1 && !isProblem(item.options),
    );
    if (oldest === -1) break;
    kept.splice(oldest, 1);
  }
  return kept;
}

function set(next: readonly ToastItem[]): void {
  if (next.length === items.length && next.every((item, index) => item === items[index])) return;
  items = next;
  for (const listener of [...listeners]) listener();
}

export const toasts = {
  get: () => items,
  has: (id: string | null | undefined): boolean => items.some((item) => item.id === id),
  getServer: () => NONE,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  setMax(next: number) {
    max = Math.max(1, next);
    set(fit(items));
  },
  add(options: ToastOptions): string {
    count += 1;
    const id = `toast-${count}`;
    const others =
      options.about === undefined
        ? items
        : items.filter((item) => item.options.about !== options.about);
    set(fit([...others, { id, number: count, options }]));
    return id;
  },
  remove(target: string | { about: string }) {
    set(
      items.filter((item) =>
        typeof target === "string" ? item.id !== target : item.options.about !== target.about,
      ),
    );
  },
  clear() {
    set(NONE);
  },
};
