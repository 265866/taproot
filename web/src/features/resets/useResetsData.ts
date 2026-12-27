import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { orLost } from '@/features/authFiles/answers';
import { useVisit } from '@/features/authFiles/hooks/useVisit';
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
    before.kind === after?.kind &&
    // Somebody else may have chosen for this reset too.
    JSON.stringify(before.choice) === JSON.stringify(after?.choice)
  );
}

/** Whether a setting that `update` replaces is another one than the page shows. */
const isOutdated = (
  shown: ResetSettings,
  now: ResetSettings,
  update: ResetSettingsUpdate
): boolean =>
  (Object.keys(update) as (keyof ResetSettingsUpdate)[]).some(
    (field) => now[field] !== shown[field] && now[field] !== update[field]
  );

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
  const visit = useVisit();
  const unconfirmed = t('resets.unconfirmed');

  /** The API client fills in what is missing; the server dates every answer and names a provider. */
  const complete = useCallback(
    (next: ResetsOverview): ResetsOverview => {
      if (next.at !== null && next.providers.length > 0) return next;
      throw new Error(t('resets.incomplete_answer'));
    },
    [t]
  );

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
      const next = complete(await api.resets());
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
  }, [api, complete, connected]);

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
    accept(complete(await api.refreshResets()));
  }, [accept, api, complete]);

  const saveSettings = useCallback(
    async (update: ResetSettingsUpdate): Promise<ResetSettings> => {
      const now = complete(await api.resets());
      if (data && isOutdated(data.settings, now.settings, update)) {
        accept(now);
        throw new Error(t('taproot_settings.changed_meanwhile'));
      }
      const settings = await orLost(api.putResetSettings(update));
      loadSeq.current += 1;
      if (!settings || !holdsUpdate(settings, update)) {
        void load();
        throw new Error(unconfirmed);
      }
      setData((current) => current && { ...current, settings });
      void load();
      return settings;
    },
    [accept, api, complete, data, load, t, unconfirmed]
  );

  /** Saves the choices of one card, one after the other, and reads the overview once at the end. */
  const saveChoices = useCallback(
    async (updates: ResetChoiceUpdate[]) => {
      const isHere = visit();
      let sent = false;
      try {
        for (const update of updates) {
          // The index alone does not name the account: another one's file may have taken its place.
          const now = complete(await api.resets());
          if (!isHere()) {
            throw new Error(t('auth_files.left_not_sent'));
          }
          if (!isSameReset(data, now, update)) {
            accept(now);
            sent = false;
            throw new Error(t('resets.account_changed'));
          }
          sent = true;
          const choice = await orLost(api.putResetChoice(update));
          loadSeq.current += 1;
          if (!holdsChoice(choice, update)) throw new Error(unconfirmed);
          setData(
            (current) => current && withChoice(current, update.authIndex, update.grantId, choice)
          );
        }
      } finally {
        if (sent) void load();
      }
    },
    [accept, api, complete, data, load, t, unconfirmed, visit]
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
    saveChoices,
  };
}

export type ResetsData = ReturnType<typeof useResetsData>;
