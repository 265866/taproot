import type { PluginStoreEntry } from '@/types';
import { isOfficialPlugin } from './pluginResources';

/** Whether the store's button for this entry updates an installed plugin. */
export const isStoreUpdate = (entry: PluginStoreEntry): boolean =>
  entry.installed && entry.updateAvailable;

/** Whether the store has something to install for this entry, and may. */
export const isStoreOffer = (entry: PluginStoreEntry): boolean =>
  (!entry.installed || entry.updateAvailable) && (!entry.authRequired || entry.authConfigured);

/**
 * Whether the store still says what the questions before an install or update named: which plugin,
 * from where, in which version, and whether it is trusted.
 */
export const isSameStoreOffer = (asked: PluginStoreEntry, now: PluginStoreEntry): boolean =>
  asked.id === now.id &&
  asked.name === now.name &&
  asked.sourceId === now.sourceId &&
  asked.sourceUrl === now.sourceUrl &&
  asked.sourceName === now.sourceName &&
  asked.repository === now.repository &&
  asked.version === now.version &&
  isOfficialPlugin(asked) === isOfficialPlugin(now) &&
  isStoreUpdate(asked) === isStoreUpdate(now);
