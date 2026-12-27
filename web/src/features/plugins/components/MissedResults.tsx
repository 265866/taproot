import { Callout, type Tone } from 'pergola';
import type { NotificationType } from '@/types';
import type { PluginResult } from '../pluginOperations';

const TONE: Record<NotificationType, Tone> = {
  success: 'ok',
  info: 'info',
  warning: 'warning',
  error: 'danger',
};

/** How an install, update or removal ended whose page had been left. */
export function MissedResults({ results }: { results: readonly PluginResult[] }) {
  return results.map(({ id, text, type }) => (
    <Callout key={id} tone={TONE[type]}>
      {text}
    </Callout>
  ));
}
