import type { PluginListEntry, PluginStoreEntry } from '@/types';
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

/** Whether an installed plugin is still the one a question named. */
export const isSamePlugin = (asked: PluginListEntry, now: PluginListEntry): boolean =>
  asked.id === now.id &&
  asked.path === now.path &&
  asked.metadata?.name === now.metadata?.name &&
  asked.metadata?.author === now.metadata?.author &&
  asked.metadata?.version === now.metadata?.version &&
  asked.metadata?.githubRepository === now.metadata?.githubRepository;
