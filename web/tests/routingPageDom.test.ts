/** Drives the whole Routing page in a DOM (happy-dom): what becomes of a draft when it is saved or the board is read again. */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register({ url: 'http://localhost/' });

const { act, createElement } = await import('react');
const { createRoot } = await import('react-dom/client');
const { clearToasts } = await import('pergola');
await import('@/i18n');
const { apiClient } = await import('@/services/api/client');
const { RoutingPage } = await import('@/features/routing/RoutingPage');
const { memberDomId } = await import('@/features/routing/format');
const { triggerHeaderRefresh } = await import('@/hooks/useHeaderRefresh');
const { useAuthStore, useConfigStore, usePrivacyStore } = await import('@/stores');
const { createApp } = await import('./helpers/withAppRouter');

type File = { name: string; type: string; email: string; priority: number; weight?: number };
const actGlobal = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
const real = { get: apiClient.get, patch: apiClient.patch };
const cleanups: Array<() => void> = [];
let files: File[];
/** Names whose write is refused. */
let refused: Set<string>;
/** The aliases by provider, or null when they cannot be read. */
let aliases: Record<string, unknown> | null;
let sent: Array<{ name: string; priority?: number }>;
/** Holds back the next answer with the credentials. */
let held: Promise<void> | null;

beforeAll(() => {
  actGlobal.IS_REACT_ACT_ENVIRONMENT = true;
  useAuthStore.setState({ connectionStatus: 'connected', apiBase: 'http://localhost' });
});
beforeEach(() => {
  files = [
    { name: 'one.json', type: 'codex', email: 'one@example.com', priority: 20 },
    { name: 'two.json', type: 'codex', email: 'two@example.com', priority: 10 },
    { name: 'three.json', type: 'codex', email: 'three@example.com', priority: 0 },
  ];
  refused = new Set();
  aliases = {};
  sent = [];
  held = null;
  apiClient.get = (async (url: string) => {
    if (url.includes('model-alias')) {
      if (aliases === null) throw new Error('rules locked');
      return structuredClone(aliases);
    }
    if (url.startsWith('/config/')) return {};
    if (url.startsWith('/config')) return { routing: { strategy: 'round-robin' } };
    if (url.includes('models')) return { models: [] };
    const answer = structuredClone(files);
    const wait = held;
    held = null;
    await wait;
    return { files: answer };
  }) as never;
  apiClient.patch = (async (_: string, body: { name: string; priority?: number }) => {
    sent.push(body);
    if (refused.has(body.name)) throw new Error('disk full');
    files = files.map((file) => (file.name === body.name ? { ...file, ...body } : file));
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
  useConfigStore.getState().clearCache();
  delete actGlobal.IS_REACT_ACT_ENVIRONMENT;
  GlobalRegistrator.unregister();
});

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
const open = async () => {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  cleanups.push(() => {
    act(() => root.unmount());
    container.remove();
  });
  const { router, element } = createApp(
    { '/routing': createElement(RoutingPage), '/system': 'System' },
    ['/routing']
  );
  await act(async () => root.render(element));
  await settle();
  return { container, router };
};
const card = (name: string) =>
  document.querySelector<HTMLElement>(`[data-member-key="${memberDomId(`cred:${name}`)}"]`)!;
/** The cards from first to last tier, a tier's own joined with "+". */
const order = () => {
  const tiers: string[][] = [];
  let tier: Element | null = null;
  for (const item of document.querySelectorAll('[data-member-key]')) {
    const name = files.find((file) => card(file.name) === item)!.name.replace('.json', '');
    if (item.parentElement === tier) tiers.at(-1)!.push(name);
    else tiers.push([name]);
    tier = item.parentElement;
  }
  return tiers.map((names) => names.sort().join('+'));
};
const step = async (name: string, key: 'ArrowUp' | 'ArrowDown') => {
  const target = card(name).querySelector('button')!;
  await act(async () =>
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  );
};
const button = (name: string) =>
  [...document.querySelectorAll('button')].find((item) => item.textContent!.trim() === name);
const press = async (name: string) => {
  await act(async () => button(name)!.click());
  await settle();
};
/** What the save bar counts. A bar on its way out is inert. */
const unsaved = () =>
  document
    .querySelector('.pg-save-bar:not([inert])')
    ?.textContent!.match(/Unsaved changes: (\d+)/)?.[1];
const question = () => document.querySelector('[role="alertdialog"]')?.textContent ?? '';
const save = async () => {
  await press('Save');
  await press('Save changes');
};

/** All three end in one tier, which keeps the highest number: two writes, `three.json` first. */
const moveBoth = async () => {
  await step('one.json', 'ArrowDown');
  await step('three.json', 'ArrowUp');
  expect(order()).toEqual(['one+three+two']);
  expect(unsaved()).toBe('2');
};

describe('a save that stops', () => {
  test('halfway keeps what was not written, asks before leaving, and Save sends only the rest', async () => {
    const { router } = await open();
    await moveBoth();
    refused = new Set(['two.json']);
    await save();
    expect(sent.map(({ name }) => name)).toEqual(['three.json', 'two.json']);
    expect(document.body.textContent).toContain('Save stopped');
    expect(unsaved()).toBe('1');
    expect(order()).toEqual(['one+three+two']);

    await act(async () => void router.navigate('/system'));
    expect(question()).toContain('unsaved');
    await press('Stay');
    expect(router.state.location.pathname).toBe('/routing');

    refused.clear();
    sent = [];
    await save();
    expect(sent).toEqual([{ name: 'two.json', priority: 20 }]);
    expect(unsaved()).toBeUndefined();
  });

  test('at its first write keeps everything', async () => {
    await open();
    await moveBoth();
    refused = new Set(['three.json']);
    await save();
    expect(sent).toHaveLength(1);
    expect(unsaved()).toBe('2');
  });
});

test('a save that worked leaves nothing to ask about', async () => {
  const { router } = await open();
  await moveBoth();
  await save();
  expect(files.map(({ priority }) => priority)).toEqual([20, 20, 20]);
  expect(unsaved()).toBeUndefined();
  await act(async () => void router.navigate('/system'));
  expect(router.state.location.pathname).toBe('/system');
});

describe('a board that is read again', () => {
  test('keeps a move made while the answer was on its way, and shows what else is new', async () => {
    await open();
    let release!: () => void;
    held = new Promise((resolve) => (release = resolve));
    files = [...files, { name: 'four.json', type: 'codex', email: 'f@example.com', priority: 5 }];
    await act(async () => void triggerHeaderRefresh());
    await step('one.json', 'ArrowDown');
    expect(unsaved()).toBe('1');
    await act(async () => release());
    await settle();
    expect(order()).toEqual(['one+two', 'four', 'three']);
    expect(unsaved()).toBe('1');
  });

  test('drops the draft once its loss was agreed to', async () => {
    await open();
    await moveBoth();
    await act(async () => void triggerHeaderRefresh());
    expect(question()).toContain('discards the unsaved arrangement');
    await press('Refresh');
    expect(order()).toEqual(['one', 'two', 'three']);
    expect(unsaved()).toBeUndefined();
  });
});

test('the announcement of a move masks its name whenever emails are hidden', async () => {
  usePrivacyStore.setState({ showEmails: true });
  cleanups.push(() => usePrivacyStore.setState({ showEmails: false }));
  await open();
  await step('one.json', 'ArrowDown');
  const announced = () =>
    [...document.querySelectorAll('[role="status"]')].map((item) => item.textContent).join();
  expect(announced()).toContain('Moved one@example.com to');
  await act(async () => usePrivacyStore.setState({ showEmails: false }));
  expect(announced()).toContain('Moved ');
  expect(announced()).not.toContain('one@example.com');
});

describe('Refresh All', () => {
  test('reads the rules of the providers too', async () => {
    const { container } = await open();
    expect(container.textContent).not.toContain('gemini-cli');
    aliases = { 'gemini-cli': [{ name: 'a', alias: 'b' }] };
    let outcome: unknown;
    await act(async () => void (outcome = await triggerHeaderRefresh()));
    expect(container.textContent).toContain('gemini-cli');
    expect(outcome).toEqual({ status: 'ok' });
  });

  test('fails when only the rules could not be read', async () => {
    await open();
    aliases = null;
    let outcome: unknown;
    await act(async () => void (outcome = await triggerHeaderRefresh()));
    expect(outcome).toEqual({ status: 'failed', message: 'rules locked' });
  });
});
