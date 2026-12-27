/** Manage over the real page: its fields, and what closing it does with a draft. */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import * as page from './helpers/accountsDom';

const { button, field, find, key, openAccounts, press, server, type } = page;
beforeAll(page.setup);
afterEach(page.close);
afterAll(page.dispose);

const CLAUDE = {
  name: 'claude-1a2b-alice@example.com.json',
  type: 'claude',
  auth_index: 'a1',
  email: 'alice@example.com',
};

/** Opens Manage's Advanced settings for the first account. */
async function open(files = [CLAUDE], content: Record<string, unknown> = {}) {
  const router = await openAccounts(files);
  server.content[CLAUDE.name] = { type: 'claude', email: CLAUDE.email, ...content };
  await press(button(/^Manage a/));
  await press(button(/^Advanced settings/));
  return router;
}
const advanced = (content?: Record<string, unknown>) => open([CLAUDE], content);
const described = (el: Element) =>
  (el.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ');

describe('a field with an error', () => {
  test('locked headers still say how to unlock them', async () => {
    await advanced();
    await type(field(/headers/i), '{"owner":"alice@example.com"');
    const headers = field(/headers/i);
    expect(headers.readOnly).toBe(true);
    expect(headers.value).not.toContain('alice');
    expect(described(headers)).toContain('Custom headers must be valid JSON.');
    expect(described(headers)).toContain('Turn on Show emails in the sidebar to edit it.');
  });

  test('a wrong weight keeps the explanation and its link', async () => {
    await advanced();
    await type(field(/weight/i), '1000001');
    expect(described(field(/weight/i))).toContain('Values at or below 0 exclude this credential');
    expect(find('a', 'weighted round robin').getAttribute('href')).toBe(
      '/config?field=routingStrategy'
    );
  });
});

describe('settings that somebody else has changed since Manage read them', () => {
  const OLD = { prefix: 'old', note: 'mine', priority: 3, headers: { 'X-One': '1', 'X-Two': '2' } };
  const store = (content: Record<string, unknown>) => {
    server.content[CLAUDE.name] = { type: 'claude', email: CLAUDE.email, ...content };
  };
  const shown = () =>
    [...document.querySelectorAll('.pg-callout')].map((el) => el.textContent).join(' ');

  test('are shown before a save replaces them, and nothing else goes along', async () => {
    await advanced(OLD);
    await type(field(/^Prefix/), 'typed');
    await type(field(/headers/i), '{"X-One":"typed","X-Two":"2"}');
    // The note is only somebody else's change, so it is neither shown nor sent.
    store({ ...OLD, prefix: 'of dana', note: 'theirs', headers: { 'X-Two': 'two' } });
    await press(button('Save'));
    expect(server.writes()).toEqual([]);
    expect(page.toasts()).toContain('nothing was saved');
    expect(shown()).toContain('Saving replaces what they saved: prefix: of dana');
    expect(shown()).toContain('headers.X-One: —');
    expect(shown()).not.toContain('X-Two');
    expect(shown()).not.toContain('note');
    expect(field(/^Prefix/).value).toBe('typed');
    await press(button('Save'));
    expect(server.writes().map(({ body }) => body)).toEqual([
      { name: CLAUDE.name, prefix: 'typed', headers: { 'X-One': 'typed' } },
    ]);
  });

  test('to an explicit off are shown, because without a value the general setting counts', async () => {
    await advanced(OLD);
    await press(field(/^Disable exponential cooldown/));
    store({ ...OLD, disable_cooling: false });
    await press(button('Save'));
    expect(server.writes()).toEqual([]);
    expect(shown()).toContain('Saving replaces what they saved: disable_cooling: false');
    await press(button('Save'));
    expect(server.writes().map(({ body }) => body)).toEqual([
      { name: CLAUDE.name, disable_cooling: true },
    ]);
  });

  test('to the same value are no reason to ask, and neither are other fields', async () => {
    await advanced(OLD);
    await type(field(/^Priority/), '7');
    store({ ...OLD, prefix: 'theirs', priority: 7 });
    await press(button('Save'));
    expect(server.writes().map(({ body }) => body)).toEqual([{ name: CLAUDE.name, priority: 7 }]);
  });

  test('in another order, or gone because this page cleared them, are nobody else’s', async () => {
    const alias = { name: 'upstream', alias: 'public' };
    await advanced({ ...OLD, weight: 5, model_aliases: [alias] });
    await type(field(/weight/i), '');
    await type(field(/^Priority/), '');
    await type(field(/^Prefix/), '');
    await type(find('input', 'Alias') as HTMLInputElement, 'other');
    // The save arrived, but its answer did not. The server sorts the fields as it writes them.
    server.on = ({ method }) => {
      if (method !== 'PATCH') return undefined;
      store({
        note: 'mine',
        headers: OLD.headers,
        model_aliases: [{ alias: 'public', name: 'upstream' }],
      });
      return Promise.reject(new TypeError('Network Error'));
    };
    await press(button('Save'));
    page.clear();
    server.on = undefined;
    await press(button('Save'));
    expect(shown()).not.toContain('Somebody else');
    expect(server.writes()).toHaveLength(2);
  });

  test('that cannot be read stop the save, and what was typed stays', async () => {
    await advanced(OLD);
    await type(field(/^Prefix/), 'typed');
    server.on = ({ path }) =>
      path === '/credentials/download' ? Promise.reject(new TypeError('Network Error')) : undefined;
    await press(button('Save'));
    expect(server.writes()).toEqual([]);
    expect(page.toasts()).toContain('Network Error');
    expect(field(/^Prefix/).value).toBe('typed');
  });

  test('a save whose answer is lost is not called a failure or a success', async () => {
    await advanced(OLD);
    await type(field(/^Prefix/), 'typed');
    server.on = ({ method }) =>
      method === 'PATCH' ? Promise.reject(new TypeError('Network Error')) : undefined;
    await press(button('Save'));
    expect(page.toasts()).toContain('did not confirm it');
    expect(page.toasts()).not.toMatch(/failed/i);
    expect(field(/^Prefix/).value).toBe('typed');
  });
});

describe('closing Manage with a draft', () => {
  const ways: [string, () => Promise<void>][] = [
    ['Escape', () => key('Escape')],
    ['the close button', () => press(button('Close'))],
    ['Cancel', () => press(button('Cancel'))],
  ];
  for (const [name, close] of ways) {
    test(`${name} asks first, and keeping it keeps what was typed`, async () => {
      await advanced();
      await type(field(/^Prefix/), 'team');
      await close();
      expect(page.top().textContent).toContain('Discard unsaved changes?');
      await press(button('Keep editing'));
      expect(field(/^Prefix/).value).toBe('team');
      await close();
      await press(button('Discard changes'));
      await page.settle(20);
      expect(document.querySelector('[role="dialog"]')).toBeNull();
      expect(server.writes()).toEqual([]);
    });
  }
});

describe('the credential policy', () => {
  const policy = {
    model_aliases: [{ name: 'upstream', alias: 'public' }],
    request_scoped_errors: [
      { status: 429, match: ['quota'], action: 'continue' },
      { status: 503, match: ['busy'], action: 'stop' },
    ],
  };
  const alias = () => find('input', 'Alias') as HTMLInputElement;
  const rules = () => document.querySelectorAll('[role="group"][aria-labelledby]').length;

  test('every label and description names one element that is there', async () => {
    await advanced(policy);
    const ids = [...document.querySelectorAll('[id]')].map((el) => el.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const attribute of ['for', 'aria-labelledby', 'aria-describedby'])
      for (const el of document.querySelectorAll(`[${attribute}]`))
        for (const id of el.getAttribute(attribute)!.split(' ')) expect(ids).toContain(id);
    expect(alias().required).toBe(true);
    expect(alias().value).toBe('public');
    expect(rules()).toBe(2);
  });

  test('hides an address in every field, says how to unlock it, and saves the real one', async () => {
    const address = 'alice@example.com';
    await advanced({
      model_aliases: [{ name: address, alias: `for ${address}`, 'display-name': address }],
      request_scoped_errors: [
        { status: 429, match: [address], 'match-regexr': [`^${address}$`], action: 'stop' },
      ],
    });
    await press(button('Expand'));
    const values = () =>
      [...document.querySelectorAll<HTMLInputElement>('input, textarea')].map((el) => el.value);
    const locked = () =>
      [...document.querySelectorAll<HTMLInputElement>('input, textarea')].filter(
        (el) => el.value.includes('a•••e@') && !el.value.startsWith('{')
      );
    expect(values().join(' ') + document.body.innerHTML).not.toContain('alice');
    expect(locked()).toHaveLength(5);
    for (const el of locked()) {
      expect(el.readOnly).toBe(true);
      expect(described(el)).toContain('Turn on Show emails');
    }
    await type(field(/^Prefix/), 'team');
    await press(button('Add model'));
    const [, name] = document.querySelectorAll<HTMLInputElement>('[aria-label="Model name"]');
    const [, alias] = document.querySelectorAll<HTMLInputElement>('[aria-label="Alias"]');
    await type(name, 'm');
    await type(alias, 'n');
    await press(button('Save'));
    expect((server.writes()[0].body as { model_aliases: unknown[] }).model_aliases[0]).toEqual({
      name: address,
      alias: `for ${address}`,
      'display-name': address,
    });
  });

  test('nothing in it changes while a save runs', async () => {
    await advanced(policy);
    await type(field(/^Prefix/), 'team');
    let release = (_: unknown) => {};
    server.on = ({ method }) =>
      method === 'PATCH' ? new Promise((resolve) => (release = resolve)) : undefined;
    await press(button('Save'));
    for (const name of ['Add rule', 'Add model', 'Remove model']) await press(button(name));
    for (const control of [alias(), field(/^Prefix/), field(/^Status code/)]) {
      expect(control.readOnly || control.disabled).toBe(true);
    }
    expect(rules()).toBe(2);
    expect(alias().value).toBe('public');
    await press(button('Save'));
    expect(server.writes()).toHaveLength(1);
    release({ status: 'ok' });
    await page.settle();
  });
});

describe('the page on a phone', () => {
  const viewport = (width: number) =>
    (window as unknown as { happyDOM: { setViewport: (v: object) => void } }).happyDOM.setViewport({
      width,
    });

  test('Refresh all is in the menu, and Add account stays in view', async () => {
    viewport(390);
    try {
      await openAccounts([CLAUDE]);
      expect(() => button('Refresh all')).toThrow();
      expect(button('Add account').textContent).toBe('Add');
      await press(button('More account actions'));
      const items = [...document.querySelectorAll('[role="menuitem"]')].map((el) => el.textContent);
      expect(items[0]).toBe('Refresh all');
      expect(items).toContain('Refresh all credentials');
      await key('Escape');
    } finally {
      viewport(1024);
    }
  });
});

describe("Manage's draft", () => {
  const OTHER = {
    ...CLAUDE,
    name: 'codex-9f-bob@example.com.json',
    type: 'codex',
    auth_index: 'c1',
  };
  const asks = () => page.top().textContent?.includes('Discard unsaved changes?') ?? false;
  const leaves = () => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return !event.defaultPrevented;
  };

  test('Back asks, and keeping it stays on the page with what was typed', async () => {
    const router = await open();
    await type(field(/^Prefix/), 'team');
    expect(leaves()).toBe(false);
    await page.act(async () => router.navigate(-1));
    await page.settle();
    expect(asks()).toBe(true);
    await press(button('Keep editing'));
    expect(router.state.location.pathname).toBe('/accounts');
    expect(field(/^Prefix/).value).toBe('team');
    await page.act(async () => router.navigate(-1));
    await page.settle();
    await press(button('Discard changes'));
    expect(router.state.location.pathname).toBe('/system');
  });

  test('without one, Back and closing ask nothing', async () => {
    const router = await open();
    expect(leaves()).toBe(true);
    await page.act(async () => router.navigate(-1));
    await page.settle();
    expect(router.state.location.pathname).toBe('/system');
  });

  for (const [what, label, text] of [
    ['a weight that is too high', /weight/i, '1000001'],
    ['a priority that is no number', /^Priority/, 'high'],
    ['headers that are not JSON', /headers/i, '{"a"'],
  ] as const) {
    test(`Escape asks after ${what}`, async () => {
      await open();
      await type(field(label), text);
      await key('Escape');
      expect(asks()).toBe(true);
      await press(button('Keep editing'));
      expect(field(label).value).toBe(text);
      expect(button('Save').getAttribute('aria-disabled')).toBe('true');
    });
  }

  test('the link to the routing settings asks once', async () => {
    const router = await open();
    await type(field(/^Prefix/), 'team');
    await press(find('a', 'weighted round robin'));
    expect(asks()).toBe(true);
    await press(button('Discard changes'));
    expect(router.state.location.pathname).toBe('/config');
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  });

  test("a link to another account's Manage asks before it takes the draft's place", async () => {
    const router = await open([CLAUDE, OTHER]);
    await type(field(/^Prefix/), 'team');
    await page.act(async () => router.navigate('/accounts?manage=c1'));
    await page.settle();
    expect(asks()).toBe(true);
    await press(button('Keep editing'));
    expect(field(/^Prefix/).value).toBe('team');
  });

  test('stays while the account is gone, can be copied, and can be saved once it is back', async () => {
    await open([CLAUDE, OTHER]);
    await type(field(/^Prefix/), 'team');
    server.files = [OTHER];
    await page.refresh();
    expect(page.top().textContent).toContain('can be saved only if the account comes back');
    expect(field(/^Prefix/).value).toBe('team');
    for (const name of ['Save', 'Delete', 'Refresh OAuth credential'])
      expect(button(name).getAttribute('aria-disabled')).toBe('true');
    expect(button('Copy').getAttribute('aria-disabled')).toBeNull();
    await press(button('Save'));
    expect(server.writes()).toEqual([]);
    server.files = [CLAUDE, OTHER];
    await page.refresh();
    expect(page.top().textContent).not.toContain('can be saved only if the account comes back');
    await press(button('Save'));
    expect(server.writes().map((w) => w.body)).toEqual([{ name: CLAUDE.name, prefix: 'team' }]);
  });

  test("is not offered to an account that took the first one's place", async () => {
    await open();
    await type(field(/^Prefix/), 'team');
    server.files = [{ ...CLAUDE, email: 'bob@example.com' }];
    await page.refresh();
    expect(page.top().textContent).toContain('can be saved only if the account comes back');
    expect(button('Save').getAttribute('aria-disabled')).toBe('true');
    await key('Escape');
    await press(button('Discard changes'));
    await page.settle(20);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  test('without one, Manage closes when the account goes', async () => {
    await open([CLAUDE, OTHER]);
    server.files = [OTHER];
    await page.refresh();
    await page.settle(20);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  test('Delete asks about the draft first, and then about the account', async () => {
    await open();
    await type(field(/^Prefix/), 'team');
    await press(button('Delete'));
    expect(asks()).toBe(true);
    await press(button('Discard changes'));
    expect(page.top().textContent).toContain('Are you sure you want to delete');
    expect(server.writes()).toEqual([]);
    await press(button('Confirm'));
    expect(server.writes()).toHaveLength(1);
  });
});
