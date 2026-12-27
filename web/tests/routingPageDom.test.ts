/** Drives the whole Routing page in a DOM (happy-dom): what becomes of a draft when it is saved or the board is read again. */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { leaveDom } from './helpers/leaveDom';

GlobalRegistrator.register({ url: 'http://localhost/' });

const { act, createElement } = await import('react');
const { createRoot } = await import('react-dom/client');
const { clearToasts } = await import('pergola');
await import('@/i18n');
const { apiClient } = await import('@/services/api/client');
const { RoutingPage } = await import('@/features/routing/RoutingPage');
const { memberDomId } = await import('@/features/routing/format');
const { triggerHeaderRefresh } = await import('@/hooks/useHeaderRefresh');
const { useAuthStore, usePrivacyStore } = await import('@/stores');
const { createApp } = await import('./helpers/withAppRouter');

type File = {
  name: string;
  type: string;
  email: string;
  priority: number;
  weight?: number;
  auth_index?: string;
};
const actGlobal = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
const real = { get: apiClient.get, patch: apiClient.patch };
const cleanups: Array<() => void> = [];
let files: File[];
/** Names whose write is refused. */
let refused: Set<string>;
/** The aliases by provider, or null when they cannot be read. */
let aliases: Record<string, unknown> | null;
/** Writes are answered with an empty object, and change nothing. */
let ignored: boolean;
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
  ignored = false;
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
    const wait = held;
    held = null;
    // A held answer says what is true when it is let go.
    await wait;
    return { files: structuredClone(files) };
  }) as never;
  apiClient.patch = (async (_: string, body: { name: string; priority?: number }) => {
    sent.push(body);
    if (refused.has(body.name)) throw new Error('disk full');
    if (ignored) return {};
    files = files.map((file) => (file.name === body.name ? { ...file, ...body } : file));
    return { status: 'ok' };
  }) as never;
});
afterEach(() => {
  act(() => clearToasts());
  cleanups.splice(0).forEach((cleanup) => cleanup());
  Object.assign(apiClient, real);
});
afterAll(leaveDom);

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

/** Holds the next board back. The returned function changes the files and lets it go. */
const hold = () => {
  const gate = Promise.withResolvers<void>();
  held = gate.promise;
  return async (next: File[] = files) => {
    files = next;
    await act(async () => gate.resolve());
    await settle();
  };
};
const refresh = () => act(async () => void triggerHeaderRefresh());
const change = (name: string, facts: Partial<File>) =>
  files.map((file) => (file.name === name ? { ...file, ...facts } : file));
const leaveAsks = async (router: Awaited<ReturnType<typeof open>>['router']) => {
  await act(async () => void router.navigate('/system'));
  const asked = question().includes('unsaved');
  if (asked) await press('Stay');
  return asked;
};

describe('a save on a board that somebody else has changed since', () => {
  const nothingSent = async () => {
    expect(sent).toEqual([]);
    expect(button('Save changes')?.textContent).toBeUndefined();
    expect(document.body.textContent).toContain('so nothing was saved');
    expect(document.body.textContent).not.toContain('Saved changes');
  };

  test('sends nothing when a file holds another account, and marks its row', async () => {
    files = files.map((file) => ({ ...file, auth_index: `index-${file.name}` }));
    await open();
    await moveBoth();
    // The index comes from the name of the file, so it is the same for the new account.
    files = change('three.json', { email: 'new@example.com' });
    await save();
    await nothingSent();
    expect(document.body.textContent).toContain('this file belongs to another account now');
    // The other change is still there, and goes once it was looked at again.
    expect(unsaved()).toBeDefined();
    await save();
    expect(sent.map(({ name }) => name)).toEqual(['two.json']);
  });

  test('sends no weight to another account either', async () => {
    files = files.map((file) => ({ ...file, weight: 1 }));
    await open();
    await act(async () => [...card('one.json').querySelectorAll('button')].at(-1)!.click());
    await act(async () =>
      [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
        .find((item) => item.textContent!.startsWith('Set weight'))!
        .click()
    );
    const field = document.querySelector<HTMLInputElement>('[role="dialog"] input')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, '5');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await press('Apply');
    expect(unsaved()).toBe('1');
    files = change('one.json', { email: 'new@example.com' });
    await save();
    await nothingSent();
    expect(unsaved()).toBeUndefined();
  });

  test('sends nothing when the review showed another number than there is now', async () => {
    await open();
    await moveBoth();
    files = change('three.json', { priority: 5 });
    await save();
    await nothingSent();
    await save();
    expect(sent).toHaveLength(2);
  });

  test('sends nothing when the board cannot be read, or lacks the accounts', async () => {
    await open();
    await moveBoth();
    const get = apiClient.get;
    for (const answer of [
      () => Promise.reject(new Error('server gone')),
      () => Promise.resolve({}),
    ]) {
      apiClient.get = ((url: string) => (url.startsWith('/config') ? get(url) : answer())) as never;
      await save();
      expect(sent).toEqual([]);
      expect(document.body.textContent).toContain('Nothing was saved, because the board');
      expect(unsaved()).toBe('2');
      apiClient.get = get;
      await press('Cancel');
      act(() => clearToasts());
    }
    await save();
    expect(sent).toHaveLength(2);
  });
});

describe('a board that changes under a draft', () => {
  test('keeps the one tier that was asked for when that tier has another number', async () => {
    files = [
      { name: 'one.json', type: 'codex', email: 'one@example.com', priority: 10 },
      { name: 'two.json', type: 'codex', email: 'two@example.com', priority: 0 },
      { name: 'three.json', type: 'codex', email: 'three@example.com', priority: 0 },
    ];
    const { router } = await open();
    const answer = hold();
    await refresh();
    await step('one.json', 'ArrowDown');
    await answer(
      files.map((file) => (file.name === 'one.json' ? file : { ...file, priority: 20 }))
    );
    expect(order()).toEqual(['one+three+two']);
    expect(await leaveAsks(router)).toBe(true);
    await save();
    expect(sent).toEqual([{ name: 'one.json', priority: 20 }]);
  });

  test('says on the row that the tier is another one, and waits for a decision', async () => {
    files = [
      { name: 'one.json', type: 'codex', email: 'one@example.com', priority: 10 },
      { name: 'two.json', type: 'codex', email: 'two@example.com', priority: 0 },
      { name: 'three.json', type: 'codex', email: 'three@example.com', priority: 0 },
    ];
    const { router } = await open();
    const answer = hold();
    await refresh();
    await step('one.json', 'ArrowDown');
    await answer(change('two.json', { priority: 20 }));
    expect(order()).toEqual(['two', 'one', 'three']);
    expect(unsaved()).toBeUndefined();
    const note = () => document.body.textContent!.includes('the tier you moved it to has changed');
    expect(note()).toBe(true);
    expect(document.body.textContent).not.toContain('one@example.com');
    expect(await leaveAsks(router)).toBe(true);
    await press('Leave it as it is');
    expect(note()).toBe(false);
    expect(await leaveAsks(router)).toBe(false);
  });

  test('closes the review when a file holds another account, and sends nothing for it', async () => {
    files = files.map((file) => ({ ...file, auth_index: `index-${file.name}` }));
    await open();
    const answer = hold();
    await refresh();
    await step('three.json', 'ArrowUp');
    await press('Save');
    expect(button('Save changes')).toBeDefined();
    await answer(change('three.json', { auth_index: 'other', email: 'new@example.com' }));
    expect(button('Save changes')?.textContent).toBeUndefined();
    expect(document.body.textContent).toContain('this file belongs to another account now');
    expect(unsaved()).toBeUndefined();
    expect(sent).toEqual([]);
  });

  test('closes a review that has nothing left, because the file is gone or it is done', async () => {
    for (const next of [files.slice(0, 2), change('two.json', { priority: 20 })]) {
      const start = files;
      const key = next.length === 2 ? 'three.json' : 'two.json';
      await open();
      const answer = hold();
      await refresh();
      await step(key, 'ArrowUp');
      await press('Save');
      expect(button('Save changes')).toBeDefined();
      await answer(next);
      expect(button('Save changes')?.textContent).toBeUndefined();
      expect(document.body.textContent).toContain('the review was closed');
      expect(document.body.textContent).not.toContain('Saved changes');
      expect(document.body.textContent!.includes('is gone, so your change')).toBe(
        next.length === 2
      );
      expect(sent).toEqual([]);
      cleanups.splice(0).forEach((cleanup) => cleanup());
      act(() => clearToasts());
      files = start;
    }
  });

  test('closes the weight dialog when its file holds another account', async () => {
    files = files.map((file) => ({ ...file, weight: 1, auth_index: `index-${file.name}` }));
    await open();
    const answer = hold();
    await refresh();
    await act(async () =>
      card('three.json').querySelector<HTMLElement>('[aria-haspopup="menu"]')!.click()
    );
    const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((entry) =>
      entry.textContent!.includes('weight')
    )!;
    await act(async () => item.click());
    await settle();
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    await answer(change('three.json', { auth_index: 'other' }));
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(0);
  });
});

describe('an agreed refresh', () => {
  test('drops what was there when it was asked, and keeps what came after', async () => {
    const { router } = await open();
    await step('one.json', 'ArrowDown');
    await refresh();
    const answer = hold();
    await press('Refresh');
    // The browser's Back takes the place of the busy question.
    await act(async () => void router.navigate('/system'));
    await press('Stay');
    await step('three.json', 'ArrowUp');
    await answer();
    expect(order()).toEqual(['one', 'three+two']);
    expect(unsaved()).toBe('1');
    expect(await leaveAsks(router)).toBe(true);
    expect(sent).toEqual([]);
  });
});

describe('an answer that does not say that it was saved', () => {
  test('counts for nothing when the board shows no change', async () => {
    await open();
    await moveBoth();
    ignored = true;
    await save();
    expect(sent).toHaveLength(2);
    expect(document.body.textContent).not.toContain('Saved changes');
    expect(document.body.textContent).toContain("It isn't confirmed that everything was saved");
    expect(unsaved()).toBe('2');
  });

  test('is a success when the board shows the change', async () => {
    await open();
    await moveBoth();
    const patch = apiClient.patch;
    apiClient.patch = (async (url: string, body: unknown) => {
      await patch(url, body);
      return {};
    }) as never;
    await save();
    expect(document.body.textContent).toContain('Saved changes: 2');
    expect(unsaved()).toBeUndefined();
  });

  test.each([
    ['keeps the draft when the board cannot be read either', true],
    ['is not needed when the server said ok, also without a board', false],
  ])('%s', async (_, isEmpty) => {
    await open();
    await moveBoth();
    await press('Save');
    ignored = isEmpty;
    const get = apiClient.get;
    apiClient.get = (async (url: string) => {
      if (sent.length > 0) throw new Error('server gone');
      return get(url);
    }) as never;
    await press('Save changes');
    expect(document.body.textContent!.includes('Saved changes: 2')).toBe(!isEmpty);
    expect(document.body.textContent!.includes("It isn't confirmed that")).toBe(isEmpty);
    expect(unsaved()).toBe(isEmpty ? '2' : undefined);
    expect(order()).toEqual(['one+three+two']);
    apiClient.get = get;
  });

  test('of a write that failed is a success when the board shows it all', async () => {
    await open();
    await step('two.json', 'ArrowUp');
    const patch = apiClient.patch;
    apiClient.patch = (async (url: string, body: unknown) => {
      await patch(url, body);
      throw new Error('connection lost');
    }) as never;
    await save();
    expect(document.body.textContent).toContain('Saved changes: 1');
    expect(document.body.textContent).not.toContain('connection lost');
    expect(unsaved()).toBeUndefined();
  });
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
