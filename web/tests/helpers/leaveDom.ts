import { GlobalRegistrator } from '@happy-dom/global-registrator';

/**
 * Takes a file's DOM down, and puts back what the app keeps outside of its pages. All test files run
 * in one process and in no fixed order, so the next one finds whatever is left: a question that is
 * still open takes its focus, and a message is read as its own. Goes last in `afterAll`.
 *
 * The app is imported here and not above, because React and others look for a DOM as they load, and a
 * file registers its own first.
 */
export async function leaveDom() {
  const { act } = await import('react');
  const { clearToasts } = await import('pergola');
  const stores = await import('@/stores');
  const { useAttentionFeedStore } = await import('@/stores/useAttentionFeed');
  const { useAttentionStore } = await import('@/stores/useAttentionStore');
  const { useBackupRuns } = await import('@/features/taproot-backups/backupRuns');
  const { usePluginOperationStore } = await import('@/features/plugins/pluginOperations');
  const { usePageFreshnessStore } = await import('@/hooks/usePageFreshness');
  const { apiClient } = await import('@/services/api/client');

  const global = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  global.IS_REACT_ACT_ENVIRONMENT = true;
  act(() => {
    clearToasts();
    // With it goes a read that never got its answer.
    stores.useConfigStore.getState().clearCache();
    for (const store of [
      stores.useAuthStore,
      stores.useConfigStore,
      stores.useModelsStore,
      stores.useNotificationStore,
      stores.usePrivacyStore,
      stores.useQuotaStore,
      stores.useThemeStore,
      useAttentionFeedStore,
      useAttentionStore,
      useBackupRuns,
      usePageFreshnessStore,
      usePluginOperationStore,
    ] as { setState: (state: object, replace: true) => void; getInitialState: () => object }[]) {
      store.setState(store.getInitialState(), true);
    }
  });
  delete global.IS_REACT_ACT_ENVIRONMENT;

  // A stub that was put back stays on the client itself, and hides a later stub of its class.
  const own = apiClient as unknown as Record<string, unknown>;
  for (const name of Object.getOwnPropertyNames(own)) {
    if (typeof own[name] === 'function' && own[name] === Object.getPrototypeOf(apiClient)[name]) {
      delete own[name];
    }
  }
  if (GlobalRegistrator.isRegistered) await GlobalRegistrator.unregister();
}
