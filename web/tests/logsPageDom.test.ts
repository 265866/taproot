/** Drives Request Logs in a DOM (happy-dom): its tabs by keyboard, and rows under another filter. */
import { afterAll, afterEach, beforeAll, expect, spyOn, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register({ url: 'http://localhost/' });

const { act, createElement } = await import('react');
const { createRoot } = await import('react-dom/client');
await import('@/i18n');
const { taprootApi } = await import('@/services/api/taproot');
const { TaprootLogsPage } = await import('@/features/taproot-logs/TaprootLogsPage');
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
  const waiting: Array<{ status?: string; answer: (logs: unknown[]) => void }> = [];
  const spies = [
    spyOn(taprootApi, 'accounts').mockResolvedValue({ accounts: [] }),
    spyOn(taprootApi, 'requestLogStats').mockRejectedValue(new Error('not read')),
    spyOn(taprootApi, 'requestLogs').mockImplementation(
      (filter) =>
        new Promise((resolve) =>
          waiting.push({
            status: filter.status,
            answer: (logs) => resolve({ logs, nextCursor: null } as never),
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
