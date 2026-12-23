import { useTranslation } from 'react-i18next';
import type { ResetSettings } from '@/services/api/resets';
import { formatPercent } from '../model';
import styles from '../ResetsPage.module.scss';

/** "45 min", or whole hours as "1 h". */
const formatMinutes = (minutes: number) =>
  minutes >= 60 && minutes % 60 === 0 ? `${minutes / 60} h` : `${minutes} min`;

/**
 * The whole policy in plain terms, for the reader who wants it: when taproot uses a reset, how it
 * picks one, its limits, how a claim stays safe, and the backstop. The thresholds are the saved
 * settings; the fixed times match `internal/taproot/resets` (engine.go and service.go).
 */
export function HowItWorks({ settings }: { settings: ResetSettings }) {
  const { t } = useTranslation();
  const values = {
    wait: formatMinutes(settings.marginMinutes ?? 60),
    lead: formatMinutes(settings.leadMinutes ?? 3),
    percent: formatPercent(settings.minRefill ?? 0.2),
    count: settings.dailyCap ?? 1,
  };
  const section = (key: string, items: string[]) => (
    <section className={styles.howSection}>
      <h3 className={styles.howTitle}>{t(`resets.how.${key}.title`)}</h3>
      <ul className={styles.howList}>
        {items.map((item) => (
          <li key={item}>{t(`resets.how.${key}.${item}`, values)}</li>
        ))}
      </ul>
    </section>
  );
  return (
    <div className={styles.how}>
      {section('when', ['out', 'projected', 'fable', 'demand'])}
      {section('pick', [
        'eligible',
        'refill',
        'usable',
        'risk',
        'first',
        'second',
        'third',
        'forecast',
      ])}
      {section('limits', ['floor', 'cap', 'gap', 'refused'])}
      {section('claim', ['fresh', 'journal', 'unknown'])}
      {section('backstop', ['rule'])}
      {section('reads', ['interval', 'check'])}
    </div>
  );
}
