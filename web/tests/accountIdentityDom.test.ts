/**
 * An action on an account goes only to the account that the question or the row named. Each case
 * lets another account's file take the name between the question, or the press, and the request.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import * as page from './helpers/accountsDom';
import type { ServerFile } from './helpers/accountsDom';

const { button, field, openAccounts, press, server, toasts, top, type } = page;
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
/** What can take a name over: another provider, another index, or another address inside. */
const REPLACED: [string, Partial<ServerFile>][] = [
  ['another provider', { type: 'codex', auth_index: 'c1' }],
  ['another index', { auth_index: 'zz' }],
  ['another address under the same index', { email: 'somebody-else@example.com' }],
  ['another ID with the same address', { account: 'another-organization' }],
];
const replaceFirst = (extra: Partial<ServerFile>) => {
  server.files = server.files.map((f, i) => (i === 0 ? { ...f, ...extra } : f));
};
const select = async (...names: RegExp[]) => {
  await press(button('More account actions', document));
  await press(page.find('[role="menuitem"]', 'Select accounts'));
  for (const name of names) await press(page.find('input[type="checkbox"]', name, document));
};
const bar = () => document.querySelector('[role="toolbar"]')!;
const toggles = () => [
  ...document.querySelectorAll<HTMLElement>('main [role="switch"], [role="switch"]'),
];
const settings = async () => {
  await press(button(/^Manage pe/));
  await press(button(/^Advanced settings/));
};

for (const [what, extra] of REPLACED) {
  describe(`when the file holds ${what}`, () => {
    test('Delete in Manage sends nothing', async () => {
      await openAccounts([file(1), file(2)]);
      await press(button(/^Manage pe/));
      await press(button('Delete'));
      replaceFirst(extra);
      await press(button('Confirm'));
      expect(server.writes()).toEqual([]);
      expect(toasts()).toContain('nothing was sent');
    });

    test('Delete in the batch bar sends nothing and keeps the ones left selected', async () => {
      await openAccounts([file(1), file(2)]);
      await select(/^Select /);
      await press(button(/Select all/, bar()));
      await press(button('Delete', bar()));
      replaceFirst(extra);
      await press(button('Confirm'));
      expect(server.writes()).toEqual([]);
      expect(toasts()).toContain('nothing was sent');
      await page.settle(20);
      expect(bar().textContent).toContain('1 selected');
      await press(button('Delete', bar()));
      expect(top().textContent).toContain('1 Claude');
      await press(button('Confirm'));
      expect(server.writes().map((w) => w.body)).toEqual([{ names: ['file-2.json'] }]);
    });

    test('the switch in a row sends nothing, shows the account as it is, and says so', async () => {
      await openAccounts([file(1), file(2)]);
      replaceFirst({ ...extra, disabled: true });
      await press(toggles()[0]);
      expect(server.writes()).toEqual([]);
      expect(toasts()).toContain('nothing was sent');
    });

    test('Disable in the batch bar sends nothing for any of them', async () => {
      await openAccounts([file(1), file(2)]);
      await select(/^Select /);
      await press(button(/Select all/, bar()));
      replaceFirst(extra);
      await press(button('Disable', bar()));
      expect(server.writes()).toEqual([]);
      expect(toasts()).toContain('nothing was sent');
      expect(toggles().every((el) => el.getAttribute('aria-checked') === 'true')).toBe(true);
    });

    test('a saved priority sends nothing and keeps what was typed', async () => {
      await openAccounts([file(1)]);
      server.content['file-1.json'] = { type: 'claude' };
      await settings();
      await type(field(/^Priority/), '7');
      replaceFirst(extra);
      await press(button('Save'));
      expect(server.writes()).toEqual([]);
      expect(toasts()).toContain('nothing was sent');
    });

    test('Refresh OAuth credential sends nothing', async () => {
      await openAccounts([file(1)]);
      await press(button(/^Manage pe/));
      replaceFirst(extra);
      await press(button('Refresh OAuth credential'));
      expect(server.writes()).toEqual([]);
      expect(toasts()).toContain('nothing was sent');
    });
  });
}

describe('an account that is still the one named', () => {
  test('is changed with one request, after one look at the list', async () => {
    await openAccounts([file(1), file(2)]);
    server.sent = [];
    await press(toggles()[0]);
    expect(server.sent.map(({ method, path }) => `${method} ${path}`)).toEqual([
      'GET /credentials',
      'PATCH /credentials/status',
    ]);
    expect(server.writes()[0].body).toEqual({
      name: 'file-1.json',
      disabled: true,
      auth_index: 'a1',
    });
  });

  test('a list that cannot be read sends nothing and puts the switches back', async () => {
    await openAccounts([file(1), file(2)]);
    await select(/^Select /);
    await press(button(/Select all/, bar()));
    server.on = ({ method, path }) => {
      if (method === 'GET' && path === '/credentials') throw new Error('database is locked');
    };
    await press(button('Disable', bar()));
    await press(toggles()[0]);
    expect(server.writes()).toEqual([]);
    expect(toasts()).toContain('database is locked');
    expect(toggles().every((el) => el.getAttribute('aria-checked') === 'true')).toBe(true);
  });
});

describe('the selection', () => {
  test('drops a name that another account has taken', async () => {
    await openAccounts([file(1), file(2)]);
    await select(/^Select /);
    await press(button(/Select all/, bar()));
    expect(bar().textContent).toContain('2 selected');
    replaceFirst({ type: 'codex', auth_index: 'c1' });
    await page.refresh();
    expect(bar().textContent).toContain('1 selected');
  });
});

describe('deleting every account of a kind', () => {
  test('sends nothing when the accounts it is about have changed', async () => {
    await openAccounts([file(1, { disabled: true }), file(2)]);
    await press(button('More account actions'));
    await press(page.find('[role="menuitem"]', 'Delete disabled accounts…'));
    server.files = server.files.map((f) => ({ ...f, disabled: true }));
    await press(button('Confirm'));
    expect(server.writes()).toEqual([]);
    expect(toasts()).toContain('nothing was sent');
  });
});

describe('an upload', () => {
  const choose = async (...names: string[]) => {
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, 'files', {
      configurable: true,
      value: names.map((name) => new File(['{}'], name, { type: 'application/json' })),
    });
    await page.act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
    await page.settle();
  };

  test('that replaces an account hides the address in its question', async () => {
    await openAccounts([file(1)]);
    await choose('file-1.json');
    hidesAddress();
  });

  test('of a new name is sent at once', async () => {
    await openAccounts([file(1)]);
    await choose('new.json');
    expect(server.writes()).toHaveLength(1);
  });

  test('that replaces an account names it first, and Cancel sends nothing', async () => {
    await openAccounts([file(1)]);
    await choose('file-1.json');
    expect(server.writes()).toEqual([]);
    expect(top().textContent).toContain('Claude · pe•••1@e•••.com');
    await press(button('Cancel'));
    expect(server.writes()).toEqual([]);
    await choose('file-1.json');
    await press(button('Replace'));
    expect(server.writes()).toHaveLength(1);
  });

  test('sends nothing when the name has gone to another account since', async () => {
    await openAccounts([file(1)]);
    await choose('file-1.json');
    replaceFirst({ type: 'codex', auth_index: 'c1' });
    await press(button('Replace'));
    expect(server.writes()).toEqual([]);
    expect(toasts()).toContain('nothing was sent');
    await page.settle(20);
    await choose('file-1.json');
    expect(top().textContent).toContain('Codex · ');
    await press(button('Replace'));
    expect(server.writes()).toHaveLength(1);
  });
});

/** The question names the account, as the page shows it while emails are hidden. */
function hidesAddress() {
  const question = document.querySelector('[role="alertdialog"]')!;
  expect(question.textContent).toContain('Claude · pe•••1@e•••.com');
  expect(question.outerHTML).not.toContain('person1@example.com');
}

describe('a question', () => {
  test('about a delete hides the address', async () => {
    await openAccounts([file(1)]);
    await press(button(/^Manage pe/));
    await press(button('Delete'));
    hidesAddress();
  });

  test('goes with its page, and nothing is sent', async () => {
    const router = await openAccounts([file(1)]);
    await press(button(/^Manage pe/));
    await press(button('Delete'));
    await page.act(async () => router.navigate(-1));
    await page.settle(20);
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    expect(server.writes()).toEqual([]);
  });
});
