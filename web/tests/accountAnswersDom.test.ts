/**
 * What the page makes of the server's answers. The honest ones here are what the Go handlers send
 * (auth_files_crud.go, auth_files_fields.go, quota.go); an empty or contradictory one is no success.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import * as page from './helpers/accountsDom';
import type { Sent, ServerFile } from './helpers/accountsDom';

const { button, field, openAccounts, press, server, toasts, type } = page;
beforeAll(page.setup);
afterEach(page.close);
afterAll(page.dispose);

const file = (n: number, extra: Partial<ServerFile> = {}): ServerFile => ({
  name: `file-${n}.json`,
  type: 'claude',
  auth_index: `a${n}`,
  email: `person${n}@example.com`,
  modtime: '2026-11-10T10:00:00.123456789Z',
  ...extra,
});
/** Answers one write without doing it. */
const say = (method: Sent['method'], path: string, body: unknown) => {
  server.on = (sent) => (sent.method === method && sent.path === path ? body : undefined);
};
const EMPTY: [string, unknown][] = [
  ['an empty body', ''],
  ['an empty object', {}],
];
const bar = () => document.querySelector('[role="toolbar"]')!;
const selectAll = async () => {
  await press(button('More account actions', document));
  await press(page.find('[role="menuitem"]', 'Select accounts'));
  await press(button(/Select all/, bar()));
};
const checked = () =>
  [...document.querySelectorAll('[role="switch"]')].map((el) => el.getAttribute('aria-checked'));
const row = () => document.querySelector<HTMLElement>('[role="switch"]')!;
const listed = () => document.querySelectorAll('[role="switch"]').length;

describe('Disable', () => {
  const REFUSED: [string, unknown][] = [
    ...EMPTY,
    ['an error with status 200', { status: 'error', disabled: false }],
    ['the opposite', { status: 'ok', disabled: false }],
  ];
  for (const [what, body] of REFUSED) {
    test(`with ${what}, in a row and in the batch bar, shows no success`, async () => {
      await openAccounts([file(1), file(2)]);
      say('PATCH', '/credentials/status', body);
      await press(row());
      expect(toasts()).toContain('did not confirm it');
      expect(toasts()).not.toMatch(/failed/i);
      expect(toasts()).not.toContain('disabled "');
      expect(checked()).toEqual(['true', 'true']);
      await selectAll();
      await press(button('Disable', bar()));
      expect(toasts()).toContain('did not confirm this for: file-1.json, file-2.json');
      expect(toasts()).not.toMatch(/failed/i);
      expect(checked()).toEqual(['true', 'true']);
    });
  }

  test("with the server's own answers, shows what it did", async () => {
    await openAccounts([file(1), file(2)]);
    await press(row());
    expect(toasts()).not.toContain('did not confirm');
    // A disabled account goes last.
    expect(checked()).toEqual(['true', 'false']);
    // An API key from the config is answered with more fields.
    server.on = (sent) =>
      sent.method === 'PATCH'
        ? { status: 'ok', disabled: true, via: 'config:excluded-models', excluded_pattern: '*' }
        : undefined;
    await press(row());
    expect(toasts()).not.toContain('did not confirm');
    expect(checked()).toEqual(['false', 'false']);
  });
});

/** Does what one write asks for, and loses the answer. */
const lose = (method: Sent['method'], path: string, act: (body: unknown) => void) => {
  server.on = (sent) => {
    if (sent.method !== method || sent.path !== path) return undefined;
    act(sent.body);
    return Promise.reject(new TypeError('Network Error'));
  };
};

describe('an answer that is lost', () => {
  const names = (body: unknown) => (body as { names?: string[] } | undefined)?.names ?? [];

  test('to a delete: the page looks, and says what is true', async () => {
    await openAccounts([file(1), file(2), file(3), file(4)]);
    lose('DELETE', '/credentials', (body) => {
      server.files = server.files.filter(({ name }) => !names(body).includes(name));
    });
    await press(button(/^Manage pe/));
    await press(button('Delete'));
    await press(button('Confirm'));
    expect(toasts()).toContain('File deleted successfully');
    expect(toasts()).not.toContain('Network Error');
    expect(listed()).toBe(3);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    // Of the next three, one stays.
    page.clear();
    lose('DELETE', '/credentials', (body) => {
      server.files = server.files.filter(({ name }) => name === names(body)[0]);
    });
    await selectAll();
    await press(button('Delete', bar()));
    await press(button('Confirm'));
    expect(toasts()).toMatch(/did not confirm that these were deleted: file-\d.json\./);
    expect(listed()).toBe(1);
  });

  test('to a delete that was not done: it is not called a success, and the row stays', async () => {
    await openAccounts([file(1)]);
    lose('DELETE', '/credentials', () => {});
    await press(button(/^Manage pe/));
    await press(button('Delete'));
    await press(button('Confirm'));
    expect(toasts()).toContain('did not confirm that these were deleted: file-1.json');
    expect(toasts()).not.toContain('success');
    await page.key('Escape');
    await page.settle(20);
    expect(listed()).toBe(1);
  });

  test('to a refresh or a cleared cooldown is not called a failure', async () => {
    const cooldowns = [
      {
        scope: 'credential',
        reason: 'quota',
        retry_at: new Date(Date.now() + 3_600_000).toISOString(),
        remaining_seconds: 3600,
      },
    ];
    await openAccounts([file(1, { cooldowns })]);
    await press(button(/^Manage pe/));
    lose('POST', '/credentials/refresh', () => {});
    await press(button('Refresh OAuth credential'));
    expect(toasts()).toContain('did not confirm it');
    expect(toasts()).not.toMatch(/failed/i);
    page.clear();
    lose('POST', '/routing/cooldown/reset', () => {});
    await press(button('Clear cooldown'));
    await press(button('Clear cooldown'));
    expect(toasts()).toContain('did not confirm it');
    expect(toasts()).not.toContain('Could not');
  });

  test('to a switch, in a row and in the batch bar', async () => {
    await openAccounts([file(1), file(2)]);
    const store = (isDone: boolean) =>
      lose('PATCH', '/credentials/status', (body) => {
        const { name, disabled } = body as { name: string; disabled: boolean };
        if (!isDone) return;
        server.files = server.files.map((f) => (f.name === name ? { ...f, disabled } : f));
      });
    store(false);
    await press(row());
    expect(toasts()).toContain('did not confirm');
    expect(toasts()).not.toMatch(/failed/i);
    expect(checked()).toEqual(['true', 'true']);
    page.clear();
    store(true);
    await press(row());
    expect(toasts()).toContain('disabled');
    expect(toasts()).not.toContain('did not confirm');
    expect(checked()).toEqual(['true', 'false']);
    page.clear();
    await selectAll();
    await press(button('Enable', bar()));
    expect(toasts()).not.toMatch(/failed/i);
    expect(checked()).toEqual(['true', 'true']);
  });
});

describe('Delete', () => {
  for (const [what, body] of [...EMPTY, ['an error', { status: 'error' }] as [string, unknown]]) {
    test(`with ${what}, keeps the account and claims nothing`, async () => {
      await openAccounts([file(1), file(2)]);
      say('DELETE', '/credentials', body);
      await press(button(/^Manage pe/));
      await press(button('Delete'));
      await press(button('Confirm'));
      expect(toasts()).toContain('did not confirm that these were deleted');
      expect(toasts().toLowerCase()).not.toContain('success');
      await page.key('Escape');
      await page.settle(20);
      await selectAll();
      await press(button('Delete', bar()));
      await press(button('Confirm'));
      expect(toasts().toLowerCase()).not.toContain('success');
      expect(listed()).toBe(2);
    });
  }

  test('of one, of many and of all, as the server answers them', async () => {
    await openAccounts([file(1), file(2), file(3), file(4)]);
    await press(button(/^Manage pe/));
    await press(button('Delete'));
    await press(button('Confirm'));
    expect(toasts()).not.toContain('did not confirm');
    expect(listed()).toBe(3);
    // Two go and one is refused: 207 with both lists.
    server.on = ({ method, body }) => {
      if (method !== 'DELETE') return undefined;
      const [first, ...rest] = (body as { names: string[] }).names;
      server.files = server.files.filter(({ name }) => !rest.includes(name));
      return {
        status: 'partial',
        deleted: rest.length,
        files: rest,
        failed: [{ name: first, error: 'in use' }],
      };
    };
    await selectAll();
    await press(button('Delete', bar()));
    await press(button('Confirm'));
    expect(toasts()).not.toContain('did not confirm');
    expect(listed()).toBe(1);
    server.on = ({ method }) => {
      if (method !== 'DELETE') return undefined;
      server.files = [];
      return { status: 'ok', deleted: 1 };
    };
    await press(button('More account actions', document));
    await press(page.find('[role="menuitem"]', 'Delete all accounts…'));
    await press(button('Confirm'));
    expect(toasts()).not.toContain('did not confirm');
    expect(listed()).toBe(0);
  });
});

describe('an upload', () => {
  const choose = async (files: [string, string][]) => {
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, 'files', {
      configurable: true,
      value: files.map(([name, text]) => new File([text], name)),
    });
    await page.act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
    await page.settle();
  };
  /** Takes the files as the server does: each is written, and listed with a new time. */
  const take = (body: unknown, names: string[]) => {
    server.on = ({ method, path }) => {
      if (method !== 'POST' || path !== '/credentials') return undefined;
      server.files = [
        ...server.files.filter(({ name }) => !names.includes(name)),
        ...names.map((name, i) => file(9 - i, { name, modtime: '2026-11-10T10:00:00.123999999Z' })),
      ];
      return body;
    };
  };

  for (const [what, body] of [...EMPTY, ['an error', { status: 'error' }] as [string, unknown]]) {
    test(`with ${what}, new or in place of another, claims nothing`, async () => {
      await openAccounts([file(1)]);
      say('POST', '/credentials', body);
      await choose([['new.json', '{"type":"claude"}']]);
      expect(toasts()).toContain('did not confirm that these were uploaded: new.json');
      await choose([['file-1.json', '{"type":"claude"}']]);
      await press(button('Replace'));
      expect(toasts()).toContain('uploaded: file-1.json');
      expect(toasts().toLowerCase()).not.toContain('success');
    });
  }

  test('whose answer is lost is what the list says', async () => {
    await openAccounts([file(1)]);
    const text = JSON.stringify({ type: 'claude', email: 'new@example.com' });
    for (const isDone of [false, true]) {
      lose('POST', '/credentials', () => {
        if (!isDone) return;
        server.files = [...server.files, file(5, { name: 'new.json' })];
        server.content['new.json'] = JSON.parse(text);
      });
      await choose([['new.json', text]]);
      expect(toasts().includes('uploaded successfully')).toBe(isDone);
      expect(toasts().includes('did not confirm that these were uploaded')).toBe(!isDone);
      expect(toasts()).not.toContain('Network Error');
      page.clear();
    }
  });

  test('is a success once it is there, as the server answers it', async () => {
    await openAccounts([file(1)]);
    take({ status: 'ok' }, ['new.json']);
    await choose([['new.json', '{}']]);
    take({ status: 'ok' }, ['file-1.json']);
    await choose([['file-1.json', '{}']]);
    await press(button('Replace'));
    take({ status: 'ok', uploaded: 2, files: ['b.json', 'c.json'] }, ['b.json', 'c.json']);
    await choose([
      ['b.json', '{}'],
      ['c.json', '{}'],
    ]);
    expect(toasts()).not.toContain('did not confirm');
    expect(toasts()).toContain('(2/2)');
  });

  test('that is not listed under its name counts when the server hands it out', async () => {
    await openAccounts([]);
    server.content['project.json'] = { type: 'plugin', key: 1 };
    say('POST', '/credentials', { status: 'ok' });
    await choose([['project.json', '{ "type": "plugin", "key": 1 }']]);
    expect(toasts()).not.toContain('did not confirm');
  });

  test('of several names only the ones that were refused', async () => {
    await openAccounts([]);
    take(
      {
        status: 'partial',
        uploaded: 1,
        files: ['b.json'],
        failed: [{ name: 'c.json', error: 'invalid auth file' }],
      },
      ['b.json']
    );
    await choose([
      ['b.json', '{}'],
      ['c.json', 'x'],
    ]);
    expect(toasts()).toContain('(1/2)');
    expect(toasts()).toContain('c.json: invalid auth file');
    expect(toasts()).not.toContain('did not confirm');
  });
});

describe("saving an account's settings", () => {
  const open = async () => {
    await openAccounts([file(1)]);
    server.content['file-1.json'] = { type: 'claude' };
    await press(button(/^Manage pe/));
    await press(button(/^Advanced settings/));
    await type(field(/^Prefix/), 'team');
  };
  for (const [what, body] of [...EMPTY, ['an error', { status: 'error' }] as [string, unknown]]) {
    test(`with ${what}, keeps what was typed and claims nothing`, async () => {
      await open();
      say('PATCH', '/credentials/fields', body);
      await press(button('Save'));
      expect(toasts()).toContain('did not confirm it');
      expect(toasts()).not.toMatch(/failed/i);
      expect(field(/^Prefix/).value).toBe('team');
      expect(button('Save').getAttribute('aria-disabled')).toBeNull();
    });
  }
  test("with the server's own answer, is done", async () => {
    await open();
    await press(button('Save'));
    expect(toasts()).not.toContain('did not confirm');
    expect(field(/^Prefix/).value).toBe('');
  });
});

describe('a callback', () => {
  test('with an empty answer is not called submitted, and the sign-in is still checked', async () => {
    await openAccounts([]);
    server.on = ({ path }) => {
      if (path === '/oauth/auth-url') return { url: 'https://auth.example.com/', state: 's1' };
      if (path === '/oauth/callback') return '';
      return path === '/oauth/status' ? { status: 'wait' } : undefined;
    };
    await press(button('Add account', document));
    await press(button('Codex'));
    await type(field('Paste the address you land on'), 'http://localhost/cb?code=a&state=s1');
    await press(button('Submit Callback URL'));
    expect(page.top().textContent).toContain('did not confirm this address');
    expect(page.top().textContent).not.toContain('Callback URL submitted');
    expect(page.top().textContent).toContain('Waiting for authentication');
  });
});
