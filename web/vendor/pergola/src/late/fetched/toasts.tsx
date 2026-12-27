import type { guardToasts } from "../../controls/toastGuard";
import { useAhead } from "./ahead";

const load = () => import("../../controls/toastGuard");

/** Calls back once it is there. Without it, toasts have their usual place. */
export function withGuard(run: (guard: typeof guardToasts) => void): void {
  load().then(
    ({ guardToasts }) => run(guardToasts),
    () => {},
  );
}
/** Also for the toast that says the connection is gone. */
export const useGuardAhead = (): void => useAhead(load);
