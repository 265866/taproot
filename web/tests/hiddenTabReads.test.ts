/** What Accounts and the Resets forecast read: nothing while their tab is hidden, and once for Refresh All. */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, jest, test } from 'bun:test';
import * as page from './helpers/accountsDom';

const { act, openAccounts, server } = page;
const { createElement } = await import('react');
const { createRoot } = await import('react-dom/client');
const { usePoolForecast } = await import('@/features/resets/usePoolForecast');
const { readWhileShown } = await import('@/features/authFiles/readWhileShown');
const { taprootApi } = await import('@/services/api/taproot');

const MINUTE = 60_000;
let visibility = 'visible';
beforeAll(() => {
  page.setup();
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
});
beforeEach(() => {
  visibility = 'visible';
});
afterEach(page.close);
afterAll(page.dispose);

const show = (next: 'visible' | 'hidden') =>
  act(async () => {
    visibility = next;
    document.dispatchEvent(new Event('visibilitychange'));
  });
const credentials = () => server.sent.filter(({ path }) => path === '/credentials').length;
const quotaReads = () =>
  (taprootApi.accounts as unknown as { mock: { calls: [] } }).mock.calls.length;

describe('readWhileShown', () => {
  test('keeps its rhythm while shown, rests while hidden, and catches up once', () => {
    jest.useFakeTimers({ now: 0 });
    try {
      let reads = 0;
      const stop = readWhileShown(() => (reads += 1), 5 * MINUTE);
      expect(reads).toBe(1);
      jest.advanceTimersByTime(10 * MINUTE);
      expect(reads).toBe(3);
      visibility = 'hidden';
      jest.advanceTimersByTime(60 * MINUTE);
      expect(reads).toBe(3);
      visibility = 'visible';
      document.dispatchEvent(new Event('visibilitychange'));
      expect(reads).toBe(4);
      // A look away that is shorter than the interval reads nothing more.
      jest.advanceTimersByTime(MINUTE);
      document.dispatchEvent(new Event('visibilitychange'));
      expect(reads).toBe(4);
      jest.advanceTimersByTime(4 * MINUTE);
      expect(reads).toBe(5);
      stop();
      jest.advanceTimersByTime(60 * MINUTE);
      expect(reads).toBe(5);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('Accounts', () => {
  test('reads neither credentials nor quota while its tab is hidden, and each once when shown', async () => {
    const start = Date.now();
    const now = jest.spyOn(Date, 'now').mockImplementation(() => start);
    try {
      await openAccounts([]);
      const before = [credentials(), quotaReads()];
      await show('hidden');
      now.mockImplementation(() => start + 6 * MINUTE);
      await page.settle();
      expect([credentials(), quotaReads()]).toEqual(before);
      await show('visible');
      await page.settle();
      expect([credentials(), quotaReads()]).toEqual(before.map((n) => n + 1));
    } finally {
      now.mockRestore();
    }
  });

  test('Refresh All asks for the credentials once', async () => {
    await openAccounts([]);
    const before = credentials();
    await page.refresh();
    expect(credentials()).toBe(before + 1);
  });
});

describe('the forecast on Resets', () => {
  const open = async () => {
    Object.assign(server, { files: [], sent: [], on: null });
    let forecast!: ReturnType<typeof usePoolForecast>;
    const Probe = () => {
      forecast = usePoolForecast('claude');
      return null;
    };
    const root = createRoot(document.createElement('div'));
    await act(async () => root.render(createElement(Probe)));
    await page.settle();
    return { reload: () => forecast.reload(), close: () => act(async () => root.unmount()) };
  };

  test('asks for the credentials once as it opens, and once for each reload', async () => {
    const view = await open();
    expect(credentials()).toBe(1);
    for (const total of [2, 3]) {
      await page.settle(5);
      await act(async () => void (await view.reload()));
      await page.settle();
      expect(credentials()).toBe(total);
    }
    await view.close();
  });

  test('reads nothing while its tab is hidden', async () => {
    const start = Date.now();
    const now = jest.spyOn(Date, 'now').mockImplementation(() => start);
    try {
      const view = await open();
      const before = [credentials(), quotaReads()];
      await show('hidden');
      now.mockImplementation(() => start + 6 * MINUTE);
      await page.settle();
      expect([credentials(), quotaReads()]).toEqual(before);
      await show('visible');
      await page.settle();
      expect([credentials(), quotaReads()]).toEqual(before.map((n) => n + 1));
      await view.close();
    } finally {
      now.mockRestore();
    }
  });
});
