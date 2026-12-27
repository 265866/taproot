import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { outcomeFromError, REFRESH_CANCELLED } from '@/hooks/useHeaderRefresh';
import type {
  ResetAccount,
  ResetChoice,
  ResetChoiceUpdate,
  ResetSettings,
  ResetSettingsUpdate,
  ResetsOverview,
} from '@/services/api/resets';
import { taprootApi } from '@/services/api/taproot';
import { useAuthStore } from '@/stores';
import { getErrorMessage } from '@/utils/helpers';
import { pollWhileVisible } from '@/utils/pollWhileVisible';

const accountOf = (overview: ResetsOverview | null, { authIndex }: ResetChoiceUpdate) =>
  overview?.providers.flatMap((p) => p.accounts).find((account) => account.authIndex === authIndex);

/** Whether a choice still goes to the account and the reset that the page shows. */
function isSameReset(shown: ResetsOverview | null, now: ResetsOverview, update: ResetChoiceUpdate) {
  const asked = accountOf(shown, update);
  const account = accountOf(now, update);
  if (!asked || !account) return false;
  const grantOf = (of: ResetAccount) => of.grants.find((grant) => grant.id === update.grantId);
  const [before, after] = [grantOf(asked), grantOf(account)];
  return (
    asked.email === account.email &&
    asked.label === account.label &&
    before !== undefined &&
    before.kind === after?.kind
  );
}

/** Whether the settings the server sent back hold what was sent. It always sends all of them. */
function holdsUpdate(settings: ResetSettings, update: ResetSettingsUpdate): boolean {
  if (settings.marginMinutes === null || settings.leadMinutes === null) return false;
  return Object.entries(update).every(([field, value]) => {
    const now = settings[field as keyof ResetSettings];
    return typeof value === 'number' && typeof now === 'number'
      ? Math.abs(now - value) < 1e-9
      : now === value;
  });
}

const sameInstant = (a: string | null, b: string | null) =>
  a === b || (a !== null && b !== null && Date.parse(a) === Date.parse(b));

/** Whether the choice the server sent back is the one that was made. */
const holdsChoice = (
  choice: ResetChoice | null,
  { mode, until }: ResetChoiceUpdate
): choice is ResetChoice =>
  choice !== null &&
  (mode === 'default'
    ? choice.default
    : choice.mode === mode && !choice.default && sameInstant(choice.until, until));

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
 * answer through a failed read.
 */
export function useResetsData(api: ResetsApi = taprootApi) {
  const { t } = useTranslation();
  const connected = useAuthStore((state) => state.connectionStatus === 'connected');
  const [data, setData] = useState<ResetsOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const loadSeq = useRef(0);
  const unconfirmed = t('resets.unconfirmed', {
    defaultValue: 'The server did not confirm it. The page shows what it says now.',
  });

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

  useEffect(() => {
    if (!connected) return;
    return pollWhileVisible(load);
  }, [connected, load]);

  /** Refresh All. */
  const refresh = useCallback(async () => {
    if (!connected) return REFRESH_CANCELLED;
    return outcomeFromError(await load());
  }, [connected, load]);

  /** Reads every account's grants now; the server's answer replaces the overview. */
  const refreshGrants = useCallback(async () => {
    const next = await api.refreshResets();
    // The server stamps every overview it makes.
    if (next.at === null) throw new Error(unconfirmed);
    accept(next);
  }, [accept, api, unconfirmed]);

  const saveSettings = useCallback(
    async (update: ResetSettingsUpdate): Promise<ResetSettings> => {
      const settings = await api.putResetSettings(update);
      loadSeq.current += 1;
      if (!holdsUpdate(settings, update)) {
        void load();
        throw new Error(unconfirmed);
      }
      setData((current) => current && { ...current, settings });
      void load();
      return settings;
    },
    [api, load, unconfirmed]
  );

  const saveChoice = useCallback(
    async (update: ResetChoiceUpdate) => {
      // The index alone does not name the account: another one's file may have taken its place.
      const now = await api.resets();
      if (!isSameReset(data, now, update)) {
        accept(now);
        throw new Error(
          t('resets.account_changed', {
            defaultValue:
              'This account or reset changed in the meantime. Check it and choose again.',
          })
        );
      }
      const choice = await api.putResetChoice(update);
      loadSeq.current += 1;
      if (!holdsChoice(choice, update)) {
        void load();
        throw new Error(unconfirmed);
      }
      setData(
        (current) => current && withChoice(current, update.authIndex, update.grantId, choice)
      );
      void load();
    },
    [accept, api, data, load, t, unconfirmed]
  );

  return {
    connected,
    data,
    error,
    updatedAt,
    load,
    refresh,
    refreshGrants,
    saveSettings,
    saveChoice,
  };
}

export type ResetsData = ReturnType<typeof useResetsData>;
