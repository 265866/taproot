import { useCallback, useContext, useSyncExternalStore } from "react";
import { useHydrating } from "../lib/hydrating";
import { TICK } from "./clock";
import { PergolaContext } from "./context";

const never = () => () => {};

/**
 * What `read` makes of the provider's time. The part draws again only when that is something else,
 * and is asked only at the moments `next` gives. Both may use nothing that is not in `id`.
 * With `fixed`, that is the time and nothing listens.
 */
export function useClock<Value extends string | number>(
  read: (now: number) => Value,
  next: (now: number) => number,
  id: string | number,
  fixed?: number | undefined,
): Value {
  const { clock } = useContext(PergolaContext);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `id` stands for all that `next` uses.
  const subscribe = useCallback(
    (listener: () => void) => clock.subscribe(listener, next),
    [clock, id],
  );
  return useSyncExternalStore(
    fixed === undefined ? subscribe : never,
    () => read(fixed ?? clock.get()),
    () => read(fixed ?? clock.getServer()),
  );
}

/**
 * The provider's time, updated together everywhere. `every` is how often the caller needs a new
 * value: with 30000, it renders again only every 30 seconds. The value itself is never rounded.
 */
export function useNow(every = TICK): number {
  const { clock } = useContext(PergolaContext);
  const hydrating = useHydrating();
  const pace = Math.max(every, TICK);
  const step = (now: number) => Math.floor(now / pace);
  useClock(step, (now) => (step(now) + 1) * pace, pace);
  return hydrating ? clock.getServer() : clock.get();
}
