import type { PluginListEntry, PluginStoreEntry } from '@/types';
import { isOfficialPlugin } from './pluginResources';
import { comparePluginVersions, isSamePluginVersion } from './pluginVersion';

/** Whether the store's button for this entry updates an installed plugin. */
export const isStoreUpdate = (entry: PluginStoreEntry): boolean =>
  entry.installed && entry.updateAvailable;

/** Whether the store has something to install for this entry, and may. */
export const isStoreOffer = (entry: PluginStoreEntry): boolean =>
  (!entry.installed || entry.updateAvailable) && (!entry.authRequired || entry.authConfigured);

/**
 * Whether the store still makes exactly the offer that the questions before an install or update
 * named: which plugin, from where, in which version, trusted or not, over which installed version,
 * and with which sign-in.
 */
export const isSameStoreOffer = (asked: PluginStoreEntry, now: PluginStoreEntry): boolean =>
  isStoreOffer(now) &&
  asked.id === now.id &&
  asked.name === now.name &&
  asked.sourceId === now.sourceId &&
  asked.sourceUrl === now.sourceUrl &&
  asked.sourceName === now.sourceName &&
  asked.repository === now.repository &&
  asked.installType === now.installType &&
  asked.authRequired === now.authRequired &&
  asked.authConfigured === now.authConfigured &&
  asked.installed === now.installed &&
  isSamePluginVersion(asked.version, now.version) &&
  isSamePluginVersion(asked.installedVersion, now.installedVersion) &&
  isOfficialPlugin(asked) === isOfficialPlugin(now);

/** Whether an installed plugin is still the one a question named. */
export const isSamePlugin = (asked: PluginListEntry, now: PluginListEntry): boolean =>
  asked.id === now.id &&
  asked.path === now.path &&
  asked.metadata?.name === now.metadata?.name &&
  asked.metadata?.author === now.metadata?.author &&
  asked.metadata?.version === now.metadata?.version &&
  asked.metadata?.githubRepository === now.metadata?.githubRepository;

/**
 * Whether the store shows the version that was wanted: the picked one, or for an update at least the
 * one it named. The store lists an installed plugin before an update too, so that alone says nothing.
 */
export const hasWantedVersion = (
  now: PluginStoreEntry,
  asked: PluginStoreEntry,
  pickedVersion: string
): boolean => {
  if (pickedVersion) return isSamePluginVersion(now.installedVersion, pickedVersion);
  if (!isStoreUpdate(asked)) return true;
  return (comparePluginVersions(now.installedVersion, asked.version) ?? -1) >= 0;
};
