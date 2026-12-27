import type { TFunction } from 'i18next';
import type { TaprootSettings, TaprootSettingsUpdate } from '@/services/api/taproot';

/**
 * A write that was answered with success but without what it did. It may have changed something, so
 * it counts as neither done nor refused.
 */
export class UnclearAnswer extends Error {
  constructor(t: TFunction) {
    super(
      t('common.answer_unclear', {
        defaultValue:
          'The answer did not say what changed. Check what is saved now before trying again.',
      })
    );
    this.name = 'UnclearAnswer';
  }
}

/** A write that was not sent, because the server has something else than the page showed. */
export class ChangedMeanwhile extends Error {
  constructor(t: TFunction) {
    super(
      t('taproot_settings.changed_meanwhile', {
        defaultValue:
          'Somebody else changed this on the server since it was read here, so nothing was saved. Check it and save again.',
      })
    );
    this.name = 'ChangedMeanwhile';
  }
}

const isRecord = (value: unknown) =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Whether an answer has the sections the Settings page draws. */
export function isSettings(answer: unknown): answer is TaprootSettings {
  const settings = answer as Partial<TaprootSettings> | null;
  return (
    isRecord(settings) &&
    [settings?.requestLogs, settings?.backups, settings?.ingest, settings?.info].every(isRecord)
  );
}

/** Whether what an update writes over is on the server as the page shows it. */
export function isAsShown(
  now: TaprootSettings,
  shown: TaprootSettings,
  update: TaprootSettingsUpdate
): boolean {
  const { requestLogs, backups, ingest, alerts } = update;
  const values = (settings: TaprootSettings) =>
    JSON.stringify([
      Object.keys(requestLogs ?? {}).map((k) => settings.requestLogs[k as 'maxDays']),
      Object.keys(backups ?? {}).map((k) => settings.backups[k as 'keep']),
      ingest && settings.ingest.pollInterval,
      alerts?.enabled !== undefined && settings.alerts?.enabled,
      // The webhook never leaves the server, but its last characters do.
      alerts?.discordWebhook !== undefined && [
        settings.alerts?.webhookSet,
        settings.alerts?.webhookHint,
      ],
    ]);
  return values(now) === values(shown);
}
