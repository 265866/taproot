/**
 * Drives the Dashboard in a DOM (happy-dom): its failure rows, the fixes in Needs you, and the
 * heights its rail keeps for the next load.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { leaveDom } from './helpers/leaveDom';

GlobalRegistrator.register({ url: 'http://localhost/' });

const { act, createElement, useEffect } = await import('react');
const { createRoot } = await import('react-dom/client');
const { clearToasts } = await import('pergola');
const { default: i18n } = await import('@/i18n');
const {
  normalizeAttention,
  normalizeClientRequests,
  normalizePools,
  normalizeRequestSummary,
  normalizeStatus,
} = await import('@/services/api/taprootStatus');
const { taprootApi } = await import('@/services/api/taproot');
const { windowRange } = await import('@/features/dashboard/model/window');
const { RecentFailures } = await import('@/features/dashboard/components/Lists');
const { NeedsYou } = await import('@/features/dashboard/components/NeedsYou');
const { NeedsYouRunsContext, useFixRuns } = await import('@/features/dashboard/hooks/needsYouRuns');
const { useAttentionFeedStore } = await import('@/stores/useAttentionFeed');
const { useAuthStore, usePrivacyStore } = await import('@/stores');
const { reloadAfterFix, useDashboardData } =
  await import('@/features/dashboard/hooks/useDashboardData');
const { DashboardView } = await import('@/features/dashboard/DashboardPage');
const { AppNotices } = await import('@/components/layout/AppNotices');
const { railLayout, reservedHeight, storeReservedHeight } =
  await import('@/features/dashboard/hooks/useReservedHeight');
const { withApp } = await import('./helpers/withApp');

const actGlobal = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
const realCreateBackup = taprootApi.createBackup;
beforeAll(() => {
  actGlobal.IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  taprootApi.createBackup = realCreateBackup;
  act(() => clearToasts());
});
afterAll(leaveDom);

const mount = () => {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  return {
    container,
    render: (element: ReturnType<typeof createElement>) => act(() => root.render(withApp(element))),
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
};
const click = (element: Element) => act(async () => (element as HTMLElement).click());

const NOW = Date.parse('2026-11-10T12:34:56Z');
const MIN = 60_000;

describe('the failure rows', () => {
  const summary = {
    data: {
      range: windowRange('24h', NOW),
      summary: normalizeRequestSummary({ totals: { requests: 10, failed: 1 }, buckets: [] }),
    },
    error: null,
  };
  const view = (...rows: Record<string, unknown>[]) =>
    createElement(RecentFailures, {
      failures: {
        data: normalizeClientRequests({
          requests: rows.map((over) => ({
            ts: new Date(NOW - 5 * MIN).toISOString(),
            deviceName: 'laptop',
            model: 'claude-opus-5-5',
            status: 529,
            failed: true,
            errorMessage: 'alice@example.com is overloaded',
            attempts: 2,
            ...over,
          })),
        }),
        error: null,
      },
      summary,
      timeWindow: '24h',
      nowMs: NOW,
      onRetry: () => {},
    });
  const rowsOf = (container: Element) => [...container.querySelectorAll('tbody tr')];

  test('one with a log is one link to it, and one without is none', () => {
    const page = mount();
    page.render(view({ requestId: 'req-1' }, { ts: new Date(NOW - 9 * MIN).toISOString() }));
    const [logged, unlogged] = rowsOf(page.container);
    const links = [...logged.querySelectorAll('a')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/request-logs?requestId=req-1']);
    expect(links[0].textContent).toMatch(/^Open the .* request in Request Logs/);
    expect(unlogged.querySelector('a')).toBeNull();
    expect(unlogged.querySelector('[title]')!.getAttribute('title')).toBe(
      'No request log is stored for this request'
    );
    page.unmount();
  });

  test('show the device, the model, the status, the masked error, and the attempts', () => {
    const page = mount();
    page.render(view({}));
    const text = rowsOf(page.container)[0].textContent!;
    for (const part of ['laptop', 'claude-opus-5-5', '529', 'is overloaded', '2']) {
      expect(text).toContain(part);
    }
    expect(text).not.toContain('alice@example.com');
    page.unmount();
  });

  test('a poll that brings a new one keeps the others, and equal ones are told apart', () => {
    const page = mount();
    const older = { ts: new Date(NOW - 9 * MIN).toISOString() };
    page.render(view(older, older));
    const before = rowsOf(page.container);
    expect(before).toHaveLength(2);
    page.render(view({ requestId: 'req-new' }, older, older));
    const after = rowsOf(page.container);
    expect(after).toHaveLength(3);
    expect(after.slice(1)).toEqual(before);
    page.unmount();
  });
});

describe('a fix in Needs you', () => {
  const backup = {
    id: 'backup',
    kind: 'backup_overdue',
    severity: 'overdue',
    title: 'The last backup of alice@example.com failed',
    detail: 'No space left on device.',
    since: '2026-11-10T12:00:00Z',
    subject: { type: 'backups' },
    action: { type: 'backup_now' },
  };
  let changed = 0;
  /** The shell, with or without the Dashboard in it. */
  function Shell({ page }: { page: boolean }) {
    const runs = useFixRuns();
    const attention = useAttentionFeedStore();
    return createElement(
      NeedsYouRunsContext,
      { value: runs },
      createElement(AppNotices),
      page
        ? createElement(NeedsYou, {
            attention,
            firstRun: false,
            loggingToFile: true,
            onRetry: () => {},
            onChanged: () => void changed++,
          })
        : null
    );
  }
  const AT = new Date(NOW).toISOString();
  /** The feed answers with `items`, and the shell shows the Dashboard or another page. */
  const shell = (page: boolean, items: unknown[] = [backup]) => {
    act(() =>
      useAttentionFeedStore.setState({ data: normalizeAttention({ items, at: AT }), error: null })
    );
    return createElement(Shell, { page });
  };
  afterEach(() => {
    act(() => {
      useAttentionFeedStore.setState({ data: null, error: null });
      usePrivacyStore.setState({ showEmails: false });
    });
  });
  const button = (container: Element) =>
    [...container.querySelectorAll('button')].find((el) =>
      /^Back up now/.test(el.getAttribute('aria-label') ?? '')
    )!;
  const toasts = () => [...document.querySelectorAll('.pg-toast')].map((el) => el.textContent);
  /** A server that answers when it is told to. */
  const held = () => {
    const calls: { answer: (value: unknown) => void; fail: (error: Error) => void }[] = [];
    taprootApi.createBackup = () =>
      new Promise((resolve, reject) =>
        calls.push({
          answer: resolve as never,
          // A refusal has a status; a request that got no answer has none.
          fail: (error) => reject(Object.assign(error, { status: 500 })),
        })
      );
    return calls;
  };

  test('is sent once, shows its result, and the result outlives its item', async () => {
    changed = 0;
    const calls = held();
    const page = mount();
    page.render(shell(true));
    expect(button(page.container).getAttribute('aria-label')).not.toContain('alice@example.com');
    await click(button(page.container));
    await click(button(page.container));
    expect(calls).toHaveLength(1);
    expect(button(page.container).getAttribute('aria-busy')).toBe('true');
    await act(async () => calls[0].answer({ id: 'b1', bytes: 2_400_000 }));
    expect(page.container.textContent).toContain('Backed up (2.29 MB).');
    expect(changed).toBe(1);
    page.render(shell(true, []));
    expect(button(page.container)).toBeUndefined();
    expect(page.container.textContent).toContain('Backed up (2.29 MB).');
    expect(toasts()).toEqual([]);
    page.unmount();
  });

  test('says why it failed, or that nobody knows, and can be tried again', async () => {
    changed = 0;
    const calls = held();
    const page = mount();
    page.render(shell(true));
    await click(button(page.container));
    await act(async () => calls[0].fail(new Error('disk of alice@example.com is full')));
    expect(page.container.textContent).toContain('is full');
    expect(page.container.textContent).not.toContain('alice@example.com');
    expect(changed).toBe(0);
    await click(button(page.container));
    await act(async () => calls[1].answer({}));
    expect(page.container.textContent).toContain(i18n.t('dashboard.needs.unclear'));
    expect(page.container.textContent).not.toContain('Backed up');
    // It may have worked, so the list reads again.
    expect(changed).toBe(1);
    page.unmount();
  });

  test('masks what it says, and announces nothing old in other words', async () => {
    const calls = held();
    const page = mount();
    const show = () => act(() => usePrivacyStore.getState().toggleShowEmails());
    show();
    page.render(shell(true));
    await click(button(page.container));
    await act(async () => calls[0].fail(new Error('disk of alice@example.com is full')));
    const said = () => page.container.querySelector('[role="status"].pg-sr-only')!.textContent;
    expect(said()).toContain('alice@example.com');
    show();
    expect(page.container.innerHTML).not.toContain('alice@example.com');
    expect(page.container.textContent).toContain('is full');
    expect(said()).toBe('');
    show();
    expect(page.container.textContent).toContain('disk of alice@example.com is full');
    page.unmount();
  });

  test('goes on while the user is on another page, and a toast says how it ended', async () => {
    const calls = held();
    const page = mount();
    page.render(shell(true));
    await click(button(page.container));
    page.render(shell(false));
    page.render(shell(true));
    expect(button(page.container).getAttribute('aria-busy')).toBe('true');
    await click(button(page.container));
    expect(calls).toHaveLength(1);
    page.render(shell(false));
    await act(async () => calls[0].fail(new Error('disk full')));
    expect(toasts()).toHaveLength(1);
    expect(toasts()[0]).toContain('disk full');
    page.unmount();
  });
  test('that fails after its alert was withdrawn leaves the message, and no button', async () => {
    const calls = held();
    const page = mount();
    page.render(shell(true));
    await click(button(page.container));
    page.render(shell(true, []));
    await act(async () => calls[0].fail(new Error('disk of alice@example.com is full')));
    expect(page.container.textContent).toContain('is full');
    expect(page.container.textContent).not.toContain('alice@example.com');
    expect(button(page.container)).toBeUndefined();
    // Nothing is counted as waiting, as the sidebar says too.
    expect(page.container.querySelector('.pg-needs-count')).toBeNull();
    expect(calls).toHaveLength(1);
    page.unmount();
  });

  test('says nothing under a later alert with the same id, and runs once for both', async () => {
    const calls = held();
    const page = mount();
    page.render(shell(true));
    await click(button(page.container));
    page.render(shell(false));
    const later = { ...backup, title: 'The backup failed again', since: '2026-11-10T12:30:00Z' };
    page.render(shell(true, [later]));
    const row = () =>
      [...page.container.querySelectorAll('li')].find((li) =>
        li.textContent!.includes('The backup failed again')
      )!;
    // The first one is still writing, so the later one waits for it.
    expect(button(row()).getAttribute('aria-busy')).toBe('true');
    await click(button(row()));
    expect(calls).toHaveLength(1);
    page.render(shell(false, [later]));
    await act(async () => calls[0].answer({ id: 'b1', bytes: 128 }));
    page.render(shell(true, [later]));
    expect(row().textContent).not.toContain('Backed up');
    // What came of the first is said once, in a row of its own.
    const list = page.container.querySelector('.pg-needs-items')!;
    expect(list.textContent!.split('Backed up (128 B).')).toHaveLength(2);
    await click(button(row()));
    expect(calls).toHaveLength(2);
    page.unmount();
  });

  test('that failed loses its button when the alert is withdrawn later', async () => {
    const calls = held();
    const page = mount();
    page.render(shell(true));
    await click(button(page.container));
    await act(async () => calls[0].fail(new Error('disk full')));
    expect(button(page.container)).toBeDefined();
    page.render(shell(true, []));
    expect(button(page.container)).toBeUndefined();
    expect(page.container.textContent).toContain('disk full');
    page.unmount();
  });
});

test('Retry works in each section whose first read failed by itself', async () => {
  const empty = { data: null, error: null };
  const pool = {
    data: normalizePools({ pools: [{ provider: 'claude', totalAccounts: 1 }] }),
    error: null,
  };
  let retries = 0;
  const view = (failed: Record<string, unknown>) =>
    createElement(DashboardView, {
      timeWindow: '24h',
      setWindow: () => {},
      reads: {
        status: empty,
        pools: pool,
        summary: empty,
        failures: empty,
        anyRequest: { data: true, error: null },
        access: empty,
        updatedAt: null,
        checkedAt: NOW,
        ...failed,
      } as never,
      attention: empty,
      loggingToFile: true,
      railBeside: true,
      baseUrl: 'http://server',
      hint: null,
      onRetry: () => void retries++,
      onChanged: () => {},
    });
  for (const [read, sections] of [
    ['pools', 1],
    ['failures', 1],
    ['summary', 3],
  ] as const) {
    const page = mount();
    page.render(view({ [read]: { data: null, error: 'database is locked' } }));
    const buttons = [...page.container.querySelectorAll('button')].filter(
      (el) => el.textContent === i18n.t('console.retry')
    );
    expect(buttons).toHaveLength(sections);
    retries = 0;
    for (const retry of buttons) {
      expect(retry.getAttribute('aria-busy')).toBeNull();
      await click(retry);
    }
    expect(retries).toBe(sections);
    page.unmount();
  }
});

describe("the rail's reserved heights", () => {
  const KEY = 'taproot.dashboard.rail-heights';
  const loadingReads = {
    status: { data: null, error: null },
    pools: { data: null, error: null },
    summary: { data: null, error: null },
    failures: { data: null, error: null },
    anyRequest: { data: null, error: null },
    access: { data: null, error: null },
    updatedAt: null,
    checkedAt: null,
  };
  const railView = (reads: typeof loadingReads, attention: unknown) =>
    createElement(DashboardView, {
      timeWindow: '24h',
      setWindow: () => {},
      reads: reads as never,
      attention: attention as never,
      loggingToFile: true,
      railBeside: false,
      baseUrl: 'http://server:8317',
      hint: null,
      onRetry: () => {},
      onChanged: () => {},
    });
  /** The box around a section, which keeps its height. */
  const section = (container: Element, title: string) =>
    [...container.querySelectorAll('section')].find(
      (element) => element.querySelector('h2')?.textContent === title
    )!.parentElement!;

  test('each layout keeps its own heights, and unreadable storage reserves nothing', () => {
    expect(railLayout((query) => query === '(min-width: 1192px)')).toBe('beside');
    expect(railLayout((query) => query === '(max-width: 767.98px)')).toBe('phone');
    expect(railLayout(() => false)).toBe('inline');
    localStorage.removeItem(KEY);
    expect(reservedHeight(localStorage, 'inline', 'needs')).toBeNull();
    storeReservedHeight(localStorage, 'inline', 'needs', 490);
    storeReservedHeight(localStorage, 'phone', 'needs', 656);
    expect(reservedHeight(localStorage, 'inline', 'needs')).toBe(490);
    expect(reservedHeight(localStorage, 'phone', 'needs')).toBe(656);
    expect(reservedHeight(localStorage, 'inline', 'pools')).toBeNull();
    localStorage.setItem(KEY, '{not json');
    expect(reservedHeight(localStorage, 'inline', 'needs')).toBeNull();
    localStorage.setItem(KEY, JSON.stringify({ 'inline.needs': 'tall' }));
    expect(reservedHeight(localStorage, 'inline', 'needs')).toBeNull();
    localStorage.removeItem(KEY);
  });

  test('a loading section holds the height it last showed data at, and records the new one', () => {
    localStorage.setItem(KEY, JSON.stringify({ 'inline.needs': 490, 'inline.pools': 492 }));
    const page = mount();
    page.render(railView(loadingReads, { data: null, error: null }));
    expect(section(page.container, 'Needs you').style.minHeight).toBe('490px');
    expect(section(page.container, 'Pools').style.minHeight).toBe('492px');

    const realRect = window.Element.prototype.getBoundingClientRect;
    window.Element.prototype.getBoundingClientRect = function (this: Element) {
      const rect = realRect.call(this);
      return this.firstElementChild?.tagName === 'SECTION'
        ? { ...rect.toJSON(), height: 300 }
        : rect;
    } as typeof realRect;
    try {
      page.render(
        railView(
          {
            ...loadingReads,
            pools: {
              data: normalizePools({ pools: [{ provider: 'claude', totalAccounts: 2 }] }),
              error: null,
            },
          } as never,
          { data: normalizeAttention({ items: [] }), error: null }
        )
      );
    } finally {
      window.Element.prototype.getBoundingClientRect = realRect;
    }
    expect(section(page.container, 'Needs you').style.minHeight).toBe('');
    expect(section(page.container, 'Pools').style.minHeight).toBe('');
    expect(JSON.parse(localStorage.getItem(KEY) ?? '{}')).toEqual({
      'inline.needs': 300,
      'inline.pools': 300,
    });
    localStorage.removeItem(KEY);
    page.unmount();
  });

  test('a section that failed to load reserves nothing', () => {
    localStorage.setItem(KEY, JSON.stringify({ 'inline.needs': 490 }));
    const page = mount();
    page.render(railView(loadingReads, { data: null, error: 'pools down' }));
    expect(section(page.container, 'Needs you').style.minHeight).toBe('');
    localStorage.removeItem(KEY);
    page.unmount();
  });
});

test('an attention answer without its time keeps the last list, and counts as failed', async () => {
  const alert = { id: 'backup', title: 'Backup overdue', since: '2026-11-10T12:00:00Z' };
  const feed = (raw: unknown) =>
    act(() => useAttentionFeedStore.setState({ data: normalizeAttention(raw), error: null }));
  let read: { data: { items: unknown[] } | null; error: string | null };
  function Reader() {
    const { attention } = useDashboardData();
    useEffect(() => {
      read = attention;
    });
    return null;
  }
  const page = mount();
  feed({ items: [alert], at: new Date(NOW).toISOString() });
  page.render(createElement(Reader));
  expect(read!.data!.items).toHaveLength(1);
  feed({});
  expect(read!.data!.items).toHaveLength(1);
  expect(read!.error).toBe('The server sent an incomplete answer.');
  feed({ items: [], at: new Date(NOW).toISOString() });
  expect(read!.data!.items).toHaveLength(0);
  expect(read!.error).toBeNull();
  act(() => useAttentionFeedStore.setState({ data: null, error: null }));
  expect(read!.data).toBeNull();
  page.unmount();
});

test('after a fix, only a Dashboard that is on screen reads its data again', async () => {
  const realAttention = taprootApi.attention;
  let alerts = 0;
  taprootApi.attention = async () => {
    alerts += 1;
    return normalizeAttention({ items: [], at: new Date(NOW).toISOString() });
  };
  let reads = 0;
  const failing = async () => {
    reads += 1;
    throw new Error('not needed');
  };
  const api = Object.fromEntries(
    ['status', 'pools', 'requestsSummary', 'requestsRecent', 'usageEvents', 'accessDevices'].map(
      (name) => [name, failing]
    )
  ) as never;
  useAuthStore.setState({ connectionStatus: 'connected' });
  function Reader() {
    useDashboardData(api);
    return null;
  }
  try {
    const page = mount();
    page.render(createElement(Reader));
    await act(async () => {});
    const perLoad = reads;
    expect(perLoad).toBeGreaterThan(3);
    await act(async () => reloadAfterFix());
    expect([reads, alerts]).toEqual([perLoad * 2, 1]);
    page.unmount();
    await act(async () => reloadAfterFix());
    expect([reads, alerts]).toEqual([perLoad * 2, 2]);
  } finally {
    taprootApi.attention = realAttention;
    useAuthStore.setState({ connectionStatus: 'disconnected' });
    act(() => useAttentionFeedStore.setState({ data: null, error: null }));
  }
});

test('an answer that arrives after a newer one changes nothing, whether it is good or an error', async () => {
  /** Each load waits until it is told what the server says. */
  const loads: { answer: (headline: string) => void; fail: () => void }[] = [];
  let current: Promise<string>;
  const at = new Date(NOW).toISOString();
  const api = {
    // The first read of a load, which the others wait with.
    status: async () => {
      current = new Promise((answer, reject) =>
        loads.push({ answer, fail: () => reject(new Error('database is locked')) })
      );
      return normalizeStatus({ state: 'normal', headline: await current, at });
    },
    pools: async () => {
      await current;
      return normalizePools({ pools: [{ provider: 'claude', totalAccounts: 1 }], at });
    },
    requestsSummary: async () => {
      await current;
      return normalizeRequestSummary({ totals: { requests: 1 }, buckets: [{ t: at }] });
    },
    requestsRecent: async () => {
      await current;
      return normalizeClientRequests({ requests: [{ ts: at }] });
    },
    usageEvents: async () => ({ events: [], nextCursor: null }),
    accessDevices: async () => ({ devices: [] }),
  } as never;
  function Page() {
    const { reads, attention, timeWindow, setWindow, load } = useDashboardData(api);
    return createElement(DashboardView, {
      timeWindow,
      setWindow,
      reads,
      attention,
      loggingToFile: true,
      railBeside: true,
      baseUrl: 'http://server',
      hint: null,
      onRetry: () => void load(),
      onChanged: () => {},
    });
  }
  useAuthStore.setState({ connectionStatus: 'connected' });
  const page = mount();
  const choose = (timeWindow: string) =>
    click(
      [...page.container.querySelectorAll('[role="radio"]')].find((el) =>
        el.textContent!.startsWith(timeWindow)
      )!
    );
  try {
    page.render(createElement(Page));
    for (const late of ['answer', 'fail'] as const) {
      if (late === 'fail') await choose('24h');
      const older = loads.at(-1)!;
      await choose('7d');
      const newer = loads.at(-1)!;
      expect(newer).not.toBe(older);
      await act(async () => newer.answer(`Newer than the ${late}`));
      expect(page.container.textContent).toContain(`Newer than the ${late}`);
      const before = page.container.innerHTML;
      await act(async () => (late === 'answer' ? older.answer('Long ago') : older.fail()));
      expect(page.container.innerHTML === before).toBe(true);
    }
  } finally {
    page.unmount();
    useAuthStore.setState({ connectionStatus: 'disconnected' });
    localStorage.clear();
    act(() => useAttentionFeedStore.setState({ data: null, error: null }));
  }
});
