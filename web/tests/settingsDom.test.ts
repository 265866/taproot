/** Drives the Settings sections in a DOM (happy-dom): what is typed is never lost or sent twice. */
import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register({ url: 'http://localhost/' });

const { act, createElement, useState } = await import('react');
const { createRoot } = await import('react-dom/client');
await import('@/i18n');
const { BackupsSection } = await import('@/features/taproot-settings/TaprootSettingsPage');
const { UnsavedSections } = await import('@/features/taproot-settings/useDraft');
const { withApp } = await import('./helpers/withApp');

const actGlobal = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
const cleanups: Array<() => void> = [];
beforeAll(() => {
  actGlobal.IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()));
afterAll(() => {
  delete actGlobal.IS_REACT_ACT_ENVIRONMENT;
  GlobalRegistrator.unregister();
});

type Saved = { dailyAt: string; keep: number };

/** The backups section over a saved value the test can change, as a refresh or a save does. */
async function mount(saved: Saved) {
  const sent: unknown[] = [];
  const unsaved = new Map<string, boolean>();
  let answer: ((outcome: Saved | Error) => void) | null = null;
  let refresh: (next: Saved) => void = () => {};
  const report = (id: string, dirty: boolean) => void unsaved.set(id, dirty);
  function Host() {
    const [settings, setSettings] = useState(saved);
    refresh = setSettings;
    return createElement(
      UnsavedSections.Provider,
      { value: report },
      createElement(BackupsSection, {
        settings,
        zone: { timeZone: 'Etc/UTC', utcOffsetSeconds: 0 },
        save: async (update) => {
          sent.push(update);
          setSettings(
            await new Promise<Saved>((resolve, reject) => {
              answer = (outcome) => (outcome instanceof Error ? reject(outcome) : resolve(outcome));
            })
          );
        },
      })
    );
  }
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(withApp(createElement(Host))));
  cleanups.push(() => {
    act(() => root.unmount());
    container.remove();
  });
  const keep = () => container.querySelector<HTMLInputElement>('input[inputmode="numeric"]')!;
  return {
    container,
    sent,
    unsaved: () => unsaved.get('backups'),
    keep,
    type: (value: string, input = keep()) =>
      act(async () => {
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        set.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }),
    submit: () =>
      act(async () => {
        container
          .querySelector('form')!
          .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      }),
    refresh: (next: Saved) => act(async () => refresh(next)),
    answer: (outcome: Saved | Error) => act(async () => answer!(outcome)),
  };
}

test('an edit survives a refresh that brings other values', async () => {
  const page = await mount({ dailyAt: '00:00', keep: 14 });
  await page.type('9');
  expect(page.unsaved()).toBe(true);
  await page.refresh({ dailyAt: '03:30', keep: 14 });
  expect(page.keep().value).toBe('9');
  // The field nobody touched follows the server.
  expect(page.container.querySelector<HTMLInputElement>('input[type="time"]')!.value).toBe('03:30');
  expect(page.unsaved()).toBe(true);
});

test('a failed save keeps the edit, says why, and can be sent again', async () => {
  const page = await mount({ dailyAt: '00:00', keep: 14 });
  await page.type('9');
  await page.submit();
  await page.answer(new Error('database is locked'));
  expect(page.container.querySelector('[role="alert"]')!.textContent).toContain(
    'database is locked'
  );
  expect(page.keep().value).toBe('9');
  expect(page.unsaved()).toBe(true);
  await page.submit();
  expect(page.sent).toEqual([{ backups: { keep: 9 } }, { backups: { keep: 9 } }]);
  await page.answer({ dailyAt: '00:00', keep: 9 });
  expect(page.unsaved()).toBe(false);
});

test('a second press while a save runs sends nothing', async () => {
  const page = await mount({ dailyAt: '00:00', keep: 14 });
  await page.type('9');
  await page.submit();
  await page.submit();
  expect(page.sent).toHaveLength(1);
  await page.answer({ dailyAt: '00:00', keep: 9 });
  expect(page.unsaved()).toBe(false);
});

test('what is typed while a save runs stays an unsaved edit', async () => {
  const page = await mount({ dailyAt: '00:00', keep: 14 });
  await page.type('9');
  await page.submit();
  await page.type('7');
  await page.answer({ dailyAt: '00:00', keep: 9 });
  expect(page.keep().value).toBe('7');
  expect(page.unsaved()).toBe(true);
});

test('going back to the old value while a save runs is an edit too', async () => {
  const page = await mount({ dailyAt: '00:00', keep: 14 });
  await page.type('9');
  await page.submit();
  await page.type('14');
  await page.answer({ dailyAt: '00:00', keep: 9 });
  expect(page.keep().value).toBe('14');
  expect(page.unsaved()).toBe(true);
  await page.submit();
  expect(page.sent).toEqual([{ backups: { keep: 9 } }, { backups: { keep: 14 } }]);
});

test('says when somebody else changed what was edited here, and what they saved', async () => {
  const page = await mount({ dailyAt: '00:00', keep: 14 });
  const warning = () => page.container.querySelector('.pg-callout')?.textContent ?? '';
  await page.type('9');
  // Another field of theirs is no question, and is not written over.
  await page.refresh({ dailyAt: '03:30', keep: 14 });
  expect(warning()).toBe('');
  await page.refresh({ dailyAt: '03:30', keep: 20 });
  expect(warning()).toContain('Keep the newest: 20');
  expect(warning()).not.toContain('03:30');
  await page.submit();
  expect(page.sent).toEqual([{ backups: { keep: 9 } }]);
  await page.answer({ dailyAt: '03:30', keep: 9 });
  expect(warning()).toBe('');
});

test('a time typed for a schedule that is off again is no unsaved change', async () => {
  const page = await mount({ dailyAt: 'off', keep: 14 });
  const time = () => page.container.querySelector<HTMLInputElement>('input[type="time"]')!;
  const flip = () =>
    act(async () => page.container.querySelector<HTMLElement>('[role="switch"]')!.click());
  await flip();
  expect(page.unsaved()).toBe(true);
  await page.type('08:15', time());
  await flip();
  expect(page.unsaved()).toBe(false);
  await page.submit();
  expect(page.sent).toEqual([]);
  // The same time with the schedule on is saved, so it is a change.
  await flip();
  expect(time().value).toBe('08:15');
  expect(page.unsaved()).toBe(true);
});

test('spaces around a value are no unsaved change, and an invalid one is', async () => {
  const page = await mount({ dailyAt: '00:00', keep: 14 });
  await page.type('14 ');
  expect(page.unsaved()).toBe(false);
  await page.type('14 backups');
  expect(page.unsaved()).toBe(true);
});
