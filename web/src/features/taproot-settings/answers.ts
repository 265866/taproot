import type { TFunction } from 'i18next';
import { orLost } from '@/features/authFiles/answers';
import { configApi } from '@/services/api/config';
import type { TaprootSettings, TaprootSettingsUpdate } from '@/services/api/taproot';
import { useConfigStore } from '@/stores';

/**
 * A write that was answered with success but without what it did. It may have changed something, so
 * it counts as neither done nor refused.
 */
export class UnclearAnswer extends Error {
  constructor(t: TFunction) {
    super(t('common.answer_unclear'));
    this.name = 'UnclearAnswer';
  }
}

/** A write that was not sent, because the server has something else than the page showed. */
export class ChangedMeanwhile extends Error {
  constructor(t: TFunction) {
    super(t('taproot_settings.changed_meanwhile'));
    this.name = 'ChangedMeanwhile';
  }
}

const isRecord = (value: unknown) =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A read whose answer is not what was asked for. */
export const unreadable = (t: TFunction) => new Error(t('common.answer_unreadable'));

type Kind = 'string' | 'number' | 'boolean';

/** Whether a value is a record whose fields have these types. */
export function hasFields(value: unknown, fields: Record<string, Kind>): boolean {
  if (!isRecord(value)) return false;
  const record = value as Record<string, unknown>;
  return Object.entries(fields).every(
    ([name, kind]) =>
      typeof record[name] === kind && (kind !== 'number' || Number.isFinite(record[name]))
  );
}

/** Whether an answer has everything the Settings page draws. */
export function isSettings(answer: unknown): answer is TaprootSettings {
  if (!isRecord(answer)) return false;
  const { requestLogs, backups, ingest, alerts, info } = answer as Partial<TaprootSettings>;
  return (
    hasFields(requestLogs, { maxDays: 'number', maxBytes: 'number', keepUnrouted404: 'boolean' }) &&
    Array.isArray(requestLogs?.excludePaths) &&
    hasFields(backups, { dailyAt: 'string', keep: 'number' }) &&
    hasFields(ingest, {
      pollInterval: 'string',
      activePollInterval: 'string',
      restartRequired: 'boolean',
    }) &&
    // An older server has no alerts.
    (alerts === undefined ||
      alerts === null ||
      hasFields(alerts, {
        enabled: 'boolean',
        webhookSet: 'boolean',
        webhookHint: 'string',
        webhookInvalid: 'boolean',
        active: 'boolean',
      })) &&
    hasFields(info, {
      configPath: 'string',
      dataDir: 'string',
      version: 'string',
      commit: 'string',
      buildDate: 'string',
      timeZone: 'string',
      utcOffsetSeconds: 'number',
      zoneAbbreviation: 'string',
    })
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

/** Writes request-log to config.yaml, and throws unless the server says that it did. */
export async function writeRecording(enabled: boolean, t: TFunction): Promise<void> {
  const answer: unknown = await orLost(configApi.updateRequestLog(enabled));
  if ((answer as { status?: unknown } | null | undefined)?.status === 'ok') return;
  // It may be written, so the switch shows what config.yaml has now.
  await useConfigStore
    .getState()
    .fetchConfig(true)
    .catch(() => undefined);
  throw new UnclearAnswer(t);
}

/** Writes request-log to config.yaml, then to the config store so other pages see it. */
export async function saveRecording(enabled: boolean, t: TFunction): Promise<void> {
  await writeRecording(enabled, t);
  useConfigStore.getState().updateConfigValue('request-log', enabled);
}
