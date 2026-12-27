import { createContext, useMemo, useState } from 'react';
import { useNeedsYouRuns, type NeedsYouRun, type NeedsYouRuns } from 'pergola';
import type { AttentionItem } from '@/services/api/taprootStatus';
import { useAttentionFeedStore } from '@/stores/useAttentionFeed';

/** What a fix writes to. Two alerts may ask for the same write, which runs once at a time. */
const writeOf = (occurrence: string) => occurrence.slice(0, occurrence.indexOf('\n'));

/**
 * One alert, as it was then. The server gives a later one the same `id`, so what came of a fix goes
 * by this. The title does not count: "Last backup was 27 h ago" changes every hour.
 */
export const occurrenceOf = ({ id, action, since }: AttentionItem) =>
  [`${action.type}:${action.target}`, id, since].join('\n');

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
  // An answer without its time is incomplete, so it withdraws nothing.
  const items = useAttentionFeedStore((state) => (state.data?.at ? state.data.items : undefined));
  const [withdrawn, setWithdrawn] = useState<ReadonlySet<NeedsYouRun>>(() => new Set());

  const ended = [...runs.finished, ...runs.open.filter((run) => run.state === 'failed')];
  const listed = items && new Set(items.map(occurrenceOf));
  const left = ended.filter((run) => withdrawn.has(run) || (listed && !listed.has(run.id)));
  if (left.length !== withdrawn.size || left.some((run) => !withdrawn.has(run))) {
    setWithdrawn(new Set(left));
  }

  return useMemo(() => {
    const running = (id: string) =>
      runs.open.find((run) => run.state === 'running' && writeOf(run.id) === writeOf(id));
    return {
      start: (item) => {
        if (!running(item.id)) runs.start(item);
      },
      get: (id) => {
        const run = runs.get(id);
        return run && !withdrawn.has(run) ? run : running(id);
      },
      finished: runs.finished,
      open: runs.open.filter((run) => !withdrawn.has(run)),
      leftovers: [...withdrawn].filter((run) => run.state === 'failed'),
    };
  }, [runs, withdrawn]);
}

export const NeedsYouRunsContext = createContext<FixRuns | null>(null);
