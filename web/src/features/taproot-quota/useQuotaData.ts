import { useCallback, useEffect, useRef, useState } from 'react';
import { readWhileShown } from '@/features/authFiles/readWhileShown';
import { taprootApi } from '@/services/api/taproot';
import { buildProviderGroups, type ProviderGroup } from './model/fromApi';
import { HOUR_MS } from './model/projection';
import type { DateRange } from './model/range';

/** Longest burn window plus room for a baseline observation of an idle weekly window. */
const LOOKBACK_MS = 6 * HOUR_MS + 7 * 24 * HOUR_MS;
const AUTO_REFRESH_MS = 5 * 60_000;

export interface QuotaData {
  groups: ProviderGroup[];
  /** The instant the data was read; the projection starts here. */
  now: number;
}

/**
 * Reads accounts, current windows, and recorded series covering the range and the burn
 * lookback before now. Credential files come from the caller.
 */
export function useQuotaData(range: DateRange) {
  const [data, setData] = useState<QuotaData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const requestRef = useRef(0);

  /** Resolves to the error it showed, or '' (also when a newer load took over). */
  const load = useCallback(async (): Promise<string> => {
    const id = ++requestRef.current;
    setLoading(true);
    setError('');
    const now = Date.now();
    const from = Math.min(range.from, now) - LOOKBACK_MS;
    try {
      const [accounts, current, series] = await Promise.all([
        taprootApi.accounts(),
        taprootApi.quotaCurrent(),
        taprootApi.quotaSeries({
          from: new Date(from).toISOString(),
          to: new Date(now + 60_000).toISOString(),
        }),
      ]);
      if (id !== requestRef.current) return '';
      setData({
        groups: buildProviderGroups(accounts.accounts, current.accounts, series.series),
        now,
      });
      return '';
    } catch (err: unknown) {
      if (id !== requestRef.current) return '';
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
      return message;
    } finally {
      if (id === requestRef.current) setLoading(false);
    }
  }, [range.from]);

  useEffect(() => {
    const stop = readWhileShown(load, AUTO_REFRESH_MS);
    return () => {
      stop();
      requestRef.current += 1;
    };
  }, [load]);

  return { data, loading, error, refresh: load };
}
