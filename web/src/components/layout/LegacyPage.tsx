import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { Page } from 'pergola';
import { ROUTES } from '@/router/routes';
import { usePageFrame } from './pageFrame';
import styles from './LegacyPage.module.scss';

type Fit = 'page' | 'screen' | 'bleed';

/** The app log's tab fills the window under the strip, and a plugin's page also reaches its edges. */
function fitOf({ pathname, search }: { pathname: string; search: string }): Fit {
  if (pathname.startsWith('/plugin-pages')) return 'bleed';
  return pathname === ROUTES.requestLogs && new URLSearchParams(search).get('tab') === 'app'
    ? 'screen'
    : 'page';
}

/**
 * Pergola's strip over a page that still draws its own heading and content. A page that has moved
 * exports `drawsFrame = true` and renders `<Page {...usePageFrame()}>` itself; `MainRoutes` wraps
 * the others in this. Delete it with the last of them.
 */
export function LegacyPage({ children }: { children: ReactNode }) {
  const frame = usePageFrame();
  const fit = fitOf(useLocation());
  return (
    <Page {...frame} headline={false} width="bleed">
      <div className={styles.page} data-fit={fit}>
        {children}
      </div>
    </Page>
  );
}
