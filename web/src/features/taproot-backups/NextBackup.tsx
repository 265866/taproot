import { useTranslation } from 'react-i18next';
import { KeyValue, KeyValueRow } from 'pergola';
import { formatBrowserTime, formatServerTime, type ServerZone } from './model/schedule';
import styles from './NextBackup.module.scss';

/**
 * The next scheduled backup in server time and in the viewer's time, each with its zone's name,
 * because the schedule runs on the server's clock.
 */
export function NextBackup({
  nextRunAt,
  zone,
  browserTimeZone,
}: {
  nextRunAt: string;
  zone: ServerZone;
  /** Stands in for the browser's zone in tests. */
  browserTimeZone?: string;
}) {
  const { t } = useTranslation();
  const rows = [
    [t('taproot_backups.next.server_time'), formatServerTime(nextRunAt, zone)],
    [t('taproot_backups.next.your_time'), formatBrowserTime(nextRunAt, undefined, browserTimeZone)],
  ] as const;
  return (
    <div className={styles.next}>
      <span>{t('taproot_backups.next.title')}</span>
      <KeyValue label={t('taproot_backups.next.title')}>
        {rows.map(([label, { time, zone: name }]) => (
          <KeyValueRow key={label} label={label}>
            {t('taproot_backups.next.zoned', { time, zone: name })}
          </KeyValueRow>
        ))}
      </KeyValue>
    </div>
  );
}
