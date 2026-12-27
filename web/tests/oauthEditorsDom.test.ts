/** Drives the two OAuth rule editors in a DOM (happy-dom), as pages that can be left. */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register({ url: 'http://localhost/' });

const { act, createElement } = await import('react');
const { createRoot } = await import('react-dom/client');
const { clearToasts } = await import('pergola');
await import('@/i18n');
const { apiClient } = await import('@/services/api/client');
const { AuthFilesOAuthExcludedEditPage } = await import('@/pages/AuthFilesOAuthExcludedEditPage');
const { AuthFilesOAuthModelAliasEditPage } =
  await import('@/pages/AuthFilesOAuthModelAliasEditPage');
const { ROUTES } = await import('@/router/routes');
const { useAuthStore } = await import('@/stores');
const { createApp } = await import('./helpers/withAppRouter');

const actGlobal = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
const real = { get: apiClient.get, put: apiClient.put };
const cleanups: Array<() => void> = [];
let maps: Record<string, Record<string, unknown>>;
/** Answers a held write. Null when writes are answered at once. */
let answer: PromiseWithResolvers<void> | null;
let sent: string[];

beforeAll(() => {
  actGlobal.IS_REACT_ACT_ENVIRONMENT = true;
  useAuthStore.setState({ connectionStatus: 'connected', apiBase: 'http://localhost' });
});
beforeEach(() => {
  maps = {
    'excluded-models': { codex: ['gpt-old'] },
    'model-alias': { codex: [{ name: 'gpt-new', alias: 'fast' }] },
  };
  answer = null;
  sent = [];
  const mapOf = (url: string) => Object.keys(maps).find((name) => url.includes(name));
  apiClient.get = (async (url: string) => {
    const name = mapOf(url);
    if (name) return structuredClone(maps[name]);
    if (url.includes('model-definitions')) return { models: [] };
    return { files: [{ name: 'one.json', type: 'codex' }] };
  }) as never;
  apiClient.put = (async (url: string) => {
    sent.push(url);
    await answer?.promise;
    return {};
  }) as never;
});
afterEach(() => {
  act(() => clearToasts());
  cleanups.splice(0).forEach((cleanup) => cleanup());
  Object.assign(apiClient, real);
});
afterAll(() => {
  // Other test files share these stores.
  useAuthStore.setState(useAuthStore.getInitialState(), true);
  delete actGlobal.IS_REACT_ACT_ENVIRONMENT;
  GlobalRegistrator.unregister();
});

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
const open = async (route: string) => {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  cleanups.push(() => {
    act(() => root.unmount());
    container.remove();
  });
  const { router, element } = createApp(
    {
      [ROUTES.routing]: 'Routing',
      [ROUTES.system]: 'System',
      [ROUTES.oauthExcluded]: createElement(AuthFilesOAuthExcludedEditPage),
      [ROUTES.oauthModelAlias]: createElement(AuthFilesOAuthModelAliasEditPage),
    },
    [ROUTES.routing]
  );
  await act(async () => root.render(element));
  await act(async () =>
    router.navigate(`${route}?provider=codex`, { state: { fromRouting: true } })
  );
  await settle();
  return { container, router };
};
const press = async (name: RegExp) => {
  const button = [...document.querySelectorAll('button')].find((item) =>
    name.test(item.textContent!.trim())
  );
  await act(async () => button!.click());
  await settle();
};

describe.each([
  ['alias', ROUTES.oauthModelAlias],
  ['exclusion', ROUTES.oauthExcluded],
])('the %s editor', (_, route) => {
  test('goes back to Routing once it has saved', async () => {
    const { router } = await open(route);
    await press(/^(Save|Update)/);
    expect(sent).toHaveLength(1);
    expect(router.state.location.pathname).toBe(ROUTES.routing);
  });

  test('leaves a user who has gone elsewhere where they are, and still says how it ended', async () => {
    const { router } = await open(route);
    answer = Promise.withResolvers();
    await press(/^(Save|Update)/);
    await act(async () => router.navigate(ROUTES.system));
    expect(router.state.location.pathname).toBe(ROUTES.system);
    await act(async () => answer!.resolve());
    await settle();
    expect(router.state.location.pathname).toBe(ROUTES.system);
    expect(document.body.textContent).toMatch(/(aliases|disablement) updated/);
  });
});
