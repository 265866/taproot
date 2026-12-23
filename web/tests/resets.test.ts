import { afterEach, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import '@/i18n';
import { en } from '@/i18n/resources';
import { ClaudeResetsTab } from '@/features/resets/components/ClaudeResetsTab';
import { HowItWorks } from '@/features/resets/components/HowItWorks';
import { MemoryRouter } from 'react-router-dom';
import {
  holdNote,
  resetOutlooks,
  selectedProvider,
  settingsDraft,
  settingsUpdate,
  type PoolForecast,
  providerStacks,
  resetStacks,
} from '@/features/resets/model';
import { withChoice, type ResetsData } from '@/features/resets/useResetsData';
import { pageImports } from '@/router/pageImports';
import { ROUTES } from '@/router/routes';
import { normalizeResetsOverview, untilFromChoice } from '@/services/api/resets';
import { createTaprootClient } from '@/services/api/taproot';
import { usePrivacyStore } from '@/stores/usePrivacyStore';

afterEach(() => {
  usePrivacyStore.setState({ showEmails: false });
});

const grant = {
  id: 'full-reset-2611',
  label: 'Full reset',
  kind: 'full',
  automatable: true,
  resetsLeft: 1,
  endsAt: '2026-12-20T00:00:00Z',
  usableNow: false,
  useRequiresLimit: true,
  paused: false,
  refill: 0.42,
  usable: 0.42,
  atRisk: false,
  choice: { mode: 'use_when_out', until: null, default: true },
  blockedReason: 'Usable once alice@example.com reaches a limit it refills.',
};

const body = {
  settings: {
    mode: 'live',
    backstop: true,
    marginMinutes: 10,
    leadMinutes: 60,
    minRefill: 0.25,
    dailyCap: 2,
  },
  plan: {
    state: 'waiting',
    line: 'Waiting: alice@example.com still has 12% of its week.',
    candidate: { authIndex: 'a1', grantId: 'full-reset-2611' },
  },
  providers: [
    {
      provider: 'claude',
      burnPerHour: 0.05,
      accounts: [
        {
          authIndex: 'a1',
          label: 'alice@example.com',
          email: 'alice@example.com',
          state: 'serving',
          weekly: { utilization: 0.88, resetsAt: '2026-12-11T09:00:00Z' },
          fillHours: 31.4,
          read: { at: '2026-12-08T11:55:00Z', error: null },
          cooldownUntil: null,
          grants: [
            grant,
            {
              ...grant,
              id: 'launch-2610-fable',
              label: '',
              kind: 'fable',
              resetsLeft: 2,
              refill: 0.26,
              choice: { mode: 'hold', until: null, default: true },
              blockedReason: null,
              usableNow: true,
            },
          ],
        },
        {
          authIndex: 'a2',
          label: 'work-claude',
          email: '',
          state: 'signed_out',
          weekly: { utilization: 1.2, resetsAt: null },
          fillHours: null,
          read: { at: null, error: 'HTTP 429' },
          cooldownUntil: null,
          grants: [
            {
              ...grant,
              id: 'weekly-2612',
              label: '',
              kind: 'weekly',
              usableNow: true,
              choice: { mode: 'use_when_out', until: null, default: true },
              blockedReason: 'The daily cap for default choices is used up.',
            },
          ],
        },
      ],
    },
  ],
  history: [
    {
      id: 7,
      at: '2026-12-07T10:00:00Z',
      authIndex: 'a1',
      label: 'alice@example.com',
      grantId: 'full-reset-2611',
      grantLabel: 'Full reset',
      trigger: 'auto',
      dryRun: true,
      state: 'simulated',
      result: 'reset',
      reason: '',
      refill: 0.42,
      detail: 'Would have spent the full reset on alice@example.com.',
    },
    {
      id: 6,
      at: '2026-12-06T10:00:00Z',
      authIndex: 'a2',
      label: 'work-claude',
      grantId: 'weekly-2612',
      grantLabel: '',
      trigger: 'manual',
      dryRun: false,
      state: 'failed',
      result: '',
      reason: 'upstream_failed',
      refill: null,
      detail: '',
    },
  ],
  at: '2026-12-08T12:00:00Z',
};

describe('the /resets normalizer', () => {
  test('reads the documented shape', () => {
    const overview = normalizeResetsOverview(body);
    expect(overview.settings).toEqual(body.settings as typeof overview.settings);
    expect(overview.plan.candidate).toEqual({ authIndex: 'a1', grantId: 'full-reset-2611' });
    const [claude] = overview.providers;
    expect(claude.provider).toBe('claude');
    expect(claude.accounts[0].weekly).toEqual({
      utilization: 0.88,
      resetsAt: '2026-12-11T09:00:00Z',
    });
    expect(claude.accounts[0].grants[0]).toMatchObject({
      id: 'full-reset-2611',
      kind: 'full',
      refill: 0.42,
      choice: { mode: 'use_when_out', until: null, default: true },
    });
    expect(overview.history[0]).toMatchObject({ id: 7, trigger: 'auto', state: 'simulated' });
    expect(overview.history[1]).toMatchObject({ id: 6, state: 'failed' });
    expect(overview.providers[0].accounts[1].weekly).toEqual({ utilization: 1, resetsAt: null });
  });

  test('ignores unknown fields and drops bad values without throwing', () => {
    const overview = normalizeResetsOverview({
      surprise: { nested: true },
      settings: { mode: 'turbo', backstop: 'yes', marginMinutes: -5, minRefill: 3, dailyCap: NaN },
      plan: { state: 'thinking', line: 42, candidate: { authIndex: 'a1' } },
      providers: [
        null,
        { provider: '' },
        { provider: 'Has Spaces' },
        {
          provider: 'Claude',
          burnPerHour: 'fast',
          extra: 1,
          accounts: [
            { label: 'no auth index' },
            {
              authIndex: 'a1',
              state: 'asleep',
              weekly: { utilization: -0.5, resetsAt: 'tomorrow' },
              read: 'never',
              cooldownUntil: 'soon',
              grants: [
                { label: 'no id' },
                {
                  id: 'g1',
                  kind: 'mega',
                  refill: -0.1,
                  resetsLeft: 2.7,
                  endsAt: 'not a time',
                  choice: { mode: 'always', until: '2026-12-09T00:00:00Z' },
                  automatable: 'true',
                },
                { id: 'g1', kind: 'full' },
              ],
            },
            { authIndex: 'a1' },
          ],
        },
        { provider: 'claude', accounts: [] },
      ],
      history: [{ id: 'x' }, { id: 3, trigger: 'robot', state: 'odd', refill: 2, at: 'nope' }],
      at: 'yesterday',
    });
    expect(overview.settings).toEqual({
      mode: null,
      backstop: false,
      marginMinutes: null,
      leadMinutes: null,
      minRefill: null,
      dailyCap: null,
    });
    expect(overview.plan).toEqual({ state: null, line: '', candidate: null });
    expect(overview.providers.map((p) => p.provider)).toEqual(['claude']);
    const [claude] = overview.providers;
    expect(claude.burnPerHour).toBeNull();
    expect(claude.accounts).toHaveLength(1);
    const [account] = claude.accounts;
    expect(account).toMatchObject({
      authIndex: 'a1',
      state: null,
      weekly: null,
      read: { at: null, error: null },
      cooldownUntil: null,
    });
    expect(account.grants).toHaveLength(1);
    expect(account.grants[0]).toMatchObject({
      id: 'g1',
      kind: 'other',
      refill: null,
      resetsLeft: 2,
      endsAt: null,
      choice: null,
      automatable: false,
    });
    expect(overview.history).toEqual([
      expect.objectContaining({ id: 3, trigger: null, state: null, refill: null, at: null }),
    ]);
    expect(overview.at).toBeNull();
  });

  test('dry run is no longer a mode, so it reads as unknown', () => {
    expect(normalizeResetsOverview({ settings: { mode: 'dry_run' } }).settings.mode).toBeNull();
    expect(normalizeResetsOverview({ settings: { mode: 'off' } }).settings.mode).toBe('off');
    expect(normalizeResetsOverview({ settings: { mode: 'live' } }).settings.mode).toBe('live');
  });

  test('a body that is not an object reads as empty', () => {
    for (const raw of [null, 'oops', [], 7]) {
      const overview = normalizeResetsOverview(raw);
      expect(overview.providers).toEqual([]);
      expect(overview.history).toEqual([]);
      expect(overview.settings.mode).toBeNull();
    }
  });
});

describe('until choices', () => {
  const now = Date.parse('2026-12-08T12:34:56.789Z');
  test('give RFC 3339 UTC times in whole seconds, or null for no end', () => {
    expect(untilFromChoice('none', now)).toBeNull();
    expect(untilFromChoice('6h', now)).toBe('2026-12-08T18:34:56Z');
    expect(untilFromChoice('24h', now)).toBe('2026-12-09T12:34:56Z');
    expect(untilFromChoice('3d', now)).toBe('2026-12-11T12:34:56Z');
  });
});

describe('the settings form', () => {
  const saved = normalizeResetsOverview(body).settings;
  test('sends only the fields that changed, with the refill as a fraction', () => {
    const draft = settingsDraft(saved);
    expect(draft).toEqual({
      marginMinutes: '10',
      leadMinutes: '60',
      minRefillPercent: '25',
      dailyCap: '2',
    });
    expect(settingsUpdate(saved, draft)).toEqual({ update: {} });
    expect(settingsUpdate(saved, { ...draft, minRefillPercent: '40', dailyCap: '3' })).toEqual({
      update: { minRefill: 0.4, dailyCap: 3 },
    });
  });

  test('refuses a field that is not a number of zero or more', () => {
    const draft = settingsDraft(saved);
    expect(settingsUpdate(saved, { ...draft, leadMinutes: '' })).toEqual({
      invalid: 'leadMinutes',
    });
    expect(settingsUpdate(saved, { ...draft, marginMinutes: '-1' })).toEqual({
      invalid: 'marginMinutes',
    });
    expect(settingsUpdate(saved, { ...draft, dailyCap: 'two' })).toEqual({ invalid: 'dailyCap' });
  });

  test('holds each field to its range, whole numbers except the refill', () => {
    const draft = settingsDraft(saved);
    for (const [field, value] of [
      ['marginMinutes', '721'],
      ['marginMinutes', '2.5'],
      ['leadMinutes', '0'],
      ['leadMinutes', '61'],
      ['minRefillPercent', '100.5'],
      ['dailyCap', '11'],
      ['dailyCap', '1.5'],
    ] as const) {
      expect(settingsUpdate(saved, { ...draft, [field]: value })).toEqual({ invalid: field });
    }
    expect(
      settingsUpdate(saved, {
        marginMinutes: '720',
        leadMinutes: '1',
        minRefillPercent: '12.5',
        dailyCap: '0',
      })
    ).toEqual({ update: { marginMinutes: 720, leadMinutes: 1, minRefill: 0.125, dailyCap: 0 } });
    for (const field of ['marginMinutes', 'leadMinutes', 'minRefillPercent', 'dailyCap']) {
      expect(
        en.resets.settings.invalid[field as keyof typeof en.resets.settings.invalid]
      ).toBeTruthy();
    }
  });
});

describe('page model', () => {
  test('keeps the chosen provider while the server lists it, else the first', () => {
    const providers = normalizeResetsOverview({
      providers: [{ provider: 'claude' }, { provider: 'codex' }],
    }).providers;
    expect(selectedProvider(providers, null)?.provider).toBe('claude');
    expect(selectedProvider(providers, 'codex')?.provider).toBe('codex');
    expect(selectedProvider(providers, 'gone')?.provider).toBe('claude');
    expect(selectedProvider([], 'claude')).toBeNull();
  });

  const accountWith = (grants: unknown[]) =>
    normalizeResetsOverview({
      providers: [{ provider: 'claude', accounts: [{ authIndex: 'a1', grants }] }],
    }).providers[0].accounts[0];

  test("stacks an account's resets by kind, the soonest to expire first, and counts them", () => {
    const now = Date.parse('2026-12-08T12:00:00Z');
    const hold = { mode: 'hold', until: null, default: true };
    const fable = { ...grant, kind: 'fable', choice: hold, blockedReason: null };
    const account = accountWith([
      { ...grant, id: 'spent', resetsLeft: 0 },
      { ...grant, id: 'expired', endsAt: '2026-12-08T11:00:00Z' },
      { ...grant, id: 'weekly', kind: 'weekly' },
      { ...fable, id: 'f-late', endsAt: '2027-03-09T00:00:00Z', resetsLeft: 2 },
      { ...fable, id: 'f-soon', endsAt: '2027-01-09T00:00:00Z' },
      { ...fable, id: 'f-blocked', endsAt: '2027-01-01T00:00:00Z', blockedReason: 'Paused.' },
      { ...grant, id: 'odd-1', kind: 'other' },
      { ...grant, id: 'odd-2', kind: 'other' },
    ]);
    expect(resetStacks(account, now).map((s) => [s.grants.map((g) => g.id), s.left])).toEqual([
      [['weekly'], 1],
      [['f-soon', 'f-late', 'f-blocked'], 4],
      [['odd-1'], 1],
      [['odd-2'], 1],
    ]);
    // A spent account shows nothing.
    expect(resetStacks(accountWith([{ ...grant, resetsLeft: 0 }]), now)).toEqual([]);
  });

  test('a stack shows Use when out while any of its resets has it', () => {
    const now = Date.parse('2026-12-08T12:00:00Z');
    const out = { mode: 'use_when_out', until: null, default: true };
    const front = (choice: object) =>
      resetStacks(
        accountWith([
          { ...grant, id: 'held', choice: { ...out, mode: 'hold' } },
          { ...grant, id: 'later', endsAt: '2027-03-09T00:00:00Z', choice },
        ]),
        now
      )[0].grant.id;
    expect(front(out)).toBe('later');
    // Past its end, Use when out acts as Hold.
    expect(front({ ...out, until: '2026-12-08T11:00:00Z' })).toBe('held');
  });

  test("lists the plan's candidate first, then the soonest to expire", () => {
    const now = Date.parse('2026-12-08T12:00:00Z');
    const provider = normalizeResetsOverview({
      providers: [
        {
          provider: 'claude',
          accounts: [
            { authIndex: 'a1', grants: [{ ...grant, id: 'late', endsAt: '2027-03-01T00:00:00Z' }] },
            { authIndex: 'a2', grants: [{ ...grant, id: 'soon', endsAt: '2026-12-10T00:00:00Z' }] },
            { authIndex: 'a3', grants: [{ ...grant, id: 'never', endsAt: null }] },
          ],
        },
      ],
    }).providers[0];
    const ids = (candidate: { authIndex: string; grantId: string } | null) =>
      providerStacks(provider, candidate, now).map((s) => s.grant.id);
    expect(ids(null)).toEqual(['soon', 'late', 'never']);
    expect(ids({ authIndex: 'a1', grantId: 'late' })).toEqual(['late', 'soon', 'never']);
  });

  describe('the forecast', () => {
    const now = Date.parse('2026-12-23T14:00:00Z');
    const runsOut = Date.parse('2026-12-23T21:29:00Z');
    const horizon = Date.parse('2026-12-29T08:00:00Z');
    const card = (id: string, endsAt: string | null, extra: object = {}, state = 'serving') =>
      resetStacks(
        normalizeResetsOverview({
          providers: [
            {
              provider: 'claude',
              accounts: [
                {
                  authIndex: id,
                  state,
                  weekly: { utilization: 0.5, resetsAt: '2026-12-28T00:00:00Z' },
                  fillHours: 30,
                  grants: [{ ...grant, id, endsAt, ...extra }],
                },
              ],
            },
          ],
        }).providers[0].accounts[0],
        now
      )[0];
    const kinds = (stacks: ReturnType<typeof card>[], emptyAt: number | null) => {
      const outlooks = resetOutlooks(stacks, { now, emptyAt, horizon });
      return stacks.map((s) => outlooks.get(s.key)?.kind ?? null);
    };
    const tomorrow = card('a', '2026-12-25T07:59:00Z', { atRisk: true });

    test('a reset that outlasts the run-out is likely needed, at risk or not', () => {
      expect([...resetOutlooks([tomorrow], { now, emptyAt: runsOut, horizon }).values()]).toEqual([
        { kind: 'needed', at: '2026-12-23T21:29:00.000Z' },
      ]);
      expect(kinds([tomorrow], now)).toEqual(['out_now']);
      // Only the first: using it refills the pool.
      expect(kinds([tomorrow, card('b', '2026-12-28T00:00:00Z')], runsOut)).toEqual([
        'needed',
        null,
      ]);
    });

    test('a card is needed when any of its resets outlasts the run-out', () => {
      const later = card('a', '2026-12-28T00:00:00Z').grant;
      const two = { ...tomorrow, grants: [tomorrow.grant, later] };
      const between = Date.parse('2026-12-26T00:00:00Z');
      expect(kinds([two], between)).toEqual(['needed']);
      expect(kinds([two], Date.parse('2026-12-28T12:00:00Z'))).toEqual(['not_needed']);
      const paused = { ...two, grants: [tomorrow.grant, { ...later, paused: true }] };
      expect(kinds([paused], between)).toEqual([null]);
    });

    test('a paused reset, or one cooling down past the run-out, leaves the tag to the next', () => {
      const held = card('b', '2026-12-28T00:00:00Z');
      const paused = card('a', '2026-12-25T07:59:00Z', { paused: true });
      expect(kinds([paused, held], runsOut)).toEqual([null, 'needed']);
      const cooling = (until: string) => ({
        ...tomorrow,
        account: { ...tomorrow.account, cooldownUntil: until },
      });
      expect(kinds([cooling('2026-12-24T00:00:00Z'), held], runsOut)).toEqual([null, 'needed']);
      expect(kinds([cooling('2026-12-23T18:00:00Z'), held], runsOut)).toEqual(['needed', null]);
    });

    test('a reset the pool outlasts is likely not needed, up to the horizon', () => {
      expect(kinds([tomorrow], Date.parse('2026-12-27T00:00:00Z'))).toEqual(['not_needed']);
      expect(kinds([tomorrow], Date.parse('2026-12-25T07:59:00Z'))).toEqual(['not_needed']);
      expect(kinds([tomorrow, card('late', '2027-01-20T00:00:00Z')], null)).toEqual([
        'not_needed',
        null,
      ]);
    });

    test('says nothing without a forecast, an expiry, or a usable full or weekly reset', () => {
      expect(resetOutlooks([tomorrow], null).size).toBe(0);
      expect(
        kinds(
          [
            card('f', '2026-12-25T00:00:00Z', { kind: 'fable' }),
            card('n', null),
            card('s', '2026-12-25T00:00:00Z', {}, 'signed_out'),
            card('d', '2026-12-25T00:00:00Z', {}, 'disabled'),
          ],
          runsOut
        )
      ).toEqual([null, null, null, null]);
    });

    test('only a held reset gets a note, and only when holding costs something', () => {
      const live = { mode: 'live', backstop: true } as const;
      const hold = { choice: { mode: 'hold', until: null, default: false } };
      const needed = { kind: 'needed', at: '2026-12-23T21:29:00Z' } as const;
      expect(holdNote(tomorrow, needed, live, now)).toEqual([]);
      const held = card('a', '2026-12-25T07:59:00Z', { ...hold, atRisk: true });
      expect(holdNote(held, needed, live, now)).toEqual(['hold', 'why', 'backstop']);
      expect(holdNote(held, { kind: 'not_needed' }, live, now)).toEqual(['why', 'backstop']);
      expect(holdNote({ ...held, left: 2 }, null, { ...live, backstop: false }, now)).toEqual([
        'why_next',
        'unused',
      ]);
      expect(holdNote(held, null, { ...live, mode: 'off' }, now)).toEqual(['why', 'unused']);
      expect(holdNote(card('a', '2026-12-24T13:00:00Z', hold), null, live, now)).toEqual([
        'backstop',
      ]);
      expect(holdNote(card('a', '2027-01-20T00:00:00Z', hold), null, live, now)).toEqual([]);
      expect(holdNote(card('a', null, hold), null, live, now)).toEqual([]);
      // Unknown times rank as at risk, which isn't enough to say so.
      const later = { ...held, grant: { ...held.grant, endsAt: '2027-01-20T00:00:00Z' } };
      expect(holdNote(later, null, live, now)).toEqual(['why', 'backstop']);
      for (const unknown of [{ fillHours: null }, { weekly: null }]) {
        const account = { ...later.account, ...unknown };
        expect(holdNote({ ...later, account }, null, live, now)).toEqual([]);
      }
      // The at-risk rank measures the weekly limit, not Fable's.
      const fable = card('a', '2027-01-20T00:00:00Z', { ...hold, kind: 'fable', atRisk: true });
      expect(holdNote(fable, null, live, now)).toEqual([]);
      const passed = { choice: { mode: 'use_when_out', until: '2026-12-23T13:00:00Z' } };
      expect(holdNote(card('a', '2026-12-24T13:00:00Z', passed), null, live, now)).toEqual([
        'backstop',
      ]);
    });
  });

  test('a saved choice replaces only its grant', () => {
    const overview = normalizeResetsOverview(body);
    const next = withChoice(overview, 'a1', 'launch-2610-fable', {
      mode: 'use_when_out',
      until: '2026-12-09T00:00:00Z',
      default: false,
    });
    const grants = next.providers[0].accounts[0].grants;
    expect(grants[0].choice).toEqual(overview.providers[0].accounts[0].grants[0].choice);
    expect(grants[1].choice).toEqual({
      mode: 'use_when_out',
      until: '2026-12-09T00:00:00Z',
      default: false,
    });
  });
});

describe('the taproot client', () => {
  test('reads and writes the resets endpoints', async () => {
    const seen: { method: string; path: string; body: unknown }[] = [];
    const client = createTaprootClient('/taproot/api/v1', async (input, init) => {
      const path = String(input).replace('/taproot/api/v1', '');
      seen.push({
        method: init?.method ?? 'GET',
        path,
        body: init?.body ? JSON.parse(String(init.body)) : null,
      });
      if (path === '/resets/settings') return Response.json({ settings: { mode: 'live' } });
      if (path === '/resets/choices')
        return Response.json({ choice: { mode: 'hold', until: null, default: false } });
      return Response.json(body);
    });
    expect((await client.resets()).providers).toHaveLength(1);
    expect((await client.refreshResets()).plan.state).toBe('waiting');
    expect((await client.putResetSettings({ mode: 'live' })).mode).toBe('live');
    expect(
      await client.putResetChoice({ authIndex: 'a1', grantId: 'g', mode: 'default', until: null })
    ).toEqual({ mode: 'hold', until: null, default: false });
    expect(seen).toEqual([
      { method: 'GET', path: '/resets', body: null },
      { method: 'POST', path: '/resets/refresh', body: null },
      { method: 'PUT', path: '/resets/settings', body: { mode: 'live' } },
      {
        method: 'PUT',
        path: '/resets/choices',
        body: { authIndex: 'a1', grantId: 'g', mode: 'default', until: null },
      },
    ]);
  });

  test('a rate-limited refresh carries its wait', async () => {
    const client = createTaprootClient('/taproot/api/v1', async () =>
      Response.json(
        { error: { code: 'rate_limited', message: 'slow down', retryAfter: 42 } },
        { status: 429 }
      )
    );
    await expect(client.refreshResets()).rejects.toMatchObject({
      status: 429,
      code: 'rate_limited',
      retryAfter: 42,
    });
  });
});

// Moves every timestamp in the fixture by the time since body.at. Server
// rendering reads the clock that useNow froze at import, so the tab sees the
// fixture as just written, whatever day the tests run.
const shiftedToNow = <T>(value: T): T => {
  const delta = Date.now() - Date.parse(body.at);
  return JSON.parse(JSON.stringify(value), (_key, field) =>
    typeof field === 'string' && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(field)
      ? new Date(Date.parse(field) + delta).toISOString()
      : field
  );
};

describe('the Claude tab', () => {
  const overview = normalizeResetsOverview(shiftedToNow(body));
  const data = {
    load: async () => null,
    refreshGrants: async () => undefined,
    saveSettings: async () => overview.settings,
    saveChoice: async () => undefined,
  } as unknown as ResetsData;
  const render = () =>
    renderToStaticMarkup(
      createElement(
        MemoryRouter,
        null,
        createElement(ClaudeResetsTab, {
          overview,
          provider: overview.providers[0],
          data,
          forecast: null,
        })
      )
    );

  test('shows how taproot decides, the usable resets, and the history with emails masked', () => {
    const html = render();
    expect(html).not.toContain('alice@example.com');
    const modes = [...html.matchAll(/role="radio"[^>]*>([^<]+)</g)].map((m) => m[1]);
    expect(modes.slice(0, 2)).toEqual(['Off', 'Live']);
    // The plan's state and the server's sentence, masked.
    expect(html).toContain('Waiting');
    expect(html).toContain('Waiting: a•••e@e•••.com still has 12% of its week.');
    expect(html).toContain('How it works');
    expect(html).toContain('Next up');
    // Weekly limits and the manual redeem rows are gone.
    expect(html).not.toContain('Weekly 88% used');
    expect(html).not.toContain('Redeem');
    // The planned reset leads, with its refill, how many are left, and a link to use it.
    expect(html).toContain('42% of a week');
    expect(html).toContain('1 left');
    expect(html).toContain('href="/accounts?provider=claude&amp;manage=a1"');
    expect(html).toContain('Use now in Accounts');
    // The same account's Fable reset has its own card, count, refill, and setting.
    expect(html).toContain('aria-label="Fable reset on a•••e@e•••.com"');
    expect(html).toContain('2 left');
    expect(html).toContain('26% of a week');
    expect(html).toContain('aria-label="Automatic use of Fable reset on a•••e@e•••.com"');
    expect(html).not.toContain('more after this one');
    // A signed-out account's reset says why taproot can't use it.
    expect(html).toContain('This account is signed out, so taproot can&#x27;t use its resets.');
    // A server blocker shows even when Anthropic says the grant is usable now.
    expect(html).toContain('Usable once a•••e@e•••.com reaches a limit it refills.');
    expect(html).toContain('Couldn&#x27;t check work-claude&#x27;s resets: HTTP 429');
    expect(html).toContain('aria-label="Automatic use of Full reset on a•••e@e•••.com"');
    expect(html).not.toContain('(default)');
    // A history row written by 0.10.x keeps its Dry run tag and Simulated state.
    expect(html).toContain('Dry run');
    expect(html).toContain('Simulated');
    expect(html).toContain('Not sent');
    expect(html).toContain('Advanced');
    usePrivacyStore.setState({ showEmails: true });
    const shown = render();
    expect(shown).toContain('alice@example.com');
    expect(shown).toContain('aria-label="Automatic use of Full reset on alice@example.com"');
  });

  const renderOverview = (shown: typeof overview, forecast: PoolForecast | null = null) =>
    renderToStaticMarkup(
      createElement(
        MemoryRouter,
        null,
        createElement(ClaudeResetsTab, {
          overview: shown,
          provider: shown.providers[0],
          data,
          forecast,
        })
      )
    );

  test("shows the server's line in every state, and Next up only in Live", () => {
    // Idle also covers every account signed out, or nothing on Use when out: the server says so.
    const idle = {
      ...overview,
      plan: {
        ...overview.plan,
        state: 'idle' as const,
        line: 'Claude is serving. No reset is set to Use when out, so taproot won’t spend one when Claude runs out.',
      },
    };
    const html = renderOverview(idle);
    expect(html).toContain('Watching');
    expect(html).toContain('No reset is set to Use when out');
    expect(html).toContain('Next up');
    const off = {
      ...idle,
      settings: { ...idle.settings, mode: 'off' as const },
      plan: { ...idle.plan, state: 'off' as const, line: 'Automatic use is off.' },
    };
    const offHtml = renderOverview(off);
    expect(offHtml).toContain('Automatic use is off.');
    // The server still names the reset it would use, but Off spends none.
    expect(offHtml).not.toContain('Next up');
  });

  test('tags the reset Claude will likely need, and never calls it unneeded', () => {
    const emptyAt = Date.now() + 3_600_000;
    const html = renderOverview(overview, { now: Date.now(), emptyAt, horizon: emptyAt });
    expect(html).toContain('>Likely needed<');
    expect(html).toContain('Claude may run out about ');
    expect(html).not.toContain('>Likely not needed<');
    const lasts = renderOverview(overview, {
      now: Date.now(),
      emptyAt: null,
      horizon: Date.now() + 3e10,
    });
    expect(lasts).toContain('>Likely not needed<');
    expect(lasts).toContain('Claude should last until then');
    expect(renderOverview(overview, { now: 5, emptyAt: 5, horizon: 9 })).toContain(
      '>Claude is out<'
    );
  });

  test('a held reset Claude will likely need says what Hold does, with the saved minimum', () => {
    const [first, ...rest] = overview.providers[0].accounts;
    const choice = { mode: 'hold' as const, until: null, default: false };
    const held = { ...first, grants: [{ ...first.grants[0], choice, atRisk: true }] };
    const shown = {
      ...overview,
      providers: [{ ...overview.providers[0], accounts: [held, ...rest] }],
    };
    const emptyAt = Date.now() + 3_600_000;
    const html = renderOverview(shown, { now: Date.now(), emptyAt, horizon: emptyAt });
    expect(html).toContain(
      'A reset on Hold isn&#x27;t used when Claude is out. Holding this won&#x27;t save it for later. It expires before this account is likely to run out after its next weekly reset. Taproot uses it only in its last hour, if it can still give back at least 25% of a week.'
    );
  });

  test("a signed-out account's reset has no Use now link", () => {
    const html = renderOverview(overview);
    expect(html).toContain('manage=a1');
    expect(html).not.toContain('manage=a2');
  });
});

describe('How it works', () => {
  test("explains the policy with the server's thresholds", () => {
    const settings = normalizeResetsOverview(body).settings;
    const html = renderToStaticMarkup(createElement(HowItWorks, { settings }));
    expect(html).toContain('none comes back on its own within 10 min (the wait margin)');
    expect(html).toContain(
      'less left than the pool uses in 1 h at the pace of the last 20 minutes'
    );
    expect(html).toContain('Never for a usable refill under 25% of a week');
    expect(html).toContain('At most 2 a day for resets left on their default choice');
    // Settings the server didn't send fall back to the server's defaults.
    const bare = renderToStaticMarkup(
      createElement(HowItWorks, {
        settings: {
          ...settings,
          marginMinutes: null,
          leadMinutes: null,
          minRefill: null,
          dailyCap: null,
        },
      })
    );
    expect(bare).toContain('within 1 h (the wait margin)');
    expect(bare).toContain('the pool uses in 3 min');
    expect(bare).toContain('under 20% of a week');
    expect(bare).toContain('At most 1 a day');
  });
});

describe('route and sidebar wiring', () => {
  test('Resets has a route, a page chunk, a nav item after Accounts, and its strings', () => {
    expect(ROUTES.resets).toBe('/resets');
    expect(typeof pageImports.resets).toBe('function');
    expect(readFileSync('src/router/MainRoutes.tsx', 'utf8')).toContain(
      '{ path: ROUTES.resets, element: <ResetsPage /> }'
    );
    const layout = readFileSync('src/components/layout/MainLayout.tsx', 'utf8');
    expect(layout).toContain(
      "link('accounts', 'nav.accounts'),\n        link('resets', 'nav.resets'),"
    );
    expect(en.nav.resets).toBe('Resets');
    expect(en.resets.live_confirm).toBe(
      "Taproot will spend resets on its own when every account runs out, and spend any reset in its last hour if that still refills something. A spent reset can't be undone."
    );
  });
});
