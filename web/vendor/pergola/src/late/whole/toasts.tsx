import { guardToasts } from "../../controls/toastGuard";

export const withGuard = (run: (guard: typeof guardToasts) => void): void => run(guardToasts);
export const useGuardAhead = (): void => {};
