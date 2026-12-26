/** One clock for the page, so every relative time changes together. */
export interface Clock {
  /** The time at the last tick, never more than a second ago. */
  get(): number;
  /** The time now, for telling what is newer. What a part shows takes `get`, or parts would differ. */
  exact(): number;
  getServer(): number;
  /** Calls back at the first whole second after the moment `next` gives, and asks it again then. */
  subscribe(listener: () => void, next: (now: number) => number): () => void;
  /** Replaces where the time comes from, for a server's clock. */
  setSource(read: () => number): void;
}

export const TICK = 1000;
/** The longest sleep. The clock on the wall may be set meanwhile, or the laptop may be shut. */
const LONGEST = 60_000;

interface Listener {
  call: () => void;
  next: (now: number) => number;
  due: number;
}

/**
 * It has one timer, for the next moment at which something on the page changes, and none while the
 * tab is hidden or nothing is listening. It reads nothing when created.
 */
export function createClock(read: () => number, serverNow?: number): Clock {
  let source = read;
  let current: number | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  /** The whole second the timer is set for. */
  let wakes = Number.POSITIVE_INFINITY;
  const listeners = new Set<Listener>();

  const get = () => {
    if (current === null || Math.abs(source() - current) >= TICK) current = source();
    return current;
  };
  const plan = (listener: Listener, now: number) => {
    listener.due = Math.max(listener.next(now), now + 1);
  };
  const sleep = () => {
    if (timer !== null) clearInterval(timer);
    timer = null;
    wakes = Number.POSITIVE_INFINITY;
    if (listeners.size === 0 || document.hidden) return;
    for (const { due } of listeners) wakes = Math.min(wakes, due);
    if (wakes === Number.POSITIVE_INFINITY) return;
    wakes = Math.ceil(wakes / TICK) * TICK;
    // Set anew after each tick, so it never drifts away from the whole second.
    timer = setInterval(() => tick(), Math.min(Math.max(0, wakes - source()), LONGEST));
  };
  const tick = (all = false) => {
    const before = current ?? 0;
    const now = source();
    // A timer is a little late, by another amount each time. Counting from the whole second it was
    // set for keeps "8 s ago" from skipping to "10 s ago".
    current = now >= wakes && now - wakes < TICK ? wakes : now;
    for (const listener of [...listeners]) {
      // A clock that was set back has moments ahead that were behind.
      if (!all && current >= before && listener.due > current) continue;
      plan(listener, current);
      listener.call();
    }
    sleep();
  };
  const wake = () => (document.hidden ? sleep() : tick());

  return {
    get,
    exact: () => source(),
    getServer: () => serverNow ?? get(),
    subscribe(call, next) {
      const listener = { call, next, due: 0 };
      if (listeners.size === 0) document.addEventListener("visibilitychange", wake);
      listeners.add(listener);
      plan(listener, get());
      if (Math.ceil(listener.due / TICK) * TICK < wakes) sleep();
      return () => {
        listeners.delete(listener);
        if (listeners.size > 0) return;
        document.removeEventListener("visibilitychange", wake);
        sleep();
      };
    },
    setSource(next) {
      if (next === source) return;
      source = next;
      if (current !== null) tick(true);
    },
  };
}
