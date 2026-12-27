/**
 * Calls `read` now and then every `intervalMs`, but only while the tab is shown. A tab that was
 * hidden past its turn reads once when it is shown again; one that is shown sooner waits for it.
 * Returns the stop function.
 */
export function readWhileShown(read: () => unknown, intervalMs: number): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let due = 0;
  const run = () => {
    clearTimeout(timer);
    if (document.visibilityState !== 'visible') return;
    const wait = due - Date.now();
    if (wait > 0) {
      timer = setTimeout(run, wait);
      return;
    }
    due = Date.now() + intervalMs;
    timer = setTimeout(run, intervalMs);
    void read();
  };
  document.addEventListener('visibilitychange', run);
  run();
  return () => {
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', run);
  };
}
