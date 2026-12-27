/**
 * Another account's file takes the name, the provider and the index of one on screen, and taproot's
 * own accounts still name the old one. The first press is refused; from then on the row is the new
 * account's, and no press reaches an account whose name was not on screen.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import * as page from './helpers/accountsDom';
import type { ServerFile } from './helpers/accountsDom';

const { button, field, find, openAccounts, press, server, settle, toasts, top, type } = page;
const { usePrivacyStore } = await import('@/stores/usePrivacyStore');
beforeAll(page.setup);
afterEach(page.close);
afterAll(page.dispose);

const ALICE: ServerFile = {
  name: 'file0.json',
  type: 'claude',
  auth_index: '101',
  email: 'alice@example.com',
};
const BOB = { ...ALICE, email: 'bob@example.com' };
const OTHER: ServerFile = { ...ALICE, name: 'other.json', auth_index: '102', email: 'other@x.org' };
const account = ({ auth_index, type: provider, email }: ServerFile) => ({
  authIndex: auth_index,
  provider,
  label: email,
  email,
  plan: 'max',
  disabled: false,
  lastSeen: null,
  removed: false,
});

beforeEach(async () => {
  server.quota = [account(ALICE), account(OTHER)];
  server.windows = [];
});
const open = async (extra: Partial<ServerFile> = {}) => {
  await openAccounts([{ ...ALICE, ...extra }, OTHER], '/accounts', true);
  await page.act(async () => usePrivacyStore.setState({ showEmails: true }));
  await settle();
};
const bobMovesIn = (extra: Partial<ServerFile> = {}) => {
  server.files = [{ ...BOB, ...extra }, OTHER];
};
/** The row's own controls, whatever dialog is open. */
const enable = (name: string) => find('[role="switch"]', `Enable ${name}`, document);
const manage = (name: string) => button(`Manage ${name}`, document);
const bar = () => document.querySelector('[role="toolbar"]')!;
const select = async (name: RegExp) => {
  await press(button('More account actions', document));
  await press(find('[role="menuitem"]', 'Select accounts'));
  await press(find('input[type="checkbox"]', name, document));
};
const twice = async (el: HTMLElement) => {
  await page.act(async () => {
    el.click();
    el.click();
  });
  await settle(20);
};
const locked = (el: Element) => el.getAttribute('aria-disabled') === 'true';

/** Each action, up to the press that sends it. */
const ACTIONS: [string, () => Promise<HTMLElement>, Partial<ServerFile>?][] = [
  ['Disable in the row', async () => enable('alice@example.com')],
  ['Enable in the row', async () => enable('alice@example.com'), { disabled: true }],
  [
    'the switch in Manage',
    async () => {
      await press(manage('alice@example.com'));
      return find('[role="switch"]', 'Enabled');
    },
  ],
  [
    'Refresh in Manage',
    async () => {
      await press(manage('alice@example.com'));
      return button('Refresh OAuth credential');
    },
  ],
  [
    'Delete in Manage',
    async () => {
      await press(manage('alice@example.com'));
      await press(button('Delete'));
      expect(top().textContent).toContain('alice@example.com');
      return button('Confirm');
    },
  ],
  [
    'Disable in the batch bar',
    async () => {
      await select(/alice/);
      return button('Disable', bar());
    },
  ],
  [
    'Enable in the batch bar',
    async () => {
      await select(/alice/);
      return button('Enable', bar());
    },
  ],
  [
    'Delete in the batch bar',
    async () => {
      await select(/alice/);
      await press(button('Delete', bar()));
      return button('Confirm');
    },
  ],
];

for (const [what, ready, extra] of ACTIONS) {
  describe(what, () => {
    test('is refused, and the row is the new account at once', async () => {
      await open(extra);
      const last = await ready();
      bobMovesIn({ disabled: true });
      await twice(last);
      expect(server.writes()).toEqual([]);
      expect(toasts()).toContain('nothing was sent');
      expect(document.body.textContent).not.toContain('alice');
      expect(document.querySelectorAll('[role="dialog"], [role="alertdialog"]').length).toBe(0);
      expect(enable('bob@example.com').getAttribute('aria-checked')).toBe('false');
      // Bob's own row works, and names Bob.
      await press(enable('bob@example.com'));
      expect(server.writes().map((w) => w.body)).toEqual([
        { name: 'file0.json', disabled: false, auth_index: '101' },
      ]);
    });
  });
}

describe('between the refusal and the next read', () => {
  test('nothing can be done to the row', async () => {
    await open();
    await select(/alice/);
    let reads = 0;
    let answer = () => {};
    server.on = ({ method, path }) => {
      if (method !== 'GET' || path !== '/credentials' || ++reads < 2) return undefined;
      return new Promise((resolve) => {
        answer = () => resolve({ observed_at: '2026-11-10T12:00:00Z', files: server.files });
      });
    };
    bobMovesIn();
    await press(enable('alice@example.com'));
    expect(reads).toBe(2);
    expect(locked(enable('bob@example.com'))).toBe(true);
    expect(locked(manage('bob@example.com'))).toBe(true);
    await twice(enable('bob@example.com'));
    await press(manage('bob@example.com'));
    expect(document.querySelectorAll('[role="dialog"]').length).toBe(0);
    expect(find('input[type="checkbox"]', /bob/, document).hasAttribute('disabled')).toBe(true);
    expect(server.writes()).toEqual([]);
    // The other row goes on.
    expect(locked(enable('other@x.org'))).toBe(false);
    server.on = null;
    await page.act(async () => answer());
    await settle();
    expect(locked(enable('bob@example.com'))).toBe(false);
  });

  test('a read that fails keeps it locked, and Refresh All opens it', async () => {
    await open();
    let reads = 0;
    server.on = ({ method, path }) => {
      if (method === 'GET' && path === '/credentials' && ++reads > 1) throw new Error('busy');
      return undefined;
    };
    bobMovesIn();
    await press(enable('alice@example.com'));
    await press(enable('bob@example.com'));
    expect(server.writes()).toEqual([]);
    server.on = null;
    await page.refresh();
    await press(enable('bob@example.com'));
    expect(server.writes()).toHaveLength(1);
  });
});

describe('settings typed for the old account', () => {
  for (const [what, label, text] of [
    ['a priority', /^Priority/, '7'],
    ['a note', /^Note/, 'for alice'],
  ] as const) {
    test(`${what} is not sent, and the new account does not get it`, async () => {
      await open();
      server.content['file0.json'] = { type: 'claude' };
      await press(manage('alice@example.com'));
      await press(button(/^Advanced settings/));
      await type(field(label), text);
      bobMovesIn();
      await twice(button('Save'));
      expect(server.writes()).toEqual([]);
      // The draft stays with the old account's name, and nothing beside it acts.
      expect(top().textContent).toContain('alice@example.com');
      expect(top().textContent).toContain('can be saved only if the account comes back');
      for (const name of ['Save', 'Delete', 'Refresh OAuth credential'])
        expect(locked(button(name))).toBe(true);
      expect(enable('bob@example.com')).toBeDefined();
      await press(button('Cancel'));
      await press(button('Discard changes'));
      await settle(20);
      await press(manage('bob@example.com'));
      expect(field(label).value).toBe('');
      expect(document.body.textContent).not.toContain('alice@example.com');
    });
  }
});

describe('when a later read finds the new account', () => {
  test('a question about the old one closes', async () => {
    await open();
    await press(manage('alice@example.com'));
    await press(button('Delete'));
    bobMovesIn();
    await page.refresh();
    await settle(20);
    expect(document.querySelectorAll('[role="alertdialog"]').length).toBe(0);
    expect(toasts()).toContain('nothing was sent');
    expect(server.writes()).toEqual([]);
  });

  test('a question about others stays', async () => {
    await open();
    await press(manage('other@x.org'));
    await press(button('Delete'));
    bobMovesIn();
    await page.refresh();
    expect(top().textContent).toContain('Are you sure you want to delete');
    await press(button('Confirm'));
    expect(server.writes().map((w) => w.body)).toEqual([{ names: ['other.json'] }]);
  });

  test('its row has no quota of the old one, and gets its own once taproot knows it', async () => {
    const observedAt = new Date().toISOString();
    server.windows = [
      {
        authIndex: '101',
        provider: 'claude',
        windows: [
          {
            window: 'five_hour',
            utilization: 0.42,
            periodSeconds: 18_000,
            observedAt,
            resetsAt: null,
          },
        ],
      },
    ];
    await open();
    expect(document.body.textContent).toContain('58%');
    bobMovesIn();
    await page.refresh();
    expect(document.body.textContent).not.toContain('58%');
    server.quota = [account(BOB), account(OTHER)];
    await page.refresh();
    expect(document.body.textContent).toContain('58%');
  });
});
