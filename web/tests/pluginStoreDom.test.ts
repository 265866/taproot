/** Drives the plugin store in a DOM (happy-dom): what it asks, in which order, and what it sends. */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register({ url: 'http://localhost/' });

const { act, createElement } = await import('react');
const { createRoot } = await import('react-dom/client');
const { clearToasts } = await import('pergola');
await import('@/i18n');
const { apiClient } = await import('@/services/api/client');
const { AppNotices } = await import('@/components/layout/AppNotices');
const { PluginStorePage } = await import('@/features/plugins/PluginStorePage');
const { usePluginOperationStore } = await import('@/features/plugins/pluginOperations');
const { triggerHeaderRefresh } = await import('@/hooks/useHeaderRefresh');
const { useAuthStore } = await import('@/stores');
const { withApp } = await import('./helpers/withApp');

type Entry = Record<string, unknown> & { id: string };
type Answer = { plugins_enabled: boolean; plugins: Entry[] };

const entry = (over: Partial<Entry> = {}): Entry => ({
  id: 'notes',
  store_id: 'official/notes',
  source_id: 'official',
  source_url: 'https://plugins.example/registry.json',
  name: 'Model Notes',
  version: '1.3.0',
  repository: 'router-for-me/notes',
  install_type: 'direct',
  ...over,
});
/** The same key in the store, but by somebody else. */
const imposter = entry({ name: 'Notes Fork', version: '6.6.6', repository: 'example/notes' });
const stranger = entry({
  id: 'export',
  store_id: 'community/export',
  source_id: 'community',
  source_url: 'https://community.example/registry.json',
  name: 'Usage Export',
  repository: 'example/usage-export',
});

const actGlobal = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
const real = { get: apiClient.get, post: apiClient.post };
const cleanups: Array<() => void> = [];
/** What the store answers. A test may hold an answer back by putting a promise here. */
let store: Entry[];
let nextReads: Array<() => Promise<Answer>>;
let sent: string[];

beforeAll(() => {
  actGlobal.IS_REACT_ACT_ENVIRONMENT = true;
  useAuthStore.setState({ connectionStatus: 'connected', apiBase: 'http://localhost' });
});
beforeEach(() => {
  store = [entry(), stranger];
  nextReads = [];
  sent = [];
  apiClient.get = (async (url: string) =>
    (url.includes('/store') ? await nextReads.shift()?.() : null) ?? {
      plugins_enabled: true,
      plugins: structuredClone(store),
    }) as never;
  apiClient.post = (async (url: string) => {
    sent.push(url);
    const id = /store\/([^/]+)\/install/.exec(url)![1];
    store = store.map((item) =>
      item.id === id
        ? {
            ...item,
            installed: true,
            installed_version: item.version,
            configured: true,
            registered: true,
            enabled: true,
            effective_enabled: true,
            update_available: false,
          }
        : item
    );
    return { status: 'installed', id, version: '1.3.0' };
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
let show: (page: boolean) => Promise<void>;
const open = async () => {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  cleanups.push(() => {
    act(() => root.unmount());
    container.remove();
  });
  show = async (page) => {
    await act(async () =>
      root.render(
        withApp(
          createElement(
            'div',
            null,
            page ? createElement(PluginStorePage, { key: 'page' }) : null,
            createElement(AppNotices, { key: 'notices' })
          ),
          '/plugin-store'
        )
      )
    );
    await settle();
  };
  await show(true);
  return container;
};
const asked = () => [...document.querySelectorAll<HTMLElement>('[role="dialog"]')];
const question = () => {
  const dialogs = asked();
  expect(dialogs).toHaveLength(1);
  return dialogs[0];
};
const buttonIn = (scope: ParentNode, name: string) => {
  const found = [...scope.querySelectorAll('button')].filter((b) => b.textContent!.trim() === name);
  expect(found.map((b) => b.textContent)).toHaveLength(1);
  return found[0];
};
const press = async (button: HTMLElement) => {
  await act(async () => button.click());
  await settle();
};
const card = (container: Element, title: string) =>
  [...container.querySelectorAll('article')].find((item) => item.textContent!.includes(title))!;
const typeToken = (value: string) =>
  act(async () => {
    const field = question().querySelector('input')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
const isOff = (button: HTMLButtonElement) =>
  button.disabled || button.getAttribute('aria-disabled') === 'true';

/** Answers every question before another author's plugin is installed, and checks their order. */
const answerAll = async (repository: string, action = 'Install') => {
  await press(buttonIn(question(), action));
  expect(question().textContent).toContain(repository);
  expect(question().querySelector('input')).toBeNull();
  await press(buttonIn(question(), 'I want to install this plugin'));
  expect(question().textContent).toContain('uncertified third-party code');
  expect(question().textContent).toContain('is not from the official router-for-me organization');
  expect(question().querySelector('input')).toBeNull();
  await press(buttonIn(question(), 'I have read and understand these risks'));
  expect(question().textContent).toContain(`type "${repository}"`);
  const last = () => buttonIn(question(), 'Install this plugin');
  expect(isOff(last())).toBe(true);
  await typeToken('router-for-me/notes-but-not');
  expect(isOff(last())).toBe(true);
  await typeToken(repository);
  expect(isOff(last())).toBe(false);
  return last();
};

describe('the questions before an install', () => {
  test('an official plugin asks once and is then sent', async () => {
    const page = await open();
    await press(buttonIn(card(page, 'Model Notes'), 'Install'));
    expect(question().textContent).toContain('Model Notes v1.3.0');
    expect(sent).toEqual([]);
    await press(buttonIn(question(), 'Install'));
    expect(sent).toEqual(['/plugins/store/notes/install?source=official']);
    expect(asked()).toHaveLength(0);
  });

  test("another author's plugin asks which version, who, whether the risks are read, and for its name", async () => {
    const page = await open();
    await press(buttonIn(card(page, 'Usage Export'), 'Install'));
    expect(question().textContent).toContain('Usage Export v1.3.0');
    const last = await answerAll('example/usage-export');
    expect(sent).toEqual([]);
    await press(last);
    expect(sent).toEqual(['/plugins/store/export/install?source=community']);
    expect(asked()).toHaveLength(0);
  });
});

describe('a store that changes while it asks', () => {
  test('sends nothing for the old plugin and asks every question about the new one', async () => {
    const page = await open();
    await press(buttonIn(card(page, 'Model Notes'), 'Install'));
    store = [imposter, stranger];
    await press(buttonIn(question(), 'Install'));
    expect(sent).toEqual([]);
    expect(question().textContent).toContain('so nothing was sent');
    expect(question().textContent).toContain('Notes Fork v6.6.6');

    const last = await answerAll('example/notes');
    expect(sent).toEqual([]);
    await press(last);
    expect(sent).toHaveLength(1);
  });

  const changes: Array<[string, Partial<Entry>]> = [
    ['source', { source_url: 'https://elsewhere.example/registry.json' }],
    ['repository', { repository: 'example/other' }],
    ['version', { version: '1.4.0' }],
    ['name', { name: 'Usage Export Pro' }],
  ];
  test.each(changes)('starts over at the last question for another %s', async (_, change) => {
    const page = await open();
    await press(buttonIn(card(page, 'Usage Export'), 'Install'));
    const last = await answerAll('example/usage-export');
    store = [entry(), { ...stranger, ...change }];
    await press(last);
    expect(sent).toEqual([]);
    expect(question().textContent).toContain('so nothing was sent');
    await press(await answerAll(String(change.repository ?? 'example/usage-export')));
    expect(sent).toHaveLength(1);
  });

  test('asks nothing more for a plugin that is gone, and says so', async () => {
    const page = await open();
    await press(buttonIn(card(page, 'Model Notes'), 'Install'));
    store = [stranger];
    await press(buttonIn(question(), 'Install'));
    expect(sent).toEqual([]);
    expect(asked()).toHaveLength(0);
    expect(document.body.textContent).toContain('no longer offers Model Notes');
  });

  test('sends nothing when the store cannot be read again', async () => {
    const page = await open();
    await press(buttonIn(card(page, 'Model Notes'), 'Install'));
    nextReads = [() => Promise.reject(new Error('registry down'))];
    await press(buttonIn(question(), 'Install'));
    expect(sent).toEqual([]);
    expect(question().textContent).toContain('Model Notes v1.3.0');
    expect(document.body.textContent).toContain('registry down');
  });
});

describe('an update', () => {
  const old = {
    ...stranger,
    installed: true,
    installed_version: '1.2.0',
    configured: true,
    registered: true,
    enabled: true,
    effective_enabled: true,
    update_available: true,
  };
  /** Runs the half seconds between reads at once, so waiting for the new state takes no time. */
  const skipWaits = () => {
    const realTimeout = window.setTimeout;
    const realNow = Date.now;
    let skipped = 0;
    window.setTimeout = ((run: () => void, ms = 0) => {
      const isWait = ms > 0 && ms <= 500;
      if (isWait) skipped += ms;
      return realTimeout.call(window, run, isWait ? 0 : ms);
    }) as never;
    Date.now = () => realNow() + skipped;
    cleanups.push(() => {
      window.setTimeout = realTimeout;
      Date.now = realNow;
    });
  };
  const update = async (page: Element) => {
    await press(buttonIn(card(page, 'Usage Export'), 'Update'));
    await press(await answerAll('example/usage-export', 'Update'));
    for (let i = 0; i < 80 && asked().length > 0; i++) await settle();
  };

  test('that brought the new version says so', async () => {
    store = [old];
    const page = await open();
    await update(page);
    expect(sent).toHaveLength(1);
    expect(document.body.textContent).toContain('Plugin updated');
  });

  test('that shows the new version and then the old one again is not reported as done', async () => {
    store = [old];
    const page = await open();
    skipWaits();
    apiClient.post = (async (url: string) => {
      sent.push(url);
      const answer = (plugin: Entry) => async () => ({ plugins_enabled: true, plugins: [plugin] });
      nextReads = [
        answer({ ...old, installed_version: '1.3.0', update_available: false, registered: false }),
        answer(old),
      ];
      return { status: 'installed', id: 'export', version: '1.3.0' };
    }) as never;
    await update(page);
    expect(document.body.textContent).not.toContain('Plugin updated');
    expect(document.body.textContent).toContain("it isn't confirmed that this worked");
  });

  test('that reports its new version in fewer digits is done', async () => {
    store = [old];
    const page = await open();
    const reads = apiClient.get;
    let count = 0;
    apiClient.post = (async (url: string) => {
      sent.push(url);
      store = [{ ...old, installed_version: 'v1.3', update_available: false }];
      apiClient.get = (async (path: string) => {
        if (path.includes('/store')) count += 1;
        return reads(path);
      }) as never;
      return { status: 'installed', id: 'export', version: '1.3.0' };
    }) as never;
    await update(page);
    expect(document.body.textContent).toContain('Plugin updated');
    expect(count).toBe(1);
  });

  test('without an answer that the list does not show is unconfirmed at once', async () => {
    store = [old];
    const page = await open();
    apiClient.post = (async (url: string) => {
      sent.push(url);
      throw new Error('Network Error');
    }) as never;
    await press(buttonIn(card(page, 'Usage Export'), 'Update'));
    await press(await answerAll('example/usage-export', 'Update'));
    expect(asked()).toHaveLength(0);
    expect(document.body.textContent).toContain("it isn't confirmed that this worked");
  });

  test('without an answer is judged by the list', async () => {
    store = [old];
    const page = await open();
    apiClient.post = (async (url: string) => {
      sent.push(url);
      store = [{ ...old, installed_version: '1.3.0', update_available: false }];
      throw new Error('Network Error');
    }) as never;
    await update(page);
    expect(document.body.textContent).toContain('Plugin updated');
    expect(document.body.textContent).not.toContain('Network Error');
  });

  test('that left the old version is not reported as done', async () => {
    store = [old];
    const page = await open();
    skipWaits();
    apiClient.post = (async (url: string) => {
      sent.push(url);
      return { status: 'installed', id: 'export', version: '1.2.0' };
    }) as never;
    await update(page);
    expect(sent).toHaveLength(1);
    expect(asked()).toHaveLength(0);
    expect(document.body.textContent).not.toContain('Plugin updated');
    expect(document.body.textContent).toContain("it isn't confirmed that this worked");
    expect(document.body.textContent).not.toContain('files were updated');
    expect(buttonIn(card(page, 'Usage Export'), 'Update')).toBeDefined();
  });
});

describe('the last read before an install', () => {
  const lastRead: Array<[string, Partial<Entry>]> = [
    ['installed meanwhile', { installed: true, installed_version: '1.3.0' }],
    ['installed meanwhile in a newer version', { installed: true, installed_version: '2.0.0' }],
    ['locked behind a sign-in', { auth_required: true, auth_configured: false }],
  ];
  test.each(lastRead)('sends nothing for a plugin that is %s', async (_, change) => {
    const page = await open();
    await press(buttonIn(card(page, 'Model Notes'), 'Install'));
    store = [entry(change), stranger];
    await press(buttonIn(question(), 'Install'));
    expect(sent).toEqual([]);
    expect(asked()).toHaveLength(0);
    expect(document.body.textContent).toContain('no longer offers Model Notes');
    // The card shows that read, so its button is gone or says why it is off.
    const button = [...card(page, 'Model Notes').querySelectorAll('button')].find(
      ({ textContent }) => textContent === 'Install'
    );
    if (change.installed) expect(button?.textContent).toBeUndefined();
    else expect(isOff(button!)).toBe(true);
  });

  test('asks again when the offer now needs a sign-in that exists', async () => {
    const page = await open();
    await press(buttonIn(card(page, 'Model Notes'), 'Install'));
    store = [entry({ auth_required: true, auth_configured: true }), stranger];
    await press(buttonIn(question(), 'Install'));
    expect(sent).toEqual([]);
    expect(question().textContent).toContain('so nothing was sent');
  });

  test('asks again when an update would go over another installed version', async () => {
    const installed = { installed: true, configured: true, update_available: true };
    store = [entry({ ...installed, installed_version: '1.0.0' })];
    const page = await open();
    await press(buttonIn(card(page, 'Model Notes'), 'Update'));
    store = [entry({ ...installed, installed_version: '1.2.9' })];
    await press(buttonIn(question(), 'Update'));
    expect(sent).toEqual([]);
    expect(question().textContent).toContain('so nothing was sent');
  });
});

describe('an install whose page is left', () => {
  const hold = () => {
    const read = Promise.withResolvers<Answer>();
    nextReads = [() => read.promise];
    return () => act(async () => read.resolve({ plugins_enabled: true, plugins: store }));
  };

  test('before it is sent is withdrawn, and can be asked for again once', async () => {
    const page = await open();
    await press(buttonIn(card(page, 'Model Notes'), 'Install'));
    const release = hold();
    await press(buttonIn(question(), 'Install'));
    await show(false);
    expect(document.body.textContent).toContain('nothing was sent, because you left the page');
    await show(true);
    await press(buttonIn(card(page, 'Model Notes'), 'Install'));
    await release();
    await settle();
    expect(sent).toEqual([]);
    await press(buttonIn(question(), 'Install'));
    expect(sent).toHaveLength(1);
  });

  test('after it is sent goes on, blocks another one, and says on return how it ended', async () => {
    const page = await open();
    const post = apiClient.post;
    const answer = Promise.withResolvers<void>();
    apiClient.post = (async (url: string) => {
      await answer.promise;
      return post(url);
    }) as never;
    await press(buttonIn(card(page, 'Model Notes'), 'Install'));
    await press(buttonIn(question(), 'Install'));
    await show(false);
    await show(true);
    expect(card(page, 'Model Notes').querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(isOff(buttonIn(card(page, 'Usage Export'), 'Install'))).toBe(true);
    await show(false);
    await act(async () => answer.resolve());
    await settle();
    act(() => clearToasts());
    await show(true);
    expect(sent).toHaveLength(1);
    expect(page.textContent).toContain('Model Notes: Plugin installed');
    // It is told once.
    await show(false);
    await show(true);
    expect(page.textContent).not.toContain('Plugin installed');
  });
});

test('an answer that comes late never replaces a newer one', async () => {
  let release!: (answer: Answer) => void;
  nextReads = [() => new Promise((resolve) => (release = resolve))];
  const page = await open();
  await act(async () => void (await triggerHeaderRefresh()));
  expect(card(page, 'Model Notes')).toBeDefined();
  await act(async () => release({ plugins_enabled: true, plugins: [imposter] }));
  expect(card(page, 'Model Notes')).toBeDefined();
  expect(page.textContent).not.toContain('Notes Fork');
});
