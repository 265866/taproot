import { useEffect } from "react";

const asked = new Set<() => Promise<unknown>>();
/** Long enough for the page's own data to be there. */
const WAIT = 3000;

/**
 * Fetches a file once the page has loaded and has nothing else to do. A page may stay open while the app is updated
 * on its server, and what it had not fetched by then is gone.
 */
export function useAhead(load: () => Promise<unknown>, isNeeded = true): void {
  useEffect(() => {
    if (!isNeeded || asked.has(load)) return;
    asked.add(load);
    const begin = () => void load().catch(() => asked.delete(load));
    const wait = () =>
      setTimeout(() => {
        if (window.requestIdleCallback) window.requestIdleCallback(begin);
        else begin();
      }, WAIT);
    if (document.readyState === "complete") wait();
    else window.addEventListener("load", wait, { once: true });
  }, [load, isNeeded]);
}
