import type { PluginListEntry, PluginStoreEntry, PluginStoreInstallResult } from '@/types';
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

const normalizePluginVersion = (version: string) => version.trim().replace(/^v/i, '');
export const pluginVersionMatches = (left: string, right: string): boolean =>
  normalizePluginVersion(left) === normalizePluginVersion(right);

/**
 * Whether the store now reports what an install or update should have brought. An installed plugin
 * was there before an update too, so an update also needs a new version that leaves none to offer.
 */
export const isInstalledVersion = (
  now: PluginStoreEntry,
  {
    asked,
    isUpdate,
    version,
    result,
  }: {
    asked: PluginStoreEntry;
    isUpdate: boolean;
    /** The version that was picked, or empty for the latest. */
    version: string;
    result: Pick<PluginStoreInstallResult, 'version'>;
  }
): boolean => {
  if (version) return pluginVersionMatches(now.installedVersion, version);
  if (!isUpdate) return true;
  return (
    !now.updateAvailable &&
    !pluginVersionMatches(now.installedVersion, asked.installedVersion) &&
    pluginVersionMatches(now.installedVersion, result.version || asked.version)
  );
};
