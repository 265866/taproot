import type { TFunction } from 'i18next';
import type { TaprootSettings } from '@/services/api/taproot';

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

const isRecord = (value: unknown) =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A read whose answer is not what was asked for. */
export const unreadable = (t: TFunction) =>
  new Error(t('common.answer_unreadable', { defaultValue: 'The answer could not be read.' }));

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

/** Whether an answer has the sections the Settings page draws. */
export function isSettings(answer: unknown): answer is TaprootSettings {
  const settings = answer as Partial<TaprootSettings> | null;
  return (
    isRecord(settings) &&
    [settings?.requestLogs, settings?.backups, settings?.ingest, settings?.info].every(isRecord)
  );
}
