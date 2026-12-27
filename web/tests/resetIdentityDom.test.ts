/** A reset goes only to the account that the question or the card named. */
import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import * as page from './helpers/accountsDom';
import type { AuthFileItem } from '@/types';

const { act, server, toasts, top } = page;
const { createElement, Fragment } = await import('react');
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
const { UnclearAnswer } = await import('@/features/authFiles/answers');
const { default: i18n } = await import('@/i18n');
const { useAuthStore } = await import('@/stores');
const { PAGE_TRANSITION_LAYER_CONTEXT_VALUES, PageTransitionLayerContext } =
  await import('@/components/common/PageTransitionLayer');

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

/** Runs a hook in a page beside the app's questions and toasts. `leave` lets the page slide out. */
async function run<T>(useIt: () => T): Promise<{ readonly now: T; leave: () => Promise<void> }> {
  Object.assign(server, { files: [FILE], sent: [], on: null });
  useAuthStore.setState({ connectionStatus: 'connected' });
  const result = {} as { now: T; leave: () => Promise<void> };
  const Probe = () => {
    result.now = useIt();
    return null;
  };
  const draw = (status: 'current' | 'exiting') =>
    root.render(
      createElement(
        Fragment,
        null,
        createElement(
          PageTransitionLayerContext.Provider,
          { value: PAGE_TRANSITION_LAYER_CONTEXT_VALUES[status] },
          createElement(Probe)
        ),
        createElement(AppNotices)
      )
    );
  result.leave = () => act(async () => draw('exiting'));
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  unmount = () => {
    root.unmount();
    host.remove();
  };
  await act(async () => draw('current'));
  await page.settle();
  return result;
}
const confirm = () =>
  page.press(
    [...top().querySelectorAll<HTMLElement>('button')].find((b) =>
      /Use|Reset/.test(b.textContent!)
    )!
  );

/** Holds the reads of the credentials. */
const holdReads = () => {
  let answer = () => {};
  server.on = ({ path }) =>
    path === '/credentials'
      ? new Promise((resolve) => {
          answer = () => resolve({ observed_at: '2026-11-10T12:00:00Z', files: server.files });
        })
      : undefined;
  return () => act(async () => answer());
};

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

  test('is not spent once the page is left, or without a list to check against', async () => {
    const claim = spyOn(resetGrantOperations, 'run').mockResolvedValue({} as never);
    try {
      const grants = await run(() => useClaudeResetGrants(asked, true, false, 0, () => {}, source));
      await act(async () => grants.now.confirm(group, 'one', null, null));
      server.on = ({ path }) => (path === '/credentials' ? {} : undefined);
      await confirm();
      await page.settle();
      await act(async () => grants.now.confirm(group, 'one', null, null));
      const answer = holdReads();
      await confirm();
      await grants.leave();
      await answer();
      await page.settle();
      expect(claim).toHaveBeenCalledTimes(0);
      expect(toasts()).toContain('You left the page');
    } finally {
      claim.mockRestore();
    }
  });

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
    let failure = new Error('no credit');
    const adapter = {
      ...QUOTA_ADAPTERS.codex,
      resetQuota: async () => {
        spent += 1;
        throw failure;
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
    expect(toasts()).toContain('no credit');
    page.clear();
    failure = new UnclearAnswer(i18n.t, 'codex_quota.reset_not_confirmed');
    await act(async () => actions.now.resetQuota(asked, adapter));
    await confirm();
    expect(toasts()).toContain('did not confirm the reset');
    expect(toasts()).not.toMatch(/failed/i);
    await act(async () => actions.now.resetQuota(asked, adapter));
    const answer = holdReads();
    await confirm();
    await actions.leave();
    await answer();
    await page.settle();
    expect(spent).toBe(2);
    expect(toasts()).toContain('You left the page');
  });
});

describe("a reset's choice", () => {
  const overview = (email: string, kind = 'weekly', ids = ['g1']) =>
    normalizeResetsOverview({
      at: '2026-11-10T12:00:00Z',
      settings: { mode: 'off' },
      providers: [
        {
          provider: 'claude',
          accounts: [
            { authIndex: 'a1', label: email, email, grants: ids.map((id) => ({ id, kind })) },
          ],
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
        await data.now.saveChoices([update]).catch((error: Error) => (failure = error.message));
      });
      expect(choices).toBe(sent);
      expect(failure.includes('changed in the meantime')).toBe(!sent);
      // The page then shows the account that is there.
      expect(data.now.data?.providers[0].accounts[0].email).toBe(
        now.providers[0].accounts[0].email
      );
    });
  }

  /** The page's API, which writes down what it was asked. */
  const open = async (first: ReturnType<typeof overview>) => {
    const asks: string[] = [];
    const state = { answer: first, hold: null as Promise<void> | null };
    const api = {
      resets: async () => {
        asks.push('GET');
        await state.hold;
        return state.answer;
      },
      putResetChoice: async () => {
        asks.push('PUT');
        return { mode: 'hold', until: null, default: false };
      },
    } as unknown as ResetsApi;
    const data = await run(() => useResetsData(api));
    asks.length = 0;
    const save = (...ids: string[]) =>
      data.now.saveChoices(ids.map((grantId) => ({ ...update, grantId }))).then(
        () => 'saved',
        (error: Error) => error.message
      );
    return { asks, state, data, save };
  };

  test('on two resets of one card reads before each, and once at the end', async () => {
    const { asks, save } = await open(overview('one@example.com', 'weekly', ['g1', 'g2']));
    await act(async () => void (await save('g1', 'g2')));
    expect(asks).toEqual(['GET', 'PUT', 'GET', 'PUT', 'GET']);
  });

  test('pressed twice, does not reach the account that has just appeared', async () => {
    const { asks, state, save } = await open(overview('one@example.com'));
    state.answer = overview('two@example.com');
    const said = await act(async () => Promise.all([save('g1'), save('g1')]));
    expect(asks).not.toContain('PUT');
    expect(said.every((text) => text.includes('changed in the meantime'))).toBe(true);
  });

  test('with an answer that lacks the accounts, sends nothing and keeps the page', async () => {
    const { asks, state, data, save } = await open(overview('one@example.com'));
    for (const raw of [{}, { at: '2026-11-10T12:00:00Z' }]) {
      state.answer = normalizeResetsOverview(raw);
      expect(await act(async () => save('g1'))).toContain('incomplete');
      await act(async () => void (await data.now.load()));
      expect(data.now.error).toContain('incomplete');
      expect(data.now.data?.providers[0].accounts[0].email).toBe('one@example.com');
    }
    expect(asks).not.toContain('PUT');
  });

  test('sends nothing once the page is left', async () => {
    const { asks, state, data, save } = await open(overview('one@example.com'));
    let answer = () => {};
    state.hold = new Promise((resolve) => (answer = resolve));
    const said = save('g1');
    await data.leave();
    await act(async () => answer());
    expect(await said).toContain('You left the page');
    expect(asks).toEqual(['GET']);
  });
});
