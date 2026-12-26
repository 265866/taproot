import { createContext } from 'react';
import type { NeedsYouRuns } from 'pergola';

/**
 * The fixes that Needs you started, with their results. The shell holds them, above the pages, so a
 * fix that is still running when the user leaves the Dashboard is still running, and cannot be sent
 * twice, when they come back.
 */
export const NeedsYouRunsContext = createContext<NeedsYouRuns | null>(null);
