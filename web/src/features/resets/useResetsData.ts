import { useCallback, useEffect, useRef, useState } from 'react';
import { outcomeFromError, REFRESH_CANCELLED } from '@/hooks/useHeaderRefresh';
import { authFilesApi } from '@/services/api/authFiles';
import type {
  ResetChoice,
  ResetChoiceUpdate,
  ResetSettings,
  ResetSettingsUpdate,
  ResetsOverview,
} from '@/services/api/resets';
import { taprootApi } from '@/services/api/taproot';
import { useAuthStore } from '@/stores';
import type { AuthFileItem } from '@/types';
import { getErrorMessage } from '@/utils/helpers';
import { pollWhileVisible } from '@/utils/pollWhileVisible';

/** The API calls the page makes; tests pass their own. */
export type ResetsApi = Pick<
  typeof taprootApi,
  'resets' | 'refreshResets' | 'putResetSettings' | 'putResetChoice'
>;

/** Puts a saved choice into the overview, so the row shows it before the next read. */
export function withChoice(
  overview: ResetsOverview,
  authIndex: string,
  grantId: string,
  choice: ResetChoice
): ResetsOverview {
  return {
    ...overview,
    providers: overview.providers.map((provider) => ({
      ...provider,
      accounts: provider.accounts.map((account) =>
        account.authIndex !== authIndex
          ? account
          : {
              ...account,
              grants: account.grants.map((grant) =>
                grant.id === grantId ? { ...grant, choice } : grant
              ),
            }
      ),
    })),
  };
}

/**
 * The Resets page's data: `GET /resets` every 30 s while the tab is visible, keeping the last good
 * answer through a failed read, and the credential files the manual redeem rows need.
 */
export function useResetsData(api: ResetsApi = taprootApi) {
  const connected = useAuthStore((state) => state.connectionStatus === 'connected');
  const [data, setData] = useState<ResetsOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [files, setFiles] = useState<AuthFileItem[] | null>(null);
  const loadSeq = useRef(0);
  const filesSeq = useRef(0);

  const accept = useCallback((next: ResetsOverview) => {
    loadSeq.current += 1;
    setData(next);
    setError(null);
    setUpdatedAt(Date.now());
  }, []);

  /** Resolves to the failure's message, or null. A newer load or mutation wins. */
  const load = useCallback(async (): Promise<string | null> => {
    if (!connected) return null;
    const seq = ++loadSeq.current;
    try {
      const next = await api.resets();
      if (seq === loadSeq.current) {
        setData(next);
        setError(null);
        setUpdatedAt(Date.now());
      }
      return null;
    } catch (err: unknown) {
      const message = getErrorMessage(err, 'Request failed');
      if (seq === loadSeq.current) setError(message);
      return message;
    }
  }, [api, connected]);

  const loadFiles = useCallback(async (): Promise<string | null> => {
    if (!connected) return null;
    const seq = ++filesSeq.current;
    try {
      const list = await authFilesApi.list();
      if (seq === filesSeq.current) setFiles(list?.files ?? []);
      return null;
    } catch (err: unknown) {
      if (seq === filesSeq.current) setFiles((previous) => previous ?? []);
      return getErrorMessage(err, 'Request failed');
    }
  }, [connected]);

  useEffect(() => {
    if (!connected) return;
    return pollWhileVisible(load);
  }, [connected, load]);

  useEffect(() => {
    void loadFiles();
  }, [loadFiles]);

  /** Refresh All: the overview and the credential files. */
  const refresh = useCallback(async () => {
    if (!connected) return REFRESH_CANCELLED;
    const [pageError, filesError] = await Promise.all([load(), loadFiles()]);
    return outcomeFromError(pageError ?? filesError);
  }, [connected, load, loadFiles]);

  /** Reads every account's grants now; the server's answer replaces the overview. */
  const refreshGrants = useCallback(async () => {
    accept(await api.refreshResets());
  }, [accept, api]);

  const saveSettings = useCallback(
    async (update: ResetSettingsUpdate): Promise<ResetSettings> => {
      const settings = await api.putResetSettings(update);
      loadSeq.current += 1;
      setData((current) => current && { ...current, settings });
      void load();
      return settings;
    },
    [api, load]
  );

  const saveChoice = useCallback(
    async (update: ResetChoiceUpdate) => {
      const choice = await api.putResetChoice(update);
      loadSeq.current += 1;
      if (choice)
        setData(
          (current) => current && withChoice(current, update.authIndex, update.grantId, choice)
        );
      void load();
    },
    [api, load]
  );

  return {
    connected,
    data,
    error,
    updatedAt,
    files,
    load,
    refresh,
    refreshGrants,
    saveSettings,
    saveChoice,
  };
}

export type ResetsData = ReturnType<typeof useResetsData>;
