import { createContext, useContext } from 'react';
import { useTranslation } from 'react-i18next';
import type { PageProps } from 'pergola';
import { usePageFreshnessStore } from '@/hooks/usePageFreshness';
import { intervalParts } from '@/utils/time/ago';

export interface PageFrame {
  /** The page's name in the strip. */
  title: string;
  /** The tab's title, with the dot while something needs the user. */
  documentTitle: string | undefined;
  /** Refresh All: the page's data and what the pages share. It runs in the shell, above the pages. */
  refreshing: boolean;
  onRefresh: () => void;
}

/** What the shell knows about the page in one layer. */
export const PageFrameContext = createContext<PageFrame>({
  title: '',
  documentTitle: undefined,
  refreshing: false,
  onRefresh: () => undefined,
});

/**
 * The strip of a page that draws Pergola's `Page` itself: `<Page {...usePageFrame()}>`. Its name and
 * Refresh All come from the shell, and the updated stamp from the page's own `usePageFreshness`.
 */
export function usePageFrame(): Pick<
  PageProps,
  'title' | 'documentTitle' | 'refreshing' | 'onRefresh' | 'updatedAt' | 'interval'
> {
  const { t } = useTranslation();
  const frame = useContext(PageFrameContext);
  const updatedAt = usePageFreshnessStore((state) => state.updatedAt);
  const intervalMs = usePageFreshnessStore((state) => state.intervalMs);
  const every = intervalMs ? intervalParts(intervalMs) : null;
  return {
    ...frame,
    // A page that claims no stamp has none, rather than one that says nothing has loaded.
    updatedAt: updatedAt ?? undefined,
    interval: every
      ? t(`console.refreshes_every_${every.unit}`, { count: every.count })
      : undefined,
  };
}
