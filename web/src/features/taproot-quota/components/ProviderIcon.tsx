import { useTranslation } from 'react-i18next';
import {
  getAuthFileIcon,
  getThemeSurfaceIconBackground,
  getTypeLabel,
  isThemeSurfaceIconProvider,
} from '@/features/authFiles/constants';
import type { ResolvedTheme } from '@/types';
import styles from './ProviderIcon.module.scss';

/** A provider's logo, or its first letter. The name stands beside it, so it says nothing itself. */
export function ProviderIcon({ provider, theme }: { provider: string; theme: ResolvedTheme }) {
  const { t } = useTranslation();
  const icon = getAuthFileIcon(provider, theme);
  return (
    <span
      className={styles.icon}
      style={
        isThemeSurfaceIconProvider(provider)
          ? { background: getThemeSurfaceIconBackground(theme) }
          : undefined
      }
      aria-hidden="true"
    >
      {icon ? <img src={icon} alt="" /> : getTypeLabel(t, provider).slice(0, 1).toUpperCase()}
    </span>
  );
}
