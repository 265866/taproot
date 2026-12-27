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
async function advanced(content: Record<string, unknown> = {}) {
  await openAccounts([CLAUDE]);
  server.content[CLAUDE.name] = { type: 'claude', email: CLAUDE.email, ...content };
  await press(button(/^Manage /));
  await press(button(/^Advanced settings/));
}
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
