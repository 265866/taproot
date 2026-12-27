import { createContext, useMemo, useState } from 'react';
import { useNeedsYouRuns, type NeedsYouRun, type NeedsYouRuns } from 'pergola';
import { useAttentionFeedStore } from '@/stores/useAttentionFeed';

export interface FixRuns extends NeedsYouRuns {
  /** Fixes that failed for alerts the feed has withdrawn since: something to read, not to press. */
  leftovers: readonly NeedsYouRun[];
}

/**
 * The fixes that Needs you started, with their results. The shell holds them, above the pages, so a
 * fix goes on while the user is elsewhere. Once the feed has withdrawn an alert, what came of its
 * fix no longer belongs to any row, also when the Dashboard was not there to see it.
 */
export function useFixRuns(): FixRuns {
  const runs = useNeedsYouRuns();
  const items = useAttentionFeedStore((state) => state.data?.items);
  const [withdrawn, setWithdrawn] = useState<ReadonlySet<NeedsYouRun>>(() => new Set());

  const ended = [...runs.finished, ...runs.open.filter((run) => run.state === 'failed')];
  const listed = items && new Set(items.map(({ id }) => id));
  const left = ended.filter((run) => withdrawn.has(run) || (listed && !listed.has(run.id)));
  if (left.length !== withdrawn.size || left.some((run) => !withdrawn.has(run))) {
    setWithdrawn(new Set(left));
  }

  return useMemo(
    () => ({
      start: runs.start,
      get: (id) => {
        const run = runs.get(id);
        return run && !withdrawn.has(run) ? run : undefined;
      },
      finished: runs.finished,
      open: runs.open.filter((run) => !withdrawn.has(run)),
      leftovers: [...withdrawn].filter((run) => run.state === 'failed'),
    }),
    [runs, withdrawn]
  );
}

export const NeedsYouRunsContext = createContext<FixRuns | null>(null);
