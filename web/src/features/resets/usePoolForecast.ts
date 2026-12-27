import { useCallback, useEffect, useRef, useState } from 'react';
import { mergeAccountGroups, pageNow } from '@/features/accounts/model';
import { readCredentials } from '@/features/authFiles/readCredentials';
import {
  buildPoolView,
  DEFAULT_BURN_HOURS,
  DEFAULT_FUTURE,
} from '@/features/taproot-quota/model/poolView';
import { HOUR_MS } from '@/features/taproot-quota/model/projection';
import { defaultRange } from '@/features/taproot-quota/model/range';
import { useQuotaData, type QuotaData } from '@/features/taproot-quota/useQuotaData';
import { useNow } from '@/hooks/useNow';
import type { AuthFileItem } from '@/types';
import { getErrorMessage } from '@/utils/helpers';
import type { PoolForecast } from './model';

/** Three quota reads missed, as after sleep or in an outage: too old to forecast from. */
const MAX_AGE_MS = 15 * 60_000;

/**
 * The provider's forecast exactly as the Accounts page makes it: the same reads, the same accounts
 * (the credential files decide which exist and are enabled), and the same clock.
 */
export function accountsForecast(
  provider: string | undefined,
  quota: QuotaData | null,
  files: AuthFileItem[] | null,
  clock: number
): PoolForecast | null {
  if (!quota || !files || clock - quota.now > MAX_AGE_MS) return null;
  const group = mergeAccountGroups(quota.groups, files, true).find((g) => g.provider === provider);
  if (!group?.hasQuotaData) return null;
  const now = pageNow(clock, quota.now);
  const view = buildPoolView(group, {
    now,
    range: defaultRange(now),
    burnWindowMs: DEFAULT_BURN_HOURS * HOUR_MS,
    future: DEFAULT_FUTURE,
  });
  if (view.accounts.length === 0) return null;
  return { now, emptyAt: view.projection.emptyAt, horizon: view.horizon };
}

/**
 * Reads what the forecast needs, on the quota data's own schedule. `reload` resolves to its error,
 * or ''.
 */
export function usePoolForecast(provider: string | undefined) {
  const clock = useNow();
  const [range] = useState(() => defaultRange(Date.now()));
  const { data: quota, refresh: reloadQuota } = useQuotaData(range);
  const [files, setFiles] = useState<AuthFileItem[] | null>(null);
  const filesRequest = useRef(0);
  /** When the credentials were last asked for. */
  const filesAsked = useRef(0);

  const loadFiles = useCallback(async (): Promise<string> => {
    const id = ++filesRequest.current;
    filesAsked.current = Date.now();
    try {
      const listed = await readCredentials();
      if (id === filesRequest.current) setFiles(listed);
      return '';
    } catch (error: unknown) {
      // The last list still says which accounts exist; without one there is no forecast.
      return getErrorMessage(error);
    }
  }, []);

  const quotaAt = quota?.now;
  useEffect(() => {
    // A reload asks for both itself, and its credentials are as new as its quota.
    if (quotaAt !== undefined && filesAsked.current < quotaAt) void loadFiles();
  }, [loadFiles, quotaAt]);

  const reload = useCallback(async () => {
    const [quotaError, filesError] = await Promise.all([reloadQuota(), loadFiles()]);
    return quotaError || filesError;
  }, [loadFiles, reloadQuota]);

  return { forecast: accountsForecast(provider, quota, files, clock), reload };
}
