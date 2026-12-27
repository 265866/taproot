import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { PergolaContext } from "../provider/context";
import { useIsLayerOpen } from "../provider/layers";
import {
  Cache,
  DEFAULT_TIMEOUT,
  EMPTY,
  fromApp,
  type Given,
  NEVER,
  type PollEntry,
  type PollState,
  type Reader,
  readForKey,
} from "./pollEntry";

/** What a read gets to work with. */
export interface PollContext<T = unknown> {
  /** Aborted when the read is replaced, times out, or the part unmounts. */
  signal: AbortSignal;
  /** The last good data of this key. Return the same object when the server says nothing changed. */
  previous?: T | undefined;
}

/**
 * Holds results by key, so two parts share one read and Back shows the last data at once. A part that
 * appears reads again only when the result is older than its `every`, or than 10 seconds without one.
 * The hundred used last are kept.
 */
export interface PollCache {
  /**
   * Marks results that started before now as out of date, after a write, and reads them again where
   * they are on screen. They stay there until then, and appear nowhere else. Null means every key.
   * Resolves once those reads have ended, and rejects if one failed. The promise may be ignored.
   */
  invalidate(key: string | null): Promise<void>;
  /** Reads ahead, such as when the pointer is over a link. */
  prefetch<T>(key: string, read: (context: PollContext<T>) => Promise<T>): void;
  /** Forgets everything, such as when the person signs out. What is on screen is read again. */
  clear(): void;
}

export interface PollOptions<T> {
  /** Names the data. Changing it reads again and keeps showing the old data until then. */
  key: string;
  /**
   * The app's own request. Throw to report a failure. Null pauses, drops a read that is running, and
   * keeps what is on screen.
   */
  read: ((context: PollContext<T>) => Promise<T>) | null;
  /**
   * Milliseconds from the end of one read to the start of the next. Null reads once. A function
   * decides from the last data, such as faster while a job runs. After a failure it is at least a
   * second.
   */
  every: number | null | ((data: T | undefined) => number | null);
  /** Data that is already here, such as from the server's HTML. */
  initial?: { data: T; at: number } | undefined;
  /** Gives up on a read after this long, in milliseconds. Defaults to 20000. */
  timeout?: number | undefined;
  /**
   * Stops while the tab is hidden, and reads at once when it returns, unless the last read was less than ten
   * seconds ago. The first read does not wait for the tab. Defaults to true.
   */
  pauseWhenHidden?: boolean | undefined;
  /** Stops while a dialog or menu is open. Defaults to false. */
  pauseWhenLayerOpen?: boolean | undefined;
  /** Reads again when the window gains focus. Defaults to false. */
  onFocus?: boolean | undefined;
  /** Shares reads with other parts that use the same key. */
  cache?: PollCache | undefined;
}

export interface Poll<T> {
  /**
   * The last good data. A failure never clears it. Whatever a new answer repeats stays the same
   * object, down to each row, so `memo` and `useMemo` skip it. So never change it in place.
   */
  data: T | undefined;
  /** Why the last read failed, or null once one works. */
  error: Error | null;
  /** The first read is running and there is nothing to show. */
  loading: boolean;
  /** A read is running over data that is already here. */
  refreshing: boolean;
  /** When the data was read. */
  updatedAt: number | null;
  /** When the last try ended, whether it worked or not. */
  checkedAt: number | null;
  /**
   * Reads now, or once more after the read that is running. Resolves once that read ends, and rejects
   * if it failed. While `read` is null it does nothing. The promise may be ignored.
   */
  reload: () => Promise<void>;
  /**
   * Drops any read that started before now, because a write has changed the data, then reads. The promise
   * is like that of `reload`, so a button can stay busy until the new data is there.
   */
  invalidate: () => Promise<void>;
  /**
   * Takes new data without a read, such as what a write answered with. It counts as read now, for every part
   * and tab with this key, and drops any read that started before. A paused part keeps its own screen.
   * All three do nothing once the cache was cleared after the part got them, so a late one is harmless.
   */
  set: (data: T) => void;
}

/** What a part asks for. */
interface Wish {
  key: string;
  cache: PollCache | undefined;
  /** Not paused. A paused part shows only what it holds. */
  isLive: boolean;
  /** How often it has begun anew. */
  turn: number;
}

/** Where a part reads, and what it showed itself when it came there. */
interface Place extends Wish {
  entry: PollEntry;
  /** What the entry has must have begun after this: the last write before the part came here. */
  cut: number;
  held: PollState;
  /** The key of the data it holds. */
  heldKey: string;
  /** The app's data it was offered last. It belongs to the key it came with. */
  offered: { key: string; at: number } | null;
}

/**
 * What a part shows: the data of its key, or what it holds until that comes. What it holds was let in
 * before, so only a sign-out takes it away.
 */
function view({ key, entry, isLive, cut, held, heldKey }: Place) {
  const state = isLive ? entry.get() : EMPTY;
  const hasLive = entry.shows(state.startedAt, cut);
  const isNewer = heldKey === key && held.startedAt > state.startedAt;
  const holds = entry.shows(held.startedAt, NEVER) && (!hasLive || isNewer);
  const [tried, since] = isLive ? [state, cut] : [held, NEVER];
  return {
    shown: holds ? held : hasLive ? state : EMPTY,
    from: holds ? heldKey : key,
    tried: entry.shows(tried.triedAt, since) ? tried : EMPTY,
  };
}

/** Puts a part at a key, with what it shows until now, or with what the cache has. */
function placeAt(wish: Wish, before: Place | null, now: number): Place {
  const { key, cache } = wish;
  // Only what it showed itself in this turn is on its screen.
  const last = before && before.cache === cache && before.turn === wish.turn ? before : null;
  const isSame = last?.key === key;
  // A part without a cache has one of its own for each key.
  const own = isSame ? last.entry.home : new Cache();
  const entry = (cache instanceof Cache ? cache : own).entry(key);
  let [held, heldKey] = [EMPTY, key];
  if (last) {
    const { shown, from, tried } = view(last);
    const { error, checkedAt, triedAt } = isSame ? tried : EMPTY;
    held = { ...shown, error, checkedAt, triedAt };
    heldKey = from;
  }
  entry.stamp(now);
  const state = entry.get();
  const isNewer = heldKey !== key || state.startedAt > held.startedAt;
  if (!isSame && isNewer && entry.shows(state.startedAt)) [held, heldKey] = [state, key];
  return { ...wish, entry, cut: entry.cut, held, heldKey, offered: before?.offered ?? null };
}

/** Lets a part hold the app's data, if that may be shown and is newer than what it shows. */
function offer(place: Place, given: Given): Place {
  const { key, entry } = place;
  const { shown, from } = view(place);
  const isOlder =
    given.startedAt <= shown.startedAt || given.updatedAt <= (shown.updatedAt ?? NEVER);
  if (!entry.lets(given) || (from === key && isOlder)) return place;
  const { updatedAt: checkedAt, startedAt: triedAt } = given;
  return { ...place, held: { ...EMPTY, ...given, has: true, checkedAt, triedAt }, heldKey: key };
}

/**
 * Reads the app's data again and again. One read runs at a time, an older answer never replaces a
 * newer one, and the last good data stays through a failure. It never fetches by itself.
 */
// First, so that the type of the data still follows from a `read` that takes no `previous`.
export function usePoll<Read extends (context: PollContext) => Promise<unknown>>(
  options: Omit<PollOptions<Awaited<ReturnType<Read>>>, "read"> & { read: Read },
): Poll<Awaited<ReturnType<Read>>>;
export function usePoll<T>(options: PollOptions<T>): Poll<T>;
export function usePoll<T>(options: PollOptions<T>): Poll<T> {
  const { key, read, every, initial, cache } = options;
  const { timeout = DEFAULT_TIMEOUT, pauseWhenHidden = true } = options;
  const { pauseWhenLayerOpen = false, onFocus = false } = options;
  const { clock, labels } = useContext(PergolaContext);
  const paused = useIsLayerOpen(pauseWhenLayerOpen);

  const isLive = read !== null;
  const [turn, beginAnew] = useReducer((count: number) => count + 1, 0);
  const wish = { key, cache, isLive, turn };
  const [kept, setPlace] = useState(() => placeAt(wish, null, clock.get()));
  let place = kept;
  if (key !== kept.key || cache !== kept.cache || isLive !== kept.isLive || turn !== kept.turn) {
    place = placeAt(wish, kept, clock.get());
  }
  if (initial && !Object.is(initial.at, place.offered?.at)) {
    place = { ...place, offered: { key, at: initial.at } };
  }
  // Each time, because the app may give a cache only later, with the same data.
  if (initial) place.entry.home.note(initial.at);
  const given = place.offered?.key === key ? initial : undefined;
  if (place !== kept) {
    if (given) place = offer(place, fromApp(given.data, given.at, clock.exact()));
    setPlace(place);
  }
  const { entry } = place;

  entry.stamp(clock.get());
  const { home } = entry;
  const store: { get: () => unknown; subscribe: PollEntry["subscribe"] } = isLive ? entry : home;
  useSyncExternalStore(store.subscribe, store.get, store.get);

  const [reader] = useState<Reader>(() => ({
    read: null,
    every: null,
    timeout,
    pauseWhenHidden,
    onFocus,
    paused: false,
    now: clock.get,
    noAnswer: labels.noAnswer,
  }));
  useEffect(() => {
    reader.read = read && readForKey(read);
    reader.every = typeof every === "function" ? (data) => every(data as T | undefined) : every;
    reader.timeout = timeout;
    reader.pauseWhenHidden = pauseWhenHidden;
    reader.onFocus = onFocus;
    reader.paused = paused;
    reader.now = clock.get;
    reader.noAnswer = labels.noAnswer;
    entry.changed();
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: the same moment is the same data.
  useEffect(() => {
    if (given && isLive) entry.seed(fromApp(given.data, given.at, clock.exact()));
  }, [entry, given?.at, isLive]);

  // React may hide a part and take away its effects. When they come back, before anything is painted, the
  // part shows what a new one would, because it did not hear of writes and sign-outs meanwhile.
  const wasAway = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the part returns.
  useLayoutEffect(() => {
    if (wasAway.current && cache) beginAnew();
    return () => {
      wasAway.current = true;
    };
  }, []);
  useEffect(() => {
    if (home.entry(key) === entry) return entry.join(reader);
    // It was forgotten since it was drawn.
    beginAnew();
    return undefined;
  }, [entry, reader, home, key]);

  const { clearedAt } = home;
  const actions = useMemo(() => {
    // The app may call them late, such as after a request, when somebody else has signed in.
    const isOver = () => home.clearedAt !== clearedAt;
    return {
      reload: () => (isOver() ? Promise.resolve() : entry.reload(reader)),
      // By the key, because the cache may have forgotten this entry.
      invalidate: () => (isOver() ? Promise.resolve() : home.invalidate(key)),
      set: (data: T) => {
        if (!isOver()) home.entry(key).write(data);
      },
    };
  }, [entry, reader, home, key, clearedAt]);

  const { shown, from, tried } = view(place);
  // Nothing of this key, and no failure: it is asked for, or will be in a moment.
  const isMissing = (!shown.has || from !== key) && tried.error === null;
  const running = isLive && (entry.get().running || isMissing);
  return {
    data: shown.data as T | undefined,
    error: tried.error,
    loading: running && !shown.has,
    refreshing: running && shown.has,
    updatedAt: shown.updatedAt,
    checkedAt: tried.checkedAt ?? shown.updatedAt,
    ...actions,
  };
}

export function createPollCache(): PollCache {
  return new Cache();
}
