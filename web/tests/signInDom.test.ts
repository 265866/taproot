/** The real sign-in dialog, opened from Accounts: its steps, what it sends, and how it ends. */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import * as page from './helpers/accountsDom';

const { button, field, key, openAccounts, press, server, type } = page;
beforeAll(page.setup);
afterEach(page.close);
afterAll(page.dispose);

const callback = (state = 'state-1', code = 'abc') =>
  `http://localhost:1455/auth/callback?code=${code}&state=${state}`;
let starts = 0;
let status: { status: string; error?: string } = { status: 'wait' };

/** Accounts with one sign-in open, over a server that hands out a new state for every start. */
async function open(label: string, start: object = {}) {
  starts = 0;
  status = { status: 'wait' };
  await openAccounts([]);
  server.on = ({ path }) => {
    if (path === '/oauth/auth-url') {
      starts += 1;
      return {
        url: `https://auth.example.com/authorize?n=${starts}`,
        state: `state-${starts}`,
        ...start,
      };
    }
    return path === '/oauth/status' ? { ...status } : undefined;
  };
  await press(button('Add account', document));
  await press(button(label));
}
const dialog = () => page.top() as HTMLElement;
const steps = () => [...dialog().querySelectorAll('ol > li')].map((el) => el.textContent ?? '');
const submit = () => press(button('Submit Callback URL'));

describe('a sign-in in the browser', () => {
  test('shows its two steps and sends what was pasted, once', async () => {
    await open('Codex');
    expect(dialog().textContent).toContain('Codex OAuth');
    expect(steps()).toHaveLength(2);
    expect(steps()[0]).toContain('auth.example.com/authorize?n=1');
    expect(steps()[1]).toContain('Submit Callback URL');
    await type(field('Paste the address you land on'), callback());
    await submit();
    expect(server.writes()).toEqual([
      {
        method: 'POST',
        path: '/oauth/callback',
        body: { provider: 'codex', redirect_url: callback() },
      },
    ]);
    expect(dialog().textContent).toContain('Callback URL submitted');
  });

  test("another attempt's callback is refused here and sends nothing", async () => {
    await open('Codex');
    await submit();
    await type(field('Paste the address you land on'), callback('state-9'));
    await submit();
    expect(field('Paste the address you land on').getAttribute('aria-invalid')).toBe('true');
    expect(server.writes()).toEqual([]);
  });

  test("the server's refusal is shown, masked, and the text stays for another try", async () => {
    await open('Codex');
    const own = server.on!;
    server.on = (sent) => {
      if (sent.path !== '/oauth/callback') return own(sent);
      throw Object.assign(new Error('alice@example.com was refused'), { status: 400 });
    };
    await type(field('Paste the address you land on'), callback());
    await submit();
    expect(dialog().textContent).toContain('a•••e@e•••.com was refused');
    expect(field('Paste the address you land on').value).toBe(callback());
    server.on = own;
    await submit();
    expect(server.writes()).toHaveLength(2);
    expect(dialog().textContent).toContain('Callback URL submitted');
  });

  test('closing it keeps the sign-in going, and it reopens as it was', async () => {
    await open('Codex');
    await type(field('Paste the address you land on'), 'half of an addr');
    await key('Escape');
    await page.settle(20);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await press(button(/^Add account/, document));
    await press(button('Codex'));
    expect(starts).toBe(1);
    expect(field('Paste the address you land on').value).toBe('half of an addr');
    expect(server.writes()).toEqual([]);
  });

  test('a start the server refuses can be started again, with a link and a state of its own', async () => {
    await open('Codex');
    const own = server.on!;
    await key('Escape');
    await page.settle(20);
    server.on = (sent) => {
      if (sent.path !== '/oauth/auth-url') return own(sent);
      throw new Error('no port is free');
    };
    await press(button(/^Add account/, document));
    await press(button('Claude'));
    expect(steps()).toHaveLength(0);
    expect(dialog().textContent).toContain('no port is free');
    server.on = own;
    await press(button(/again|restart|start over/i));
    expect(steps()[0]).toContain('authorize?n=2');
    // What the first attempt would have been answered with does not fit the second.
    await type(field('Paste the address you land on'), callback('state-1'));
    await submit();
    expect(server.writes()).toEqual([]);
    await type(field('Paste the address you land on'), callback('state-2'));
    await submit();
    expect(server.writes()).toHaveLength(1);
  });
});

describe('a sign-in with a device code', () => {
  test('shows the code and no callback field', async () => {
    await open('Muse (Meta)', { user_code: 'ABCD-1234' });
    expect(steps()).toHaveLength(2);
    expect(dialog().querySelector('output')?.textContent).toBe('ABCD-1234');
    expect(dialog().querySelector('input')).toBeNull();
  });
});
