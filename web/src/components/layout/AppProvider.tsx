import { useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { PergolaProvider, type LinkProps } from 'pergola';
import { useEmailMask } from '@/hooks/useEmailMask';
import { pergolaLabels } from '@/i18n/pergolaLabels';
import { useAttentionStore } from '@/stores/useAttentionStore';
import { THEME_OPTIONS } from '@/stores/useThemeStore';
import { getSidebarShortcutLabel, isMacPlatform } from '@/utils/sidebarShortcut';

/** Pages keep their own scroll position (see `PageTransition`), so `scroll` has nothing to do here. */
function RouterLink({ scroll: _scroll, href, ...rest }: LinkProps) {
  return <Link to={href} {...rest} />;
}

/**
 * What Pergola's parts need from the app: the router's links, the words, the theme's key, and the
 * email mask. The mask runs on every text a part is given each time it is drawn, so Show emails
 * also changes a toast or a dialog that is already open.
 */
export function AppProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const attention = useAttentionStore((state) => state.count);
  const labels = useMemo(
    () =>
      pergolaLabels(t, { sidebarShortcut: getSidebarShortcutLabel(isMacPlatform()), attention }),
    [t, attention]
  );
  return (
    <PergolaProvider link={RouterLink} formatText={mask} labels={labels} theme={THEME_OPTIONS}>
      {children}
    </PergolaProvider>
  );
}
