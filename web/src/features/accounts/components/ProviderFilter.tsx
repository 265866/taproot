import { useTranslation } from 'react-i18next';
import { SegmentedControl } from 'pergola';
import { getTypeLabel } from '@/features/authFiles/constants';
import { ProviderIcon } from '@/features/taproot-quota/components/ProviderIcon';
import { useThemeStore } from '@/stores';
import styles from './ProviderFilter.module.scss';

export interface ProviderChoices {
  /** `all`, then each provider with an account. */
  types: string[];
  counts: Record<string, number>;
  active: string;
}

/** Which provider's accounts the page shows, each with its count. A long list scrolls sideways. */
export function ProviderFilter({
  types,
  counts,
  active,
  onChange,
}: ProviderChoices & { onChange: (type: string) => void }) {
  const { t } = useTranslation();
  const resolvedTheme = useThemeStore((state) => state.resolvedTheme);
  return (
    <div className={styles.filter}>
      <SegmentedControl
        label={t('taproot_quota.controls.providers')}
        overflow="scroll"
        value={active}
        onChange={onChange}
        options={types.map((type) => ({
          value: type,
          label: type === 'all' ? t('auth_files.filter_all') : getTypeLabel(t, type),
          icon: type === 'all' ? undefined : <ProviderIcon provider={type} theme={resolvedTheme} />,
          count: counts[type] ?? 0,
        }))}
      />
    </div>
  );
}
