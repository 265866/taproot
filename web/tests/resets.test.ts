import { afterEach, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import '@/i18n';
import { en } from '@/i18n/resources';
import { ClaudeResetsTab } from '@/features/resets/components/ClaudeResetsTab';
import {
  fileForAccount,
  selectedProvider,
  settingsDraft,
  settingsUpdate,
} from '@/features/resets/model';
import { withChoice, type ResetsData } from '@/features/resets/useResetsData';
import { pageImports } from '@/router/pageImports';
import { ROUTES } from '@/router/routes';
import { normalizeResetsOverview, untilFromChoice } from '@/services/api/resets';
import { createTaprootClient } from '@/services/api/taproot';
import { usePrivacyStore } from '@/stores/usePrivacyStore';
import type { AuthFileItem } from '@/types';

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
  next: true,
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
              automatable: false,
              refill: null,
              next: false,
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
              next: false,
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

  test('finds the credential file by auth index', () => {
    const files = [
      { name: 'a.json', type: 'claude', auth_index: 'a0' },
      { name: 'b.json', type: 'claude', authIndex: 'a1' },
    ] as AuthFileItem[];
    expect(fileForAccount(files, 'a1')?.name).toBe('b.json');
    expect(fileForAccount(files, 'a9')).toBeNull();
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

describe('the Claude tab', () => {
  const overview = normalizeResetsOverview(body);
  const data = {
    files: null,
    load: async () => null,
    refreshGrants: async () => undefined,
    saveSettings: async () => overview.settings,
    saveChoice: async () => undefined,
  } as unknown as ResetsData;
  const render = () =>
    renderToStaticMarkup(
      createElement(ClaudeResetsTab, { overview, provider: overview.providers[0], data })
    );

  test('shows the plan, the account, its grants, and the history with emails masked', () => {
    const html = render();
    expect(html).not.toContain('alice@example.com');
    const modes = [...html.matchAll(/role="radio"[^>]*>([^<]+)</g)].map((m) => m[1]);
    expect(modes.slice(0, 2)).toEqual(['Off', 'Live']);
    expect(html).toContain(
      'Taproot spends resets set to Use when out when every account runs out.'
    );
    expect(html).not.toContain('only reports what it would have spent');
    // A history row written by 0.10.x keeps its Dry run tag and Simulated state.
    expect(html).toContain('Dry run');
    expect(html).toContain('Waiting');
    expect(html).toContain('Weekly 88% used');
    expect(html).toContain('42% of a week');
    expect(html).toContain('Use when out (default)');
    expect(html).toContain('Manual only');
    expect(html).toContain('Planned');
    expect(html).toContain('Fable reset');
    expect(html).toContain('Simulated');
    expect(html).toContain('Advanced');
    expect(html).toMatch(/<h2[^>]*>a•••e@e•••\.com<\/h2>/);
    expect(html).toContain('aria-label="Automatic use of Full reset on a•••e@e•••.com"');
    expect(html).toContain('work-claude');
    expect(html).toContain('Last grant read failed: HTTP 429');
    expect(html).toContain('Not sent');
    // A server blocker shows even when Anthropic says the grant is usable now.
    expect(html).toContain('The daily cap for default choices is used up.');
    expect(html).toContain(
      'Hold: Taproot spends it only if the expiry backstop would otherwise let it expire.'
    );
    expect(html).not.toMatch(/<p[^>]*aria-label/);
    usePrivacyStore.setState({ showEmails: true });
    const shown = render();
    expect(shown).toContain('alice@example.com');
    expect(shown).toContain('aria-label="Automatic use of Full reset on alice@example.com"');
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
