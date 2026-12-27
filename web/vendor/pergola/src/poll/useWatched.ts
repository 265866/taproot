import { useEffect, useRef, useState } from "react";

const SIGNS = ["pointermove", "pointerdown", "keydown", "wheel", "touchstart", "scroll"] as const;
/** `setTimeout` runs at once for anything longer. */
const LONGEST = 2 ** 31 - 1;

/**
 * Whether somebody was here lately: false once nothing was moved, pressed or scrolled for `after`
 * milliseconds, and true again at the first sign. For a poll that slows down on a screen that only
 * hangs there: `every: useWatched() ? 15_000 : 120_000`. It reads at once when somebody comes back
 * and the data is older than the shorter wait. Defaults to 5 minutes.
 */
export function useWatched(after = 300_000): boolean {
  const [isWatched, setWatched] = useState(true);
  /** The last sign, which a new `after` counts from too. */
  const last = useRef<number | null>(null);
  useEffect(() => {
    last.current ??= performance.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = () => {
      const left = (last.current ?? 0) + after - performance.now();
      timer = left > 0 ? setTimeout(look, Math.min(left, LONGEST)) : undefined;
      setWatched(left > 0);
    };
    // It runs for every move of a mouse, so it only notes the time while the timer is set.
    const note = () => {
      last.current = performance.now();
      if (timer === undefined) look();
    };
    const options = { passive: true, capture: true };
    for (const sign of SIGNS) window.addEventListener(sign, note, options);
    look();
    return () => {
      clearTimeout(timer);
      for (const sign of SIGNS) window.removeEventListener(sign, note, options);
    };
  }, [after]);
  return isWatched;
}
