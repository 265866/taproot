import type { TFunction } from 'i18next';
import { configApi } from '@/services/api/config';
import { useConfigStore } from '@/stores';
import { UnclearAnswer } from './answers';

/** Writes request-log to config.yaml, and throws unless the server says that it did. */
export async function writeRecording(enabled: boolean, t: TFunction): Promise<void> {
  const answer: unknown = await configApi.updateRequestLog(enabled);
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
