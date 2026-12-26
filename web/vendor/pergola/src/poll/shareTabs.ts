import { Cache, DEFAULT_TIMEOUT, elapsed, TAB_BLUR } from "../hooks/pollEntry";
import type { PollCache } from "../hooks/usePoll";

/**
 * With `wait` a tab began to read, and has an answer after so many milliseconds at the most. With `data`
 * this is the answer. With neither there will be none.
 */
interface Message {
  key: string;
  /** When the read started, by the clock that all tabs of a browser share. It also names the read. */
  startedAt: number;
  wait?: number | undefined;
  data?: unknown;
}

/** A read of another tab. */
interface Theirs {
  /** Its name: the start by the clock of all tabs. */
  id: number;
  /** The start and the longest wait, by this tab's clock. */
  startedAt: number;
  until: number;
}

/** The longest that a tab puts off its own read, for one whose tab was frozen or has crashed. */
const PATIENCE = DEFAULT_TIMEOUT;

const isMessage = (value: unknown): value is Message =>
  typeof value === "object" && value !== null && "key" in value && "startedAt" in value;

/**
 * Lets the open tabs of an app poll as one. A tab says when it begins to read, and the others wait for
 * its answer, show it and start their wait again, a little longer. So one tab reads and the rest follow.
 * When it closes, is hidden or fails, the next one takes over by itself, and when it says nothing any
 * more, after the time limit of the read or 20 seconds. Returns a function that ends it.
 *
 * `name` has to be the same in all tabs, and another one for each person who may sign in.
 */
export function shareTabs(cache: PollCache, name: string): () => void {
  if (!(cache instanceof Cache) || typeof BroadcastChannel !== "function") return () => {};
  const channel = new BroadcastChannel(`pergola.poll.${name}`);
  /** The reads that the others wait for, by key, with their start. */
  const ours = new Map<string, number>();
  const theirs = new Map<string, Theirs>();

  const say = (key: string, startedAt: number, rest?: Pick<Message, "wait" | "data">) =>
    channel.postMessage({ key, startedAt: performance.timeOrigin + startedAt, ...rest });
  const release = () => {
    for (const [key, startedAt] of ours) say(key, startedAt);
    ours.clear();
  };
  // A browser may freeze a hidden tab, and a tab that closes is hidden first.
  const onVisibility = () => {
    if (document.hidden) release();
  };

  cache.peers = {
    began(key, startedAt, timeout) {
      if (document.hidden) return;
      ours.set(key, startedAt);
      say(key, startedAt, { wait: timeout });
    },
    ended(key, startedAt, answer) {
      const isAwaited = ours.delete(key);
      try {
        if (answer) say(key, startedAt, { data: answer.data });
        else if (isAwaited) say(key, startedAt);
      } catch {
        // Data that cannot be copied, such as a function. The other tabs read for themselves.
        say(key, startedAt);
      }
    },
    hold(key, due, cut) {
      const one = theirs.get(key);
      if (!one || one.startedAt <= cut) return due;
      // Not past the longest wait either when one tab after the other begins to read.
      return Math.max(due, Math.min(one.until, due + PATIENCE));
    },
  };
  channel.onmessage = ({ data: message }: MessageEvent<unknown>) => {
    if (!isMessage(message)) return;
    const { key, startedAt: id, wait } = message;
    const now = elapsed();
    // The clock of a tab stands still while the computer sleeps, so another tab's may be ahead.
    const startedAt = Math.min(id - performance.timeOrigin, now) - TAB_BLUR;
    if (typeof wait === "number") {
      theirs.set(key, { id, startedAt, until: now + Math.min(wait, PATIENCE) });
      return;
    }
    const one = theirs.get(key);
    const isKnown = one?.id === id;
    if (isKnown) theirs.delete(key);
    if ("data" in message) {
      cache.receive(key, message.data, isKnown ? one.startedAt : startedAt);
    }
    cache.released(key);
  };
  document.addEventListener("visibilitychange", onVisibility);
  return () => {
    release();
    cache.peers = null;
    for (const key of theirs.keys()) cache.released(key);
    document.removeEventListener("visibilitychange", onVisibility);
    channel.close();
  };
}
