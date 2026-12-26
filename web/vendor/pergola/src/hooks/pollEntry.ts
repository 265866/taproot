import { keep } from "../lib/keep";
import type { PollCache, PollContext } from "./usePoll";

type Read = (context: PollContext) => Promise<unknown>;

/** The cache holds data of many types. Reads that share a key have to agree on its own. */
export const readForKey = <T>(read: (context: PollContext<T>) => Promise<T>): Read => read as Read;

export interface PollState {
  /** Whether anything was ever read. The data itself may be undefined. */
  has: boolean;
  data: unknown;
  error: Error | null;
  /** Null with data only for a read ahead that no part has shown yet. */
  updatedAt: number | null;
  checkedAt: number | null;
  /** When the read of the data began. */
  startedAt: number;
  /** When the last read that ended began, whether it worked or not. */
  triedAt: number;
  running: boolean;
}

/** One mounted `usePoll`, with what it asked for last. */
export interface Reader {
  read: Read | null;
  every: number | null | ((data: unknown) => number | null);
  timeout: number;
  pauseWhenHidden: boolean;
  onFocus: boolean;
  /** Waiting for a dialog or menu to close. */
  paused: boolean;
  now: () => number;
  /** Words for a read that took too long. */
  noAnswer: (seconds: number) => string;
}

interface Waiter {
  resolve: () => void;
  reject: (error: Error) => void;
}

interface Run {
  controller: AbortController;
  /** Asked for ahead, and no part has taken it over yet. */
  ahead: boolean;
  startedAt: number;
  waiters: Waiter[];
  timer: ReturnType<typeof setTimeout> | undefined;
}

/** What a cache tells the other tabs about its reads, and asks about theirs. Moments are of `elapsed()`. */
export interface Peers {
  began(key: string, startedAt: number, timeout: number): void;
  /** Without an answer it failed or was given up. */
  ended(key: string, startedAt: number, answer?: { data: unknown } | undefined): void;
  /** When to read what is due then: later if another tab is just reading it, and began after `cut`. */
  hold(key: string, due: number, cut: number): number;
}

export const DEFAULT_TIMEOUT = 20_000;
/** How long a result with no interval of its own is good enough for a part that appears. */
const FRESH = 10_000;
/** A failure that comes at once must not be tried again at once, whatever the interval. */
const AFTER_FAILURE = 1000;
/** `setTimeout` runs at once for anything longer. */
const LONGEST = 2 ** 31 - 1;
const KEPT = 100;
/** How much longer a tab waits after another one's read, so that the other one reads next time too. */
const BEHIND = 1.2;
/** The least of that, in milliseconds, for the other one to say that it began. */
const LEAD = 50;
export const NEVER = Number.NEGATIVE_INFINITY;

export const EMPTY: PollState = {
  has: false,
  data: undefined,
  error: null,
  updatedAt: null,
  checkedAt: null,
  startedAt: NEVER,
  triedAt: NEVER,
  running: false,
};

/** Runs on while the clock on the wall is set, so an interval keeps its length. */
export const elapsed = () => globalThis.performance?.now() ?? 0;

/**
 * How far a moment may be off that comes from the app, whose clock counts whole milliseconds, and from
 * another tab, which rounds it. That much is taken from it, so that nothing passes for newer than it is.
 */
const APP_BLUR = 1;
export const TAB_BLUR = 0.005;
/** Between moments that the clock cannot tell apart. Hundreds of them are still one for another tab. */
const STEP = 0.00001;

/** A write or a sign-out. Nothing from before it comes onto a screen any more. */
interface Cut {
  /** By this tab's clock, for what was read. */
  at: number;
  /**
   * The latest time of all data that the app had given by then. The app's clock may be set, and a server's
   * may be another, so for its data the moment alone proves nothing.
   */
  given: number;
}
const NO_CUT: Cut = { at: NEVER, given: NEVER };
const later = (one: Cut, other: Cut): Cut => (other.at > one.at ? other : one);

/** Data the app already has. */
export interface Given {
  data: unknown;
  /** By the app's clock, as it is shown. */
  updatedAt: number;
  startedAt: number;
}
export const fromApp = (data: unknown, at: number, now: number): Given => ({
  data,
  updatedAt: at,
  startedAt: elapsed() - Math.max(0, now - at) - APP_BLUR,
});

/**
 * The data of one key, and the only place that reads it.
 *
 * `shows` alone decides what may come onto a screen: only what began after the last write to the key and
 * after the last sign-out. What a part draws, takes over from the app or finds in the cache asks it, and so
 * does what is kept here (`takes`), from a read, another tab or the app. That has to be newer than what is
 * here, too. Of two that began at the same moment, one that is running is the older.
 *
 * Who wants a read: a part that is not paused, or who asked for it ahead. Without either it is given up
 * (`review`). Whoever waits for a read that is given up is let go, or waits for the one in its place.
 */
export class PollEntry {
  private state = EMPTY;
  private readonly listeners = new Set<() => void>();
  private readonly readers = new Set<Reader>();
  private run: Run | null = null;
  /** Reloads asked for during a read. They share the next one. */
  private queued: Waiter[] | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private endedAt: number | null = null;
  private hiddenAt: number | null = null;
  /** A read that was wanted never ended. The next reader reads at once. */
  private stale = false;
  /** The data came from the app and not from a read. It is not read again without an interval. */
  private seeded = false;
  /** The data came from a read of another tab. */
  private followed = false;
  private knownAt = NEVER;
  /** When a part first asked for the data. */
  private askedAt = 0;
  /** The time of the app's data that was taken last. It is not taken twice. */
  private seededAt = NEVER;
  /** The last write to this key. */
  wrote: Cut;

  readonly home: Cache;
  private readonly key: string;

  constructor(home: Cache, key: string, wrote: Cut) {
    this.home = home;
    this.key = key;
    this.wrote = wrote;
  }

  /** Nothing that began before it comes onto a screen any more. */
  get cut(): number {
    return later(this.wrote, this.home.wrote).at;
  }

  /**
   * Whether what began then may be shown under this key. A write leaves what is on a screen already, so for
   * that a part gives the `cut` of when it came there. A sign-out leaves nothing.
   */
  shows(startedAt: number, cut = this.cut): boolean {
    return startedAt > Math.max(cut, this.home.clearedAt);
  }

  /** The same for the app's data, which must not have been here before either. */
  lets({ startedAt, updatedAt }: Given): boolean {
    const { given } = later(this.wrote, this.home.wrote);
    return this.shows(startedAt) && updatedAt > Math.max(given, this.seededAt);
  }

  /** Whether to keep it here in place of what is here, which may be from as late as `knownAt`. */
  private takes(startedAt: number): boolean {
    return this.shows(startedAt) && startedAt > this.knownAt;
  }

  readonly get = (): PollState => this.state;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Nobody uses it, so a cache may forget it. */
  get idle(): boolean {
    return this.readers.size === 0 && this.run === null;
  }

  join(reader: Reader): () => void {
    if (this.readers.size === 0) {
      document.addEventListener("visibilitychange", this.onVisibility);
      window.addEventListener("focus", this.onFocus);
      this.hiddenAt = null;
      this.askedAt = elapsed();
      // Coming back to a page: an old failure, or old data that nothing would refresh.
      const old = !this.seeded && this.endedAt !== null && elapsed() - this.endedAt >= FRESH;
      if (this.state.error || (old && this.wait(reader) === null)) this.stale = true;
    }
    this.readers.add(reader);
    this.review();
    return () => {
      this.readers.delete(reader);
      if (this.readers.size === 0) {
        clearTimeout(this.timer);
        document.removeEventListener("visibilitychange", this.onVisibility);
        window.removeEventListener("focus", this.onFocus);
      }
      // Another part may take over in the same update, and then the read goes on.
      queueMicrotask(() => {
        this.review();
        if (this.readers.size > 0) return;
        this.seeded = false;
        this.home.left(this.key, this);
      });
    };
  }

  /** Call it after a reader asked for something else. */
  changed(): void {
    if (this.readers.size > 0) this.review();
  }

  /** Takes data the app already has, unless what is here is newer. */
  seed(given: Given): void {
    const { data, updatedAt, startedAt } = given;
    // What no part may take up any more does not count.
    const here = this.shows(this.state.startedAt) ? this.state : EMPTY;
    const isNewer = startedAt > here.startedAt && updatedAt > (here.updatedAt ?? NEVER);
    if (!isNewer || !this.lets(given)) return;
    this.seededAt = updatedAt;
    this.seeded = true;
    this.followed = false;
    this.take(data, startedAt, 2 * APP_BLUR, startedAt + APP_BLUR, updatedAt);
  }

  /** Dates a read ahead by the clock of the part that first shows it. */
  stamp(now: number): void {
    if (!this.state.has || this.state.updatedAt !== null || this.endedAt === null) return;
    const at = now - (elapsed() - this.endedAt);
    this.state = { ...this.state, updatedAt: at, checkedAt: at };
  }

  reload(reader: Reader): Promise<void> {
    // Paused, or gone.
    if (reader.read === null || !this.readers.has(reader)) return Promise.resolve();
    return promised((waiter) => {
      if (this.run) this.queued = [...(this.queued ?? []), waiter];
      else this.start([waiter]);
    });
  }

  /** Takes what another tab read, unless this one knows better. */
  receive(data: unknown, startedAt: number): void {
    if (!this.takes(startedAt) || (this.idle && !this.state.has)) return;
    this.followed = true;
    this.take(data, startedAt, 2 * TAB_BLUR, elapsed(), this.now());
  }

  prefetch(read: Read): void {
    const fresh = this.endedAt !== null && elapsed() - this.endedAt < FRESH;
    if (!this.idle || (this.state.has && fresh && !this.isStale)) return;
    this.begin(read, DEFAULT_TIMEOUT, [], true);
  }

  /** After a write. What began before it does not count any more, and who waits for it gets what is read now. */
  invalidate(): Promise<void> {
    this.wrote = this.home.cut();
    return promised((waiter) => this.restart(waiter));
  }

  /** Takes what a write answered with, which is newer than all that began before now. */
  write(data: unknown): void {
    this.wrote = this.home.cut();
    const startedAt = this.home.moment();
    this.followed = false;
    this.home.peers?.ended(this.key, startedAt, { data });
    this.take(data, startedAt, 0, elapsed(), this.now());
  }

  /** After a sign-out, which the cache has noted. Reads again for whoever is still here. */
  reset(): void {
    this.endedAt = null;
    this.followed = false;
    this.set(EMPTY);
    this.restart();
  }

  private restart(...more: Waiter[]): void {
    this.stale = true;
    const waiters = [...this.dropAll(), ...more];
    if (this.pick()) this.start(waiters);
    else {
      settle(waiters);
      if (this.state.running) this.set({ running: false });
    }
  }

  /** Nothing was tried since the last write. What failed since then waits like any other failure. */
  private get isStale(): boolean {
    return this.stale || (this.state.has && !this.shows(this.state.triedAt));
  }

  private set(change: Partial<PollState>): void {
    this.state = { ...this.state, ...change };
    for (const listener of [...this.listeners]) listener();
  }

  /** The time on the page of the newest part, or null when none is there. */
  private now(): number | null {
    return [...this.readers].pop()?.now() ?? null;
  }

  /** The reader whose function runs. All of them read the same thing, so the newest will do. */
  private pick(): (Reader & { read: Read }) | undefined {
    return [...this.readers]
      .reverse()
      .find((reader): reader is Reader & { read: Read } => reader.read !== null);
  }

  private wait({ every }: Reader): number | null {
    const wait = typeof every === "function" ? every(this.state.data) : every;
    return wait !== null && wait >= 0 ? wait : null;
  }

  private polls(reader: Reader): boolean {
    const hidden = reader.pauseWhenHidden && document.hidden;
    return reader.read !== null && !reader.paused && !hidden;
  }

  private due(reader: Reader): number {
    if (reader.read === null) return Number.POSITIVE_INFINITY;
    if (this.isStale) return NEVER;
    if (this.endedAt === null) return this.askedAt;
    const wait = this.polls(reader) ? this.wait(reader) : null;
    if (wait === null) return Number.POSITIVE_INFINITY;
    if (this.state.error) return this.endedAt + Math.max(wait, AFTER_FAILURE);
    return this.endedAt + (this.followed ? wait * BEHIND + LEAD : wait);
  }

  readonly schedule = (): void => {
    clearTimeout(this.timer);
    if (this.run) return;
    const due = Math.min(...[...this.readers].map((reader) => this.due(reader)));
    const left = (this.home.peers?.hold(this.key, due, this.cut) ?? due) - elapsed();
    if (left <= 0) this.start([]);
    else if (left < Number.POSITIVE_INFINITY) {
      this.timer = setTimeout(this.schedule, Math.min(Math.ceil(left), LONGEST));
    }
  };

  private start(waiters: Waiter[]): void {
    const reader = this.pick();
    if (reader) this.begin(reader.read, reader.timeout, waiters);
    else settle(waiters);
  }

  private begin(read: Read, timeout: number, waiters: Waiter[], ahead = false): void {
    clearTimeout(this.timer);
    const run: Run = {
      controller: new AbortController(),
      ahead,
      startedAt: this.home.moment(),
      waiters,
      timer: undefined,
    };
    this.run = run;
    this.home.peers?.began(this.key, run.startedAt, timeout);
    this.stale = false;
    if (timeout <= LONGEST) {
      run.timer = setTimeout(() => {
        const words = [...this.readers].pop()?.noAnswer(timeout / 1000);
        const error = new Error(words);
        error.name = "TimeoutError";
        this.end(run, { error });
        run.controller.abort(error);
      }, timeout);
    }
    this.set({ running: true });
    // Async, so a function that throws before its first await is a failed read too.
    const answer = (async () =>
      read({ signal: run.controller.signal, previous: this.state.data }))();
    answer.then(
      (data) => this.end(run, { data }),
      (error: unknown) =>
        this.end(run, { error: error instanceof Error ? error : new Error(String(error)) }),
    );
  }

  private end(run: Run, result: { data: unknown } | { error: Error }): void {
    // Given up, or timed out.
    if (this.run !== run) return;
    // Its part left just now, and nobody took over.
    if (!run.ahead && !this.pick()) {
      this.review();
      return;
    }
    this.close(run, "data" in result ? result : undefined);
    if ("data" in result) {
      settle(run.waiters);
      this.followed = false;
      this.take(result.data, run.startedAt, 0, elapsed(), this.now());
    } else {
      for (const waiter of run.waiters) waiter.reject(result.error);
      if (run.ahead) {
        // It is forgotten. The part that needs it will ask itself.
        this.stale = true;
        this.set({ running: false });
      } else {
        this.endedAt = elapsed();
        this.set({
          error: result.error,
          checkedAt: this.now(),
          triedAt: run.startedAt,
          running: false,
        });
      }
      this.next();
    }
    if (this.idle) this.home.trim();
  }

  /** Keeps what `takes` let in. It may have begun later by `blur`, so a read that began by then is older. */
  private take(
    data: unknown,
    startedAt: number,
    blur: number,
    endedAt: number,
    now: number | null,
  ): void {
    this.knownAt = startedAt + blur;
    this.endedAt = endedAt;
    this.stale = false;
    if (this.run && this.run.startedAt <= this.knownAt) settle(this.drop());
    this.set({
      has: true,
      data: this.state.has ? keep(this.state.data, data) : data,
      error: null,
      updatedAt: now,
      checkedAt: now,
      startedAt,
      triedAt: startedAt,
      running: this.run !== null,
    });
    this.next();
  }

  /** Gives up the read if nobody wants it. */
  private review(): void {
    if (this.run) {
      if (this.pick()) this.run.ahead = false;
      else if (!this.run.ahead) {
        settle(this.dropAll());
        this.stale = true;
        this.set({ running: false });
      }
    }
    this.schedule();
  }

  /** The reloads asked for during a read, or else the wait for the next one. */
  private next(): void {
    const { queued } = this;
    if (queued && !this.run) {
      this.queued = null;
      this.start(queued);
    } else this.schedule();
  }

  /** Aborts the read, and hands over who was waiting for it. */
  private drop(): Waiter[] {
    const { run } = this;
    if (!run) return [];
    this.close(run);
    run.controller.abort();
    return run.waiters;
  }

  /** The same, with who asked for the read after it. */
  private dropAll(): Waiter[] {
    const waiters = [...this.drop(), ...(this.queued ?? [])];
    this.queued = null;
    return waiters;
  }

  private close(run: Run, answer?: { data: unknown }): void {
    clearTimeout(run.timer);
    this.run = null;
    this.home.peers?.ended(this.key, run.startedAt, answer);
  }

  private readonly onVisibility = (): void => {
    if (document.hidden) {
      this.hiddenAt = elapsed();
      this.schedule();
      return;
    }
    const { hiddenAt, run } = this;
    this.hiddenAt = null;
    const returns = [...this.readers].some(
      (reader) => reader.pauseWhenHidden && this.polls(reader) && this.wait(reader) !== null,
    );
    // Read just now, or while it was hidden, by another tab for this one too.
    const isRecent = this.endedAt !== null && elapsed() - this.endedAt < FRESH;
    const isFresh =
      (this.followed || isRecent) && [...this.readers].every((one) => this.due(one) > elapsed());
    if (!returns || (isFresh && !run)) this.schedule();
    else if (!run) this.start([]);
    // A read from before the tab was hidden may have been frozen half way.
    else if (hiddenAt !== null && run.startedAt <= hiddenAt) this.start(this.drop());
  };

  private readonly onFocus = (): void => {
    const wanted = [...this.readers].some((reader) => reader.onFocus && this.polls(reader));
    if (wanted && !this.run) this.start([]);
  };
}

function settle(waiters: readonly Waiter[]): void {
  for (const waiter of waiters) waiter.resolve();
}

/** The state already holds the error, so a caller may ignore the promise. */
function promised(begin: (waiter: Waiter) => void): Promise<void> {
  const promise = new Promise<void>((resolve, reject) => begin({ resolve, reject }));
  promise.catch(() => {});
  return promise;
}

export class Cache implements PollCache {
  private last = NEVER;
  /** The last sign-out. */
  clearedAt = NEVER;
  /** The last write to every key. */
  wrote = NO_CUT;
  /** The last write to a key that was forgotten since. Any new entry may be the one. */
  private forgot = NO_CUT;
  /** The latest time of the app's data so far. */
  private given = NEVER;
  /** Set to share the reads with other tabs. */
  peers: Peers | null = null;
  private readonly entries = new Map<string, PollEntry>();
  private readonly listeners = new Set<() => void>();
  private trims = false;

  /** For parts that are paused: they follow nothing but the sign-out. */
  readonly get = (): number => this.clearedAt;
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Each is later than the one before, also when the clock has not moved. */
  moment(): number {
    this.last = Math.max(elapsed(), this.last + STEP);
    return this.last;
  }

  cut(): Cut {
    return { at: this.moment(), given: this.given };
  }

  /** Call it for all data that the app gives, whether it is taken or not. */
  note(at: number): void {
    if (at > this.given) this.given = at;
  }

  entry(key: string): PollEntry {
    const entry = this.entries.get(key) ?? new PollEntry(this, key, this.forgot);
    this.use(key, entry);
    return entry;
  }

  /** Counts as a use, unless a sign-out has let another take the place. */
  left(key: string, entry: PollEntry): void {
    if (this.entries.get(key) === entry) this.use(key, entry);
  }

  /** Oldest use first, so the ones to forget are at the front. */
  private use(key: string, entry: PollEntry): void {
    this.entries.delete(key);
    this.entries.set(key, entry);
    this.trim();
  }

  /** Forgets what nobody uses. It waits a moment, because parts that were just drawn use theirs only then. */
  trim(): void {
    if (this.trims || this.entries.size <= KEPT) return;
    this.trims = true;
    void Promise.resolve().then(() => {
      this.trims = false;
      const idle = [...this.entries].filter(([, entry]) => entry.idle);
      for (const [key, entry] of idle.slice(0, -KEPT)) {
        this.forgot = later(this.forgot, entry.wrote);
        this.entries.delete(key);
      }
    });
  }

  invalidate(key: string | null): Promise<void> {
    if (key === null) this.wrote = this.cut();
    // A key that nobody has used gets an entry too, which refuses what began before the write.
    const entries = key === null ? [...this.entries.values()] : [this.entry(key)];
    const reads = entries.map((entry) => entry.invalidate());
    return promised((waiter) => Promise.all(reads).then(() => waiter.resolve(), waiter.reject));
  }

  /** What another tab read for this key, if it is in use here. */
  receive(key: string, data: unknown, startedAt: number): void {
    this.entries.get(key)?.receive(data, startedAt);
  }

  /** Another tab ended its read of this key. */
  released(key: string): void {
    this.entries.get(key)?.schedule();
  }

  prefetch<T>(key: string, read: (context: PollContext<T>) => Promise<T>): void {
    this.entry(key).prefetch(readForKey(read));
  }

  clear(): void {
    this.wrote = this.cut();
    this.clearedAt = this.wrote.at;
    for (const [key, entry] of [...this.entries]) {
      entry.reset();
      if (entry.idle) this.entries.delete(key);
    }
    for (const listener of [...this.listeners]) listener();
  }
}
