/** A reset goes only to the account that the question or the card named. */
import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import * as page from './helpers/accountsDom';
import type { AuthFileItem } from '@/types';

const { act, server, toasts, top } = page;
const { createElement } = await import('react');
const { createRoot } = await import('react-dom/client');
const { AppNotices } = await import('@/components/layout/AppNotices');
const { useClaudeResetGrants } =
  await import('@/features/taproot-quota/live/providers/claude/ClaudeResetGrants');
const { resetGrantOperations } =
  await import('@/features/taproot-quota/live/providers/claude/resetGrantOperations');
const { useQuotaActions } = await import('@/features/taproot-quota/live/hooks/useQuotaActions');
const { QUOTA_ADAPTERS } = await import('@/features/taproot-quota/live/providers');
const { useResetsData } = await import('@/features/resets/useResetsData');
const { normalizeResetsOverview } = await import('@/services/api/resets');
const { useAuthStore } = await import('@/stores');

type Grants = ReturnType<typeof useClaudeResetGrants>;
type ResetsApi = NonNullable<Parameters<typeof useResetsData>[0]>;

beforeAll(page.setup);
afterEach(async () => {
  await act(async () => unmount());
  await page.close();
});
afterAll(page.dispose);
let unmount = () => {};

const FILE = { name: 'one.json', type: 'claude', auth_index: 'a1', email: 'one@example.com' };
const asked: AuthFileItem = { ...FILE, authIndex: 'a1' };

/** Runs a hook in a component beside the app's questions and toasts. */
async function run<T>(useIt: () => T): Promise<{ readonly now: T }> {
  Object.assign(server, { files: [FILE], sent: [], on: null });
  useAuthStore.setState({ connectionStatus: 'connected' });
  const result = {} as { now: T };
  const Probe = () => {
    result.now = useIt();
    return createElement(AppNotices);
  };
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  unmount = () => {
    root.unmount();
    host.remove();
  };
  await act(async () => root.render(createElement(Probe)));
  await page.settle();
  return result;
}
const confirm = () =>
  page.press(
    [...top().querySelectorAll<HTMLElement>('button')].find((b) =>
      /Use|Reset/.test(b.textContent!)
    )!
  );

describe('a Claude reset', () => {
  const grant = {
    id: 'g1',
    label: 'Full',
    clears: ['five_hour'],
    rawClears: ['five_hour'],
    endsAt: null,
  };
  const group = {
    key: 'full',
    kind: 'full',
    grants: [grant],
    left: 1,
    target: grant,
    reason: null,
    primary: true,
    keepForWeekly: false,
  } as unknown as Parameters<Grants['confirm']>[0];
  const source = { read: async () => ({ grants: [grant], weeklyResetsAt: null }) as never };

  for (const [what, extra, claims] of [
    ['the same account', {}, 1],
    ['another account under the same index', { email: 'two@example.com' }, 0],
    ['nothing under its name', { name: 'moved.json' }, 0],
  ] as const) {
    test(`with ${what}, sends ${claims}`, async () => {
      const claim = spyOn(resetGrantOperations, 'run').mockResolvedValue({
        code: 'reset',
        reason: null,
        unresolved: false,
      });
      try {
        let refreshed = 0;
        const grants = await run(() =>
          useClaudeResetGrants(asked, true, false, 0, () => (refreshed += 1), source)
        );
        await act(async () => grants.now.confirm(group, 'one', null, null));
        server.files = [{ ...FILE, ...extra }];
        await confirm();
        expect(claim).toHaveBeenCalledTimes(claims);
        expect(refreshed).toBe(claims);
        if (!claims) expect(toasts()).toContain('nothing was sent');
      } finally {
        claim.mockRestore();
      }
    });
  }

  test('its question closes when the account is no longer shown', async () => {
    const grants = await run(() => useClaudeResetGrants(asked, true, false, 0, () => {}, source));
    await act(async () => grants.now.confirm(group, 'one', null, null));
    expect(document.querySelector('[role="alertdialog"]')).not.toBeNull();
    await act(async () => unmount());
    unmount = () => {};
    const { useNotificationStore } = await import('@/stores');
    expect(useNotificationStore.getState().confirmation.isOpen).toBe(false);
  });
});

describe('a Codex reset credit', () => {
  test('is not spent on another account', async () => {
    let spent = 0;
    const adapter = {
      ...QUOTA_ADAPTERS.codex,
      resetQuota: async () => {
        spent += 1;
        throw new Error('no credit');
      },
      fetchQuota: async () => ({}) as never,
    } as unknown as Parameters<ReturnType<typeof useQuotaActions>['resetQuota']>[1];
    const actions = await run(() => useQuotaActions(false));
    await act(async () => actions.now.resetQuota(asked, adapter));
    server.files = [{ ...FILE, email: 'two@example.com' }];
    await confirm();
    expect(spent).toBe(0);
    expect(toasts()).toContain('nothing was sent');
    server.files = [FILE];
    await act(async () => actions.now.resetQuota(asked, adapter));
    await confirm();
    expect(spent).toBe(1);
  });
});

describe("a reset's choice", () => {
  const overview = (email: string, kind = 'weekly') =>
    normalizeResetsOverview({
      settings: { mode: 'off' },
      providers: [
        {
          provider: 'claude',
          accounts: [{ authIndex: 'a1', label: email, email, grants: [{ id: 'g1', kind }] }],
        },
      ],
    });
  const update = { authIndex: 'a1', grantId: 'g1', mode: 'hold', until: null } as const;

  for (const [what, now, sent] of [
    ['the same account and reset', overview('one@example.com'), 1],
    ['another account', overview('two@example.com'), 0],
    ['another kind of reset', overview('one@example.com', 'full'), 0],
  ] as const) {
    test(`with ${what}, sends ${sent}`, async () => {
      let answer = overview('one@example.com');
      let choices = 0;
      const api = {
        resets: async () => answer,
        putResetChoice: async () => {
          choices += 1;
          return { mode: 'hold', until: null, default: false };
        },
      } as unknown as ResetsApi;
      const data = await run(() => useResetsData(api));
      answer = now;
      let failure = '';
      await act(async () => {
        await data.now.saveChoice(update).catch((error: Error) => (failure = error.message));
      });
      expect(choices).toBe(sent);
      expect(failure.includes('changed in the meantime')).toBe(!sent);
      // The page then shows the account that is there.
      expect(data.now.data?.providers[0].accounts[0].email).toBe(
        now.providers[0].accounts[0].email
      );
    });
  }
});
