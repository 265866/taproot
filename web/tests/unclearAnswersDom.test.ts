/** Clearing the application log and the recording switch on System, with an answer that says nothing or is lost. */
import { afterAll, afterEach, beforeAll, expect, spyOn, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import type { ReactNode } from 'react';
import { leaveDom } from './helpers/leaveDom';

GlobalRegistrator.register({ url: 'http://localhost/' });

const { act, createElement } = await import('react');
const { createRoot } = await import('react-dom/client');
await import('@/i18n');
const { configApi } = await import('@/services/api/config');
const { logsApi } = await import('@/services/api/logs');
const { useAuthStore, useConfigStore, useModelsStore } = await import('@/stores');
const { TaprootLogsPage } = await import('@/features/taproot-logs/TaprootLogsPage');
const { SystemPage } = await import('@/pages/SystemPage');
const { createApp } = await import('./helpers/withAppRouter');

const actGlobal = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
const cleanups: Array<() => void> = [];
const [auth, config] = [useAuthStore.getState(), useConfigStore.getState()];
beforeAll(() => {
  actGlobal.IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
  useAuthStore.setState(auth, true);
  useConfigStore.setState(config, true);
});
afterAll(leaveDom);

async function mount(page: ReactNode, path: string) {
  useAuthStore.setState({ connectionStatus: 'connected', serverVersion: '1.0.0' });
  useConfigStore.setState({ config: { loggingToFile: true, requestLog: true } });
  const read = spyOn(configApi, 'getConfig').mockResolvedValue({
    loggingToFile: true,
    requestLog: true,
  });
  const { element } = createApp({ [path.split('?')[0]]: page }, [path]);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(element));
  cleanups.push(() => {
    act(() => root.unmount());
    container.remove();
    read.mockRestore();
  });
}
const button = (name: RegExp, scope: ParentNode = document) =>
  [...scope.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
    name.test(b.getAttribute('aria-label') ?? b.textContent!)
  )!;
const press = (target: HTMLElement) => act(async () => target.click());
const dialog = () => document.querySelector('[role="dialog"], [role="alertdialog"]')!;
const text = () => document.body.textContent!;
const answers: [string, () => Promise<never>][] = [
  ['an empty answer', () => Promise.resolve({} as never)],
  ['a lost answer', () => Promise.reject(new TypeError('Network Error'))],
];

test.each(answers)('with %s, the application log is not called cleared', async (_, answer) => {
  const spies = [
    spyOn(logsApi, 'fetchLogs').mockResolvedValue({
      lines: ['[2026-01-15 18:10:00] [--------] [info ] [x.go:1] first line'],
      'latest-timestamp': 1,
      'next-cursor': 'c1',
    } as never),
    spyOn(logsApi, 'clearLogs').mockImplementation(answer),
  ];
  cleanups.push(() => spies.forEach((spy) => spy.mockRestore()));
  await mount(createElement(TaprootLogsPage), '/request-logs?tab=app');
  expect(text()).toContain('first line');
  await press(button(/^Clear logs$/i));
  await press(button(/^Confirm$/, dialog()));
  expect(spies[1]).toHaveBeenCalledTimes(1);
  expect(text()).toContain('did not confirm it');
  expect(text()).not.toMatch(/failed/i);
  expect(text()).not.toContain('Network Error');
  expect(text()).toContain('first line');
});

test.each(answers)('with %s, the recording switch on System is not saved', async (_, answer) => {
  const write = spyOn(configApi, 'updateRequestLog').mockImplementation(answer);
  const models = useModelsStore.getState();
  useModelsStore.setState({ fetchModels: async () => [] });
  cleanups.push(() => {
    write.mockRestore();
    useModelsStore.setState(models, true);
  });
  await mount(createElement(SystemPage), '/system');
  // The dashboard's version, seven times.
  const version = document.querySelector<HTMLElement>('.pg-stats button, .pg-stat button')!;
  for (let i = 0; i < 7; i += 1) await press(version);
  await press(dialog().querySelector<HTMLElement>('[role="switch"], input[type="checkbox"]')!);
  await press(button(/^Save$/, dialog()));
  expect(write).toHaveBeenCalledWith(false);
  expect(text()).toContain('did not confirm it');
  expect(text()).not.toMatch(/failed/i);
  expect(text()).not.toContain('Network Error');
  expect(useConfigStore.getState().config?.requestLog).toBe(true);
});
