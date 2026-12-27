import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';
import i18n from '@/i18n';
import { pluginsApi, pluginStoreApi } from '@/services/api';
import { apiClient } from '@/services/api/client';
import { useConfigStore, useNotificationStore } from '@/stores';
import type {
  NotificationType,
  PluginListEntry,
  PluginListResponse,
  PluginStoreEntry,
  PluginStoreResponse,
} from '@/types';
import { getErrorMessage, isRecord } from '@/utils/helpers';
import { hasWantedVersion, isSamePlugin, isSameStoreOffer } from './pluginIdentity';
import {
  PLUGIN_STATE_TIMEOUT_MS,
  STORE_STATE_TIMEOUT_MS,
  waitForPluginGone,
  waitForPluginStoreState,
} from './pluginPolling';
import { getPluginTitle, notifyPluginResourcesChanged } from './pluginResources';

/**
 * Installs, updates and removals, from the last answered question to the result. They are kept here
 * and not by a page, so that a plugin has at most one at a time even when its page is left and opened
 * again. Leaving the page withdraws what is not sent yet. What is sent goes on.
 */
export interface PluginOperation {
  id: number;
  pluginId: string;
  /** The store's key of the entry, or empty for a removal. */
  storeKey: string;
  kind: 'install' | 'update' | 'delete';
  name: string;
  /** The page that asked. */
  page: number;
  sent: boolean;
  /** The connection it belongs to. */
  revision: number;
}

export interface PluginResult {
  id: number;
  text: string;
  type: NotificationType;
}

/**
 * How it went for the page that asked. `changed` sent nothing, because the last read showed something
 * else; `now` is what it showed, or null. `ended` includes a withdrawn one and an unconfirmed one.
 */
export type OperationOutcome<T> =
  { status: 'ended' } | { status: 'refused' } | { status: 'changed'; now: T | null };

interface OperationState {
  running: readonly PluginOperation[];
  /** Results that came while no plugin page was open. The next one shows them. */
  missed: readonly PluginResult[];
}

export const usePluginOperationStore = create<OperationState>(() => ({ running: [], missed: [] }));

interface Lists {
  store?: PluginStoreResponse;
  plugins?: PluginListResponse;
}
const listListeners = new Set<(lists: Lists) => void>();
const showLists = (lists: Lists) => listListeners.forEach((listener) => listener(lists));

/** Without an answer to the request there is nothing to wait for, so the list is read once. */
const READ_ONCE = 0;

let lastId = 0;
let openPages = 0;

const isCurrentConnection = ({ revision }: Pick<PluginOperation, 'revision'>) =>
  revision === apiClient.getConnectionRevision();
const isRunning = (id: number) =>
  usePluginOperationStore.getState().running.some((operation) => operation.id === id);
const end = (id: number) =>
  usePluginOperationStore.setState(({ running }) => ({
    running: running.filter((operation) => operation.id !== id),
  }));

function report(name: string, text: string, type: NotificationType) {
  useNotificationStore.getState().showNotification(text, type);
  if (openPages > 0) return;
  lastId += 1;
  // Read later and beside other plugins, so it says which one it is about.
  const result = { id: lastId, text: text.startsWith(name) ? text : `${name}: ${text}`, type };
  usePluginOperationStore.setState(({ missed }) => ({ missed: [...missed, result] }));
}

const unconfirmed = (name: string) =>
  report(
    name,
    i18n.t(
      'plugin_store.unconfirmed',
      "{{name}}: it isn't confirmed that this worked. Check the list.",
      {
        name,
      }
    ),
    'warning'
  );

/** A server that answered has refused. Without an answer nobody knows, and the list has to say. */
const isRefusal = (error: unknown) => isRecord(error) && typeof error.status === 'number';

interface Steps<T, A> {
  /** Reads the list right before. Resolves to `null` when it still shows what was asked about. */
  check: () => Promise<{ now: T | null } | null>;
  send: () => Promise<A>;
  refused: (error: unknown) => void;
  /** Reads the list until it shows the wanted state, and reports what the last read showed. */
  settle: (answer: A | null, assertConnection: () => void) => Promise<void>;
}

async function operate<T, A>(
  what: Omit<PluginOperation, 'id' | 'sent' | 'revision'>,
  { check, send, refused, settle }: Steps<T, A>
): Promise<OperationOutcome<T>> {
  const { running } = usePluginOperationStore.getState();
  // One of an earlier connection can no longer send or report anything.
  const live = running.filter(isCurrentConnection);
  if (live.some(({ pluginId }) => pluginId === what.pluginId)) return { status: 'ended' };
  lastId += 1;
  const operation: PluginOperation = {
    ...what,
    id: lastId,
    sent: false,
    revision: apiClient.getConnectionRevision(),
  };
  usePluginOperationStore.setState({ running: [...live, operation] });
  const isLive = () => isRunning(operation.id) && isCurrentConnection(operation);
  const assertConnection = () => {
    if (!isLive()) throw new DOMException('The connection changed.', 'AbortError');
  };

  try {
    let change: { now: T | null } | null;
    try {
      change = await check();
    } catch (error: unknown) {
      if (!isLive()) return { status: 'ended' };
      refused(error);
      return { status: 'refused' };
    }
    if (!isLive()) return { status: 'ended' };
    if (change) return { status: 'changed', now: change.now };

    usePluginOperationStore.setState((state) => ({
      running: state.running.map((item) =>
        item.id === operation.id ? { ...item, sent: true } : item
      ),
    }));
    let answer: A | null = null;
    try {
      answer = await send();
    } catch (error: unknown) {
      if (!isLive()) return { status: 'ended' };
      if (isRefusal(error)) {
        refused(error);
        return { status: 'refused' };
      }
    }
    if (!isLive()) return { status: 'ended' };
    useConfigStore.getState().clearCache();
    try {
      await settle(answer, assertConnection);
    } catch {
      if (!isLive()) return { status: 'ended' };
      unconfirmed(what.name);
    }
    notifyPluginResourcesChanged();
    return { status: 'ended' };
  } finally {
    end(operation.id);
  }
}

export const getStoreEntryTitle = (entry: PluginStoreEntry) => entry.name || entry.id;
export const getStoreEntryKey = (entry: PluginStoreEntry) => entry.storeId || entry.id;

export function installPlugin(
  page: number,
  asked: PluginStoreEntry,
  pickedVersion: string,
  onRestartRequired: () => void
): Promise<OperationOutcome<PluginStoreEntry>> {
  const storeKey = getStoreEntryKey(asked);
  const name = getStoreEntryTitle(asked);
  const isUpdate = asked.installed;
  const failed = i18n.t(isUpdate ? 'plugin_store.update_failed' : 'plugin_store.install_failed');
  return operate(
    { pluginId: asked.id, storeKey, kind: isUpdate ? 'update' : 'install', name, page },
    {
      // The server installs whatever its registry says at that moment.
      check: async () => {
        const store = await pluginStoreApi.list();
        const now = store.plugins.find((item) => getStoreEntryKey(item) === storeKey) ?? null;
        if (now && isSameStoreOffer(asked, now)) return null;
        showLists({ store });
        return { now };
      },
      send: () =>
        pluginStoreApi.install(asked.id, {
          sourceId: asked.sourceId || undefined,
          version: pickedVersion || undefined,
        }),
      refused: (error) => report(name, `${failed}: ${getErrorMessage(error, failed)}`, 'error'),
      settle: async (answer, assertConnection) => {
        const { response, timedOut } = await waitForPluginStoreState(
          asked.id,
          asked.sourceId,
          (plugin, { pluginsEnabled }) => {
            assertConnection();
            return (
              plugin.installed &&
              plugin.configured &&
              hasWantedVersion(plugin, asked, pickedVersion) &&
              (answer?.restartRequired === true ||
                !pluginsEnabled ||
                !plugin.enabled ||
                (plugin.registered && plugin.effectiveEnabled))
            );
          },
          answer ? STORE_STATE_TIMEOUT_MS : READ_ONCE
        );
        assertConnection();
        showLists({ store: response });
        if (timedOut) {
          unconfirmed(name);
          return;
        }
        report(
          name,
          i18n.t(isUpdate ? 'plugin_store.update_success' : 'plugin_store.install_success'),
          'success'
        );
        if (answer?.restartRequired) {
          onRestartRequired();
          report(name, i18n.t('plugin_store.restart_required_notice'), 'warning');
        } else if (!response.pluginsEnabled) {
          report(name, i18n.t('plugin_store.global_disabled_hint'), 'warning');
        }
      },
    }
  );
}

const needsRestart = (value: unknown) => isRecord(value) && value.restart_required === true;

export function deletePlugin(
  page: number,
  asked: PluginListEntry
): Promise<OperationOutcome<PluginListEntry>> {
  const name = getPluginTitle(asked);
  return operate(
    { pluginId: asked.id, storeKey: '', kind: 'delete', name, page },
    {
      // The server deletes by ID alone.
      check: async () => {
        const plugins = await pluginsApi.list();
        const now = plugins.plugins.find(({ id }) => id === asked.id) ?? null;
        if (now && isSamePlugin(asked, now)) return null;
        showLists({ plugins });
        return { now };
      },
      send: () => pluginsApi.deletePlugin(asked.id),
      refused: (error) => {
        const restart =
          isRecord(error) && (needsRestart(error.details) || needsRestart(error.data));
        const failed = i18n.t('plugin_management.delete_failed');
        const fallback = restart ? i18n.t('plugin_management.delete_restart_required') : failed;
        report(
          name,
          `${failed}: ${getErrorMessage(error, fallback)}`,
          restart ? 'warning' : 'error'
        );
      },
      settle: async (answer, assertConnection) => {
        const { response, timedOut } = await waitForPluginGone(
          asked.id,
          assertConnection,
          answer ? PLUGIN_STATE_TIMEOUT_MS : READ_ONCE
        );
        assertConnection();
        showLists({ plugins: response });
        if (timedOut) unconfirmed(name);
        else report(name, i18n.t('plugin_management.delete_success'), 'success');
        if (answer?.restartRequired) {
          report(name, i18n.t('plugin_management.delete_restart_required'), 'warning');
        }
      },
    }
  );
}

/** What a page of plugins needs from the operations: which run, and the lists they read. */
export function usePluginOperations(onLists: (lists: Lists) => void) {
  const [page] = useState(() => (lastId += 1));
  const running = usePluginOperationStore((state) => state.running).filter(isCurrentConnection);
  const missed = usePluginOperationStore((state) => state.missed);

  useEffect(() => {
    listListeners.add(onLists);
    return () => {
      listListeners.delete(onLists);
    };
  }, [onLists]);

  // A page that slides out stays mounted for a moment, but it is left.
  const isCurrentLayer = usePageTransitionLayer()?.isCurrentLayer ?? true;
  useEffect(() => {
    if (!isCurrentLayer) return;
    openPages += 1;
    return () => {
      openPages -= 1;
      const { running: all } = usePluginOperationStore.getState();
      const withdrawn = all.filter((operation) => operation.page === page && !operation.sent);
      usePluginOperationStore.setState({
        running: all.filter((operation) => !withdrawn.includes(operation)),
        missed: [],
      });
      withdrawn.forEach(({ name }) =>
        useNotificationStore.getState().showNotification(
          i18n.t(
            'plugin_store.withdrawn',
            '{{name}}: nothing was sent, because you left the page.',
            {
              name,
            }
          ),
          'info'
        )
      );
    };
  }, [isCurrentLayer, page]);

  return { page, running, missed };
}
