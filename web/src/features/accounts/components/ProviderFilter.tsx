import { useEffect, useRef } from 'react';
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

const LINE_PX = 16;

/**
 * Pergola's line takes each wheel step as pixels, also from a mouse that counts in lines or pages, and
 * moves for events that were already handled. Both are settled here, before the line hears of them.
 */
function useWheelUnits() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    const onWheel = (event: WheelEvent) => {
      if (event.defaultPrevented) {
        event.stopPropagation();
        return;
      }
      const line = box.querySelector('[role="radiogroup"]');
      const sideways = Math.abs(event.deltaX) >= Math.abs(event.deltaY);
      if (!line || event.deltaMode === 0 || event.ctrlKey || event.shiftKey || sideways) return;
      event.stopPropagation();
      const before = line.scrollLeft;
      line.scrollLeft += event.deltaY * (event.deltaMode === 1 ? LINE_PX : line.clientWidth);
      // At its end the wheel moves the page, as it does for pixels.
      if (line.scrollLeft !== before) event.preventDefault();
    };
    box.addEventListener('wheel', onWheel, { capture: true, passive: false });
    return () => box.removeEventListener('wheel', onWheel, { capture: true });
  }, []);
  return ref;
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
  const box = useWheelUnits();
  return (
    <div ref={box} className={styles.filter}>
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
