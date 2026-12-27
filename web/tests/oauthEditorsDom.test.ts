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
const { ProviderModelRules } = await import('@/features/routing/components/ProviderModelRules');
const { ROUTES } = await import('@/router/routes');
const { useAuthStore, usePrivacyStore } = await import('@/stores');
const { Outlet } = await import('react-router-dom');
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
    maps[mapOf(url)!] = { 'gemini-cli': maps[mapOf(url)!].codex };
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
/** With `keepRules`, the rules of the Routing page stay under the editor, as they do in the app. */
const open = async (route: string, keepRules = false) => {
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
    [ROUTES.routing],
    keepRules
      ? createElement(
          'div',
          null,
          createElement(
            'aside',
            null,
            createElement(ProviderModelRules, { disableControls: false })
          ),
          createElement(Outlet)
        )
      : undefined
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

  test('has the rules under it read again, also when the user is back before it has saved', async () => {
    const { router } = await open(route, true);
    const rules = () => document.querySelector('aside')!.textContent;
    answer = Promise.withResolvers();
    await press(/^(Save|Update)/);
    await act(async () => router.navigate(ROUTES.routing));
    expect(rules()).not.toContain('gemini-cli');
    await act(async () => answer!.resolve());
    await settle();
    expect(rules()).toContain('gemini-cli');
  });
});

test.each(['link', 'alias'])('the question about deleting a %s masks its address', async (what) => {
  const { useAuthFilesOauth } = await import('@/features/authFiles/hooks/useAuthFilesOauth');
  maps['model-alias'] = { codex: [{ name: 'model-of-a@example.com', alias: 'b@example.com' }] };
  function Rules() {
    const { loadModelAlias, handleDeleteLink, handleDeleteAlias } = useAuthFilesOauth({
      viewMode: 'list',
      files: [],
    });
    const onClick = () =>
      what === 'link'
        ? handleDeleteLink('codex', 'model-of-a@example.com', 'b@example.com')
        : handleDeleteAlias('b@example.com');
    return createElement(
      'div',
      null,
      createElement('button', { onClick: () => void loadModelAlias() }, 'Load'),
      createElement('button', { onClick }, 'Ask')
    );
  }
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  cleanups.push(() => {
    act(() => root.unmount());
    container.remove();
    usePrivacyStore.setState({ showEmails: false });
  });
  await act(async () =>
    root.render(createApp({ '/rules': createElement(Rules) }, ['/rules']).element)
  );
  await press(/^Load$/);
  await press(/^Ask$/);
  const question = () => document.querySelector('[role="alertdialog"]')!.textContent!;
  expect(question()).toContain('•••@e•••.com');
  expect(question()).not.toContain('@example.com');
  await act(async () => usePrivacyStore.setState({ showEmails: true }));
  expect(question()).toContain('b@example.com');
});

describe('a provider that is typed in', () => {
  const type = async () => {
    const { container, router } = await open(ROUTES.oauthModelAlias);
    const field = container.querySelector<HTMLInputElement>('input[role="combobox"]')!;
    await act(async () => {
      field.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'my');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const option = container.querySelector<HTMLElement>('[role="group"] button')!;
    return { field, option, provider: () => new URLSearchParams(router.state.location.search) };
  };

  test('is taken when Tab moves on to the provider buttons', async () => {
    const { field, option, provider } = await type();
    await act(async () => option.focus());
    await settle();
    expect(provider().get('provider')).toBe('my');
    expect(field.value).toBe('my');
  });

  test('gives way to a button that is pressed instead', async () => {
    const { option, provider } = await type();
    const seen: Array<string | null> = [];
    await act(async () => {
      // Not a finger: without a layout, one would press on the place of a toast that has just gone.
      option.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' })
      );
      option.focus();
    });
    seen.push(provider().get('provider'));
    await act(async () => option.click());
    await settle();
    seen.push(provider().get('provider'));
    expect(seen[0]).toBe('codex');
    expect(seen[1]).not.toBe('my');
  });
});
