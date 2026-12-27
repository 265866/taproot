/** Drives Request Logs in a DOM (happy-dom): its tabs by keyboard, and rows under another filter. */
import { afterAll, afterEach, beforeAll, expect, spyOn, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register({ url: 'http://localhost/' });

const { act, createElement } = await import('react');
const { createRoot } = await import('react-dom/client');
await import('@/i18n');
const { taprootApi } = await import('@/services/api/taproot');
const { TaprootLogsPage } = await import('@/features/taproot-logs/TaprootLogsPage');
const { triggerHeaderRefresh } = await import('@/hooks/useHeaderRefresh');
const { withApp } = await import('./helpers/withApp');

const actGlobal = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
const cleanups: Array<() => void> = [];
beforeAll(() => {
  actGlobal.IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()));
afterAll(() => {
  delete actGlobal.IS_REACT_ACT_ENVIRONMENT;
  GlobalRegistrator.unregister();
});

const row = (id: string, status: number) => ({
  requestId: id,
  timestamp: '2026-01-15T10:00:00Z',
  durationMs: 12,
  method: 'POST',
  url: `/v1/${id}`,
  path: `/v1/${id}`,
  status,
  streaming: false,
  errorOnly: false,
  requestBytes: 10,
  responseBytes: 20,
  recordBytes: 40,
});

async function mount(path: string) {
  const waiting: Array<{
    status?: string;
    cursor?: string;
    answer: (logs: unknown[], nextCursor?: string) => void;
    fail: () => void;
  }> = [];
  const spies = [
    spyOn(taprootApi, 'accounts').mockResolvedValue({ accounts: [] }),
    spyOn(taprootApi, 'requestLogStats').mockRejectedValue(new Error('not read')),
    spyOn(taprootApi, 'requestLogs').mockImplementation(
      (filter) =>
        new Promise((resolve, reject) =>
          waiting.push({
            status: filter.status,
            cursor: filter.cursor,
            answer: (logs, nextCursor) =>
              resolve({ logs, nextCursor: nextCursor ?? null } as never),
            fail: () => reject(new Error('database is locked')),
          })
        )
    ),
  ];
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(withApp(createElement(TaprootLogsPage), path)));
  cleanups.push(() => {
    act(() => root.unmount());
    container.remove();
    spies.forEach((spy) => spy.mockRestore());
  });
  return { container, waiting };
}

const tabs = () => [...document.querySelectorAll<HTMLElement>('[role="tab"]')];
const chosen = () =>
  tabs().find((tab) => tab.getAttribute('aria-selected') === 'true')?.textContent;
const key = (name: string) =>
  act(async () => {
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: name, bubbles: true })
    );
  });

test('Home and End move through the tabs', async () => {
  await mount('/request-logs');
  tabs()[0].focus();
  await key('End');
  expect(chosen()).toBe('App logs');
  await key('Home');
  expect(chosen()).toBe('Request logs');
});

test('rows of the last filter are marked until the new ones come, and never mixed with them', async () => {
  const { container, waiting } = await mount('/request-logs?range=1h');
  await act(async () => waiting[0].answer([row('old', 200)]));
  expect(container.querySelector('[data-stale]')).toBeNull();
  const reset = [...container.querySelectorAll('button')].find((b) =>
    b.textContent!.startsWith('Reset')
  )!;
  await act(async () => reset.click());
  expect(waiting).toHaveLength(2);
  expect(container.textContent).toContain('/v1/old');
  expect(container.querySelector('[data-stale]')).not.toBeNull();
  await act(async () => waiting[1].answer([row('new', 200)]));
  expect(container.textContent).toContain('/v1/new');
  expect(container.textContent).not.toContain('/v1/old');
  expect(container.querySelector('[data-stale]')).toBeNull();
});

test('a row opens its detail through one real link that covers it', async () => {
  const { container, waiting } = await mount('/request-logs');
  await act(async () => waiting[0].answer([row('one', 200)]));
  const links = container.querySelectorAll('tbody a');
  expect(links).toHaveLength(1);
  expect(links[0].getAttribute('href')).toBe('/request-logs?requestId=one');
  expect(links[0].className).toContain('pg-cover');
});

test('an email in a request path is masked in the list and in its detail', async () => {
  const path = '/v1/files/dana@example.com';
  const { container, waiting } = await mount('/request-logs');
  await act(async () => waiting[0].answer([{ ...row('mail', 200), path, url: path }]));
  const link = container.querySelector<HTMLAnchorElement>('tbody a')!;
  expect(link.textContent).toContain('/v1/files/');
  expect(container.innerHTML).not.toContain('dana@example.com');
  const detail = spyOn(taprootApi, 'requestLog').mockResolvedValue({
    meta: { ...row('mail', 200), path, url: path },
    request: { method: 'POST', url: path, headers: {}, body: '' },
    response: { status: 200, headers: {}, body: '' },
    upstream: {},
  } as never);
  cleanups.push(() => detail.mockRestore());
  await act(async () => link.click());
  expect(detail).toHaveBeenCalledTimes(1);
  expect(container.textContent).toContain('/v1/files/');
  expect(container.innerHTML).not.toContain('dana@example.com');
});

test('rows of other filters open nothing, and their cursor is never used', async () => {
  const { container, waiting } = await mount('/request-logs?range=1h');
  const button = (name: string) =>
    [...container.querySelectorAll('button')].find((b) => b.textContent!.startsWith(name));
  await act(async () => waiting[0].answer([row('old', 200)], 'old-cursor'));
  expect(button('Load')).toBeDefined();
  await act(async () => button('Reset')!.click());
  // The old rows are there to read, and that is all.
  expect(container.textContent).toContain('/v1/old');
  expect(container.querySelectorAll('tbody a')).toHaveLength(0);
  expect(button('Load')).toBeUndefined();
  // A refresh of the new filters fails before they were ever answered.
  await act(async () => void (await triggerHeaderRefresh()));
  await act(async () => waiting[1].fail());
  await act(async () => waiting[2].fail());
  expect(container.textContent).toContain('database is locked');
  expect(container.textContent).not.toContain('/v1/old');
  await act(async () => button('Retry')!.click());
  await act(async () => waiting[3].answer([row('new', 529)], 'new-cursor'));
  await act(async () => button('Load')!.click());
  expect(waiting.map(({ cursor }) => cursor)).toEqual([
    undefined,
    undefined,
    undefined,
    undefined,
    'new-cursor',
  ]);
  // A failed refresh of the same filters keeps their rows.
  await act(async () => waiting[4].answer([row('more', 529)]));
  await act(async () => void (await triggerHeaderRefresh()));
  await act(async () => waiting[5].fail());
  expect(container.querySelectorAll('tbody a')).toHaveLength(2);
});
