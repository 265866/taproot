/** Drives the whole Settings page in a DOM (happy-dom) against a small server that two people use. */
import { afterAll, afterEach, beforeAll, expect, spyOn, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import type { TaprootSettings, TaprootSettingsUpdate } from '@/services/api/taproot';
import { onDesktop } from './fixtures/accessDevices';
import { settings as start } from './fixtures/settings';
import { leaveDom } from './helpers/leaveDom';

GlobalRegistrator.register({ url: 'http://localhost/' });

const { act, createElement } = await import('react');
const { createRoot } = await import('react-dom/client');
await import('@/i18n');
const { taprootApi } = await import('@/services/api/taproot');
const { configApi } = await import('@/services/api/config');
const { TaprootSettingsPage } = await import('@/features/taproot-settings/TaprootSettingsPage');
const { triggerHeaderRefresh } = await import('@/hooks/useHeaderRefresh');
const { createApp } = await import('./helpers/withAppRouter');

const actGlobal = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
const cleanups: Array<() => void> = [];
beforeAll(() => {
  actGlobal.IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()));
afterAll(leaveDom);

async function mount() {
  let stored = structuredClone(start);
  let recording = true;
  const sent: TaprootSettingsUpdate[] = [];
  const written: boolean[] = [];
  /** What the next saves answer, instead of the settings as they are then. */
  const answers: Array<(saved: TaprootSettings) => unknown> = [];
  const change = (update: TaprootSettingsUpdate) => {
    stored = structuredClone(stored);
    for (const [part, fields] of Object.entries(update)) {
      Object.assign(stored[part as 'backups'], fields);
    }
  };
  const spies = [
    spyOn(taprootApi, 'settings').mockImplementation(async () => stored),
    spyOn(taprootApi, 'me').mockResolvedValue(onDesktop),
    spyOn(taprootApi, 'requestLogStats').mockRejectedValue(new Error('not read')),
    spyOn(configApi, 'getConfig').mockImplementation(async () => ({ requestLog: recording })),
    spyOn(configApi, 'updateRequestLog').mockImplementation(async (enabled) => {
      written.push(enabled);
      recording = enabled;
      return { status: 'ok' };
    }),
    spyOn(taprootApi, 'putSettings').mockImplementation(async (update) => {
      sent.push(update);
      change(update);
      return (await (answers.shift() ?? ((saved: TaprootSettings) => saved))(
        stored
      )) as TaprootSettings;
    }),
  ];
  const { element } = createApp({ '/settings': createElement(TaprootSettingsPage) }, ['/settings']);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(element));
  cleanups.push(() => {
    act(() => root.unmount());
    container.remove();
    spies.forEach((spy) => spy.mockRestore());
  });
  const card = (name: string) =>
    container.querySelector<HTMLFormElement>(`form[aria-label="${name}"]`)!;
  const keep = () =>
    card('Backup schedule').querySelector<HTMLInputElement>('input[inputmode="numeric"]')!;
  const poll = () => card('Quota polling').querySelector('input')!;
  return {
    container,
    card,
    keep,
    poll,
    sent,
    written,
    answers,
    change,
    type: (field: HTMLInputElement, value: string) =>
      act(async () => {
        const { set } = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!;
        set!.call(field, value);
        field.dispatchEvent(new Event('input', { bubbles: true }));
      }),
    save: (name: string) => act(async () => card(name).requestSubmit()),
    alert: (name: string) => card(name).querySelector('[role="alert"]')?.textContent ?? '',
  };
}

test('an older answer about one part does not take back another', async () => {
  const page = await mount();
  let release: () => void = () => {};
  // The server stored it, and its answer is on the way.
  page.answers.push((saved) => {
    const then = structuredClone(saved);
    return new Promise((resolve) => (release = () => resolve(then)));
  });
  await page.type(page.keep(), '9');
  await page.save('Backup schedule');
  await page.type(page.poll(), '13m');
  await page.save('Quota polling');
  await act(async () => release());
  expect(page.keep().value).toBe('9');
  expect(page.poll().value).toBe('13m');
});

test('a save sends the field that was changed and nothing else', async () => {
  const page = await mount();
  await page.type(page.keep(), '9');
  await page.save('Backup schedule');
  const switches = (name: string) =>
    page.card('Request logs').querySelector<HTMLElement>(`[role="switch"][aria-label="${name}"]`)!;
  await act(async () => switches('Record requests').click());
  await page.save('Request logs');
  expect(page.sent).toEqual([{ backups: { keep: 9 } }]);
  expect(page.written).toEqual([false]);
  await act(async () => switches('Record 404s for routes the proxy does not serve').click());
  await page.save('Request logs');
  expect(page.sent[1]).toEqual({ requestLogs: { keepUnrouted404: true } });
  expect(page.written).toEqual([false]);
});

test('a value somebody else changed is not written over before the page has said so', async () => {
  const page = await mount();
  await page.type(page.keep(), '9');
  page.change({ backups: { keep: 20 } });
  await page.save('Backup schedule');
  expect(page.sent).toEqual([]);
  expect(page.alert('Backup schedule')).toContain('nothing was saved');
  expect(page.card('Backup schedule').textContent).toContain('Keep the newest: 20');
  expect(page.keep().value).toBe('9');
  await page.save('Backup schedule');
  expect(page.sent).toEqual([{ backups: { keep: 9 } }]);
  // What they changed beside it stays theirs.
  page.change({ backups: { dailyAt: '06:38' } });
  await page.type(page.keep(), '8');
  await page.save('Backup schedule');
  expect(page.sent[1]).toEqual({ backups: { keep: 8 } });
  expect(page.card('Backup schedule').querySelector<HTMLInputElement>('[type="time"]')!.value).toBe(
    '06:38'
  );
});

test('a webhook somebody else replaced is not replaced unseen', async () => {
  const page = await mount();
  const field = () => page.card('Alerts').querySelector<HTMLInputElement>('[type="password"]')!;
  const webhook = 'https://discord.com/api/webhooks/12345/abcDEF_9';
  await page.type(field(), webhook);
  page.change({ alerts: { webhookHint: '…zZ9yY8' } as never });
  await page.save('Alerts');
  expect(page.sent).toEqual([]);
  expect(page.card('Alerts').textContent).toContain('…zZ9yY8');
  expect(page.alert('Alerts')).toContain('nothing was saved');
  // It is on the page now, and saving again says yes to it.
  await page.save('Alerts');
  expect(page.sent).toEqual([{ alerts: { discordWebhook: webhook } }]);
  expect(field().value).toBe('');
});

test('an answer that leaves out what the page draws is no success, and the page stays', async () => {
  const page = await mount();
  page.answers.push((saved) => ({ ...saved, ingest: { restartRequired: true } }));
  await page.type(page.poll(), '72m');
  await page.save('Quota polling');
  expect(page.alert('Quota polling')).toContain('did not confirm it');
  expect(page.container.textContent).not.toContain('Quota polling saved');
  expect(page.poll().value).toBe('72m');
});

test('recording and the test alert are done only when the server says so', async () => {
  const page = await mount();
  const write = spyOn(configApi, 'updateRequestLog').mockResolvedValue({});
  const alert = spyOn(taprootApi, 'testAlert').mockResolvedValue({} as never);
  cleanups.push(() => alert.mockRestore());
  const recording = () =>
    page
      .card('Request logs')
      .querySelector<HTMLElement>('[role="switch"][aria-label="Record requests"]')!;
  await act(async () => recording().click());
  await page.save('Request logs');
  expect(write).toHaveBeenCalledTimes(1);
  expect(page.alert('Request logs')).toContain('did not confirm it');
  await act(async () =>
    [...page.card('Alerts').querySelectorAll('button')]
      .find((b) => b.textContent === 'Send test')!
      .click()
  );
  expect(page.alert('Alerts')).toContain('did not confirm it');
});

test('a lost answer to a save, the recording switch or a test alert is no failure', async () => {
  const page = await mount();
  const lost = () => Promise.reject(new TypeError('Failed to fetch'));
  const spies = [
    spyOn(taprootApi, 'putSettings').mockImplementation(lost),
    spyOn(configApi, 'updateRequestLog').mockImplementation(lost),
    spyOn(taprootApi, 'testAlert').mockImplementation(lost),
  ];
  cleanups.push(() => spies.forEach((spy) => spy.mockRestore()));
  await page.type(page.poll(), '72m');
  await page.save('Quota polling');
  await act(async () =>
    page
      .card('Request logs')
      .querySelector<HTMLElement>('[role="switch"][aria-label="Record requests"]')!
      .click()
  );
  await page.save('Request logs');
  await act(async () =>
    [...page.card('Alerts').querySelectorAll('button')]
      .find((b) => b.textContent === 'Send test')!
      .click()
  );
  for (const card of ['Quota polling', 'Request logs', 'Alerts']) {
    expect(page.alert(card)).toContain('did not confirm it');
  }
  expect(page.poll().value).toBe('72m');
  spies.forEach((spy) => expect(spy).toHaveBeenCalledTimes(1));
});

test('limits that are saved are said to be, when only the recording switch is unclear', async () => {
  const page = await mount();
  const write = spyOn(configApi, 'updateRequestLog').mockRejectedValue(new TypeError('lost'));
  cleanups.push(() => write.mockRestore());
  const press = (name: string) =>
    act(async () =>
      page
        .card('Request logs')
        .querySelector<HTMLElement>(`[role="switch"][aria-label="${name}"]`)!
        .click()
    );
  await press('Record requests');
  await press('Record 404s for routes the proxy does not serve');
  await page.save('Request logs');
  expect(page.alert('Request logs')).toContain('The limits were saved, but the server did not');
  expect(page.alert('Request logs')).not.toContain('was not');
});

test('settings that cannot be read say so instead of breaking the page', async () => {
  const page = await mount();
  spyOn(taprootApi, 'settings').mockResolvedValue({ requestLogs: {} } as never);
  await act(async () => void (await triggerHeaderRefresh()));
  expect(page.container.textContent).toContain('The answer could not be read.');
  expect(page.keep().value).toBe('14');
});
