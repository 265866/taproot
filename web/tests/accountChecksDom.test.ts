/**
 * What the read right before a change says, and what it may still do: a name counts as taken the
 * way the server stores it, an answer without its list says nothing, and a page that was left
 * asks and sends nothing any more.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import * as page from './helpers/accountsDom';
import type { ServerFile } from './helpers/accountsDom';

const { button, field, find, key, openAccounts, press, server, settle, toasts, top, type } = page;
beforeAll(page.setup);
afterEach(page.close);
afterAll(page.dispose);

const file = (n: number, extra: Partial<ServerFile> = {}): ServerFile => ({
  name: `file-${n}.json`,
  type: 'claude',
  auth_index: `a${n}`,
  email: `person${n}@example.com`,
  ...extra,
});
const choose = async (...names: string[]) => {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  const files = names.map((name) => {
    const chosen = new File(['{}'], 'x.json', { type: 'application/json' });
    Object.defineProperty(chosen, 'name', { value: name });
    return chosen;
  });
  Object.defineProperty(input, 'files', { configurable: true, value: files });
  await page.act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
  await settle();
};
const questions = () => document.querySelectorAll('[role="alertdialog"]').length;
const rows = () => document.querySelectorAll('[role="switch"]').length;
const bar = () => document.querySelector('[role="toolbar"]')!;
const select = async () => {
  await press(button('More account actions', document));
  await press(find('[role="menuitem"]', 'Select accounts'));
  await press(button(/Select all/, bar()));
};
const isList = ({ method, path }: page.Sent) => method === 'GET' && path === '/credentials';

describe('an upload under a name that the server takes for one that is there', () => {
  for (const name of [
    ' file-1.json',
    '\u00a0file-1.json',
    'FILE-1.json',
    'dir/file-1.json',
    'C:\\dir\\file-1.json',
  ]) {
    test(`${JSON.stringify(name)} asks first`, async () => {
      await openAccounts([file(1), file(2)]);
      await choose(name);
      expect(server.writes()).toEqual([]);
      expect(questions()).toBe(1);
      expect(top().textContent).toContain('pe•••1@e•••.com');
      await press(button('Cancel'));
      expect(server.writes()).toEqual([]);
    });
  }

  test('asks when two files of one upload may become one', async () => {
    await openAccounts([file(1)]);
    await choose('new.json', ' new.json', 'else.json');
    expect(server.writes()).toEqual([]);
    expect(top().textContent).toContain('may keep only one of these files');
    expect(top().textContent).not.toContain('else.json');
    await press(button('Confirm'));
    expect(server.writes()).toHaveLength(1);
  });

  test('other names ask nothing', async () => {
    await openAccounts([file(1)]);
    await choose('file-10.json', 'file-1 (1).json');
    expect(questions()).toBe(0);
    expect(server.writes()).toHaveLength(1);
  });
});

const EMPTY: [string, unknown][] = [
  ['{}', {}],
  ['an empty body', ''],
  ['a list that is null', { observed_at: '2026-11-10T12:00:00Z', files: null }],
  ['a time without a list', { observed_at: '2026-11-10T12:00:00Z' }],
  ['a list without its time', { files: [] }],
];
for (const [what, body] of EMPTY) {
  describe(`${what} in place of the accounts`, () => {
    const noList = () => {
      server.on = (sent) => (isList(sent) ? body : undefined);
    };
    test('does not empty the page', async () => {
      await openAccounts([file(1), file(2)]);
      noList();
      await page.refresh();
      expect(rows()).toBe(2);
      expect(document.body.textContent).toContain('without the list of accounts');
    });

    test('sends no upload, delete or change', async () => {
      await openAccounts([file(1), file(2)]);
      noList();
      await choose('file-1.json');
      expect(questions()).toBe(0);
      await press(find('[role="switch"]', /pe•••1/, document));
      await press(button(/^Manage pe•••1/));
      await press(button('Delete'));
      await press(button('Confirm'));
      expect(server.writes()).toEqual([]);
      expect(rows()).toBe(3); // and the one in Manage
      expect(toasts()).toContain('without the list of accounts');
    });

    test('does not confirm a delete', async () => {
      await openAccounts([file(1), file(2)]);
      let reads = 0;
      server.on = (sent) => (isList(sent) && ++reads > 1 ? body : undefined);
      await press(button(/^Manage pe•••1/));
      await press(button('Delete'));
      await press(button('Confirm'));
      expect(server.writes()).toHaveLength(1);
      expect(toasts()).toContain('did not confirm that these were deleted');
      expect(toasts()).not.toContain('successfully');
      expect(find('[role="switch"]', /pe•••2/, document)).toBeDefined();
    });
  });
}

test('the last account can be deleted: its empty list has a time', async () => {
  await openAccounts([file(1)]);
  await press(button(/^Manage pe/));
  await press(button('Delete'));
  await press(button('Confirm'));
  await settle(20);
  expect(toasts()).toContain('File deleted successfully');
  expect(rows()).toBe(0);
});

describe('a check that ends after its page was left', () => {
  /** Holds the next read of the list; the returned function lets it answer. */
  const holdRead = () => {
    let answer = () => {};
    server.on = (sent) =>
      isList(sent)
        ? new Promise((resolve) => {
            answer = () => resolve({ observed_at: '2026-11-10T12:00:00Z', files: server.files });
          })
        : undefined;
    return () => answer();
  };
  const manage = async (name: RegExp | string) => {
    await press(button(/^Manage pe•••1/));
    return button(name);
  };
  const STARTS: [string, () => Promise<() => Promise<void>>][] = [
    ['an upload of a taken name', async () => () => choose('file-1.json')],
    ['an upload of a new name', async () => () => choose('new.json')],
    [
      'the switch',
      async () => {
        const toggle = find('[role="switch"]', /pe•••1/, document);
        return () => press(toggle);
      },
    ],
    [
      'Refresh OAuth credential',
      async () => {
        const refresh = await manage('Refresh OAuth credential');
        return () => press(refresh);
      },
    ],
    [
      'Delete',
      async () => {
        await press(await manage('Delete'));
        const confirm = button('Confirm');
        return () => press(confirm);
      },
    ],
    [
      'Disable in the batch bar',
      async () => {
        await select();
        const disable = button('Disable', bar());
        return () => press(disable);
      },
    ],
    [
      'Delete in the batch bar',
      async () => {
        await select();
        await press(button('Delete', bar()));
        const confirm = button('Confirm');
        return () => press(confirm);
      },
    ],
    [
      'Download in the batch bar',
      async () => {
        await select();
        const download = button(/Download$/, bar());
        return () => press(download);
      },
    ],
  ];
  for (const [what, ready] of STARTS) {
    test(`${what} opens and sends nothing`, async () => {
      const router = await openAccounts([file(1), file(2)]);
      const start = await ready();
      const answer = holdRead();
      await start();
      await page.act(async () => router.navigate(-1));
      await settle(20);
      expect(router.state.location.pathname).toBe('/system');
      server.sent = [];
      await page.act(async () => answer());
      await settle(20);
      expect(server.sent).toEqual([]);
      expect(questions()).toBe(0);
      expect(toasts()).toContain('You left the page');
    });
  }

  test('a save whose settings were discarded sends nothing', async () => {
    const router = await openAccounts([file(1)]);
    await press(button(/^Manage pe/));
    await press(button(/^Advanced settings/));
    await type(field(/^Prefix/), 'team');
    const answer = holdRead();
    await press(button('Save'));
    await page.act(async () => router.navigate(-1));
    await settle();
    await press(button('Discard changes'));
    await settle(20);
    expect(router.state.location.pathname).toBe('/system');
    await page.act(async () => answer());
    await settle(20);
    expect(server.writes()).toEqual([]);
    expect(questions()).toBe(0);
  });
});

describe('a draft and a link to Manage', () => {
  const open = async () => {
    const router = await openAccounts([file(1), file(2)]);
    server.content = { 'file-1.json': { type: 'claude' }, 'file-2.json': { type: 'claude' } };
    await press(button(/^Manage pe•••1/));
    await press(button(/^Advanced settings/));
    await type(field(/^Prefix/), 'team');
    return router;
  };
  const go = async (router: Awaited<ReturnType<typeof open>>, to: string | number) => {
    await page.act(async () => router.navigate(to as string));
    await settle();
  };
  /** Whether leaving the app would ask. */
  const guards = () => {
    const leave = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leave);
    return leave.defaultPrevented;
  };

  test('Discard opens the other account, and the draft is gone', async () => {
    const router = await open();
    await go(router, '/accounts?manage=a2');
    await press(button('Discard changes'));
    await settle(20);
    expect(top().textContent).toContain('file-2.json');
    expect(field(/^Prefix/).value).toBe('');
    expect(guards()).toBe(false);
    await key('Escape');
    await settle(20);
    expect(questions()).toBe(0);
    // Nor does it wait in the first account.
    await press(button(/^Manage pe•••1/));
    expect(field(/^Prefix/).value).toBe('');
    expect(server.writes()).toEqual([]);
  });

  test('Keep editing, and then Discard for the same link', async () => {
    const router = await open();
    await go(router, '/accounts?manage=a2');
    await press(button('Keep editing'));
    expect(field(/^Prefix/).value).toBe('team');
    await go(router, '/accounts?manage=a2');
    await press(button('Discard changes'));
    await settle(20);
    expect(top().textContent).toContain('file-2.json');
    expect(guards()).toBe(false);
  });

  test('a link to the same account asks nothing and keeps the draft', async () => {
    const router = await open();
    await go(router, '/accounts?manage=a1');
    expect(questions()).toBe(0);
    expect(field(/^Prefix/).value).toBe('team');
    expect(router.state.location.search).toBe('');
  });

  test('a link to an account that is gone closes Manage', async () => {
    const router = await open();
    await go(router, '/accounts?manage=nobody');
    await press(button('Discard changes'));
    await settle(20);
    expect(document.querySelectorAll('[role="dialog"]').length).toBe(0);
    expect(guards()).toBe(false);
  });

  test('a link to the account that took the place of the first opens that one', async () => {
    const router = await open();
    server.files = [file(1, { email: 'zoe@example.com' }), file(2)];
    await page.refresh();
    await go(router, '/accounts?manage=a1');
    expect(questions()).toBe(1);
    await press(button('Discard changes'));
    await settle(20);
    expect(top().textContent).not.toContain('can be saved only if');
    expect(field(/^Prefix/).value).toBe('');
    expect(guards()).toBe(false);
  });

  test('deleting after Discard, and then Cancel, does not bring it back', async () => {
    await open();
    await press(button('Delete'));
    await press(button('Discard changes'));
    await press(button('Cancel'));
    await settle(20);
    expect(field(/^Prefix/).value).toBe('');
    expect(guards()).toBe(false);
  });

  test('a save that ends while leaving is being asked about goes there', async () => {
    const router = await open();
    let answer = () => {};
    server.on = ({ method }) =>
      method === 'PATCH'
        ? new Promise((resolve) => (answer = () => resolve({ status: 'ok' })))
        : undefined;
    await press(button('Save'));
    await go(router, -1);
    expect(questions()).toBe(1);
    await page.act(async () => answer());
    await settle(20);
    expect(questions()).toBe(0);
    expect(router.state.location.pathname).toBe('/system');
    expect(server.writes()).toHaveLength(1);
  });

  test('a save that fails while leaving is being asked about keeps the question', async () => {
    const router = await open();
    let answer = () => {};
    server.on = ({ method }) =>
      method === 'PATCH' ? new Promise((resolve) => (answer = () => resolve({}))) : undefined;
    await press(button('Save'));
    await go(router, -1);
    await page.act(async () => answer());
    await settle(20);
    expect(questions()).toBe(1);
    await press(button('Keep editing'));
    expect(field(/^Prefix/).value).toBe('team');
  });
});
