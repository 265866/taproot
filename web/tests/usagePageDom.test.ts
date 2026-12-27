/** Drives the Usage page in a DOM (happy-dom), at a desktop's and a phone's width. */
import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { leaveDom } from './helpers/leaveDom';

GlobalRegistrator.register({ url: 'http://localhost/' });

const { act, createElement } = await import('react');
const { clearToasts } = await import('pergola');
const { createRoot } = await import('react-dom/client');
await import('@/i18n');
const { taprootApi } = await import('@/services/api/taproot');
const { TaprootUsagePage } = await import('@/features/taproot-usage/TaprootUsagePage');
const { createApp } = await import('./helpers/withAppRouter');

const actGlobal = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
const cleanups: Array<() => void> = [];
const { matchMedia } = window;
beforeAll(() => {
  actGlobal.IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()));
afterAll(async () => {
  window.matchMedia = matchMedia;
  await leaveDom();
});

/** A window whose width the test sets, for the one query the page asks. */
function width(phone: boolean) {
  const listeners = new Set<(event: { matches: boolean }) => void>();
  let matches = phone;
  window.matchMedia = ((query: string) => ({
    get matches() {
      return query === '(max-width: 767.98px)' && matches;
    },
    addEventListener: (_: string, listener: never) => listeners.add(listener),
    removeEventListener: (_: string, listener: never) => listeners.delete(listener),
  })) as never;
  return (next: boolean) =>
    act(async () => {
      matches = next;
      listeners.forEach((listener) => listener({ matches }));
    });
}

const price = {
  modelPattern: 'claude-opus-*',
  input: 5,
  output: 25,
  cacheRead: 0.5,
  cacheWrite5m: 6.25,
  cacheWrite1h: 10,
  source: 'shipped',
  updatedAt: '2026-01-01T00:00:00Z',
};

const other = { ...price, modelPattern: 'claude-haiku-*' };

async function mount(
  path: string,
  prices = spyOn(taprootApi, 'prices').mockResolvedValue({ prices: [price, other] })
) {
  const spies = [
    prices,
    spyOn(taprootApi, 'accounts').mockResolvedValue({ accounts: [] }),
    spyOn(taprootApi, 'usageSummary').mockResolvedValue({ buckets: [] } as never),
  ];
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const { element, router } = createApp(
    { '/usage': createElement(TaprootUsagePage), '/system': 'System' },
    [path]
  );
  await act(async () => root.render(element));
  cleanups.push(() => {
    act(() => root.unmount());
    container.remove();
    spies.forEach((spy) => spy.mockRestore());
  });
  return { container, prices, router };
}

const field = (name: string) =>
  document.querySelector<HTMLInputElement>(`input[aria-label="${name}"]`)!;
const type = (input: HTMLInputElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });

test('the price editor stays through a resize, with its text, focus and one read', async () => {
  const resize = width(false);
  const { container, prices, router } = await mount('/usage?tab=pricing');
  const input = field('claude-opus-* Input');
  input.focus();
  await type(input, '3.25');
  const save = () =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === 'Save prices')!;
  expect(container.querySelector('[role="tab"][aria-selected="true"]')!.textContent).toBe(
    'Pricing'
  );
  for (const phone of [true, false]) {
    await resize(phone);
    expect(field('claude-opus-* Input') === input).toBe(true);
    expect(input.value).toBe('3.25');
    expect(document.activeElement === input).toBe(true);
    expect(save().disabled).toBe(false);
    expect(container.querySelector('[role="tablist"]') === null).toBe(phone);
  }
  expect(prices).toHaveBeenCalledTimes(1);
  // The warning is still there too.
  await act(async () => router.navigate('/system'));
  expect(document.querySelector('[role="dialog"], [role="alertdialog"]')!.textContent).toContain(
    'unsaved'
  );
  expect(router.state.location.pathname).toBe('/usage');
});

test('prices are sent as they stand in the table, and never with one missing', async () => {
  width(false);
  const { container, prices: read } = await mount('/usage?tab=pricing');
  const puts = spyOn(taprootApi, 'putPrices').mockImplementation(async (prices) => {
    read.mockResolvedValue({ prices });
    return { prices };
  });
  cleanups.push(() => puts.mockRestore());
  const press = (name: string) =>
    act(async () =>
      [...container.querySelectorAll('button')]
        .find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name)!
        .click()
    );
  await type(field('claude-opus-* Input'), '');
  await press('Save prices');
  expect(puts).not.toHaveBeenCalled();
  expect(field('claude-opus-* Input').getAttribute('aria-invalid')).toBe('true');
  await type(field('claude-opus-* Input'), '3.25');
  await press('Save prices');
  expect(puts.mock.calls).toEqual([[[{ ...price, input: 3.25 }, other]]]);
  await press('Remove claude-haiku-*');
  expect(container.querySelector('input[aria-label="claude-haiku-* Input"]')).toBeNull();
  await press('Save prices');
  expect(puts.mock.calls[1]).toEqual([[{ ...price, input: 3.25 }]]);
});

describe('prices that somebody else has changed since', () => {
  const setup = async () => {
    width(false);
    let stored = [price, other];
    const read = spyOn(taprootApi, 'prices').mockImplementation(async () => ({
      prices: structuredClone(stored),
    }));
    const page = await mount('/usage?tab=pricing', read);
    const sent: (typeof stored)[] = [];
    const puts = spyOn(taprootApi, 'putPrices').mockImplementation(async (prices) => {
      sent.push(prices);
      stored = prices;
      return { prices };
    });
    cleanups.push(() => puts.mockRestore());
    return {
      ...page,
      read,
      puts,
      sent,
      store: (prices: typeof stored) => (stored = prices),
      stored: () => stored,
      save: () =>
        act(async () =>
          [...page.container.querySelectorAll('button')]
            .find((b) => b.textContent === 'Save prices')!
            .click()
        ),
    };
  };
  const fresh = { ...price, modelPattern: 'new-*' };

  test('stay in the rows that nobody edited here', async () => {
    const { sent, store, save } = await setup();
    await type(field('claude-opus-* Input'), '3.25');
    store([price, { ...other, output: 99 }, fresh]);
    await save();
    expect(sent).toEqual([[{ ...price, input: 3.25 }, { ...other, output: 99 }, fresh]]);
    expect(field('claude-haiku-* Output').value).toBe('99');
    expect(field('new-* Input').value).toBe('5');
  });

  test('are shown in the rows that were, before a save replaces them', async () => {
    const { sent, store, save, container } = await setup();
    await type(field('claude-opus-* Input'), '3.25');
    store([{ ...price, input: 4 }]);
    await save();
    expect(sent).toEqual([]);
    expect(document.body.textContent).toContain('nothing was saved');
    expect(container.textContent).toContain(
      'Saving replaces what they saved: claude-opus-*: 4 / 25 / 0.5 / 6.25 / 10.'
    );
    expect(field('claude-opus-* Input').value).toBe('3.25');
    // The row that they removed was not edited here, so it is gone.
    expect(field('claude-haiku-* Input')).toBeNull();
    await save();
    expect(sent).toEqual([[{ ...price, input: 3.25 }]]);
    expect(container.textContent).not.toContain('Saving replaces');
  });

  test('do not take away what is typed while the save runs', async () => {
    const { puts, sent, store, save, stored } = await setup();
    await type(field('claude-opus-* Input'), '3.25');
    store([price, { ...other, output: 99 }]);
    const answer = Promise.withResolvers<void>();
    puts.mockImplementation(async (prices) => {
      sent.push(prices);
      store(prices);
      await answer.promise;
      return { prices };
    });
    await save();
    await type(field('claude-opus-* Input'), '');
    await act(async () => answer.resolve());
    expect(field('claude-opus-* Input').value).toBe('');
    expect(field('claude-haiku-* Output').value).toBe('99');
    await type(field('claude-opus-* Input'), '7');
    await save();
    expect(stored()).toEqual([
      { ...price, input: 7 },
      { ...other, output: 99 },
    ]);
  });

  test('stop the save when they cannot be read, and a lost answer is looked up', async () => {
    const { read, puts, sent, save, store } = await setup();
    await type(field('claude-opus-* Input'), '3.25');
    read.mockImplementationOnce(async () => {
      throw new TypeError('Failed to fetch');
    });
    await save();
    expect(sent).toEqual([]);
    expect(document.body.textContent).toContain('Could not save prices: Failed to fetch');
    for (const isDone of [false, true]) {
      puts.mockImplementation(async (prices) => {
        if (isDone) store(prices);
        throw new TypeError('Failed to fetch');
      });
      await save();
      expect(document.body.textContent!.includes('Prices saved')).toBe(isDone);
    }
    expect(document.body.textContent).toContain('did not confirm it');
    act(() => clearToasts());
    await type(field('claude-opus-* Input'), '4.25');
    puts.mockImplementation(async () => {
      read.mockRejectedValueOnce(new TypeError('Failed to fetch') as never);
      throw new TypeError('Failed to fetch');
    });
    await save();
    expect(document.body.textContent).toContain('did not confirm it');
    expect(document.body.textContent).not.toContain('Could not save');
    expect(field('claude-opus-* Input').value).toBe('4.25');
  });
});

test('a phone gets the menu of views and the options, a desktop the tabs', async () => {
  const resize = width(true);
  const { container } = await mount('/usage?tab=pricing');
  const labels = () =>
    [...container.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? '');
  expect(container.querySelector('[role="tablist"]')).toBeNull();
  expect(container.querySelector('section[aria-label="Pricing"]')).not.toBeNull();
  expect(labels().filter((label) => label.startsWith('Options'))).toHaveLength(1);
  await resize(false);
  expect(container.querySelectorAll('[role="tab"]')).toHaveLength(5);
  expect(container.querySelector('[role="tabpanel"]')!.getAttribute('aria-label')).toBe('Pricing');
  expect(labels().filter((label) => label.startsWith('Options'))).toHaveLength(0);
});

test('a lost answer to resetting the prices is not called a failure', async () => {
  width(false);
  const { container } = await mount('/usage?tab=pricing');
  const reset = spyOn(taprootApi, 'resetPrices').mockRejectedValue(new TypeError('Network Error'));
  cleanups.push(() => reset.mockRestore());
  const press = (scope: ParentNode, name: RegExp) =>
    act(async () =>
      [...scope.querySelectorAll('button')].find((b) => name.test(b.textContent!))!.click()
    );
  await press(container, /^Reset to shipped/);
  await press(document.querySelector('[role="alertdialog"], [role="dialog"]')!, /^Reset/);
  expect(reset).toHaveBeenCalledTimes(1);
  expect(document.body.textContent).toContain('did not confirm it');
  expect(document.body.textContent).not.toContain('Could not reset');
});

test('prices without their fields are neither edited nor taken for saved', async () => {
  width(false);
  const { container, prices } = await mount('/usage?tab=pricing');
  const puts = spyOn(taprootApi, 'putPrices').mockResolvedValue({ prices: [{}] } as never);
  cleanups.push(() => puts.mockRestore());
  await type(field('claude-opus-* Input'), '3.25');
  await act(async () =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === 'Save prices')!.click()
  );
  expect(puts).toHaveBeenCalledTimes(1);
  expect(document.body.textContent).toContain('did not confirm it');
  expect(field('claude-opus-* Input').value).toBe('3.25');
  cleanups.splice(0).forEach((cleanup) => cleanup());
  prices.mockRestore();
  const read = spyOn(taprootApi, 'prices').mockResolvedValue({ prices: [{}] } as never);
  const second = await mount('/usage?tab=pricing', read);
  expect(second.container.textContent).toContain('The answer could not be read.');
  read.mockRestore();
});
