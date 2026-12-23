import { describe, expect, test } from 'bun:test';
import { mergeAccountGroups, pageNow } from '@/features/accounts/model';
import { accountsForecast } from '@/features/resets/usePoolForecast';
import type { QuotaAccount } from '@/features/taproot-quota/model/fromApi';
import {
  buildPoolView,
  DEFAULT_BURN_HOURS,
  DEFAULT_FUTURE,
} from '@/features/taproot-quota/model/poolView';
import { HOUR_MS as H } from '@/features/taproot-quota/model/projection';
import { defaultRange } from '@/features/taproot-quota/model/range';
import type { AuthFileItem } from '@/types';

const FETCHED = Date.UTC(2026, 11, 23, 14);
const WEEK = 168 * H;

/** At `used` of its week, having used `perHour` of it each hour. */
const account = (authIndex: string, used: number, perHour: number, resetsIn = 72 * H) =>
  ({
    authIndex,
    provider: 'claude',
    label: authIndex,
    email: '',
    plan: '',
    disabled: false,
    lastSeen: null,
    windows: [
      {
        window: 'seven_day',
        utilization: used,
        resetsAt: FETCHED + resetsIn,
        observedAt: FETCHED,
        periodMs: WEEK,
      },
    ],
    series: [
      {
        window: 'seven_day',
        periodMs: WEEK,
        points: [6, 5, 4, 3, 2, 1, 0].map((h) => ({ t: FETCHED - h * H, u: used - perHour * h })),
        resets: [],
      },
    ],
  }) satisfies QuotaAccount;
const file = (authIndex: string, disabled = false): AuthFileItem => ({
  name: `${authIndex}.json`,
  provider: 'claude',
  auth_index: authIndex,
  disabled,
});
const quota = (...accounts: QuotaAccount[]) => ({
  now: FETCHED,
  groups: [{ provider: 'claude', accounts, hasQuotaData: true }],
});

describe('the Resets forecast', () => {
  /** What AccountsPage and its ProviderCard compute for Pool empty at the opening controls. */
  const poolEmpty = (data: ReturnType<typeof quota>, files: AuthFileItem[], clock: number) => {
    const now = pageNow(clock, data.now);
    return buildPoolView(mergeAccountGroups(data.groups, files, true)[0], {
      now,
      range: defaultRange(now),
      burnWindowMs: DEFAULT_BURN_HOURS * H,
      future: DEFAULT_FUTURE,
    }).projection.emptyAt;
  };

  test("is Accounts' Pool empty as the clock moves past the read", () => {
    const data = quota(account('a', 0.6, 0.05));
    for (const clock of [FETCHED - 40_000, FETCHED, FETCHED + 4 * 60_000]) {
      const forecast = accountsForecast('claude', data, [file('a')], clock);
      expect(forecast?.emptyAt).toBe(poolEmpty(data, [file('a')], clock));
      expect(forecast?.emptyAt).toBeGreaterThan(forecast?.now ?? Infinity);
    }
  });

  test('an empty pool is empty now, even while the minute clock trails the read', () => {
    const forecast = accountsForecast(
      'claude',
      quota(account('a', 1, 0)),
      [file('a')],
      FETCHED - 40_000
    );
    expect(forecast?.emptyAt).toBe(forecast?.now ?? null);
  });

  test('a week that has reset since the read is full again', () => {
    const data = quota(account('a', 1, 0, 60_000));
    expect(accountsForecast('claude', data, [file('a')], FETCHED)?.emptyAt).toBe(FETCHED);
    expect(accountsForecast('claude', data, [file('a')], FETCHED + 120_000)?.emptyAt).toBeNull();
  });

  test('counts only accounts with an enabled credential file, as Accounts does', () => {
    // A Claude API key has no file and no windows, so it would count as a full account.
    const apiKey = { ...account('key', 0, 0), windows: [], series: [] };
    const out = account('a', 1, 0);
    const files = [file('a'), file('off', true)];
    const data = quota(out, apiKey, account('off', 0, 0));
    expect(accountsForecast('claude', data, files, FETCHED)?.emptyAt).toBe(FETCHED);
  });

  test('says nothing before the files load, for another provider, or from an old read', () => {
    const data = quota(account('a', 0.6, 0.05));
    expect(accountsForecast('claude', null, [file('a')], FETCHED)).toBeNull();
    expect(accountsForecast('claude', data, null, FETCHED)).toBeNull();
    expect(accountsForecast('codex', data, [file('a')], FETCHED)).toBeNull();
    expect(accountsForecast('claude', data, [file('a', true)], FETCHED)).toBeNull();
    expect(accountsForecast('claude', data, [file('b')], FETCHED)).toBeNull();
    expect(accountsForecast('claude', data, [file('a')], FETCHED + 16 * 60_000)).toBeNull();
  });
});
