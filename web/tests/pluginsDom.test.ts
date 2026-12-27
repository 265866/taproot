/** Drives the Plugins page's delete question and a plugin's own page in a DOM (happy-dom). */
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register({
  url: 'http://localhost/',
  settings: { disableIframePageLoading: true },
});

const { act, createElement } = await import('react');
const { createRoot } = await import('react-dom/client');
const { clearToasts } = await import('pergola');
await import('@/i18n');
const { apiClient } = await import('@/services/api/client');
const { AppNotices } = await import('@/components/layout/AppNotices');
const { PluginsPage } = await import('@/features/plugins/PluginsPage');
const { usePluginOperationStore } = await import('@/features/plugins/pluginOperations');
const { PluginResourcePage } = await import('@/features/plugins/PluginResourcePage');
const { useAuthStore, useNotificationStore, usePrivacyStore } = await import('@/stores');
const { withApp } = await import('./helpers/withApp');
const { createApp } = await import('./helpers/withAppRouter');

const plugin = (name = 'Keep Warm', version = '1.2.0') => ({
  id: 'keep-warm',
  path: 'plugins/keep-warm.so',
  configured: true,
  registered: true,
  enabled: true,
  effective_enabled: true,
  metadata: { name, version, author: 'example', github_repository: 'example/keep-warm' },
});

const actGlobal = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
const real = { get: apiClient.get, delete: apiClient.delete };
const cleanups: Array<() => void> = [];
let plugins: ReturnType<typeof plugin>[];
let sent: string[];

beforeAll(() => {
  actGlobal.IS_REACT_ACT_ENVIRONMENT = true;
  useAuthStore.setState({ connectionStatus: 'connected', apiBase: 'http://localhost' });
});
beforeEach(() => {
  plugins = [plugin()];
  sent = [];
  apiClient.get = (async () => ({
    plugins_enabled: true,
    plugins: structuredClone(plugins),
  })) as never;
  apiClient.delete = (async (url: string) => {
    sent.push(url);
    plugins = [];
    return { status: 'deleted' };
  }) as never;
});
afterEach(() => {
  act(() => clearToasts());
  cleanups.splice(0).forEach((cleanup) => cleanup());
  usePluginOperationStore.setState({ running: [], missed: [] });
  Object.assign(apiClient, real);
});
afterAll(() => {
  // Other test files share these stores.
  useAuthStore.setState(useAuthStore.getInitialState(), true);
  delete actGlobal.IS_REACT_ACT_ENVIRONMENT;
  GlobalRegistrator.unregister();
});

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
/** The page beside the app's notices, which stay when the page is left. */
const open = async () => {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const render = (page: boolean) =>
    act(async () =>
      root.render(
        withApp(
          createElement(
            'div',
            null,
            page ? createElement(PluginsPage, { key: 'page' }) : null,
            createElement(AppNotices, { key: 'notices' })
          ),
          '/plugins'
        )
      )
    );
  cleanups.push(() => {
    act(() => root.unmount());
    container.remove();
  });
  await render(true);
  await settle();
  return { container, leave: () => render(false), back: () => render(true) };
};
const question = () => document.querySelector('[role="alertdialog"]');
const press = async (scope: ParentNode, name: string) => {
  const [button] = [...scope.querySelectorAll('button')].filter(
    (item) => item.textContent!.trim() === name
  );
  await act(async () => button.click());
  await settle();
};

test('deletes the plugin that was named', async () => {
  const page = await open();
  await press(page.container, 'Delete');
  expect(question()!.textContent).toContain('Delete Keep Warm (keep-warm)?');
  await press(question()!, 'Delete');
  expect(sent).toEqual(['/plugins/keep-warm']);
  expect(question()?.textContent).toBeUndefined();
  expect(document.body.textContent).toContain('Plugin deleted');
});

test('asks again, and deletes nothing, when another plugin has taken its ID', async () => {
  const page = await open();
  await press(page.container, 'Delete');
  plugins = [plugin('Watch Dog')];
  await press(question()!, 'Delete');
  expect(sent).toEqual([]);
  expect(question()!.textContent).toContain('so nothing was deleted');
  expect(question()!.textContent).toContain('Delete Watch Dog (keep-warm)?');
  await press(question()!, 'Delete');
  expect(sent).toHaveLength(1);
});

test('masks an address in the name it asks about anew', async () => {
  const page = await open();
  await press(page.container, 'Delete');
  plugins = [plugin('Pings for owner@example.com')];
  await press(question()!, 'Delete');
  expect(question()!.textContent).toContain('Delete Pings for o');
  expect(question()!.textContent).not.toContain('owner@example.com');
});

test('a deletion whose page is left before it is sent is withdrawn, and a second one runs alone', async () => {
  const page = await open();
  await press(page.container, 'Delete');
  const read = Promise.withResolvers<void>();
  const get = apiClient.get;
  apiClient.get = (async (url: string) => {
    apiClient.get = get;
    const answer = await get(url);
    await read.promise;
    return answer;
  }) as never;
  await press(question()!, 'Delete');
  await page.leave();
  await settle();
  expect(question()?.textContent).toBeUndefined();
  await page.back();
  await settle();
  await press(page.container, 'Delete');
  await act(async () => read.resolve());
  await settle();
  expect(sent).toEqual([]);
  await press(question()!, 'Delete');
  expect(sent).toHaveLength(1);
});

test('a deletion that is sent goes on without its page, and is told on return', async () => {
  const page = await open();
  const remove = apiClient.delete;
  const answer = Promise.withResolvers<void>();
  apiClient.delete = (async (url: string) => {
    await answer.promise;
    return remove(url);
  }) as never;
  await press(page.container, 'Delete');
  await press(question()!, 'Delete');
  await page.leave();
  await page.back();
  await settle();
  const button = [...page.container.querySelectorAll('button')].find((item) =>
    item.textContent!.includes('Delete')
  )!;
  expect(button.getAttribute('aria-busy')).toBe('true');
  await page.leave();
  await act(async () => answer.resolve());
  await settle();
  act(() => clearToasts());
  await page.back();
  await settle();
  expect(sent).toHaveLength(1);
  expect(page.container.textContent).toContain('Keep Warm: Plugin deleted');
});

test('says so, and deletes nothing, when the plugin is gone', async () => {
  const page = await open();
  await press(page.container, 'Delete');
  plugins = [];
  await press(question()!, 'Delete');
  expect(sent).toEqual([]);
  expect(question()?.textContent).toBeUndefined();
  expect(document.body.textContent).toContain('Keep Warm changed or was removed');
});

test('leaving the page takes its question along', async () => {
  const page = await open();
  await press(page.container, 'Delete');
  expect(question()?.textContent).toBeDefined();
  await page.leave();
  await settle();
  expect(question()?.textContent).toBeUndefined();
  expect(sent).toEqual([]);
});

test('a withdrawn, a replaced and an answered question each settle their caller once', async () => {
  await open();
  const { showConfirmation } = useNotificationStore.getState();
  const said: string[] = [];
  const ask = (name: string, onConfirm = () => {}) =>
    showConfirmation({
      message: name,
      confirmText: 'Yes',
      onConfirm: () => {
        said.push(`${name}: yes`);
        onConfirm();
      },
      onCancel: () => said.push(`${name}: no`),
    });

  await act(async () => {
    const withdraw = ask('first');
    withdraw();
    withdraw();
  });
  expect(said).toEqual(['first: no']);

  await act(async () => {
    const withdraw = ask('second');
    ask('third');
    withdraw();
  });
  expect(said).toEqual(['first: no', 'second: no']);
  expect(question()!.textContent).toContain('third');

  await press(question()!, 'Yes');
  expect(said.slice(2)).toEqual(['third: yes']);

  // One question may lead to the next: the first was confirmed, not declined.
  await act(async () => void ask('fourth', () => void ask('fifth')));
  await press(question()!, 'Yes');
  expect(said.slice(3)).toEqual(['fourth: yes']);
  expect(question()!.textContent).toContain('fifth');
  await press(question()!, 'Cancel');
  expect(said.slice(4)).toEqual(['fifth: no']);
});

test("a plugin's own page masks its name for the frame, and keeps the frame's address", async () => {
  const path = '/plugins/keep-warm/ui?for=owner@example.com';
  apiClient.get = (async () => ({
    plugins_enabled: true,
    plugins: [{ ...plugin(), menus: [{ path, menu: 'Keep Warm for owner@example.com' }] }],
  })) as never;
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  cleanups.push(() => {
    act(() => root.unmount());
    container.remove();
    usePrivacyStore.setState({ showEmails: false });
  });
  const { element } = createApp(
    { '/plugin-pages/:pluginId/:menuIndex': createElement(PluginResourcePage) },
    ['/plugin-pages/keep-warm/0']
  );
  await act(async () => root.render(element));
  await settle();
  const frame = () => container.querySelector('iframe')!;
  expect(frame().title).toContain('Keep Warm for ');
  expect(frame().title).not.toContain('owner@example.com');
  expect(frame().getAttribute('src')).toBe(`http://localhost${path}`);
  await act(async () => usePrivacyStore.setState({ showEmails: true }));
  expect(frame().title).toBe('Keep Warm for owner@example.com');
});
