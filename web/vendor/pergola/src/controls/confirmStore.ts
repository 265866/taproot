import type { ConfirmOptions } from "./ConfirmDialog";

interface Asked {
  id: number;
  options: ConfirmOptions;
  open: boolean;
  answer: (confirmed: boolean) => void;
  /** Forgets it once it has finished closing. Until then its text stays. */
  clear: () => void;
}

let current: Asked | null = null;
let count = 0;
let hosts = 0;
const listeners = new Set<() => void>();

function set(next: Asked | null): void {
  current = next;
  for (const listener of [...listeners]) listener();
}

/** The one question that `confirm()` has open, and the hosts that can show it. */
export const questions = {
  get: () => current,
  getServer: () => null,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  attach() {
    hosts += 1;
    return () => {
      hosts -= 1;
      // Strict Mode takes the host away and puts it back at once. Only a real removal cancels.
      queueMicrotask(() => {
        if (hosts > 0) return;
        cancelQuestion();
        set(null);
      });
    };
  },
};

export function askQuestion(options: ConfirmOptions): Promise<boolean> {
  if (hosts === 0) {
    return Promise.reject(new Error("pergola: confirm() needs a ConfirmHost on the page"));
  }
  current?.answer(false);
  count += 1;
  const id = count;
  return new Promise((resolve) => {
    set({
      id,
      options,
      open: true,
      answer(confirmed) {
        if (current?.id === id && current.open) set({ ...current, open: false });
        resolve(confirmed);
      },
      clear() {
        if (current?.id === id && !current.open) set(null);
      },
    });
  });
}

export function cancelQuestion(): void {
  current?.answer(false);
}
